package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MvcResult;
import vn.nexapay.mockbank.*;

class MockBankCallbackIntegrationTest extends P1bIntegrationSupport {
  @Autowired MockBankSigner signer;
  @Autowired MockBankDispatcher dispatcher;

  private MvcResult postCallback(String eventId, String ts, String sig, byte[] body)
      throws Exception {
    var req = post("/api/v1/mock-bank/callbacks").contentType("application/json").content(body);
    if (eventId != null) req.header("X-MockBank-Event-Id", eventId);
    if (ts != null) req.header("X-MockBank-Timestamp", ts);
    if (sig != null) req.header("X-MockBank-Signature", sig);
    return mvc.perform(req).andReturn();
  }

  private byte[] callbackJson(
      UUID eventId,
      UUID opId,
      String type,
      String status,
      Object sequence,
      String amount,
      String ref,
      String failureCode)
      throws Exception {
    var map = new LinkedHashMap<String, Object>();
    map.put("eventId", eventId.toString());
    map.put("operationId", opId.toString());
    map.put("operationType", type);
    map.put("status", status);
    if (sequence != null) map.put("sequence", sequence);
    map.put("amount", amount);
    map.put("currency", "VND");
    map.put("providerRef", ref);
    map.put("failureCode", failureCode);
    map.put("failureMessage", failureCode == null ? null : "Provider failure");
    return json.writeValueAsString(map).getBytes(StandardCharsets.UTF_8);
  }

  private MvcResult signedCallback(UUID eventId, byte[] body) throws Exception {
    String ts = signer.timestamp();
    return postCallback(eventId.toString(), ts, signer.sign(ts, body), body);
  }

  @Test
  void callbackSecurityBoundariesSkewSizeMismatchConflictAndContradiction() throws Exception {
    var user = actor();
    var dep =
        postJson(
            user,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            Map.of(
                "bankCode", "DEMO_BANK_A",
                "accountLabel", "Callback test",
                "amount", "75000",
                "currency", "VND",
                "simulationScenario", "TIMEOUT"));
    assertThat(dep.getResponse().getStatus()).isEqualTo(202);
    UUID opId = UUID.fromString(node(dep).get("operationId").asText());
    dispatcher.dispatchOnce();

    UUID evt1 = UUID.randomUUID();
    byte[] validBody =
        callbackJson(evt1, opId, "MOCK_DEPOSIT", "SUCCEEDED", 1, "75000", "MB-EXT-01", null);
    String ts = signer.timestamp();
    String sig = signer.sign(ts, validBody);

    // Invalid signature -> 401, no inbox entry created.
    assertThat(
            postCallback(evt1.toString(), ts, "v1=" + "0".repeat(64), validBody)
                .getResponse()
                .getStatus())
        .isEqualTo(401);

    // Whitespace alteration breaks raw-bytes HMAC -> 401.
    byte[] mutatedWhitespace =
        (new String(validBody, StandardCharsets.UTF_8) + " ").getBytes(StandardCharsets.UTF_8);
    assertThat(postCallback(evt1.toString(), ts, sig, mutatedWhitespace).getResponse().getStatus())
        .isEqualTo(401);

    // Clock skew > 300s -> 401.
    String oldTs = Long.toString(Instant.parse("2020-01-01T00:00:00Z").getEpochSecond());
    assertThat(
            postCallback(evt1.toString(), oldTs, signer.sign(oldTs, validBody), validBody)
                .getResponse()
                .getStatus())
        .isEqualTo(401);

    // Oversized body > 8192 bytes -> 413.
    byte[] oversized = ("{\"pad\":\"" + "a".repeat(8200) + "\"}").getBytes(StandardCharsets.UTF_8);
    assertThat(
            postCallback(evt1.toString(), ts, signer.sign(ts, oversized), oversized)
                .getResponse()
                .getStatus())
        .isEqualTo(413);

    // Header/body eventId mismatch -> 400.
    UUID otherEvt = UUID.randomUUID();
    assertThat(postCallback(otherEvt.toString(), ts, sig, validBody).getResponse().getStatus())
        .isEqualTo(400);

    for (Object invalid :
        Arrays.asList(null, 0, -1, "1", 1.5, new BigInteger("9223372036854775808"))) {
      byte[] body =
          callbackJson(
              evt1, opId, "MOCK_DEPOSIT", "SUCCEEDED", invalid, "75000", "MB-EXT-01", null);
      assertThat(signedCallback(evt1, body).getResponse().getStatus())
          .as("callback sequence %s", invalid)
          .isEqualTo(400);
    }

    // Amount mismatch -> 422 CALLBACK_PAYLOAD_MISMATCH + durable inbox record.
    UUID evtMismatch = UUID.randomUUID();
    byte[] wrongAmountBody =
        callbackJson(evtMismatch, opId, "MOCK_DEPOSIT", "SUCCEEDED", 99, "99999", "MB-EXT-X", null);
    var mismatchRes =
        postCallback(evtMismatch.toString(), ts, signer.sign(ts, wrongAmountBody), wrongAmountBody);
    assertThat(mismatchRes.getResponse().getStatus()).isEqualTo(422);
    assertThat(
            db.queryForObject(
                "SELECT outcome FROM mock_bank_callback_inbox WHERE event_id=?",
                String.class,
                evtMismatch))
        .isEqualTo("PAYLOAD_MISMATCH");

    // Valid signed callback -> 200, credits 75,000 once.
    var applied = postCallback(evt1.toString(), ts, sig, validBody);
    assertThat(applied.getResponse().getStatus()).isEqualTo(200);
    assertThat(balance(user)).isEqualTo(75000L);

    // Duplicate same eventId & same bytes -> 200 idempotent, balance unchanged!
    var dupSame = postCallback(evt1.toString(), ts, sig, validBody);
    assertThat(dupSame.getResponse().getStatus()).isEqualTo(200);
    assertThat(node(dupSame).get("duplicate").asBoolean()).isTrue();
    assertThat(balance(user)).isEqualTo(75000L);

    // Duplicate same eventId with DIFFERENT bytes -> 409 CALLBACK_CONFLICT!
    byte[] tamperedSameEvent =
        callbackJson(evt1, opId, "MOCK_DEPOSIT", "FAILED", 1, "75000", "MB-EXT-01", "TAMPER");
    var conflictSameEvent =
        postCallback(evt1.toString(), ts, signer.sign(ts, tamperedSameEvent), tamperedSameEvent);
    assertThat(conflictSameEvent.getResponse().getStatus()).isEqualTo(409);
    assertThat(balance(user)).isEqualTo(75000L);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM mock_bank_callback_conflicts WHERE event_id=?",
                Long.class,
                evt1))
        .isEqualTo(1L);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE resource_id=? AND action='MOCK_BANK_CALLBACK_CONFLICT'",
                Long.class,
                opId))
        .isEqualTo(1L);

    // New eventId reporting CONTRADICTORY terminal FAILED -> 409 CALLBACK_CONTRADICTION, state
    // stays SUCCEEDED!
    UUID evtContra = UUID.randomUUID();
    byte[] contraBody =
        callbackJson(
            evtContra, opId, "MOCK_DEPOSIT", "FAILED", 2, "75000", "MB-EXT-02", "LATE_FAIL");
    var contra = postCallback(evtContra.toString(), ts, signer.sign(ts, contraBody), contraBody);
    assertThat(contra.getResponse().getStatus()).isEqualTo(409);
    assertThat(node(contra).get("code").asText()).isEqualTo("CALLBACK_CONTRADICTION");
    assertThat(getNode(user, "/mock-bank/operations/" + opId, 200).get("status").asText())
        .isEqualTo("SUCCEEDED");
    assertThat(balance(user)).isEqualTo(75000L);

    // Withdraw and fail -> late contradictory SUCCEEDED callback rejected 409 without touching
    // PERSONAL or CLEARING!
    var wit =
        postJson(
            user,
            "/mock-bank/withdrawals",
            UUID.randomUUID(),
            Map.of(
                "bankCode", "DEMO_BANK_B",
                "accountLabel", "Fail then late success",
                "amount", "20000",
                "currency", "VND",
                "simulationScenario", "FAIL_AFTER_ACCEPT"));
    UUID wId = UUID.fromString(node(wit).get("operationId").asText());
    dispatcher.dispatchOnce();
    assertThat(getNode(user, "/mock-bank/operations/" + wId, 200).get("status").asText())
        .isEqualTo("FAILED");
    assertThat(balance(user)).isEqualTo(75000L);

    UUID evtLateSuccess = UUID.randomUUID();
    byte[] lateSuccessBody =
        callbackJson(
            evtLateSuccess, wId, "MOCK_WITHDRAWAL", "SUCCEEDED", 2, "20000", "MB-LATE-OK", null);
    var contraW =
        postCallback(
            evtLateSuccess.toString(), ts, signer.sign(ts, lateSuccessBody), lateSuccessBody);
    assertThat(contraW.getResponse().getStatus()).isEqualTo(409);
    assertThat(balance(user)).isEqualTo(75000L);

    healthy();
  }

  @Test
  void outOfOrderWithdrawalCallbacksKeepHoldAndConcurrentSuccessSettlesOnce() throws Exception {
    var user = actor();
    fund(user);
    var accepted =
        postJson(
            user,
            "/mock-bank/withdrawals",
            UUID.randomUUID(),
            Map.of(
                "bankCode", "DEMO_BANK_A",
                "accountLabel", "Ordered callbacks",
                "amount", "80000",
                "currency", "VND",
                "simulationScenario", "TIMEOUT"));
    assertThat(accepted.getResponse().getStatus()).isEqualTo(202);
    UUID opId = UUID.fromString(node(accepted).path("operationId").asText());
    dispatcher.dispatchOnce();
    assertThat(
            node(withdrawalCallback(opId, "PENDING", 2, "PENDING_OBSERVED", 200))
                .path("applied")
                .asBoolean())
        .isFalse();
    withdrawalCallback(opId, "FAILED", 1, "STALE_SEQUENCE", 200);
    withdrawalCallback(opId, "PENDING", 2, "ALREADY_OBSERVED_SEQUENCE", 200);
    assertThat(
            node(withdrawalCallback(opId, "FAILED", 2, "CONTRADICTION_IGNORED", 409))
                .path("code")
                .asText())
        .isEqualTo("CALLBACK_CONTRADICTION");

    JsonNode wallet = getNode(user, "/wallets/me", 200);
    assertThat(wallet.path("availableBalance").asText()).isEqualTo("20000");
    assertThat(wallet.path("heldBalance").asText()).isEqualTo("80000");
    assertThat(getNode(user, "/mock-bank/operations/" + opId, 200).path("status").asText())
        .isEqualTo("PENDING");

    var start = new CountDownLatch(1);
    try (var pool = Executors.newFixedThreadPool(2)) {
      Callable<Boolean> success =
          () -> {
            start.await();
            UUID eventId = UUID.randomUUID();
            var response =
                signedCallback(
                    eventId,
                    callbackJson(
                        eventId,
                        opId,
                        "MOCK_WITHDRAWAL",
                        "SUCCEEDED",
                        3,
                        "80000",
                        "MB-ORDER",
                        null));
            assertThat(response.getResponse().getStatus()).isEqualTo(200);
            return node(response).path("applied").asBoolean();
          };
      var first = pool.submit(success);
      var second = pool.submit(success);
      start.countDown();
      assertThat(List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS)))
          .containsExactlyInAnyOrder(true, false);
    }
    withdrawalCallback(opId, "PENDING", 1, "STALE_SEQUENCE", 200);
    withdrawalCallback(opId, "PENDING", 4, "STALE_SEQUENCE", 200);
    withdrawalCallback(opId, "FAILED", 4, "CONTRADICTION_IGNORED", 409);

    assertThat(getNode(user, "/mock-bank/operations/" + opId, 200).path("status").asText())
        .isEqualTo("SUCCEEDED");
    wallet = getNode(user, "/wallets/me", 200);
    assertThat(wallet.path("availableBalance").asText()).isEqualTo("20000");
    assertThat(wallet.path("heldBalance").asText()).isEqualTo("0");
    assertThat(
            db.queryForList(
                "SELECT operation_type FROM ledger_transactions WHERE operation_id=?",
                String.class,
                opId))
        .containsExactlyInAnyOrder("WITHDRAWAL_HOLD", "WITHDRAWAL_SETTLE");
    healthy();
  }

  private MvcResult withdrawalCallback(
      UUID opId, String status, long sequence, String outcome, int responseStatus)
      throws Exception {
    UUID eventId = UUID.randomUUID();
    var response =
        signedCallback(
            eventId,
            callbackJson(
                eventId, opId, "MOCK_WITHDRAWAL", status, sequence, "80000", "MB-ORDER", null));
    assertThat(response.getResponse().getStatus()).isEqualTo(responseStatus);
    assertThat(
            db.queryForMap(
                "SELECT provider_sequence,outcome FROM mock_bank_callback_inbox WHERE event_id=?",
                eventId))
        .containsEntry("provider_sequence", sequence)
        .containsEntry("outcome", outcome);
    return response;
  }

  @Test
  void databaseRoleAndTriggerGuardsPreventTamperingWithHoldsOperationsAndInbox() throws Exception {
    var user = actor();
    var dep =
        postJson(
            user,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            Map.of(
                "bankCode", "DEMO_BANK_A",
                "accountLabel", "Guard",
                "amount", "50000",
                "currency", "VND",
                "simulationScenario", "SUCCEED"));
    UUID opId = UUID.fromString(node(dep).get("operationId").asText());
    dispatcher.dispatchOnce();

    // App role cannot directly update ledger posted_balance, status back from SUCCEEDED, or delete
    // operations/inbox.
    assertThatThrownBy(
            () ->
                db.update(
                    "UPDATE ledger_accounts SET posted_balance=999999 WHERE id=?",
                    wallets.reference(user.id()).accountId()))
        .isInstanceOf(Exception.class);
    assertThatThrownBy(
            () -> db.update("UPDATE mock_bank_operations SET status='FAILED' WHERE id=?", opId))
        .isInstanceOf(Exception.class);
    assertThatThrownBy(() -> db.update("DELETE FROM mock_bank_operations WHERE id=?", opId))
        .isInstanceOf(Exception.class);
    assertThatThrownBy(
            () ->
                db.update(
                    "UPDATE mock_bank_callback_inbox SET outcome='TAMPERED' WHERE operation_id=?",
                    opId))
        .isInstanceOf(Exception.class);

    healthy();
  }
}
