package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;
import java.util.concurrent.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.shared.ActorPrincipal;

class OutboxLeaseIntegrationTest extends P1bIntegrationSupport {
  @Autowired OutboxStore store;

  @BeforeEach
  void cleanInAppQueue() {
    drainOutbox(store, "IN_APP");
  }

  UUID dispatch(ActorPrincipal a) {
    return db.queryForObject(
        "SELECT d.id FROM outbox_dispatches d JOIN event_recipients r ON r.event_id=d.event_id WHERE r.user_id=? AND d.consumer='IN_APP' ORDER BY d.id LIMIT 1",
        UUID.class,
        a.id());
  }

  @Test
  void twoWorkersClaimDisjointLeases() throws Exception {
    fund(actor());
    fund(actor());
    var pool = Executors.newFixedThreadPool(2);
    try {
      var a = pool.submit(() -> store.claim("IN_APP"));
      var b = pool.submit(() -> store.claim("IN_APP"));
      assertThat(a.get()).isPresent();
      assertThat(b.get()).isPresent();
      assertThat(a.get().orElseThrow().id()).isNotEqualTo(b.get().orElseThrow().id());
    } finally {
      pool.shutdownNow();
    }
  }

  @Test
  void expiredLeaseRecoversAndStaleTokenCannotAcknowledge() {
    var a = actor();
    fund(a);
    var expected = dispatch(a);
    var claim = store.claim("IN_APP");
    assertThat(claim).isPresent();
    var first = claim.orElseThrow();
    assertThat(first.id()).isEqualTo(expected);
    owner()
        .update(
            "UPDATE outbox_dispatches SET lease_until=clock_timestamp()-interval '1 second' WHERE id=?",
            first.id());
    var next = store.claim("IN_APP");
    assertThat(next).isPresent();
    assertThat(next.orElseThrow().id()).isEqualTo(first.id());
    assertThat(store.complete(first)).isFalse();
    assertThat(store.complete(next.orElseThrow())).isTrue();
  }

  @Test
  void failureIsRetriedAndEightAttemptsAreBounded() {
    var a = actor();
    fund(a);
    var expected = dispatch(a);
    var current = store.claim("IN_APP");
    assertThat(current).isPresent();
    var id = current.orElseThrow().id();
    assertThat(id).isEqualTo(expected);
    assertThat(current.orElseThrow().cycle()).isEqualTo(1);
    for (int n = 1; n <= 8; n++) {
      var lease = current.orElseThrow();
      assertThat(lease.attempt()).isEqualTo(n);
      assertThat(store.fail(lease, "DELIVERY_UNAVAILABLE")).isTrue();
      if (n < 8) {
        owner()
            .update(
                "UPDATE outbox_dispatches SET next_at=clock_timestamp()-interval '1 day' WHERE id=?",
                id);
        current = store.claim("IN_APP");
      }
    }
    assertThat(
            db.queryForObject("SELECT status FROM outbox_dispatches WHERE id=?", String.class, id))
        .isEqualTo("FAILED");
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM dispatch_attempts WHERE dispatch_id=?", Integer.class, id))
        .isEqualTo(8);
  }
}
