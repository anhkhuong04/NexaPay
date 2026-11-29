package vn.nexapay.mockbank;

import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.*;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.TransactionTemplate;
import vn.nexapay.audit.AuditService;

@Component
public class MockBankDispatcher {
  private static final long LEASE_SECONDS = 30L;
  private static final List<Integer> BACKOFF_SECONDS =
      List.of(0, 10, 30, 120, 600, 1800, 7200, 21600);

  private final JdbcTemplate db;
  private final TransactionTemplate tx;
  private final MockBankPolicy policy;
  private final MockBankProviderClient providerClient;
  private final MockBankCallbackService callbacks;
  private final AuditService audit;
  private final Clock clock;

  public MockBankDispatcher(
      JdbcTemplate db,
      PlatformTransactionManager manager,
      MockBankPolicy policy,
      MockBankProviderClient providerClient,
      MockBankCallbackService callbacks,
      AuditService audit,
      Clock clock) {
    this.db = db;
    this.tx = new TransactionTemplate(manager);
    this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    this.tx.setTimeout(5);
    this.policy = policy;
    this.providerClient = providerClient;
    this.callbacks = callbacks;
    this.audit = audit;
    this.clock = clock;
  }

  @Scheduled(fixedDelay = 1000)
  void scheduledDispatch() {
    if (!policy.workerEnabled()) return;
    dispatchOnce();
    sweepOverduePending();
  }

  @Transactional(propagation = Propagation.NEVER)
  public int dispatchOnce() {
    int handled = 0;
    for (Lease lease : claimBatch(20)) {
      var result = providerClient.submitOrder(lease.operationId(), "mockbank-dispatch");
      finishAttempt(lease, result);
      handled++;
    }
    return handled;
  }

  @Transactional(propagation = Propagation.NEVER)
  public int sweepOverduePending() {
    List<UUID> overdue =
        db.query(
            "SELECT operation_id FROM mock_bank_overdue_pending(?) ORDER BY created_at,operation_id LIMIT 50",
            (r, n) -> r.getObject(1, UUID.class),
            Timestamp.from(clock.instant()));
    int transitioned = 0;
    for (UUID id : overdue) {
      Boolean moved =
          tx.execute(
              status -> {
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
                        id);
                if (ops.isEmpty() || !ops.getFirst().status().equals("PENDING")) return false;
                Instant now = clock.instant();
                var op = ops.getFirst();
                db.update(
                    "UPDATE mock_bank_operations SET status='NEEDS_REVIEW',failure_code='PENDING_TIMEOUT',failure_message=?,updated_at=? WHERE id=?",
                    "Quá thời gian chờ ngân hàng phản hồi. Giao dịch cần đối soát.",
                    Timestamp.from(now),
                    op.id());
                audit.operationEvent(
                    op.actorId(),
                    "MOCK_BANK_TIMEOUT_REVIEW",
                    op.id(),
                    "SUCCEEDED",
                    "Pending exceeded timeout threshold; moved to NEEDS_REVIEW without releasing hold",
                    "PENDING",
                    "NEEDS_REVIEW",
                    "mockbank-sweeper");
                callbacks.publishReviewNotificationIfAbsent(op, now, "PENDING_TIMEOUT");
                return true;
              });
      if (Boolean.TRUE.equals(moved)) transitioned++;
    }
    return transitioned;
  }

  private List<Lease> claimBatch(int limit) {
    return tx.execute(
        status -> {
          Instant now = clock.instant();
          Timestamp nowTs = Timestamp.from(now);
          Timestamp leaseUntil = Timestamp.from(now.plusSeconds(LEASE_SECONDS));
          var candidates =
              db.query(
                  """
                  SELECT id,operation_id,cycle,attempts FROM mock_bank_outbox
                  WHERE ((status IN ('READY','RETRY') AND next_at<=?) OR (status='LEASED' AND lease_until<=?))
                  ORDER BY next_at ASC, id ASC LIMIT ? FOR UPDATE SKIP LOCKED
                  """,
                  (r, n) ->
                      new Candidate(
                          r.getObject("id", UUID.class),
                          r.getObject("operation_id", UUID.class),
                          r.getInt("cycle"),
                          r.getInt("attempts")),
                  nowTs,
                  nowTs,
                  limit);
          List<Lease> leases = new ArrayList<>(candidates.size());
          for (var c : candidates) {
            int nextAttempt = c.attempts() + 1;
            if (nextAttempt > 8) {
              db.update(
                  "UPDATE mock_bank_outbox SET status='FAILED',lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=?",
                  nowTs,
                  c.id());
              continue;
            }
            UUID token = UUID.randomUUID();
            db.update(
                "UPDATE mock_bank_outbox SET status='LEASED',attempts=?,lease_token=?,lease_until=?,updated_at=? WHERE id=?",
                nextAttempt,
                token,
                leaseUntil,
                nowTs,
                c.id());
            db.update(
                "INSERT INTO mock_bank_outbox_attempts(dispatch_id,cycle,attempt,started_at,outcome) VALUES (?,?,?,?,'STARTED') ON CONFLICT DO NOTHING",
                c.id(),
                c.cycle(),
                nextAttempt,
                nowTs);
            leases.add(new Lease(c.id(), c.operationId(), c.cycle(), nextAttempt, token));
          }
          return leases;
        });
  }

  private void finishAttempt(Lease lease, MockBankProviderClient.DispatchResult result) {
    tx.executeWithoutResult(
        status -> {
          Instant now = clock.instant();
          Timestamp ts = Timestamp.from(now);
          if (result.completed()) {
            int updated =
                db.update(
                    "UPDATE mock_bank_outbox SET status='COMPLETED',lease_token=NULL,lease_until=NULL,error_code=NULL,updated_at=? WHERE id=? AND status='LEASED' AND lease_token=?",
                    ts,
                    lease.outboxId(),
                    lease.leaseToken());
            if (updated == 1) {
              db.update(
                  "UPDATE mock_bank_outbox_attempts SET finished_at=?,outcome='SUCCEEDED',http_status=? WHERE dispatch_id=? AND cycle=? AND attempt=?",
                  ts,
                  result.httpStatus(),
                  lease.outboxId(),
                  lease.cycle(),
                  lease.attempt());
            }
            return;
          }
          boolean exhausted = lease.attempt() >= 8;
          String nextStatus = exhausted ? "FAILED" : "RETRY";
          int delay = BACKOFF_SECONDS.get(Math.min(lease.attempt(), BACKOFF_SECONDS.size() - 1));
          int updated =
              db.update(
                  "UPDATE mock_bank_outbox SET status=?,next_at=?,lease_token=NULL,lease_until=NULL,error_code=?,updated_at=? WHERE id=? AND status='LEASED' AND lease_token=?",
                  nextStatus,
                  Timestamp.from(now.plusSeconds(delay)),
                  result.errorCode(),
                  ts,
                  lease.outboxId(),
                  lease.leaseToken());
          if (updated == 1) {
            db.update(
                "UPDATE mock_bank_outbox_attempts SET finished_at=?,outcome='FAILED',http_status=?,error_code=? WHERE dispatch_id=? AND cycle=? AND attempt=?",
                ts,
                result.httpStatus(),
                result.errorCode(),
                lease.outboxId(),
                lease.cycle(),
                lease.attempt());
          }
        });
  }

  private record Candidate(UUID id, UUID operationId, int cycle, int attempts) {}

  private record Lease(UUID outboxId, UUID operationId, int cycle, int attempt, UUID leaseToken) {}
}
