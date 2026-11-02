package vn.nexapay.notification.webhook.receiver;

import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class ReceiverStore {
  private final JdbcTemplate db;

  public ReceiverStore(JdbcTemplate db) {
    this.db = db;
  }

  public enum Result {
    ACCEPTED,
    DUPLICATE,
    CONFLICT
  }

  @Transactional
  public Result accept(DemoWebhookReceiver.Message message) {
    int added =
        db.update(
            "INSERT INTO demo_receiver_inbox(event_id,merchant_id,aggregate_id,aggregate_version,body_hash) VALUES(?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING",
            message.id(),
            message.merchant(),
            message.aggregate(),
            message.version(),
            message.hash());
    if (added == 0) {
      String hash =
          db.queryForObject(
              "SELECT body_hash FROM demo_receiver_inbox WHERE event_id=?",
              String.class,
              message.id());
      if (message.hash().equals(hash)) return Result.DUPLICATE;
      db.update(
          "INSERT INTO demo_receiver_conflicts(id,event_id,body_hash) VALUES(?,?,?)",
          UUID.randomUUID(),
          message.id(),
          message.hash());
      return Result.CONFLICT;
    }
    db.update(
        "INSERT INTO demo_receiver_projection(merchant_id,aggregate_id,aggregate_version,payload) VALUES(?,?,?,?) ON CONFLICT(merchant_id,aggregate_id) DO UPDATE SET aggregate_version=excluded.aggregate_version,payload=excluded.payload WHERE demo_receiver_projection.aggregate_version<excluded.aggregate_version",
        message.merchant(),
        message.aggregate(),
        message.version(),
        message.payload());
    return Result.ACCEPTED;
  }
}
