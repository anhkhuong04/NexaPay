package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;
import vn.nexapay.shared.ActorPrincipal;

class AdminAccessIntegrationTest extends P1bIntegrationSupport {
  void schema() {
    assertThat(
            db.queryForObject(
                "SELECT to_regprocedure('provision_admin(uuid,text,text,text)') IS NOT NULL",
                Boolean.class))
        .isTrue();
  }

  void grant(UUID user) {
    schema();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','P1b test provisioning','test-operator')",
            Boolean.class,
            user);
  }

  @Test
  void anonymousUserMerchantAndForgedRoleDenied() throws Exception {
    getNode(null, "/console/access", 401);
    var a = actor();
    getNode(a, "/console/access", 403);
    var forged = new ActorPrincipal(a.id(), a.email(), "", List.of("ADMIN"), true);
    getNode(forged, "/console/users", 403);
  }

  @Test
  void bootstrapRequiresOwnerAndExplicitTarget() {
    var a = actor();
    assertThatThrownBy(
            () -> db.update("INSERT INTO user_roles(user_id,role) VALUES(?,'ADMIN')", a.id()))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
    schema();
    assertThatThrownBy(
            () ->
                db.queryForObject(
                    "SELECT provision_admin(?,'GRANT','reason','operator')", Boolean.class, a.id()))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
    assertThatThrownBy(
            () ->
                owner()
                    .queryForObject(
                        "SELECT provision_admin(?,'GRANT','','operator')", Boolean.class, a.id()))
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
  }

  @Test
  void revokedAdminSessionIsDenied() throws Exception {
    var a = actor();
    grant(a.id());
    var cached = new ActorPrincipal(a.id(), a.email(), "", List.of("INDIVIDUAL", "ADMIN"), true);
    getNode(cached, "/console/access", 200);
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'REVOKE','Revoke test','test-operator')",
            Boolean.class,
            a.id());
    getNode(cached, "/console/access", 403);
  }

  @Test
  void inactiveAdminIsDenied() throws Exception {
    var a = actor();
    grant(a.id());
    owner().update("UPDATE users SET status='DISABLED' WHERE id=?", a.id());
    getNode(a, "/console/access", 403);
  }

  @Test
  void grantRevokeAndAuditCommitTogether() {
    var a = actor();
    schema();
    var privileged = owner();
    var tx =
        new org.springframework.transaction.support.TransactionTemplate(
            new org.springframework.jdbc.datasource.DataSourceTransactionManager(
                privileged.getDataSource()));
    tx.execute(
        status -> {
          privileged.queryForObject(
              "SELECT provision_admin(?,'GRANT','Rollback test','test-operator')",
              Boolean.class,
              a.id());
          status.setRollbackOnly();
          return null;
        });
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM user_roles WHERE user_id=? AND role='ADMIN'",
                Integer.class,
                a.id()))
        .isZero();
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE resource_id=? AND action LIKE 'ADMIN_%'",
                Integer.class, a.id()))
        .isZero();
    grant(a.id());
    assertThat(
            db.queryForObject(
                "SELECT actor_kind FROM audit_events WHERE resource_id=? AND action='ADMIN_GRANTED'",
                String.class,
                a.id()))
        .isEqualTo("SYSTEM");
  }

  @Test
  void signupCannotSupplyAdminRole() throws Exception {
    var r =
        postJson(
            null,
            "/auth/register",
            null,
            Map.of(
                "email",
                UUID.randomUUID() + "@example.test",
                "password",
                "DemoWallet2026!",
                "displayName",
                "Bad Role",
                "roles",
                List.of("ADMIN")));
    assertThat(r.getResponse().getStatus()).isEqualTo(400);
  }

  @Test
  void adminSearchAndDetailAreScopedAuditedAndSafe() throws Exception {
    var a = actor();
    grant(a.id());
    var subject = actor();
    var w = wallets.own(subject.id());
    var page = getNode(a, "/console/users?q=" + w.id(), 200);
    assertThat(page.get("items").size()).isEqualTo(1);
    assertThat(page.get("items").get(0).get("id").asText()).isEqualTo(subject.id().toString());
    var detail = getNode(a, "/console/users/" + subject.id(), 200);
    assertThat(detail.get("wallets").size()).isEqualTo(1);
    assertThat(detail.toString()).doesNotContain("password", "hash");
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_USER_VIEWED'",
                Integer.class,
                a.id()))
        .isEqualTo(1);
    getNode(a, "/console/users?limit=101", 400);
    getNode(a, "/console/users?cursor=bogus", 400);
  }
}
