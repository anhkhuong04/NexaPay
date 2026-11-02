package vn.nexapay.notification;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.audit.AuditService;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.*;

@Service
public class DeliveryOperations {
  private final JdbcTemplate db;
  private final AdminAccess access;
  private final AuditService audit;
  private final DeliveryQueries queries;

  public DeliveryOperations(
      JdbcTemplate db, AdminAccess access, AuditService audit, DeliveryQueries queries) {
    this.db = db;
    this.access = access;
    this.audit = audit;
    this.queries = queries;
  }

  @Transactional(timeout = 6)
  public DeliveryQueries.View retry(UUID actor, UUID id, String reason, String correlation) {
    access.requireCurrentAdmin(actor);
    String why = Reason.normalize(reason);
    db.execute("SET LOCAL lock_timeout='2s'");
    var rows =
        db.queryForList("SELECT status,cycle FROM outbox_dispatches WHERE id=? FOR UPDATE", id);
    if (rows.isEmpty()) throw new ApiFailure(404, "DELIVERY_NOT_FOUND", "Không tìm thấy delivery.");
    access.requireCurrentAdmin(actor);
    var row = rows.getFirst();
    String state = (String) row.get("status");
    int cycle = (Integer) row.get("cycle");
    if (state.equals("FAILED")) {
      db.update(
          "UPDATE outbox_dispatches SET status='READY',cycle=cycle+1,attempts=0,next_at=clock_timestamp(),error_code=NULL,lease_token=NULL,lease_until=NULL WHERE id=?",
          id);
      audit.sensitive(actor, "DELIVERY_RETRIED", id, why, "FAILED", "READY", correlation);
    } else if (cycle <= 1 || !java.util.Set.of("READY", "RETRY", "LEASED").contains(state))
      throw new ApiFailure(
          409, "DELIVERY_NOT_RETRYABLE", "Chỉ delivery FAILED có thể bắt đầu chu kỳ gửi lại.");
    return queries.find(id, null);
  }
}
