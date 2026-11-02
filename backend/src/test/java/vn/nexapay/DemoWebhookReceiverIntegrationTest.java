package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(
    properties = {
      "nexapay.webhook.enabled=true",
      "nexapay.webhook.secret=test-only-nexapay-hmac-key-with-32-bytes",
      "nexapay.webhook.target=http://127.0.0.1:9999/api/v1/demo-webhooks/events",
      "nexapay.webhook.allowed-targets=http://127.0.0.1:9999/api/v1/demo-webhooks/events"
    })
class DemoWebhookReceiverIntegrationTest extends P1bIntegrationSupport {
  static final String SECRET = "test-only-nexapay-hmac-key-with-32-bytes";

  String signature(String timestamp, String body) throws Exception {
    var mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return "v1="
        + HexFormat.of()
            .formatHex(mac.doFinal((timestamp + "." + body).getBytes(StandardCharsets.UTF_8)));
  }

  String payload(UUID id, UUID payment, UUID merchant, long version, boolean refund)
      throws Exception {
    var data = new LinkedHashMap<String, Object>();
    UUID operation = refund ? UUID.randomUUID() : payment;
    data.put("operationId", operation.toString());
    data.put("paymentId", payment.toString());
    data.put("merchantId", merchant.toString());
    data.put("amount", refund ? "3000" : "10000");
    data.put("currency", "VND");
    data.put("refundedAmount", refund ? "3000" : "0");
    data.put("refundStatus", refund ? "PARTIAL" : "NONE");
    if (refund) data.put("refundId", operation.toString());
    else data.put("attemptId", UUID.randomUUID().toString());
    return json.writeValueAsString(
        Map.of(
            "id",
            id.toString(),
            "type",
            refund ? "refund.succeeded" : "payment.succeeded",
            "aggregateType",
            "PAYMENT",
            "aggregateId",
            payment.toString(),
            "aggregateVersion",
            version,
            "occurredAt",
            Instant.now().toString(),
            "schemaVersion",
            1,
            "data",
            data));
  }

  MvcResult send(UUID id, String body, String timestamp, String signature) throws Exception {
    return mvc.perform(
            post("/api/v1/demo-webhooks/events")
                .contentType("application/json")
                .header("X-NexaPay-Event-Id", id)
                .header("X-NexaPay-Timestamp", timestamp)
                .header("X-NexaPay-Signature", signature)
                .content(body.getBytes(StandardCharsets.UTF_8)))
        .andReturn();
  }

  MvcResult send(UUID id, String body) throws Exception {
    String stamp = Long.toString(Instant.now().getEpochSecond());
    return send(id, body, stamp, signature(stamp, body));
  }

  @Test
  void signatureUsesRawBytesAndDuplicateCreatesOneReceiverEffect() throws Exception {
    var owner = actor();
    UUID m = merchant(owner), event = UUID.randomUUID(), payment = UUID.randomUUID();
    String body = " " + payload(event, payment, m, 1, false) + "\n";
    long journals = db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class);
    assertThat(send(event, body).getResponse().getStatus()).isEqualTo(200);
    assertThat(send(event, body).getResponse().getStatus()).isEqualTo(200);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM demo_receiver_inbox WHERE event_id=?", Integer.class, event))
        .isEqualTo(1);
    assertThat(
            db.queryForObject(
                "SELECT aggregate_version FROM demo_receiver_projection WHERE merchant_id=? AND aggregate_id=?",
                Long.class,
                m,
                payment))
        .isEqualTo(1);
    assertThat(db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class))
        .isEqualTo(journals);
  }

  @Test
  void expiredFutureMalformedAndAlteredSignaturesAreRejectedBeforeInbox() throws Exception {
    var a = actor();
    UUID id = UUID.randomUUID();
    String body = payload(id, UUID.randomUUID(), merchant(a), 1, false);
    long now = Instant.now().getEpochSecond();
    for (String stamp :
        List.of(Long.toString(now - 600), Long.toString(now + 600), "9223372036854775807", "-1"))
      assertThat(send(id, body, stamp, signature(stamp, body)).getResponse().getStatus())
          .isEqualTo(401);
    String stamp = Long.toString(now);
    assertThat(send(id, body + " ", stamp, signature(stamp, body)).getResponse().getStatus())
        .isEqualTo(401);
    assertThat(send(id, body, stamp, "v1=not-hex").getResponse().getStatus()).isEqualTo(401);
  }

  @Test
  void eventIdBodyMismatchAndChangedDuplicateAreRejected() throws Exception {
    var a = actor();
    UUID id = UUID.randomUUID(), m = merchant(a), payment = UUID.randomUUID();
    String body = payload(id, payment, m, 1, false);
    assertThat(send(UUID.randomUUID(), body).getResponse().getStatus()).isEqualTo(400);
    assertThat(send(id, body).getResponse().getStatus()).isEqualTo(200);
    assertThat(send(id, body + " ").getResponse().getStatus()).isEqualTo(409);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM demo_receiver_conflicts WHERE event_id=?", Integer.class, id))
        .isEqualTo(1);
  }

  @Test
  void outOfOrderVersionDoesNotRegressReceiverProjection() throws Exception {
    var a = actor();
    UUID m = merchant(a),
        payment = UUID.randomUUID(),
        newer = UUID.randomUUID(),
        older = UUID.randomUUID();
    assertThat(send(newer, payload(newer, payment, m, 2, true)).getResponse().getStatus())
        .isEqualTo(200);
    assertThat(send(older, payload(older, payment, m, 1, false)).getResponse().getStatus())
        .isEqualTo(200);
    assertThat(
            db.queryForObject(
                "SELECT aggregate_version FROM demo_receiver_projection WHERE merchant_id=? AND aggregate_id=?",
                Long.class,
                m,
                payment))
        .isEqualTo(2);
  }

  @Test
  void csrfAndSessionExceptionIsOnlyTheExactSignedPost() throws Exception {
    assertThat(
            mvc.perform(
                    post("/api/v1/demo-webhooks/events")
                        .contentType("application/json")
                        .content("{}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(401);
    assertThat(
            mvc.perform(post("/api/v1/demo-webhooks/events/other").content("{}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(403);
    getNode(null, "/demo-webhooks/events", 401);
    assertThat(
            mvc.perform(post("/api/v1/transfers").contentType("application/json").content("{}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(403);
  }

  @Test
  void schemaDoesNotCoerceNumericTypesOrAcceptOversizedBodies() throws Exception {
    var a = actor();
    UUID id = UUID.randomUUID();
    String body = payload(id, UUID.randomUUID(), merchant(a), 1, false);
    var event = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree(body);
    event.put("schemaVersion", new java.math.BigInteger("4294967297"));
    assertThat(send(id, event.toString()).getResponse().getStatus()).isEqualTo(400);
    event.put("schemaVersion", 1);
    var data = (com.fasterxml.jackson.databind.node.ObjectNode) event.get("data");
    data.put("amount", 10000);
    assertThat(send(id, event.toString()).getResponse().getStatus()).isEqualTo(400);
    assertThat(send(id, body + " ".repeat(9000)).getResponse().getStatus()).isEqualTo(413);
  }
}
