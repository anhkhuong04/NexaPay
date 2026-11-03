import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { account, fund, post, role } from "./p1b-fixtures";
test("owned payment/refund deliveries reach the signed receiver and Console", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const merchantContext = await browser.newContext({ baseURL });
  const merchantPage = await merchantContext.newPage();
  let operator = "";
  try {
    await account(merchantPage);
    const merchant = await (
      await post(merchantPage, "/merchants", { displayName: "Webhook Demo" })
    ).json();
    await account(page);
    await fund(page);
    const request = await (
      await post(
        merchantPage,
        `/merchants/${merchant.id}/payment-requests`,
        {
          amount: "10000",
          currency: "VND",
          description: "Delivery acceptance",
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
          merchantPage,
          `/merchants/${merchant.id}/payments/${paid.result.paymentId}/refunds`,
          { amount: "1000", currency: "VND", note: "Delivery refund" },
          crypto.randomUUID(),
        )
      ).status(),
    ).toBe(201);
    const path = `/api/v1/merchants/${merchant.id}/deliveries`;
    await expect
      .poll(async () => {
        const r = await merchantPage.request.get(path);
        expect(r.status()).toBe(200);
        const p = await r.json();
        return p.items.filter(
          (d: { status: string }) => d.status === "DELIVERED",
        ).length;
      })
      .toBe(2);
    const deliveries = await (await merchantPage.request.get(path)).json();
    const id = deliveries.items[0].id;
    expect((await page.request.get(`${path}/${id}`)).status()).toBe(404);
    await merchantPage.goto(`/business/webhook-deliveries/${id}`);
    await expect(
      merchantPage.getByText("DELIVERED", { exact: true }),
    ).toBeVisible();
    await expect(
      merchantPage.getByRole("button", { name: "Gửi lại delivery" }),
    ).toHaveCount(0);
    await merchantPage.reload();
    await expect(
      merchantPage.getByText("SUCCEEDED", { exact: false }).first(),
    ).toBeVisible();
    operator = await account(page, "Delivery Operator");
    role(operator, "GRANT");
    await page.goto(`/console/deliveries/${id}`);
    await expect(
      page.getByRole("heading", { name: "Chi tiết delivery" }),
    ).toBeVisible();
    await expect(page.getByText("DELIVERED", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
    await page.screenshot({
      path: testInfo.outputPath("delivery-320.png"),
      fullPage: true,
    });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    await testInfo.attach("delivery-axe.json", {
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
    role(operator, "REVOKE");
    operator = "";
    await page.reload();
    await expect(page.getByRole("alert")).toBeVisible();
  } finally {
    if (operator) role(operator, "REVOKE");
    await merchantContext.close();
  }
});
