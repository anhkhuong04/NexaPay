package vn.nexapay.notification.webhook.receiver;

import java.time.Clock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import vn.nexapay.shared.ApiFailure;

@Component
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class ReceiverRateLimit {
  private final Clock clock;
  private final int maximum;
  private long window = Long.MIN_VALUE;
  private int used;

  public ReceiverRateLimit(
      Clock clock, @Value("${nexapay.webhook.receiver-requests-per-minute:300}") int maximum) {
    if (maximum < 1 || maximum > 100000)
      throw new IllegalArgumentException("Receiver request budget must be1..100000 per minute");
    this.clock = clock;
    this.maximum = maximum;
  }

  public synchronized void acquire() {
    long minute = Math.floorDiv(clock.instant().getEpochSecond(), 60);
    if (minute != window) {
      window = minute;
      used = 0;
    }
    if (used >= maximum)
      throw new ApiFailure(
          429, "WEBHOOK_RATE_LIMITED", "Receiver đang bận. Hãy thử lại theo lịch delivery.");
    used++;
  }
}
