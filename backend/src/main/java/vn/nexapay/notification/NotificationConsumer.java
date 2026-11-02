package vn.nexapay.notification;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationConsumer {
  private final JdbcTemplate db;
  private final OutboxStore store;

  public NotificationConsumer(JdbcTemplate db, OutboxStore store) {
    this.db = db;
    this.store = store;
  }

  @Transactional
  public boolean process(OutboxStore.Lease lease) {
    if (!lease.consumer().equals("IN_APP") || !store.lockValid(lease)) return false;
    var users =
        db.query(
            "SELECT DISTINCT user_id FROM event_recipients WHERE event_id=?",
            (r, n) -> r.getObject(1, UUID.class),
            lease.eventId());
    for (UUID user : users)
      db.update(
          "INSERT INTO notifications(id,recipient_id,event_id,occurred_at) SELECT ?,?,id,occurred_at FROM outbox_events WHERE id=? ON CONFLICT(recipient_id,event_id) DO NOTHING",
          UUID.randomUUID(),
          user,
          lease.eventId());
    if (!store.complete(lease))
      throw new IllegalStateException("Notification acknowledgment lost its lease");
    return true;
  }
}
