package vn.nexapay.notification.webhook;

import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class WebhookPolicy {
  private final URI target;
  private final byte[] key;

  public WebhookPolicy(
      @Value("${nexapay.webhook.target:}") String target,
      @Value("${nexapay.webhook.allowed-targets:}") String allowed,
      @Value("${nexapay.webhook.secret:}") String secret,
      Environment environment) {
    if (secret.length() < 32
        || secret.isBlank()
        || secret.codePoints().anyMatch(Character::isISOControl))
      throw new IllegalArgumentException(
          "Webhook signing key must be configured (at least32 characters)");
    try {
      this.target = URI.create(target.strip());
      boolean local = environment.matchesProfiles("local");
      var allow =
          Arrays.stream(allowed.split(","))
              .map(String::strip)
              .filter(s -> !s.isEmpty())
              .map(URI::create)
              .toList();
      String host = this.target.getHost();
      String scheme = this.target.getScheme();
      boolean loopback =
          host != null
              && Set.of("localhost", "127.0.0.1", "[::1]", "::1")
                  .contains(host.toLowerCase(Locale.ROOT));
      if (!allow.contains(this.target)
          || host == null
          || this.target.getRawUserInfo() != null
          || this.target.getRawQuery() != null
          || this.target.getRawFragment() != null
          || !"/api/v1/demo-webhooks/events".equals(this.target.getRawPath())
          || this.target.getPort() == 0
          || this.target.getPort() > 65535
          || !("https".equals(scheme) || (local && loopback && "http".equals(scheme))))
        throw new IllegalArgumentException("Webhook target is not an allowed receiver");
      if (!local || !loopback) {
        for (var address : InetAddress.getAllByName(host)) {
          byte[] raw = address.getAddress();
          boolean uniqueLocal = raw.length == 16 && (raw[0] & 0xfe) == 0xfc;
          if (address.isAnyLocalAddress()
              || address.isLoopbackAddress()
              || address.isLinkLocalAddress()
              || address.isSiteLocalAddress()
              || address.isMulticastAddress()
              || uniqueLocal)
            throw new IllegalArgumentException("Public receiver must resolve to a public address");
        }
      }
      this.key = secret.getBytes(StandardCharsets.UTF_8);
    } catch (UnknownHostException ex) {
      throw new IllegalArgumentException("Webhook receiver DNS cannot be resolved");
    } catch (IllegalArgumentException ex) {
      // URI syntax exceptions echo the original configuration, including userinfo.
      // Do not retain that cause or value in startup logs.
      throw new IllegalArgumentException("Webhook target or allowlist is invalid");
    }
  }

  public URI destination(String destinationKey) {
    if (!"DEMO_MERCHANT".equals(destinationKey))
      throw new IllegalArgumentException("Unknown receiver destination");
    return target;
  }

  byte[] signingKey() {
    return key.clone();
  }

  @Override
  public String toString() {
    return "WebhookPolicy[redacted]";
  }
}
