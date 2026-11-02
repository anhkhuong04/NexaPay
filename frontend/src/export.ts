import { ApiError } from "./api";
export interface CsvFile {
  filename: string;
  blob: Blob;
}
export const exportApi = {
  async download(path: string, signal: AbortSignal): Promise<CsvFile> {
    const response = await fetch(`/api/v1${path}`, {
      credentials: "same-origin",
      headers: { Accept: "text/csv" },
      signal,
    });
    if (!response.ok) {
      const raw: unknown = await response.json().catch(() => null);
      const body = (raw !== null && typeof raw === "object" ? raw : {}) as {
        code?: string;
        message?: string;
        correlationId?: string;
      };
      throw new ApiError(
        response.status,
        body.code ?? "EXPORT_FAILED",
        body.message ?? "Chưa thể xuất CSV. Vui lòng thử lại.",
        body.correlationId,
      );
    }
    if (
      !response.headers
        .get("Content-Type")
        ?.toLowerCase()
        .startsWith("text/csv")
    )
      throw new ApiError(
        0,
        "INVALID_EXPORT",
        "Phản hồi không phải CSV hợp lệ.",
      );
    const name = response.headers
      .get("Content-Disposition")
      ?.match(/filename="(nexapay-(?:personal|payments|refunds)\.csv)"/)?.[1];
    if (!name)
      throw new ApiError(0, "INVALID_EXPORT", "Tên tệp xuất không hợp lệ.");
    return { filename: name, blob: await response.blob() };
  },
};
export function saveCsv(file: CsvFile) {
  const url = URL.createObjectURL(file.blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = file.filename;
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
