import { afterEach, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
function setup(consoleMode: boolean) {
  const path = consoleMode
    ? "/console/deliveries/:id"
    : "/business/webhook-deliveries/:id";
  render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={makeQueryClient()}>
        <MemoryRouter
          initialEntries={[
            consoleMode
              ? "/console/deliveries/delivery"
              : "/business/webhook-deliveries/delivery",
          ]}
        >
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
              <Route path={path} element={<DeliveryPage />} />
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
