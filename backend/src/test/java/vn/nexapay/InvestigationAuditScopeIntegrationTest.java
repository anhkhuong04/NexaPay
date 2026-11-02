package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.junit.jupiter.api.Test;
import vn.nexapay.shared.ActorPrincipal;

class InvestigationAuditScopeIntegrationTest extends P1bIntegrationSupport {
  ActorPrincipal admin() {
    var a = actor();
    owner()
        .queryForObject(
            "SELECT provision_admin(?,'GRANT','Audit scope test','test-operator')",
            Boolean.class,
            a.id());
    return a;
  }

  JsonNode scope(ActorPrincipal op, String action) throws Exception {
    return getNode(op, "/console/audit?actorId=" + op.id() + "&action=" + action, 200)
        .path("items")
        .get(0)
        .path("queryScope");
  }

  @Test
  void accountQueriesRetainDistinctScopeIncludingEmptyResults() throws Exception {
    var op = admin();
    var a = UUID.randomUUID();
    var b = UUID.randomUUID();
    for (var id : List.of(a, b)) {
      getNode(
          op,
          "/console/transactions?accountId="
              + id
              + "&operationType=PAYMENT&status=FAILED&from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z&limit=1",
          200);
      var s = scope(op, "CONSOLE_TRANSACTIONS_QUERIED");
      assertThat(s.path("accountId").asText()).isEqualTo(id.toString());
      assertThat(s.path("operationType").asText()).isEqualTo("PAYMENT");
      assertThat(s.path("status").asText()).isEqualTo("FAILED");
      assertThat(s.path("from").asText()).isEqualTo("2026-01-01T00:00:00Z");
      assertThat(s.path("to").asText()).isEqualTo("2027-01-01T00:00:00Z");
      assertThat(s.path("limit").asInt()).isEqualTo(1);
      assertThat(s.path("cursorProvided").isBoolean()).isTrue();
    }
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_TRANSACTIONS_QUERIED'",
                Long.class,
                op.id()))
        .isEqualTo(2);
  }

  @Test
  void userSearchKeepsShapeAndIdsWithoutRawName() throws Exception {
    var op = admin();
    getNode(
        op,
        "/console/users?q=SensitiveNameDoNotPersist&status=ACTIVE&walletStatus=LOCKED&limit=2",
        200);
    var s = scope(op, "CONSOLE_USERS_QUERIED");
    assertThat(s.path("searchKind").asText()).isEqualTo("NAME");
    assertThat(s.path("walletStatus").asText()).isEqualTo("LOCKED");
    assertThat(s.toString()).doesNotContain("SensitiveNameDoNotPersist");
    getNode(op, "/console/users?q=" + op.id(), 200);
    s = scope(op, "CONSOLE_USERS_QUERIED");
    assertThat(s.path("searchKind").asText()).isEqualTo("ID");
    assertThat(s.path("searchId").asText()).isEqualTo(op.id().toString());
  }

  @Test
  void auditOverviewAndDeliveryFiltersRetainScopeWithoutRecursiveWrites() throws Exception {
    var op = admin();
    var subject = actor();
    var resource = UUID.randomUUID();
    getNode(
        op,
        "/console/audit?actorId="
            + subject.id()
            + "&action=REGISTER&resourceId="
            + resource
            + "&from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z&limit=3",
        200);
    var s = scope(op, "CONSOLE_AUDIT_QUERIED");
    assertThat(s.path("actorId").asText()).isEqualTo(subject.id().toString());
    assertThat(s.path("resourceId").asText()).isEqualTo(resource.toString());
    assertThat(s.path("action").asText()).isEqualTo("REGISTER");
    assertThat(s.path("limit").asInt()).isEqualTo(3);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_AUDIT_QUERIED'",
                Long.class,
                op.id()))
        .isEqualTo(2);
    getNode(op, "/console/overview?from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z", 200);
    assertThat(scope(op, "CONSOLE_OVERVIEW_VIEWED").path("deliveryScope").asText())
        .isEqualTo("GLOBAL_CURRENT");
    getNode(op, "/console/deliveries?channel=WEBHOOK&status=FAILED&limit=4", 200);
    s = scope(op, "CONSOLE_DELIVERIES_QUERIED");
    assertThat(s.path("channel").asText()).isEqualTo("WEBHOOK");
    assertThat(s.path("status").asText()).isEqualTo("FAILED");
    assertThat(s.path("limit").asInt()).isEqualTo(4);
    getNode(subject, "/console/transactions?accountId=" + resource, 403);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_TRANSACTIONS_QUERIED'",
                Long.class,
                subject.id()))
        .isZero();
  }

  @Test
  void auditFailureDoesNotReturnUnauditedInvestigationResults() throws Exception {
    var op = admin();
    var target =
        org.springframework.test.util.AopTestUtils
            .<vn.nexapay.audit.AuditService>getUltimateTargetObject(audit);
    org.mockito.Mockito.doThrow(new IllegalStateException("Injected audit failure"))
        .when(target)
        .query(
            org.mockito.ArgumentMatchers.eq(op.id()),
            org.mockito.ArgumentMatchers.eq("CONSOLE_TRANSACTIONS_QUERIED"),
            org.mockito.ArgumentMatchers.any(),
            org.mockito.ArgumentMatchers.anyMap(),
            org.mockito.ArgumentMatchers.anyString());
    try {
      var result = getNode(op, "/console/transactions", 500);
      assertThat(result.has("items")).isFalse();
      assertThat(
              db.queryForObject(
                  "SELECT count(*) FROM audit_events WHERE actor_id=? AND action='CONSOLE_TRANSACTIONS_QUERIED'",
                  Long.class,
                  op.id()))
          .isZero();
    } finally {
      org.mockito.Mockito.reset(target);
    }
  }

  @Test
  void scopeAllowlistAndDatabaseShapeBoundsFailClosed() throws Exception {
    var op = admin();
    var tx = new org.springframework.transaction.support.TransactionTemplate(manager);
    assertThatThrownBy(
            () ->
                tx.execute(
                    s -> {
                      audit.query(
                          op.id(),
                          "CONSOLE_USERS_QUERIED",
                          op.id(),
                          Map.of("rawName", "Never persist"),
                          "test");
                      return null;
                    }))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                tx.execute(
                    s -> {
                      audit.query(
                          op.id(),
                          "CONSOLE_USERS_QUERIED",
                          op.id(),
                          Map.of("status", "Raw name in enum"),
                          "test");
                      return null;
                    }))
        .isInstanceOf(IllegalArgumentException.class);
    for (String invalid : List.of("[]", "{\"scope\":\"" + "x".repeat(2048) + "\"}"))
      assertThatThrownBy(
              () ->
                  db.update(
                      "INSERT INTO audit_events(id,actor_id,action,resource_id,outcome,correlation_id,query_scope,occurred_at) VALUES(?,?, 'TEST_QUERY',?,'SUCCEEDED','test',?::jsonb,clock_timestamp())",
                      UUID.randomUUID(),
                      op.id(),
                      op.id(),
                      invalid))
          .isInstanceOf(org.springframework.dao.DataAccessException.class);
    var page = getNode(op, "/console/audit?actorId=" + op.id() + "&action=USER_REGISTERED", 200);
    assertThat(page.path("items").size()).isPositive();
    assertThat(page.path("items").get(0).path("queryScope").isNull()).isTrue();
  }
}
