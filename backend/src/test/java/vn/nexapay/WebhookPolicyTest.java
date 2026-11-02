package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import vn.nexapay.notification.webhook.WebhookPolicy;

class WebhookPolicyTest {
  @Test
  void malformedCredentialBearingConfigurationIsRedactedInTheEntireExceptionChain() {
    var env = new MockEnvironment();
    env.setActiveProfiles("local");
    String url = "https://operator:private-config-value@bad host/api/v1/demo-webhooks/events";
    try {
      new WebhookPolicy(url, url, KEY, env);
      fail("Malformed configuration must fail startup");
    } catch (IllegalArgumentException ex) {
      for (Throwable cause = ex; cause != null; cause = cause.getCause())
        assertThat(cause.toString()).doesNotContain("operator", "private-config-value", "bad host");
    }
  }

  private static final String KEY = "test-only-nexapay-hmac-key-with-32-bytes";

  @Test
  void onlyExplicitLocalLoopbackAndKnownDestinationAreAllowed() {
    String url = "http://127.0.0.1:9999/api/v1/demo-webhooks/events";
    var env = new MockEnvironment();
    env.setActiveProfiles("local");
    var policy = new WebhookPolicy(url, url, KEY, env);
    assertThat(policy.destination("DEMO_MERCHANT").toString()).isEqualTo(url);
    assertThatThrownBy(() -> policy.destination("https://example.test"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new WebhookPolicy(url, "", KEY, env))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new WebhookPolicy(url, url, KEY, new MockEnvironment()))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(policy.toString()).doesNotContain(KEY, "127.0.0.1");
  }

  @Test
  void credentialsQueryFragmentsPrivateAddressesAndWrongPathsAreRejected() {
    var env = new MockEnvironment();
    env.setActiveProfiles("local");
    for (String url :
        java.util.List.of(
            "http://user:pass@127.0.0.1:9999/api/v1/demo-webhooks/events",
            "http://127.0.0.1:9999/api/v1/demo-webhooks/events?x=1",
            "http://127.0.0.1:9999/api/v1/demo-webhooks/events#x",
            "https://192.168.1.2/api/v1/demo-webhooks/events",
            "https://169.254.169.254/api/v1/demo-webhooks/events",
            "https://10.0.0.1/api/v1/demo-webhooks/events",
            "http://127.0.0.1:9999/api/v1/checkout"))
      assertThatThrownBy(() -> new WebhookPolicy(url, url, KEY, env))
          .isInstanceOf(IllegalArgumentException.class);
  }
}
