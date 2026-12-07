import { z } from "zod";
import { bankType, money } from "./money-contract";

const instant = z.iso.datetime({ offset: true });
export const bankCapabilities = z.object({
  minAmount: money,
  maxAmount: money,
  customerBalanceCap: money,
  pendingTimeoutSeconds: z.number().int().positive(),
  simulationTriggersEnabled: z.boolean(),
  banks: z.array(z.object({ code: z.string(), name: z.string() })),
});

const common = z.object({
  operationId: z.uuid(),
  operationType: bankType,
  commandKey: z.uuid(),
  acceptedAt: instant,
  amount: money,
  currency: z.literal("VND"),
  bankCode: z.string(),
  bankName: z.string(),
  accountLabel: z.string(),
  holdAccountId: z.uuid().nullable(),
});

export const bankAcceptance = common
  .extend({
    status: z.enum(["PENDING", "FAILED"]),
    originalHttpStatus: z.union([z.literal(202), z.literal(422)]),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
  })
  .refine(
    (item) =>
      item.originalHttpStatus === (item.status === "PENDING" ? 202 : 422),
  );

export const bankOperation = common.extend({
  status: z.enum(["PENDING", "NEEDS_REVIEW", "SUCCEEDED", "FAILED"]),
  updatedAt: instant,
  decidedAt: instant.nullable(),
  providerRef: z.string().nullable(),
  failureCode: z.string().nullable(),
  failureMessage: z.string().nullable(),
  walletId: z.uuid(),
  ledgerTransactionId: z.uuid().nullable(),
  reviewRequired: z.boolean(),
  outboxStatus: z.string(),
});

export type BankAcceptance = z.infer<typeof bankAcceptance>;
export type BankOperation = z.infer<typeof bankOperation>;

export const bankName = {
  MOCK_DEPOSIT: "Bank deposit",
  MOCK_WITHDRAWAL: "Bank withdrawal",
};
export const bankStatus = {
  PENDING: "Pending",
  NEEDS_REVIEW: "Needs review",
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
};

export function isOpenBankOperation(operation: BankOperation | undefined) {
  return (
    operation?.status === "PENDING" || operation?.status === "NEEDS_REVIEW"
  );
}

export function heldForOperation(operation: BankOperation) {
  return operation.operationType === "MOCK_WITHDRAWAL" &&
    operation.holdAccountId &&
    isOpenBankOperation(operation)
    ? operation.amount
    : "0";
}
