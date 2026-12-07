import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { apiOrigin, mobileApi, tokenPair } from "../src/api";
import { SessionClient, type SessionStorage } from "../src/session";

async function run() {
  const origin = apiOrigin(process.env.NEXAPAY_SMOKE_API_ORIGIN ?? "", true);
  assert.ok(
    ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname),
    "Use an isolated local backend.",
  );
  let saved: unknown = null;
  const storage: SessionStorage = {
    async read() {
      return saved;
    },
    async write(value) {
      saved = JSON.parse(value) as unknown;
    },
    async clear() {
      saved = null;
    },
  };
  let refreshes = 0;
  const api = mobileApi(origin, (input, options) => {
    if (String(input).endsWith("/mobile/auth/refresh")) refreshes++;
    return fetch(input, options);
  });
  const device = {
    deviceLabel: "NexPay M1 smoke",
    platform: "ANDROID",
  } as const;
  const client = new SessionClient(api, storage, device);
  const credentials = {
    email: `${randomUUID()}@example.test`,
    password: randomBytes(24).toString("base64url"),
  };
  const account = await client.register({
    ...credentials,
    displayName: "NexPay M1 smoke",
  });
  await client.signIn(credentials);
  const original = tokenPair.parse(saved);
  assert.equal(original.session.userId, account.userId);
  assert.equal((await client.readWallet()).id, account.walletId);

  // Force the real backend to reject the access token while preserving a valid refresh token.
  saved = {
    ...original,
    accessToken: "nxm_at_" + randomBytes(32).toString("base64url"),
  };
  const restored = new SessionClient(api, storage, device);
  try {
    await restored.restore();
    assert.equal(restored.snapshot().kind, "signed-in");
    const rotated = tokenPair.parse(saved);
    assert.equal(refreshes, 1);
    assert.ok(rotated.refreshToken !== original.refreshToken);
    const balances = await Promise.all([
      restored.readWallet(),
      restored.readWallet(),
    ]);
    assert.ok(
      balances.every(
        (wallet) =>
          wallet.id === account.walletId && wallet.availableBalance === "0",
      ),
    );
    await assert.rejects(api.session(original.accessToken), { status: 401 });
    await restored.signOut();
    assert.equal(saved, null);
    await assert.rejects(api.session(rotated.accessToken), { status: 401 });
    console.log(
      "PASS: mobile registration, login, restore via 401 + refresh, wallet balance and logout",
    );
  } finally {
    if (restored.snapshot().kind === "signed-in") await restored.signOut();
  }
}

void run().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Mobile auth smoke failed.",
  );
  process.exitCode = 1;
});
