package vn.nexapay.mockbank;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import vn.nexapay.audit.AuditService;
import vn.nexapay.ledger.*;
import vn.nexapay.shared.ApiFailure;
import vn.nexapay.wallet.WalletService;

@Service
public class MockBankAcceptance {
  public record Acceptance(
      UUID operationId,
      String operationType,
      UUID commandKey,
      String status,
      int originalHttpStatus,
      Instant acceptedAt,
      String amount,
      String currency,
      String bankCode,
      String bankName,
      String accountLabel,
      UUID holdAccountId,
      String errorCode,
      String errorMessage) {}

  private final JdbcTemplate db;
  private final TransactionTemplate tx;
  private final ObjectMapper json;
  private final WalletService wallets;
  private final MoneyPostingService posting;
  private final LedgerAccounts ledgerAccounts;
  private final AuditService audit;
  private final Clock clock;
  private final MockBankPolicy policy;
  private final MockBankSigner signer;

  public MockBankAcceptance(
      JdbcTemplate db,
      PlatformTransactionManager manager,
      ObjectMapper json,
      WalletService wallets,
      MoneyPostingService posting,
      LedgerAccounts ledgerAccounts,
      AuditService audit,
      Clock clock,
      MockBankPolicy policy,
      MockBankSigner signer) {
    this.db = db;
    this.tx = new TransactionTemplate(manager);
    this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    this.tx.setTimeout(6);
    this.json = json;
    this.wallets = wallets;
    this.posting = posting;
    this.ledgerAccounts = ledgerAccounts;
    this.audit = audit;
    this.clock = clock;
    this.policy = policy;
    this.signer = signer;
  }

  public Acceptance submitDeposit(
      UUID actorId, UUID commandKey, MockBankPolicy.SubmitIntent intent, String correlationId) {
    return accept(actorId, "MOCK_DEPOSIT", commandKey, intent, correlationId);
  }

  public Acceptance submitWithdrawal(
      UUID actorId, UUID commandKey, MockBankPolicy.SubmitIntent intent, String correlationId) {
    return accept(actorId, "MOCK_WITHDRAWAL", commandKey, intent, correlationId);
  }

  private Acceptance accept(
      UUID actorId,
      String operationType,
      UUID commandKey,
      MockBankPolicy.SubmitIntent intent,
      String correlationId) {
    String requestHash =
        signer.sha256Hex(
            actorId
                + "|"
                + operationType
                + "|"
                + intent.bankCode()
                + "|"
                + intent.accountLabel()
                + "|"
                + intent.amount()
                + "|VND|"
                + intent.scenario());
    return tx.execute(
        status -> {
          db.execute("SET LOCAL lock_timeout='2s'");
          db.execute("SET LOCAL statement_timeout='5s'");
          db.queryForObject(
              "SELECT pg_advisory_xact_lock(hashtextextended(?, 0)) IS NULL",
              Boolean.class,
              actorId + ":" + operationType + ":" + commandKey);

          var existing =
              db.query(
                  "SELECT request_hash,acceptance_payload FROM mock_bank_operations WHERE actor_id=? AND operation_type=? AND command_key=?",
                  (r, n) ->
                      new Existing(r.getString("request_hash"), r.getString("acceptance_payload")),
                  actorId,
                  operationType,
                  commandKey);
          if (!existing.isEmpty()) {
            var row = existing.getFirst();
            if (!row.requestHash().equals(requestHash))
              throw new ApiFailure(
                  409, "IDEMPOTENCY_CONFLICT", "Mã thao tác đã dùng cho một nội dung khác.");
            return decodeAcceptance(row.acceptancePayload());
          }

          var wallet = wallets.reference(actorId);
          var locked = posting.lock(List.of(wallet.accountId()));
          var personal = locked.get(wallet.accountId());
          if (personal == null || !personal.type().equals("PERSONAL"))
            throw new IllegalStateException("Invalid personal wallet account");

          String errorCode = null;
          String errorMessage = null;
          if (!personal.status().equals("ACTIVE")) {
            errorCode = "WALLET_LOCKED";
            errorMessage = "Ví cá nhân đang bị khóa.";
          } else if (operationType.equals("MOCK_DEPOSIT")
              && personal.balance() + ledgerAccounts.heldBalance(wallet.accountId())
                  > AccountLimits.CUSTOMER_MAX - intent.amount()) {
            errorCode = "BALANCE_LIMIT_EXCEEDED";
            errorMessage = "Số dư nạp vượt quá hạn mức ví cho phép.";
          } else if (operationType.equals("MOCK_WITHDRAWAL")
              && personal.balance() < intent.amount()) {
            errorCode = "INSUFFICIENT_FUNDS";
            errorMessage = "Số dư khả dụng không đủ để thực hiện rút tiền.";
          }

          Instant now = clock.instant();
          UUID opId = UUID.randomUUID();
          UUID holdAccountId = null;
          UUID holdTxId = null;
          int httpStatus;
          String opStatus;

          if (errorCode != null) {
            httpStatus = 422;
            opStatus = "FAILED";
          } else {
            httpStatus = 202;
            opStatus = "PENDING";
            if (operationType.equals("MOCK_WITHDRAWAL")) {
              holdAccountId = ledgerAccounts.createWithdrawalHoldAccount();
              holdTxId =
                  posting.post(
                      "WITHDRAWAL_HOLD",
                      opId,
                      List.of(
                          new MoneyPostingService.Entry(wallet.accountId(), -intent.amount()),
                          new MoneyPostingService.Entry(holdAccountId, intent.amount())));
            }
          }

          Acceptance acceptance =
              new Acceptance(
                  opId,
                  operationType,
                  commandKey,
                  opStatus,
                  httpStatus,
                  now,
                  Long.toString(intent.amount()),
                  "VND",
                  intent.bankCode(),
                  intent.bankName(),
                  intent.accountLabel(),
                  holdAccountId,
                  errorCode,
                  errorMessage);

          String payloadJson = encodeAcceptance(acceptance);
          Timestamp ts = Timestamp.from(now);
          db.update(
              """
              INSERT INTO mock_bank_operations(
                id,command_key,actor_id,wallet_id,account_id,operation_type,bank_code,
                account_label,amount,currency,request_hash,acceptance_status,acceptance_payload,
                status,hold_account_id,hold_tx_id,simulation_scenario,failure_code,failure_message,
                correlation_id,created_at,updated_at,decided_at,pending_timeout_seconds
              ) VALUES (?,?,?,?,?,?,?,?,?,'VND',?,?,?,?,?,?,?,?,?,?,?,?,?,?)
              """,
              opId,
              commandKey,
              actorId,
              wallet.walletId(),
              wallet.accountId(),
              operationType,
              intent.bankCode(),
              intent.accountLabel(),
              intent.amount(),
              requestHash,
              httpStatus,
              payloadJson,
              opStatus,
              holdAccountId,
              holdTxId,
              intent.scenario(),
              errorCode,
              errorMessage,
              correlationId,
              ts,
              ts,
              errorCode != null ? ts : null,
              policy.pendingTimeoutSeconds());

          if (httpStatus == 202) {
            db.update(
                "INSERT INTO mock_bank_outbox(id,operation_id,status,cycle,attempts,next_at,created_at,updated_at) VALUES (?,?,'READY',1,0,?,?,?)",
                UUID.randomUUID(),
                opId,
                ts,
                ts,
                ts);
            audit.money(actorId, operationType + "_ACCEPTED", opId, "SUCCEEDED", correlationId);
          } else {
            audit.money(actorId, operationType + "_REFUSED", opId, "FAILED", correlationId);
          }

          return acceptance;
        });
  }

  private record Existing(String requestHash, String acceptancePayload) {}

  private String encodeAcceptance(Acceptance value) {
    try {
      return json.writeValueAsString(value);
    } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
      throw new IllegalStateException("Cannot serialize mock bank acceptance", ex);
    }
  }

  private Acceptance decodeAcceptance(String value) {
    try {
      return json.readValue(value, Acceptance.class);
    } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
      throw new IllegalStateException("Cannot parse mock bank acceptance", ex);
    }
  }
}
