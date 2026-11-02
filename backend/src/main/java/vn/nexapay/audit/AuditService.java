package vn.nexapay.audit;

import java.time.Clock;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class AuditService {
  private final AuditRepository repository;
  private final Clock clock;
  private final org.springframework.jdbc.core.JdbcTemplate db;

  public AuditService(
      AuditRepository repository, Clock clock, org.springframework.jdbc.core.JdbcTemplate db) {
    this.repository = repository;
    this.clock = clock;
    this.db = db;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void sensitive(
      UUID actor,
      String action,
      UUID resource,
      String reason,
      String before,
      String after,
      String correlation) {
    db.update(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,outcome,correlation_id,reason,before_state,after_state,occurred_at) VALUES(?,?,?,?,'SUCCEEDED',?,?,?,?,clock_timestamp())",
        UUID.randomUUID(),
        actor,
        action,
        resource,
        correlation,
        reason,
        before,
        after);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void record(UUID actor, String action, UUID resource, String correlation) {
    repository.save(new AuditEvent(actor, action, resource, correlation, clock.instant()));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void money(
      UUID actor, String operation, UUID resource, String status, String correlation) {
    repository.save(
        new AuditEvent(actor, operation, resource, correlation, clock.instant(), status));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void money(UUID actor, UUID resource, String status, String correlation) {
    repository.save(
        new AuditEvent(actor, "DEMO_FUNDING", resource, correlation, clock.instant(), status));
  }
}
