import { z } from "zod";
import {
  bankAcceptance,
  bankCapabilities,
  bankOperation,
} from "./bank-contract";
import {
  businessCaps,
  businessSummary,
  merchantProfile,
  merchantRefund,
  paymentRequest,
  type RequestResult,
} from "./business-contract";
import { notification, unreadCount } from "./notification-contract";
import {
  activity,
  bankType,
  checkout,
  command,
  fundingCaps,
  money,
  page,
  paymentCaps,
  personalOperation,
  recipient,
  transferCaps,
  type ActivityFilter,
  type ActivityType,
  type Intent,
  type RecoveryRef,
} from "./money-contract";
const session = z.object({
  userId: z.uuid(),
  roles: z.array(z.string()),
  merchantId: z.uuid().nullable(),
  authenticatedAt: z.iso.datetime({ offset: true }),
  absoluteExpiresAt: z.iso.datetime({ offset: true }),
});

export const tokenPair = z.object({
  accessToken: z.string().regex(/^nxm_at_[A-Za-z0-9_-]{43}$/),
  refreshToken: z.string().regex(/^nxm_rt_[A-Za-z0-9_-]{43}$/),
  accessExpiresAt: z.iso.datetime({ offset: true }),
  absoluteExpiresAt: z.iso.datetime({ offset: true }),
  session,
});

const wallet = z.object({
  id: z.uuid(),
  currency: z.literal("VND"),
  status: z.enum(["ACTIVE", "LOCKED"]),
  availableBalance: money,
  heldBalance: money,
  totalBalance: money,
});

const registration = z.object({ userId: z.uuid(), walletId: z.uuid() });
const serverError = z.object({
  code: z.string(),
  message: z.string(),
  fieldErrors: z.record(z.string(), z.string()).optional(),
});

export type Session = z.infer<typeof session>;
export type TokenPair = z.infer<typeof tokenPair>;
export type Wallet = z.infer<typeof wallet>;
export type Credentials = { email: string; password: string };
export type Registration = Credentials & { displayName: string };
export type Device = { deviceLabel: string; platform: "ANDROID" | "IOS" };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiOrigin(value: string, allowHttp: boolean): string {
  let parsed: URL | undefined;
  try {
    parsed = new URL(value);
  } catch {
    // React Native and Node use the same origin checks below.
  }
  if (
    !parsed ||
    (parsed.protocol !== "https:" &&
      !(allowHttp && parsed.protocol === "http:")) ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ApiError(
      0,
      "API_CONFIGURATION",
      "Configure a valid NexPay API origin.",
    );
  }
  return parsed.origin;
}

export function mobileApi(origin: string, fetcher: typeof fetch = fetch) {
  const checkoutPath = (ref: string) => `/checkout/${encodeURIComponent(ref)}`;
  const merchantPath = (id: string) => `/merchants/${encodeURIComponent(id)}`;
  const requestsPath = (id: string) => `${merchantPath(id)}/payment-requests`;
  function paged(
    path: string,
    cursor?: string | null,
    filter?: ActivityFilter,
  ) {
    const query = new URLSearchParams({ limit: "20" });
    if (cursor) query.set("cursor", cursor);
    if (filter?.direction) query.set("type", filter.direction);
    if (filter?.status) query.set("status", filter.status);
    return `${path}?${query}`;
  }

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    options: {
      accessToken?: string;
      body?: object;
      method?: "POST";
      key?: string;
      moneyStatus?: 201 | 202;
    } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.body) headers["Content-Type"] = "application/json";
    if (options.accessToken)
      headers.Authorization = `Bearer ${options.accessToken}`;
    if (options.key) headers["Idempotency-Key"] = options.key;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      options.key ? 30000 : 15000,
    );
    try {
      const response = await fetcher(`${origin}/api/v1${path}`, {
        method: options.method ?? "GET",
        credentials: "omit",
        redirect: "error",
        headers,
        signal: controller.signal,
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const data: unknown =
        response.status === 204
          ? undefined
          : await response.json().catch(() => undefined);
      const parsed = schema.safeParse(data);
      const receiptStatus = options.moneyStatus
        ? z.object({ originalHttpStatus: z.number() }).safeParse(data).data
            ?.originalHttpStatus
        : undefined;
      const moneyReceipt =
        parsed.success &&
        receiptStatus === response.status &&
        (response.status === options.moneyStatus || response.status === 422);
      if (!response.ok && !moneyReceipt) {
        const error = serverError.safeParse(data);
        throw new ApiError(
          response.status,
          error.success ? error.data.code : "REQUEST_FAILED",
          error.success
            ? error.data.message
            : "NexPay could not complete the request.",
          error.success ? error.data.fieldErrors : undefined,
        );
      }
      if (!parsed.success || (options.moneyStatus && !moneyReceipt)) {
        throw new ApiError(
          response.status,
          "INVALID_RESPONSE",
          "NexPay returned an unexpected response.",
        );
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        "Could not reach NexPay. Check your connection and try again.",
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    register: (body: Registration) =>
      request("/mobile/auth/register", registration, { method: "POST", body }),
    login: (body: Credentials & Device) =>
      request("/mobile/auth/login", tokenPair, { method: "POST", body }),
    refresh: (refreshToken: string) =>
      request("/mobile/auth/refresh", tokenPair, {
        method: "POST",
        body: { refreshToken },
      }),
    session: (accessToken: string) =>
      request("/mobile/auth/session", session, { accessToken }),
    logout: (accessToken: string) =>
      request("/mobile/auth/logout", z.undefined(), {
        method: "POST",
        accessToken,
      }),
    wallet: (accessToken: string) =>
      request("/wallets/me", wallet, { accessToken }),
    fundingCaps: (accessToken: string) =>
      request("/demo-fundings/capabilities", fundingCaps, { accessToken }),
    transferCaps: (accessToken: string) =>
      request("/transfers/capabilities", transferCaps, { accessToken }),
    paymentCaps: (accessToken: string) =>
      request("/payment-requests/capabilities", paymentCaps, { accessToken }),
    businessCaps: (accessToken: string) =>
      request("/payment-requests/capabilities", businessCaps, { accessToken }),
    merchant: (accessToken: string) =>
      request("/merchants/me", merchantProfile, { accessToken }),
    businessWallet: (accessToken: string, merchantId: string) =>
      request(`${merchantPath(merchantId)}/wallet`, wallet, { accessToken }),
    businessSummary: (accessToken: string, merchantId: string) =>
      request(`${merchantPath(merchantId)}/payments/summary`, businessSummary, {
        accessToken,
      }),
    paymentRequests: (
      accessToken: string,
      merchantId: string,
      cursor?: string | null,
    ) =>
      request(paged(requestsPath(merchantId), cursor), page(paymentRequest), {
        accessToken,
      }),
    paymentRequest: (accessToken: string, merchantId: string, id: string) =>
      request(
        `${requestsPath(merchantId)}/${encodeURIComponent(id)}`,
        paymentRequest,
        { accessToken },
      ),
    cancelPaymentRequest: (
      accessToken: string,
      merchantId: string,
      id: string,
    ) =>
      request(
        `${requestsPath(merchantId)}/${encodeURIComponent(id)}/cancel`,
        paymentRequest,
        {
          method: "POST",
          accessToken,
        },
      ),
    refunds: (
      accessToken: string,
      merchantId: string,
      paymentId: string,
      cursor?: string | null,
    ) =>
      request(
        `${paged(`${merchantPath(merchantId)}/refunds`, cursor)}&paymentId=${encodeURIComponent(paymentId)}`,
        page(merchantRefund),
        { accessToken },
      ),
    checkout: (accessToken: string, ref: string) =>
      request(checkoutPath(ref), checkout, { accessToken }),
    recipient: (accessToken: string, id: string) =>
      request(`/recipients/${encodeURIComponent(id)}`, recipient, {
        accessToken,
      }),
    activity: (
      accessToken: string,
      filter: ActivityFilter,
      cursor?: string | null,
    ) =>
      request(paged("/transactions", cursor, filter), page(activity), {
        accessToken,
      }),
    transaction: (accessToken: string, type: ActivityType, id: string) =>
      request(`/transactions/${type}/${encodeURIComponent(id)}`, activity, {
        accessToken,
      }),
    recentCommands: (accessToken: string, cursor?: string | null) =>
      request(
        paged("/commands", cursor),
        page(z.object({ operationType: z.string() }).passthrough())
          .superRefine(({ items }, context) => {
            if (
              items.some(
                (item) =>
                  personalOperation.safeParse(item.operationType).success &&
                  !command.safeParse(item).success,
              )
            ) {
              context.addIssue({
                code: "custom",
                message: "Invalid personal command",
              });
            }
          })
          .transform(({ items, nextCursor }) => ({
            nextCursor,
            items: items
              .filter(
                (item) =>
                  personalOperation.safeParse(item.operationType).success,
              )
              .map((item) => command.parse(item)),
          })),
        { accessToken },
      ),
    bankCaps: (accessToken: string) =>
      request("/mock-bank/capabilities", bankCapabilities, { accessToken }),
    bankDetail: (accessToken: string, id: string) =>
      request(
        `/mock-bank/operations/${encodeURIComponent(id)}`,
        bankOperation,
        { accessToken },
      ),
    bankList: (accessToken: string, cursor?: string | null) =>
      request(paged("/mock-bank/operations", cursor), page(bankOperation), {
        accessToken,
      }),
    notifications: (
      accessToken: string,
      cursor?: string | null,
      options?: { unread?: boolean; limit?: number },
    ) => {
      const query = new URLSearchParams({
        limit: String(options?.limit ?? 20),
      });
      if (cursor) query.set("cursor", cursor);
      if (options?.unread !== undefined) {
        query.set("unread", String(options.unread));
      }
      return request(`/notifications?${query}`, page(notification), {
        accessToken,
      });
    },
    unread: (accessToken: string) =>
      request("/notifications/unread-count", unreadCount, { accessToken }),
    markRead: (accessToken: string, id: string) =>
      request(`/notifications/${encodeURIComponent(id)}/read`, z.undefined(), {
        method: "POST",
        accessToken,
      }),
    lookup: async (
      accessToken: string,
      type: RecoveryRef["operationType"],
      key: string,
      merchantId?: string,
    ) => {
      if (type === "PAYMENT_REQUEST" && merchantId) {
        const found = await request(
          `${requestsPath(merchantId)}/by-key/${encodeURIComponent(key)}`,
          paymentRequest,
          { accessToken },
        );
        return {
          operationType: type,
          key,
          request: found,
        } satisfies RequestResult;
      }
      if (bankType.safeParse(type).success) {
        return request(
          `/mock-bank/operations/by-command/${type}/${encodeURIComponent(key)}`,
          bankOperation,
          { accessToken },
        );
      }
      const receipt = await request(
        `/commands/${type}/${encodeURIComponent(key)}`,
        command,
        { accessToken },
      );
      if (type === "REFUND" && merchantId) {
        const owned = await request(
          `${merchantPath(merchantId)}/refunds/${receipt.resourceId}`,
          merchantRefund,
          { accessToken },
        );
        if (
          owned.paymentId !== receipt.result.paymentId ||
          receipt.result.merchantId !== merchantId
        ) {
          throw new ApiError(
            0,
            "INVALID_RESPONSE",
            "The refund does not match this business.",
          );
        }
      }
      return receipt;
    },
    postMoney: async (accessToken: string, intent: Intent, key: string) => {
      if (intent.operationType === "PAYMENT_REQUEST") {
        const created = await request(
          requestsPath(intent.merchantId),
          paymentRequest,
          {
            method: "POST",
            accessToken,
            key,
            body: intent.body,
          },
        );
        return {
          operationType: intent.operationType,
          key,
          request: created,
        } satisfies RequestResult;
      }
      if (
        intent.operationType === "MOCK_DEPOSIT" ||
        intent.operationType === "MOCK_WITHDRAWAL"
      ) {
        const path =
          intent.operationType === "MOCK_DEPOSIT"
            ? "/mock-bank/deposits"
            : "/mock-bank/withdrawals";
        return request(path, bankAcceptance, {
          method: "POST",
          accessToken,
          key,
          body: intent.body,
          moneyStatus: 202,
        });
      }
      const path =
        intent.operationType === "REFUND"
          ? `${merchantPath(intent.merchantId)}/payments/${encodeURIComponent(intent.paymentId)}/refunds`
          : intent.operationType === "PAYMENT"
            ? `${checkoutPath(intent.publicRef)}/pay`
            : intent.operationType === "TRANSFER"
              ? "/transfers"
              : "/demo-fundings";
      return request(path, command, {
        method: "POST",
        accessToken,
        key,
        body: intent.body,
        moneyStatus: 201,
      });
    },
  };
}

export type MobileApi = ReturnType<typeof mobileApi>;
