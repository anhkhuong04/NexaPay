import { useRef, useState } from "react";
import {
  Button,
  Select,
  Field,
  Input,
  Dialog,
  DialogTrigger,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
} from "@fluentui/react-components";
import {
  useInfiniteQuery,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Link,
  useLocation,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { type Session, errorMessage } from "./api";
import { deliveryApi, type Delivery, type DeliveryScope } from "./delivery";
import { FetchError, Loading, Notice } from "./components";
import { formatMoney } from "./validation";

const DELIVERY_STATUSES = [
  "READY",
  "LEASED",
  "RETRY",
  "DELIVERED",
  "COMPLETED",
  "FAILED",
] as const;
const DELIVERY_CHANNELS = ["IN_APP", "WEBHOOK"] as const;

export function DeliveryPage() {
  const session = useOutletContext<Session>();
  const consoleMode = useLocation().pathname.startsWith("/console");
  const { id } = useParams();
  if (!consoleMode && !session.merchantId)
    return <p>Hãy tạo doanh nghiệp để xem delivery.</p>;
  return (
    <DeliveryView
      key={`${session.userId}:${consoleMode}:${session.merchantId}:${id ?? "list"}`}
      actor={session.userId}
      scope={{ console: consoleMode, merchantId: session.merchantId }}
      id={id}
    />
  );
}
function DeliveryView({
  actor,
  scope,
  id,
}: {
  actor: string;
  scope: DeliveryScope;
  id?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [params, setParams] = useSearchParams();
  const rawStatus = params.get("status") ?? "";
  const status = (DELIVERY_STATUSES as readonly string[]).includes(rawStatus)
    ? rawStatus
    : "";
  const rawChannel = params.get("channel") ?? "";
  const channel =
    scope.console &&
    (DELIVERY_CHANNELS as readonly string[]).includes(rawChannel)
      ? rawChannel
      : "";
  function updateFilter(nextStatus: string, nextChannel: string) {
    const next = new URLSearchParams(params);
    if (nextStatus) next.set("status", nextStatus);
    else next.delete("status");
    if (scope.console && nextChannel) next.set("channel", nextChannel);
    else next.delete("channel");
    setParams(next);
  }
  const key = scope.console
    ? ["console", actor, "deliveries"]
    : ["deliveries", actor, "BUSINESS", scope.merchantId];
  const base = scope.console
    ? "/console/deliveries"
    : "/business/webhook-deliveries";
  const list = useInfiniteQuery({
    queryKey: [...key, status, channel],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      deliveryApi.list(scope, status, channel, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    enabled: !id,
    refetchInterval: 15000,
  });
  const detail = useQuery({
    queryKey: [...key, id],
    queryFn: ({ signal }) => deliveryApi.detail(scope, id!, signal),
    enabled: !!id,
    refetchInterval: 15000,
  });
  const attempts = useInfiniteQuery({
    queryKey: [...key, id, "attempts"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      deliveryApi.attempts(scope, id!, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    enabled: !!id,
    refetchInterval: 15000,
  });
  return (
    <div>
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            {scope.console ? "CONSOLE" : "DOANH NGHIỆP"}
          </span>
          <h1 ref={heading} tabIndex={-1}>
            {id ? "Chi tiết delivery" : "Theo dõi delivery"}
          </h1>
          <p>Trạng thái gửi thông báo độc lập với kết quả giao dịch.</p>
        </div>
        {id && <Link to={base}>Danh sách delivery</Link>}
      </div>
      {id ? (
        <>
          {detail.isPending ? (
            <Loading />
          ) : detail.isError ? (
            <FetchError
              error={detail.error}
              retry={() => void detail.refetch()}
            />
          ) : (
            <section className="card">
              <h2>{detail.data.eventType}</h2>
              <p>
                Mã delivery: <code>{detail.data.id}</code>
              </p>
              <p>
                Event: <code>{detail.data.eventId}</code> · version{" "}
                {detail.data.aggregateVersion}
              </p>
              <p>
                Kênh: {detail.data.channel} · Trạng thái:{" "}
                <strong>{detail.data.status}</strong>
              </p>
              <p>
                Chu kỳ {detail.data.cycle} · {detail.data.attempts}/8 lần gửi
              </p>
              <p>{formatMoney(detail.data.amount)}</p>
              {detail.data.errorCode && <p>{detail.data.errorCode}</p>}
              {detail.data.status === "FAILED" && (
                <Notice>
                  Giao dịch đã được ghi nhận. Gửi thông báo chưa hoàn tất.
                </Notice>
              )}
              {detail.data.eventType.startsWith("payment.") ||
              detail.data.eventType.startsWith("refund.") ? (
                <p>
                  <Link
                    to={
                      scope.console
                        ? `/console/transactions/PAYMENT/${detail.data.aggregateId}`
                        : `/business/payments/${detail.data.aggregateId}/refund`
                    }
                  >
                    Xem payment
                  </Link>
                </p>
              ) : null}
              {scope.console && (
                <RetryDelivery
                  actor={actor}
                  delivery={detail.data}
                  focusAfter={() => heading.current?.focus()}
                />
              )}
            </section>
          )}
          <section className="card">
            <h2>Lịch sử gửi</h2>
            {attempts.isPending ? (
              <Loading />
            ) : attempts.isError ? (
              <FetchError
                error={attempts.error}
                retry={() => void attempts.refetch()}
              />
            ) : (
              <>
                <ol className="notification-list">
                  {attempts.data.pages
                    .flatMap((p) => p.items)
                    .map((a) => (
                      <li key={`${a.cycle}:${a.attempt}`}>
                        <strong>
                          Chu kỳ {a.cycle} · Lần {a.attempt}: {a.outcome}
                        </strong>
                        <p>
                          <time dateTime={a.startedAt}>{a.startedAt}</time>
                          {a.finishedAt
                            ? ` → ${a.finishedAt}`
                            : " · Chưa quan sát kết quả"}
                        </p>
                        <p>
                          {a.errorCode}
                          {a.httpStatus ? ` · HTTP ${a.httpStatus}` : ""}
                        </p>
                      </li>
                    ))}
                </ol>
                {attempts.data.pages.every((p) => !p.items.length) && (
                  <p>Chưa có lần gửi.</p>
                )}
                {attempts.hasNextPage && (
                  <Button
                    disabled={attempts.isFetchingNextPage}
                    onClick={() => void attempts.fetchNextPage()}
                  >
                    Thêm lần gửi
                  </Button>
                )}
              </>
            )}
          </section>
        </>
      ) : (
        <section className="card">
          <div className="console-filters">
            <Field label="Trạng thái delivery">
              <Select
                value={status}
                onChange={(_, d) => updateFilter(d.value, channel)}
              >
                <option value="">Tất cả</option>
                {DELIVERY_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </Field>
            {scope.console && (
              <Field label="Kênh">
                <Select
                  value={channel}
                  onChange={(_, d) => updateFilter(status, d.value)}
                >
                  <option value="">Tất cả</option>
                  {DELIVERY_CHANNELS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <FetchError error={list.error} retry={() => void list.refetch()} />
          ) : (
            <>
              {list.data.pages.every((p) => !p.items.length) ? (
                <p>Chưa có delivery phù hợp.</p>
              ) : (
                <ul className="notification-list">
                  {list.data.pages
                    .flatMap((p) => p.items)
                    .map((d) => (
                      <li key={d.id}>
                        <h2>
                          <Link to={`${base}/${d.id}`}>
                            {d.eventType} · {d.channel}
                          </Link>
                        </h2>
                        <p>
                          {d.status} · Chu kỳ {d.cycle} · {d.attempts}/8
                        </p>
                        <p>
                          <code>{d.id}</code>
                        </p>
                        <time dateTime={d.occurredAt}>{d.occurredAt}</time>
                      </li>
                    ))}
                </ul>
              )}
              {list.hasNextPage && (
                <Button
                  disabled={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                >
                  Thêm delivery
                </Button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
function RetryDelivery({
  actor,
  delivery,
  focusAfter,
}: {
  actor: string;
  delivery: Delivery;
  focusAfter: () => void;
}) {
  const client = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const [reviewCycle, setReviewCycle] = useState<number | null>(null);
  const open = reviewCycle === delivery.cycle && delivery.status === "FAILED";
  const [reason, setReason] = useState("");
  const retry = useMutation({
    mutationFn: (why: string) => deliveryApi.retry(delivery.id, why),
    onSuccess: () => {
      setReviewCycle(null);
      void client.invalidateQueries({
        queryKey: ["console", actor, "deliveries"],
      });
    },
    onError: () => {
      void client.invalidateQueries({
        queryKey: ["console", actor, "deliveries"],
      });
    },
  });
  return (
    <Dialog
      open={open}
      surfaceMotion={{
        onMotionFinish: (_, d) => {
          if (d.direction === "exit" && !open) {
            if (delivery.status === "FAILED" && trigger.current?.isConnected)
              trigger.current.focus();
            else focusAfter();
          }
        },
      }}
      onOpenChange={(_, d) => {
        if (retry.isPending) return;
        setReviewCycle(d.open ? delivery.cycle : null);
        if (d.open) {
          setReason("");
          retry.reset();
        }
      }}
    >
      <DialogTrigger disableButtonEnhancement>
        <Button
          ref={trigger}
          disabled={delivery.status !== "FAILED"}
          style={delivery.status !== "FAILED" ? { display: "none" } : undefined}
        >
          Gửi lại delivery
        </Button>
      </DialogTrigger>
      <DialogSurface>
        <DialogBody>
          <DialogTitle>Xác nhận gửi lại thông báo</DialogTitle>
          <DialogContent>
            <p>
              Giữ nguyên event và lịch sử gửi; mở chu kỳ mới khi delivery vẫn
              FAILED.
            </p>
            <Field label="Lý do" required>
              <Input
                autoFocus
                value={reason}
                disabled={retry.isPending}
                onChange={(_, d) => setReason(d.value)}
                maxLength={500}
              />
            </Field>
            {retry.isError && (
              <Notice error>
                {errorMessage(retry.error)} Tải lại delivery để kiểm tra chu kỳ
                đã được ghi nhận trước khi thử tiếp.
              </Notice>
            )}
          </DialogContent>
          <DialogActions>
            <DialogTrigger action="close" disableButtonEnhancement>
              <Button disabled={retry.isPending}>Hủy</Button>
            </DialogTrigger>
            <Button
              appearance="primary"
              disabled={!reason.trim() || retry.isPending}
              onClick={() => retry.mutate(reason)}
            >
              {retry.isPending ? "Đang xử lý…" : "Xác nhận"}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
