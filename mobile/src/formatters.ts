import { formatVnd } from "./forms";
import type { Activity, ActivityType } from "./money-contract";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

export const operationName: Record<ActivityType | "PAYMENT_REQUEST", string> = {
  PAYMENT_REQUEST: "Payment request",
  DEMO_FUNDING: "Wallet top-up",
  TRANSFER: "Transfer",
  PAYMENT: "Payment",
  REFUND: "Refund",
  MOCK_DEPOSIT: "Bank deposit",
  MOCK_WITHDRAWAL: "Bank withdrawal",
};

export function bankDisplayName(name: string): string {
  const cleaned = name
    .replace(/\s*\(Simulated[^)]*\)/gi, "")
    .replace(/^Demo\s+/i, "")
    .trim();
  return cleaned || name;
}

export function shortenId(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "NP";
  if (words.length === 1) {
    const chars = Array.from(words[0] ?? "");
    return chars.slice(0, 2).join("").toUpperCase() || "NP";
  }
  const first = Array.from(words[0] ?? "")[0] ?? "";
  const last = Array.from(words[words.length - 1] ?? "")[0] ?? "";
  return `${first}${last}`.toUpperCase() || "NP";
}

export function isValidVndDigits(raw: string): boolean {
  return /^(0|[1-9]\d*)$/.test(raw);
}

export function dateLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function calendarKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dateGroupLabel(value: string, now = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const targetKey = calendarKey(date);
  if (targetKey === calendarKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (targetKey === calendarKey(yesterday)) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function groupByDate<T>(
  items: readonly T[],
  getDate: (item: T) => string,
  now = new Date(),
): { title: string; items: T[] }[] {
  const groups: { title: string; items: T[] }[] = [];
  for (const item of items) {
    const title = dateGroupLabel(getDate(item), now);
    const last = groups[groups.length - 1];
    if (last && last.title === title) {
      last.items.push(item);
    } else {
      groups.push({ title, items: [item] });
    }
  }
  return groups;
}

export function activityTitle(item: Activity): string {
  if (item.operationType === "TRANSFER") {
    return item.direction === "INCOMING"
      ? `From ${item.senderName}`
      : `To ${item.recipientName}`;
  }
  if (item.operationType === "PAYMENT") {
    return item.direction === "INCOMING"
      ? `Payment from ${item.senderName}`
      : `Paid ${item.recipientName}`;
  }
  if (item.operationType === "REFUND") {
    return item.direction === "INCOMING"
      ? `Refund from ${item.senderName}`
      : `Refund to ${item.recipientName}`;
  }
  return operationName[item.operationType];
}

export function formatSignedVnd(
  amount: string,
  direction: Activity["direction"],
  status: Activity["status"],
): { text: string; tone: "credit" | "debit" | "neutral" } {
  const formatted = formatVnd(amount);
  if (status === "FAILED") {
    return { text: formatted, tone: "neutral" };
  }
  if (direction === "OUTGOING") {
    return { text: `−${formatted}`, tone: "debit" };
  }
  return { text: `+${formatted}`, tone: "credit" };
}

export function humanErrorCode(code: string | null | undefined): string {
  if (!code) return "";
  const formatted = code.replaceAll("_", " ").toLowerCase();
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function statusBadgeInfo(status: string): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case "SUCCEEDED":
      return { label: "Succeeded", tone: "success" };
    case "PAID":
      return { label: "Paid", tone: "success" };
    case "ACTIVE":
      return { label: "Active", tone: "success" };
    case "PENDING":
      return { label: "Pending", tone: "warning" };
    case "NEEDS_REVIEW":
      return { label: "Needs review", tone: "warning" };
    case "PARTIAL":
      return { label: "Partial refund", tone: "info" };
    case "FULL":
      return { label: "Fully refunded", tone: "info" };
    case "FAILED":
      return { label: "Declined", tone: "danger" };
    case "LOCKED":
      return { label: "Locked", tone: "danger" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "neutral" };
    case "EXPIRED":
      return { label: "Expired", tone: "neutral" };
    default:
      return { label: status, tone: "neutral" };
  }
}

export function ratioPercentage(
  numerator: string,
  denominator: string,
): number {
  try {
    const num = BigInt(numerator);
    const den = BigInt(denominator);
    if (den <= 0n) return 0;
    if (num <= 0n) return 0;
    if (num >= den) return 100;
    return Number((num * 100n) / den);
  } catch {
    return 0;
  }
}
