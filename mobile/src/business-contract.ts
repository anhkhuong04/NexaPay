import { z } from "zod";
import { checkout, money, paymentCaps } from "./money-contract";

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
export const merchantProfile = z.object({
  id: z.uuid(),
  displayName: z.string(),
  status: z.enum(["ACTIVE", "LOCKED"]),
});

export const businessCaps = paymentCaps.extend({
  minAmount: money,
  maxAmount: money,
  descriptionMaxLength: count,
  defaultExpiryMinutes: count,
  minExpiryMinutes: count,
  maxExpiryMinutes: count,
});

export const merchantPayment = z.object({
  id: z.uuid(),
  requestId: z.uuid(),
  requestRef: z.uuid(),
  amount: money,
  currency: z.literal("VND"),
  payerName: z.string(),
  paidAt: instant,
  refundedAmount: money,
  refundableAmount: money,
  refundStatus: z.enum(["NONE", "PARTIAL", "FULL"]),
});
export const paymentRequest = checkout.extend({
  id: z.uuid(),
  payment: merchantPayment.nullable(),
});
export const businessSummary = z.object({
  paidToday: count,
  receivedToday: money,
  pendingRequests: count,
  recentPayments: z.array(merchantPayment),
  refundedToday: money,
});
export const merchantRefund = z.object({
  id: z.uuid(),
  paymentId: z.uuid(),
  amount: money,
  status: z.enum(["SUCCEEDED", "FAILED"]),
  createdAt: instant,
});

export type PaymentRequest = z.infer<typeof paymentRequest>;
export type MerchantPayment = z.infer<typeof merchantPayment>;
export type MerchantProfile = z.infer<typeof merchantProfile>;
export type RequestResult = {
  operationType: "PAYMENT_REQUEST";
  key: string;
  request: PaymentRequest;
};
export const requestStatus: Record<PaymentRequest["status"], string> = {
  PENDING: "Pending payment",
  PAID: "Paid",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
};

export function businessText(raw: string, limit: number) {
  const text = raw.trim().normalize("NFC");
  const characters = [...text];
  const hasControl = [...raw].some((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || (code >= 127 && code <= 159);
  });
  return characters.length <= limit && !hasControl ? text : undefined;
}
