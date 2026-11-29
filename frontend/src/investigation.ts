import { request } from "./api";
import type { Page } from "./delivery";
export interface InvestigationTransaction {
  operationId: string;
  operationType:
    | "FUNDING"
    | "TRANSFER"
    | "PAYMENT"
    | "REFUND"
    | "MOCK_DEPOSIT"
    | "MOCK_WITHDRAWAL";
  commandId: string;
  actorId: string;
  status: string;
  amount: string;
  currency: string;
  errorCode: string | null;
  createdAt: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  paymentId: string | null;
  journalId: string | null;
  requestId: string | null;
}
export interface InvestigationDetail {
  transaction: InvestigationTransaction;
  entries: {
    accountId: string;
    accountType: string;
    amount: string;
    currency: string;
  }[];
  events: { id: string; type: string; version: number; occurredAt: string }[];
  auditIds: string[];
  moreAudit: boolean;
}
export interface AuditItem {
  id: string;
  actorId: string | null;
  actorKind: string;
  operatorRef: string | null;
  action: string;
  resourceId: string;
  outcome: string;
  occurredAt: string;
  correlationId: string;
  reason: string | null;
  beforeState: string | null;
  afterState: string | null;
  queryScope: Record<string, string | number | boolean> | null;
}
export interface Overview {
  from: string;
  to: string;
  users: number;
  wallets: number;
  activeWallets: number;
  lockedWallets: number;
  moneySucceeded: number;
  moneyFailed: number;
  deliveryBacklog: number;
  deliveryFailed: number;
}
function params(filter: Record<string, string>, cursor?: string) {
  const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => !!v));
  if (cursor) q.set("cursor", cursor);
  return q;
}
export const investigationApi = {
  list: (
    filter: Record<string, string>,
    cursor?: string,
    signal?: AbortSignal,
  ) =>
    request<Page<InvestigationTransaction>>(
      `/console/transactions?${params(filter, cursor)}`,
      { signal },
    ),
  detail: (type: string, id: string, signal?: AbortSignal) =>
    request<InvestigationDetail>(
      `/console/transactions/${encodeURIComponent(type)}/${encodeURIComponent(id)}`,
      { signal },
    ),
  audit: (
    filter: Record<string, string>,
    cursor?: string,
    signal?: AbortSignal,
  ) =>
    request<Page<AuditItem>>(`/console/audit?${params(filter, cursor)}`, {
      signal,
    }),
  overview: (filter: Record<string, string>, signal?: AbortSignal) =>
    request<Overview>(`/console/overview?${params(filter)}`, { signal }),
};
