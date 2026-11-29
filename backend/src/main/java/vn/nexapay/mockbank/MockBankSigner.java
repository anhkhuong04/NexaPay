package vn.nexapay.mockbank;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Clock;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

@Component
public class MockBankSigner {
  private final MockBankPolicy policy;
  private final Clock clock;

  public MockBankSigner(MockBankPolicy policy, Clock clock) {
    this.policy = policy;
    this.clock = clock;
  }

  public String timestamp() {
    return Long.toString(clock.instant().getEpochSecond());
  }

  private byte[] digest(String timestamp, byte[] body) {
    try {
      var mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(policy.callbackKey(), "HmacSHA256"));
      mac.update((timestamp + ".").getBytes(StandardCharsets.UTF_8));
      return mac.doFinal(body);
    } catch (GeneralSecurityException ex) {
      throw new IllegalStateException("HMAC unavailable", ex);
    }
  }

  public String sign(String timestamp, byte[] body) {
    return "v1=" + HexFormat.of().formatHex(digest(timestamp, body));
  }

  public boolean authentic(String timestamp, String signature, byte[] body) {
    if (timestamp == null
        || signature == null
        || !timestamp.matches("[0-9]{1,19}")
        || !signature.matches("v1=[0-9a-fA-F]{64}")) return false;
    try {
      long delta = Math.subtractExact(clock.instant().getEpochSecond(), Long.parseLong(timestamp));
      if (delta > 300 || delta < -300) return false;
      return MessageDigest.isEqual(
          digest(timestamp, body), HexFormat.of().parseHex(signature.substring(3)));
    } catch (IllegalArgumentException | ArithmeticException ex) {
      return false;
    }
  }

  public String sha256Hex(String value) {
    return sha256Hex(value.getBytes(StandardCharsets.UTF_8));
  }

  public String sha256Hex(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException ex) {
      throw new IllegalStateException("SHA-256 unavailable", ex);
    }
  }
}
