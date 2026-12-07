import { z } from "zod";

export const money = z.string().regex(/^(0|[1-9][0-9]*)$/);
const instant = z.iso.datetime({ offset: true });
export const personalOperation = z.enum([
  "DEMO_FUNDING",
  "TRANSFER",
  "PAYMENT",
]);
export const bankType = z.enum(["MOCK_DEPOSIT", "MOCK_WITHDRAWAL"]);
export const bankScenario = z.enum([
  "SUCCEED",
  "FAIL_AFTER_ACCEPT",
  "TIMEOUT",
  "DUPLICATE_CALLBACK",
]);
export type BankType = z.infer<typeof bankType>;
export const activityOperation = z.enum([
  "DEMO_FUNDING",
  "TRANSFER",
  "PAYMENT",
  "REFUND",
  "MOCK_DEPOSIT",
  "MOCK_WITHDRAWAL",
]);
export const command = z
  .object({
    key: z.uuid(),
    operationType: activityOperation,
    resourceId: z.uuid(),
    status: z.enum(["SUCCEEDED", "FAILED"]),
    originalHttpStatus: z.union([z.literal(201), z.literal(422)]),
    createdAt: instant,
    result: z.record(z.string(), z.unknown()),
    error: z.record(z.string(), z.string()),
  })
  .refine(
    (value) =>
      value.originalHttpStatus === (value.status === "SUCCEEDED" ? 201 : 422),
  );

export const fundingCaps = z.object({
  enabled: z.boolean(),
  environmentEpoch: z.uuid(),
  presetAmount: money,
  currency: z.literal("VND"),
  userRemaining: money,
  environmentRemaining: money,
  nextResetAt: instant,
});
export const transferCaps = z.object({
  environmentEpoch: z.uuid(),
  minAmount: money,
  maxAmount: money,
  maxBalance: money,
  fee: money,
  currency: z.literal("VND"),
  noteMaxLength: z.number().int(),
});
export const recipient = z.object({
  walletId: z.uuid(),
  displayName: z.string(),
});
export const checkout = z.object({
  publicRef: z.uuid(),
  merchantName: z.string(),
  amount: z.string().regex(/^[1-9][0-9]*$/),
  currency: z.literal("VND"),
  description: z.string(),
  status: z.enum(["PENDING", "PAID", "EXPIRED", "CANCELLED"]),
  createdAt: instant,
  expiresAt: instant,
});
export const paymentCaps = z.object({
  environmentEpoch: z.uuid(),
  fee: money,
  currency: z.literal("VND"),
});
export const activity = z.object({
  id: z.uuid(),
  operationType: activityOperation,
  direction: z.enum(["INCOMING", "OUTGOING", "FUNDING"]),
  status: z.enum(["SUCCEEDED", "FAILED"]),
  amount: money,
  currency: z.literal("VND"),
  fee: money,
  sourceWalletId: z.uuid().nullable(),
  destinationWalletId: z.uuid().nullable(),
  senderName: z.string(),
  recipientName: z.string(),
  note: z.string(),
  ledgerTransactionId: z.uuid().nullable(),
  errorCode: z.string().nullable(),
  createdAt: instant,
  paymentId: z.uuid().nullable(),
});
export function page<T>(schema: z.ZodType<T>) {
  return z.object({
    items: z.array(schema),
    nextCursor: z.string().nullable(),
  });
}

export type Command = z.infer<typeof command>;
export type Activity = z.infer<typeof activity>;
export type ActivityType = z.infer<typeof activityOperation>;
export type PersonalOperation = z.infer<typeof personalOperation>;
export type Recipient = z.infer<typeof recipient>;
export type Checkout = z.infer<typeof checkout>;
export type Scope = { actorId: string; generation: number };
export type BusinessIntent =
  | {
      operationType: "PAYMENT_REQUEST";
      merchantId: string;
      body: {
        amount: string;
        currency: "VND";
        description: string;
        expiryMinutes: number;
      };
    }
  | {
      operationType: "REFUND";
      merchantId: string;
      paymentId: string;
      body: { amount: string; currency: "VND"; note?: string };
    };
export type Intent =
  | BusinessIntent
  | {
      operationType: BankType;
      body: {
        bankCode: string;
        accountLabel: string;
        amount: string;
        currency: "VND";
        simulationScenario?: z.infer<typeof bankScenario>;
      };
    }
  | { operationType: "DEMO_FUNDING"; body: { amount: string; currency: "VND" } }
  | {
      operationType: "PAYMENT";
      publicRef: string;
      body: { amount: string; currency: "VND" };
    }
  | {
      operationType: "TRANSFER";
      body: {
        amount: string;
        currency: "VND";
        destinationWalletId: string;
        note?: string;
      };
    };

export const recoveryRef = z
  .object({
    actorId: z.uuid(),
    environmentEpoch: z.uuid(),
    operationType: z.union([
      personalOperation,
      bankType,
      z.enum(["PAYMENT_REQUEST", "REFUND"]),
    ]),
    key: z.uuid(),
    merchantId: z.uuid().optional(),
  })
  .refine(
    (ref) =>
      !!ref.merchantId ===
      (ref.operationType === "PAYMENT_REQUEST" ||
        ref.operationType === "REFUND"),
  );
export type RecoveryRef = z.infer<typeof recoveryRef>;

export type ActivityFilter = {
  direction?: Activity["direction"];
  status?: Activity["status"];
};
