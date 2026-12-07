package vn.nexapay.shared;

import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.Locale;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class AndroidAppLinksTest {
  private static final String FINGERPRINT = "a7:" + "bf:".repeat(30) + "76";

  @Test
  void servesDigitalAssetLinksForReleasePackageOnly() throws Exception {
    MockMvcBuilders.standaloneSetup(new AndroidAppLinks(FINGERPRINT))
        .build()
        .perform(get("/.well-known/assetlinks.json"))
        .andExpect(status().isOk())
        .andExpect(content().contentType(MediaType.APPLICATION_JSON))
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].relation[0]").value("delegate_permission/common.handle_all_urls"))
        .andExpect(jsonPath("$[0].target.namespace").value("android_app"))
        .andExpect(jsonPath("$[0].target.package_name").value("vn.nexapay.mobile"))
        .andExpect(
            jsonPath("$[0].target.sha256_cert_fingerprints[0]")
                .value(FINGERPRINT.toUpperCase(Locale.ROOT)));
  }

  @Test
  void rejectsMalformedSigningFingerprints() {
    assertThatIllegalArgumentException().isThrownBy(() -> new AndroidAppLinks("a7:76"));
  }
}
