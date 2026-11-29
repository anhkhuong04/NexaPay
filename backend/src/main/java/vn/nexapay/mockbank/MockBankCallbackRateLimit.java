package vn.nexapay.mockbank;

import java.time.Clock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import vn.nexapay.shared.ApiFailure;

@Component
public class MockBankCallbackRateLimit {
  private final Clock clock;
  private final int maximum;
  private long window = Long.MIN_VALUE;
  private int used;

  public MockBankCallbackRateLimit(
      Clock clock, @Value("${nexapay.mockbank.callback-requests-per-minute:300}") int maximum) {
    if (maximum < 1 || maximum > 100000)
      throw new IllegalArgumentException("Callback request budget must be 1..100000 per minute");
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
          429, "MOCK_CALLBACK_RATE_LIMITED", "Callback ngân hàng đang bận. Vui lòng thử lại.");
    used++;
  }
}
