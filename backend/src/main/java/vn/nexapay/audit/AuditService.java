package vn.nexapay.audit;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class AuditService {
  private final AuditRepository repository;
  private final Clock clock;
  private final ObjectMapper json;
  private final org.springframework.jdbc.core.JdbcTemplate db;

  public AuditService(
      AuditRepository repository,
      Clock clock,
      org.springframework.jdbc.core.JdbcTemplate db,
      ObjectMapper json) {
    this.repository = repository;
    this.clock = clock;
    this.db = db;
    this.json = json;
  }

  private static final Map<String, Set<String>> QUERY_KEYS =
      Map.of(
          "CONSOLE_TRANSACTIONS_QUERIED",
              Set.of(
                  "operationType",
                  "status",
                  "accountId",
                  "transactionId",
                  "from",
                  "to",
                  "limit",
                  "cursorProvided"),
          "CONSOLE_AUDIT_QUERIED",
              Set.of("actorId", "action", "resourceId", "from", "to", "limit", "cursorProvided"),
          "CONSOLE_USERS_QUERIED",
              Set.of("status", "walletStatus", "searchKind", "searchId", "limit", "cursorProvided"),
          "CONSOLE_DELIVERIES_QUERIED", Set.of("status", "channel", "limit", "cursorProvided"),
          "CONSOLE_DELIVERY_ATTEMPTS_VIEWED", Set.of("limit", "cursorProvided"),
          "CONSOLE_MOCK_BANK_QUERIED",
              Set.of("operationType", "status", "walletId", "limit", "cursorProvided"),
          "CONSOLE_OVERVIEW_VIEWED", Set.of("from", "to", "deliveryScope"));

  /** Only bounded query shape/IDs are stored; never raw search text, cursors or results. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void query(
      UUID actor, String action, UUID resource, Map<String, ?> scope, String correlation) {
    var allowed = QUERY_KEYS.get(action);
    if (allowed == null || !allowed.containsAll(scope.keySet()))
      throw new IllegalArgumentException("Unsupported investigation audit scope");
    var safe = new TreeMap<String, Object>();
    scope.forEach(
        (key, value) -> {
          if (value == null || value.equals("")) return;
          Object normalized =
              switch (key) {
                case "accountId",
                        "transactionId",
                        "actorId",
                        "resourceId",
                        "searchId",
                        "walletId" ->
                    value instanceof UUID id ? id.toString() : null;
                case "from", "to" -> value instanceof java.time.Instant at ? at.toString() : null;
                case "limit" -> value instanceof Integer n && n >= 1 && n <= 100 ? n : null;
                case "cursorProvided" -> value instanceof Boolean b ? b : null;
                case "operationType" ->
                    Set.of(
                                "FUNDING",
                                "TRANSFER",
                                "PAYMENT",
                                "REFUND",
                                "MOCK_DEPOSIT",
                                "MOCK_WITHDRAWAL")
                            .contains(value)
                        ? value
                        : null;
                case "status" ->
                    Set.of(
                                "ACTIVE",
                                "DISABLED",
                                "LOCKED",
                                "PENDING",
                                "NEEDS_REVIEW",
                                "SUCCEEDED",
                                "FAILED",
                                "READY",
                                "LEASED",
                                "RETRY",
                                "COMPLETED",
                                "DELIVERED")
                            .contains(value)
                        ? value
                        : null;
                case "walletStatus" -> Set.of("ACTIVE", "LOCKED").contains(value) ? value : null;
                case "searchKind" -> Set.of("NONE", "ID", "NAME").contains(value) ? value : null;
                case "channel" -> Set.of("IN_APP", "WEBHOOK").contains(value) ? value : null;
                case "deliveryScope" -> value.equals("GLOBAL_CURRENT") ? value : null;
                case "action" ->
                    value instanceof String text && text.matches("[A-Z_]{1,64}") ? text : null;
                default -> null;
              };
          if (normalized == null)
            throw new IllegalArgumentException("Invalid investigation audit scope value");
          safe.put(key, normalized);
        });
    final String body;
    try {
      body = json.writeValueAsString(safe);
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException("Cannot encode audit scope", e);
    }
    if (body.length() > 2048)
      throw new IllegalArgumentException("Investigation audit scope too large");
    db.update(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,outcome,correlation_id,query_scope,occurred_at) VALUES(?,?,?,?,'SUCCEEDED',?,?::jsonb,clock_timestamp())",
        UUID.randomUUID(),
        actor,
        action,
        resource,
        correlation,
        body);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void sensitive(
      UUID actor,
      String action,
      UUID resource,
      String reason,
      String before,
      String after,
      String correlation) {
    db.update(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,outcome,correlation_id,reason,before_state,after_state,occurred_at) VALUES(?,?,?,?,'SUCCEEDED',?,?,?,?,clock_timestamp())",
        UUID.randomUUID(),
        actor,
        action,
        resource,
        correlation,
        reason,
        before,
        after);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void record(UUID actor, String action, UUID resource, String correlation) {
    repository.save(new AuditEvent(actor, action, resource, correlation, clock.instant()));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void money(
      UUID actor, String operation, UUID resource, String status, String correlation) {
    repository.save(
        new AuditEvent(actor, operation, resource, correlation, clock.instant(), status));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void operationEvent(
      UUID actor,
      String action,
      UUID resource,
      String outcome,
      String reason,
      String before,
      String after,
      String correlation) {
    db.update(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,outcome,correlation_id,reason,before_state,after_state,occurred_at) VALUES(?,?,?,?,?,?,?,?,?,clock_timestamp())",
        UUID.randomUUID(),
        actor,
        action,
        resource,
        outcome,
        correlation,
        reason,
        before,
        after);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void money(UUID actor, UUID resource, String status, String correlation) {
    repository.save(
        new AuditEvent(actor, "DEMO_FUNDING", resource, correlation, clock.instant(), status));
  }
}
