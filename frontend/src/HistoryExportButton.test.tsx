import { afterEach, it, expect, vi } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { HistoryExportButton } from "./HistoryExportButton";
import { exportApi } from "./export";
import { ApiError } from "./api";
import { makeQueryClient } from "./session";
function setup() {
  const client = makeQueryClient();
  client.setQueryData(["session"], { userId: "actor" });
  render(
    <QueryClientProvider client={client}>
      <HistoryExportButton
        actor="actor"
        path="/history/export.csv"
        filter={{ status: "FAILED" }}
      />
    </QueryClientProvider>,
  );
  return client;
}
afterEach(() => vi.restoreAllMocks());
it("export limit error is shown without downloading an error document", async () => {
  const call = vi
    .spyOn(exportApi, "download")
    .mockRejectedValue(
      new ApiError(422, "EXPORT_LIMIT_EXCEEDED", "Thu hẹp bộ lọc."),
    );
  setup();
  await userEvent.click(screen.getByRole("button", { name: "Xuất CSV" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Thu hẹp bộ lọc.");
  expect(call.mock.calls[0][0]).toBe("/history/export.csv?status=FAILED");
});
it("button exists for an empty filtered list and does not invent a PDF export", () => {
  setup();
  expect(screen.getByRole("button", { name: "Xuất CSV" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: /PDF/ })).not.toBeInTheDocument();
});

it("late response after actor replacement cannot start a download", async () => {
  let finish!: (file: import("./export").CsvFile) => void;
  vi.spyOn(exportApi, "download").mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const objectUrl = vi.fn();
  const OriginalURL = URL;
  vi.stubGlobal(
    "URL",
    class extends OriginalURL {
      static createObjectURL = objectUrl;
      static revokeObjectURL = vi.fn();
    },
  );
  try {
    const client = setup();
    await userEvent.click(screen.getByRole("button", { name: "Xuất CSV" }));
    client.setQueryData(["session"], { userId: "other-actor" });
    await act(async () =>
      finish({ filename: "nexapay-personal.csv", blob: new Blob(["data"]) }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Xuất CSV" })).toBeEnabled(),
    );
    expect(objectUrl).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
