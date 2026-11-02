import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, Outlet } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { NotificationPage } from "./NotificationPages";
import { notificationApi } from "./notification";
import { makeQueryClient } from "./session";
import { theme } from "./theme";
const actor = {
  userId: "11111111-1111-4111-8111-111111111111",
  roles: ["INDIVIDUAL"],
  authenticatedAt: "",
  absoluteExpiresAt: "",
};
const item = {
  id: "item",
  eventId: "event",
  type: "funding.succeeded",
  occurredAt: "2026-11-02T00:00:00Z",
  readAt: null,
  amount: "100000",
  currency: "VND",
  link: "/app/transactions/DEMO_FUNDING/id",
};
function setup() {
  const client = makeQueryClient();
  render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/app/notifications"]}>
          <Routes>
            <Route element={<Outlet context={actor} />}>
              <Route path="/app/notifications" element={<NotificationPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
  return client;
}
afterEach(() => vi.restoreAllMocks());
it("shows empty inbox without inventing money events", async () => {
  vi.spyOn(notificationApi, "list").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  setup();
  expect(await screen.findByText("Chưa có thông báo.")).toBeVisible();
});
it("failed mark-read preserves unread and offers a retry", async () => {
  vi.spyOn(notificationApi, "list").mockResolvedValue({
    items: [item],
    nextCursor: null,
  });
  vi.spyOn(notificationApi, "read").mockRejectedValue(
    new Error("read unavailable"),
  );
  setup();
  await userEvent.click(
    await screen.findByRole("button", { name: "Đánh dấu đã đọc" }),
  );
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText("Chưa đọc")).toBeVisible();
  expect(screen.getByRole("link", { name: "Xem giao dịch" })).toHaveAttribute(
    "href",
    item.link,
  );
});
