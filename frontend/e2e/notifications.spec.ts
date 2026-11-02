import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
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
async function account(page: Page) {
  const credentials = {
    email: `${crypto.randomUUID()}@example.test`,
    password: "DemoWallet2026!",
  };
  expect(
    (
      await post(page, "/auth/register", {
        ...credentials,
        displayName: "Notification Demo",
      })
    ).status(),
  ).toBe(201);
  expect((await post(page, "/auth/login", credentials)).status()).toBe(200);
}
async function fund(page: Page) {
  expect(
    (
      await post(
        page,
        "/demo-fundings",
        { amount: "100000", currency: "VND" },
        crypto.randomUUID(),
      )
    ).status(),
  ).toBe(201);
}
async function inbox(page: Page, scope = "workspace=PERSONAL") {
  const response = await page.request.get(`/api/v1/notifications?${scope}`);
  expect(response.status()).toBe(200);
  return response.json();
}
test("funding notification is owned, readable and accessible", async ({
  page,
}, testInfo) => {
  await account(page);
  await fund(page);
  await expect.poll(async () => (await inbox(page)).items.length).toBe(1);
  await page.goto("/app/notifications");
  await expect(
    page.getByRole("heading", { name: "Thông báo", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Đã nhận tiền demo", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Đánh dấu đã đọc" }).click();
  await expect(page.getByText("Đã đọc", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  await page.locator("body").evaluate((el) => {
    el.style.zoom = "2";
  });
  await expect(page.getByRole("link", { name: "Xem giao dịch" })).toBeVisible();
  await page.locator("body").evaluate((el) => {
    el.style.zoom = "1";
  });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  const headerBounds = await page.locator(".app-header").boundingBox();
  const logoutBounds = await page
    .getByRole("button", { name: "Đăng xuất", exact: true })
    .boundingBox();
  expect(headerBounds!.y + headerBounds!.height).toBeGreaterThanOrEqual(
    logoutBounds!.y + logoutBounds!.height,
  );
  await page.screenshot({
    path: testInfo.outputPath("inbox-320.png"),
    fullPage: true,
  });
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByRole("link", { name: "Xem giao dịch" }).focus();
  await expect(page.getByRole("link", { name: "Xem giao dịch" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/transactions\/DEMO_FUNDING\//);
});
test("payment and refund reach both parties once and preserve workspace privacy", async ({
  page,
  browser,
  baseURL,
}) => {
  const ownerContext = await browser.newContext({ baseURL });
  const owner = await ownerContext.newPage();
  try {
    await account(owner);
    const mResponse = await post(owner, "/merchants", {
      displayName: "Notify Merchant",
    });
    expect(mResponse.status()).toBe(201);
    const merchant = await mResponse.json();
    const req = await post(
      owner,
      `/merchants/${merchant.id}/payment-requests`,
      {
        amount: "10000",
        currency: "VND",
        description: "Notification payment",
        expiryMinutes: 30,
      },
      crypto.randomUUID(),
    );
    expect(req.status()).toBe(201);
    const request = await req.json();
    await account(page);
    await fund(page);
    const capture = await post(
      page,
      `/checkout/${request.publicRef}/pay`,
      { amount: "10000", currency: "VND" },
      crypto.randomUUID(),
    );
    expect(capture.status()).toBe(201);
    const paid = await capture.json();
    const key = crypto.randomUUID();
    const path = `/merchants/${merchant.id}/payments/${paid.result.paymentId}/refunds`;
    expect(
      (
        await post(owner, path, { amount: "10000", currency: "VND" }, key)
      ).status(),
    ).toBe(201);
    expect(
      (
        await post(owner, path, { amount: "10000", currency: "VND" }, key)
      ).status(),
    ).toBe(201);
    await expect
      .poll(
        async () =>
          (await inbox(owner, `workspace=BUSINESS&merchantId=${merchant.id}`))
            .items.length,
      )
      .toBe(2);
    await expect.poll(async () => (await inbox(page)).items.length).toBe(3);
    const row = (
      await inbox(owner, `workspace=BUSINESS&merchantId=${merchant.id}`)
    ).items[0];
    expect(
      (await post(page, `/notifications/${row.id}/read`, {})).status(),
    ).toBe(404);
    expect(
      (
        await page.request.get(
          `/api/v1/notifications?workspace=BUSINESS&merchantId=${merchant.id}`,
        )
      ).status(),
    ).toBe(404);
    await owner.goto("/business/notifications");
    await expect(
      owner.getByRole("heading", { name: "Hoàn tiền thành công", exact: true }),
    ).toBeVisible();
    expect(
      (
        await new AxeBuilder({ page: owner })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
  } finally {
    await ownerContext.close();
  }
});
