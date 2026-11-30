import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { ConsoleReconciliationPage } from "./ConsoleReconciliation";
import * as apiModule from "./api";
import { makeQueryClient } from "./session";
import { theme } from "./theme";

function renderReconciliation() {
  return render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={["/console/reconciliation"]}>
          <Routes>
            <Route
              element={
                <Outlet
                  context={{
                    userId: "admin-1",
                    roles: ["ADMIN"],
                    authenticatedAt: "2026-11-30T00:00:00Z",
                    absoluteExpiresAt: "2026-11-30T08:00:00Z",
                  }}
                />
              }
            >
              <Route
                path="/console/reconciliation"
                element={<ConsoleReconciliationPage />}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("renders zero findings snapshot and navigation links to mock bank and failed webhooks", async () => {
  vi.spyOn(apiModule, "request").mockResolvedValue({
    observedAt: "2026-11-30T01:00:00Z",
    totalFindings: 0,
    findings: [],
    oldestPendingSeconds: 45,
    needsReview: 2,
    failedWebhooks: 1,
  });

  renderReconciliation();
  expect(await screen.findByText(/Không phát hiện sai lệch/)).toBeTruthy();
  expect(screen.getByText(/Lệnh chờ lâu nhất: 45 giây/)).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: "2 lệnh cần đối soát" })
      .getAttribute("href"),
  ).toBe("/console/mock-bank");
  expect(
    screen
      .getByRole("link", { name: "1 webhook giao thất bại" })
      .getAttribute("href"),
  ).toBe("/console/deliveries?status=FAILED&channel=WEBHOOK");
});

it("renders reconciliation findings and links overdue mock bank operations to detail view", async () => {
  const user = userEvent.setup();
  const opId = "12345678-1234-4123-8123-1234567890ab";
  const reqSpy = vi
    .spyOn(apiModule, "request")
    .mockResolvedValueOnce({
      observedAt: "2026-11-30T01:00:00Z",
      totalFindings: 2,
      findings: [
        { check: "mock_bank_overdue_pending", resourceId: opId },
        { check: "projection", resourceId: "acct-1" },
      ],
      oldestPendingSeconds: 950,
      needsReview: 0,
      failedWebhooks: 0,
    })
    .mockResolvedValueOnce({
      observedAt: "2026-11-30T01:01:00Z",
      totalFindings: 0,
      findings: [],
      oldestPendingSeconds: 0,
      needsReview: 1,
      failedWebhooks: 0,
    });

  renderReconciliation();
  expect(await screen.findByText(/Cần kiểm tra 2 phát hiện/)).toBeTruthy();
  expect(screen.getByRole("link", { name: opId }).getAttribute("href")).toBe(
    `/console/mock-bank/${opId}`,
  );
  expect(screen.getByText("acct-1")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Làm mới" }));
  await waitFor(() => expect(reqSpy).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/Không phát hiện sai lệch/)).toBeTruthy();
});
