package vn.nexapay.mockbank;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.*;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.*;

@Component
public class MockBankProviderClient {
  public record DispatchResult(boolean completed, int httpStatus, String errorCode) {}

  public record QueryResult(String providerStatus, boolean callbackDelivered) {}

  private final JdbcTemplate db;
  private final TransactionTemplate providerTx;
  private final ObjectMapper json;
  private final MockBankSigner signer;
  private final MockBankCallbackService callbacks;
  private final Clock clock;

  public MockBankProviderClient(
      JdbcTemplate db,
      PlatformTransactionManager manager,
      ObjectMapper json,
      MockBankSigner signer,
      MockBankCallbackService callbacks,
      Clock clock) {
    this.db = db;
    this.providerTx = new TransactionTemplate(manager);
    this.providerTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    this.providerTx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    this.providerTx.setTimeout(5);
    this.json = json;
    this.signer = signer;
    this.callbacks = callbacks;
    this.clock = clock;
  }

  @Transactional(propagation = Propagation.NEVER)
  public DispatchResult submitOrder(UUID operationId, String correlationId) {
    if (TransactionSynchronizationManager.isActualTransactionActive())
      throw new IllegalStateException(
          "MockBankProviderClient must execute outside DB transactions");
    OrderRow order = ensureOrder(operationId);
    if (order == null || "PENDING".equals(order.providerStatus())) {
      return new DispatchResult(true, 202, null);
    }
    int status = deliverSignedCallback(order, correlationId);
    if ("DUPLICATE_CALLBACK".equals(order.simulationScenario()) && status < 400) {
      deliverSignedCallback(order, correlationId);
    }
    return new DispatchResult(status < 400, status, status < 400 ? null : "CALLBACK_" + status);
  }

  @Transactional(propagation = Propagation.NEVER)
  public QueryResult queryOrder(UUID operationId, String correlationId) {
    if (TransactionSynchronizationManager.isActualTransactionActive())
      throw new IllegalStateException(
          "MockBankProviderClient must execute outside DB transactions");
    OrderRow order = ensureOrder(operationId);
    if (order == null) return new QueryResult("UNKNOWN", false);
    if ("PENDING".equals(order.providerStatus())) {
      return new QueryResult("PENDING", false);
    }
    int status = deliverSignedCallback(order, correlationId);
    return new QueryResult(order.providerStatus(), status < 400);
  }

  private OrderRow ensureOrder(UUID operationId) {
    return providerTx.execute(
        status -> {
          var existing =
              db.query(
                  """
                  SELECT operation_id,operation_type,amount,currency,simulation_scenario,provider_ref,provider_status,failure_code,failure_message,event_id
                  FROM mock_provider_orders WHERE operation_id=?
                  """,
                  (r, n) ->
                      new OrderRow(
                          r.getObject("operation_id", UUID.class),
                          r.getString("operation_type"),
                          r.getLong("amount"),
                          r.getString("currency"),
                          r.getString("simulation_scenario"),
                          r.getString("provider_ref"),
                          r.getString("provider_status"),
                          r.getString("failure_code"),
                          r.getString("failure_message"),
                          r.getObject("event_id", UUID.class)),
                  operationId);
          if (!existing.isEmpty()) return existing.getFirst();

          var ops =
              db.query(
                  """
                  SELECT id,operation_type,bank_code,amount,currency,simulation_scenario,acceptance_status
                  FROM mock_bank_operations WHERE id=?
                  """,
                  (r, n) ->
                      new OpSpec(
                          r.getObject("id", UUID.class),
                          r.getString("operation_type"),
                          r.getString("bank_code"),
                          r.getLong("amount"),
                          r.getString("currency"),
                          r.getString("simulation_scenario"),
                          r.getInt("acceptance_status")),
                  operationId);
          if (ops.isEmpty() || ops.getFirst().acceptanceStatus() != 202) return null;

          var spec = ops.getFirst();
          String providerStatus;
          String failCode = null;
          String failMsg = null;
          Instant now = clock.instant();
          Instant decidedAt = now;
          switch (spec.scenario()) {
            case "TIMEOUT" -> {
              providerStatus = "PENDING";
              decidedAt = null;
            }
            case "FAIL_AFTER_ACCEPT" -> {
              providerStatus = "FAILED";
              failCode = "PROVIDER_REJECTED";
              failMsg = "Ngân hàng mô phỏng từ chối sau khi tiếp nhận.";
            }
            default -> providerStatus = "SUCCEEDED";
          }
          String ref = "MB-" + spec.id().toString().substring(0, 8).toUpperCase(Locale.ROOT);
          UUID eventId = UUID.randomUUID();
          db.update(
              """
              INSERT INTO mock_provider_orders(
                provider_order_id,operation_id,operation_type,bank_code,amount,currency,
                simulation_scenario,provider_ref,provider_status,failure_code,failure_message,
                event_id,created_at,decided_at
              ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
              ON CONFLICT (operation_id) DO NOTHING
              """,
              UUID.randomUUID(),
              spec.id(),
              spec.type(),
              spec.bankCode(),
              spec.amount(),
              spec.currency(),
              spec.scenario(),
              ref,
              providerStatus,
              failCode,
              failMsg,
              eventId,
              Timestamp.from(now),
              decidedAt == null ? null : Timestamp.from(decidedAt));
          return db.queryForObject(
              """
              SELECT operation_id,operation_type,amount,currency,simulation_scenario,provider_ref,provider_status,failure_code,failure_message,event_id
              FROM mock_provider_orders WHERE operation_id=?
              """,
              (r, n) ->
                  new OrderRow(
                      r.getObject("operation_id", UUID.class),
                      r.getString("operation_type"),
                      r.getLong("amount"),
                      r.getString("currency"),
                      r.getString("simulation_scenario"),
                      r.getString("provider_ref"),
                      r.getString("provider_status"),
                      r.getString("failure_code"),
                      r.getString("failure_message"),
                      r.getObject("event_id", UUID.class)),
              operationId);
        });
  }

  private int deliverSignedCallback(OrderRow order, String correlationId) {
    // A V11 provider order needs a new event ID for the sequenced payload.
    UUID eventId =
        UUID.nameUUIDFromBytes(
            ("mock-bank:sequenced:" + order.eventId()).getBytes(StandardCharsets.UTF_8));
    var payload =
        new MockBankCallbackService.CallbackPayload(
            eventId.toString(),
            order.operationId().toString(),
            order.operationType(),
            order.providerStatus(),
            1L,
            Long.toString(order.amount()),
            order.currency(),
            order.providerRef(),
            order.failureCode(),
            order.failureMessage());
    byte[] rawBody;
    try {
      rawBody = json.writeValueAsString(payload).getBytes(StandardCharsets.UTF_8);
    } catch (Exception ex) {
      throw new IllegalStateException("Cannot serialize mock provider callback", ex);
    }
    String ts = signer.timestamp();
    String sig = signer.sign(ts, rawBody);
    var outcome = callbacks.receiveHttp(eventId.toString(), ts, sig, rawBody, correlationId);
    return outcome.httpStatus();
  }

  private record OpSpec(
      UUID id,
      String type,
      String bankCode,
      long amount,
      String currency,
      String scenario,
      int acceptanceStatus) {}

  private record OrderRow(
      UUID operationId,
      String operationType,
      long amount,
      String currency,
      String simulationScenario,
      String providerRef,
      String providerStatus,
      String failureCode,
      String failureMessage,
      UUID eventId) {}
}
