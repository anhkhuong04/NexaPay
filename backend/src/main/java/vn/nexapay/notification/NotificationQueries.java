package vn.nexapay.notification;

import com.fasterxml.jackson.databind.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.merchant.MerchantService;
import vn.nexapay.shared.ApiFailure;

@Service
public class NotificationQueries {
  private final JdbcTemplate db;
  private final MerchantService merchants;
  private final ObjectMapper json;

  public NotificationQueries(JdbcTemplate db, MerchantService merchants, ObjectMapper json) {
    this.db = db;
    this.merchants = merchants;
    this.json = json;
  }

  public record Item(
      UUID id,
      UUID eventId,
      String type,
      Instant occurredAt,
      Instant readAt,
      String amount,
      String currency,
      String link) {}

  public record Page(List<Item> items, String nextCursor) {}

  private static final String OWNED =
      " FROM notifications n JOIN outbox_events e ON e.id=n.event_id WHERE n.recipient_id=? AND EXISTS(SELECT 1 FROM event_recipients r WHERE r.event_id=n.event_id AND r.user_id=n.recipient_id AND r.workspace=? AND r.scope_id=?)";

  private UUID scope(UUID actor, String workspace, UUID merchant) {
    if (workspace.equals("PERSONAL")) {
      if (merchant != null) throw invalid();
      return actor;
    }
    if (!workspace.equals("BUSINESS") || merchant == null) throw invalid();
    merchants.profile(actor, merchant);
    return merchant;
  }

  @Transactional(readOnly = true)
  public Page list(
      UUID actor, String workspace, UUID merchant, int limit, String cursor, Boolean unread) {
    UUID scope = scope(actor, workspace, merchant);
    if (limit < 1 || limit > 100) throw invalid();
    Instant at = Instant.parse("9999-01-01T00:00:00Z");
    UUID id = UUID.fromString("ffffffff-ffff-ffff-ffff-ffffffffffff");
    if (cursor != null)
      try {
        if (cursor.length() > 200) throw new IllegalArgumentException();
        String[] parts =
            new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8)
                .split("\\|", -1);
        if (parts.length != 2) throw new IllegalArgumentException();
        at = Instant.parse(parts[0]);
        id = UUID.fromString(parts[1]);
      } catch (IllegalArgumentException | java.time.DateTimeException ex) {
        throw invalid();
      }
    var rows =
        db.query(
            "SELECT n.*,e.type,e.payload"
                + OWNED
                + " AND (?=false OR n.read_at IS NULL) AND (n.occurred_at,n.id)<(?,?) ORDER BY n.occurred_at DESC,n.id DESC LIMIT ?",
            (r, n) -> {
              JsonNode data;
              try {
                data = json.readTree(r.getString("payload")).path("data");
              } catch (Exception ex) {
                throw new IllegalStateException("Invalid stored event", ex);
              }
              String type = r.getString("type"), operation = data.path("operationId").asText();
              String link;
              if (workspace.equals("BUSINESS"))
                link =
                    type.equals("refund.succeeded")
                        ? "/business/refunds/" + operation
                        : "/business/transactions";
              else if (type.startsWith("deposit.")
                  || type.startsWith("withdrawal.")
                  || type.startsWith("mockbank.")) {
                link = "/app/mock-bank/operations/" + operation;
              } else {
                String op =
                    switch (type) {
                      case "funding.succeeded" -> "DEMO_FUNDING";
                      case "transfer.succeeded" -> "TRANSFER";
                      case "refund.succeeded" -> "REFUND";
                      default -> "PAYMENT";
                    };
                link =
                    "/app/transactions/"
                        + op
                        + "/"
                        + (op.equals("PAYMENT") ? data.path("attemptId").asText() : operation);
              }
              var read = r.getTimestamp("read_at");
              return new Item(
                  r.getObject("id", UUID.class),
                  r.getObject("event_id", UUID.class),
                  type,
                  r.getTimestamp("occurred_at").toInstant(),
                  read == null ? null : read.toInstant(),
                  data.path("amount").asText(),
                  "VND",
                  link);
            },
            actor,
            workspace,
            scope,
            Boolean.TRUE.equals(unread),
            java.sql.Timestamp.from(at),
            id,
            limit + 1);
    var items = List.copyOf(rows.subList(0, Math.min(limit, rows.size())));
    String next = null;
    if (rows.size() > limit) {
      var last = items.getLast();
      next =
          Base64.getUrlEncoder()
              .withoutPadding()
              .encodeToString(
                  (last.occurredAt() + "|" + last.id()).getBytes(StandardCharsets.UTF_8));
    }
    return new Page(items, next);
  }

  @Transactional(readOnly = true)
  public long unread(UUID actor, String workspace, UUID merchant) {
    UUID scope = scope(actor, workspace, merchant);
    return db.queryForObject(
        "SELECT count(*)" + OWNED + " AND n.read_at IS NULL", Long.class, actor, workspace, scope);
  }

  @Transactional
  public void markRead(UUID actor, UUID id, boolean personalOnly) {
    if (db.update(
            """
            UPDATE notifications n SET read_at=coalesce(n.read_at,clock_timestamp())
            WHERE n.id=? AND n.recipient_id=? AND (NOT ? OR EXISTS(
              SELECT 1 FROM event_recipients r WHERE r.event_id=n.event_id
              AND r.user_id=n.recipient_id AND r.workspace='PERSONAL' AND r.scope_id=n.recipient_id
            ))
            """,
            id,
            actor,
            personalOnly)
        == 0) throw new ApiFailure(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
  }

  private static ApiFailure invalid() {
    return new ApiFailure(400, "INVALID_FILTER", "Invalid notification filter.");
  }
}
