import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  ApiError,
  mobileApi,
  type MobileApi,
  type TokenPair,
  type Wallet,
} from "./api";
import { SessionClient, type SessionStorage } from "./session";

const actor = randomUUID();
const expiry = "2099-12-31T23:59:00Z";
const session = {
  userId: actor,
  merchantId: null,
  roles: ["INDIVIDUAL"],
  authenticatedAt: "2026-12-03T00:00:00Z",
  absoluteExpiresAt: expiry,
};
function pair(value: string): TokenPair {
  return {
    accessToken: "nxm_at_" + value.repeat(43),
    refreshToken: "nxm_rt_" + value.repeat(43),
    accessExpiresAt: expiry,
    absoluteExpiresAt: expiry,
    session,
  };
}
const first = pair("a");
const second = pair("b");
const wallet: Wallet = {
  id: randomUUID(),
  currency: "VND",
  status: "ACTIVE",
  availableBalance: "0",
  heldBalance: "0",
  totalBalance: "0",
};
const expired = new ApiError(401, "UNAUTHENTICATED", "Expired");

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(overrides: Partial<MobileApi> = {}, saved?: TokenPair) {
  let stored: unknown = saved ?? null;
  const storage: SessionStorage = {
    async read() {
      return stored;
    },
    async write(input) {
      stored = JSON.parse(input) as unknown;
    },
    async clear() {
      stored = null;
    },
  };
  const api: MobileApi = {
    ...mobileApi("https://example.test", async () => {
      throw new Error("Unconfigured API in session test");
    }),
    async register() {
      return { userId: actor, walletId: wallet.id };
    },
    async login() {
      return first;
    },
    async session() {
      return session;
    },
    async logout() {},
    async refresh() {
      return second;
    },
    async wallet() {
      return wallet;
    },
    ...overrides,
  };
  const client = new SessionClient(api, storage, {
    deviceLabel: "test",
    platform: "ANDROID",
  });
  return { client, storage, api };
}

const credentials = { email: "demo@example.test", password: "Demo-passphrase" };

test("sign-in persists the pair, reads the wallet and signs out", async () => {
  const { client, storage } = setup();
  await client.restore();
  assert.equal(client.snapshot().kind, "signed-out");
  await client.signIn(credentials);
  assert.equal(client.snapshot().kind, "signed-in");
  assert.deepEqual(await storage.read(), first);
  assert.deepEqual(await client.readWallet(), wallet);
  await client.signOut();
  assert.equal(client.snapshot().kind, "signed-out");
  assert.equal(await storage.read(), null);
});

test("restart verifies the stored session before exposing the wallet", async () => {
  const verification = deferred<typeof session>();
  const { client } = setup({ session: () => verification.promise }, first);
  const restoring = client.restore();
  assert.equal(client.snapshot().kind, "loading");
  verification.resolve(session);
  await restoring;
  assert.equal(client.snapshot().kind, "signed-in");
});

test("concurrent and staggered 401s use one rotation and the same new access token", async () => {
  let attempts = 0;
  let reads = 0;
  const rotate = deferred<TokenPair>();
  const staggered = deferred<Wallet>();
  const { client, storage } = setup({
    async wallet(accessToken) {
      if (accessToken === first.accessToken) {
        if (++reads === 3) return staggered.promise;
        throw expired;
      }
      assert.equal(accessToken, second.accessToken);
      return wallet;
    },
    async refresh(refreshToken) {
      attempts++;
      assert.equal(refreshToken, first.refreshToken);
      return rotate.promise;
    },
  });
  await client.signIn(credentials);
  const results = [
    client.readWallet(),
    client.readWallet(),
    client.readWallet(),
  ];
  rotate.resolve(second);
  assert.deepEqual(await Promise.all(results.slice(0, 2)), [wallet, wallet]);
  staggered.resolve(Promise.reject(expired));
  assert.deepEqual(await results[2], wallet);
  assert.equal(attempts, 1);
  assert.deepEqual(await storage.read(), second);
});

test("an ambiguous refresh forces sign-in and never reuses the old refresh token", async () => {
  let attempts = 0;
  const { client, storage } = setup({
    async wallet() {
      throw expired;
    },
    async refresh() {
      attempts++;
      throw new ApiError(0, "NETWORK_ERROR", "Lost response");
    },
  });
  await client.signIn(credentials);
  const outcomes = await Promise.allSettled([
    client.readWallet(),
    client.readWallet(),
  ]);
  assert.ok(outcomes.every(({ status }) => status === "rejected"));
  await assert.rejects(client.readWallet(), { code: "SIGN_IN_REQUIRED" });
  assert.equal(attempts, 1);
  assert.equal(await storage.read(), null);
  assert.equal(client.snapshot().kind, "signed-out");
});

test("sign-out during rotation prevents a late response from restoring the old actor", async () => {
  const entered = deferred<void>();
  const rotate = deferred<TokenPair>();
  const { client, storage } = setup({
    async wallet() {
      throw expired;
    },
    async refresh() {
      entered.resolve();
      return rotate.promise;
    },
  });
  await client.signIn(credentials);
  const reading = assert.rejects(client.readWallet(), {
    code: "SIGN_IN_REQUIRED",
  });
  await entered.promise;
  await client.signOut();
  rotate.resolve(second);
  await reading;
  assert.equal(await storage.read(), null);
  assert.equal(client.snapshot().kind, "signed-out");
});

test("a failed secure save after rotation clears the old pair", async () => {
  const { client, storage } = setup({
    async wallet() {
      throw expired;
    },
  });
  await client.signIn(credentials);
  storage.write = async () => {
    throw new Error("no storage");
  };
  await assert.rejects(client.readWallet(), { code: "SIGN_IN_REQUIRED" });
  assert.equal(await storage.read(), null);
});

test("a late balance response cannot cross an account change", async () => {
  const previousBalance = deferred<Wallet>();
  const other = { ...pair("c"), session: { ...session, userId: randomUUID() } };
  const otherWallet = { ...wallet, id: randomUUID() };
  const { client } = setup({
    async login(body) {
      return body.email === credentials.email ? first : other;
    },
    async wallet(accessToken) {
      return accessToken === first.accessToken
        ? previousBalance.promise
        : otherWallet;
    },
  });
  await client.signIn(credentials);
  const oldRead = assert.rejects(client.readWallet(), {
    code: "SESSION_CHANGED",
  });
  await client.signOut();
  await client.signIn({ ...credentials, email: "other@example.test" });
  previousBalance.resolve(wallet);
  await oldRead;
  assert.deepEqual(await client.readWallet(), otherWallet);
});

test("restore retries secure deletion instead of reusing a logged-out session", async () => {
  const { client, storage } = setup();
  await client.signIn(credentials);
  const clear = storage.clear;
  storage.clear = async () => {
    throw new Error("no storage");
  };
  await client.signOut();
  assert.equal(client.snapshot().kind, "unavailable");
  storage.clear = clear;
  await client.restore();
  assert.equal(client.snapshot().kind, "signed-out");
  assert.equal(await storage.read(), null);
});
