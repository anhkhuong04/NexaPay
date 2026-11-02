import { mutate, request } from "./api";
export interface Delivery {
  id: string;
  eventId: string;
  channel: "IN_APP" | "WEBHOOK";
  status: "READY" | "LEASED" | "RETRY" | "COMPLETED" | "DELIVERED" | "FAILED";
  cycle: number;
  attempts: number;
  nextAt: string;
  errorCode: string | null;
  merchantId: string | null;
  eventType: string;
  aggregateId: string;
  aggregateVersion: number;
  occurredAt: string;
  operationId: string;
  amount: string;
  currency: string;
}
export interface DeliveryAttempt {
  cycle: number;
  attempt: number;
  startedAt: string;
  finishedAt: string | null;
  outcome: string;
  errorCode: string | null;
  httpStatus: number | null;
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
export interface DeliveryScope {
  console: boolean;
  merchantId?: string | null;
}
function base(scope: DeliveryScope) {
  return scope.console
    ? "/console/deliveries"
    : `/merchants/${encodeURIComponent(scope.merchantId ?? "")}/deliveries`;
}
export const deliveryApi = {
  list: (
    scope: DeliveryScope,
    status: string,
    channel: string,
    cursor?: string,
    signal?: AbortSignal,
  ) => {
    const q = new URLSearchParams({ status, channel });
    if (cursor) q.set("cursor", cursor);
    return request<Page<Delivery>>(`${base(scope)}?${q}`, { signal });
  },
  detail: (scope: DeliveryScope, id: string, signal?: AbortSignal) =>
    request<Delivery>(`${base(scope)}/${encodeURIComponent(id)}`, { signal }),
  attempts: (
    scope: DeliveryScope,
    id: string,
    cursor?: string,
    signal?: AbortSignal,
  ) =>
    request<Page<DeliveryAttempt>>(
      `${base(scope)}/${encodeURIComponent(id)}/attempts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      { signal },
    ),
  retry: (id: string, reason: string) =>
    mutate<Delivery>(
      `/console/deliveries/${encodeURIComponent(id)}/retry`,
      "POST",
      { reason },
    ),
};
