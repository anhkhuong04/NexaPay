package vn.nexapay.shared;

import java.time.*;

public record TimeWindow(Instant from, Instant to) {
  public static TimeWindow parse(String from, String to) {
    try {
      var start = instant(from, Instant.parse("0001-01-01T00:00:00Z"));
      var end = instant(to, Instant.parse("9999-01-01T00:00:00Z"));
      if (!start.isBefore(end)) throw new IllegalArgumentException();
      return new TimeWindow(start, end);
    } catch (RuntimeException ex) {
      throw new ApiFailure(400, "INVALID_FILTER", "Khoảng thời gian UTC không hợp lệ.");
    }
  }

  private static Instant instant(String text, Instant fallback) {
    if (text == null || text.isEmpty()) return fallback;
    if (text.length() > 64) throw new IllegalArgumentException();
    var value = Instant.parse(text);
    if (value.isBefore(Instant.parse("0001-01-01T00:00:00Z"))
        || value.isAfter(Instant.parse("9999-01-01T00:00:00Z")))
      throw new IllegalArgumentException();
    return value;
  }
}
