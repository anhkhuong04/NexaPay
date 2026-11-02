package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import vn.nexapay.shared.ActorPrincipal;

class WalletAdministrationIntegrationTest extends P1bIntegrationSupport {
  ActorPrincipal admin() {
    var a = actor();
    assertThat(
            db.queryForObject(
                "SELECT to_regprocedure('provision_admin(uuid,text,text,text)') IS NOT NULL",
                Boolean.class))
        .isTrue();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','Wallet test','test-operator')",
            Boolean.class,
            a.id());
    return a;
  }

  String path(UUID wallet) {
    return "/console/wallets/" + wallet + "/status";
  }

  Map<String, String> lock() {
    return Map.of("expectedStatus", "ACTIVE", "status", "LOCKED", "reason", "Điều tra demo");
  }

  @Test
  void lockAndAuditAreAtomic() throws Exception {
    var operator = admin();
    var a = actor();
    fund(a);
    var w = wallets.own(a.id());
    var r = postJson(operator, path(w.id()), null, lock());
    assertThat(r.getResponse().getStatus()).isEqualTo(200);
    assertThat(wallets.own(a.id()).status()).isEqualTo("LOCKED");
    assertThat(balance(a)).isEqualTo(100000);
    assertThat(
            db.queryForObject(
                "SELECT reason FROM audit_events WHERE resource_id=? AND action='WALLET_STATUS_CHANGED'",
                String.class,
                w.id()))
        .isEqualTo("Điều tra demo");
    healthy();
  }

  @Test
  void staleStatusBlankReasonAndNoOp() throws Exception {
    var operator = admin();
    var w = wallets.own(actor().id());
    assertThat(
            postJson(
                    operator,
                    path(w.id()),
                    null,
                    Map.of("expectedStatus", "ACTIVE", "status", "LOCKED", "reason", " "))
                .getResponse()
                .getStatus())
        .isEqualTo(400);
    assertThat(postJson(operator, path(w.id()), null, lock()).getResponse().getStatus())
        .isEqualTo(200);
    assertThat(postJson(operator, path(w.id()), null, lock()).getResponse().getStatus())
        .isEqualTo(409);
    var noop =
        postJson(
            operator,
            path(w.id()),
            null,
            Map.of("expectedStatus", "LOCKED", "status", "LOCKED", "reason", "Already locked"));
    assertThat(noop.getResponse().getStatus()).isEqualTo(200);
    assertThat(node(noop).get("changed").asBoolean()).isFalse();
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE resource_id=? AND action='WALLET_STATUS_CHANGED'",
                Integer.class,
                w.id()))
        .isEqualTo(1);
  }

  @Test
  void appCannotEditBalanceOrSystemStatus() {
    assertThatThrownBy(
            () ->
                db.update(
                    "UPDATE ledger_accounts SET status='LOCKED' WHERE account_type='DEMO_ISSUANCE'"))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
    assertThatThrownBy(
            () ->
                db.update(
                    "UPDATE ledger_accounts SET posted_balance=1 WHERE account_type='DEMO_ISSUANCE'"))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
  }

  @Test
  void lockBeforeMoneyBlocksNewIntent() throws Exception {
    var operator = admin();
    var a = actor();
    var w = wallets.own(a.id());
    assertThat(postJson(operator, path(w.id()), null, lock()).getResponse().getStatus())
        .isEqualTo(200);
    assertThat(funding.fund(a.id(), UUID.randomUUID(), "after-lock").status()).isEqualTo("FAILED");
    assertThat(balance(a)).isZero();
    getNode(a, "/wallets/me", 200);
    getNode(a, "/transactions", 200);
    healthy();
  }

  @Test
  void auditFailureRollsBackWalletStatus() throws Exception {
    var operator = admin();
    var w = wallets.own(actor().id());
    owner()
        .execute(
            "CREATE OR REPLACE FUNCTION test_reject_status_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.resource_id='"
                + w.id()
                + "'::uuid AND NEW.action='WALLET_STATUS_CHANGED' THEN RAISE EXCEPTION 'status audit injection'; END IF; RETURN NEW; END $$");
    owner()
        .execute(
            "CREATE TRIGGER test_reject_status_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION test_reject_status_audit()");
    try {
      assertThat(postJson(operator, path(w.id()), null, lock()).getResponse().getStatus())
          .isEqualTo(500);
      assertThat(
              db.queryForObject(
                  "SELECT status FROM ledger_accounts WHERE id=(SELECT ledger_account_id FROM wallets WHERE id=?)",
                  String.class,
                  w.id()))
          .isEqualTo("ACTIVE");
    } finally {
      owner().execute("DROP TRIGGER test_reject_status_audit ON audit_events");
    }
  }

  @Test
  void acceptedMoneyCompletesBeforeAdminLockAndAuditRecordsActualOrder() throws Exception {
    var operator = admin();
    var a = actor();
    var w = wallets.own(a.id());
    var held = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    var pool = Executors.newFixedThreadPool(2);
    doAnswer(
            inv -> {
              held.countDown();
              if (!release.await(3, TimeUnit.SECONDS))
                throw new IllegalStateException("test latch timeout");
              return inv.callRealMethod();
            })
        .when(
            org.springframework.test.util.AopTestUtils
                .<vn.nexapay.audit.AuditService>getUltimateTargetObject(audit))
        .money(eq(a.id()), any(UUID.class), eq("SUCCEEDED"), anyString());
    try {
      var money = pool.submit(() -> funding.fund(a.id(), UUID.randomUUID(), "admin-race"));
      assertThat(held.await(3, TimeUnit.SECONDS)).isTrue();
      var admin = pool.submit(() -> postJson(operator, path(w.id()), null, lock()));
      long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(1);
      boolean waiting = false;
      while (System.nanoTime() < end) {
        if (owner()
                .queryForObject(
                    "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%change_customer_wallet_status%'",
                    Integer.class)
            > 0) {
          waiting = true;
          break;
        }
        Thread.sleep(10);
      }
      assertThat(waiting).isTrue();
      release.countDown();
      var result = money.get(3, TimeUnit.SECONDS);
      assertThat(result.status()).isEqualTo("SUCCEEDED");
      assertThat(admin.get(3, TimeUnit.SECONDS).getResponse().getStatus()).isEqualTo(200);
      assertThat(
              db.queryForObject(
                  "SELECT a.occurred_at>=m.occurred_at FROM audit_events a JOIN audit_events m ON m.resource_id=? WHERE a.resource_id=? AND a.action='WALLET_STATUS_CHANGED'",
                  Boolean.class,
                  result.resourceId(),
                  w.id()))
          .isTrue();
      assertThat(balance(a)).isEqualTo(100000);
      healthy();
    } finally {
      release.countDown();
      reset(
          org.springframework.test.util.AopTestUtils
              .<vn.nexapay.audit.AuditService>getUltimateTargetObject(audit));
      pool.shutdownNow();
    }
  }
}
