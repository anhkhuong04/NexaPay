package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import vn.nexapay.shared.ActorPrincipal;

class P1bReleaseIntegrationTest extends P1bIntegrationSupport {
  ActorPrincipal admin() {
    var a = actor();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','Release race test','test-operator')",
            Boolean.class,
            a.id());
    return a;
  }

  record Intent(ActorPrincipal actor, UUID wallet, String path, Map<String, Object> body) {}

  Intent intent(String kind) throws Exception {
    var payer = actor();
    fund(payer);
    var business = actor();
    var merchant = merchant(business);
    var request = create(business, merchant, "10000");
    return switch (kind) {
      case "TRANSFER" ->
          new Intent(
              payer,
              wallets.own(payer.id()).id(),
              "/transfers",
              Map.of(
                  "destinationWalletId",
                  wallets.own(business.id()).id().toString(),
                  "amount",
                  "1000",
                  "currency",
                  "VND",
                  "note",
                  "Release race"));
      case "PAYMENT" ->
          new Intent(
              payer,
              wallets.own(payer.id()).id(),
              "/checkout/" + request.path("publicRef").asText() + "/pay",
              Map.of("amount", "10000", "currency", "VND"));
      default -> {
        var capture = pay(payer, request, UUID.randomUUID(), "10000");
        yield new Intent(
            business,
            wallets.merchant(merchant).id(),
            "/merchants/"
                + merchant
                + "/payments/"
                + capture.path("result").path("paymentId").asText()
                + "/refunds",
            Map.of("amount", "1000", "currency", "VND", "note", "Release race"));
      }
    };
  }

  Map<String, String> lock() {
    return Map.of(
        "expectedStatus", "ACTIVE", "status", "LOCKED", "reason", "Release race investigation");
  }

  @ParameterizedTest
  @ValueSource(strings = {"TRANSFER", "PAYMENT", "REFUND"})
  void acceptedMoneyCommitsBeforeCompetingAdminLock(String kind) throws Exception {
    var operator = admin();
    var intent = intent(kind);
    var held = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    var target =
        org.springframework.test.util.AopTestUtils
            .<vn.nexapay.audit.AuditService>getUltimateTargetObject(audit);
    doAnswer(
            inv -> {
              held.countDown();
              if (!release.await(5, TimeUnit.SECONDS))
                throw new IllegalStateException("race latch timeout");
              return inv.callRealMethod();
            })
        .when(target)
        .money(eq(intent.actor().id()), eq(kind), any(UUID.class), eq("SUCCEEDED"), anyString());
    try (var pool = Executors.newFixedThreadPool(2)) {
      var money =
          pool.submit(
              () -> postJson(intent.actor(), intent.path(), UUID.randomUUID(), intent.body()));
      assertThat(held.await(5, TimeUnit.SECONDS)).isTrue();
      var status =
          pool.submit(
              () ->
                  postJson(
                      operator, "/console/wallets/" + intent.wallet() + "/status", null, lock()));
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
      boolean waiting = false;
      while (System.nanoTime() < deadline) {
        if (db.queryForObject(
                "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%change_customer_wallet_status%'",
                Integer.class)
            > 0) {
          waiting = true;
          break;
        }
        Thread.sleep(10);
      }
      assertThat(waiting).isTrue();
      release.countDown();
      var result = money.get(5, TimeUnit.SECONDS);
      assertThat(result.getResponse().getStatus()).isEqualTo(201);
      var locked = status.get(5, TimeUnit.SECONDS);
      assertThat(locked.getResponse().getStatus())
          .withFailMessage("Wallet lock failed: %s", locked.getResolvedException())
          .isEqualTo(200);
      assertThat(
              db.queryForObject(
                  "SELECT a.occurred_at>=m.occurred_at FROM audit_events a JOIN audit_events m ON m.resource_id=? WHERE a.resource_id=? AND a.action='WALLET_STATUS_CHANGED'",
                  Boolean.class,
                  UUID.fromString(node(result).path("resourceId").asText()),
                  intent.wallet()))
          .isTrue();
      healthy();
    } finally {
      release.countDown();
      reset(target);
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"TRANSFER", "PAYMENT", "REFUND"})
  void adminLockBeforeIntentProducesTerminalBusinessRejection(String kind) throws Exception {
    var operator = admin();
    var intent = intent(kind);
    assertThat(
            postJson(operator, "/console/wallets/" + intent.wallet() + "/status", null, lock())
                .getResponse()
                .getStatus())
        .isEqualTo(200);
    long journals = db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class);
    long events = db.queryForObject("SELECT count(*) FROM outbox_events", Long.class);
    var result = postJson(intent.actor(), intent.path(), UUID.randomUUID(), intent.body());
    assertThat(result.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(result).path("status").asText()).isEqualTo("FAILED");
    assertThat(db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class))
        .isEqualTo(journals);
    assertThat(db.queryForObject("SELECT count(*) FROM outbox_events", Long.class))
        .isEqualTo(events);
    healthy();
  }

  @Test
  void refundReturnsToOriginalPayerEvenWhenAdminLockedThatDestination() throws Exception {
    var operator = admin();
    var payer = actor();
    fund(payer);
    var owner = actor();
    var merchant = merchant(owner);
    var capture = pay(payer, create(owner, merchant, "10000"), UUID.randomUUID(), "10000");
    assertThat(
            postJson(
                    operator,
                    "/console/wallets/" + wallets.own(payer.id()).id() + "/status",
                    null,
                    lock())
                .getResponse()
                .getStatus())
        .isEqualTo(200);
    var result =
        postJson(
            owner,
            "/merchants/"
                + merchant
                + "/payments/"
                + capture.path("result").path("paymentId").asText()
                + "/refunds",
            UUID.randomUUID(),
            Map.of("amount", "1000", "currency", "VND", "note", "Original payer recovery"));
    assertThat(result.getResponse().getStatus()).isEqualTo(201);
    assertThat(balance(payer)).isEqualTo(91000);
    assertThat(wallets.own(payer.id()).status()).isEqualTo("LOCKED");
    healthy();
  }
}
