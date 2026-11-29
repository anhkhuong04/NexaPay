package vn.nexapay.mockbank;

import java.sql.Timestamp;
import java.time.*;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.TransactionTemplate;
import vn.nexapay.audit.AuditService;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.*;

@Service
public class MockBankReconcileService {
  private final AdminAccess adminAccess;
  private final MockBankQueries queries;
  private final MockBankProviderClient providerClient;
  private final MockBankCallbackService callbacks;
  private final AuditService audit;
  private final JdbcTemplate db;
  private final TransactionTemplate tx;
  private final Clock clock;

  public MockBankReconcileService(
      AdminAccess adminAccess,
      MockBankQueries queries,
      MockBankProviderClient providerClient,
      MockBankCallbackService callbacks,
      AuditService audit,
      JdbcTemplate db,
      PlatformTransactionManager manager,
      Clock clock) {
    this.adminAccess = adminAccess;
    this.queries = queries;
    this.providerClient = providerClient;
    this.callbacks = callbacks;
    this.audit = audit;
    this.db = db;
    this.tx = new TransactionTemplate(manager);
    this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    this.tx.setTimeout(5);
    this.clock = clock;
  }

  /**
   * Reconciles a pending or review-required mock bank operation by querying the simulated provider
   * outside any DB transaction. Operators cannot force SUCCEEDED/FAILED outcomes directly.
   */
  @Transactional(propagation = Propagation.NEVER)
  public MockBankQueries.ConsoleDetail reconcile(
      UUID actorId, UUID operationId, String rawReason, String correlationId) {
    String reason = Reason.normalize(rawReason);
    String beforeStatus =
        tx.execute(
            status -> {
              adminAccess.requireCurrentAdmin(actorId);
              var rows =
                  db.query(
                      "SELECT status,acceptance_status FROM mock_bank_operations WHERE id=?",
                      (r, n) -> r.getString("status"),
                      operationId);
              if (rows.isEmpty())
                throw new ApiFailure(
                    404,
                    "MOCK_OPERATION_NOT_FOUND",
                    "Không tìm thấy giao dịch ngân hàng mô phỏng.");
              return rows.getFirst();
            });

    var queryResult =
        "SUCCEEDED".equals(beforeStatus) || "FAILED".equals(beforeStatus)
            ? new MockBankProviderClient.QueryResult(beforeStatus, false)
            : providerClient.queryOrder(operationId, correlationId);

    tx.executeWithoutResult(
        status -> {
          adminAccess.requireCurrentAdmin(actorId);
          var ops =
              db.query(
                  """
                  SELECT id,actor_id,account_id,operation_type,amount,currency,acceptance_status,status,hold_account_id,wallet_id
                  FROM mock_bank_operations WHERE id=? FOR UPDATE
                  """,
                  (r, n) ->
                      new MockBankCallbackService.OpRow(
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
          if (ops.isEmpty()) return;
          var op = ops.getFirst();
          String current = op.status();
          if ("PENDING".equals(current) && "PENDING".equals(queryResult.providerStatus())) {
            Instant now = clock.instant();
            db.update(
                "UPDATE mock_bank_operations SET status='NEEDS_REVIEW',failure_code='PROVIDER_PENDING',failure_message=?,updated_at=? WHERE id=?",
                "Nhà cung cấp mô phỏng chưa chốt kết quả; chuyển sang chờ đối soát (giữ nguyên hold).",
                Timestamp.from(now),
                op.id());
            callbacks.publishReviewNotificationIfAbsent(op, now, "PROVIDER_PENDING");
            current = "NEEDS_REVIEW";
          }
          audit.sensitive(
              actorId,
              queryResult.callbackDelivered()
                  ? "MOCK_BANK_RECONCILE_APPLIED"
                  : "MOCK_BANK_RECONCILE_CHECKED",
              operationId,
              reason,
              beforeStatus,
              current,
              correlationId);
        });

    return queries.loadConsoleDetailUnchecked(operationId);
  }
}
