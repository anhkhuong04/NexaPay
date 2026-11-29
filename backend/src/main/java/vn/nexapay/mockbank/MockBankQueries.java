package vn.nexapay.mockbank;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.audit.AuditService;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.*;

@Service
public class MockBankQueries {
  public record OperationView(
      UUID operationId,
      String operationType,
      UUID commandKey,
      String status,
      Instant acceptedAt,
      Instant updatedAt,
      Instant decidedAt,
      String amount,
      String currency,
      String bankCode,
      String bankName,
      String accountLabel,
      String providerRef,
      String failureCode,
      String failureMessage,
      UUID holdAccountId,
      UUID walletId,
      UUID ledgerTransactionId,
      boolean reviewRequired,
      String outboxStatus) {}

  public record Page(List<OperationView> items, String nextCursor) {}

  public record CallbackReceipt(
      UUID id,
      UUID eventId,
      String eventStatus,
      String outcome,
      String bodyHash,
      Instant receivedAt) {}

  public record ConsoleDetail(
      OperationView operation,
      String holdBalance,
      List<CallbackReceipt> callbacks,
      List<UUID> auditIds) {}

  private static final Set<String> VALID_TYPES = Set.of("", "MOCK_DEPOSIT", "MOCK_WITHDRAWAL");
  private static final Set<String> VALID_STATUSES =
      Set.of("", "PENDING", "NEEDS_REVIEW", "SUCCEEDED", "FAILED");

  private final JdbcTemplate db;
  private final MockBankPolicy policy;
  private final AdminAccess adminAccess;
  private final AuditService audit;
  private final Clock clock;

  public MockBankQueries(
      JdbcTemplate db,
      MockBankPolicy policy,
      AdminAccess adminAccess,
      AuditService audit,
      Clock clock) {
    this.db = db;
    this.policy = policy;
    this.adminAccess = adminAccess;
    this.audit = audit;
    this.clock = clock;
  }

  private OperationView mapOperation(ResultSet r, int n) throws SQLException {
    Instant createdAt = r.getTimestamp("created_at").toInstant();
    String status = r.getString("status");
    boolean reviewRequired =
        "NEEDS_REVIEW".equals(status)
            || ("PENDING".equals(status)
                && !clock
                    .instant()
                    .isBefore(createdAt.plusSeconds(r.getInt("pending_timeout_seconds"))));
    var decided = r.getTimestamp("decided_at");
    return new OperationView(
        r.getObject("id", UUID.class),
        r.getString("operation_type"),
        r.getObject("command_key", UUID.class),
        status,
        createdAt,
        r.getTimestamp("updated_at").toInstant(),
        decided == null ? null : decided.toInstant(),
        Long.toString(r.getLong("amount")),
        r.getString("currency"),
        r.getString("bank_code"),
        policy.bankName(r.getString("bank_code")),
        r.getString("account_label"),
        r.getString("provider_ref"),
        r.getString("failure_code"),
        r.getString("failure_message"),
        r.getObject("hold_account_id", UUID.class),
        r.getObject("wallet_id", UUID.class),
        r.getObject("ledger_transaction_id", UUID.class),
        reviewRequired,
        r.getString("outbox_status"));
  }

  private static final String BASE_SELECT =
      """
      SELECT o.*, COALESCE(b.status, CASE WHEN o.acceptance_status = 422 THEN 'SKIPPED' ELSE 'UNKNOWN' END) AS outbox_status
      FROM mock_bank_operations o
      LEFT JOIN mock_bank_outbox b ON b.operation_id = o.id
      """;

  @Transactional(readOnly = true)
  public Page listOwned(UUID actorId, String rawType, String rawStatus, int limit, String cursor) {
    PageWindow.limit(limit);
    var window = PageWindow.parse(cursor);
    String type = rawType == null ? "" : rawType;
    String status = rawStatus == null ? "" : rawStatus;
    if (!VALID_TYPES.contains(type) || !VALID_STATUSES.contains(status))
      throw new ApiFailure(
          400, "INVALID_FILTER", "Bộ lọc giao dịch ngân hàng mô phỏng không hợp lệ.");
    var rows =
        db.query(
            BASE_SELECT
                + " WHERE o.actor_id=? AND (?='' OR o.operation_type=?) AND (?='' OR o.status=?) AND (o.created_at,o.id)<(?,?) ORDER BY o.created_at DESC,o.id DESC LIMIT ?",
            this::mapOperation,
            actorId,
            type,
            type,
            status,
            status,
            java.sql.Timestamp.from(window.at()),
            window.id(),
            limit + 1);
    return paginate(rows, limit);
  }

  @Transactional(readOnly = true)
  public OperationView getOwned(UUID actorId, UUID operationId) {
    var rows =
        db.query(
            BASE_SELECT + " WHERE o.actor_id=? AND o.id=?",
            this::mapOperation,
            actorId,
            operationId);
    if (rows.isEmpty())
      throw new ApiFailure(
          404, "MOCK_OPERATION_NOT_FOUND", "Không tìm thấy giao dịch ngân hàng mô phỏng.");
    return rows.getFirst();
  }

  @Transactional(readOnly = true)
  public OperationView getOwnedByCommand(UUID actorId, String type, UUID commandKey) {
    if (!Set.of("MOCK_DEPOSIT", "MOCK_WITHDRAWAL").contains(type))
      throw new ApiFailure(
          404, "MOCK_OPERATION_NOT_FOUND", "Không tìm thấy giao dịch ngân hàng mô phỏng.");
    var rows =
        db.query(
            BASE_SELECT + " WHERE o.actor_id=? AND o.operation_type=? AND o.command_key=?",
            this::mapOperation,
            actorId,
            type,
            commandKey);
    if (rows.isEmpty())
      throw new ApiFailure(
          404,
          "COMMAND_NOT_OBSERVED",
          "Chưa quan sát được kết quả đã lưu. Đây chưa phải kết luận thất bại.");
    return rows.getFirst();
  }

  @Transactional
  public Page listConsole(
      UUID actorId,
      String rawType,
      String rawStatus,
      UUID walletId,
      int limit,
      String cursor,
      String correlationId) {
    adminAccess.requireCurrentAdmin(actorId);
    PageWindow.limit(limit);
    var window = PageWindow.parse(cursor);
    String type = rawType == null ? "" : rawType;
    String status = rawStatus == null ? "" : rawStatus;
    if (!VALID_TYPES.contains(type) || !VALID_STATUSES.contains(status))
      throw new ApiFailure(
          400, "INVALID_FILTER", "Bộ lọc giao dịch ngân hàng mô phỏng không hợp lệ.");
    var rows =
        db.query(
            BASE_SELECT
                + " WHERE (?='' OR o.operation_type=?) AND (?='' OR o.status=?) AND (?::uuid IS NULL OR o.wallet_id=?) AND (o.created_at,o.id)<(?,?) ORDER BY o.created_at DESC,o.id DESC LIMIT ?",
            this::mapOperation,
            type,
            type,
            status,
            status,
            walletId,
            walletId,
            java.sql.Timestamp.from(window.at()),
            window.id(),
            limit + 1);
    var scope = new LinkedHashMap<String, Object>();
    scope.put("operationType", type);
    scope.put("status", status);
    scope.put("walletId", walletId);
    scope.put("limit", limit);
    scope.put("cursorProvided", cursor != null);
    audit.query(
        actorId,
        "CONSOLE_MOCK_BANK_QUERIED",
        walletId != null ? walletId : actorId,
        scope,
        correlationId);
    return paginate(rows, limit);
  }

  @Transactional
  public ConsoleDetail detailConsole(UUID actorId, UUID operationId, String correlationId) {
    adminAccess.requireCurrentAdmin(actorId);
    var detail = loadConsoleDetailUnchecked(operationId);
    audit.record(actorId, "CONSOLE_MOCK_BANK_VIEWED", operationId, correlationId);
    return detail;
  }

  @Transactional(readOnly = true)
  public ConsoleDetail loadConsoleDetailUnchecked(UUID operationId) {
    var rows = db.query(BASE_SELECT + " WHERE o.id=?", this::mapOperation, operationId);
    if (rows.isEmpty())
      throw new ApiFailure(
          404, "MOCK_OPERATION_NOT_FOUND", "Không tìm thấy giao dịch ngân hàng mô phỏng.");
    var op = rows.getFirst();
    String holdBalance = null;
    if (op.holdAccountId() != null) {
      Long val =
          db.queryForObject(
              "SELECT posted_balance FROM ledger_accounts WHERE id=?",
              Long.class,
              op.holdAccountId());
      holdBalance = val == null ? null : Long.toString(val);
    }
    var callbacks =
        db.query(
            "SELECT id,event_id,event_status,outcome,body_hash,received_at FROM mock_bank_callback_inbox WHERE operation_id=? ORDER BY received_at DESC LIMIT 20",
            (r, n) ->
                new CallbackReceipt(
                    r.getObject("id", UUID.class),
                    r.getObject("event_id", UUID.class),
                    r.getString("event_status"),
                    r.getString("outcome"),
                    r.getString("body_hash"),
                    r.getTimestamp("received_at").toInstant()),
            operationId);
    var auditIds =
        db.query(
            "SELECT id FROM audit_events WHERE resource_id=? ORDER BY occurred_at DESC, id DESC LIMIT 50",
            (r, n) -> r.getObject(1, UUID.class),
            operationId);
    return new ConsoleDetail(op, holdBalance, callbacks, auditIds);
  }

  private static Page paginate(List<OperationView> rows, int limit) {
    boolean more = rows.size() > limit;
    var items = List.copyOf(rows.subList(0, Math.min(limit, rows.size())));
    String next = null;
    if (more) {
      var last = items.getLast();
      next = PageWindow.encode(last.acceptedAt(), last.operationId());
    }
    return new Page(items, next);
  }
}
