import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { account, fund, post } from "./p1b-fixtures";
async function download(page: Page, name: string) {
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất CSV", exact: true }).click();
  const file = await ready;
  expect(file.suggestedFilename()).toBe(name);
  expect(await file.failure()).toBeNull();
  return readFileSync((await file.path())!, "utf8");
}
test("personal and merchant CSV use current filters exact money and safe user text", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const context = await browser.newContext({ baseURL });
  const business = await context.newPage();
  try {
    await account(page, "=Payer demo");
    await fund(page);
    await account(business);
    const merchant = await (
      await post(business, "/merchants", { displayName: "CSV Demo" })
    ).json();
    const request = await (
      await post(
        business,
        `/merchants/${merchant.id}/payment-requests`,
        {
          amount: "10000",
          currency: "VND",
          description: "CSV payment",
          expiryMinutes: 30,
        },
        crypto.randomUUID(),
      )
    ).json();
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
          business,
          `/merchants/${merchant.id}/payments/${paid.result.paymentId}/refunds`,
          { amount: "1000", currency: "VND", note: "=1+1" },
          crypto.randomUUID(),
        )
      ).status(),
    ).toBe(201);
    await page.goto("/app/transactions");
    const personal = await download(page, "nexapay-personal.csv");
    expect(personal).toContain('"10000"');
    expect(personal).toContain('"\'=1+1"');
    await page.getByLabel("Loại giao dịch").selectOption("FUNDING");
    await page
      .getByRole("button", { name: "Lọc giao dịch", exact: true })
      .click();
    const filtered = await download(page, "nexapay-personal.csv");
    expect(filtered).toContain("DEMO_FUNDING");
    expect(filtered).not.toContain('"PAYMENT"');
    await business.goto("/business/transactions");
    const payments = await download(business, "nexapay-payments.csv");
    expect(payments).toContain(paid.result.paymentId);
    expect(payments).toContain('"1000","9000"');
    expect(payments).toContain('"\'=Payer demo"');
    await business.getByLabel("Từ ngày (UTC)").fill("9998-01-01");
    await business
      .getByRole("button", { name: "Lọc theo ngày", exact: true })
      .click();
    await expect(
      business.getByText("Chưa có thanh toán thành công."),
    ).toBeVisible();
    expect(
      (await download(business, "nexapay-payments.csv"))
        .split("\r\n")
        .filter(Boolean),
    ).toHaveLength(1);
    await business.goto("/business/refunds");
    await business
      .getByLabel("Payment ID", { exact: true })
      .fill(paid.result.paymentId);
    const refunds = await download(business, "nexapay-refunds.csv");
    expect(refunds).toContain('"\'=1+1"');
    expect(refunds).toContain('"1000"');
    expect(
      (
        await page.request.get(
          `/api/v1/merchants/${merchant.id}/refunds/export.csv`,
        )
      ).status(),
    ).toBe(404);
    await business.setViewportSize({ width: 320, height: 800 });
    await expect
      .poll(() => business.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
    await business.screenshot({
      path: testInfo.outputPath("export-320.png"),
      fullPage: true,
    });
    const axe = await new AxeBuilder({ page: business })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  } finally {
    await context.close();
  }
});
