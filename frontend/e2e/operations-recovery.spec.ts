import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { account, fund, post, role } from "./p1b-fixtures";
function sql(query: string) {
  return execFileSync(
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
      "ON_ERROR_STOP=1",
    ],
    { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  );
}
test("operator recovers an expired final delivery lease with reason while money remains successful", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const context = await browser.newContext({ baseURL });
  const business = await context.newPage();
  let operator = "";
  let fixture = "";
  try {
    operator = await account(page, "Recovery Operator");
    await fund(page);
    await account(business);
    const merchant = await (
      await post(business, "/merchants", { displayName: "Recovery Demo" })
    ).json();
    expect(merchant.id).toMatch(/^[0-9a-f-]{36}$/i);
    fixture = `e2e_crash_${merchant.id.replaceAll("-", "").slice(0, 16)}`;
    // Test-only, merchant-scoped durable crash fixture. Seven expired reservations,
    // eighth STARTED lease expired; the REAL worker finalizes FAILED. No fake HTTP
    // status or money row, and no production fault endpoint. Real eight HTTP503s
    // and send-before-ACK behavior are covered by WebhookIntegrationTest.
    sql(
      `CREATE FUNCTION ${fixture}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.consumer<>'WEBHOOK' OR NOT EXISTS(SELECT 1 FROM outbox_events WHERE id=NEW.event_id AND merchant_id='${merchant.id}') THEN RETURN NEW; END IF; IF TG_WHEN='BEFORE' THEN NEW.status:='LEASED';NEW.attempts:=8;NEW.lease_token:=gen_random_uuid();NEW.lease_until:=clock_timestamp()-interval '1 second'; ELSE INSERT INTO dispatch_attempts(dispatch_id,cycle,attempt,finished_at,outcome,error_code) SELECT NEW.id,1,n,clock_timestamp(),'UNOBSERVED','LEASE_EXPIRED' FROM generate_series(1,7) n; INSERT INTO dispatch_attempts(dispatch_id,cycle,attempt) VALUES(NEW.id,1,8); END IF;RETURN NEW;END $$;CREATE TRIGGER ${fixture}_before BEFORE INSERT ON outbox_dispatches FOR EACH ROW EXECUTE FUNCTION ${fixture}();CREATE TRIGGER ${fixture}_after AFTER INSERT ON outbox_dispatches FOR EACH ROW EXECUTE FUNCTION ${fixture}();`,
    );
    const request = await (
      await post(
        business,
        `/merchants/${merchant.id}/payment-requests`,
        {
          amount: "10000",
          currency: "VND",
          description: "Recovery acceptance",
          expiryMinutes: 30,
        },
        crypto.randomUUID(),
      )
    ).json();
    const key = crypto.randomUUID();
    const paid = await (
      await post(
        page,
        `/checkout/${request.publicRef}/pay`,
        { amount: "10000", currency: "VND" },
        key,
      )
    ).json();
    expect(paid.status).toBe("SUCCEEDED");
    const deliveries = `/api/v1/merchants/${merchant.id}/deliveries`;
    await expect
      .poll(async () => {
        const p = await (await business.request.get(deliveries)).json();
        return p.items[0]?.status;
      })
      .toBe("FAILED");
    const delivery = (await (await business.request.get(deliveries)).json())
      .items[0];
    await business.goto(`/business/webhook-deliveries/${delivery.id}`);
    await expect(
      business.getByText(
        "Giao dịch đã được ghi nhận. Gửi thông báo chưa hoàn tất.",
      ),
    ).toBeVisible();
    await expect(
      business.getByRole("button", { name: "Gửi lại delivery" }),
    ).toHaveCount(0);
    role(operator, "GRANT");
    await page.goto("/console/overview");
    await page.getByRole("link", { name: "Tra cứu delivery" }).click();
    await expect(page).toHaveURL("/console/deliveries?status=FAILED");
    await expect(page.getByLabel("Trạng thái delivery")).toHaveValue("FAILED");
    await page.locator(`a[href="/console/deliveries/${delivery.id}"]`).click();
    await expect(page).toHaveURL(`/console/deliveries/${delivery.id}`);
    await page.getByRole("button", { name: "Gửi lại delivery" }).click();
    await expect(
      page.getByRole("textbox", { name: "Lý do", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Xác nhận", exact: true }),
    ).toBeDisabled();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      expect(
        await page
          .getByRole("dialog")
          .evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
    }
    await page
      .getByRole("textbox", { name: "Lý do", exact: true })
      .fill("Khôi phục sau worker crash");
    await page.getByRole("button", { name: "Xác nhận", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Chi tiết delivery", exact: true }),
    ).toBeFocused();
    await expect
      .poll(async () => {
        const p = await (
          await page.request.get(`/api/v1/console/deliveries/${delivery.id}`)
        ).json();
        return p.status;
      })
      .toBe("DELIVERED");
    await page.reload();
    await expect(page.getByText("DELIVERED", { exact: true })).toBeVisible();
    const attempts = await (
      await page.request.get(
        `/api/v1/console/deliveries/${delivery.id}/attempts`,
      )
    ).json();
    expect(attempts.items).toHaveLength(9);
    expect(attempts.items[0].cycle).toBe(2);
    expect(
      (await (await page.request.get(`/api/v1/commands/PAYMENT/${key}`)).json())
        .status,
    ).toBe("SUCCEEDED");
    const audit = await (
      await page.request.get(
        `/api/v1/console/audit?resourceId=${delivery.id}&action=DELIVERY_RETRIED`,
      )
    ).json();
    expect(audit.items).toHaveLength(1);
    expect(audit.items[0].reason).toBe("Khôi phục sau worker crash");
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    await testInfo.attach("recovery-full-axe.json", {
      body: JSON.stringify(axe),
      contentType: "application/json",
    });
    expect(
      axe.violations.filter(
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
      ),
    ).toEqual([]);
  } finally {
    if (fixture)
      sql(
        `DROP TRIGGER IF EXISTS ${fixture}_before ON outbox_dispatches;DROP TRIGGER IF EXISTS ${fixture}_after ON outbox_dispatches;DROP FUNCTION IF EXISTS ${fixture}();`,
      );
    if (operator) role(operator, "REVOKE");
    await context.close();
  }
});
