package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import vn.nexapay.shared.ApiFailure;
import vn.nexapay.shared.SandboxMerchant;

class SandboxMerchantTest {
  private static final String M_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  private static final String O_ID = "11111111-2222-3333-4444-555555555555";
  private static final String KEY = "sandbox-secret-key-at-least-32-printable-ascii";

  @Test
  void disabledSandboxRejectsAuthenticationAndAllowsAllWebhookMerchants() {
    var env = new MockEnvironment().withProperty("spring.profiles.active", "local");
    var sandbox = new SandboxMerchant(env, false, "", "", "", "");

    assertThatThrownBy(() -> sandbox.authenticate("Bearer " + KEY))
        .isInstanceOfSatisfying(
            ApiFailure.class,
            e -> {
              assertThat(e.status()).isEqualTo(404);
              assertThat(e.code()).isEqualTo("SANDBOX_DISABLED");
            });
    assertThat(sandbox.deliversToConfiguredMerchant(UUID.randomUUID())).isTrue();
  }

  @Test
  void enabledSandboxValidatesKeyAndOriginAndScopesMerchantDelivery() {
    var localEnv = new MockEnvironment();
    localEnv.setActiveProfiles("local");
    var sandbox = new SandboxMerchant(localEnv, true, M_ID, O_ID, KEY, "http://127.0.0.1:18082");

    sandbox.authenticate("Bearer " + KEY);
    UUID ref = UUID.randomUUID();
    assertThat(sandbox.checkoutUrl(ref)).isEqualTo("http://127.0.0.1:18082/pay/" + ref);
    assertThat(sandbox.deliversToConfiguredMerchant(UUID.fromString(M_ID))).isTrue();
    assertThat(sandbox.deliversToConfiguredMerchant(UUID.randomUUID())).isFalse();

    for (String badAuth : new String[] {null, "", KEY, "Bearer wrong-key", "Bearer " + KEY + "x"}) {
      assertThatThrownBy(() -> sandbox.authenticate(badAuth))
          .isInstanceOfSatisfying(
              ApiFailure.class,
              e -> {
                assertThat(e.status()).isEqualTo(401);
                assertThat(e.code()).isEqualTo("INVALID_MERCHANT_KEY");
              });
    }

    var prodEnv = new MockEnvironment();
    assertThat(
            new SandboxMerchant(prodEnv, true, M_ID, O_ID, KEY, "https://pay.nexapay.test")
                .checkoutUrl(ref))
        .isEqualTo("https://pay.nexapay.test/pay/" + ref);

    // Non-local rejects HTTP loopback; local rejects non-loopback HTTP, paths, queries, fragments.
    assertThatThrownBy(
            () -> new SandboxMerchant(prodEnv, true, M_ID, O_ID, KEY, "http://127.0.0.1:18082"))
        .isInstanceOf(IllegalArgumentException.class);
    for (String badOrigin :
        new String[] {
          "http://example.test",
          "https://pay.nexapay.test/subpath",
          "https://pay.nexapay.test?x=1",
          "https://pay.nexapay.test#frag",
          "https://user@pay.nexapay.test"
        }) {
      assertThatThrownBy(() -> new SandboxMerchant(localEnv, true, M_ID, O_ID, KEY, badOrigin))
          .isInstanceOf(IllegalArgumentException.class);
    }

    // Short or non-printable key rejected.
    assertThatThrownBy(
            () ->
                new SandboxMerchant(
                    localEnv, true, M_ID, O_ID, "short-key", "http://127.0.0.1:18082"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                new SandboxMerchant(
                    localEnv,
                    true,
                    M_ID,
                    O_ID,
                    "sandbox-secret-key with space 1234567890",
                    "http://127.0.0.1:18082"))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
