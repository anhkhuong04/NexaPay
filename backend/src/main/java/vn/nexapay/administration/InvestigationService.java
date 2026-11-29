package vn.nexapay.administration;

import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import vn.nexapay.audit.*;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.*;

@Service
public class InvestigationService {
  private final JdbcTemplate db;
  private final AdminAccess access;
  private final AuditService audit;
  private final AuditQueries audits;

  public InvestigationService(
      JdbcTemplate db, AdminAccess access, AuditService audit, AuditQueries audits) {
    this.db = db;
    this.access = access;
    this.audit = audit;
    this.audits = audits;
  }

  public record Transaction(
      UUID operationId,
      String operationType,
      UUID commandId,
      UUID actorId,
      String status,
      String amount,
      String currency,
      String errorCode,
      Instant createdAt,
      UUID sourceAccountId,
      UUID destinationAccountId,
      UUID paymentId,
      UUID journalId,
      UUID requestId) {}

  public record Page(List<Transaction> items, String nextCursor) {}

  public record Entry(UUID accountId, String accountType, String amount, String currency) {}

  public record Event(UUID id, String type, long version, Instant occurredAt) {}

  public record Detail(
      Transaction transaction,
      List<Entry> entries,
      List<Event> events,
      List<UUID> auditIds,
      boolean moreAudit) {}

  public record Overview(
      Instant from,
      Instant to,
      long users,
      long wallets,
      long activeWallets,
      long lockedWallets,
      long moneySucceeded,
      long moneyFailed,
      long deliveryBacklog,
      long deliveryFailed) {}

  private static final Set<String> TYPES =
      Set.of("FUNDING", "TRANSFER", "PAYMENT", "REFUND", "MOCK_DEPOSIT", "MOCK_WITHDRAWAL");
  private static final String SOURCE =
      """
    WITH operations AS (
      SELECT f.id AS operation_id,'FUNDING' AS operation_type,f.command_id,f.actor_id,f.status,f.amount,f.currency,f.error_code,f.created_at,e.issuance_account_id AS source_account_id,f.account_id AS destination_account_id,NULL::uuid AS payment_id,f.ledger_transaction_id AS journal_id,NULL::uuid AS request_id FROM demo_fundings f CROSS JOIN demo_environment e
      UNION ALL SELECT t.id,'TRANSFER',t.command_id,t.actor_id,t.status,t.amount,t.currency,t.error_code,t.created_at,t.source_account_id,t.destination_account_id,NULL::uuid,t.ledger_transaction_id,NULL::uuid FROM transfers t
      UNION ALL SELECT a.id,'PAYMENT',a.command_id,a.actor_id,a.status,a.amount,r.currency,a.error_code,a.created_at,src.ledger_account_id,dst.ledger_account_id,p.id,p.ledger_transaction_id,r.id FROM payment_attempts a JOIN payment_requests r ON r.id=a.request_id JOIN wallets src ON src.id=a.source_wallet_id JOIN wallets dst ON dst.id=a.destination_wallet_id LEFT JOIN payments p ON p.attempt_id=a.id
      UNION ALL SELECT f.id,'REFUND',f.command_id,f.actor_id,f.status,f.amount,f.currency,f.error_code,f.created_at,f.source_account_id,f.destination_account_id,f.payment_id,f.ledger_transaction_id,NULL::uuid FROM refunds f
      UNION ALL SELECT o.id,o.operation_type,o.command_key,o.actor_id,o.status,o.amount,o.currency,o.failure_code,o.created_at,
        CASE WHEN o.operation_type='MOCK_DEPOSIT' THEN e.clearing_account_id ELSE o.account_id END,
        CASE WHEN o.operation_type='MOCK_DEPOSIT' THEN o.account_id ELSE COALESCE(o.hold_account_id,e.clearing_account_id) END,
        NULL::uuid,o.ledger_transaction_id,NULL::uuid
      FROM mock_bank_operations o CROSS JOIN demo_environment e WHERE o.status IN ('SUCCEEDED','FAILED')
    ) SELECT * FROM operations
    """;

  private static Transaction row(ResultSet r, int n) throws SQLException {
    return new Transaction(
        r.getObject("operation_id", UUID.class),
        r.getString("operation_type"),
        r.getObject("command_id", UUID.class),
        r.getObject("actor_id", UUID.class),
        r.getString("status"),
        Long.toString(r.getLong("amount")),
        r.getString("currency"),
        r.getString("error_code"),
        r.getTimestamp("created_at").toInstant(),
        r.getObject("source_account_id", UUID.class),
        r.getObject("destination_account_id", UUID.class),
        r.getObject("payment_id", UUID.class),
        r.getObject("journal_id", UUID.class),
        r.getObject("request_id", UUID.class));
  }

  @Transactional
  public Page list(
      UUID actor,
      String type,
      String status,
      String from,
      String to,
      UUID account,
      UUID transaction,
      int limit,
      String cursor,
      String correlation) {
    access.requireCurrentAdmin(actor);
    PageWindow.limit(limit);
    var range = TimeWindow.parse(from, to);
    String t = type == null ? "" : type, s = status == null ? "" : status;
    if ((!t.isEmpty() && !TYPES.contains(t)) || !Set.of("", "SUCCEEDED", "FAILED").contains(s))
      throw new ApiFailure(400, "INVALID_FILTER", "Bộ lọc giao dịch không hợp lệ.");
    Instant at = Instant.parse("9999-01-01T00:00:00Z");
    UUID id = UUID.fromString("ffffffff-ffff-ffff-ffff-ffffffffffff");
    String cursorType = "ZZZ";
    if (cursor != null)
      try {
        if (cursor.length() > 240) throw new IllegalArgumentException();
        var p =
            new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8)
                .split("\\|", -1);
        if (p.length != 3 || !TYPES.contains(p[2])) throw new IllegalArgumentException();
        var w = PageWindow.parse(PageWindow.encode(Instant.parse(p[0]), UUID.fromString(p[1])));
        at = w.at();
        id = w.id();
        cursorType = p[2];
      } catch (RuntimeException ex) {
        throw new ApiFailure(400, "INVALID_CURSOR", "Con trỏ trang không hợp lệ.");
      }
    var rows =
        db.query(
            SOURCE
                + " WHERE (?='' OR operation_type=?) AND (?='' OR status=?) AND created_at>=? AND created_at<? AND (?::uuid IS NULL OR source_account_id=? OR destination_account_id=?) AND (?::uuid IS NULL OR operation_id=? OR command_id=? OR payment_id=? OR journal_id=?) AND (created_at,operation_id,operation_type)<(?,?,?) ORDER BY created_at DESC,operation_id DESC,operation_type DESC LIMIT ?",
            InvestigationService::row,
            t,
            t,
            s,
            s,
            Timestamp.from(range.from()),
            Timestamp.from(range.to()),
            account,
            account,
            account,
            transaction,
            transaction,
            transaction,
            transaction,
            transaction,
            Timestamp.from(at),
            id,
            cursorType,
            limit + 1);
    var items = List.copyOf(rows.subList(0, Math.min(limit, rows.size())));
    String next = null;
    if (rows.size() > limit) {
      var last = items.getLast();
      next =
          Base64.getUrlEncoder()
              .withoutPadding()
              .encodeToString(
                  (last.createdAt() + "|" + last.operationId() + "|" + last.operationType())
                      .getBytes(StandardCharsets.UTF_8));
    }
    var scope = new LinkedHashMap<String, Object>();
    scope.put("operationType", t);
    scope.put("status", s);
    scope.put("accountId", account);
    scope.put("transactionId", transaction);
    scope.put("from", range.from());
    scope.put("to", range.to());
    scope.put("limit", limit);
    scope.put("cursorProvided", cursor != null);
    audit.query(
        actor,
        "CONSOLE_TRANSACTIONS_QUERIED",
        transaction != null ? transaction : account != null ? account : actor,
        scope,
        correlation);
    return new Page(items, next);
  }

  @Transactional
  public Detail detail(UUID actor, String type, UUID id, String correlation) {
    access.requireCurrentAdmin(actor);
    if (!TYPES.contains(type)) throw missing();
    var rows =
        db.query(
            SOURCE
                + " WHERE operation_type=? AND (operation_id=? OR (operation_type='PAYMENT' AND payment_id=?))",
            InvestigationService::row,
            type,
            id,
            id);
    if (rows.isEmpty()) throw missing();
    var t = rows.getFirst();
    var entries =
        db.query(
            "SELECT e.account_id,a.account_type,e.amount,e.currency FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE e.transaction_id=? ORDER BY e.account_id",
            (r, n) ->
                new Entry(
                    r.getObject(1, UUID.class),
                    r.getString(2),
                    Long.toString(r.getLong(3)),
                    r.getString(4)),
            t.journalId());
    UUID fact = type.equals("PAYMENT") ? t.paymentId() : t.operationId();
    var events =
        db.query(
            "SELECT id,type,aggregate_version,occurred_at FROM outbox_events WHERE payload::jsonb->'data'->>'operationId'=? ORDER BY occurred_at,id LIMIT 2",
            (r, n) ->
                new Event(
                    r.getObject(1, UUID.class),
                    r.getString(2),
                    r.getLong(3),
                    r.getTimestamp(4).toInstant()),
            fact == null ? null : fact.toString());
    var refs =
        db.query(
            "SELECT id FROM audit_events WHERE resource_id=? OR resource_id=? ORDER BY occurred_at DESC,id DESC LIMIT 101",
            (r, n) -> r.getObject(1, UUID.class),
            t.operationId(),
            t.paymentId());
    audit.record(actor, "CONSOLE_TRANSACTION_VIEWED", t.operationId(), correlation);
    return new Detail(
        t,
        entries,
        events,
        List.copyOf(refs.subList(0, Math.min(refs.size(), 100))),
        refs.size() > 100);
  }

  @Transactional(isolation = Isolation.REPEATABLE_READ)
  public Overview overview(UUID actor, String from, String to, String correlation) {
    access.requireCurrentAdmin(actor);
    var r = TimeWindow.parse(from, to);
    var start = Timestamp.from(r.from());
    var end = Timestamp.from(r.to());
    long users =
        db.queryForObject(
            "SELECT count(*) FROM users WHERE created_at>=? AND created_at<?",
            Long.class,
            start,
            end);
    var wallets =
        db.queryForMap(
            "SELECT count(*) AS total,count(*) FILTER(WHERE a.status='ACTIVE') AS active,count(*) FILTER(WHERE a.status='LOCKED') AS locked FROM wallets w JOIN ledger_accounts a ON a.id=w.ledger_account_id WHERE w.created_at>=? AND w.created_at<?",
            start,
            end);
    var money =
        db.queryForMap(
            "SELECT count(*) FILTER(WHERE status='SUCCEEDED') AS succeeded,count(*) FILTER(WHERE status='FAILED') AS failed FROM money_commands WHERE created_at>=? AND created_at<?",
            start,
            end);
    var delivery =
        db.queryForMap(
            "SELECT count(*) FILTER(WHERE status IN ('READY','LEASED','RETRY')) AS backlog,count(*) FILTER(WHERE status='FAILED') AS failed FROM outbox_dispatches");
    audit.query(
        actor,
        "CONSOLE_OVERVIEW_VIEWED",
        actor,
        Map.of("from", r.from(), "to", r.to(), "deliveryScope", "GLOBAL_CURRENT"),
        correlation);
    return new Overview(
        r.from(),
        r.to(),
        users,
        ((Number) wallets.get("total")).longValue(),
        ((Number) wallets.get("active")).longValue(),
        ((Number) wallets.get("locked")).longValue(),
        ((Number) money.get("succeeded")).longValue(),
        ((Number) money.get("failed")).longValue(),
        ((Number) delivery.get("backlog")).longValue(),
        ((Number) delivery.get("failed")).longValue());
  }

  @Transactional
  public AuditQueries.Page audit(
      UUID actor,
      UUID auditActor,
      String action,
      UUID resource,
      String from,
      String to,
      int limit,
      String cursor,
      String correlation) {
    access.requireCurrentAdmin(actor);
    var result = audits.list(auditActor, action, resource, from, to, limit, cursor);
    var range = TimeWindow.parse(from, to);
    var scope = new LinkedHashMap<String, Object>();
    scope.put("actorId", auditActor);
    scope.put("action", action);
    scope.put("resourceId", resource);
    scope.put("from", range.from());
    scope.put("to", range.to());
    scope.put("limit", limit);
    scope.put("cursorProvided", cursor != null);
    audit.query(
        actor, "CONSOLE_AUDIT_QUERIED", resource == null ? actor : resource, scope, correlation);
    return result;
  }

  private static ApiFailure missing() {
    return new ApiFailure(404, "TRANSACTION_NOT_FOUND", "Không tìm thấy giao dịch.");
  }
}
