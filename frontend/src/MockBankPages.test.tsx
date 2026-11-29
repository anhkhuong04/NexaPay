import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { WalletPanel } from "./components";
import {
  ConsoleMockBankPage,
  MockBankOperationDetailPage,
  MockDepositPage,
  MockWithdrawalPage,
} from "./MockBankPages";
import {
  MOCK_BANK_RECOVERY_KEY,
  mockBankApi,
  type ConsoleMockBankDetail,
  type MockBankCapabilities,
  type MockBankOperationView,
} from "./mockbank";
import { api, type Wallet } from "./api";
import { makeQueryClient } from "./session";
import { theme } from "./theme";

const baseWallet: Wallet = {
  id: "11111111-1111-1111-1111-111111111111",
  currency: "VND",
  status: "ACTIVE",
  availableBalance: "20000",
  heldBalance: "80000",
  totalBalance: "100000",
};

const baseCaps: MockBankCapabilities = {
  minAmount: "1",
  maxAmount: "100000000",
  customerBalanceCap: "1000000000000",
  pendingTimeoutSeconds: 900,
  simulationTriggersEnabled: false,
  banks: [
    { code: "DEMO_BANK_A", name: "Demo Bank Alpha (Nội địa mô phỏng)" },
    { code: "DEMO_BANK_B", name: "Demo Bank Beta (Ngân hàng số mô phỏng)" },
  ],
};

function renderWithApp(initialEntry: string) {
  return render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route
              element={
                <Outlet
                  context={{
                    userId: "actor-1",
                    roles: ["INDIVIDUAL", "ADMIN"],
                    authenticatedAt: "2026-11-27T00:00:00Z",
                    absoluteExpiresAt: "2026-11-27T08:00:00Z",
                  }}
                />
              }
            >
              <Route path="/app/deposit" element={<MockDepositPage />} />
              <Route path="/app/withdraw" element={<MockWithdrawalPage />} />
              <Route
                path="/app/mock-bank/operations/:id"
                element={<MockBankOperationDetailPage />}
              />
              <Route
                path="/console/mock-bank/:id"
                element={<ConsoleMockBankPage />}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("WalletPanel renders authoritative available, held and total balances", () => {
  render(
    <FluentProvider theme={theme}>
      <WalletPanel wallet={baseWallet} loading={false} retry={() => {}} />
    </FluentProvider>,
  );
  expect(screen.getByTestId("wallet-balance").textContent).toContain("20.000");
  expect(screen.getByTestId("wallet-held").textContent).toContain("80.000");
  expect(screen.getByTestId("wallet-total").textContent).toContain("100.000");
});

it("hides simulation scenarios when disabled and keeps 202 acceptance distinct from success", async () => {
  const user = userEvent.setup();
  vi.spyOn(mockBankApi, "capabilities").mockResolvedValue(baseCaps);
  vi.spyOn(api, "wallet").mockResolvedValue(baseWallet);
  vi.spyOn(mockBankApi, "listOwned").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  const opId = "22222222-2222-2222-2222-222222222222";
  const pendingView: MockBankOperationView = {
    operationId: opId,
    operationType: "MOCK_DEPOSIT",
    commandKey: "33333333-3333-3333-3333-333333333333",
    status: "PENDING",
    acceptedAt: "2026-11-27T10:00:00Z",
    updatedAt: "2026-11-27T10:00:00Z",
    decidedAt: null,
    amount: "100000",
    currency: "VND",
    bankCode: "DEMO_BANK_A",
    bankName: "Demo Bank Alpha (Nội địa mô phỏng)",
    accountLabel: "Tài khoản Demo Alpha 01",
    providerRef: null,
    failureCode: null,
    failureMessage: null,
    holdAccountId: null,
    walletId: baseWallet.id,
    ledgerTransactionId: null,
    reviewRequired: false,
    outboxStatus: "READY",
  };
  const submitSpy = vi.spyOn(mockBankApi, "submit").mockResolvedValue({
    operationId: opId,
    operationType: "MOCK_DEPOSIT",
    commandKey: pendingView.commandKey,
    status: "PENDING",
    originalHttpStatus: 202,
    acceptedAt: pendingView.acceptedAt,
    amount: "100000",
    currency: "VND",
    bankCode: "DEMO_BANK_A",
    bankName: pendingView.bankName,
    accountLabel: pendingView.accountLabel,
    holdAccountId: null,
    errorCode: null,
    errorMessage: null,
  });
  vi.spyOn(mockBankApi, "getOwned").mockResolvedValue(pendingView);

  renderWithApp("/app/deposit");
  expect(
    await screen.findByText(/tuyệt đối không nhập mật khẩu ngân hàng/i),
  ).toBeTruthy();
  expect(screen.queryByLabelText(/Kịch bản mô phỏng/i)).toBeNull();

  await user.click(
    screen.getByRole("button", { name: "Gửi yêu cầu nạp tiền" }),
  );
  await waitFor(() => expect(submitSpy).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/Đang chờ ngân hàng/)).toBeTruthy();
  expect(screen.getByText(/202 Accepted/)).toBeTruthy();
});

it("recovers pending command draft without auto-POSTing and blocks over-available withdrawal", async () => {
  const user = userEvent.setup();
  const cmdKey = "44444444-4444-4444-4444-444444444444";
  sessionStorage.setItem(
    MOCK_BANK_RECOVERY_KEY,
    JSON.stringify({
      actorId: "actor-1",
      operationType: "MOCK_WITHDRAWAL",
      key: cmdKey,
    }),
  );
  vi.spyOn(mockBankApi, "capabilities").mockResolvedValue({
    ...baseCaps,
    simulationTriggersEnabled: true,
  });
  vi.spyOn(api, "wallet").mockResolvedValue(baseWallet);
  vi.spyOn(mockBankApi, "listOwned").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  const submitSpy = vi.spyOn(mockBankApi, "submit");
  const lookupSpy = vi.spyOn(mockBankApi, "byCommand").mockResolvedValue({
    operationId: "55555555-5555-5555-5555-555555555555",
    operationType: "MOCK_WITHDRAWAL",
    commandKey: cmdKey,
    status: "NEEDS_REVIEW",
    acceptedAt: "2026-11-27T10:00:00Z",
    updatedAt: "2026-11-27T10:16:00Z",
    decidedAt: null,
    amount: "80000",
    currency: "VND",
    bankCode: "DEMO_BANK_B",
    bankName: "Demo Bank Beta (Ngân hàng số mô phỏng)",
    accountLabel: "Demo Beta",
    providerRef: "MB-TEST",
    failureCode: "PENDING_TIMEOUT",
    failureMessage: "Quá 15 phút",
    holdAccountId: "66666666-6666-6666-6666-666666666666",
    walletId: baseWallet.id,
    ledgerTransactionId: null,
    reviewRequired: true,
    outboxStatus: "COMPLETED",
  });
  vi.spyOn(mockBankApi, "getOwned").mockResolvedValue({
    operationId: "55555555-5555-5555-5555-555555555555",
    operationType: "MOCK_WITHDRAWAL",
    commandKey: cmdKey,
    status: "NEEDS_REVIEW",
    acceptedAt: "2026-11-27T10:00:00Z",
    updatedAt: "2026-11-27T10:16:00Z",
    decidedAt: null,
    amount: "80000",
    currency: "VND",
    bankCode: "DEMO_BANK_B",
    bankName: "Demo Bank Beta (Ngân hàng số mô phỏng)",
    accountLabel: "Demo Beta",
    providerRef: "MB-TEST",
    failureCode: "PENDING_TIMEOUT",
    failureMessage: "Quá 15 phút",
    holdAccountId: "66666666-6666-6666-6666-666666666666",
    walletId: baseWallet.id,
    ledgerTransactionId: null,
    reviewRequired: true,
    outboxStatus: "COMPLETED",
  });

  renderWithApp("/app/withdraw");
  expect(
    await screen.findByText(/Chưa nhận được phản hồi xác nhận/),
  ).toBeTruthy();
  expect(submitSpy).not.toHaveBeenCalled();

  // Over-available withdrawal must block locally without posting.
  await user.click(
    screen.getByRole("button", { name: "Gửi yêu cầu rút tiền" }),
  );
  expect(await screen.findByText(/Số dư khả dụng không đủ/)).toBeTruthy();
  expect(submitSpy).not.toHaveBeenCalled();

  // Explicit recovery lookup navigates to NEEDS_REVIEW detail explaining hold is preserved.
  await user.click(
    screen.getByRole("button", { name: "Kiểm tra kết quả lệnh" }),
  );
  await waitFor(() =>
    expect(lookupSpy).toHaveBeenCalledWith("MOCK_WITHDRAWAL", cmdKey),
  );
  expect(
    await screen.findByText(/WITHDRAWAL_HOLD.*không tự động giải phóng/),
  ).toBeTruthy();
});

it("Console detail renders hold and audited reconcile dialog with no force-outcome controls", async () => {
  const user = userEvent.setup();
  const opId = "77777777-7777-7777-7777-777777777777";
  const detail: ConsoleMockBankDetail = {
    operation: {
      operationId: opId,
      operationType: "MOCK_WITHDRAWAL",
      commandKey: "88888888-8888-8888-8888-888888888888",
      status: "NEEDS_REVIEW",
      acceptedAt: "2026-11-27T10:00:00Z",
      updatedAt: "2026-11-27T10:16:00Z",
      decidedAt: null,
      amount: "80000",
      currency: "VND",
      bankCode: "DEMO_BANK_B",
      bankName: "Demo Bank Beta",
      accountLabel: "Demo Beta",
      providerRef: null,
      failureCode: "PENDING_TIMEOUT",
      failureMessage: "Quá 15 phút",
      holdAccountId: "99999999-9999-9999-9999-999999999999",
      walletId: baseWallet.id,
      ledgerTransactionId: null,
      reviewRequired: true,
      outboxStatus: "COMPLETED",
    },
    holdBalance: "80000",
    callbacks: [],
    auditIds: [],
  };
  vi.spyOn(mockBankApi, "detailConsole").mockResolvedValue(detail);
  const recSpy = vi.spyOn(mockBankApi, "reconcileConsole").mockResolvedValue({
    ...detail,
    operation: { ...detail.operation, status: "SUCCEEDED" },
    holdBalance: "0",
  });

  renderWithApp(`/console/mock-bank/${opId}`);
  expect(
    await screen.findByText(/không thể ép kết quả Thành công hoặc Thất bại/i),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Ép thành công/i })).toBeNull();

  await user.click(
    screen.getByRole("button", { name: "Đối soát với nhà cung cấp mô phỏng" }),
  );
  const input = await screen.findByPlaceholderText(/Nhập lý do kiểm tra/i);
  await user.type(input, "Kiểm tra kết quả mock provider");
  await user.click(screen.getByRole("button", { name: "Xác nhận đối soát" }));
  await waitFor(() =>
    expect(recSpy).toHaveBeenCalledWith(opId, "Kiểm tra kết quả mock provider"),
  );
});
