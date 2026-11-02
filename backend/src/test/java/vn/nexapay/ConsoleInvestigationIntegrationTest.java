package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import vn.nexapay.shared.ActorPrincipal;

class ConsoleInvestigationIntegrationTest extends P1bIntegrationSupport {
  @Test
  void fundingTransferPaymentAndRefundHaveDistinctSourceReferences() throws Exception {
    var op = admin();
    var payer = actor();
    var receiver = actor();
    var business = actor();
    var merchant = merchant(business);
    fund(payer);
    var transfer =
        postJson(
            payer,
            "/transfers",
            UUID.randomUUID(),
            Map.of(
                "destinationWalletId",
                wallets.own(receiver.id()).id().toString(),
                "amount",
                "1000",
                "currency",
                "VND",
                "note",
                "Investigation transfer"));
    assertThat(transfer.getResponse().getStatus()).isEqualTo(201);
    var paid = pay(payer, create(business, merchant, "10000"), UUID.randomUUID(), "10000");
    var payment = paid.path("result").path("paymentId").asText();
    var refund =
        postJson(
            business,
            "/merchants/" + merchant + "/payments/" + payment + "/refunds",
            UUID.randomUUID(),
            Map.of("amount", "1000", "currency", "VND", "note", "Investigation refund"));
    assertThat(refund.getResponse().getStatus()).isEqualTo(201);
    for (String kind : List.of("FUNDING", "TRANSFER", "PAYMENT", "REFUND")) {
      var page =
          getNode(op, "/console/transactions?operationType=" + kind + "&status=SUCCEEDED", 200);
      assertThat(page.path("items").size()).isGreaterThan(0);
      var item = page.path("items").get(0);
      var detail =
          getNode(
              op, "/console/transactions/" + kind + "/" + item.path("operationId").asText(), 200);
      assertThat(detail.path("entries").size()).isEqualTo(2);
      assertThat(detail.path("events").size()).isEqualTo(1);
      assertThat(detail.path("auditIds").size()).isGreaterThan(0);
    }
    healthy();
  }

  ActorPrincipal admin() {
    var a = actor();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','Investigation test','test-operator')",
            Boolean.class,
            a.id());
    return a;
  }

  @Test
  void queryIncludesRejectedAttemptsWithNoInventedCaptureAndCorrectJournalLinks() throws Exception {
    var op = admin();
    var a = actor();
    var mActor = actor();
    var m = merchant(mActor);
    var request = create(mActor, m, "10000");
    var rejected = pay(a, request, UUID.randomUUID(), "10000");
    assertThat(rejected.path("status").asText()).isEqualTo("FAILED");
    UUID attempt =
        db.queryForObject("SELECT id FROM payment_attempts WHERE actor_id=?", UUID.class, a.id());
    var detail = getNode(op, "/console/transactions/PAYMENT/" + attempt, 200);
    assertThat(detail.path("transaction").path("paymentId").isNull()).isTrue();
    assertThat(detail.path("transaction").path("status").asText()).isEqualTo("FAILED");
    assertThat(detail.path("entries").size()).isZero();
    fund(a);
    var captured = pay(a, request, UUID.randomUUID(), "10000");
    UUID payment = UUID.fromString(captured.path("result").path("paymentId").asText());
    var success = getNode(op, "/console/transactions/PAYMENT/" + payment, 200);
    assertThat(success.path("entries").size()).isEqualTo(2);
    assertThat(success.path("events").size()).isEqualTo(1);
    var page =
        getNode(
            op,
            "/console/transactions?operationType=PAYMENT&status=FAILED&transactionId=" + attempt,
            200);
    assertThat(page.path("items").size()).isEqualTo(1);
    assertThat(page.toString() + success)
        .doesNotContain("password", "fingerprint", "command_key", "email", "payload");
    healthy();
  }

  @Test
  void timeAccountFiltersOverviewAndStablePagination() throws Exception {
    var op = admin();
    var a = actor();
    fund(a);
    fund(a);
    var account =
        db.queryForObject(
            "SELECT ledger_account_id FROM wallets WHERE user_id=?", UUID.class, a.id());
    var first =
        getNode(
            op,
            "/console/transactions?operationType=FUNDING&accountId=" + account + "&limit=1",
            200);
    assertThat(first.path("items").size()).isEqualTo(1);
    assertThat(first.path("nextCursor").isTextual()).isTrue();
    var next =
        getNode(
            op,
            "/console/transactions?operationType=FUNDING&accountId="
                + account
                + "&limit=1&cursor="
                + URLEncoder.encode(first.path("nextCursor").asText(), StandardCharsets.UTF_8),
            200);
    assertThat(next.path("items").get(0).path("operationId").asText())
        .isNotEqualTo(first.path("items").get(0).path("operationId").asText());
    getNode(op, "/console/transactions?from=invalid", 400);
    getNode(op, "/console/transactions?operationType=BANK", 400);
    var overview = getNode(op, "/console/overview", 200);
    assertThat(overview.path("moneySucceeded").asLong()).isGreaterThanOrEqualTo(2);
    assertThat(overview.path("users").asLong()).isGreaterThan(0);
    getNode(actor(), "/console/overview", 403);
  }

  @Test
  void investigationReadsAreAuditedOnceWithoutRecursiveAuditSearch() throws Exception {
    var op = admin();
    getNode(op, "/console/transactions", 200);
    long before =
        db.queryForObject(
            "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_AUDIT_QUERIED'",
            Long.class,
            op.id());
    var page =
        getNode(
            op,
            "/console/audit?actorId=" + op.id() + "&action=CONSOLE_TRANSACTIONS_QUERIED&limit=1",
            200);
    assertThat(page.path("items").size()).isEqualTo(1);
    assertThat(page.path("items").get(0).path("action").asText())
        .isEqualTo("CONSOLE_TRANSACTIONS_QUERIED");
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_AUDIT_QUERIED'",
                Long.class,
                op.id()))
        .isEqualTo(before + 1);
    assertThat(page.toString()).doesNotContain("password", "secret", "payload");
    assertThatThrownBy(
            () -> db.update("UPDATE audit_events SET outcome='FAILED' WHERE actor_id=?", op.id()))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
    getNode(op, "/console/audit?limit=101", 400);
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'REVOKE','End investigation','test-operator')",
            Boolean.class,
            op.id());
    getNode(op, "/console/audit", 403);
    getNode(op, "/console/transactions", 403);
  }
}
