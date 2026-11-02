import { afterEach, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, Outlet } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { ConsoleInvestigationPage } from "./ConsoleInvestigation";
import { investigationApi, type InvestigationDetail } from "./investigation";
import { makeQueryClient } from "./session";
import { theme } from "./theme";
function setup(path: string) {
  render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              element={
                <Outlet context={{ userId: "actor", roles: ["ADMIN"] }} />
              }
            >
              <Route
                path="/console/transactions/:type/:id"
                element={<ConsoleInvestigationPage />}
              />
              <Route
                path="/console/audit"
                element={<ConsoleInvestigationPage />}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
}
afterEach(() => vi.restoreAllMocks());
it("rejected payment attempt has no invented capture or journal", async () => {
  const detail: InvestigationDetail = {
    transaction: {
      operationId: "attempt",
      operationType: "PAYMENT",
      commandId: "command",
      actorId: "payer",
      status: "FAILED",
      amount: "10000",
      currency: "VND",
      errorCode: "INSUFFICIENT_FUNDS",
      createdAt: "2026-11-03T00:00:00Z",
      sourceAccountId: "source",
      destinationAccountId: "destination",
      paymentId: null,
      journalId: null,
      requestId: "request",
    },
    entries: [],
    events: [],
    auditIds: [],
    moreAudit: false,
  };
  vi.spyOn(investigationApi, "detail").mockResolvedValue(detail);
  setup("/console/transactions/PAYMENT/attempt");
  expect(await screen.findByText("INSUFFICIENT_FUNDS")).toBeVisible();
  expect(screen.getByText("Chưa có capture.")).toBeVisible();
  expect(screen.getByText("Không có journal cho kết quả này.")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Sửa|Hoàn tất/ }),
  ).not.toBeInTheDocument();
});
it("audit empty state does not offer edits or export", async () => {
  vi.spyOn(investigationApi, "audit").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  setup("/console/audit");
  expect(await screen.findByText("Không có audit phù hợp.")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^(Xuất CSV|Sửa audit|Xóa audit)$/ }),
  ).not.toBeInTheDocument();
});

it("journal displays signed debit and credit without treating a debit as invalid wallet money", async () => {
  vi.spyOn(investigationApi, "detail").mockResolvedValue({
    transaction: {
      operationId: "attempt",
      operationType: "PAYMENT",
      commandId: "command",
      actorId: "payer",
      status: "SUCCEEDED",
      amount: "10000",
      currency: "VND",
      errorCode: null,
      createdAt: "2026-11-03T00:00:00Z",
      sourceAccountId: "source",
      destinationAccountId: "destination",
      paymentId: "payment",
      journalId: "journal",
      requestId: "request",
    },
    entries: [
      {
        accountId: "source",
        accountType: "PERSONAL",
        amount: "-10000",
        currency: "VND",
      },
      {
        accountId: "destination",
        accountType: "MERCHANT",
        amount: "10000",
        currency: "VND",
      },
    ],
    events: [],
    auditIds: [],
    moreAudit: false,
  });
  setup("/console/transactions/PAYMENT/attempt");
  expect(await screen.findByText(/−10.000 ₫/)).toBeVisible();
});

it("audit displays the persisted query scope without inventing missing metadata", async () => {
  vi.spyOn(investigationApi, "audit").mockResolvedValue({
    items: [
      {
        id: "access",
        actorId: "operator",
        actorKind: "USER",
        operatorRef: null,
        action: "CONSOLE_TRANSACTIONS_QUERIED",
        resourceId: "account-a",
        outcome: "SUCCEEDED",
        occurredAt: "2026-11-03T00:00:00Z",
        correlationId: "request",
        reason: null,
        beforeState: null,
        afterState: null,
        queryScope: {
          accountId: "account-a",
          status: "FAILED",
          cursorProvided: false,
          limit: 20,
        },
      },
    ],
    nextCursor: null,
  });
  setup("/console/audit");
  expect(await screen.findByText("accountId: account-a")).toBeVisible();
  expect(screen.getByText("status: FAILED")).toBeVisible();
  expect(screen.getByText("cursorProvided: false")).toBeVisible();
});
