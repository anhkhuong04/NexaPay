import { test, expect } from "@playwright/test";
import { account, post, role } from "./p1b-fixtures";
test("P1b workspaces retain controls at200percent text zoom and320CSSpx", async ({
  page,
}, testInfo) => {
  const operator = await account(page, "Responsive Operator");
  try {
    expect(
      (
        await post(page, "/merchants", { displayName: "Responsive Demo" })
      ).status(),
    ).toBe(201);
    role(operator, "GRANT");
    await page.setViewportSize({ width: 640, height: 1000 });
    for (const [route, heading] of [
      ["/console/overview", "Tổng quan vận hành"],
      ["/console/transactions", "Tra cứu giao dịch"],
      ["/console/audit", "Nhật ký audit"],
      ["/console/deliveries", "Theo dõi delivery"],
      ["/business/webhook-deliveries", "Theo dõi delivery"],
      ["/business/transactions", "Thanh toán đã nhận"],
      ["/business/refunds", "Lịch sử hoàn tiền"],
      ["/app/transactions", "Lịch sử giao dịch"],
    ]) {
      await page.goto(route);
      await expect(
        page.getByRole("heading", { name: heading, exact: true }),
      ).toBeVisible();
      await expect(page.locator(".loading")).toHaveCount(0);
      await page.locator("body").evaluate((el) => {
        el.style.zoom = "2";
      });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(640);
      for (const button of await page.getByRole("button").all()) {
        if (await button.isVisible()) {
          const box = await button.boundingBox();
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(641);
        }
      }
      await page
        .getByRole("heading", { name: heading, exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(route.replaceAll("/", "_") + "-zoom200.png"),
        fullPage: true,
      });
    }
  } finally {
    role(operator, "REVOKE");
  }
});
