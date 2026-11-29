package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.*;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import vn.nexapay.audit.AuditService;
import vn.nexapay.command.CommandStore;
import vn.nexapay.funding.FundingService;
import vn.nexapay.identity.RegistrationTransaction;
import vn.nexapay.shared.*;
import vn.nexapay.wallet.WalletService;

@SpringBootTest(
    properties = {"nexapay.delivery.worker-enabled=false", "nexapay.mockbank.worker-enabled=false"})
@AutoConfigureMockMvc
@ActiveProfiles("local")
abstract class P1bIntegrationSupport {
  static PostgreSQLContainer<?> pg =
      new PostgreSQLContainer<>("postgres:17.7-alpine")
          .withDatabaseName("nexapay")
          .withUsername("nexapay_owner")
          .withPassword("test-owner-only")
          .withInitScript("db/test-roles.sql");

  static {
    pg.start();
  }

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry r) {
    r.add("spring.datasource.url", pg::getJdbcUrl);
    r.add("spring.datasource.username", () -> "nexapay_app");
    r.add("spring.datasource.password", () -> "test-app-only");
    r.add("spring.flyway.user", pg::getUsername);
    r.add("spring.flyway.password", pg::getPassword);
  }

  @Autowired MockMvc mvc;
  @Autowired ObjectMapper json;
  @Autowired JdbcTemplate db;
  @Autowired RegistrationTransaction registration;
  @Autowired FundingService funding;
  @Autowired WalletService wallets;
  @Autowired CommandStore commands;
  @Autowired vn.nexapay.ledger.MoneyPostingService posting;
  @Autowired org.springframework.transaction.PlatformTransactionManager manager;
  @MockitoSpyBean AuditService audit;

  ActorPrincipal actor() {
    String email = UUID.randomUUID() + "@example.test";
    UUID id =
        registration
            .create(
                email, "{bcrypt}test-only-unusable", "Payment demo", UUID.randomUUID().toString())
            .userId();
    return new ActorPrincipal(id, email, "", List.of("INDIVIDUAL"), true);
  }

  JsonNode node(MvcResult r) throws Exception {
    return json.readTree(r.getResponse().getContentAsByteArray());
  }

  MvcResult postJson(ActorPrincipal actor, String path, UUID key, Object body) throws Exception {
    var request =
        post("/api/v1" + path)
            .with(csrf())
            .contentType("application/json")
            .content(json.writeValueAsString(body));
    if (actor != null) request.with(user(actor));
    if (key != null) request.header("Idempotency-Key", key);
    return mvc.perform(request).andReturn();
  }

  UUID merchant(ActorPrincipal a) throws Exception {
    var r = postJson(a, "/merchants", null, Map.of("displayName", "Merchant payment demo"));
    assertThat(r.getResponse().getStatus()).isEqualTo(201);
    return UUID.fromString(node(r).get("id").asText());
  }

  Map<String, Object> requestBody(String amount) {
    return Map.of(
        "amount",
        amount,
        "currency",
        "VND",
        "description",
        "  Cafe\u0301 demo  ",
        "expiryMinutes",
        30);
  }

  JsonNode create(ActorPrincipal a, UUID m, String amount) throws Exception {
    var r =
        postJson(
            a, "/merchants/" + m + "/payment-requests", UUID.randomUUID(), requestBody(amount));
    assertThat(r.getResponse().getStatus()).isEqualTo(201);
    return node(r);
  }

  JsonNode pay(ActorPrincipal a, JsonNode request, UUID key, String amount) throws Exception {
    var r =
        postJson(
            a,
            "/checkout/" + request.get("publicRef").asText() + "/pay",
            key,
            Map.of("amount", amount, "currency", "VND"));
    assertThat(r.getResponse().getStatus()).isIn(201, 422);
    return node(r);
  }

  JsonNode getNode(ActorPrincipal a, String path, int status) throws Exception {
    var req = get("/api/v1" + path);
    if (a != null) req.with(user(a));
    var r = mvc.perform(req).andReturn();
    assertThat(r.getResponse().getStatus()).isEqualTo(status);
    return node(r);
  }

  void fund(ActorPrincipal a) {
    assertThat(funding.fund(a.id(), UUID.randomUUID(), "test").status()).isEqualTo("SUCCEEDED");
  }

  long balance(ActorPrincipal a) {
    return Long.parseLong(wallets.own(a.id()).availableBalance());
  }

  JdbcTemplate owner() {
    return new JdbcTemplate(
        new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
  }

  void healthy() {
    assertThat(db.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();
  }

  protected void drainOutbox(vn.nexapay.notification.OutboxStore store, String consumer) {
    owner()
        .update(
            "UPDATE outbox_dispatches SET next_at=clock_timestamp()-interval '1 second', lease_until=CASE WHEN status='LEASED' THEN clock_timestamp()-interval '1 second' ELSE NULL END WHERE consumer=? AND status IN ('READY','RETRY','LEASED')",
            consumer);
    while (true) {
      var next = store.claim(consumer);
      if (next.isEmpty()) return;
      store.complete(next.get());
    }
  }
}
