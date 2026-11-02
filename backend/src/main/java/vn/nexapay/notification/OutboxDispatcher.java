package vn.nexapay.notification;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.*;

@Configuration
@EnableScheduling
@ConditionalOnProperty(
    name = "nexapay.delivery.worker-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class OutboxDispatcher {
  private final OutboxStore store;
  private final NotificationConsumer consumer;

  public OutboxDispatcher(OutboxStore store, NotificationConsumer consumer) {
    this.store = store;
    this.consumer = consumer;
  }

  @Scheduled(fixedDelayString = "${nexapay.delivery.poll-ms:1000}")
  public void poll() {
    for (int i = 0; i < 25; i++) {
      var lease = store.claim("IN_APP");
      if (lease.isEmpty()) return;
      try {
        consumer.process(lease.get());
      } catch (RuntimeException ex) {
        store.fail(lease.get(), "PROJECTION_UNAVAILABLE");
      }
    }
  }
}
