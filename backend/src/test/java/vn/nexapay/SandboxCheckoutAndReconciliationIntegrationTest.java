package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;
import vn.nexapay.funding.FundingService;
import vn.nexapay.identity.RegistrationTransaction;
import vn.nexapay.mockbank.MockBankDispatcher;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.notification.webhook.WebhookTransport;
import vn.nexapay.shared.ActorPrincipal;

@SpringBootTest(
    properties = {
      "nexapay.delivery.worker-enabled=false",
      "nexapay.mockbank.worker-enabled=false",
      "nexapay.webhook.enabled=true",
      "nexapay.webhook.target=http://127.0.0.1:18082/api/v1/demo-webhooks/events",
      "nexapay.webhook.allowed-targets=http://127.0.0.1:18082/api/v1/demo-webhooks/events",
      "nexapay.webhook.secret=local-test-only-hmac-key-never-use-publicly",
      "nexapay.sandbox.enabled=true",
      "nexapay.sandbox.merchant-id=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "nexapay.sandbox.owner-id=11111111-2222-3333-4444-555555555555",
      "nexapay.sandbox.key=sandbox-secret-key-at-least-32-printable-ascii",
      "nexapay.sandbox.checkout-origin=http://127.0.0.1:18082"
    })
@AutoConfigureMockMvc
@ActiveProfiles("local")
class SandboxCheckoutAndReconciliationIntegrationTest {
  static final UUID OWNER_ID = UUID.fromString("11111111-2222-3333-4444-555555555555");
  static final UUID MERCHANT_ID = UUID.fromString("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  static final String SANDBOX_KEY = "sandbox-secret-key-at-least-32-printable-ascii";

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
  @Autowired ObjectMapper json;
  @Autowired JdbcTemplate db;
  @Autowired org.springframework.transaction.PlatformTransactionManager txManager;
  @Autowired RegistrationTransaction registration;
  @Autowired FundingService funding;
  @Autowired MockBankDispatcher mockBankDispatcher;
  @Autowired OutboxStore outboxStore;
  @Autowired WebhookTransport webhookTransport;

  JdbcTemplate ownerDb() {
    return new JdbcTemplate(
        new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
  }

  @BeforeEach
  void ensureSandboxMerchantProvisioned() {
    Boolean exists =
        db.queryForObject("SELECT EXISTS(SELECT 1 FROM users WHERE id=?)", Boolean.class, OWNER_ID);
    if (Boolean.TRUE.equals(exists)) return;
    new org.springframework.transaction.support.TransactionTemplate(txManager)
        .executeWithoutResult(
            status -> {
              UUID personalAccount = UUID.randomUUID();
              UUID personalWallet = UUID.randomUUID();
              UUID merchantAccount = UUID.randomUUID();
              UUID merchantWallet = UUID.randomUUID();
              db.update(
                  "INSERT INTO users(id,email,password_hash,status) VALUES (?,'sandbox-owner@example.test','{bcrypt}test-only','ACTIVE')",
                  OWNER_ID);
              db.update("INSERT INTO user_roles(user_id,role) VALUES (?,'INDIVIDUAL')", OWNER_ID);
              db.update("INSERT INTO user_roles(user_id,role) VALUES (?,'MERCHANT')", OWNER_ID);
              db.update(
                  "INSERT INTO profiles(user_id,display_name) VALUES (?,'Sandbox Owner')",
                  OWNER_ID);
              db.update(
                  "INSERT INTO ledger_accounts(id,account_type,currency,status) VALUES (?,'PERSONAL','VND','ACTIVE')",
                  personalAccount);
              db.update(
                  "INSERT INTO wallets(id,user_id,ledger_account_id,currency) VALUES (?,?,?,'VND')",
                  personalWallet,
                  OWNER_ID,
                  personalAccount);
              db.update(
                  "INSERT INTO merchants(id,display_name) VALUES (?,'WorkspaceEcommerce Demo')",
                  MERCHANT_ID);
              db.update(
                  "INSERT INTO merchant_memberships(merchant_id,user_id) VALUES (?,?)",
                  MERCHANT_ID,
                  OWNER_ID);
              db.update(
                  "INSERT INTO ledger_accounts(id,account_type,currency,status) VALUES (?,'MERCHANT','VND','ACTIVE')",
                  merchantAccount);
              db.update(
                  "INSERT INTO wallets(id,merchant_id,ledger_account_id,currency) VALUES (?,?,?,'VND')",
                  merchantWallet,
                  MERCHANT_ID,
                  merchantAccount);
            });
  }

  ActorPrincipal newActor(String displayName) {
    String email = UUID.randomUUID() + "@example.test";
    UUID id =
        registration
            .create(email, "{bcrypt}test-only-unusable", displayName, UUID.randomUUID().toString())
            .userId();
    return new ActorPrincipal(id, email, "", List.of("INDIVIDUAL"), true);
  }

  JsonNode readJson(MvcResult r) throws Exception {
    return json.readTree(r.getResponse().getContentAsByteArray());
  }

  @Test
  void sandboxCheckoutsEnforceBearerAuthIdempotencyCaptureLookupAndWebhookMerchantScoping()
      throws Exception {
    UUID orderId = UUID.randomUUID();
    var body =
        Map.of(
            "externalOrderId", orderId.toString(),
            "amount", "45000",
            "currency", "VND",
            "description", "WorkspaceEcommerce Order #101");

    // 1. Missing or invalid bearer token returns 401 without CSRF requirement.
    assertThat(
            mvc.perform(
                    post("/api/v1/sandbox/checkouts")
                        .header("Idempotency-Key", orderId)
                        .contentType("application/json")
                        .content(json.writeValueAsString(body)))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(401);
    assertThat(
            mvc.perform(
                    post("/api/v1/sandbox/checkouts")
                        .header("Authorization", "Bearer wrong-key")
                        .header("Idempotency-Key", orderId)
                        .contentType("application/json")
                        .content(json.writeValueAsString(body)))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(401);

    // 2. Idempotency-Key mismatch with externalOrderId returns 400 INVALID_ORDER_KEY.
    var badKey =
        mvc.perform(
                post("/api/v1/sandbox/checkouts")
                    .header("Authorization", "Bearer " + SANDBOX_KEY)
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content(json.writeValueAsString(body)))
            .andReturn();
    assertThat(badKey.getResponse().getStatus()).isEqualTo(400);
    assertThat(readJson(badKey).get("code").asText()).isEqualTo("INVALID_ORDER_KEY");

    // 3. Create checkout session -> 200 OK, and idempotent replay returns identical session.
    var createdRes =
        mvc.perform(
                post("/api/v1/sandbox/checkouts")
                    .header("Authorization", "Bearer " + SANDBOX_KEY)
                    .header("Idempotency-Key", orderId)
                    .contentType("application/json")
                    .content(json.writeValueAsString(body)))
            .andReturn();
    assertThat(createdRes.getResponse().getStatus()).isEqualTo(200);
    JsonNode created = readJson(createdRes);
    assertThat(created.get("externalOrderId").asText()).isEqualTo(orderId.toString());
    assertThat(created.get("status").asText()).isEqualTo("PENDING");
    assertThat(created.get("amount").asText()).isEqualTo("45000");
    assertThat(created.get("paymentId").isNull()).isTrue();
    String checkoutUrl = created.get("checkoutUrl").asText();
    assertThat(checkoutUrl).startsWith("http://127.0.0.1:18082/pay/");
    String publicRef = checkoutUrl.substring(checkoutUrl.lastIndexOf('/') + 1);

    var replayRes =
        mvc.perform(
                post("/api/v1/sandbox/checkouts")
                    .header("Authorization", "Bearer " + SANDBOX_KEY)
                    .header("Idempotency-Key", orderId)
                    .contentType("application/json")
                    .content(json.writeValueAsString(body)))
            .andReturn();
    assertThat(replayRes.getResponse().getStatus()).isEqualTo(200);
    assertThat(readJson(replayRes)).isEqualTo(created);

    // 4. Changed intent for same orderId returns 409 IDEMPOTENCY_CONFLICT.
    var conflictRes =
        mvc.perform(
                post("/api/v1/sandbox/checkouts")
                    .header("Authorization", "Bearer " + SANDBOX_KEY)
                    .header("Idempotency-Key", orderId)
                    .contentType("application/json")
                    .content(
                        json.writeValueAsString(
                            Map.of(
                                "externalOrderId", orderId.toString(),
                                "amount", "50000",
                                "currency", "VND",
                                "description", "WorkspaceEcommerce Order #101"))))
            .andReturn();
    assertThat(conflictRes.getResponse().getStatus()).isEqualTo(409);

    // 5. GET /checkouts/{orderId} returns session; unknown orderId returns 404.
    var readPending =
        mvc.perform(
                get("/api/v1/sandbox/checkouts/" + orderId)
                    .header("Authorization", "Bearer " + SANDBOX_KEY))
            .andReturn();
    assertThat(readPending.getResponse().getStatus()).isEqualTo(200);
    assertThat(readJson(readPending)).isEqualTo(created);
    assertThat(
            mvc.perform(
                    get("/api/v1/sandbox/checkouts/" + UUID.randomUUID())
                        .header("Authorization", "Bearer " + SANDBOX_KEY))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(404);

    // 6. Buyer pays checkout; GET /checkouts/{orderId} and GET /payments/{paymentId} return PAID
    // capture.
    var buyer = newActor("Sandbox Buyer");
    funding.fund(buyer.id(), UUID.randomUUID(), "sandbox-fund");
    var payRes =
        mvc.perform(
                post("/api/v1/checkout/" + publicRef + "/pay")
                    .with(user(buyer))
                    .with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content("{\"amount\":\"45000\",\"currency\":\"VND\"}"))
            .andReturn();
    assertThat(payRes.getResponse().getStatus()).isEqualTo(201);
    UUID paymentId = UUID.fromString(readJson(payRes).get("result").get("paymentId").asText());

    var readPaid =
        mvc.perform(
                get("/api/v1/sandbox/checkouts/" + orderId)
                    .header("Authorization", "Bearer " + SANDBOX_KEY))
            .andReturn();
    assertThat(readPaid.getResponse().getStatus()).isEqualTo(200);
    assertThat(readJson(readPaid).get("status").asText()).isEqualTo("PAID");
    assertThat(readJson(readPaid).get("paymentId").asText()).isEqualTo(paymentId.toString());

    var captureRes =
        mvc.perform(
                get("/api/v1/sandbox/payments/" + paymentId)
                    .header("Authorization", "Bearer " + SANDBOX_KEY))
            .andReturn();
    assertThat(captureRes.getResponse().getStatus()).isEqualTo(200);
    JsonNode capture = readJson(captureRes);
    assertThat(capture.get("externalOrderId").asText()).isEqualTo(orderId.toString());
    assertThat(capture.get("paymentId").asText()).isEqualTo(paymentId.toString());
    assertThat(capture.get("amount").asText()).isEqualTo("45000");

    // Configured sandbox merchant payment enqueues WEBHOOK dispatch.
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM outbox_dispatches d JOIN outbox_events e ON e.id=d.event_id WHERE d.consumer='WEBHOOK' AND e.aggregate_id=?",
                Long.class,
                paymentId))
        .isEqualTo(1L);

    // Non-sandbox merchant payment does NOT enqueue WEBHOOK dispatch, and WebhookTransport blocks
    // other merchants.
    var otherOwner = newActor("Other Merchant Owner");
    var otherMerchantRes =
        mvc.perform(
                post("/api/v1/merchants")
                    .with(user(otherOwner))
                    .with(csrf())
                    .contentType("application/json")
                    .content("{\"displayName\":\"Other Merchant\"}"))
            .andReturn();
    UUID otherMerchantId = UUID.fromString(readJson(otherMerchantRes).get("id").asText());
    var otherReqRes =
        mvc.perform(
                post("/api/v1/merchants/" + otherMerchantId + "/payment-requests")
                    .with(user(otherOwner))
                    .with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content(
                        "{\"amount\":\"10000\",\"currency\":\"VND\",\"description\":\"Other\",\"expiryMinutes\":30}"))
            .andReturn();
    String otherRef = readJson(otherReqRes).get("publicRef").asText();
    var otherPayRes =
        mvc.perform(
                post("/api/v1/checkout/" + otherRef + "/pay")
                    .with(user(buyer))
                    .with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID())
                    .contentType("application/json")
                    .content("{\"amount\":\"10000\",\"currency\":\"VND\"}"))
            .andReturn();
    UUID otherPaymentId =
        UUID.fromString(readJson(otherPayRes).get("result").get("paymentId").asText());
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM outbox_dispatches d JOIN outbox_events e ON e.id=d.event_id WHERE d.consumer='WEBHOOK' AND e.aggregate_id=?",
                Long.class,
                otherPaymentId))
        .isZero();
    assertThat(
            mvc.perform(
                    get("/api/v1/sandbox/payments/" + otherPaymentId)
                        .header("Authorization", "Bearer " + SANDBOX_KEY))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(404);

    var blockedOutcome =
        webhookTransport.send(
            new OutboxStore.Lease(
                UUID.randomUUID(),
                UUID.randomUUID(),
                "WEBHOOK",
                UUID.randomUUID(),
                1,
                1,
                "{}",
                "DEMO_MERCHANT",
                otherMerchantId));
    assertThat(blockedOutcome.success()).isFalse();
    assertThat(blockedOutcome.errorCode()).isEqualTo("DESTINATION_BLOCKED");

    assertThat(db.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();
  }

  @Test
  void consoleReconciliationEnforcesAdminAndReportsOverduePendingUntilSwept() throws Exception {
    var regular = newActor("Regular User");
    var admin = newActor("Reconcile Admin");
    ownerDb()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','P2 reconciliation test','test-suite') IS NULL",
            Boolean.class,
            admin.id());

    assertThat(
            mvc.perform(get("/api/v1/console/reconciliation"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(401);
    assertThat(
            mvc.perform(get("/api/v1/console/reconciliation").with(user(regular)))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(403);

    var cleanSnapRes =
        mvc.perform(get("/api/v1/console/reconciliation").with(user(admin))).andReturn();
    assertThat(cleanSnapRes.getResponse().getStatus()).isEqualTo(200);
    JsonNode cleanSnap = readJson(cleanSnapRes);
    assertThat(cleanSnap.get("totalFindings").asLong()).isZero();
    assertThat(cleanSnap.get("findings")).isEmpty();

    // Insert a pending deposit that is already overdue by 10 seconds to verify overdue finding
    // detection
    UUID overdueOpId = UUID.randomUUID();
    UUID walletId =
        db.queryForObject("SELECT id FROM wallets WHERE user_id=?", UUID.class, regular.id());
    UUID accountId =
        db.queryForObject(
            "SELECT ledger_account_id FROM wallets WHERE user_id=?", UUID.class, regular.id());
    Timestamp overdueAt = Timestamp.from(Instant.now().minusSeconds(910));
    new org.springframework.transaction.support.TransactionTemplate(txManager)
        .executeWithoutResult(
            status -> {
              db.update(
                  """
                  INSERT INTO mock_bank_operations(
                    id,command_key,actor_id,wallet_id,account_id,operation_type,bank_code,
                    account_label,amount,currency,request_hash,acceptance_status,acceptance_payload,
                    status,simulation_scenario,pending_timeout_seconds,created_at,updated_at
                  ) VALUES (?,?,?,?,?,'MOCK_DEPOSIT','DEMO_BANK_A','Overdue Check',50000,'VND',repeat('a',64),202,'{}','PENDING','TIMEOUT',900,?,?)
                  """,
                  overdueOpId,
                  UUID.randomUUID(),
                  regular.id(),
                  walletId,
                  accountId,
                  overdueAt,
                  overdueAt);
              db.update(
                  "INSERT INTO mock_bank_outbox(id,operation_id,status,cycle,attempts,next_at,created_at,updated_at) VALUES (?,?,'COMPLETED',1,1,?,?,?)",
                  UUID.randomUUID(),
                  overdueOpId,
                  overdueAt,
                  overdueAt,
                  overdueAt);
            });

    var overdueSnapRes =
        mvc.perform(get("/api/v1/console/reconciliation").with(user(admin))).andReturn();
    assertThat(overdueSnapRes.getResponse().getStatus()).isEqualTo(200);
    JsonNode overdueSnap = readJson(overdueSnapRes);
    assertThat(overdueSnap.get("totalFindings").asLong()).isEqualTo(1L);
    assertThat(overdueSnap.get("findings").get(0).get("check").asText())
        .isEqualTo("mock_bank_overdue_pending");
    assertThat(overdueSnap.get("findings").get(0).get("resourceId").asText())
        .isEqualTo(overdueOpId.toString());
    assertThat(overdueSnap.get("oldestPendingSeconds").asLong()).isGreaterThanOrEqualTo(900L);

    // Sweeping overdue pending transitions it to NEEDS_REVIEW and clears reconciliation findings!
    assertThat(mockBankDispatcher.sweepOverduePending()).isGreaterThanOrEqualTo(1);

    var afterSweepRes =
        mvc.perform(get("/api/v1/console/reconciliation").with(user(admin))).andReturn();
    assertThat(afterSweepRes.getResponse().getStatus()).isEqualTo(200);
    JsonNode afterSweep = readJson(afterSweepRes);
    assertThat(afterSweep.get("totalFindings").asLong()).isZero();
    assertThat(afterSweep.get("needsReview").asLong()).isGreaterThanOrEqualTo(1L);
  }
}
