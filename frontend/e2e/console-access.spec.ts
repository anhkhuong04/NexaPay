import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
async function post(page: Page, path: string, body: unknown, key?: string) {
  const csrf = await (await page.request.get("/api/v1/auth/csrf")).json();
  return page.request.post(`/api/v1${path}`, {
    headers: {
      [csrf.headerName]: csrf.token,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    data: body,
  });
}
async function account(page: Page, name: string) {
  const credentials = {
    email: `${crypto.randomUUID()}@example.test`,
    password: "DemoWallet2026!",
  };
  expect(
    (
      await post(page, "/auth/register", { ...credentials, displayName: name })
    ).status(),
  ).toBe(201);
  expect((await post(page, "/auth/login", credentials)).status()).toBe(200);
  return (await (await page.request.get("/api/v1/auth/session")).json())
    .userId as string;
}
function role(target: string, action: "GRANT" | "REVOKE") {
  if (!/^[0-9a-f-]{36}$/i.test(target))
    throw new Error("Invalid fixture target");
  execFileSync(
    "docker",
    [
      "compose",
      "--env-file",
      "../.env",
      "-f",
      "../infra/compose.yaml",
      "exec",
      "-T",
      "db",
      "psql",
      "-U",
      "nexapay_owner",
      "-d",
      "nexapay",
      "-v",
      `target=${target}`,
      "-v",
      `action=${action}`,
      "-v",
      "reason=Connected acceptance fixture",
      "-v",
      "operator=e2e-local-operator",
    ],
    {
      input: readFileSync(
        new URL("../../infra/admin-access.sql", import.meta.url),
        "utf8",
      ),
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}
test("current ADMIN can investigate and lock with reason; revoke affects the existing session", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const subjectContext = await browser.newContext({ baseURL });
  const subject = await subjectContext.newPage();
  let operator = "";
  try {
    operator = await account(page, "Console Operator");
    role(operator, "GRANT");
    const subjectName = `Demo User ${crypto.randomUUID().slice(0, 8)}`;
    const userId = await account(subject, subjectName);
    expect((await subject.request.get("/api/v1/console/users")).status()).toBe(
      403,
    );
    expect(
      (
        await post(
          subject,
          "/demo-fundings",
          { amount: "100000", currency: "VND" },
          crypto.randomUUID(),
        )
      ).status(),
    ).toBe(201);
    const wallet = await (
      await subject.request.get("/api/v1/wallets/me")
    ).json();
    await page.goto("/console/users");
    await page.getByLabel("Mã người dùng, mã ví hoặc tên").fill(wallet.id);
    await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await page.getByRole("link", { name: subjectName, exact: true }).click();
    await expect(page).toHaveURL(`/console/users/${userId}`);
    await page.getByRole("button", { name: "Khóa ví", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Xác nhận", exact: true }),
    ).toBeDisabled();
    const dialog = page.getByRole("dialog");
    await expect(page.getByLabel(/^Lý do/)).toBeFocused();
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
    }
    await page.getByLabel(/^Lý do/).fill("Điều tra kiểm thử demo");
    await page.getByRole("button", { name: "Xác nhận", exact: true }).click();
    await expect(
      page.getByRole("region", { name: `Ví ${wallet.id}` }),
    ).toContainText("LOCKED");
    expect(
      (await (await subject.request.get("/api/v1/wallets/me")).json()).status,
    ).toBe("LOCKED");
    const failed = await post(
      subject,
      "/demo-fundings",
      { amount: "100000", currency: "VND" },
      crypto.randomUUID(),
    );
    expect(failed.status()).toBe(422);
    expect((await failed.json()).error.code).toBe("WALLET_LOCKED");
    const stale = await post(page, `/console/wallets/${wallet.id}/status`, {
      expectedStatus: "ACTIVE",
      status: "LOCKED",
      reason: "Stale state",
    });
    expect(stale.status()).toBe(409);
    expect(
      (
        await page.request.post(`/api/v1/console/wallets/${wallet.id}/status`, {
          data: {
            expectedStatus: "LOCKED",
            status: "ACTIVE",
            reason: "No CSRF",
          },
        })
      ).status(),
    ).toBe(403);
    await page.setViewportSize({ width: 320, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
    await page.screenshot({
      path: testInfo.outputPath("console-wallet-320.png"),
      fullPage: true,
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Mở khóa ví", exact: true }),
    ).toBeFocused();
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    await testInfo.attach("axe-full-report", {
      body: JSON.stringify(axe),
      contentType: "application/json",
    });
    // Vendor-only focus redirects: microsoft/tabster#288/#601. Preserve raw report.
    const applicationViolations = axe.violations.filter(
      (v) =>
        !(
          v.id === "aria-hidden-focus" &&
          v.nodes.every(
            (n) =>
              n.html.startsWith("<i ") &&
              n.html.includes("data-tabster-dummy=") &&
              n.target.length === 1 &&
              typeof n.target[0] === "string" &&
              /^i:nth-child\(\d+\)$/.test(n.target[0]),
          )
        ),
    );
    expect(applicationViolations).toEqual([]);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    role(operator, "REVOKE");
    operator = "";
    expect((await page.request.get("/api/v1/console/access")).status()).toBe(
      403,
    );
    await page.reload();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText(subjectName, { exact: true })).toHaveCount(0);
  } finally {
    if (operator) role(operator, "REVOKE");
    await subjectContext.close();
  }
});
