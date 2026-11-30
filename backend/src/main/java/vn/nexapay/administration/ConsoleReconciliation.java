package vn.nexapay.administration;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import vn.nexapay.identity.AdminAccess;

@Service
public class ConsoleReconciliation {
  public record Finding(String check, String resourceId) {}

  public record Snapshot(
      Instant observedAt,
      long totalFindings,
      List<Finding> findings,
      long oldestPendingSeconds,
      long needsReview,
      long failedWebhooks) {}

  private final JdbcTemplate db;
  private final AdminAccess access;

  public ConsoleReconciliation(JdbcTemplate db, AdminAccess access) {
    this.db = db;
    this.access = access;
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 6)
  public Snapshot snapshot(UUID actor) {
    access.requireCurrentAdmin(actor);
    var rows =
        db.query(
            """
        SELECT check_name,resource_id,count(*) OVER() AS total
        FROM reconciliation_findings()
        ORDER BY check_name,resource_id LIMIT 50
        """,
            (r, n) -> new Row(new Finding(r.getString(1), r.getString(2)), r.getLong(3)));
    var totals =
        db.queryForObject(
            """
        SELECT CURRENT_TIMESTAMP AS observed_at,
               coalesce(extract(epoch FROM CURRENT_TIMESTAMP-min(created_at) FILTER (WHERE status='PENDING'))::bigint,0) AS pending_age,
               count(*) FILTER (WHERE status='NEEDS_REVIEW') AS review,
               (SELECT count(*) FROM outbox_dispatches WHERE consumer='WEBHOOK' AND status='FAILED') AS failed
        FROM mock_bank_operations WHERE status IN ('PENDING','NEEDS_REVIEW')
        """,
            (r, n) ->
                new Totals(
                    r.getObject("observed_at", OffsetDateTime.class).toInstant(),
                    r.getLong("pending_age"),
                    r.getLong("review"),
                    r.getLong("failed")));
    return new Snapshot(
        totals.at(),
        rows.isEmpty() ? 0 : rows.getFirst().total(),
        rows.stream().map(Row::finding).toList(),
        totals.age(),
        totals.review(),
        totals.failed());
  }

  private record Row(Finding finding, long total) {}

  private record Totals(Instant at, long age, long review, long failed) {}
}
