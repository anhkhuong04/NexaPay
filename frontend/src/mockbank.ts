import { request, mutate, type Session } from "./api";
import type { QueryClient } from "@tanstack/react-query";

export type MockBankOperationType = "MOCK_DEPOSIT" | "MOCK_WITHDRAWAL";
export type MockBankStatus =
  "PENDING" | "NEEDS_REVIEW" | "SUCCEEDED" | "FAILED";
export type SimulationScenario =
  "SUCCEED" | "FAIL_AFTER_ACCEPT" | "TIMEOUT" | "DUPLICATE_CALLBACK";

export interface MockBankProfile {
  code: string;
  name: string;
}

export interface MockBankCapabilities {
  minAmount: string;
  maxAmount: string;
  customerBalanceCap: string;
  pendingTimeoutSeconds: number;
  simulationTriggersEnabled: boolean;
  banks: MockBankProfile[];
}

export interface MockBankSubmitInput {
  bankCode: string;
  accountLabel: string;
  amount: string;
  currency: "VND";
  simulationScenario?: SimulationScenario;
}

export interface MockBankAcceptance {
  operationId: string;
  operationType: MockBankOperationType;
  commandKey: string;
  status: "PENDING" | "FAILED";
  originalHttpStatus: 202 | 422;
  acceptedAt: string;
  amount: string;
  currency: "VND";
  bankCode: string;
  bankName: string;
  accountLabel: string;
  holdAccountId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface MockBankOperationView {
  operationId: string;
  operationType: MockBankOperationType;
  commandKey: string;
  status: MockBankStatus;
  acceptedAt: string;
  updatedAt: string;
  decidedAt: string | null;
  amount: string;
  currency: "VND";
  bankCode: string;
  bankName: string;
  accountLabel: string;
  providerRef: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  holdAccountId: string | null;
  walletId: string;
  ledgerTransactionId: string | null;
  reviewRequired: boolean;
  outboxStatus: string;
}

export interface MockBankPage {
  items: MockBankOperationView[];
  nextCursor: string | null;
}

export interface ConsoleCallbackReceipt {
  id: string;
  eventId: string;
  eventStatus: string;
  outcome: string;
  bodyHash: string;
  receivedAt: string;
}

export interface ConsoleMockBankDetail {
  operation: MockBankOperationView;
  holdBalance: string | null;
  callbacks: ConsoleCallbackReceipt[];
  auditIds: string[];
}

export interface MockBankRecovery {
  actorId: string;
  operationType: MockBankOperationType;
  key: string;
}

export const MOCK_BANK_RECOVERY_KEY = "nexapay.mockbank-recovery";
const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readMockBankRecovery(
  actorId: string,
  operationType: MockBankOperationType,
): MockBankRecovery | null {
  try {
    const raw: unknown = JSON.parse(
      sessionStorage.getItem(MOCK_BANK_RECOVERY_KEY) ?? "null",
    );
    if (
      raw &&
      typeof raw === "object" &&
      "actorId" in raw &&
      raw.actorId === actorId &&
      "operationType" in raw &&
      raw.operationType === operationType &&
      "key" in raw &&
      typeof raw.key === "string" &&
      uuidRegex.test(raw.key)
    ) {
      return { actorId, operationType, key: raw.key };
    }
  } catch {
    /* Discard malformed recovery drafts without auto-submitting. */
  }
  return null;
}

export function saveMockBankRecovery(recovery: MockBankRecovery) {
  sessionStorage.setItem(MOCK_BANK_RECOVERY_KEY, JSON.stringify(recovery));
}

export function clearMockBankRecovery() {
  sessionStorage.removeItem(MOCK_BANK_RECOVERY_KEY);
}

export function invalidateMockBankViews(client: QueryClient, actorId: string) {
  if (client.getQueryData<Session | null>(["session"])?.userId !== actorId)
    return;
  for (const domain of [
    "wallet",
    "history",
    "commands",
    "mock-bank-operations",
  ])
    void client.invalidateQueries({ queryKey: [domain, actorId] });
}

export function mockBankStatusLabel(status: MockBankStatus | string): string {
  switch (status) {
    case "PENDING":
      return "Đang chờ ngân hàng";
    case "NEEDS_REVIEW":
      return "Cần đối soát";
    case "SUCCEEDED":
      return "Hoàn tất";
    case "FAILED":
      return "Thất bại";
    default:
      return status;
  }
}

export function mockBankTypeLabel(
  type: MockBankOperationType | string,
): string {
  return type === "MOCK_DEPOSIT"
    ? "Nạp tiền ngân hàng mô phỏng"
    : "Rút tiền ngân hàng mô phỏng";
}

export const mockBankApi = {
  capabilities: (signal?: AbortSignal) =>
    request<MockBankCapabilities>("/mock-bank/capabilities", { signal }),

  submit: async (
    type: MockBankOperationType,
    key: string,
    body: MockBankSubmitInput,
  ) => {
    const csrf = await request<{ token: string; headerName: string }>(
      "/auth/csrf",
      { signal: AbortSignal.timeout(30_000) },
    );
    const endpoint =
      type === "MOCK_DEPOSIT"
        ? "/mock-bank/deposits"
        : "/mock-bank/withdrawals";
    return request<MockBankAcceptance>(
      endpoint,
      {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
          [csrf.headerName]: csrf.token,
        },
        body: JSON.stringify(body),
      },
      true,
    );
  },

  listOwned: (
    filter: { type?: string; status?: string },
    cursor?: string,
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ limit: "20" });
    if (filter.type) params.set("type", filter.type);
    if (filter.status) params.set("status", filter.status);
    if (cursor) params.set("cursor", cursor);
    return request<MockBankPage>(`/mock-bank/operations?${params}`, { signal });
  },

  getOwned: (id: string, signal?: AbortSignal) =>
    request<MockBankOperationView>(
      `/mock-bank/operations/${encodeURIComponent(id)}`,
      { signal },
    ),

  byCommand: (type: MockBankOperationType, key: string, signal?: AbortSignal) =>
    request<MockBankOperationView>(
      `/mock-bank/operations/by-command/${encodeURIComponent(type)}/${encodeURIComponent(key)}`,
      { signal },
    ),

  listConsole: (
    filter: Record<string, string>,
    cursor?: string,
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ limit: "20" });
    for (const [k, v] of Object.entries(filter)) if (v) params.set(k, v);
    if (cursor) params.set("cursor", cursor);
    return request<MockBankPage>(`/console/mock-bank/operations?${params}`, {
      signal,
    });
  },

  detailConsole: (id: string, signal?: AbortSignal) =>
    request<ConsoleMockBankDetail>(
      `/console/mock-bank/operations/${encodeURIComponent(id)}`,
      { signal },
    ),

  reconcileConsole: (id: string, reason: string) =>
    mutate<ConsoleMockBankDetail>(
      `/console/mock-bank/operations/${encodeURIComponent(id)}/reconcile`,
      "POST",
      { reason },
    ),
};
