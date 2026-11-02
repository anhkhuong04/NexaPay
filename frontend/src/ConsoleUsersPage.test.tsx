import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, Outlet } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { ConsoleUsersPage } from "./ConsoleUsersPage";
import { consoleApi } from "./console";
import { makeQueryClient } from "./session";
import { theme } from "./theme";
const actor = {
  userId: "operator",
  roles: ["INDIVIDUAL", "ADMIN"],
  authenticatedAt: "",
  absoluteExpiresAt: "",
};
const subject = {
  id: "user",
  displayName: "Demo user",
  status: "ACTIVE",
  createdAt: "2026-11-02T00:00:00Z",
  wallets: [
    {
      id: "wallet",
      merchantId: null,
      currency: "VND" as const,
      status: "ACTIVE" as const,
      availableBalance: "100000",
    },
  ],
};
function setup(path = "/console/users/user") {
  // JSDOM has no layout. Tabster rejects every focus target when body geometry
  // is zero or offsetParent is null; model only visible layout for these tests.
  vi.spyOn(document.body, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1024, 768),
  );
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(
    function (this: HTMLElement) {
      function hidden(node: HTMLElement | null): boolean {
        return (
          !!node &&
          (node.hidden ||
            getComputedStyle(node).display === "none" ||
            hidden(node.parentElement))
        );
      }
      if (hidden(this)) return null;
      return this.parentElement;
    },
  );

  const client = makeQueryClient();
  render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Outlet context={actor} />}>
              <Route path="/console/users/:id" element={<ConsoleUsersPage />} />
              <Route path="/console/users" element={<ConsoleUsersPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
  return client;
}
afterEach(() => vi.restoreAllMocks());
it("requires a reason and keeps authoritative wallet status when lock fails", async () => {
  vi.spyOn(consoleApi, "user").mockResolvedValue(subject);
  vi.spyOn(consoleApi, "change").mockRejectedValue(new Error("unavailable"));
  setup();
  await userEvent.click(await screen.findByRole("button", { name: "Khóa ví" }));
  const confirm = await screen.findByRole("button", { name: "Xác nhận" });
  expect(confirm).toBeDisabled();
  await userEvent.type(screen.getByLabelText(/^Lý do/), "Investigation");
  await userEvent.click(confirm);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getAllByText("ACTIVE", { exact: true })).toHaveLength(2);
});
it("shows an empty bounded user search without a balance editor", async () => {
  vi.spyOn(consoleApi, "users").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  setup("/console/users");
  await waitFor(() =>
    expect(screen.getByText("Không tìm thấy người dùng.")).toBeVisible(),
  );
  expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
});
