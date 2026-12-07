import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { apiOrigin, mobileApi } from "./api";
import { formatVnd, signUp } from "./forms";

test("refund recovery validates the merchant-owned refund before exposing its receipt", async () => {
  const key = randomUUID();
  const refund = randomUUID();
  const merchant = randomUUID();
  const payment = randomUUID();
  const calls: string[] = [];
  const stamp = "2026-12-03T00:00:00Z";
  const api = mobileApi("https://example.test", async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push(path);
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      "Bearer actor",
    );
    if (path.endsWith(key)) {
      return Response.json({
        key,
        operationType: "REFUND",
        resourceId: refund,
        status: "SUCCEEDED",
        originalHttpStatus: 201,
        createdAt: stamp,
        result: { paymentId: payment, merchantId: merchant },
        error: {},
      });
    }
    return Response.json({
      id: refund,
      paymentId: payment,
      amount: "15000",
      status: "SUCCEEDED",
      createdAt: stamp,
    });
  });
  await api.lookup("actor", "REFUND", key, merchant);
  assert.deepEqual(calls, [
    `/api/v1/commands/REFUND/${key}`,
    `/api/v1/merchants/${merchant}/refunds/${refund}`,
  ]);
});

test("accepts development LAN explicitly and enforces origin-only HTTPS for release", () => {
  assert.equal(apiOrigin("http://10.0.2.2:8080", true), "http://10.0.2.2:8080");
  assert.equal(
    apiOrigin("https://example.test/", false),
    "https://example.test",
  );
  for (const invalid of [
    "http://example.test",
    "https://demo@example.test",
    "https://example.test/pay",
    "https://example.test/?x=1",
  ]) {
    assert.throws(() => apiOrigin(invalid, false), {
      code: "API_CONFIGURATION",
    });
  }
});

test("the wallet API sends a bearer and rejects numeric money instead of coercing it", async () => {
  const api = mobileApi("https://example.test", async (url, init) => {
    assert.equal(url, "https://example.test/api/v1/wallets/me");
    assert.equal(init?.credentials, "omit");
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      "Bearer demo",
    );
    return Response.json({
      id: "a960396a-5b3f-4110-a67f-182865d68a4a",
      currency: "VND",
      status: "ACTIVE",
      availableBalance: 0,
      heldBalance: "0",
      totalBalance: "0",
    });
  });
  await assert.rejects(api.wallet("demo"), { code: "INVALID_RESPONSE" });
});

test("history sends the transaction direction and status with an opaque cursor", async () => {
  const api = mobileApi("https://example.test", async (url) => {
    const request = new URL(String(url));
    assert.equal(request.pathname, "/api/v1/transactions");
    assert.equal(request.searchParams.get("type"), "INCOMING");
    assert.equal(request.searchParams.get("status"), "SUCCEEDED");
    assert.equal(request.searchParams.get("cursor"), "opaque+cursor=");
    return Response.json({ items: [], nextCursor: "next-cursor" });
  });
  const page = await api.activity(
    "demo",
    { direction: "INCOMING", status: "SUCCEEDED" },
    "opaque+cursor=",
  );
  assert.equal(page.nextCursor, "next-cursor");
});

test("formats VND without converting the integer string to a floating point number", () => {
  assert.equal(formatVnd("9007199254740993"), "9.007.199.254.740.993 ₫");
});

test("checkout posts the reviewed amount to its own reference and reads PAYMENT commands", async () => {
  const ref = randomUUID();
  const key = randomUUID();
  const receipt = {
    key,
    operationType: "PAYMENT",
    resourceId: randomUUID(),
    status: "SUCCEEDED",
    originalHttpStatus: 201,
    createdAt: "2026-12-03T00:00:00Z",
    result: { paymentId: randomUUID(), amount: "20000" },
    error: {},
  };
  const api = mobileApi("https://example.test", async (url, init) => {
    const request = new URL(String(url));
    if (request.pathname === "/api/v1/commands") {
      return Response.json({ items: [receipt], nextCursor: null });
    }
    assert.equal(request.pathname, `/api/v1/checkout/${ref}/pay`);
    assert.equal(new Headers(init?.headers).get("Idempotency-Key"), key);
    assert.equal(
      init?.body,
      JSON.stringify({ amount: "20000", currency: "VND" }),
    );
    return Response.json(receipt, { status: 201 });
  });
  assert.deepEqual(
    await api.postMoney(
      "demo",
      {
        operationType: "PAYMENT",
        publicRef: ref,
        body: { amount: "20000", currency: "VND" },
      },
      key,
    ),
    receipt,
  );
  assert.deepEqual((await api.recentCommands("demo")).items, [receipt]);
});

test("accepts a normalized registration email and enforces the UTF-8 password limit", () => {
  assert.equal(
    signUp.parse({
      email: " a@example.test ",
      password: "Demo-passphrase",
      displayName: " NexPay ",
    }).email,
    "a@example.test",
  );
  assert.equal(
    signUp.safeParse({
      email: "a@example.test",
      password: "ế".repeat(25),
      displayName: "NexPay",
    }).success,
    false,
  );
});
