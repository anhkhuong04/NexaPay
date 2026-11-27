import { afterEach, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, Outlet } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { DeliveryPage } from "./DeliveryPages";
import { deliveryApi, type Delivery } from "./delivery";
import { makeQueryClient } from "./session";
import { theme } from "./theme";
const item: Delivery = {
  id: "delivery",
  eventId: "event",
  channel: "WEBHOOK",
  status: "FAILED",
  cycle: 1,
  attempts: 8,
  nextAt: "2026-11-03T00:00:00Z",
  errorCode: "HTTP_503",
  merchantId: "merchant",
  eventType: "payment.succeeded",
  aggregateId: "payment",
  aggregateVersion: 1,
  occurredAt: "2026-11-03T00:00:00Z",
  operationId: "payment",
  amount: "10000",
  currency: "VND",
};
function setup(consoleMode: boolean, initialEntry?: string) {
  const listPath = consoleMode
    ? "/console/deliveries"
    : "/business/webhook-deliveries";
  const detailPath = `${listPath}/:id`;
  render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter initialEntries={[initialEntry ?? `${listPath}/delivery`]}>
          <Routes>
            <Route
              element={
                <Outlet
                  context={{
                    userId: "actor",
                    merchantId: "merchant",
                    roles: consoleMode ? ["ADMIN"] : ["INDIVIDUAL"],
                  }}
                />
              }
            >
              <Route path={listPath} element={<DeliveryPage />} />
              <Route path={detailPath} element={<DeliveryPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
}
afterEach(() => vi.restoreAllMocks());
it("merchant can inspect failure without retrying money or delivery", async () => {
  vi.spyOn(deliveryApi, "detail").mockResolvedValue(item);
  vi.spyOn(deliveryApi, "attempts").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  setup(false);
  expect(await screen.findByText("HTTP_503")).toBeVisible();
  expect(
    screen.getByText(
      "Giao dịch đã được ghi nhận. Gửi thông báo chưa hoàn tất.",
    ),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Gửi lại delivery" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Xem payment" })).toHaveAttribute(
    "href",
    "/business/payments/payment/refund",
  );
});
it("only failed operator delivery offers recovery", async () => {
  vi.spyOn(deliveryApi, "detail").mockResolvedValue({
    ...item,
    status: "DELIVERED",
  });
  vi.spyOn(deliveryApi, "attempts").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  setup(true);
  expect(await screen.findByText("DELIVERED")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Gửi lại delivery" }),
  ).not.toBeInTheDocument();
});
it("initializes and updates delivery filters from URL search params", async () => {
  const user = userEvent.setup();
  const list = vi
    .spyOn(deliveryApi, "list")
    .mockResolvedValue({ items: [item], nextCursor: null });
  setup(true, "/console/deliveries?status=FAILED&channel=WEBHOOK");
  expect(await screen.findByText("payment.succeeded · WEBHOOK")).toBeVisible();
  expect(screen.getByLabelText("Trạng thái delivery")).toHaveValue("FAILED");
  expect(screen.getByLabelText("Kênh")).toHaveValue("WEBHOOK");
  expect(list).toHaveBeenCalledWith(
    { console: true, merchantId: "merchant" },
    "FAILED",
    "WEBHOOK",
    undefined,
    expect.any(AbortSignal),
  );
  await user.selectOptions(screen.getByLabelText("Trạng thái delivery"), "");
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { console: true, merchantId: "merchant" },
      "",
      "WEBHOOK",
      undefined,
      expect.any(AbortSignal),
    ),
  );
});
it("ignores unknown URL filter params and console-only channel in business mode", async () => {
  const list = vi
    .spyOn(deliveryApi, "list")
    .mockResolvedValue({ items: [], nextCursor: null });
  setup(false, "/business/webhook-deliveries?status=INVALID&channel=IN_APP");
  expect(await screen.findByText("Chưa có delivery phù hợp.")).toBeVisible();
  expect(screen.getByLabelText("Trạng thái delivery")).toHaveValue("");
  expect(list).toHaveBeenCalledWith(
    { console: false, merchantId: "merchant" },
    "",
    "",
    undefined,
    expect.any(AbortSignal),
  );
});
