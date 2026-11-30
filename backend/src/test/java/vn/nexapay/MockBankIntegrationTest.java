package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import vn.nexapay.mockbank.*;
import vn.nexapay.notification.NotificationConsumer;
import vn.nexapay.notification.OutboxStore;

class MockBankIntegrationTest extends P1bIntegrationSupport {
  @Autowired MockBankDispatcher dispatcher;
  @Autowired OutboxStore outboxStore;
  @Autowired NotificationConsumer notificationConsumer;

  private void drainInApp() {
    owner()
        .update(
            "UPDATE outbox_dispatches SET next_at=clock_timestamp()-interval '1 second' WHERE consumer='IN_APP' AND status IN ('READY','RETRY')");
    while (true) {
      var lease = outboxStore.claim("IN_APP");
      if (lease.isEmpty()) return;
      notificationConsumer.process(lease.get());
    }
  }

  private Map<String, Object> mockReq(String bank, String label, String amount, String scenario) {
    var body = new LinkedHashMap<String, Object>();
    body.put("bankCode", bank);
    body.put("accountLabel", label);
    body.put("amount", amount);
    body.put("currency", "VND");
    if (scenario != null) body.put("simulationScenario", scenario);
    return body;
  }

  @Test
  void depositAccepted202DoesNotCreditUntilCallbackAndCreditsOnce() throws Exception {
    var user = actor();
    UUID key = UUID.randomUUID();
    var req = mockReq("DEMO_BANK_A", "Demo Alpha 01", "100000", "SUCCEED");

    var first = postJson(user, "/mock-bank/deposits", key, req);
    assertThat(first.getResponse().getStatus()).isEqualTo(202);
    var acc = node(first);
    UUID opId = UUID.fromString(acc.get("operationId").asText());
    assertThat(acc.get("status").asText()).isEqualTo("PENDING");
    assertThat(acc.get("originalHttpStatus").asInt()).isEqualTo(202);
    assertThat(acc.get("holdAccountId").isNull()).isTrue();

    // Before callback: balance stays 0, no deposit ledger entry.
    var walletBefore = getNode(user, "/wallets/me", 200);
    assertThat(walletBefore.get("availableBalance").asText()).isEqualTo("0");
    assertThat(walletBefore.get("heldBalance").asText()).isEqualTo("0");
    assertThat(walletBefore.get("totalBalance").asText()).isEqualTo("0");

    // Replay while PENDING -> exact 202.
    var replayPending = postJson(user, "/mock-bank/deposits", key, req);
    assertThat(replayPending.getResponse().getStatus()).isEqualTo(202);
    assertThat(node(replayPending)).isEqualTo(acc);

    // Same key with different payload -> 409 conflict.
    var conflict =
        postJson(
            user,
            "/mock-bank/deposits",
            key,
            mockReq("DEMO_BANK_A", "Demo Alpha 01", "50000", "SUCCEED"));
    assertThat(conflict.getResponse().getStatus()).isEqualTo(409);

    // Dispatch provider -> signed callback -> MOCK_DEPOSIT_CREDIT posted once.
    assertThat(dispatcher.dispatchOnce()).isGreaterThanOrEqualTo(1);

    var live = getNode(user, "/mock-bank/operations/" + opId, 200);
    assertThat(live.get("status").asText()).isEqualTo("SUCCEEDED");
    assertThat(live.get("ledgerTransactionId").asText()).isNotBlank();
    assertThat(live.get("providerRef").asText()).startsWith("MB-");

    // Live command status reflects SUCCEEDED while POST replay keeps original 202 acceptance!
    var cmd = getNode(user, "/commands/MOCK_DEPOSIT/" + key, 200);
    assertThat(cmd.get("status").asText()).isEqualTo("SUCCEEDED");
    assertThat(getNode(user, "/commands", 200).get("items").toString()).contains(opId.toString());
    var replayAfter = postJson(user, "/mock-bank/deposits", key, req);
    assertThat(replayAfter.getResponse().getStatus()).isEqualTo(202);
    assertThat(node(replayAfter)).isEqualTo(acc);

    var walletAfter = getNode(user, "/wallets/me", 200);
    assertThat(walletAfter.get("availableBalance").asText()).isEqualTo("100000");
    assertThat(walletAfter.get("heldBalance").asText()).isEqualTo("0");
    assertThat(walletAfter.get("totalBalance").asText()).isEqualTo("100000");

    // Unrelated user gets safe 404.
    var other = actor();
    getNode(other, "/mock-bank/operations/" + opId, 404);

    // Appears in terminal history & CSV export, plus IN_APP notification.
    drainInApp();
    var txList = getNode(user, "/transactions?type=FUNDING&status=SUCCEEDED", 200);
    assertThat(txList.get("items").toString()).contains(opId.toString());
    var notif = getNode(user, "/notifications", 200);
    assertThat(notif.get("items").get(0).get("type").asText()).isEqualTo("deposit.succeeded");
    assertThat(notif.get("items").get(0).get("link").asText())
        .isEqualTo("/app/mock-bank/operations/" + opId);

    healthy();
  }

  @Test
  void withdrawalHoldReservesFundsBlocksP2pSettlesAndReleasesCorrectly() throws Exception {
    var user = actor();
    var recipient = actor();
    // Seed 100,000 via deposit
    postJson(
        user,
        "/mock-bank/deposits",
        UUID.randomUUID(),
        mockReq("DEMO_BANK_A", "Seed", "100000", "SUCCEED"));
    dispatcher.dispatchOnce();

    // MM-11 exact scenario: withdraw 80,000 -> available=20,000, held=80,000, total=100,000
    UUID wKey = UUID.randomUUID();
    var wRes =
        postJson(
            user,
            "/mock-bank/withdrawals",
            wKey,
            mockReq("DEMO_BANK_B", "Demo Beta 99", "80000", "SUCCEED"));
    assertThat(wRes.getResponse().getStatus()).isEqualTo(202);
    UUID opId = UUID.fromString(node(wRes).get("operationId").asText());
    UUID holdAccountId = UUID.fromString(node(wRes).get("holdAccountId").asText());

    var w = getNode(user, "/wallets/me", 200);
    assertThat(w.get("availableBalance").asText()).isEqualTo("20000");
    assertThat(w.get("heldBalance").asText()).isEqualTo("80000");
    assertThat(w.get("totalBalance").asText()).isEqualTo("100000");
    assertThat(
            db.queryForObject(
                "SELECT posted_balance FROM ledger_accounts WHERE id=?", Long.class, holdAccountId))
        .isEqualTo(80000L);

    // P2P transfer of 50,000 must fail (available is only 20,000).
    UUID recipientWallet =
        UUID.fromString(getNode(recipient, "/wallets/me", 200).get("id").asText());
    var blockedP2p =
        postJson(
            user,
            "/transfers",
            UUID.randomUUID(),
            Map.of(
                "destinationWalletId",
                recipientWallet.toString(),
                "amount",
                "50000",
                "currency",
                "VND",
                "note",
                "Should block"));
    assertThat(blockedP2p.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(blockedP2p).get("error").get("code").asText()).isEqualTo("INSUFFICIENT_FUNDS");

    // Withdrawal > available fails immutably with 422 and NO hold created.
    var overWithdraw =
        postJson(
            user,
            "/mock-bank/withdrawals",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_B", "Demo Beta 99", "30000", "SUCCEED"));
    assertThat(overWithdraw.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(overWithdraw).get("holdAccountId").isNull()).isTrue();
    assertThat(node(overWithdraw).get("errorCode").asText()).isEqualTo("INSUFFICIENT_FUNDS");

    // Settle withdrawal -> hold becomes 0, available=20,000, total=20,000
    dispatcher.dispatchOnce();
    w = getNode(user, "/wallets/me", 200);
    assertThat(w.get("availableBalance").asText()).isEqualTo("20000");
    assertThat(w.get("heldBalance").asText()).isEqualTo("0");
    assertThat(w.get("totalBalance").asText()).isEqualTo("20000");
    assertThat(
            db.queryForObject(
                "SELECT posted_balance FROM ledger_accounts WHERE id=?", Long.class, holdAccountId))
        .isZero();

    // Withdrawal FAIL_AFTER_ACCEPT -> hold releases back to PERSONAL
    var failAccept =
        postJson(
            user,
            "/mock-bank/withdrawals",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_C", "Demo Gamma", "15000", "FAIL_AFTER_ACCEPT"));
    assertThat(failAccept.getResponse().getStatus()).isEqualTo(202);
    UUID failOpId = UUID.fromString(node(failAccept).get("operationId").asText());
    assertThat(getNode(user, "/wallets/me", 200).get("availableBalance").asText())
        .isEqualTo("5000");
    assertThat(getNode(user, "/wallets/me", 200).get("heldBalance").asText()).isEqualTo("15000");

    dispatcher.dispatchOnce();
    w = getNode(user, "/wallets/me", 200);
    assertThat(w.get("availableBalance").asText()).isEqualTo("20000");
    assertThat(w.get("heldBalance").asText()).isEqualTo("0");
    assertThat(w.get("totalBalance").asText()).isEqualTo("20000");
    assertThat(getNode(user, "/mock-bank/operations/" + failOpId, 200).get("status").asText())
        .isEqualTo("FAILED");

    drainInApp();
    var notifs = getNode(user, "/notifications", 200);
    assertThat(notifs.get("items").toString()).contains("withdrawal.succeeded");
    assertThat(notifs.get("items").toString()).contains("withdrawal.failed");

    healthy();
  }

  @Test
  void concurrentDuplicateWithdrawalAndTotalLimitIncludingHoldAreEnforced() throws Exception {
    var user = actor();
    var sender = actor();
    fund(sender);

    // Give user 100,000,000 * 10 = 1,000,000,000? Let's test exact CUSTOMER_MAX (10^12) quickly via
    // valid 10,000 settled batches.
    UUID userAccount = wallets.reference(user.id()).accountId();
    UUID userWallet = wallets.reference(user.id()).walletId();
    UUID clearingId =
        owner().queryForObject("SELECT clearing_account_id FROM demo_environment", UUID.class);

    // Concurrent same-key withdrawal check with normal balance first
    postJson(
        user,
        "/mock-bank/deposits",
        UUID.randomUUID(),
        mockReq("DEMO_BANK_A", "Concurrent seed", "100000", "SUCCEED"));
    dispatcher.dispatchOnce();

    UUID dupKey = UUID.randomUUID();
    var start = new CountDownLatch(1);
    var pool = Executors.newFixedThreadPool(2);
    try {
      Callable<Integer> call =
          () -> {
            start.await();
            return postJson(
                    user,
                    "/mock-bank/withdrawals",
                    dupKey,
                    mockReq("DEMO_BANK_A", "Concurrent", "40000", "TIMEOUT"))
                .getResponse()
                .getStatus();
          };
      var f1 = pool.submit(call);
      var f2 = pool.submit(call);
      start.countDown();
      assertThat(f1.get()).isEqualTo(202);
      assertThat(f2.get()).isEqualTo(202);
    } finally {
      pool.shutdownNow();
    }
    var afterConcurrent = getNode(user, "/wallets/me", 200);
    assertThat(afterConcurrent.get("availableBalance").asText()).isEqualTo("60000");
    assertThat(afterConcurrent.get("heldBalance").asText()).isEqualTo("40000");
    assertThat(afterConcurrent.get("totalBalance").asText()).isEqualTo("100000");
    dispatcher.dispatchOnce();

    // Now test CUSTOMER_MAX (10^12) across available + held on another fresh actor
    var highUser = actor();
    UUID highAccount = wallets.reference(highUser.id()).accountId();
    UUID highWallet = wallets.reference(highUser.id()).walletId();
    owner()
        .execute(
            """
            DO $$
            DECLARE
              i INT;
              op_id UUID;
              tx_id UUID;
              u_id UUID := '%s'::uuid;
              w_id UUID := '%s'::uuid;
              a_id UUID := '%s'::uuid;
              c_id UUID := '%s'::uuid;
            BEGIN
              FOR i IN 1..9999 LOOP
                op_id := gen_random_uuid();
                tx_id := gen_random_uuid();
                INSERT INTO ledger_transactions(id,operation_type,operation_id,currency)
                  VALUES (tx_id,'MOCK_DEPOSIT_CREDIT',op_id,'VND');
                INSERT INTO ledger_entries(id,transaction_id,account_id,amount,currency)
                  VALUES (gen_random_uuid(),tx_id,c_id,-100000000,'VND'),
                         (gen_random_uuid(),tx_id,a_id,100000000,'VND');
                INSERT INTO mock_bank_operations(
                  id,command_key,actor_id,wallet_id,account_id,operation_type,bank_code,
                  account_label,amount,currency,request_hash,acceptance_status,acceptance_payload,
                  status,ledger_transaction_id,provider_ref,created_at,updated_at,decided_at
                ) VALUES (
                  op_id,gen_random_uuid(),u_id,w_id,a_id,'MOCK_DEPOSIT','DEMO_BANK_A',
                  'Seed',100000000,'VND',repeat('0',64),202,'{}','SUCCEEDED',tx_id,'MB-SEED',
                  clock_timestamp(),clock_timestamp(),clock_timestamp()
                );
                INSERT INTO mock_bank_outbox(id,operation_id,status,cycle,attempts,next_at,created_at,updated_at)
                  VALUES (gen_random_uuid(),op_id,'COMPLETED',1,1,clock_timestamp(),clock_timestamp(),clock_timestamp());
              END LOOP;
            END $$;
            """
                .formatted(highUser.id(), highWallet, highAccount, clearingId));

    // Top up 99,960,000 via real deposit -> balance = 999,999,960,000 (headroom = 40,000)
    postJson(
        highUser,
        "/mock-bank/deposits",
        UUID.randomUUID(),
        mockReq("DEMO_BANK_A", "Final", "99960000", "SUCCEED"));
    dispatcher.dispatchOnce();
    assertThat(balance(highUser)).isEqualTo(999_999_960_000L);

    // Accept two 30,000 deposits while total headroom is 40,000 (each individually fits at accept).
    var dep1 =
        postJson(
            highUser,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_A", "Overflow1", "30000", "SUCCEED"));
    var dep2 =
        postJson(
            highUser,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_A", "Overflow2", "30000", "SUCCEED"));
    assertThat(dep1.getResponse().getStatus()).isEqualTo(202);
    assertThat(dep2.getResponse().getStatus()).isEqualTo(202);

    // Withdraw 80,000 (TIMEOUT so hold stays open): available=999,999,880,000, held=80,000,
    // total=999,999,960,000!
    // Notice available + 100,000 = 999,999,980,000 <= 10^12, YET total + 100,000 > 10^12!
    var holdW =
        postJson(
            highUser,
            "/mock-bank/withdrawals",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_B", "Hold", "80000", "TIMEOUT"));
    assertThat(holdW.getResponse().getStatus()).isEqualTo(202);

    // P0 Funding (+100,000) MUST reject because available + held + 100,000 > CUSTOMER_MAX!
    var fundBlocked =
        postJson(
            highUser,
            "/demo-fundings",
            UUID.randomUUID(),
            Map.of("amount", "100000", "currency", "VND"));
    assertThat(fundBlocked.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(fundBlocked).get("error").get("code").asText())
        .isEqualTo("BALANCE_LIMIT_EXCEEDED");

    // P2P transfer (+50,000) to highUser MUST also reject (headroom across available+held is only
    // 40,000)!
    var p2pBlocked =
        postJson(
            sender,
            "/transfers",
            UUID.randomUUID(),
            Map.of(
                "destinationWalletId",
                highWallet.toString(),
                "amount",
                "50000",
                "currency",
                "VND",
                "note",
                "Cap check"));
    assertThat(p2pBlocked.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(p2pBlocked).get("error").get("code").asText())
        .isEqualTo("BALANCE_LIMIT_EXCEEDED");

    // New mock deposit (+50,000) rejected at accept (422)
    var depBlocked =
        postJson(
            highUser,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_A", "TooBig", "50000", "SUCCEED"));
    assertThat(depBlocked.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(depBlocked).get("errorCode").asText()).isEqualTo("BALANCE_LIMIT_EXCEEDED");

    // Dispatch pending callbacks: dep1 (+30,000 -> total=999,999,990,000) settles, dep2 (+30,000)
    // overflows -> NEEDS_REVIEW!
    dispatcher.dispatchOnce();
    UUID dep1Id = UUID.fromString(node(dep1).get("operationId").asText());
    UUID dep2Id = UUID.fromString(node(dep2).get("operationId").asText());
    String s1 = getNode(highUser, "/mock-bank/operations/" + dep1Id, 200).get("status").asText();
    String s2 = getNode(highUser, "/mock-bank/operations/" + dep2Id, 200).get("status").asText();
    assertThat(List.of(s1, s2)).containsExactlyInAnyOrder("SUCCEEDED", "NEEDS_REVIEW");
    var finalHighWallet = getNode(highUser, "/wallets/me", 200);
    assertThat(Long.parseLong(finalHighWallet.get("totalBalance").asText()))
        .isEqualTo(999_999_990_000L);

    healthy();
  }

  @Test
  void acceptedOperationsCompleteEvenAfterWalletLock() throws Exception {
    var user = actor();
    // Seed 50,000 first
    postJson(
        user,
        "/mock-bank/deposits",
        UUID.randomUUID(),
        mockReq("DEMO_BANK_A", "Init", "50000", "SUCCEED"));
    dispatcher.dispatchOnce();

    // Accept both deposit and withdrawal while ACTIVE (with worker disabled so callbacks wait).
    var dep =
        postJson(
            user,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_A", "InFlightDep", "25000", "SUCCEED"));
    var wit =
        postJson(
            user,
            "/mock-bank/withdrawals",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_B", "InFlightWit", "10000", "SUCCEED"));
    assertThat(dep.getResponse().getStatus()).isEqualTo(202);
    assertThat(wit.getResponse().getStatus()).isEqualTo(202);

    // Lock the personal wallet!
    UUID accountId = wallets.reference(user.id()).accountId();
    owner().update("UPDATE ledger_accounts SET status='LOCKED' WHERE id=?", accountId);

    // New mock bank submissions while LOCKED are refused cleanly (422 WALLET_LOCKED).
    var lockedSubmit =
        postJson(
            user,
            "/mock-bank/deposits",
            UUID.randomUUID(),
            mockReq("DEMO_BANK_A", "LockedNew", "1000", "SUCCEED"));
    assertThat(lockedSubmit.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(lockedSubmit).get("errorCode").asText()).isEqualTo("WALLET_LOCKED");

    // Yet previously accepted in-flight deposit & withdrawal MUST settle cleanly (Money Spec §7)!
    dispatcher.dispatchOnce();
    assertThat(
            getNode(user, "/mock-bank/operations/" + node(dep).get("operationId").asText(), 200)
                .get("status")
                .asText())
        .isEqualTo("SUCCEEDED");
    assertThat(
            getNode(user, "/mock-bank/operations/" + node(wit).get("operationId").asText(), 200)
                .get("status")
                .asText())
        .isEqualTo("SUCCEEDED");
    assertThat(getNode(user, "/wallets/me", 200).get("availableBalance").asText())
        .isEqualTo("65000");

    healthy();
  }
}
