package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.time.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.*;
import org.springframework.context.annotation.*;

@SpringBootTest(
    properties = {
      "nexapay.webhook.enabled=true",
      "nexapay.webhook.secret=test-only-nexapay-hmac-key-with-32-bytes",
      "nexapay.webhook.target=http://127.0.0.1:9999/api/v1/demo-webhooks/events",
      "nexapay.webhook.allowed-targets=http://127.0.0.1:9999/api/v1/demo-webhooks/events",
      "nexapay.webhook.receiver-requests-per-minute=1"
    })
@Import(ReceiverRateIntegrationTest.Config.class)
class ReceiverRateIntegrationTest extends P1bIntegrationSupport {
  static class TestClock extends Clock {
    Instant now = Instant.parse("2026-11-03T00:00:05Z");

    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    public Clock withZone(ZoneId z) {
      return this;
    }

    public Instant instant() {
      return now;
    }
  }

  @TestConfiguration
  static class Config {
    @Bean
    @Primary
    TestClock rateClock() {
      return new TestClock();
    }
  }

  @Autowired TestClock clock;

  @Test
  void signatureFailuresAreRateBoundedBeforeParsingOrDatabaseEffectsAndWindowResets()
      throws Exception {
    long inbox = db.queryForObject("SELECT count(*) FROM demo_receiver_inbox", Long.class);
    assertThat(
            mvc.perform(
                    post("/api/v1/demo-webhooks/events")
                        .contentType("application/json")
                        .content("{}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(401);
    assertThat(
            mvc.perform(
                    post("/api/v1/demo-webhooks/events")
                        .contentType("application/json")
                        .content("{}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(429);
    clock.now = clock.now.plusSeconds(60);
    assertThat(
            mvc.perform(
                    post("/api/v1/demo-webhooks/events")
                        .contentType("application/json")
                        .content("{}"))
                .andReturn()
                .getResponse()
                .getStatus())
        .isEqualTo(401);
    assertThat(db.queryForObject("SELECT count(*) FROM demo_receiver_inbox", Long.class))
        .isEqualTo(inbox);
  }
}
