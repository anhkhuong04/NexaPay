import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { ApiError, mobileApi } from "./api";
import { heldForOperation, type BankOperation } from "./bank-contract";
import type { RequestResult } from "./business-contract";
import { MoneyActions } from "./money-actions";
import type { Command, Intent } from "./money-contract";
import { notificationDestination } from "./notification-contract";
import { RecoveryJournal } from "./recovery";

const scope = { actorId: randomUUID(), generation: 5 };
const epoch = randomUUID();
const intent: Intent = {
  operationType: "TRANSFER",
  body: {
    amount: "35000",
    currency: "VND",
    destinationWalletId: randomUUID(),
    note: "test",
  },
};
const terminal = (
  key: string,
  status: Command["status"] = "SUCCEEDED",
): Command => ({
  key,
  operationType: "TRANSFER",
  resourceId: randomUUID(),
  status,
  originalHttpStatus: status === "SUCCEEDED" ? 201 : 422,
  createdAt: "2026-12-03T00:00:00Z",
  result: {},
  error: status === "FAILED" ? { code: "INSUFFICIENT_FUNDS" } : {},
});

function fixture() {
  let stored: string | undefined;
  let failWrite = false;
  let activeEpoch = epoch;
  const journal = new RecoveryJournal({
    read: async () => (stored ? JSON.parse(stored) : null),
    write: async (value) => {
      if (failWrite) throw new Error("SecureStore is unavailable");
      stored = value;
    },
    clear: async () => {
      stored = undefined;
    },
  });
  const events: unknown[] = [];
  let observed: Command | BankOperation | RequestResult | undefined;
  const client = {
    assertScope: () => undefined,
    readTransferCaps: async () => ({
      environmentEpoch: activeEpoch,
      minAmount: "1",
      maxAmount: "100000",
      maxBalance: "1000000",
      fee: "0",
      currency: "VND" as const,
      noteMaxLength: 140,
    }),
    lookup: async (type: string, key: string, merchantId?: string) => {
      events.push(
        merchantId ? ["GET", type, key, merchantId] : ["GET", type, key],
      );
      if (observed) return observed;
      throw new ApiError(404, "COMMAND_NOT_OBSERVED", "No result yet");
    },
    postMoney: async (_scope: typeof scope, body: Intent, key: string) => {
      assert.deepEqual(JSON.parse(stored ?? "").refs[0], {
        actorId: scope.actorId,
        environmentEpoch: epoch,
        operationType: body.operationType,
        key,
        ...("merchantId" in body ? { merchantId: body.merchantId } : {}),
      });
      events.push(["POST", body, key]);
      if (
        events.filter((event) => Array.isArray(event) && event[0] === "POST")
          .length > 1
      )
        return terminal(key);
      throw new ApiError(0, "NETWORK_ERROR", "Network disconnected");
    },
  };
  return {
    journal,
    events,
    stored: () => stored,
    disableWrite: () => {
      failWrite = true;
    },
    changeEpoch: () => {
      activeEpoch = randomUUID();
    },
    observe: (value: Command | BankOperation | RequestResult) => {
      observed = value;
    },
    actions: () => new MoneyActions(client, journal, scope, randomUUID),
  };
}

test("secure save failure blocks dispatch", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  f.disableWrite();
  await assert.rejects(
    f.actions().confirm(epoch, intent),
    /save the command securely/,
  );
  assert.deepEqual(f.events, []);
});

test("a lost request is recovered in its Business workspace without another POST", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const merchantId = randomUUID();
  const submit: Intent = {
    operationType: "PAYMENT_REQUEST",
    merchantId,
    body: {
      amount: "40000",
      currency: "VND",
      description: "M5 fixture only",
      expiryMinutes: 30,
    },
  };
  const original = await f.actions().confirm(epoch, submit);
  assert.equal(original.kind, "unknown");
  if (original.kind !== "unknown") return;
  assert.ok(!f.stored()?.includes(submit.body.description));
  const reopened = f.actions();
  assert.deepEqual(await reopened.saved(), []);
  assert.deepEqual(await reopened.saved(randomUUID()), []);
  assert.deepEqual(await reopened.saved(merchantId), [original.ref]);
  f.observe({
    operationType: "PAYMENT_REQUEST",
    key: original.ref.key,
    request: {
      id: randomUUID(),
      publicRef: randomUUID(),
      merchantName: "M5 demo shop",
      status: "PENDING",
      createdAt: "2026-12-03T00:00:00Z",
      expiresAt: "2026-12-03T00:30:00Z",
      payment: null,
      amount: "40000",
      currency: "VND",
      description: "M5 fixture only",
    },
  });
  assert.equal((await reopened.check(original.ref)).kind, "request");
  assert.deepEqual(f.events, [
    ["POST", submit, original.ref.key],
    ["GET", "PAYMENT_REQUEST", original.ref.key, merchantId],
  ]);
  assert.deepEqual(await reopened.saved(merchantId), []);
});

test("payment recovery after restart looks up the stored PAYMENT key without posting again", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const payment: Intent = {
    operationType: "PAYMENT",
    publicRef: randomUUID(),
    body: { amount: "25000", currency: "VND" },
  };
  const first = await f.actions().confirm(epoch, payment);
  assert.equal(first.kind, "unknown");
  if (first.kind !== "unknown") return;
  assert.ok(!f.stored()?.includes(payment.publicRef));
  const reopened = f.actions();
  assert.equal(reopened.hasDraft(first.ref), false);
  f.observe({ ...terminal(first.ref.key), operationType: "PAYMENT" });
  assert.equal((await reopened.check(first.ref)).kind, "terminal");
  assert.deepEqual(f.events, [
    ["POST", payment, first.ref.key],
    ["GET", "PAYMENT", first.ref.key],
  ]);
});

test("a reopened app recovers a live withdrawal with a hold without dispatching again", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const withdrawal: Intent = {
    operationType: "MOCK_WITHDRAWAL",
    body: {
      bankCode: "DEMO_BANK_A",
      accountLabel: "Private local fixture",
      amount: "80000",
      currency: "VND",
      simulationScenario: "TIMEOUT",
    },
  };
  const first = await f.actions().confirm(epoch, withdrawal);
  assert.equal(first.kind, "unknown");
  if (first.kind !== "unknown") return;
  assert.ok(!f.stored()?.includes(withdrawal.body.accountLabel));
  const operation: BankOperation = {
    ...withdrawal.body,
    operationType: "MOCK_WITHDRAWAL",
    operationId: randomUUID(),
    commandKey: first.ref.key,
    walletId: randomUUID(),
    holdAccountId: randomUUID(),
    bankName: "Demo Bank Alpha",
    status: "NEEDS_REVIEW",
    reviewRequired: true,
    providerRef: null,
    acceptedAt: "2026-12-03T00:00:00Z",
    updatedAt: "2026-12-03T00:15:00Z",
    decidedAt: null,
    failureCode: null,
    failureMessage: null,
    ledgerTransactionId: null,
    outboxStatus: "DISPATCHED",
  };
  f.observe(operation);
  const reopened = f.actions();
  assert.deepEqual(await reopened.check(first.ref), {
    kind: "bank",
    operation,
  });
  assert.deepEqual(f.events, [
    ["POST", withdrawal, first.ref.key],
    ["GET", "MOCK_WITHDRAWAL", first.ref.key],
  ]);
  assert.deepEqual(await reopened.saved(), []);
  assert.equal(heldForOperation(operation), "80000");
  assert.equal(heldForOperation({ ...operation, status: "FAILED" }), "0");
  assert.equal(heldForOperation({ ...operation, status: "SUCCEEDED" }), "0");
});

test("an in-app banking notification opens only a recognized local operation", () => {
  const id = randomUUID();
  const link = `/app/mock-bank/operations/${id}`;
  assert.deepEqual(notificationDestination(link), {
    pathname: "/bank-operation",
    params: { id },
  });
  assert.equal(
    notificationDestination(`https://example.test${link}`),
    undefined,
  );
  assert.equal(notificationDestination(`${link}?external=true`), undefined);
});

test("concurrent confirmations dispatch only one command", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const actions = f.actions();
  const first = actions.confirm(epoch, intent);
  await assert.rejects(actions.confirm(epoch, intent), /already being sent/);
  assert.equal((await first).kind, "unknown");
  assert.equal(f.events.length, 1);
  assert.equal((await actions.saved()).length, 1);
});

test("lost response retains only the reference and explicit retry uses the exact same key and payload", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const actions = f.actions();
  const outcome = await actions.confirm(epoch, intent);
  assert.equal(outcome.kind, "unknown");
  if (outcome.kind !== "unknown") return;
  assert.doesNotMatch(f.stored() ?? "", /35000|destinationWalletId|note/);
  assert.equal((await actions.check(outcome.ref)).kind, "unknown");
  assert.equal(f.events.length, 2);
  assert.equal((await actions.retry(outcome.ref)).kind, "terminal");
  const key = outcome.ref.key;
  assert.deepEqual(f.events, [
    ["POST", intent, key],
    ["GET", "TRANSFER", key],
    ["GET", "TRANSFER", key],
    ["POST", intent, key],
  ]);
  assert.deepEqual(await actions.saved(), []);
});

test("reopened app only looks up a saved result and clears it after the authoritative reply", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const outcome = await f.actions().confirm(epoch, intent);
  assert.equal(outcome.kind, "unknown");
  if (outcome.kind !== "unknown") return;
  const restored = f.actions();
  const result = terminal(outcome.ref.key, "FAILED");
  f.observe(result);
  assert.deepEqual(await restored.saved(), [outcome.ref]);
  assert.equal(restored.hasDraft(outcome.ref), false);
  await assert.rejects(
    restored.retry(outcome.ref),
    /original details are unavailable/,
  );
  assert.deepEqual(await restored.check(outcome.ref), {
    kind: "terminal",
    command: result,
  });
  assert.deepEqual(await restored.saved(), []);
  assert.equal(f.events.length, 2);
});

test("actor and environment boundaries exclude another scope", async () => {
  const f = fixture();
  await f.journal.claim(scope.actorId);
  const actions = f.actions();
  const outcome = await actions.confirm(epoch, intent);
  assert.equal(outcome.kind, "unknown");
  if (outcome.kind !== "unknown") return;
  f.changeEpoch();
  assert.deepEqual(await actions.saved(), []);
  await assert.rejects(
    actions.check(outcome.ref),
    /different demo environment/,
  );
  await assert.rejects(actions.confirm(epoch, intent), /environment changed/);
  await f.journal.claim(randomUUID());
  assert.deepEqual(await f.journal.list(scope.actorId, epoch), []);
  assert.equal(f.events.length, 1);
});

test("the transport distinguishes committed 422 from a generic or mismatched rejection", async () => {
  const key = randomUUID();
  let data: object = terminal(key, "FAILED");
  const api = mobileApi("https://example.test", async (_url, options) => {
    assert.equal(options?.method, "POST");
    assert.equal(new Headers(options?.headers).get("Idempotency-Key"), key);
    assert.equal(options?.body, JSON.stringify(intent.body));
    return Response.json(data, { status: 422 });
  });
  assert.deepEqual(await api.postMoney("test", intent, key), data);
  data = terminal(key);
  await assert.rejects(api.postMoney("test", intent, key), { status: 422 });
  data = { code: "GENERIC_ERROR", message: "Generic rejection" };
  await assert.rejects(api.postMoney("test", intent, key), {
    code: "GENERIC_ERROR",
  });
});
