package vn.nexapay.notification;

import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.audit.AuditService;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.merchant.MerchantService;
import vn.nexapay.shared.*;

@Service
public class DeliveryQueries {
  private final JdbcTemplate db;
  private final AdminAccess access;
  private final MerchantService merchants;
  private final AuditService audit;

  public DeliveryQueries(
      JdbcTemplate db, AdminAccess access, MerchantService merchants, AuditService audit) {
    this.db = db;
    this.access = access;
    this.merchants = merchants;
    this.audit = audit;
  }

  public record View(
      UUID id,
      UUID eventId,
      String channel,
      String status,
      int cycle,
      int attempts,
      Instant nextAt,
      String errorCode,
      UUID merchantId,
      String eventType,
      UUID aggregateId,
      long aggregateVersion,
      Instant occurredAt,
      UUID operationId,
      String amount,
      String currency) {}

  public record Page(List<View> items, String nextCursor) {}

  public record Attempt(
      int cycle,
      int attempt,
      Instant startedAt,
      Instant finishedAt,
      String outcome,
      String errorCode,
      Integer httpStatus) {}

  public record Attempts(List<Attempt> items, String nextCursor) {}

  private static final String SELECT =
      "SELECT d.*,e.type,e.aggregate_id,e.aggregate_version,e.occurred_at,e.merchant_id,e.payload::jsonb->'data'->>'operationId' AS operation_id,e.payload::jsonb->'data'->>'amount' AS amount,e.payload::jsonb->'data'->>'currency' AS currency FROM outbox_dispatches d JOIN outbox_events e ON e.id=d.event_id ";

  static View map(ResultSet r, int n) throws SQLException {
    return new View(
        r.getObject("id", UUID.class),
        r.getObject("event_id", UUID.class),
        r.getString("consumer"),
        r.getString("status").equals("COMPLETED") && r.getString("consumer").equals("WEBHOOK")
            ? "DELIVERED"
            : r.getString("status"),
        r.getInt("cycle"),
        r.getInt("attempts"),
        r.getTimestamp("next_at").toInstant(),
        r.getString("error_code"),
        r.getObject("merchant_id", UUID.class),
        r.getString("type"),
        r.getObject("aggregate_id", UUID.class),
        r.getLong("aggregate_version"),
        r.getTimestamp("occurred_at").toInstant(),
        UUID.fromString(r.getString("operation_id")),
        r.getString("amount"),
        r.getString("currency"));
  }

  @Transactional
  public Page list(
      UUID actor,
      UUID merchant,
      String status,
      String channel,
      int limit,
      String cursor,
      String correlation) {
    authorize(actor, merchant);
    PageWindow.limit(limit);
    var w = PageWindow.parse(cursor);
    String s = status == null ? "" : status, c = channel == null ? "" : channel;
    if (!Set.of("", "READY", "LEASED", "RETRY", "COMPLETED", "DELIVERED", "FAILED").contains(s)
        || !Set.of("", "IN_APP", "WEBHOOK").contains(c))
      throw new ApiFailure(400, "INVALID_FILTER", "Bộ lọc delivery không hợp lệ.");
    var rows =
        db.query(
            SELECT
                + "WHERE (?::uuid IS NULL OR (e.merchant_id=? AND d.consumer='WEBHOOK')) AND (?='' OR d.consumer=?) AND (?='' OR (CASE WHEN d.consumer='WEBHOOK' AND d.status='COMPLETED' THEN 'DELIVERED' ELSE d.status END)=?) AND (e.occurred_at,d.id)<(?,?) ORDER BY e.occurred_at DESC,d.id DESC LIMIT ?",
            DeliveryQueries::map,
            merchant,
            merchant,
            c,
            c,
            s,
            s,
            Timestamp.from(w.at()),
            w.id(),
            limit + 1);
    var items = List.copyOf(rows.subList(0, Math.min(rows.size(), limit)));
    String next =
        rows.size() > limit
            ? PageWindow.encode(items.getLast().occurredAt(), items.getLast().id())
            : null;
    if (merchant == null)
      audit.query(
          actor,
          "CONSOLE_DELIVERIES_QUERIED",
          actor,
          Map.of("status", s, "channel", c, "limit", limit, "cursorProvided", cursor != null),
          correlation);
    return new Page(items, next);
  }

  void authorize(UUID actor, UUID merchant) {
    if (merchant == null) access.requireCurrentAdmin(actor);
    else merchants.profile(actor, merchant);
  }

  View find(UUID id, UUID merchant) {
    return db
        .query(
            SELECT
                + "WHERE d.id=? AND (?::uuid IS NULL OR (e.merchant_id=? AND d.consumer='WEBHOOK'))",
            DeliveryQueries::map,
            id,
            merchant,
            merchant)
        .stream()
        .findFirst()
        .orElseThrow(() -> new ApiFailure(404, "DELIVERY_NOT_FOUND", "Không tìm thấy delivery."));
  }

  @Transactional
  public View detail(UUID actor, UUID merchant, UUID id, String correlation) {
    authorize(actor, merchant);
    var result = find(id, merchant);
    if (merchant == null) audit.record(actor, "CONSOLE_DELIVERY_VIEWED", id, correlation);
    return result;
  }

  @Transactional
  public Attempts attempts(
      UUID actor, UUID merchant, UUID id, int limit, String cursor, String correlation) {
    authorize(actor, merchant);
    find(id, merchant);
    PageWindow.limit(limit);
    int cycle = Integer.MAX_VALUE, attempt = 9;
    if (cursor != null)
      try {
        if (cursor.length() > 80) throw new IllegalArgumentException();
        var parts =
            new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8)
                .split("\\|", -1);
        if (parts.length != 2) throw new IllegalArgumentException();
        cycle = Integer.parseInt(parts[0]);
        attempt = Integer.parseInt(parts[1]);
        if (cycle < 1 || attempt < 1 || attempt > 8) throw new IllegalArgumentException();
      } catch (RuntimeException ex) {
        throw new ApiFailure(400, "INVALID_CURSOR", "Con trỏ trang không hợp lệ.");
      }
    var rows =
        db.query(
            "SELECT * FROM dispatch_attempts WHERE dispatch_id=? AND (cycle,attempt)<(?,?) ORDER BY cycle DESC,attempt DESC LIMIT ?",
            (r, n) ->
                new Attempt(
                    r.getInt("cycle"),
                    r.getInt("attempt"),
                    r.getTimestamp("started_at").toInstant(),
                    r.getTimestamp("finished_at") == null
                        ? null
                        : r.getTimestamp("finished_at").toInstant(),
                    r.getString("outcome"),
                    r.getString("error_code"),
                    r.getObject("http_status", Integer.class)),
            id,
            cycle,
            attempt,
            limit + 1);
    var items = List.copyOf(rows.subList(0, Math.min(rows.size(), limit)));
    String next = null;
    if (rows.size() > limit) {
      var last = items.getLast();
      next =
          Base64.getUrlEncoder()
              .withoutPadding()
              .encodeToString(
                  (last.cycle() + "|" + last.attempt()).getBytes(StandardCharsets.UTF_8));
    }
    if (merchant == null)
      audit.query(
          actor,
          "CONSOLE_DELIVERY_ATTEMPTS_VIEWED",
          id,
          Map.of("limit", limit, "cursorProvided", cursor != null),
          correlation);
    return new Attempts(items, next);
  }
}
