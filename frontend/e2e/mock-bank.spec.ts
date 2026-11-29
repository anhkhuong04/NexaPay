import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { account, post, role } from "./p1b-fixtures";

async function checkAxe(
  page: Parameters<typeof test>[1] extends never
    ? never
    : import("@playwright/test").Page,
) {
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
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
}

test("mock banking deposit settles, withdrawal hold blocks P2P, recovery and console reconcile work end-to-end", async ({
  page,
  browser,
  baseURL,
}) => {
  const peerContext = await browser.newContext({ baseURL });
  const peer = await peerContext.newPage();
  let userId = "";
  try {
    userId = await account(page, "MockBank E2E");
    await account(peer, "MockBank Peer");
    const peerWalletId = (
      await (await peer.request.get("/api/v1/wallets/me")).json()
    ).id as string;

    // 1. Navigate from Overview to /app/deposit and complete a SUCCEED deposit
    await page.goto("/app/overview");
    await expect(page.getByTestId("wallet-balance")).toContainText("0");
    await page.getByRole("button", { name: "Nạp ngân hàng" }).click();
    await expect(page).toHaveURL("/app/deposit");
    await expect(
      page.getByText(/tuyệt đối không nhập mật khẩu ngân hàng/i),
    ).toBeVisible();

    await page
      .getByLabel("Nhãn tài khoản demo (không nhập thông tin thật)")
      .fill("Demo Alpha E2E");
    await page.getByLabel("Số tiền (VND)").fill("100000");
    await page
      .getByLabel("Kịch bản mô phỏng (chỉ hiển thị trong demo/local)")
      .selectOption("SUCCEED");

    await checkAxe(page);

    await page.getByRole("button", { name: "Gửi yêu cầu nạp tiền" }).click();
    await expect(page).toHaveURL(/\/app\/mock-bank\/operations\/[0-9a-f-]+/i);

    await expect(page.getByText("Hoàn tất", { exact: true })).toBeVisible({
      timeout: 15000,
    });

    await page.goto("/app/overview");
    await expect(page.getByTestId("wallet-balance")).toContainText("100.000");
    await expect(page.getByTestId("wallet-held")).toContainText("0");
    await expect(page.getByTestId("wallet-total")).toContainText("100.000");

    // 2. Submit withdrawal 80,000 in TIMEOUT scenario so hold persists cleanly
    await page.getByRole("button", { name: "Rút ngân hàng" }).click();
    await expect(page).toHaveURL("/app/withdraw");
    await page.getByLabel("Số tiền (VND)").fill("80000");
    await page
      .getByLabel("Kịch bản mô phỏng (chỉ hiển thị trong demo/local)")
      .selectOption("TIMEOUT");
    await page.getByRole("button", { name: "Gửi yêu cầu rút tiền" }).click();
    await expect(page).toHaveURL(/\/app\/mock-bank\/operations\/[0-9a-f-]+/i);
    await expect(page.getByText(/202 Accepted/)).toBeVisible();

    const opUrl = page.url();
    const opId = opUrl.split("/").pop()!;
    const opJson = await (
      await page.request.get(`/api/v1/mock-bank/operations/${opId}`)
    ).json();

    // Available = 20,000, Held = 80,000, Total = 100,000
    await page.goto("/app/overview");
    await expect(page.getByTestId("wallet-balance")).toContainText("20.000");
    await expect(page.getByTestId("wallet-held")).toContainText("80.000");
    await expect(page.getByTestId("wallet-total")).toContainText("100.000");

    // Attempting 50,000 P2P transfer fails cleanly with INSUFFICIENT_FUNDS
    const blockedP2p = await post(
      page,
      "/transfers",
      {
        destinationWalletId: peerWalletId,
        amount: "50000",
        currency: "VND",
        note: "Held funds guard",
      },
      crypto.randomUUID(),
    );
    expect(blockedP2p.status()).toBe(422);
    expect((await blockedP2p.json()).error.code).toBe("INSUFFICIENT_FUNDS");

    // 3. Recovery without auto-POST after reload
    await page.goto("/app/withdraw");
    await page.evaluate(
      ({ actorId, key }) => {
        sessionStorage.setItem(
          "nexapay.mockbank-recovery",
          JSON.stringify({
            actorId,
            operationType: "MOCK_WITHDRAWAL",
            key,
          }),
        );
      },
      { actorId: userId, key: opJson.commandKey },
    );
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Kiểm tra kết quả lệnh" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Kiểm tra kết quả lệnh" }).click();
    await expect(page).toHaveURL(`/app/mock-bank/operations/${opId}`);

    // 4. Console operator reconcile keeps hold when provider is pending/timeout
    role(userId, "GRANT");
    await page.goto(`/console/mock-bank/${opId}`);
    await expect(page.locator("dl").getByText(/80\.000/)).toBeVisible();
    await checkAxe(page);

    await page
      .getByRole("button", { name: "Đối soát với nhà cung cấp mô phỏng" })
      .click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page
      .getByRole("button", { name: "Đối soát với nhà cung cấp mô phỏng" })
      .click();
    await page
      .getByLabel(/Lý do đối soát/)
      .fill("Kiem tra lenh timeout trong E2E");
    await page.getByRole("button", { name: "Xác nhận đối soát" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Cần đối soát", { exact: true })).toBeVisible();
    await expect(page.locator("dl").getByText(/80\.000/)).toBeVisible();

    // 5. Responsive check at 320 CSS px
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/app/overview");
    await expect(page.getByTestId("wallet-total")).toContainText("100.000");
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
  } finally {
    if (userId) role(userId, "REVOKE");
    await peerContext.close();
  }
});
