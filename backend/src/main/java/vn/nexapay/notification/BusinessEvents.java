package vn.nexapay.notification;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class BusinessEvents {
  private final JdbcTemplate db;
  private final ObjectMapper json;
  private final boolean webhook;
  private final vn.nexapay.shared.SandboxMerchant sandbox;

  public BusinessEvents(
      JdbcTemplate db,
      ObjectMapper json,
      @Value("${nexapay.webhook.enabled:false}") boolean webhook,
      vn.nexapay.shared.SandboxMerchant sandbox) {
    this.db = db;
    this.json = json;
    this.webhook = webhook;
    this.sandbox = sandbox;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public long nextVersion(UUID aggregate) {
    return db.queryForObject(
        "SELECT coalesce(max(aggregate_version),0)+1 FROM outbox_events WHERE aggregate_type='PAYMENT' AND aggregate_id=?",
        Long.class,
        aggregate);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public UUID append(EventDraft draft) {
    if (draft.schemaVersion() != 1
        || draft.aggregateVersion() < 1
        || draft.recipients().isEmpty()
        || !draft.data().containsKey("operationId"))
      throw new IllegalArgumentException("Invalid event draft");
    UUID id = UUID.randomUUID();
    var envelope = new LinkedHashMap<String, Object>();
    envelope.put("id", id);
    envelope.put("type", draft.type());
    envelope.put("aggregateType", draft.aggregateType());
    envelope.put("aggregateId", draft.aggregateId());
    envelope.put("aggregateVersion", draft.aggregateVersion());
    envelope.put("occurredAt", draft.occurredAt());
    envelope.put("schemaVersion", draft.schemaVersion());
    envelope.put("data", draft.data());
    String payload;
    try {
      payload = json.writeValueAsString(envelope);
    } catch (JsonProcessingException ex) {
      throw new IllegalStateException("Event serialization failed", ex);
    }
    db.update(
        "INSERT INTO outbox_events(id,type,aggregate_type,aggregate_id,aggregate_version,occurred_at,schema_version,merchant_id,payload) VALUES(?,?,?,?,?,?,?,?,?)",
        id,
        draft.type(),
        draft.aggregateType(),
        draft.aggregateId(),
        draft.aggregateVersion(),
        Timestamp.from(draft.occurredAt()),
        draft.schemaVersion(),
        draft.merchantId(),
        payload);
    for (var target : draft.recipients()) {
      if (!Set.of("PERSONAL", "BUSINESS").contains(target.workspace())
          || target.userId() == null
          || target.scopeId() == null) throw new IllegalArgumentException("Invalid event audience");
      db.update(
          "INSERT INTO event_recipients(event_id,user_id,workspace,scope_id) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
          id,
          target.userId(),
          target.workspace(),
          target.scopeId());
    }
    enqueue(id, "IN_APP");
    if (webhook
        && draft.merchantId() != null
        && sandbox.deliversToConfiguredMerchant(draft.merchantId())) enqueue(id, "WEBHOOK");
    return id;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public UUID publishMockBank(
      String type,
      UUID operationId,
      long aggregateVersion,
      UUID recipientUserId,
      java.time.Instant occurredAt,
      Map<String, Object> data) {
    return append(
        new EventDraft(
            type,
            "MOCK_BANK",
            operationId,
            aggregateVersion,
            occurredAt,
            1,
            data,
            List.of(NotificationTarget.personal(recipientUserId)),
            null));
  }

  private void enqueue(UUID event, String consumer) {
    db.update(
        "INSERT INTO outbox_dispatches(id,event_id,consumer,destination_key) VALUES(?,?,?,?)",
        UUID.randomUUID(),
        event,
        consumer,
        consumer.equals("WEBHOOK") ? "DEMO_MERCHANT" : null);
  }
}
