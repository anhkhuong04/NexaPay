import { Button } from "@fluentui/react-components";
import { useQuery } from "@tanstack/react-query";
import { Link, useOutletContext } from "react-router-dom";
import { request, type Session } from "./api";
import { FetchError, Loading } from "./components";

interface Snapshot {
  observedAt: string;
  totalFindings: number;
  findings: { check: string; resourceId: string }[];
  oldestPendingSeconds: number;
  needsReview: number;
  failedWebhooks: number;
}

export function ConsoleReconciliationPage() {
  const session = useOutletContext<Session>();
  const snapshot = useQuery({
    queryKey: ["console-reconciliation", session.userId],
    queryFn: ({ signal }) =>
      request<Snapshot>("/console/reconciliation", { signal }),
    refetchOnWindowFocus: false,
  });
  const data = snapshot.data;
  return (
    <section className="card">
      <h1>Đối soát sổ cái</h1>
      <Button
        disabled={snapshot.isFetching}
        onClick={() => void snapshot.refetch()}
      >
        Làm mới
      </Button>
      {snapshot.isPending && <Loading />}
      {snapshot.isError && (
        <FetchError
          error={snapshot.error}
          retry={() => void snapshot.refetch()}
        />
      )}
      {data && (
        <>
          <p role="status">
            {data.totalFindings > 0
              ? `Cần kiểm tra ${data.totalFindings} phát hiện`
              : "Không phát hiện sai lệch"}
            {" · "}
            {new Date(data.observedAt).toLocaleString("vi-VN")}
          </p>
          <ul>
            <li>
              Lệnh chờ lâu nhất: {data.oldestPendingSeconds} giây ·{" "}
              <Link to="/console/mock-bank">
                {data.needsReview} lệnh cần đối soát
              </Link>
            </li>
            <li>
              <Link to="/console/deliveries?status=FAILED&channel=WEBHOOK">
                {data.failedWebhooks} webhook giao thất bại
              </Link>
            </li>
          </ul>
          {data.totalFindings > data.findings.length && (
            <p>Hiển thị {data.findings.length} phát hiện đầu tiên.</p>
          )}
          {data.findings.length > 0 && (
            <ul aria-label="Phát hiện đối soát">
              {data.findings.map((item) => (
                <li key={item.check + item.resourceId}>
                  <code>{item.check}</code>
                  {" · "}
                  {item.check === "mock_bank_overdue_pending" ? (
                    <Link to={"/console/mock-bank/" + item.resourceId}>
                      {item.resourceId}
                    </Link>
                  ) : (
                    <span>{item.resourceId}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
