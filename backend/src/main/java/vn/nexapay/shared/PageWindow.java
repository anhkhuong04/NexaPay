package vn.nexapay.shared;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

public record PageWindow(Instant at, UUID id) {
  public static PageWindow parse(String raw) {
    if (raw == null)
      return new PageWindow(
          Instant.parse("9999-01-01T00:00:00Z"),
          UUID.fromString("ffffffff-ffff-ffff-ffff-ffffffffffff"));
    try {
      if (raw.length() > 200) throw new IllegalArgumentException();
      String[] parts =
          new String(Base64.getUrlDecoder().decode(raw), StandardCharsets.UTF_8).split("\\|", -1);
      if (parts.length != 2) throw new IllegalArgumentException();
      var at = Instant.parse(parts[0]);
      var id = UUID.fromString(parts[1]);
      if (!id.toString().equalsIgnoreCase(parts[1])
          || at.isBefore(Instant.parse("0001-01-01T00:00:00Z"))
          || !at.isBefore(Instant.parse("9999-01-01T00:00:00Z")))
        throw new IllegalArgumentException();
      return new PageWindow(at, id);
    } catch (RuntimeException ex) {
      throw new ApiFailure(400, "INVALID_CURSOR", "Con trỏ trang không hợp lệ.");
    }
  }

  public static String encode(Instant at, UUID id) {
    return Base64.getUrlEncoder()
        .withoutPadding()
        .encodeToString((at + "|" + id).getBytes(StandardCharsets.UTF_8));
  }

  public static void limit(int limit) {
    if (limit < 1 || limit > 100)
      throw new ApiFailure(400, "INVALID_PAGE", "Giới hạn trang cần từ 1 đến 100.");
  }
}
