import { request, mutate } from "./api";
export interface ConsoleWallet {
  id: string;
  merchantId: string | null;
  currency: "VND";
  status: "ACTIVE" | "LOCKED";
  availableBalance: string;
}
export interface ConsoleUser {
  id: string;
  displayName: string;
  status: string;
  createdAt: string;
}
export interface ConsoleUserDetail extends ConsoleUser {
  wallets: ConsoleWallet[];
}
export interface UserFilter {
  q: string;
  status: string;
  walletStatus: string;
}
export const consoleApi = {
  access: (signal?: AbortSignal) =>
    request<{ authorized: boolean }>("/console/access", { signal }),
  users: (filter: UserFilter, cursor?: string, signal?: AbortSignal) => {
    const q = new URLSearchParams({ ...filter });
    if (cursor) q.set("cursor", cursor);
    return request<{ items: ConsoleUser[]; nextCursor: string | null }>(
      `/console/users?${q}`,
      { signal },
    );
  },
  user: (id: string, signal?: AbortSignal) =>
    request<ConsoleUserDetail>(`/console/users/${encodeURIComponent(id)}`, {
      signal,
    }),
  change: (
    wallet: string,
    expectedStatus: string,
    status: string,
    reason: string,
  ) =>
    mutate<{ walletId: string; status: string; changed: boolean }>(
      `/console/wallets/${encodeURIComponent(wallet)}/status`,
      "POST",
      { expectedStatus, status, reason },
    ),
};
