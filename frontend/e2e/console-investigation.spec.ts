import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { account, fund, post, role } from "./p1b-fixtures";
test("Console follows actual results journals events and investigation audit", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const other = await browser.newContext({ baseURL });
  const merchantPage = await other.newPage();
  let op = "";
  try {
    op = await account(page, "Investigation Operator");
    await account(merchantPage);
    const merchant = await (
      await post(merchantPage, "/merchants", {
        displayName: "Investigation Demo",
      })
    ).json();
    const request = await (
      await post(
        merchantPage,
        `/merchants/${merchant.id}/payment-requests`,
        {
          amount: "10000",
          currency: "VND",
          description: "Console investigation",
          expiryMinutes: 30,
        },
        crypto.randomUUID(),
      )
    ).json();
    const rejected = await (
      await post(
        page,
        `/checkout/${request.publicRef}/pay`,
        { amount: "10000", currency: "VND" },
        crypto.randomUUID(),
      )
    ).json();
    expect(rejected.status).toBe("FAILED");
    await fund(page);
    const destination = await (
      await merchantPage.request.get("/api/v1/wallets/me")
    ).json();
    expect(
      (
        await post(
          page,
          "/transfers",
          {
            destinationWalletId: destination.id,
            amount: "1000",
            currency: "VND",
            note: "Investigation P2P",
          },
          crypto.randomUUID(),
        )
      ).status(),
    ).toBe(201);
    const paid = await (
      await post(
        page,
        `/checkout/${request.publicRef}/pay`,
        { amount: "10000", currency: "VND" },
        crypto.randomUUID(),
      )
    ).json();
    expect(paid.status).toBe("SUCCEEDED");
    expect(
      (
        await post(
          merchantPage,
          `/merchants/${merchant.id}/payments/${paid.result.paymentId}/refunds`,
          { amount: "1000", currency: "VND", note: "Investigation refund" },
          crypto.randomUUID(),
        )
      ).status(),
    ).toBe(201);
    expect(
      (await merchantPage.request.get("/api/v1/console/transactions")).status(),
    ).toBe(403);
    role(op, "GRANT");
    await page.goto(`/console/transactions/PAYMENT/${rejected.resourceId}`);
    await expect(page.getByText("Chưa có capture.")).toBeVisible();
    await expect(
      page.getByText("Không có journal cho kết quả này."),
    ).toBeVisible();
    await page.goto("/console/transactions");
    await page
      .getByLabel("Operation / command / payment / journal ID")
      .fill(paid.result.paymentId);
    await page.getByRole("button", { name: "Áp dụng bộ lọc" }).click();
    await expect(page).toHaveURL(
      new RegExp(`transactionId=${paid.result.paymentId}`),
    );
    await page
      .getByRole("link", { name: "PAYMENT · SUCCEEDED", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Journal chỉ đọc" }),
    ).toBeVisible();
    await expect(page.getByText(/−10.000 ₫/)).toBeVisible();
    await expect(
      page.getByText("payment.succeeded", { exact: false }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Audit của operation", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Nhật ký audit" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("heading", {
          name: "CONSOLE_TRANSACTION_VIEWED",
          exact: true,
        })
        .first(),
    ).toBeVisible();
    await page.goto(
      `/console/audit?actorId=${op}&action=CONSOLE_TRANSACTIONS_QUERIED`,
    );
    await expect(
      page.getByText(`transactionId: ${paid.result.paymentId}`, {
        exact: true,
      }),
    ).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
    await page.screenshot({
      path: testInfo.outputPath("investigation-320.png"),
      fullPage: true,
    });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    await testInfo.attach("investigation-axe.json", {
      body: JSON.stringify(axe),
      contentType: "application/json",
    });
    expect(axe.violations).toEqual([]);
    await page.goto("/console/reconciliation");
    await expect(
      page.getByRole("heading", { name: "Đối soát sổ cái", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Không phát hiện sai lệch/)).toBeVisible();
    await page.goto("/console/overview");
    await expect(
      page.getByText("Người dùng được tạo", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Tổng quan vận hành" }),
    ).toBeVisible();
  } finally {
    if (op) role(op, "REVOKE");
    await other.close();
  }
});
