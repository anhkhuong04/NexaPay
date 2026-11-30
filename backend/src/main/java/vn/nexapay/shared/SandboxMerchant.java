package vn.nexapay.shared;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

@Component
public final class SandboxMerchant {
  private final boolean enabled;
  private final UUID merchantId;
  private final UUID ownerId;
  private final byte[] key;
  private final URI origin;

  public SandboxMerchant(
      Environment environment,
      @Value("${nexapay.sandbox.enabled:false}") boolean enabled,
      @Value("${nexapay.sandbox.merchant-id:}") String merchant,
      @Value("${nexapay.sandbox.owner-id:}") String owner,
      @Value("${nexapay.sandbox.key:}") String key,
      @Value("${nexapay.sandbox.checkout-origin:}") String origin) {
    this.enabled = enabled;
    merchantId = enabled ? UUID.fromString(merchant) : null;
    ownerId = enabled ? UUID.fromString(owner) : null;
    this.key = key.getBytes(StandardCharsets.UTF_8);
    this.origin = enabled ? checkoutOrigin(origin, environment.matchesProfiles("local")) : null;
    if (enabled && (key.length() < 32 || key.chars().anyMatch(c -> c <= 32 || c >= 127)))
      throw new IllegalArgumentException(
          "Sandbox key must contain at least 32 printable ASCII characters");
  }

  public void authenticate(String authorization) {
    if (!enabled) throw new ApiFailure(404, "SANDBOX_DISABLED", "Sandbox chưa bật.");
    if (authorization == null
        || !authorization.startsWith("Bearer ")
        || !MessageDigest.isEqual(key, authorization.substring(7).getBytes(StandardCharsets.UTF_8)))
      throw new ApiFailure(401, "INVALID_MERCHANT_KEY", "Merchant credential không hợp lệ.");
  }

  public boolean deliversToConfiguredMerchant(UUID merchant) {
    return !enabled || merchantId.equals(merchant);
  }

  public UUID merchantId() {
    return merchantId;
  }

  public UUID ownerId() {
    return ownerId;
  }

  public String checkoutUrl(UUID ref) {
    return origin.resolve("/pay/" + ref).toString();
  }

  private static URI checkoutOrigin(String value, boolean local) {
    try {
      URI uri = URI.create(value);
      boolean loopback =
          uri.getHost() != null
              && Set.of("localhost", "127.0.0.1", "[::1]").contains(uri.getHost());
      if (uri.getHost() != null
          && ("https".equals(uri.getScheme())
              || (local && loopback && "http".equals(uri.getScheme())))
          && uri.getUserInfo() == null
          && uri.getQuery() == null
          && uri.getFragment() == null
          && Set.of("", "/").contains(uri.getPath())) return uri;
    } catch (IllegalArgumentException ignored) {
      // Configuration diagnostics must avoid echoing untrusted URIs.
    }
    throw new IllegalArgumentException(
        "Sandbox checkout origin must be an HTTPS origin or local loopback");
  }
}
