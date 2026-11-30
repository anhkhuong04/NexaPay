package vn.nexapay.notification;

import io.micrometer.core.instrument.MeterRegistry;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class OutboxStore {
  public record Lease(
      UUID id,
      UUID eventId,
      String consumer,
      UUID token,
      int cycle,
      int attempt,
      String payload,
      String destinationKey,
      UUID merchantId) {}

  private final JdbcTemplate db;
  private final MeterRegistry metrics;

  public OutboxStore(JdbcTemplate db, MeterRegistry metrics) {
    this.db = db;
    this.metrics = metrics;
    metrics.gauge("nexapay.outbox.backlog", this, s -> s.backlog());
    metrics.gauge("nexapay.outbox.lag.seconds", this, s -> s.lag());
  }

  double backlog() {
    return db.queryForObject(
        "SELECT count(*)::double precision FROM outbox_dispatches WHERE status IN ('READY','RETRY','LEASED')",
        Double.class);
  }

  double lag() {
    return db.queryForObject(
        "SELECT coalesce(extract(epoch FROM clock_timestamp()-min(e.occurred_at)),0)::double precision FROM outbox_dispatches d JOIN outbox_events e ON e.id=d.event_id WHERE d.status IN ('READY','RETRY','LEASED')",
        Double.class);
  }

  @Transactional
  public Optional<Lease> claim(String consumer) {
    if (!Set.of("IN_APP", "WEBHOOK").contains(consumer))
      throw new IllegalArgumentException("Invalid consumer");
    db.update(
        "UPDATE dispatch_attempts a SET outcome='UNOBSERVED',finished_at=clock_timestamp(),error_code='LEASE_EXPIRED' FROM outbox_dispatches d WHERE a.dispatch_id=d.id AND a.cycle=d.cycle AND a.attempt=d.attempts AND a.outcome='STARTED' AND d.consumer=? AND d.status='LEASED' AND d.lease_until<=clock_timestamp()",
        consumer);
    db.update(
        "UPDATE outbox_dispatches SET status='FAILED',lease_token=NULL,lease_until=NULL,error_code='LEASE_EXPIRED' WHERE consumer=? AND status='LEASED' AND lease_until<=clock_timestamp() AND attempts=8",
        consumer);
    var ids =
        db.query(
            "SELECT id FROM outbox_dispatches WHERE consumer=? AND attempts<8 AND ((status IN ('READY','RETRY') AND next_at<=clock_timestamp()) OR (status='LEASED' AND lease_until<=clock_timestamp())) ORDER BY next_at,id FOR UPDATE SKIP LOCKED LIMIT 1",
            (r, n) -> r.getObject(1, UUID.class),
            consumer);
    if (ids.isEmpty()) return Optional.empty();
    UUID id = ids.getFirst(), token = UUID.randomUUID();
    db.update(
        "UPDATE outbox_dispatches SET status='LEASED',attempts=attempts+1,lease_token=?,lease_until=clock_timestamp()+interval '30 seconds',error_code=NULL WHERE id=?",
        token,
        id);
    var lease =
        db.queryForObject(
            "SELECT d.*,e.payload,e.merchant_id FROM outbox_dispatches d JOIN outbox_events e ON e.id=d.event_id WHERE d.id=?",
            (r, n) ->
                new Lease(
                    id,
                    r.getObject("event_id", UUID.class),
                    consumer,
                    token,
                    r.getInt("cycle"),
                    r.getInt("attempts"),
                    r.getString("payload"),
                    r.getString("destination_key"),
                    r.getObject("merchant_id", UUID.class)),
            id);
    db.update(
        "INSERT INTO dispatch_attempts(dispatch_id,cycle,attempt) VALUES(?,?,?)",
        id,
        lease.cycle(),
        lease.attempt());
    metrics.counter("nexapay.outbox.attempts", "channel", consumer).increment();
    if (lease.attempt() > 1 || lease.cycle() > 1)
      metrics.counter("nexapay.outbox.retries", "channel", consumer).increment();
    return Optional.of(lease);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public boolean lockValid(Lease lease) {
    return !db.queryForList(
            "SELECT id FROM outbox_dispatches WHERE id=? AND lease_token=? AND status='LEASED' AND lease_until>clock_timestamp() FOR UPDATE",
            lease.id(),
            lease.token())
        .isEmpty();
  }

  @Transactional
  public boolean complete(Lease lease) {
    return finish(lease, true, null, null);
  }

  @Transactional
  public boolean fail(Lease lease, String code) {
    return finish(lease, false, code, null);
  }

  @Transactional(readOnly = true)
  public boolean isCurrent(Lease lease) {
    return db.queryForObject(
        "SELECT EXISTS(SELECT 1 FROM outbox_dispatches WHERE id=? AND lease_token=? AND status='LEASED' AND lease_until>clock_timestamp())",
        Boolean.class,
        lease.id(),
        lease.token());
  }

  @Transactional
  public boolean complete(Lease lease, Integer httpStatus) {
    return finish(lease, true, null, httpStatus);
  }

  @Transactional
  public boolean fail(Lease lease, String code, Integer httpStatus) {
    return finish(lease, false, code, httpStatus);
  }

  private boolean finish(Lease lease, boolean success, String code, Integer httpStatus) {
    if (!lockValid(lease)) return false;
    int delay =
        switch (lease.attempt()) {
          case 1 -> 10;
          case 2 -> 30;
          case 3 -> 120;
          case 4 -> 600;
          case 5 -> 1800;
          case 6 -> 7200;
          default -> 21600;
        };
    String state = success ? "COMPLETED" : lease.attempt() == 8 ? "FAILED" : "RETRY";
    db.update(
        "UPDATE outbox_dispatches SET status=?,next_at=clock_timestamp()+(?*interval '1 second'),lease_token=NULL,lease_until=NULL,error_code=? WHERE id=? AND lease_token=?",
        state,
        delay,
        code,
        lease.id(),
        lease.token());
    db.update(
        "UPDATE dispatch_attempts SET finished_at=clock_timestamp(),outcome=?,error_code=?,http_status=? WHERE dispatch_id=? AND cycle=? AND attempt=? AND outcome='STARTED'",
        success ? "SUCCEEDED" : "FAILED",
        code,
        httpStatus,
        lease.id(),
        lease.cycle(),
        lease.attempt());
    if (!success)
      metrics.counter("nexapay.outbox.failures", "channel", lease.consumer()).increment();
    return true;
  }
}
