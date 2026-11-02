package vn.nexapay.notification.webhook.receiver;

import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class DemoWebhookController {
  private final DemoWebhookReceiver receiver;
  private final ReceiverRateLimit rate;

  public DemoWebhookController(DemoWebhookReceiver receiver, ReceiverRateLimit rate) {
    this.receiver = receiver;
    this.rate = rate;
  }

  @PostMapping(value = "/api/v1/demo-webhooks/events", consumes = "application/json")
  Map<String, UUID> receive(
      @RequestHeader(value = "X-NexaPay-Event-Id", required = false) String id,
      @RequestHeader(value = "X-NexaPay-Timestamp", required = false) String timestamp,
      @RequestHeader(value = "X-NexaPay-Signature", required = false) String signature,
      @RequestBody(required = false) byte[] body) {
    rate.acquire();
    return Map.of("eventId", receiver.receive(id, timestamp, signature, body));
  }
}
