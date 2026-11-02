import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useOutletContext } from "react-router-dom";
import { ApiError, type Session } from "./api";
import { consoleApi } from "./console";
import { FetchError, Loading } from "./components";
export function ConsoleLayout() {
  const session = useOutletContext<Session>();
  const client = useQueryClient();
  const [mountedAt] = useState(Date.now);
  const access = useQuery({
    queryKey: ["console-access", session.userId],
    queryFn: ({ signal }) => consoleApi.access(signal),
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 15000,
  });
  useEffect(() => {
    if (access.error instanceof ApiError && access.error.status === 403) {
      client.removeQueries({ queryKey: ["console", session.userId] });
      void client.invalidateQueries({ queryKey: ["session"] });
    }
  }, [access.error, client, session.userId]);
  if (
    access.isPending ||
    (access.dataUpdatedAt < mountedAt && access.isFetching)
  )
    return <Loading text="Đang kiểm tra quyền Console…" />;
  if (access.isError)
    return (
      <>
        <FetchError error={access.error} retry={() => void access.refetch()} />
        <Link to="/app/overview">Về ví cá nhân</Link>
      </>
    );
  return <Outlet context={session} />;
}
