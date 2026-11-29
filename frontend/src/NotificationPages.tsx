import { useState } from "react";
import { Button, Checkbox } from "@fluentui/react-components";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useLocation, useOutletContext } from "react-router-dom";
import { type Session, errorMessage } from "./api";
import { notificationApi, type NotificationScope } from "./notification";
import { FetchError, Loading, Notice } from "./components";
import { formatMoney } from "./validation";

export function NotificationBadge({
  session,
  business,
}: {
  session: Session;
  business: boolean;
}) {
  const scope: NotificationScope = business
    ? { workspace: "BUSINESS", merchantId: session.merchantId }
    : { workspace: "PERSONAL" };
  const count = useQuery({
    queryKey: [
      "notification-count",
      session.userId,
      scope.workspace,
      scope.merchantId ?? "",
    ],
    queryFn: ({ signal }) => notificationApi.count(scope, signal),
    enabled: !business || !!scope.merchantId,
    refetchInterval: 15000,
  });
  return (
    <Link
      className="text-link"
      to={business ? "/business/notifications" : "/app/notifications"}
      aria-label={
        count.data ? `Thông báo, ${count.data.count} chưa đọc` : "Thông báo"
      }
    >
      Thông báo{count.data ? ` (${count.data.count})` : ""}
    </Link>
  );
}
export function NotificationPage() {
  const session = useOutletContext<Session>();
  const business = useLocation().pathname.startsWith("/business");
  return (
    <NotificationInbox
      key={`${session.userId}:${business}:${session.merchantId ?? ""}`}
      session={session}
      business={business}
    />
  );
}
function NotificationInbox({
  session,
  business,
}: {
  session: Session;
  business: boolean;
}) {
  const client = useQueryClient();
  const [unread, setUnread] = useState(false);
  const scope: NotificationScope = business
    ? { workspace: "BUSINESS", merchantId: session.merchantId }
    : { workspace: "PERSONAL" };
  const prefix = [
    "notifications",
    session.userId,
    scope.workspace,
    scope.merchantId ?? "",
  ];
  const list = useInfiniteQuery({
    queryKey: [...prefix, unread],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      notificationApi.list(scope, pageParam, unread, signal),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !business || !!scope.merchantId,
    refetchInterval: 15000,
  });
  const read = useMutation({
    mutationFn: notificationApi.read,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: prefix });
      void client.invalidateQueries({
        queryKey: [
          "notification-count",
          session.userId,
          scope.workspace,
          scope.merchantId ?? "",
        ],
      });
    },
  });
  const labels: Record<string, string> = {
    "funding.succeeded": "Đã nhận tiền demo",
    "transfer.succeeded": "Chuyển tiền thành công",
    "payment.succeeded": "Thanh toán thành công",
    "refund.succeeded": "Hoàn tiền thành công",
    "deposit.succeeded": "Nạp tiền ngân hàng mô phỏng thành công",
    "deposit.failed": "Nạp tiền ngân hàng mô phỏng thất bại",
    "withdrawal.succeeded": "Rút tiền ngân hàng mô phỏng thành công",
    "withdrawal.failed": "Rút tiền ngân hàng mô phỏng thất bại (đã hoàn hold)",
    "mockbank.needs_review": "Giao dịch ngân hàng mô phỏng cần đối soát",
  };
  if (business && !session.merchantId)
    return <Notice error>Bạn chưa có không gian doanh nghiệp.</Notice>;
  return (
    <div className="notification-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            {business ? "DOANH NGHIỆP" : "VÍ CÁ NHÂN"}
          </span>
          <h1>Thông báo</h1>
          <p>
            Cập nhật giao dịch của bạn. Trạng thái và số dư hiện tại nằm trong
            chi tiết giao dịch.
          </p>
        </div>
      </div>
      <section className="card" aria-label="Hộp thông báo">
        <Checkbox
          label="Chỉ xem chưa đọc"
          checked={unread}
          onChange={(_, data) => setUnread(data.checked === true)}
        />
        {read.isError && <Notice error>{errorMessage(read.error)}</Notice>}
        {list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <FetchError error={list.error} retry={() => void list.refetch()} />
        ) : list.data.pages.every((page) => page.items.length === 0) ? (
          <p>Chưa có thông báo.</p>
        ) : (
          <ul className="notification-list">
            {list.data.pages
              .flatMap((page) => page.items)
              .map((item) => (
                <li key={item.id}>
                  <article>
                    <h2>{labels[item.type] ?? "Cập nhật giao dịch"}</h2>
                    <p>
                      {formatMoney(item.amount)} ·{" "}
                      <time dateTime={item.occurredAt}>
                        {new Date(item.occurredAt).toLocaleString("vi-VN", {
                          timeZone: "UTC",
                        })}{" "}
                        UTC
                      </time>
                    </p>
                    <p>{item.readAt ? "Đã đọc" : "Chưa đọc"}</p>
                    <div className="notification-actions">
                      <Link to={item.link}>Xem giao dịch</Link>
                      {!item.readAt && (
                        <Button
                          disabled={read.isPending}
                          onClick={() => read.mutate(item.id)}
                        >
                          Đánh dấu đã đọc
                        </Button>
                      )}
                    </div>
                  </article>
                </li>
              ))}
          </ul>
        )}
        {list.hasNextPage && (
          <Button
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Thêm thông báo
          </Button>
        )}
      </section>
    </div>
  );
}
