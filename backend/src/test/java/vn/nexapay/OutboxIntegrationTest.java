package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;

class OutboxIntegrationTest extends P1bIntegrationSupport {
  void schema() {
    assertThat(db.queryForObject("SELECT to_regclass('outbox_events') IS NOT NULL", Boolean.class))
        .isTrue();
  }

  @Test
  void moneyAuditCommandAndEventCommitTogether() {
    var a = actor();
    var key = UUID.randomUUID();
    var result = funding.fund(a.id(), key, "event-test");
    schema();
    assertThat(result.status()).isEqualTo("SUCCEEDED");
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM outbox_events WHERE aggregate_id=?",
                Integer.class,
                result.resourceId()))
        .isEqualTo(1);
    assertThat(funding.fund(a.id(), key, "event-replay").resourceId())
        .isEqualTo(result.resourceId());
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM outbox_events WHERE aggregate_id=?",
                Integer.class,
                result.resourceId()))
        .isEqualTo(1);
    assertThat(balance(a)).isEqualTo(100000);
    healthy();
  }

  @Test
  void eventInsertFailureRollsBackMoneyAndKey() {
    schema();
    var a = actor();
    var key = UUID.randomUUID();
    var w = wallets.own(a.id());
    owner()
        .execute(
            "CREATE OR REPLACE FUNCTION test_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.payload::jsonb->'data'->>'walletId'='"
                + w.id()
                + "' THEN RAISE EXCEPTION 'event injection'; END IF; RETURN NEW; END $$");
    owner()
        .execute(
            "CREATE TRIGGER test_reject_event BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION test_reject_event()");
    try {
      assertThatThrownBy(() -> funding.fund(a.id(), key, "event-failure"))
          .isInstanceOf(RuntimeException.class);
      assertThat(balance(a)).isZero();
      assertThat(
              db.queryForObject(
                  "SELECT count(*) FROM money_commands WHERE actor_id=? AND command_key=?",
                  Integer.class,
                  a.id(),
                  key))
          .isZero();
      assertThat(
              db.queryForObject(
                  "SELECT count(*) FROM demo_fundings WHERE actor_id=?", Integer.class, a.id()))
          .isZero();
      healthy();
    } finally {
      owner().execute("DROP TRIGGER test_reject_event ON outbox_events");
    }
    assertThat(funding.fund(a.id(), key, "retry-after-rollback").status()).isEqualTo("SUCCEEDED");
  }

  @Test
  void failedAndTechnicalRollbackPublishNoSuccess() throws Exception {
    schema();
    var a = actor();
    var b = actor();
    var failed =
        postJson(
            a,
            "/transfers",
            UUID.randomUUID(),
            Map.of(
                "destinationWalletId", wallets.own(b.id()).id(), "amount", "1", "currency", "VND"));
    assertThat(failed.getResponse().getStatus()).isEqualTo(422);
    var id = node(failed).get("resourceId").asText();
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM outbox_events WHERE aggregate_id=?::uuid", Integer.class, id))
        .isZero();
    healthy();
  }

  @Test
  void existingDataIsNotBackfilled() {
    schema();
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM outbox_events e LEFT JOIN demo_fundings f ON f.id=e.aggregate_id WHERE e.type='funding.succeeded' AND f.id IS NULL",
                Integer.class))
        .isZero();
  }
}
