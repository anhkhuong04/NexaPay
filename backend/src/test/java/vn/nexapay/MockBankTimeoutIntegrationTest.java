package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;
import vn.nexapay.identity.RegistrationTransaction;
import vn.nexapay.mockbank.*;
import vn.nexapay.notification.NotificationConsumer;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.shared.ActorPrincipal;

@SpringBootTest(
    properties = {"nexapay.delivery.worker-enabled=false", "nexapay.mockbank.worker-enabled=false"})
@AutoConfigureMockMvc
@ActiveProfiles("local")
class MockBankTimeoutIntegrationTest {
  static PostgreSQLContainer<?> pg = P1bIntegrationSupport.pg;

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry r) {
    r.add("spring.datasource.url", pg::getJdbcUrl);
    r.add("spring.datasource.username", () -> "nexapay_app");
    r.add("spring.datasource.password", () -> "test-app-only");
    r.add("spring.flyway.user", pg::getUsername);
    r.add("spring.flyway.password", pg::getPassword);
  }

  @Autowired MockMvc mvc;
  @Autowired com.fasterxml.jackson.databind.ObjectMapper json;
  @Autowired JdbcTemplate db;
  @Autowired RegistrationTransaction registration;
  @Autowired MockBankDispatcher dispatcher;
  @Autowired OutboxStore outboxStore;
  @Autowired NotificationConsumer notificationConsumer;
  @MockitoSpyBean Clock clock;
  @MockitoSpyBean MockBankPolicy policy;

  @Test
  void pendingOver15MinutesTransitionsToNeedsReviewKeepsHoldAndConsoleCannotForceOutcome()
      throws Exception {
    Instant t0 =
        db.queryForObject("SELECT CURRENT_TIMESTAMP", OffsetDateTime.class)
            .toInstant()
            .minusSeconds(901);
    doReturn(t0).when(clock).instant();

    UUID userId =
        registration
            .create(
                UUID.randomUUID() + "@example.test",
                "{bcrypt}test-only-unusable",
                "Timeout User",
                UUID.randomUUID().toString())
            .userId();
    var user = new ActorPrincipal(userId, "t@example.test", "", List.of("INDIVIDUAL"), true);

    UUID adminId =
        registration
            .create(
                UUID.randomUUID() + "@example.test",
                "{bcrypt}test-only-unusable",
                "Ops Admin",
                UUID.randomUUID().toString())
            .userId();
    var ownerDb =
        new JdbcTemplate(
            new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
    ownerDb.queryForObject(
        "SELECT provision_admin(?,'GRANT','P1c test','test-suite') IS NULL",
        Boolean.class,
        adminId);
    var admin = new ActorPrincipal(adminId, "admin@example.test", "", List.of("ADMIN"), true);

    // Deposit 100,000 and settle at t0
    var depRes =
        mvc.perform(
                post("/api/v1/mock-bank/deposits")
                    .with(user(user))
                    .with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content(
                        """
                        {"bankCode":"DEMO_BANK_A","accountLabel":"Seed","amount":"100000","currency":"VND","simulationScenario":"SUCCEED"}
                        """))
            .andReturn();
    assertThat(depRes.getResponse().getStatus()).isEqualTo(202);
    dispatcher.dispatchOnce();

    // Submit withdrawal 80,000 with TIMEOUT at t0 -> PENDING with heldBalance=80,000
    var wRes =
        mvc.perform(
                post("/api/v1/mock-bank/withdrawals")
                    .with(user(user))
                    .with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content(
                        """
                        {"bankCode":"DEMO_BANK_B","accountLabel":"Timeout Test","amount":"80000","currency":"VND","simulationScenario":"TIMEOUT"}
                        """))
            .andReturn();
    assertThat(wRes.getResponse().getStatus()).isEqualTo(202);
    UUID wId =
        UUID.fromString(
            json.readTree(wRes.getResponse().getContentAsByteArray()).get("operationId").asText());
    dispatcher.dispatchOnce();

    // At t0 + 14m59s: NOT overdue yet -> stays PENDING.
    doReturn(t0.plusSeconds(899)).when(clock).instant();
    assertThat(overdueAt(wId, t0.plusSeconds(899))).isFalse();
    assertThat(dispatcher.sweepOverduePending()).isZero();
    var before15 =
        json.readTree(
            mvc.perform(get("/api/v1/mock-bank/operations/" + wId).with(user(user)))
                .andReturn()
                .getResponse()
                .getContentAsByteArray());
    assertThat(before15.get("status").asText()).isEqualTo("PENDING");

    // At t0 + 15m00s: swept to NEEDS_REVIEW, WITHOUT releasing hold!
    doReturn(t0.plusSeconds(900)).when(clock).instant();
    assertThat(overdueAt(wId, t0.plusSeconds(900))).isTrue();
    assertThat(
            db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM reconciliation_findings() WHERE check_name='mock_bank_overdue_pending' AND resource_id=?)",
                Boolean.class,
                wId.toString()))
        .isTrue();
    pg.copyFileToContainer(
        MountableFile.forHostPath(Path.of("../infra/reconcile.sql").toAbsolutePath()),
        "/tmp/mock-bank-reconcile.sql");
    var failedCli =
        pg.execInContainer(
            "psql", "-U", "nexapay_app", "-d", "nexapay", "-f", "/tmp/mock-bank-reconcile.sql");
    assertThat(failedCli.getExitCode()).isNotZero();
    assertThat(failedCli.getStdout()).contains("mock_bank_overdue_pending", wId.toString());
    var overdue =
        json.readTree(
            mvc.perform(get("/api/v1/mock-bank/operations/" + wId).with(user(user)))
                .andReturn()
                .getResponse()
                .getContentAsByteArray());
    assertThat(overdue.path("status").asText()).isEqualTo("PENDING");
    assertThat(overdue.path("reviewRequired").asBoolean()).isTrue();
    assertThat(dispatcher.sweepOverduePending()).isEqualTo(1);
    assertThat(overdueAt(wId, t0.plusSeconds(900))).isFalse();
    var healthyCli =
        pg.execInContainer(
            "psql", "-U", "nexapay_app", "-d", "nexapay", "-f", "/tmp/mock-bank-reconcile.sql");
    assertThat(healthyCli.getExitCode()).isZero();
    var after15 =
        json.readTree(
            mvc.perform(get("/api/v1/mock-bank/operations/" + wId).with(user(user)))
                .andReturn()
                .getResponse()
                .getContentAsByteArray());
    assertThat(after15.get("status").asText()).isEqualTo("NEEDS_REVIEW");
    assertThat(after15.get("reviewRequired").asBoolean()).isTrue();

    var wallet =
        json.readTree(
            mvc.perform(get("/api/v1/wallets/me").with(user(user)))
                .andReturn()
                .getResponse()
                .getContentAsByteArray());
    assertThat(wallet.get("availableBalance").asText()).isEqualTo("20000");
    assertThat(wallet.get("heldBalance").asText()).isEqualTo("80000");
    assertThat(wallet.get("totalBalance").asText()).isEqualTo("100000");

    // IN_APP notification mockbank.needs_review emitted cleanly.
    ownerDb.update(
        "UPDATE outbox_dispatches SET next_at=clock_timestamp()-interval '1 second' WHERE consumer='IN_APP' AND status IN ('READY','RETRY')");
    while (true) {
      var l = outboxStore.claim("IN_APP");
      if (l.isEmpty()) break;
      notificationConsumer.process(l.get());
    }
    var notifs =
        json.readTree(
            mvc.perform(get("/api/v1/notifications").with(user(user)))
                .andReturn()
                .getResponse()
                .getContentAsByteArray());
    assertThat(notifs.get("items").toString()).contains("mockbank.needs_review");

    // Non-admin user receives 403 on console endpoints.
    assertThat(
            mvc.perform(get("/api/v1/console/mock-bank/operations").with(user(user)))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(403);
    assertThat(
            mvc.perform(
                    post("/api/v1/console/mock-bank/operations/" + wId + "/reconcile")
                        .with(user(user))
                        .with(csrf())
                        .contentType("application/json")
                        .content("{\"reason\":\"unauthorized\"}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(403);

    // Operator cannot pass arbitrary status field (400 unknown field).
    assertThat(
            mvc.perform(
                    post("/api/v1/console/mock-bank/operations/" + wId + "/reconcile")
                        .with(user(admin))
                        .with(csrf())
                        .contentType("application/json")
                        .content("{\"reason\":\"force\",\"status\":\"SUCCEEDED\"}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(400);

    // Operator reconcile checks provider (still PENDING), keeps NEEDS_REVIEW + hold intact, audits
    // action!
    var reconcileRes =
        mvc.perform(
                post("/api/v1/console/mock-bank/operations/" + wId + "/reconcile")
                    .with(user(admin))
                    .with(csrf())
                    .contentType("application/json")
                    .content("{\"reason\":\"Kiem tra giao dich qua 15 phut\"}"))
            .andReturn();
    assertThat(reconcileRes.getResponse().getStatus()).isEqualTo(200);
    var recJson = json.readTree(reconcileRes.getResponse().getContentAsByteArray());
    assertThat(recJson.get("operation").get("status").asText()).isEqualTo("NEEDS_REVIEW");
    assertThat(recJson.get("holdBalance").asText()).isEqualTo("80000");

    assertThat(db.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();

    // A new operation keeps its original deadline after the configuration changes.
    Instant acceptedAt = t0.plusSeconds(900);
    doReturn(61L).when(policy).pendingTimeoutSeconds();
    var deposit =
        mvc.perform(
                post("/api/v1/mock-bank/deposits")
                    .with(user(user))
                    .with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content(
                        """
                        {"bankCode":"DEMO_BANK_A","accountLabel":"Custom timeout","amount":"1","currency":"VND","simulationScenario":"TIMEOUT"}
                        """))
            .andReturn();
    assertThat(deposit.getResponse().getStatus()).isEqualTo(202);
    UUID depositId =
        UUID.fromString(
            json.readTree(deposit.getResponse().getContentAsByteArray())
                .path("operationId")
                .asText());
    doReturn(900L).when(policy).pendingTimeoutSeconds();
    assertThat(overdueAt(depositId, acceptedAt.plusSeconds(60))).isFalse();
    assertThat(overdueAt(depositId, acceptedAt.plusSeconds(61))).isTrue();
    doReturn(acceptedAt.plusSeconds(61)).when(clock).instant();
    assertThat(dispatcher.sweepOverduePending()).isEqualTo(1);
    assertThat(overdueAt(depositId, acceptedAt.plusSeconds(61))).isFalse();
    reset(clock);
  }

  private boolean overdueAt(UUID id, Instant asOf) {
    return Boolean.TRUE.equals(
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM reconciliation_findings(?) WHERE check_name='mock_bank_overdue_pending' AND resource_id=?)",
            Boolean.class,
            Timestamp.from(asOf),
            id.toString()));
  }
}
