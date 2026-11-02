package vn.nexapay.shared;

import java.text.Normalizer;
import java.util.Map;

public final class Reason {
  private Reason() {}

  public static String normalize(String raw) {
    if (raw == null || raw.codePoints().anyMatch(Character::isISOControl)) throw invalid();
    String value = Normalizer.normalize(raw.strip(), Normalizer.Form.NFC);
    if (value.isEmpty() || value.codePointCount(0, value.length()) > 500) throw invalid();
    return value;
  }

  private static ApiFailure invalid() {
    return new ApiFailure(
        400,
        "VALIDATION_ERROR",
        "Lý do cần 1–500 ký tự, không chứa ký tự điều khiển.",
        Map.of("reason", "Lý do không hợp lệ"));
  }
}
