import { z } from "zod";
import { activityOperation, money } from "./money-contract";

export const notification = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  type: z.string(),
  occurredAt: z.iso.datetime({ offset: true }),
  readAt: z.iso.datetime({ offset: true }).nullable(),
  amount: z.union([money, z.literal("")]),
  currency: z.literal("VND"),
  link: z.string(),
});
export type Notification = z.infer<typeof notification>;
export const unreadCount = z.object({ count: z.number().int().nonnegative() });

export function notificationDestination(link: string) {
  const segments = link.split("/");
  if (segments[0] !== "" || segments[1] !== "app") return undefined;
  if (
    segments.length === 5 &&
    segments[2] === "mock-bank" &&
    segments[3] === "operations"
  ) {
    const id = z.uuid().safeParse(segments[4]);
    if (id.success)
      return { pathname: "/bank-operation" as const, params: { id: id.data } };
  }
  if (segments.length === 5 && segments[2] === "transactions") {
    const type = activityOperation.safeParse(segments[3]);
    const id = z.uuid().safeParse(segments[4]);
    if (type.success && id.success) {
      return type.data === "MOCK_DEPOSIT" || type.data === "MOCK_WITHDRAWAL"
        ? { pathname: "/bank-operation" as const, params: { id: id.data } }
        : {
            pathname: "/transaction" as const,
            params: { type: type.data, id: id.data },
          };
    }
  }
}
