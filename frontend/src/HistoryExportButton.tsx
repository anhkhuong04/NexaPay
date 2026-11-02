import { useEffect, useRef } from "react";
import { Button } from "@fluentui/react-components";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type Session, errorMessage } from "./api";
import { exportApi, saveCsv } from "./export";
import { Notice } from "./components";
export function HistoryExportButton({
  actor,
  path,
  filter,
}: {
  actor: string;
  path: string;
  filter: Record<string, string>;
}) {
  const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => !!v));
  return (
    <ExportButton
      key={`${actor}:${path}:${q}`}
      actor={actor}
      path={`${path}${q.size ? `?${q}` : ""}`}
    />
  );
}
function ExportButton({ actor, path }: { actor: string; path: string }) {
  const client = useQueryClient();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const download = useMutation({
    mutationFn: (signal: AbortSignal) => exportApi.download(path, signal),
    onSuccess: (file, signal) => {
      if (
        !signal.aborted &&
        client.getQueryData<Session | null>(["session"])?.userId === actor
      )
        saveCsv(file);
    },
  });
  return (
    <div>
      <Button
        disabled={download.isPending}
        onClick={() => {
          controller.current = new AbortController();
          download.mutate(controller.current.signal);
        }}
      >
        {download.isPending ? "Đang xuất…" : "Xuất CSV"}
      </Button>
      {download.isError &&
        !(
          download.error instanceof DOMException &&
          download.error.name === "AbortError"
        ) && <Notice error>{errorMessage(download.error)}</Notice>}
      <p>
        Tối đa 10.000 giao dịch theo bộ lọc đang áp dụng. Thời gian trong CSV
        theo UTC.
      </p>
    </div>
  );
}
