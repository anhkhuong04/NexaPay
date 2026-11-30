import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ecommerce = resolve(process.argv[2] ?? resolve(root, "../WorkspaceEcommerce"));
const apiProject = resolve(ecommerce, "src/WorkspaceEcommerce.Api");
const jar = resolve(root, "backend/target/nexapay-0.1.0-SNAPSHOT.jar");
const api = resolve(apiProject, "bin/Debug/net10.0/WorkspaceEcommerce.Api.dll");
const artifacts = resolve(root, ".tools", "portfolio-" + Date.now());
const nx = "http://127.0.0.1:18120";
const ec = "http://127.0.0.1:15882";
const shipping = "http://127.0.0.1:15883";
const webhookRelay = "http://127.0.0.1:15885";
const storefront = "http://127.0.0.1:15884";
const browserDemo = process.argv.includes("--browser");
const hook = "/api/v1/demo-webhooks/events";
const containers = [];
const children = [];
const secret = () => randomBytes(24).toString("hex");
const dbOwner = secret(), dbApp = secret(), dbShop = secret();
const merchantKey = secret(), webhookKey = secret();
const settings = {
  DB_URL: "jdbc:postgresql://127.0.0.1:18448/nexapay",
  NEXAPAY_MOCKBANK_CALLBACK_SECRET: secret(),
  NEXAPAY_FUNDING_ENABLED: "true",
};
const shopSettings = {
  ASPNETCORE_ENVIRONMENT: "Development",
  ASPNETCORE_URLS: ec,
  ConnectionStrings__DefaultConnection:
    "Host=127.0.0.1;Port=15448;Database=workspace_demo;Username=demo_owner;Password=" + dbShop,
  Jwt__Issuer: "workspace-demo",
  Jwt__Audience: "workspace-demo",
  Jwt__SigningKey: secret(),
  AdminAuth__Email: "portfolio-admin@example.test",
  AdminAuth__Password: secret(),
  DataProtection__KeyRingPath: resolve(artifacts, "keys"),
  EmailDelivery__Provider: "Log",
  GoogleAuth__Enabled: "false",
  MediaStorage__Provider: "Local",
  MediaStorage__PublicBaseUrl: ec,
  MediaStorage__LocalRootPath: resolve(artifacts, "media"),
  MiniLogistics__BaseUrl: shipping,
  MiniLogistics__ApiKey: secret(),
  NexaPay__Enabled: "true",
  NexaPay__BaseUrl: nx,
  NexaPay__MerchantKey: merchantKey,
  NexaPay__WebhookSecret: webhookKey,
};

function command(name, args, options = {}) {
  return execFileSync(name, args, { encoding: "utf8", windowsHide: true, timeout: 30_000, ...options }).trim();
}

function logRun(name, exe, args, cwd, env) {
  const fd = openSync(resolve(artifacts, name + ".log"), "a");
  const result = spawnSync(exe, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ["ignore", fd, fd], timeout: 150_000 });
  closeSync(fd);
  assert.equal(result.status, 0, name + " failed. See its local log in " + artifacts);
}

function start(name, exe, args, cwd, env) {
  const fd = openSync(resolve(artifacts, name + ".log"), "a");
  const child = spawn(exe, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ["ignore", fd, fd] });
  closeSync(fd);
  children.push(child);
  return child;
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, "exit");
  child.kill();
  await done;
}

async function until(check, message, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
    }
    await delay(250);
  }
  assert.fail(message + ". See logs in " + artifacts);
}

async function database(port, database, owner, password, extra = []) {
  const name = "portfolio-" + port + "-" + randomUUID().slice(0, 8);
  command("docker", ["run", "-d", "--rm", "--name", name, "--tmpfs", "/var/lib/postgresql/data",
    "-p", "127.0.0.1:" + port + ":5432", "-e", "POSTGRES_DB=" + database, "-e", "POSTGRES_USER=" + owner,
    "-e", "POSTGRES_PASSWORD=" + password, ...extra, "postgres:17.7-alpine"]);
  containers.push(name);
  await until(() => spawnSync("docker", ["exec", name, "pg_isready", "-h", "127.0.0.1", "-U", owner, "-d", database],
    { windowsHide: true, stdio: "ignore" }).status === 0, "PostgreSQL not ready");
  return name;
}

function sql(container, user, db, query) {
  return command("docker", ["exec", "-i", container, "psql", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db],
    { input: query });
}

async function request(base, path, { method = "GET", body, headers = {}, expected = 200 } = {}) {
  const response = await fetch(base + path, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(12_000),
  });
  if (response.status !== expected)
    assert.equal(response.status, expected, method + " " + path.split("?")[0] + ": " + (await response.text()).slice(0, 500));
  return response;
}

function walletUser() {
  const credentials = { email: randomUUID() + "@example.test", password: "Portfolio-wallet-2026!" };
  let cookie = "", csrf = "";
  async function call(path, method = "GET", body, expected = 200, key) {
    const response = await request(nx, "/api/v1" + path, {
      method, body, expected, headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { "X-CSRF-TOKEN": csrf } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
    });
    for (const value of response.headers.getSetCookie())
      if (value.startsWith("JSESSIONID=")) cookie = value.split(";")[0];
    return response.json();
  }
  async function initialize() {
    csrf = (await call("/auth/csrf")).token;
    await call("/auth/register", "POST", { ...credentials, displayName: "Portfolio demo" }, 201);
    return login();
  }
  async function login() {
    cookie = "";
    csrf = (await call("/auth/csrf")).token;
    await call("/auth/login", "POST", credentials);
    csrf = (await call("/auth/csrf")).token;
    return call("/auth/session");
  }
  return { call, initialize, login, sessionCookie: () => cookie.slice("JSESSIONID=".length) };
}

const logistics = createServer((req, res) => {
  req.resume();
  if (req.url === "/shipping/quote") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ routeType: "Local", totalFeeAmount: 20000, baseFeeAmount: 20000, currency: "VND" }));
  } else {
    res.writeHead(503).end();
  }
});

let simulatedOutage = false;
const relay = createServer(async (req, res) => {
  try {
    if (req.method !== "POST" || req.url !== hook) {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (!simulatedOutage) {
      simulatedOutage = true;
      res.writeHead(503).end();
      return;
    }
    const forwarded = await fetch(ec + hook, {
      method: "POST",
      body: Buffer.concat(chunks),
      headers: {
        "Content-Type": "application/json",
        "X-NexaPay-Event-Id": req.headers["x-nexapay-event-id"],
        "X-NexaPay-Timestamp": req.headers["x-nexapay-timestamp"],
        "X-NexaPay-Signature": req.headers["x-nexapay-signature"],
      },
      signal: AbortSignal.timeout(6000),
    });
    res.writeHead(forwarded.status).end();
  } catch {
    res.writeHead(503).end();
  }
});

async function benchmark(name, total, concurrency, execute) {
  const startTime = performance.now();
  const times = [];
  let next = 0, errors = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next++ < total) {
      const started = performance.now();
      try { await execute(); }
      catch { errors++; }
      times.push(performance.now() - started);
    }
  }));
  times.sort((a, b) => a - b);
  return { name, total, concurrency, errors, p95Ms: Math.round(times[Math.ceil(total * 0.95) - 1]),
    perSecond: Number((total / ((performance.now() - startTime) / 1000)).toFixed(2)) };
}

let browser, storefrontPage, browserContext;
try {
  assert.ok(existsSync(jar) && existsSync(api), "Build the NexaPay web JAR and WorkspaceEcommerce API first.");
  mkdirSync(artifacts, { recursive: true });
  const shopBin = resolve(artifacts, "workspace-bin");
  cpSync(dirname(api), shopBin, { recursive: true });
  const shopExecutable = resolve(shopBin, "WorkspaceEcommerce.Api.dll");
  const nexusDb = await database(18448, "nexapay", "nexapay_owner", dbOwner, [
    "-e", "DB_APP_PASSWORD=" + dbApp, "--mount", "type=bind,source=" + resolve(root, "infra/init-db.sh") + ",target=/docker-entrypoint-initdb.d/10-app-role.sh,readonly",
  ]);
  const shopDb = await database(15448, "workspace_demo", "demo_owner", dbShop);
  logistics.listen(15883, "127.0.0.1");
  await once(logistics, "listening");
  relay.listen(15885, "127.0.0.1");
  await once(relay, "listening");
  logRun("nexapay-migration", "java", ["-jar", jar], root,
    { ...settings, NEXAPAY_MIGRATE_ONLY: "true", DB_OWNER_USER: "nexapay_owner", DB_OWNER_PASSWORD: dbOwner });
  const launch = ["-jar", jar, "--spring.profiles.active=local", "--server.address=127.0.0.1", "--server.port=18120"];
  const env = { ...settings, DB_APP_PASSWORD: dbApp, SPRING_FLYWAY_ENABLED: "false", NEXAPAY_MIGRATE_ONLY: "false" };
  const first = start("nexapay-bootstrap", "java", launch, root,
    { ...env, NEXAPAY_SANDBOX_ENABLED: "false", NEXAPAY_WEBHOOK_ENABLED: "false" });
  await until(async () => (await fetch(nx + "/actuator/health", { signal: AbortSignal.timeout(1000) })).ok, "NexaPay not healthy");
  const owner = walletUser(), payer = walletUser(), seller = walletUser(), recipient = walletUser();
  const ownerSession = await owner.initialize();
  const merchant = await owner.call("/merchants", "POST", { displayName: "WorkspaceEcommerce Demo" }, 201);
  const otherOwner = await seller.initialize();
  const benchmarkMerchant = await seller.call("/merchants", "POST", { displayName: "Portfolio Benchmark" }, 201);
  const payerSession = await payer.initialize();
  await recipient.initialize();
  assert.ok(otherOwner.userId && payerSession.userId);
  await stop(first);
  start("nexapay", "java", launch, root, {
    ...env, NEXAPAY_SANDBOX_ENABLED: "true", NEXAPAY_SANDBOX_KEY: merchantKey,
    NEXAPAY_SANDBOX_OWNER_ID: ownerSession.userId, NEXAPAY_SANDBOX_MERCHANT_ID: merchant.id,
    NEXAPAY_SANDBOX_CHECKOUT_ORIGIN: nx, NEXAPAY_WEBHOOK_ENABLED: "true",
    NEXAPAY_WEBHOOK_SECRET: webhookKey, NEXAPAY_WEBHOOK_TARGET: webhookRelay + hook, NEXAPAY_WEBHOOK_ALLOWED_TARGETS: webhookRelay + hook,
  });
  const shop = { ...shopSettings, NexaPay__MerchantId: merchant.id };
  logRun("workspace-migration", "dotnet", ["tool", "run", "dotnet-ef", "database", "update", "--no-build",
    "--project", "src/WorkspaceEcommerce.Infrastructure", "--startup-project", "src/WorkspaceEcommerce.Api"], ecommerce, shop);
  logRun("workspace-seed", "dotnet", [shopExecutable, "--seed-demo"], apiProject, shop);
  start("workspace", "dotnet", [shopExecutable], apiProject, shop);
  await until(async () => (await fetch(ec + "/health/ready", { signal: AbortSignal.timeout(1000) })).ok, "WorkspaceEcommerce not healthy");
  await payer.login();
  await payer.call("/mock-bank/deposits", "POST",
    { amount: "100000000", currency: "VND", bankCode: "DEMO_BANK_A", accountLabel: "Portfolio payer" }, 202, randomUUID());
  await until(async () => (await payer.call("/wallets/me")).availableBalance === "100000000", "Demo funding did not settle");

  const ecGet = async path => (await (await request(ec, path)).json()).data;
  const products = await ecGet("/api/products?pageSize=20");
  const product = await ecGet("/api/products/" + products.items[0].slug);
  const variant = product.variants.find(item => item.stockQuantity > 0) ?? product.variants[0];
  assert.ok(variant?.id);
  const sessionId = "portfolio-" + randomUUID();
  await request(ec, "/api/cart/items", { method: "POST", body: { sessionId, productVariantId: variant.id, quantity: 1 } });
  const checked = await (await request(ec, "/api/checkout", { method: "POST", expected: 201, body: {
    sessionId, customerName: "Portfolio Buyer", customerPhone: "0900000000", customerEmail: "buyer@example.test",
    shippingAddress: "123 Demo Street", shippingStreet: "123 Demo Street", shippingWard: "Ward 1",
    shippingProvince: "Ho Chi Minh", paymentMethod: 3,
  } })).json();
  const { order, paymentResultToken } = checked.data;
  assert.equal(order.paymentStatus, 1);
  assert.ok(paymentResultToken);
  const proof = { "X-Payment-Result-Token": paymentResultToken };
  const resultPath = "/api/payments/result?orderCode=" + encodeURIComponent(order.orderCode);
  await request(ec, resultPath, { expected: 404 });
  await request(ec, "/api/payments/nexapay/session", { method: "POST", body: { orderCode: order.orderCode }, expected: 404 });
  const gateway = { method: "POST", headers: proof, body: { orderCode: order.orderCode } };
  const firstSession = (await (await request(ec, "/api/payments/nexapay/session", gateway)).json()).data;
  const replaySession = (await (await request(ec, "/api/payments/nexapay/session", gateway)).json()).data;
  assert.equal(firstSession.checkoutUrl, replaySession.checkoutUrl);
  assert.equal(firstSession.externalOrderId, order.id);
  await request(nx, "/api/v1/sandbox/checkouts/" + order.id, { expected: 401 });
  await request(nx, "/api/v1/sandbox/checkouts", { method: "POST", expected: 409,
    headers: { Authorization: "Bearer " + merchantKey, "Idempotency-Key": order.id },
    body: { externalOrderId: order.id, amount: "1", currency: "VND", description: "Changed intent" } });
  const checkoutRef = new URL(firstSession.checkoutUrl).pathname.split("/").at(-1);
  await request(nx, "/pay/" + checkoutRef);
  let capture;
  if (browserDemo) {
    const storefrontProject = resolve(ecommerce, "frontend/apps/storefront");
    start("storefront", "node", ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "15884", "--strictPort"],
      storefrontProject, { VITE_API_PROXY_TARGET: ec, VITE_API_BASE_URL: "" });
    await until(async () => (await fetch(storefront, { signal: AbortSignal.timeout(1200) })).ok, "Storefront not ready");
    const { chromium } = await import(pathToFileURL(resolve(root, "frontend/node_modules/playwright/index.mjs")).href);
    browser = await chromium.launch({ headless: true });
    browserContext = await browser.newContext();
    await browserContext.addCookies([{ name: "JSESSIONID", value: payer.sessionCookie(), url: nx }]);
    storefrontPage = await browserContext.newPage();
    const resultUrl = storefront + "/checkout/payment-result?orderCode=" + encodeURIComponent(order.orderCode)
      + "#resultToken=" + encodeURIComponent(paymentResultToken);
    await storefrontPage.goto(resultUrl);
    await storefrontPage.getByRole("button", { name: /Tiếp tục với NexaPay|Continue to NexaPay/ }).click();
    const link = storefrontPage.getByRole("link", { name: /Mở NexaPay|Open NexaPay/ });
    await link.waitFor();
    await storefrontPage.screenshot({ path: resolve(artifacts, "storefront-pending.png") });
    const [checkoutTab] = await Promise.all([storefrontPage.waitForEvent("popup"), link.click()]);
    await checkoutTab.getByRole("heading", { name: "Thanh toán doanh nghiệp" }).waitFor();
    await checkoutTab.getByRole("button", { name: "Xem lại thanh toán", exact: true }).click();
    const confirm = checkoutTab.getByRole("button", { name: "Xác nhận thanh toán", exact: true });
    await confirm.waitFor();
    await checkoutTab.screenshot({ path: resolve(artifacts, "nexapay-checkout.png") });
    const [paymentResponse] = await Promise.all([
      checkoutTab.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/checkout/" + checkoutRef + "/pay"
        && response.request().method() === "POST"),
      confirm.click(),
    ]);
    assert.equal(paymentResponse.status(), 201);
    capture = await paymentResponse.json();
  } else {
    capture = await payer.call("/checkout/" + checkoutRef + "/pay", "POST",
      { amount: firstSession.amount, currency: "VND" }, 201, randomUUID());
  }
  const paymentId = capture.result.paymentId;
  await until(async () => (await (await request(ec, resultPath, { headers: proof })).json()).data.paymentStatus === 2,
    "WorkspaceEcommerce did not mark the order Paid via webhook");
  if (storefrontPage) {
    await storefrontPage.reload();
    await storefrontPage.getByRole("heading", { name: /Đã xác nhận thanh toán|Payment confirmed/ }).waitFor();
    await storefrontPage.screenshot({ path: resolve(artifacts, "storefront-paid.png") });
  }
  assert.equal(sql(nexusDb, "nexapay_app", "nexapay",
    "SELECT count(*) FROM ledger_transactions WHERE operation_type='PAYMENT' AND operation_id='" + paymentId + "';"), "1");
  const payload = JSON.parse(sql(nexusDb, "nexapay_app", "nexapay",
    "SELECT payload FROM outbox_events WHERE type='payment.succeeded' AND aggregate_id='" + paymentId + "';"));
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = body => "v1=" + createHmac("sha256", webhookKey).update(timestamp + "." + JSON.stringify(body)).digest("hex");
  const headers = body => ({ "X-NexaPay-Event-Id": body.id, "X-NexaPay-Timestamp": timestamp, "X-NexaPay-Signature": signature(body) });
  await request(ec, hook, { method: "POST", body: payload, headers: { ...headers(payload), "X-NexaPay-Signature": "v1=" + "0".repeat(64) }, expected: 401 });
  await request(ec, hook, { method: "POST", body: payload, headers: headers(payload), expected: 204 });
  const wrong = { ...payload, data: { ...payload.data, amount: "1" } };
  await request(ec, hook, { method: "POST", body: wrong, headers: headers(wrong), expected: 409 });
  const foreign = { ...payload, data: { ...payload.data, merchantId: benchmarkMerchant.id } };
  await request(ec, hook, { method: "POST", body: foreign, headers: headers(foreign), expected: 403 });
  assert.equal((await (await request(ec, resultPath, { headers: proof })).json()).data.paymentStatus, 2);
  assert.equal(sql(shopDb, "demo_owner", "workspace_demo",
    "SELECT count(*) FROM payments.payment_transactions WHERE order_id='" + order.id + "' AND status='Success';"), "1");
  const attemptsQuery = "SELECT string_agg(a.outcome,',' ORDER BY a.attempt) FROM dispatch_attempts a "
    + "JOIN outbox_dispatches d ON d.id=a.dispatch_id JOIN outbox_events e ON e.id=d.event_id "
    + "WHERE d.consumer='WEBHOOK' AND e.aggregate_id='" + paymentId + "';";
  await until(() => sql(nexusDb, "nexapay_app", "nexapay", attemptsQuery) === "FAILED,SUCCEEDED",
    "Webhook recovery did not record both delivery attempts");
  console.log("PASS WorkspaceEcommerce checkout → NexaPay capture → signed webhook retry → Paid. Signature, amount and merchant checks passed.");

  // The benchmark seller is outside the configured webhook destination.
  await seller.login();
  await recipient.login();
  const destination = await recipient.call("/wallets/me");
  const samples = [];
  samples.push(await benchmark("P2P transfer", 12, 3, () =>
    payer.call("/transfers", "POST", { amount: "100", currency: "VND", destinationWalletId: destination.id, note: "Benchmark" }, 201, randomUUID())));
  samples.push(await benchmark("Merchant checkout (create and capture)", 8, 2, async () => {
    const payment = await seller.call("/merchants/" + benchmarkMerchant.id + "/payment-requests", "POST",
      { amount: "100", currency: "VND", description: "Benchmark", expiryMinutes: 30 }, 201, randomUUID());
    await payer.call("/checkout/" + payment.publicRef + "/pay", "POST", { amount: "100", currency: "VND" }, 201, randomUUID());
  }));
  for (const sample of samples) assert.equal(sample.errors, 0, sample.name);
  await request(nx, "/api/v1/console/reconciliation", { expected: 401 });
  await payer.call("/console/reconciliation", "GET", undefined, 403);
  sql(nexusDb, "nexapay_owner", "nexapay",
    "SELECT provision_admin('" + ownerSession.userId + "','GRANT','Portfolio demo','local-demo');");
  await owner.login();
  const reconciliation = await owner.call("/console/reconciliation");
  assert.equal(reconciliation.totalFindings, 0);
  assert.equal(reconciliation.failedWebhooks, 0);
  const investigated = await owner.call("/console/transactions/PAYMENT/" + paymentId);
  assert.equal(investigated.transaction.paymentId, paymentId);
  assert.equal(investigated.transaction.status, "SUCCEEDED");
  assert.equal(investigated.entries.length, 2);
  assert.equal(investigated.entries.reduce((sum, entry) => sum + BigInt(entry.amount), 0n), 0n);
  assert.ok(investigated.events.some(event => event.type === "payment.succeeded"));
  const cli = sql(nexusDb, "nexapay_app", "nexapay", readFileSync(resolve(root, "infra/reconcile.sql"), "utf8"));
  assert.match(cli, /PASS/);
  if (browserContext) {
    await browserContext.addCookies([{ name: "JSESSIONID", value: owner.sessionCookie(), url: nx }]);
    const consolePage = await browserContext.newPage();
    await consolePage.goto(nx + "/console/reconciliation");
    await consolePage.getByText("Không phát hiện sai lệch").waitFor();
    await consolePage.screenshot({ path: resolve(artifacts, "console-reconciliation.png") });
    await consolePage.goto(nx + "/console/transactions/PAYMENT/" + paymentId);
    await consolePage.getByText("Audit của operation").waitFor();
    await consolePage.screenshot({ path: resolve(artifacts, "console-transaction.png") });
  }
  const evidence = { orderCode: order.orderCode, paymentId, cpuThreads: availableParallelism(),
    memoryGiB: Math.round(totalmem() / 1024 ** 3), browserCheckout: browserDemo,
    webhookAttempts: ["FAILED", "SUCCEEDED"], consoleLedgerEntries: investigated.entries.length, samples, reconciliation };
  writeFileSync(resolve(artifacts, "evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ samples, findings: reconciliation.totalFindings, artifacts }, null, 2));
} finally {
  if (browser) await browser.close();
  for (const child of children.reverse()) await stop(child);
  if (logistics.listening) await new Promise(resolveClose => logistics.close(resolveClose));
  if (relay.listening) await new Promise(resolveClose => relay.close(resolveClose));
  for (const name of containers.reverse())
    spawnSync("docker", ["stop", name], { windowsHide: true, stdio: "ignore", timeout: 30_000 });
}
