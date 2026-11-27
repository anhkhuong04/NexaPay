package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.util.*;
import org.junit.jupiter.api.Test;

class NotificationIntegrationTest extends P1bIntegrationSupport {
  @org.springframework.beans.factory.annotation.Autowired
  vn.nexapay.notification.NotificationConsumer consumer;

  @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
  vn.nexapay.notification.OutboxStore store;

  @Test
  void projectionAndAckCommitTogether() {
    drainOutbox(store, "IN_APP");
    fund(actor());
    var lease = store.claim("IN_APP").orElseThrow();
    org.mockito.Mockito.doReturn(false).when(store).complete(lease);
    assertThatThrownBy(() -> consumer.process(lease)).isInstanceOf(RuntimeException.class);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM notifications WHERE event_id=?",
                Integer.class,
                lease.eventId()))
        .isZero();
  }

  @Test
  void malformedCursorIsAClientError() throws Exception {
    var a = actor();
    String cursor =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(
                ("bogus|" + UUID.randomUUID()).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    getNode(a, "/notifications?cursor=" + cursor, 400);
  }

  @Test
  void duplicateEventCreatesOneRecipientNotification() throws Exception {
    drainOutbox(store, "IN_APP");
    var a = actor();
    fund(a);
    while (true) {
      var lease = store.claim("IN_APP");
      if (lease.isEmpty()) break;
      consumer.process(lease.orElseThrow());
    }
    var list = getNode(a, "/notifications", 200);
    assertThat(list.get("items").size()).isEqualTo(1);
    UUID id = UUID.fromString(list.get("items").get(0).get("id").asText());
    assertThat(
            postJson(a, "/notifications/" + id + "/read", null, Map.of()).getResponse().getStatus())
        .isEqualTo(204);
    assertThat(
            postJson(a, "/notifications/" + id + "/read", null, Map.of()).getResponse().getStatus())
        .isEqualTo(204);
    assertThat(getNode(a, "/notifications/unread-count", 200).get("count").asInt()).isZero();
    assertThat(
            postJson(actor(), "/notifications/" + id + "/read", null, Map.of())
                .getResponse()
                .getStatus())
        .isEqualTo(404);
  }

  @Test
  void ownedScopeAndReadCsrf() throws Exception {
    var a = actor();
    var b = actor();
    fund(a);
    var list = getNode(a, "/notifications?workspace=PERSONAL", 200);
    assertThat(list.get("items").isArray()).isTrue();
    getNode(null, "/notifications?workspace=PERSONAL", 401);
    getNode(b, "/notifications?workspace=BUSINESS&merchantId=" + UUID.randomUUID(), 404);
    var noCsrf =
        mvc.perform(post("/api/v1/notifications/" + UUID.randomUUID() + "/read").with(user(a)))
            .andReturn();
    assertThat(noCsrf.getResponse().getStatus()).isEqualTo(403);
  }

  @Test
  void workspaceFilterRejectsForgedScope() throws Exception {
    var a = actor();
    getNode(a, "/notifications?workspace=BOGUS", 400);
    getNode(a, "/notifications?workspace=PERSONAL&merchantId=" + UUID.randomUUID(), 400);
    getNode(a, "/notifications?workspace=PERSONAL&limit=101", 400);
  }
}
