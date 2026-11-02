import { afterEach, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, Outlet } from "react-router-dom";
import { FluentProvider } from "@fluentui/react-components";
import { ConsoleLayout } from "./ConsoleLayout";
import { consoleApi } from "./console";
import { makeQueryClient } from "./session";
import { theme } from "./theme";
import { ApiError } from "./api";
const session = {
  userId: "operator",
  roles: ["ADMIN"],
  authenticatedAt: "",
  absoluteExpiresAt: "",
};
function setup() {
  const client = makeQueryClient();
  client.setQueryData(["console", "operator", "secret"], { secret: "old" });
  render(
    <FluentProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/console"]}>
          <Routes>
            <Route element={<Outlet context={session} />}>
              <Route path="/console" element={<ConsoleLayout />}>
                <Route index element={<input aria-label="Lý do đang nhập" />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </FluentProvider>,
  );
  return client;
}
afterEach(() => vi.restoreAllMocks());
it("background permission refresh preserves an in-progress reason", async () => {
  const access = vi
    .spyOn(consoleApi, "access")
    .mockResolvedValue({ authorized: true });
  const client = setup();
  await userEvent.type(
    await screen.findByLabelText("Lý do đang nhập"),
    "Investigation draft",
  );
  let finish!: (value: { authorized: boolean }) => void;
  access.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  try {
    await act(async () => {
      void client.refetchQueries({ queryKey: ["console-access"] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByLabelText("Lý do đang nhập")).toHaveValue(
      "Investigation draft",
    );
  } finally {
    await act(async () => {
      finish({ authorized: true });
    });
  }
});
it("revoked permission removes privileged data even with cached ADMIN role", async () => {
  vi.spyOn(consoleApi, "access").mockRejectedValue(
    new ApiError(403, "ADMIN_REQUIRED", "Quyền đã bị thu hồi"),
  );
  const client = setup();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Quyền đã bị thu hồi",
  );
  expect(screen.queryByLabelText("Lý do đang nhập")).not.toBeInTheDocument();
  expect(
    client.getQueryData(["console", "operator", "secret"]),
  ).toBeUndefined();
});
