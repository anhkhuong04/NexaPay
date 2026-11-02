package vn.nexapay.notification.webhook;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import vn.nexapay.notification.OutboxStore;

@Service
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class WebhookDispatcher {
  private final OutboxStore store;
  private final WebhookTransport transport;
  private final boolean enabled;

  public WebhookDispatcher(
      OutboxStore store,
      WebhookTransport transport,
      @Value("${nexapay.delivery.worker-enabled:true}") boolean enabled) {
    this.store = store;
    this.transport = transport;
    this.enabled = enabled;
  }

  @Scheduled(fixedDelayString = "${nexapay.delivery.poll-ms:1000}")
  public void poll() {
    if (enabled) store.claim("WEBHOOK").ifPresent(this::deliver);
  }

  public void deliver(OutboxStore.Lease lease) {
    if (!lease.consumer().equals("WEBHOOK") || !store.isCurrent(lease)) return;
    WebhookTransport.Outcome outcome;
    try {
      outcome = transport.send(lease);
    } catch (RuntimeException ex) {
      outcome = new WebhookTransport.Outcome(false, null, "DELIVERY_UNAVAILABLE");
    }
    if (outcome.success()) store.complete(lease, outcome.httpStatus());
    else store.fail(lease, outcome.errorCode(), outcome.httpStatus());
  }
}
