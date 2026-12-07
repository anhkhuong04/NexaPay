package vn.nexapay.shared;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name = "nexapay.mobile.android-release-sha256")
class AndroidAppLinks {
  private final List<Map<String, Object>> statements;

  AndroidAppLinks(@Value("${nexapay.mobile.android-release-sha256}") String fingerprint) {
    if (!fingerprint.matches("(?i)[0-9a-f]{2}(:[0-9a-f]{2}){31}")) {
      throw new IllegalArgumentException("Android release signing requires a SHA-256 fingerprint.");
    }
    statements =
        List.of(
            Map.of(
                "relation",
                List.of("delegate_permission/common.handle_all_urls"),
                "target",
                Map.of(
                    "namespace",
                    "android_app",
                    "package_name",
                    "vn.nexapay.mobile",
                    "sha256_cert_fingerprints",
                    List.of(fingerprint.toUpperCase(Locale.ROOT)))));
  }

  @GetMapping(value = "/.well-known/assetlinks.json", produces = MediaType.APPLICATION_JSON_VALUE)
  List<Map<String, Object>> statements() {
    return statements;
  }
}
