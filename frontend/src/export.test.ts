import { afterEach, it, expect, vi } from "vitest";
import { exportApi, saveCsv } from "./export";
import { ApiError } from "./api";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("invalid JSON error body remains an API error instead of becoming a file", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response("null", {
        status: 422,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
  await expect(
    exportApi.download("/history/export.csv", new AbortController().signal),
  ).rejects.toBeInstanceOf(ApiError);
});
it("only a CSV response with safe server filename becomes a Blob", async () => {
  const fetch = vi.fn().mockResolvedValue(
    new Response('"amount"\r\n"10000"\r\n', {
      headers: {
        "Content-Type": "text/csv; charset=UTF-8",
        "Content-Disposition": 'attachment; filename="nexapay-personal.csv"',
      },
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const result = await exportApi.download("/history/export.csv", signal);
  expect(result.filename).toBe("nexapay-personal.csv");
  expect(await result.blob.text()).toContain("10000");
  expect(fetch.mock.calls[0][1]).toMatchObject({
    credentials: "same-origin",
    signal,
  });
});
it("an unexpected successful JSON response is rejected", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response("{}", { headers: { "Content-Type": "application/json" } }),
      ),
  );
  await expect(
    exportApi.download("/history/export.csv", new AbortController().signal),
  ).rejects.toMatchObject({ code: "INVALID_EXPORT" });
});
it("temporary download link and object URL are released", () => {
  const create = vi.fn().mockReturnValue("blob:csv-test"),
    revoke = vi.fn();
  const OriginalURL = URL;
  vi.stubGlobal(
    "URL",
    class extends OriginalURL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("nexapay-personal.csv");
      expect(this.href).toBe("blob:csv-test");
    });
  saveCsv({ filename: "nexapay-personal.csv", blob: new Blob(["data"]) });
  expect(click).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledWith("blob:csv-test");
  expect(document.querySelector("a[download]")).toBeNull();
});
