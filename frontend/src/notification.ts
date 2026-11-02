import { request, mutate } from "./api";
export interface NotificationItem {
  id: string;
  eventId: string;
  type: string;
  occurredAt: string;
  readAt: string | null;
  amount: string;
  currency: string;
  link: string;
}
export interface NotificationPageResult {
  items: NotificationItem[];
  nextCursor: string | null;
}
export interface NotificationScope {
  workspace: "PERSONAL" | "BUSINESS";
  merchantId?: string | null;
}
function params(scope: NotificationScope) {
  const q = new URLSearchParams({ workspace: scope.workspace });
  if (scope.merchantId) q.set("merchantId", scope.merchantId);
  return q;
}
export const notificationApi = {
  list: (
    scope: NotificationScope,
    cursor?: string,
    unread = false,
    signal?: AbortSignal,
  ) => {
    const q = params(scope);
    if (cursor) q.set("cursor", cursor);
    if (unread) q.set("unread", "true");
    return request<NotificationPageResult>(`/notifications?${q}`, { signal });
  },
  count: (scope: NotificationScope, signal?: AbortSignal) =>
    request<{ count: number }>(`/notifications/unread-count?${params(scope)}`, {
      signal,
    }),
  read: (id: string) =>
    mutate<void>(`/notifications/${encodeURIComponent(id)}/read`, "POST"),
};
