package vn.nexapay.audit;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.shared.*;

@Service
public class AuditQueries {
  private final JdbcTemplate db;
  private final com.fasterxml.jackson.databind.ObjectMapper json;

  public AuditQueries(JdbcTemplate db, com.fasterxml.jackson.databind.ObjectMapper json) {
    this.db = db;
    this.json = json;
  }

  public record Item(
      UUID id,
      UUID actorId,
      String actorKind,
      String operatorRef,
      String action,
      UUID resourceId,
      String outcome,
      Instant occurredAt,
      String correlationId,
      String reason,
      String beforeState,
      String afterState,
      com.fasterxml.jackson.databind.JsonNode queryScope) {}

  private com.fasterxml.jackson.databind.JsonNode scope(String value) {
    if (value == null) return null;
    try {
      return json.readTree(value);
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException("Invalid stored audit scope", e);
    }
  }

  public record Page(List<Item> items, String nextCursor) {}

  @Transactional(readOnly = true)
  public Page list(
      UUID actor, String action, UUID resource, String from, String to, int limit, String cursor) {
    PageWindow.limit(limit);
    var w = PageWindow.parse(cursor);
    var range = TimeWindow.parse(from, to);
    String a = action == null ? "" : action;
    if (!a.isEmpty() && !a.matches("[A-Z_]{1,64}"))
      throw new ApiFailure(400, "INVALID_FILTER", "Action không hợp lệ.");
    var rows =
        db.query(
            "SELECT * FROM audit_events WHERE (?::uuid IS NULL OR actor_id=?) AND (?='' OR action=?) AND (?::uuid IS NULL OR resource_id=?) AND occurred_at>=? AND occurred_at<? AND (occurred_at,id)<(?,?) ORDER BY occurred_at DESC,id DESC LIMIT ?",
            (r, n) ->
                new Item(
                    r.getObject("id", UUID.class),
                    r.getObject("actor_id", UUID.class),
                    r.getString("actor_kind"),
                    r.getString("operator_ref"),
                    r.getString("action"),
                    r.getObject("resource_id", UUID.class),
                    r.getString("outcome"),
                    r.getTimestamp("occurred_at").toInstant(),
                    r.getString("correlation_id"),
                    r.getString("reason"),
                    r.getString("before_state"),
                    r.getString("after_state"),
                    scope(r.getString("query_scope"))),
            actor,
            actor,
            a,
            a,
            resource,
            resource,
            Timestamp.from(range.from()),
            Timestamp.from(range.to()),
            Timestamp.from(w.at()),
            w.id(),
            limit + 1);
    var items = List.copyOf(rows.subList(0, Math.min(limit, rows.size())));
    return new Page(
        items,
        rows.size() > limit
            ? PageWindow.encode(items.getLast().occurredAt(), items.getLast().id())
            : null);
  }
}
