package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.shared.ActorPrincipal;

@org.springframework.boot.test.context.SpringBootTest(
    properties = {
      "nexapay.webhook.enabled=true",
      "nexapay.webhook.secret=test-only-nexapay-hmac-key-with-32-bytes",
      "nexapay.webhook.target=http://127.0.0.1:9999/api/v1/demo-webhooks/events",
      "nexapay.webhook.allowed-targets=http://127.0.0.1:9999/api/v1/demo-webhooks/events"
    })
class DeliveryOperationsIntegrationTest extends P1bIntegrationSupport {
  @Autowired OutboxStore store;
  @Autowired vn.nexapay.notification.DeliveryOperations operations;

  @Test
  void failedAuditRollsBackRecovery() throws Exception {
    var a = admin();
    var id = delivery(actor());
    fail(id);
    var target =
        org.springframework.test.util.AopTestUtils
            .<vn.nexapay.audit.AuditService>getUltimateTargetObject(audit);
    org.mockito.Mockito.doThrow(new IllegalStateException("test audit unavailable"))
        .when(target)
        .sensitive(
            org.mockito.ArgumentMatchers.eq(a.id()),
            org.mockito.ArgumentMatchers.eq("DELIVERY_RETRIED"),
            org.mockito.ArgumentMatchers.eq(id),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyString());
    try {
      assertThatThrownBy(() -> operations.retry(a.id(), id, "recover", "test"))
          .isInstanceOf(IllegalStateException.class);
    } finally {
      org.mockito.Mockito.reset(target);
    }
    assertThat(
            db.queryForObject("SELECT status FROM outbox_dispatches WHERE id=?", String.class, id))
        .isEqualTo("FAILED");
    assertThat(
            db.queryForObject("SELECT cycle FROM outbox_dispatches WHERE id=?", Integer.class, id))
        .isEqualTo(1);
  }

  @Test
  void ownerSeesOnlyOwnWebhookAndAllAttemptCycles() throws Exception {
    var merchantActor = actor();
    var merchant = merchant(merchantActor);
    var payer = actor();
    fund(payer);
    var receipt = pay(payer, create(merchantActor, merchant, "10000"), UUID.randomUUID(), "10000");
    UUID id =
        db.queryForObject(
            "SELECT d.id FROM outbox_dispatches d JOIN outbox_events e ON e.id=d.event_id WHERE e.merchant_id=? AND d.consumer='WEBHOOK'",
            UUID.class,
            merchant);
    var item = getNode(merchantActor, "/merchants/" + merchant + "/deliveries/" + id, 200);
    assertThat(item.path("aggregateId").asText())
        .isEqualTo(receipt.path("result").path("paymentId").asText());
    getNode(
        merchantActor,
        "/merchants/" + merchant + "/deliveries/" + id + "/attempts?cursor=broken",
        400);
    var other = admin();
    var otherMerchant = merchant(other);
    getNode(other, "/merchants/" + otherMerchant + "/deliveries/" + id, 404);
    getNode(other, "/merchants/" + merchant + "/deliveries/" + id, 404);
    getNode(other, "/console/deliveries/" + id, 200);
  }

  ActorPrincipal admin() {
    var a = actor();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','Delivery investigation','test-operator')",
            Boolean.class,
            a.id());
    return a;
  }

  UUID delivery(ActorPrincipal a) {
    drainOutbox(store, "IN_APP");
    fund(a);
    return db.queryForObject(
        "SELECT d.id FROM outbox_dispatches d JOIN event_recipients r ON r.event_id=d.event_id WHERE r.user_id=? ORDER BY d.id LIMIT 1",
        UUID.class,
        a.id());
  }

  void fail(UUID id) {
    // Drive the real lease/failure lifecycle; only advance scheduled time in the test DB.
    while (!db.queryForObject(
        "SELECT status='FAILED' FROM outbox_dispatches WHERE id=?", Boolean.class, id)) {
      owner()
          .update(
              "UPDATE outbox_dispatches SET next_at=clock_timestamp()-interval '1 second' WHERE id=?",
              id);
      var lease = store.claim("IN_APP").orElseThrow();
      assertThat(lease.id()).isEqualTo(id);
      store.fail(lease, "PROJECTION_UNAVAILABLE");
    }
  }

  @Test
  void currentAdminCanInspectSafePagedAttemptsAndRetryFailedInternalDelivery() throws Exception {
    var a = admin();
    var id = delivery(actor());
    fail(id);
    var detail = getNode(a, "/console/deliveries/" + id, 200);
    assertThat(detail.path("channel").asText()).isEqualTo("IN_APP");
    assertThat(detail.toString()).doesNotContain("payload", "leaseToken", "secret");
    var page = getNode(a, "/console/deliveries/" + id + "/attempts?limit=3", 200);
    assertThat(page.path("items").size()).isEqualTo(3);
    assertThat(page.path("nextCursor").isTextual()).isTrue();
    var retry =
        postJson(
            a,
            "/console/deliveries/" + id + "/retry",
            null,
            Map.of("reason", "  Recover notification  "));
    assertThat(retry.getResponse().getStatus()).isEqualTo(200);
    assertThat(node(retry).path("cycle").asInt()).isEqualTo(2);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM dispatch_attempts WHERE dispatch_id=?", Integer.class, id))
        .isEqualTo(8);
    assertThat(
            db.queryForObject(
                "SELECT reason FROM audit_events WHERE action='DELIVERY_RETRIED' AND resource_id=?",
                String.class,
                id))
        .isEqualTo("Recover notification");
    healthy();
  }

  @Test
  void concurrentRetryOpensOneCycleAndOneAuditWithoutNewMoneyOrEvent() throws Exception {
    var a = admin();
    var id = delivery(actor());
    fail(id);
    long events = db.queryForObject("SELECT count(*) FROM outbox_events", Long.class);
    long journals = db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class);
    try (var pool = Executors.newFixedThreadPool(2)) {
      var start = new CountDownLatch(1);
      var task =
          (Callable<Integer>)
              () -> {
                start.await();
                return postJson(
                        a,
                        "/console/deliveries/" + id + "/retry",
                        null,
                        Map.of("reason", "Recover"))
                    .getResponse()
                    .getStatus();
              };
      var one = pool.submit(task);
      var two = pool.submit(task);
      start.countDown();
      assertThat(one.get(10, TimeUnit.SECONDS)).isEqualTo(200);
      assertThat(two.get(10, TimeUnit.SECONDS)).isEqualTo(200);
    }
    assertThat(
            db.queryForObject("SELECT cycle FROM outbox_dispatches WHERE id=?", Integer.class, id))
        .isEqualTo(2);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE action='DELIVERY_RETRIED' AND resource_id=?",
                Integer.class,
                id))
        .isEqualTo(1);
    assertThat(db.queryForObject("SELECT count(*) FROM outbox_events", Long.class))
        .isEqualTo(events);
    assertThat(db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class))
        .isEqualTo(journals);
  }

  @Test
  void reasonCsrfLiveRoleAndStateAreAuthoritative() throws Exception {
    var a = admin();
    var id = delivery(actor());
    assertThat(
            postJson(a, "/console/deliveries/" + id + "/retry", null, Map.of("reason", "recover"))
                .getResponse()
                .getStatus())
        .isEqualTo(409);
    fail(id);
    assertThat(
            postJson(a, "/console/deliveries/" + id + "/retry", null, Map.of("reason", " "))
                .getResponse()
                .getStatus())
        .isEqualTo(400);
    assertThat(
            mvc.perform(
                    post("/api/v1/console/deliveries/" + id + "/retry")
                        .with(user(a))
                        .contentType("application/json")
                        .content("{\"reason\":\"recover\"}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(403);
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'REVOKE','Role removed','test-operator')",
            Boolean.class,
            a.id());
    assertThat(
            postJson(a, "/console/deliveries/" + id + "/retry", null, Map.of("reason", "recover"))
                .getResponse()
                .getStatus())
        .isEqualTo(403);
    assertThat(
            db.queryForObject("SELECT cycle FROM outbox_dispatches WHERE id=?", Integer.class, id))
        .isEqualTo(1);
  }

  @Test
  void merchantCannotReadInternalOrOtherMerchantDeliveries() throws Exception {
    var a = actor();
    var m = merchant(a);
    var id = delivery(a);
    assertThat(getNode(a, "/merchants/" + m + "/deliveries", 200).path("items").size()).isZero();
    getNode(a, "/merchants/" + m + "/deliveries/" + id, 404);
    getNode(actor(), "/merchants/" + m + "/deliveries", 404);
    getNode(a, "/console/deliveries", 403);
    getNode(admin(), "/console/deliveries?status=INVALID", 400);
  }
}
