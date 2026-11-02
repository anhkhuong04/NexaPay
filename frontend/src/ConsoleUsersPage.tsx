import { useState, type FormEvent } from "react";
import { Button, Field, Input, Select } from "@fluentui/react-components";
import { WalletStatusAction } from "./WalletStatusAction";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { type Session } from "./api";
import { consoleApi, type UserFilter } from "./console";
import { FetchError, Loading } from "./components";
import { formatMoney } from "./validation";
export function ConsoleUsersPage() {
  const session = useOutletContext<Session>();
  const { id } = useParams();
  return (
    <ConsoleUsersView
      key={`${session.userId}:${id ?? "list"}`}
      actor={session.userId}
      id={id}
    />
  );
}
function ConsoleUsersView({ actor, id }: { actor: string; id?: string }) {
  const [draft, setDraft] = useState<UserFilter>({
    q: "",
    status: "",
    walletStatus: "",
  });
  const [filter, setFilter] = useState(draft);
  const users = useInfiniteQuery({
    queryKey: ["console", actor, "users", filter],
    queryFn: ({ pageParam, signal }) =>
      consoleApi.users(filter, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !id,
  });
  const user = useQuery({
    queryKey: ["console", actor, "user", id],
    queryFn: ({ signal }) => consoleApi.user(id!, signal),
    enabled: !!id,
  });
  function search(e: FormEvent) {
    e.preventDefault();
    setFilter({ ...draft });
  }
  if (id)
    return (
      <div>
        <div className="page-heading">
          <div>
            <span className="eyebrow">CONSOLE</span>
            <h1>Hồ sơ người dùng</h1>
          </div>
          <Link to="/console/users">Danh sách người dùng</Link>
        </div>
        {user.isPending ? (
          <Loading />
        ) : user.isError ? (
          <FetchError error={user.error} retry={() => void user.refetch()} />
        ) : (
          <>
            <section className="card">
              <h2>{user.data.displayName}</h2>
              <p>
                Mã người dùng: <code>{user.data.id}</code>
              </p>
              <p>
                Trạng thái người dùng: <strong>{user.data.status}</strong>
              </p>
            </section>
            <div className="console-wallets">
              {user.data.wallets.map((wallet) => (
                <section
                  className="card"
                  key={wallet.id}
                  aria-label={`Ví ${wallet.id}`}
                >
                  <h2>
                    {wallet.merchantId ? "Ví doanh nghiệp" : "Ví cá nhân"}
                  </h2>
                  <p>
                    <code>{wallet.id}</code>
                  </p>
                  <p>
                    Trạng thái: <strong>{wallet.status}</strong>
                  </p>
                  <p>Số dư khả dụng: {formatMoney(wallet.availableBalance)}</p>
                  <WalletStatusAction
                    actor={actor}
                    userId={id}
                    wallet={wallet}
                  />
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    );
  return (
    <div>
      <div className="page-heading">
        <div>
          <span className="eyebrow">CONSOLE</span>
          <h1>Người dùng và ví</h1>
          <p>Tra cứu tài khoản và thao tác trạng thái ví có audit.</p>
        </div>
      </div>
      <section className="card">
        <form className="console-filters" onSubmit={search}>
          <Field label="Mã người dùng, mã ví hoặc tên">
            <Input
              value={draft.q}
              onChange={(_, d) => setDraft({ ...draft, q: d.value })}
              maxLength={160}
            />
          </Field>
          <Field label="Trạng thái người dùng">
            <Select
              value={draft.status}
              onChange={(_, d) => setDraft({ ...draft, status: d.value })}
            >
              <option value="">Tất cả</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="DISABLED">DISABLED</option>
            </Select>
          </Field>
          <Field label="Trạng thái ví">
            <Select
              value={draft.walletStatus}
              onChange={(_, d) => setDraft({ ...draft, walletStatus: d.value })}
            >
              <option value="">Tất cả</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="LOCKED">LOCKED</option>
            </Select>
          </Field>
          <Button type="submit" appearance="primary">
            Tìm kiếm
          </Button>
        </form>
        {users.isPending ? (
          <Loading />
        ) : users.isError ? (
          <FetchError error={users.error} retry={() => void users.refetch()} />
        ) : users.data.pages.every((page) => !page.items.length) ? (
          <p>Không tìm thấy người dùng.</p>
        ) : (
          <ul className="notification-list">
            {users.data.pages
              .flatMap((page) => page.items)
              .map((item) => (
                <li key={item.id}>
                  <h2>
                    <Link to={`/console/users/${item.id}`}>
                      {item.displayName}
                    </Link>
                  </h2>
                  <p>
                    <code>{item.id}</code>
                  </p>
                  <p>{item.status}</p>
                </li>
              ))}
          </ul>
        )}
        {users.hasNextPage && (
          <Button
            disabled={users.isFetchingNextPage}
            onClick={() => void users.fetchNextPage()}
          >
            Thêm người dùng
          </Button>
        )}
      </section>
    </div>
  );
}
