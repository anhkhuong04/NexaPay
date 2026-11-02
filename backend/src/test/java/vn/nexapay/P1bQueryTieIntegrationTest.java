package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.*;

@Import(P1bQueryTieIntegrationTest.Config.class)
class P1bQueryTieIntegrationTest extends P1bIntegrationSupport {
  @TestConfiguration
  static class Config {
    @Bean
    @Primary
    Clock queryClock() {
      return Clock.fixed(Instant.parse("2026-11-03T00:00:00Z"), ZoneOffset.UTC);
    }
  }

  @Test
  void equalTimeCursorAndExclusiveUpperBoundDoNotSkipOrDuplicateOperations() throws Exception {
    var actor = actor();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','Cursor test','test-operator')",
            Boolean.class,
            actor.id());
    fund(actor);
    fund(actor);
    UUID account =
        db.queryForObject(
            "SELECT ledger_account_id FROM wallets WHERE user_id=?", UUID.class, actor.id());
    String path = "/console/transactions?operationType=FUNDING&limit=1&accountId=" + account;
    var one = getNode(actor, path, 200);
    var two =
        getNode(
            actor,
            path
                + "&cursor="
                + URLEncoder.encode(one.path("nextCursor").asText(), StandardCharsets.UTF_8),
            200);
    assertThat(one.path("items").get(0).path("createdAt"))
        .isEqualTo(two.path("items").get(0).path("createdAt"));
    assertThat(one.path("items").get(0).path("operationId"))
        .isNotEqualTo(two.path("items").get(0).path("operationId"));
    assertThat(two.path("nextCursor").isNull()).isTrue();
    assertThat(getNode(actor, path + "&to=2026-11-03T00:00:00Z", 200).path("items").size())
        .isZero();
    assertThat(getNode(actor, path + "&from=2026-11-03T00:00:00Z", 200).path("items").size())
        .isEqualTo(1);
    healthy();
  }
}
