package vn.nexapay.mockbank;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.*;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import vn.nexapay.audit.AuditService;
import vn.nexapay.ledger.*;
import vn.nexapay.notification.BusinessEvents;
import vn.nexapay.shared.ApiFailure;

@Service
public class MockBankCallbackService {
  @JsonIgnoreProperties(ignoreUnknown = false)
  public record CallbackPayload(
      @NotNull String eventId,
      @NotNull String operationId,
      @NotNull @Pattern(regexp = "MOCK_DEPOSIT|MOCK_WITHDRAWAL") String operationType,
      @NotNull @Pattern(regexp = "PENDING|SUCCEEDED|FAILED") String status,
      @NotNull @Positive Long sequence,
      @NotNull @Pattern(regexp = "[1-9][0-9]{0,8}") String amount,
      @NotNull @Pattern(regexp = "VND") String currency,
      @NotNull @Size(min = 1, max = 80) String providerRef,
      @Size(max = 48) String failureCode,
      @Size(max = 240) String failureMessage) {}

  public record CallbackOutcome(
      int httpStatus,
      boolean accepted,
      boolean applied,
      boolean duplicate,
      boolean contradiction,
      String status,
      String errorCode,
      String errorMessage) {}

  private final JdbcTemplate db;
  private final TransactionTemplate tx;
  private final ObjectMapper json;
  private final Validator validator;
  private final MockBankSigner signer;
  private final MockBankCallbackRateLimit rateLimit;
  private final MoneyPostingService posting;
  private final LedgerAccounts ledgerAccounts;
  private final AuditService audit;
  private final BusinessEvents events;
  private final Clock clock;

  public MockBankCallbackService(
      JdbcTemplate db,
      PlatformTransactionManager manager,
      ObjectMapper json,
      Validator validator,
      MockBankSigner signer,
      MockBankCallbackRateLimit rateLimit,
      MoneyPostingService posting,
      LedgerAccounts ledgerAccounts,
      AuditService audit,
      BusinessEvents events,
      Clock clock) {
    this.db = db;
    this.tx = new TransactionTemplate(manager);
    this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    this.tx.setTimeout(6);
    this.json = json;
    this.validator = validator;
    this.signer = signer;
    this.rateLimit = rateLimit;
    this.posting = posting;
    this.ledgerAccounts = ledgerAccounts;
    this.audit = audit;
    this.events = events;
    this.clock = clock;
  }

  public CallbackOutcome receiveHttp(
      String eventIdHeader,
      String timestampHeader,
      String signatureHeader,
      byte[] rawBody,
      String correlationId) {
    rateLimit.acquire();
    UUID headerEventId = parseUuid(eventIdHeader, "INVALID_CALLBACK_EVENT");
    if (rawBody == null || rawBody.length == 0)
      throw new ApiFailure(400, "INVALID_CALLBACK", "Thiếu nội dung callback.");
    if (rawBody.length > MockBankPolicy.MAX_CALLBACK_BYTES)
      throw new ApiFailure(413, "PAYLOAD_TOO_LARGE", "Nội dung callback vượt giới hạn.");
    if (!signer.authentic(timestampHeader, signatureHeader, rawBody))
      throw new ApiFailure(
          401, "INVALID_CALLBACK_SIGNATURE", "Chữ ký hoặc dấu thời gian callback không hợp lệ.");

    CallbackPayload payload;
    try {
      var body = json.readTree(rawBody);
      var sequence = body.path("sequence");
      if (!sequence.isIntegralNumber() || !sequence.canConvertToLong())
        throw new IllegalArgumentException("Expected integer callback sequence");
      payload = json.treeToValue(body, CallbackPayload.class);
    } catch (Exception ex) {
      throw new ApiFailure(400, "INVALID_CALLBACK", "Payload callback không hợp lệ.");
    }
    if (!validator.validate(payload).isEmpty())
      throw new ApiFailure(400, "INVALID_CALLBACK", "Payload callback không hợp lệ.");
    UUID bodyEventId = parseUuid(payload.eventId(), "INVALID_CALLBACK_EVENT");
    UUID operationId = parseUuid(payload.operationId(), "INVALID_CALLBACK");
    if (!bodyEventId.equals(headerEventId)
        || payload.providerRef().codePoints().anyMatch(Character::isISOControl))
      throw new ApiFailure(400, "INVALID_CALLBACK", "Thông tin định danh callback không khớp.");

    long amount = Long.parseLong(payload.amount());
    if (amount < MockBankPolicy.MIN_AMOUNT || amount > MockBankPolicy.MAX_AMOUNT)
      throw new ApiFailure(400, "INVALID_CALLBACK", "Số tiền callback không hợp lệ.");

    String bodyHash = signer.sha256Hex(rawBody);
    return processVerified(bodyEventId, operationId, amount, bodyHash, payload, correlationId);
  }

  CallbackOutcome processVerified(
      UUID eventId,
      UUID operationId,
      long amount,
      String bodyHash,
      CallbackPayload payload,
      String correlationId) {
    return tx.execute(
        status -> {
          db.execute("SET LOCAL lock_timeout='2s'");
          db.execute("SET LOCAL statement_timeout='5s'");
          db.queryForObject(
              "SELECT pg_advisory_xact_lock(hashtextextended(?, 0)) IS NULL",
              Boolean.class,
              "MOCK_BANK:" + eventId);

          var seen =
              db.query(
                  """
                  SELECT i.body_hash,i.operation_id,o.actor_id,o.status
                  FROM mock_bank_callback_inbox i
                  LEFT JOIN mock_bank_operations o ON o.id=i.operation_id
                  WHERE i.provider='MOCK_BANK' AND i.event_id=?
                  """,
                  (r, n) ->
                      new Seen(
                          r.getString("body_hash"),
                          r.getObject("operation_id", UUID.class),
                          r.getObject("actor_id", UUID.class),
                          r.getString("status")),
                  eventId);
          if (!seen.isEmpty()) {
            var prior = seen.getFirst();
            if (!prior.bodyHash().equals(bodyHash)) {
              db.update(
                  "INSERT INTO mock_bank_callback_conflicts(id,provider,event_id,operation_id,body_hash,received_at) VALUES (?,'MOCK_BANK',?,?,?,?)",
                  UUID.randomUUID(),
                  eventId,
                  operationId,
                  bodyHash,
                  Timestamp.from(clock.instant()));
              if (prior.actorId() != null)
                audit.operationEvent(
                    prior.actorId(),
                    "MOCK_BANK_CALLBACK_CONFLICT",
                    prior.operationId(),
                    "FAILED",
                    "Callback event ID was reused with different content",
                    prior.status(),
                    prior.status(),
                    correlationId);
              return new CallbackOutcome(
                  409,
                  false,
                  false,
                  false,
                  false,
                  null,
                  "CALLBACK_CONFLICT",
                  "Sự kiện callback trùng mã nhưng khác nội dung.");
            }
            return new CallbackOutcome(200, true, false, true, false, prior.status(), null, null);
          }

          Instant now = clock.instant();
          Timestamp ts = Timestamp.from(now);
          var ops =
              db.query(
                  """
                  SELECT id,actor_id,account_id,operation_type,amount,currency,acceptance_status,status,hold_account_id,wallet_id
                  FROM mock_bank_operations WHERE id=? FOR UPDATE
                  """,
                  (r, n) ->
                      new OpRow(
                          r.getObject("id", UUID.class),
                          r.getObject("actor_id", UUID.class),
                          r.getObject("account_id", UUID.class),
                          r.getString("operation_type"),
                          r.getLong("amount"),
                          r.getString("currency"),
                          r.getInt("acceptance_status"),
                          r.getString("status"),
                          r.getObject("hold_account_id", UUID.class),
                          r.getObject("wallet_id", UUID.class)),
                  operationId);
          if (ops.isEmpty()) {
            insertInbox(eventId, operationId, payload, amount, bodyHash, "UNKNOWN_OPERATION", ts);
            return new CallbackOutcome(
                422,
                false,
                false,
                false,
                false,
                null,
                "UNKNOWN_OPERATION",
                "Không tìm thấy lệnh ngân hàng mô phỏng tương ứng.");
          }

          var op = ops.getFirst();
          if (!op.operationType().equals(payload.operationType())
              || op.amount() != amount
              || !op.currency().equals(payload.currency())
              || op.acceptanceStatus() != 202) {
            insertInbox(eventId, operationId, payload, amount, bodyHash, "PAYLOAD_MISMATCH", ts);
            audit.operationEvent(
                op.actorId(),
                "MOCK_BANK_CALLBACK_MISMATCH",
                operationId,
                "FAILED",
                "Callback payload does not match accepted operation",
                op.status(),
                op.status(),
                correlationId);
            return new CallbackOutcome(
                422,
                false,
                false,
                false,
                false,
                op.status(),
                "CALLBACK_PAYLOAD_MISMATCH",
                "Thông tin callback không khớp với giao dịch đã tiếp nhận.");
          }

          boolean pending = payload.status().equals("PENDING");
          if (op.status().equals("SUCCEEDED") || op.status().equals("FAILED")) {
            if (pending) return observe(eventId, op, payload, bodyHash, "STALE_SEQUENCE", ts);
            if (op.status().equals(payload.status()))
              return observe(eventId, op, payload, bodyHash, "ALREADY_TERMINAL_SAME", ts);
            return contradict(eventId, op, payload, bodyHash, ts, correlationId);
          }

          var observations =
              db.query(
                  """
                  SELECT provider_sequence,event_status
                  FROM mock_bank_callback_inbox
                  WHERE provider='MOCK_BANK' AND operation_id=? AND provider_sequence IS NOT NULL
                    AND outcome IN ('PENDING_OBSERVED','APPLIED','LIMIT_EXCEEDED_NEEDS_REVIEW')
                  ORDER BY provider_sequence DESC LIMIT 1
                  """,
                  (r, n) -> new Observation(r.getLong(1), r.getString(2)),
                  op.id());
          if (!observations.isEmpty()) {
            var latest = observations.getFirst();
            if (payload.sequence() < latest.sequence())
              return observe(eventId, op, payload, bodyHash, "STALE_SEQUENCE", ts);
            if (payload.sequence() == latest.sequence()) {
              if (payload.status().equals(latest.status()))
                return observe(eventId, op, payload, bodyHash, "ALREADY_OBSERVED_SEQUENCE", ts);
              return contradict(eventId, op, payload, bodyHash, ts, correlationId);
            }
            if (!latest.status().equals("PENDING")) {
              if (pending) return observe(eventId, op, payload, bodyHash, "STALE_SEQUENCE", ts);
              if (!payload.status().equals(latest.status()))
                return contradict(eventId, op, payload, bodyHash, ts, correlationId);
            }
          }
          if (pending) return observe(eventId, op, payload, bodyHash, "PENDING_OBSERVED", ts);

          long nextEventVersion = op.status().equals("NEEDS_REVIEW") ? 2L : 1L;
          UUID clearingId = ledgerAccounts.clearingAccountId();

          if (op.operationType().equals("MOCK_DEPOSIT")) {
            if (payload.status().equals("SUCCEEDED")) {
              var locked = posting.lock(List.of(op.accountId(), clearingId));
              var personal = locked.get(op.accountId());
              if (personal.balance() + ledgerAccounts.heldBalance(op.accountId())
                  > AccountLimits.CUSTOMER_MAX - op.amount()) {
                db.update(
                    "UPDATE mock_bank_operations SET status='NEEDS_REVIEW',provider_ref=?,failure_code='BALANCE_LIMIT_EXCEEDED',failure_message=?,updated_at=? WHERE id=?",
                    payload.providerRef().strip(),
                    "Cộng tiền nạp sẽ vượt trần tổng số dư 1.000.000.000.000 VND; giữ chờ đối soát.",
                    ts,
                    op.id());
                insertInbox(
                    eventId,
                    operationId,
                    payload,
                    amount,
                    bodyHash,
                    "LIMIT_EXCEEDED_NEEDS_REVIEW",
                    ts);
                audit.operationEvent(
                    op.actorId(),
                    "MOCK_DEPOSIT_LIMIT_REVIEW",
                    op.id(),
                    "FAILED",
                    "Deposit settlement would exceed customer total limit",
                    op.status(),
                    "NEEDS_REVIEW",
                    correlationId);
                publishReviewNotificationIfAbsent(op, now, "BALANCE_LIMIT_EXCEEDED");
                return new CallbackOutcome(
                    200, true, false, false, false, "NEEDS_REVIEW", null, null);
              }
              UUID txId =
                  posting.post(
                      "MOCK_DEPOSIT_CREDIT",
                      op.id(),
                      List.of(
                          new MoneyPostingService.Entry(clearingId, -op.amount()),
                          new MoneyPostingService.Entry(op.accountId(), op.amount())));
              db.update(
                  "UPDATE mock_bank_operations SET status='SUCCEEDED',ledger_transaction_id=?,provider_ref=?,failure_code=NULL,failure_message=NULL,updated_at=?,decided_at=? WHERE id=?",
                  txId,
                  payload.providerRef().strip(),
                  ts,
                  ts,
                  op.id());
              insertInbox(eventId, operationId, payload, amount, bodyHash, "APPLIED", ts);
              String reason =
                  personal.status().equals("ACTIVE")
                      ? "Deposit settled via signed callback"
                      : "Deposit settled while wallet locked (accepted before lock)";
              audit.operationEvent(
                  op.actorId(),
                  "MOCK_DEPOSIT_SUCCEEDED",
                  op.id(),
                  "SUCCEEDED",
                  reason,
                  op.status(),
                  "SUCCEEDED",
                  correlationId);
              publishMockBankEvent("deposit.succeeded", op, nextEventVersion, now, null);
              return new CallbackOutcome(200, true, true, false, false, "SUCCEEDED", null, null);
            } else {
              String code = safeCode(payload.failureCode(), "PROVIDER_REJECTED");
              String msg =
                  safeMsg(payload.failureMessage(), "Ngân hàng mô phỏng từ chối lệnh nạp.");
              db.update(
                  "UPDATE mock_bank_operations SET status='FAILED',provider_ref=?,failure_code=?,failure_message=?,updated_at=?,decided_at=? WHERE id=?",
                  payload.providerRef().strip(),
                  code,
                  msg,
                  ts,
                  ts,
                  op.id());
              insertInbox(eventId, operationId, payload, amount, bodyHash, "APPLIED", ts);
              audit.operationEvent(
                  op.actorId(),
                  "MOCK_DEPOSIT_FAILED",
                  op.id(),
                  "SUCCEEDED",
                  "Deposit failed per provider callback",
                  op.status(),
                  "FAILED",
                  correlationId);
              publishMockBankEvent("deposit.failed", op, nextEventVersion, now, code);
              return new CallbackOutcome(200, true, true, false, false, "FAILED", null, null);
            }
          } else {
            if (payload.status().equals("SUCCEEDED")) {
              var locked = posting.lock(List.of(op.accountId(), op.holdAccountId(), clearingId));
              var personal = locked.get(op.accountId());
              UUID txId =
                  posting.post(
                      "WITHDRAWAL_SETTLE",
                      op.id(),
                      List.of(
                          new MoneyPostingService.Entry(op.holdAccountId(), -op.amount()),
                          new MoneyPostingService.Entry(clearingId, op.amount())));
              db.update(
                  "UPDATE mock_bank_operations SET status='SUCCEEDED',ledger_transaction_id=?,provider_ref=?,failure_code=NULL,failure_message=NULL,updated_at=?,decided_at=? WHERE id=?",
                  txId,
                  payload.providerRef().strip(),
                  ts,
                  ts,
                  op.id());
              insertInbox(eventId, operationId, payload, amount, bodyHash, "APPLIED", ts);
              String reason =
                  personal.status().equals("ACTIVE")
                      ? "Withdrawal hold settled via signed callback"
                      : "Withdrawal hold settled while wallet locked (accepted before lock)";
              audit.operationEvent(
                  op.actorId(),
                  "MOCK_WITHDRAWAL_SUCCEEDED",
                  op.id(),
                  "SUCCEEDED",
                  reason,
                  op.status(),
                  "SUCCEEDED",
                  correlationId);
              publishMockBankEvent("withdrawal.succeeded", op, nextEventVersion, now, null);
              return new CallbackOutcome(200, true, true, false, false, "SUCCEEDED", null, null);
            } else {
              var locked = posting.lock(List.of(op.accountId(), op.holdAccountId()));
              var personal = locked.get(op.accountId());
              String code = safeCode(payload.failureCode(), "PROVIDER_REJECTED");
              String msg =
                  safeMsg(
                      payload.failureMessage(),
                      "Ngân hàng mô phỏng từ chối lệnh rút; tiền tạm giữ đã hoàn về ví.");
              UUID txId =
                  posting.post(
                      "WITHDRAWAL_RELEASE",
                      op.id(),
                      List.of(
                          new MoneyPostingService.Entry(op.holdAccountId(), -op.amount()),
                          new MoneyPostingService.Entry(op.accountId(), op.amount())));
              db.update(
                  "UPDATE mock_bank_operations SET status='FAILED',ledger_transaction_id=?,provider_ref=?,failure_code=?,failure_message=?,updated_at=?,decided_at=? WHERE id=?",
                  txId,
                  payload.providerRef().strip(),
                  code,
                  msg,
                  ts,
                  ts,
                  op.id());
              insertInbox(eventId, operationId, payload, amount, bodyHash, "APPLIED", ts);
              String reason =
                  personal.status().equals("ACTIVE")
                      ? "Withdrawal hold released per provider failure"
                      : "Withdrawal hold released while wallet locked (accepted before lock)";
              audit.operationEvent(
                  op.actorId(),
                  "MOCK_WITHDRAWAL_FAILED",
                  op.id(),
                  "SUCCEEDED",
                  reason,
                  op.status(),
                  "FAILED",
                  correlationId);
              publishMockBankEvent("withdrawal.failed", op, nextEventVersion, now, code);
              return new CallbackOutcome(200, true, true, false, false, "FAILED", null, null);
            }
          }
        });
  }

  void publishReviewNotificationIfAbsent(OpRow op, Instant now, String reasonCode) {
    Boolean exists =
        db.queryForObject(
            "SELECT EXISTS(SELECT 1 FROM outbox_events WHERE aggregate_type='MOCK_BANK' AND aggregate_id=? AND type='mockbank.needs_review')",
            Boolean.class,
            op.id());
    if (Boolean.TRUE.equals(exists)) return;
    publishMockBankEvent("mockbank.needs_review", op, 1L, now, reasonCode);
  }

  void publishMockBankEvent(
      String eventType, OpRow op, long version, Instant occurredAt, String errorCode) {
    Map<String, Object> data = new LinkedHashMap<>();
    data.put("operationId", op.id().toString());
    data.put("operationType", op.operationType());
    data.put("amount", Long.toString(op.amount()));
    data.put("currency", op.currency());
    data.put("walletId", op.walletId().toString());
    if (errorCode != null) data.put("errorCode", errorCode);
    events.publishMockBank(eventType, op.id(), version, op.actorId(), occurredAt, data);
  }

  private CallbackOutcome observe(
      UUID eventId,
      OpRow op,
      CallbackPayload payload,
      String bodyHash,
      String outcome,
      Timestamp ts) {
    insertInbox(eventId, op.id(), payload, op.amount(), bodyHash, outcome, ts);
    return new CallbackOutcome(200, true, false, false, false, op.status(), null, null);
  }

  private CallbackOutcome contradict(
      UUID eventId,
      OpRow op,
      CallbackPayload payload,
      String bodyHash,
      Timestamp ts,
      String correlationId) {
    insertInbox(eventId, op.id(), payload, op.amount(), bodyHash, "CONTRADICTION_IGNORED", ts);
    audit.operationEvent(
        op.actorId(),
        "MOCK_BANK_CALLBACK_CONTRADICTION",
        op.id(),
        "FAILED",
        "Conflicting provider result for sequence " + payload.sequence(),
        op.status(),
        op.status(),
        correlationId);
    return new CallbackOutcome(
        409,
        false,
        false,
        false,
        true,
        op.status(),
        "CALLBACK_CONTRADICTION",
        "Trạng thái callback mâu thuẫn với kết quả đã ghi nhận.");
  }

  private void insertInbox(
      UUID eventId,
      UUID operationId,
      CallbackPayload payload,
      long amount,
      String bodyHash,
      String outcome,
      Timestamp receivedAt) {
    db.update(
        """
        INSERT INTO mock_bank_callback_inbox(
          id,provider,event_id,operation_id,event_status,provider_sequence,amount,currency,
          body_hash,outcome,received_at
        ) VALUES (?,'MOCK_BANK',?,?,?,?,?,?,?,?,?)
        """,
        UUID.randomUUID(),
        eventId,
        operationId,
        payload.status(),
        payload.sequence(),
        amount,
        payload.currency(),
        bodyHash,
        outcome,
        receivedAt);
  }

  private static UUID parseUuid(String raw, String code) {
    try {
      UUID id = UUID.fromString(raw);
      if (!id.toString().equalsIgnoreCase(raw)) throw new IllegalArgumentException();
      return id;
    } catch (Exception ex) {
      throw new ApiFailure(400, code, "Định danh UUID callback không hợp lệ.");
    }
  }

  private static String safeCode(String raw, String fallback) {
    if (raw == null || raw.isBlank()) return fallback;
    String s = raw.strip();
    return s.length() > 48 ? s.substring(0, 48) : s;
  }

  private static String safeMsg(String raw, String fallback) {
    if (raw == null || raw.isBlank()) return fallback;
    String s = raw.strip();
    return s.length() > 240 ? s.substring(0, 240) : s;
  }

  private record Seen(String bodyHash, UUID operationId, UUID actorId, String status) {}

  private record Observation(long sequence, String status) {}

  record OpRow(
      UUID id,
      UUID actorId,
      UUID accountId,
      String operationType,
      long amount,
      String currency,
      int acceptanceStatus,
      String status,
      UUID holdAccountId,
      UUID walletId) {}
}
