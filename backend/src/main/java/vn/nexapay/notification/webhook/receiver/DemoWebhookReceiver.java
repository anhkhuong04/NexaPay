package vn.nexapay.notification.webhook.receiver;

import com.fasterxml.jackson.databind.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import vn.nexapay.notification.webhook.WebhookSigner;
import vn.nexapay.shared.ApiFailure;

@Service
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class DemoWebhookReceiver {
  public record Message(
      UUID id, UUID merchant, UUID aggregate, long version, String payload, String hash) {}

  private final WebhookSigner signer;
  private final ReceiverStore store;
  private final ObjectMapper json;

  public DemoWebhookReceiver(WebhookSigner signer, ReceiverStore store, ObjectMapper json) {
    this.signer = signer;
    this.store = store;
    this.json = json;
  }

  public UUID receive(String headerId, String timestamp, String signature, byte[] body) {
    byte[] raw = body == null ? new byte[0] : body;
    if (raw.length > 8192)
      throw new ApiFailure(413, "WEBHOOK_TOO_LARGE", "Nội dung event vượt giới hạn.");
    if (!signer.authentic(timestamp, signature, raw))
      throw new ApiFailure(401, "WEBHOOK_AUTH_INVALID", "Không xác thực được webhook.");
    var message = parse(headerId, raw);
    if (store.accept(message) == ReceiverStore.Result.CONFLICT)
      throw new ApiFailure(
          409, "EVENT_BODY_CONFLICT", "Event ID đã được sử dụng với payload khác.");
    return message.id();
  }

  private Message parse(String header, byte[] raw) {
    try {
      JsonNode event = json.readTree(raw);
      exact(
          event,
          Set.of(
              "id",
              "type",
              "aggregateType",
              "aggregateId",
              "aggregateVersion",
              "occurredAt",
              "schemaVersion",
              "data"));
      UUID id = uuid(event.path("id")), aggregate = uuid(event.path("aggregateId"));
      if (!id.equals(UUID.fromString(header))) throw new IllegalArgumentException();
      if (!event.path("aggregateType").asText().equals("PAYMENT")
          || !event.path("schemaVersion").isIntegralNumber()
          || !event.path("schemaVersion").canConvertToInt()
          || event.path("schemaVersion").asInt() != 1
          || !event.path("aggregateVersion").isIntegralNumber()
          || !event.path("aggregateVersion").canConvertToLong()
          || event.path("aggregateVersion").asLong() < 1) throw new IllegalArgumentException();
      Instant.parse(event.path("occurredAt").asText());
      String type = event.path("type").asText();
      boolean refund = type.equals("refund.succeeded");
      if (!refund && !type.equals("payment.succeeded")) throw new IllegalArgumentException();
      JsonNode data = event.path("data");
      exact(
          data,
          Set.of(
              "operationId",
              "paymentId",
              "merchantId",
              "amount",
              "currency",
              "refundedAmount",
              "refundStatus",
              refund ? "refundId" : "attemptId"));
      UUID merchant = uuid(data.path("merchantId")), operation = uuid(data.path("operationId"));
      if (!aggregate.equals(uuid(data.path("paymentId")))) throw new IllegalArgumentException();
      if (refund) {
        if (!operation.equals(uuid(data.path("refundId")))) throw new IllegalArgumentException();
      } else {
        uuid(data.path("attemptId"));
        if (!operation.equals(aggregate)) throw new IllegalArgumentException();
      }
      long amount = money(data.path("amount"), false),
          refunded = money(data.path("refundedAmount"), true);
      String status = data.path("refundStatus").asText();
      if (!data.path("currency").asText().equals("VND")
          || (!refund && (refunded != 0 || !status.equals("NONE")))
          || (refund && (refunded < amount || !Set.of("PARTIAL", "FULL").contains(status))))
        throw new IllegalArgumentException();
      String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw));
      return new Message(
          id,
          merchant,
          aggregate,
          event.path("aggregateVersion").asLong(),
          new String(raw, StandardCharsets.UTF_8),
          hash);
    } catch (Exception ex) {
      throw new ApiFailure(400, "INVALID_WEBHOOK_EVENT", "Event không đúng schema v1.");
    }
  }

  private static void exact(JsonNode node, Set<String> keys) {
    if (node == null || !node.isObject() || node.size() != keys.size())
      throw new IllegalArgumentException();
    node.fieldNames()
        .forEachRemaining(
            key -> {
              if (!keys.contains(key)) throw new IllegalArgumentException();
            });
  }

  private static UUID uuid(JsonNode node) {
    if (!node.isTextual()) throw new IllegalArgumentException();
    UUID id = UUID.fromString(node.textValue());
    if (!id.toString().equalsIgnoreCase(node.textValue())) throw new IllegalArgumentException();
    return id;
  }

  private static long money(JsonNode node, boolean zero) {
    if (!node.isTextual()
        || !node.textValue()
            .matches(zero ? "0|[1-9][0-9]{0,7}|100000000" : "[1-9][0-9]{0,7}|100000000"))
      throw new IllegalArgumentException();
    return Long.parseLong(node.textValue());
  }
}
