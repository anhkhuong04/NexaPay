import { useState, type FormEvent } from "react";
import { Button, Field, Input, Select } from "@fluentui/react-components";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Link,
  useLocation,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router-dom";
import type { Session } from "./api";
import {
  investigationApi,
  type InvestigationTransaction,
} from "./investigation";
import { FetchError, Loading } from "./components";
import { formatMoney } from "./validation";
type Area = "overview" | "audit" | "transactions";
export function ConsoleInvestigationPage() {
  const session = useOutletContext<Session>();
  const location = useLocation();
  const area: Area = location.pathname.startsWith("/console/audit")
    ? "audit"
    : location.pathname.startsWith("/console/overview")
      ? "overview"
      : "transactions";
  const { type, id } = useParams();
  return (
    <InvestigationView
      key={`${session.userId}:${location.pathname}:${location.search}`}
      actor={session.userId}
      area={area}
      type={type}
      id={id}
    />
  );
}
function InvestigationView({
  actor,
  area,
  type,
  id,
}: {
  actor: string;
  area: Area;
  type?: string;
  id?: string;
}) {
  const [params, setParams] = useSearchParams();
  const filter = Object.fromEntries(params);
  const [draft, setDraft] = useState<Record<string, string>>(filter);
  const list = useInfiniteQuery({
    queryKey: ["console", actor, "transactions", filter],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      investigationApi.list(filter, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    enabled: area === "transactions" && !id,
  });
  const detail = useQuery({
    queryKey: ["console", actor, "transaction", type, id],
    queryFn: ({ signal }) => investigationApi.detail(type!, id!, signal),
    enabled: !!id,
  });
  const audit = useInfiniteQuery({
    queryKey: ["console", actor, "audit", filter],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      investigationApi.audit(filter, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    enabled: area === "audit",
  });
  const overview = useQuery({
    queryKey: ["console", actor, "overview", filter],
    queryFn: ({ signal }) => investigationApi.overview(filter, signal),
    enabled: area === "overview",
  });
  const heading = id
    ? "Điều tra giao dịch"
    : area === "audit"
      ? "Nhật ký audit"
      : area === "overview"
        ? "Tổng quan vận hành"
        : "Tra cứu giao dịch";
  function submit(e: FormEvent) {
    e.preventDefault();
    setParams(
      Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim())),
    );
  }
  function field(name: string, label: string, options?: string[]) {
    return (
      <Field key={name} label={label}>
        {options ? (
          <Select
            value={draft[name] ?? ""}
            onChange={(_, d) => setDraft({ ...draft, [name]: d.value })}
          >
            <option value="">Tất cả</option>
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </Select>
        ) : (
          <Input
            value={draft[name] ?? ""}
            onChange={(_, d) => setDraft({ ...draft, [name]: d.value })}
            maxLength={64}
            placeholder={
              name === "from" || name === "to"
                ? "2026-11-03T00:00:00Z"
                : undefined
            }
          />
        )}
      </Field>
    );
  }
  return (
    <div>
      <div className="page-heading">
        <div>
          <span className="eyebrow">CONSOLE</span>
          <h1>{heading}</h1>
          <p>Dữ liệu được lưu thực tế; thao tác tra cứu có audit.</p>
        </div>
        {id && <Link to="/console/transactions">Danh sách giao dịch</Link>}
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
            <>
              <section className="card">
                <TransactionFacts item={detail.data.transaction} />
                <p>
                  <Link
                    to={`/console/users/${detail.data.transaction.actorId}`}
                  >
                    Xem người thực hiện
                  </Link>
                </p>
                <p>
                  <Link
                    to={`/console/audit?resourceId=${detail.data.transaction.operationId}`}
                  >
                    Audit của operation
                  </Link>
                </p>
                {detail.data.transaction.paymentId && (
                  <p>
                    <Link
                      to={`/console/audit?resourceId=${detail.data.transaction.paymentId}`}
                    >
                      Audit của payment
                    </Link>
                  </p>
                )}
              </section>
              <section className="card">
                <h2>Journal chỉ đọc</h2>
                {detail.data.entries.length ? (
                  <ul className="notification-list">
                    {detail.data.entries.map((e) => (
                      <li key={e.accountId}>
                        <p>
                          {e.accountType} ·{" "}
                          {e.amount.startsWith("-")
                            ? `−${formatMoney(e.amount.slice(1))}`
                            : formatMoney(e.amount)}
                        </p>
                        <Link
                          to={`/console/transactions?accountId=${e.accountId}`}
                        >
                          <code>{e.accountId}</code>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Không có journal cho kết quả này.</p>
                )}
              </section>
              <section className="card">
                <h2>Business events</h2>
                {detail.data.events.length ? (
                  <ul className="notification-list">
                    {detail.data.events.map((e) => (
                      <li key={e.id}>
                        <p>
                          {e.type} · version {e.version}
                        </p>
                        <code>{e.id}</code>
                        <p>
                          <time dateTime={e.occurredAt}>{e.occurredAt}</time>
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Không có event thành công cho kết quả này.</p>
                )}
                <Link to="/console/deliveries">Theo dõi delivery</Link>
                <p>Delivery FAILED không thay đổi kết quả tiền đã ghi nhận.</p>
              </section>
            </>
          )}
        </>
      ) : (
        <>
          <section className="card">
            <form className="console-filters" onSubmit={submit}>
              {area === "transactions" ? (
                <>
                  {field("operationType", "Loại giao dịch", [
                    "FUNDING",
                    "TRANSFER",
                    "PAYMENT",
                    "REFUND",
                  ])}
                  {field("status", "Kết quả", ["SUCCEEDED", "FAILED"])}
                  {field(
                    "transactionId",
                    "Operation / command / payment / journal ID",
                  )}
                  {field("accountId", "Ledger account ID")}
                </>
              ) : area === "audit" ? (
                <>
                  {field("actorId", "Actor ID")}
                  {field("action", "Action")}
                  {field("resourceId", "Resource ID")}
                </>
              ) : null}
              {field("from", "Từ (UTC ISO, bao gồm)")}
              {field("to", "Đến (UTC ISO, không bao gồm)")}
              <Button type="submit" appearance="primary">
                Áp dụng bộ lọc
              </Button>
              <Button
                onClick={() => {
                  setDraft({});
                  setParams({});
                }}
              >
                Xóa bộ lọc
              </Button>
            </form>
          </section>
          {area === "overview" ? (
            <section className="card">
              {overview.isPending ? (
                <Loading />
              ) : overview.isError ? (
                <FetchError
                  error={overview.error}
                  retry={() => void overview.refetch()}
                />
              ) : (
                <>
                  <h2>Thống kê trong khoảng UTC</h2>
                  <p>
                    {overview.data.from} → {overview.data.to}
                  </p>
                  <dl className="summary-list">
                    <dt>Người dùng được tạo</dt>
                    <dd>{overview.data.users}</dd>
                    <dt>Ví được tạo</dt>
                    <dd>{overview.data.wallets}</dd>
                    <dt>Ví đang ACTIVE / LOCKED trong nhóm trên</dt>
                    <dd>
                      {overview.data.activeWallets} /{" "}
                      {overview.data.lockedWallets}
                    </dd>
                    <dt>Money command SUCCEEDED / FAILED</dt>
                    <dd>
                      {overview.data.moneySucceeded} /{" "}
                      {overview.data.moneyFailed}
                    </dd>
                    <dt>Delivery đang chờ / FAILED (toàn hệ thống hiện tại)</dt>
                    <dd>
                      {overview.data.deliveryBacklog} /{" "}
                      {overview.data.deliveryFailed}
                    </dd>
                  </dl>
                  <Link to="/console/deliveries?status=FAILED">
                    Tra cứu delivery
                  </Link>
                </>
              )}
            </section>
          ) : area === "audit" ? (
            <section className="card">
              {audit.isPending ? (
                <Loading />
              ) : audit.isError ? (
                <FetchError
                  error={audit.error}
                  retry={() => void audit.refetch()}
                />
              ) : (
                <>
                  {audit.data.pages.every((p) => !p.items.length) ? (
                    <p>Không có audit phù hợp.</p>
                  ) : (
                    <ul className="notification-list">
                      {audit.data.pages
                        .flatMap((p) => p.items)
                        .map((a) => (
                          <li key={a.id}>
                            <h2>{a.action}</h2>
                            <p>
                              {a.actorKind} · {a.outcome} ·{" "}
                              <time dateTime={a.occurredAt}>
                                {a.occurredAt}
                              </time>
                            </p>
                            <p>
                              Actor:{" "}
                              <code>
                                {a.actorId ?? a.operatorRef ?? "SYSTEM"}
                              </code>
                            </p>
                            <p>
                              Resource: <code>{a.resourceId}</code>
                            </p>
                            {a.queryScope && (
                              <div aria-label="Phạm vi truy vấn">
                                {Object.entries(a.queryScope).map(
                                  ([key, value]) => (
                                    <p
                                      key={key}
                                    >{`${key}: ${String(value)}`}</p>
                                  ),
                                )}
                              </div>
                            )}
                            {a.reason && <p>Lý do: {a.reason}</p>}
                            {(a.beforeState || a.afterState) && (
                              <p>
                                {a.beforeState ?? "—"} → {a.afterState ?? "—"}
                              </p>
                            )}
                            <p>
                              Correlation: <code>{a.correlationId}</code>
                            </p>
                          </li>
                        ))}
                    </ul>
                  )}
                  {audit.hasNextPage && (
                    <Button
                      disabled={audit.isFetchingNextPage}
                      onClick={() => void audit.fetchNextPage()}
                    >
                      Thêm audit
                    </Button>
                  )}
                </>
              )}
            </section>
          ) : (
            <section className="card">
              {list.isPending ? (
                <Loading />
              ) : list.isError ? (
                <FetchError
                  error={list.error}
                  retry={() => void list.refetch()}
                />
              ) : (
                <>
                  {list.data.pages.every((p) => !p.items.length) ? (
                    <p>Không có giao dịch phù hợp.</p>
                  ) : (
                    <ul className="notification-list">
                      {list.data.pages
                        .flatMap((p) => p.items)
                        .map((t) => (
                          <li key={`${t.operationType}:${t.operationId}`}>
                            <h2>
                              <Link
                                to={`/console/transactions/${t.operationType}/${t.operationId}`}
                              >
                                {t.operationType} · {t.status}
                              </Link>
                            </h2>
                            <p>
                              {formatMoney(t.amount)} ·{" "}
                              <time dateTime={t.createdAt}>{t.createdAt}</time>
                            </p>
                            <code>{t.operationId}</code>
                            {t.errorCode && <p>{t.errorCode}</p>}
                          </li>
                        ))}
                    </ul>
                  )}
                  {list.hasNextPage && (
                    <Button
                      disabled={list.isFetchingNextPage}
                      onClick={() => void list.fetchNextPage()}
                    >
                      Thêm giao dịch
                    </Button>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
function TransactionFacts({ item: t }: { item: InvestigationTransaction }) {
  return (
    <>
      <h2>
        {t.operationType} · {t.status}
      </h2>
      <p>
        {formatMoney(t.amount)} ·{" "}
        <time dateTime={t.createdAt}>{t.createdAt}</time>
      </p>
      <p>
        Operation / attempt ID: <code>{t.operationId}</code>
      </p>
      <p>
        Command ID: <code>{t.commandId}</code>
      </p>
      {t.paymentId ? (
        <p>
          Payment ID: <code>{t.paymentId}</code>
        </p>
      ) : t.operationType === "PAYMENT" ? (
        <p>Chưa có capture.</p>
      ) : null}
      {t.journalId && (
        <p>
          Journal ID: <code>{t.journalId}</code>
        </p>
      )}
      {t.requestId && (
        <p>
          Request ID: <code>{t.requestId}</code>
        </p>
      )}
      {t.errorCode && <p>{t.errorCode}</p>}
    </>
  );
}
