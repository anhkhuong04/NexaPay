import {
  ApiError,
  tokenPair,
  type Credentials,
  type Device,
  type MobileApi,
  type Registration,
  type Session,
  type TokenPair,
} from "./api";
import type {
  ActivityFilter,
  ActivityType,
  Intent,
  RecoveryRef,
  Scope,
} from "./money-contract";
import type { RecoveryJournal } from "./recovery";

export interface SessionStorage {
  read(): Promise<unknown>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
}

type State =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "signed-out"; message?: string }
  | { kind: "signed-in"; session: Session; generation: number };

export class SessionClient {
  private state: State = { kind: "loading" };
  private readonly listeners = new Set<() => void>();
  private pair?: TokenPair;
  private mustClear = false;
  private clearCommands = false;
  private generation = 0;
  private storageQueue: Promise<unknown> = Promise.resolve();
  private refreshFlight?: Promise<TokenPair>;

  constructor(
    private readonly api: MobileApi,
    private readonly storage: SessionStorage,
    private readonly device: Device,
    readonly journal?: RecoveryJournal,
  ) {}

  snapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(state: State) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  private persist<T>(operation: () => Promise<T>) {
    const pending = this.storageQueue.then(operation);
    this.storageQueue = pending.catch(() => undefined);
    return pending;
  }

  private check(generation: number) {
    if (generation !== this.generation) {
      throw new ApiError(
        0,
        "SESSION_CHANGED",
        "The session changed. Please sign in again.",
      );
    }
  }

  private async save(pair: TokenPair, generation: number) {
    await this.persist(async () => {
      this.check(generation);
      await this.storage.write(JSON.stringify(pair));
    });
    this.check(generation);
    this.pair = pair;
  }

  private async revoke(accessToken: string) {
    try {
      await this.api.logout(accessToken);
      return true;
    } catch {
      return false;
    }
  }

  private async end(message?: string, clearCommands = false) {
    const generation = ++this.generation;
    this.mustClear = true;
    this.clearCommands ||= clearCommands;
    this.pair = undefined;
    this.refreshFlight = undefined;
    this.publish({ kind: "loading" });
    try {
      await this.persist(async () => {
        await this.storage.clear();
        if (this.clearCommands) await this.journal?.clear();
      });
      if (generation === this.generation) {
        this.mustClear = false;
        this.clearCommands = false;
        this.publish({ kind: "signed-out", message });
      }
    } catch {
      if (generation === this.generation) {
        this.publish({
          kind: "unavailable",
          message: "Could not clear secure storage.",
        });
      }
    }
  }

  async restore() {
    if (this.mustClear) return this.end();
    const generation = ++this.generation;
    this.refreshFlight = undefined;
    this.publish({ kind: "loading" });
    try {
      const stored = await this.persist(() => this.storage.read());
      this.check(generation);
      if (stored == null) {
        this.pair = undefined;
        this.publish({ kind: "signed-out" });
        return;
      }
      const parsed = tokenPair.safeParse(stored);
      if (
        !parsed.success ||
        Date.parse(parsed.data.absoluteExpiresAt) <= Date.now()
      ) {
        await this.end();
        return;
      }
      this.pair = parsed.data;
      const current = await this.authenticated(this.api.session);
      this.check(generation);
      if (current.userId !== parsed.data.session.userId) {
        await this.end(
          "The saved session could not be verified. Sign in again.",
        );
        return;
      }
      await this.claimJournal(current.userId, generation);
      this.publish({ kind: "signed-in", session: current, generation });
    } catch {
      if (generation === this.generation) {
        this.publish({
          kind: "unavailable",
          message:
            "Could not verify your session. Try again or clear it and sign in.",
        });
      }
    }
  }

  register(body: Registration) {
    return this.api.register(body);
  }

  async signIn(credentials: Credentials) {
    const generation = ++this.generation;
    const pair = await this.api.login({ ...credentials, ...this.device });
    try {
      await this.save(pair, generation);
      await this.claimJournal(pair.session.userId, generation);
    } catch {
      void this.revoke(pair.accessToken);
      this.check(generation);
      await this.end("Could not store your session securely. Sign in again.");
      return;
    }
    this.publish({ kind: "signed-in", session: pair.session, generation });
  }

  async signOut() {
    const accessToken = this.pair?.accessToken;
    const ending = this.end(undefined, true);
    const generation = this.generation;
    await ending;
    if (
      accessToken &&
      !(await this.revoke(accessToken)) &&
      generation === this.generation &&
      this.state.kind === "signed-out"
    ) {
      this.publish({
        kind: "signed-out",
        message: "Signed out on this device. The server session will expire.",
      });
    }
  }

  private async claimJournal(actorId: string, generation: number) {
    await this.persist(async () => {
      this.check(generation);
      await this.journal?.claim(actorId);
    });
    this.check(generation);
  }

  assertScope(scope: Scope) {
    this.check(scope.generation);
    if (
      this.state.kind !== "signed-in" ||
      this.state.session.userId !== scope.actorId
    ) {
      throw new ApiError(401, "SIGN_IN_REQUIRED", "Please sign in.");
    }
  }

  private refresh(old: TokenPair, generation: number) {
    if (this.refreshFlight) return this.refreshFlight;
    const pending = (async () => {
      let renewed: TokenPair | undefined;
      try {
        renewed = await this.api.refresh(old.refreshToken);
        if (renewed.session.userId !== old.session.userId) {
          throw new ApiError(
            0,
            "SESSION_CHANGED",
            "The renewed session could not be verified.",
          );
        }
        await this.save(renewed, generation);
        if (this.state.kind === "signed-in") {
          this.publish({
            kind: "signed-in",
            session: renewed.session,
            generation,
          });
        }
        return renewed;
      } catch {
        if (renewed) void this.revoke(renewed.accessToken);
        if (generation === this.generation) {
          await this.end("Your session could not be renewed. Sign in again.");
        }
        throw new ApiError(
          401,
          "SIGN_IN_REQUIRED",
          "Your session could not be renewed. Sign in again.",
        );
      }
    })();
    this.refreshFlight = pending;
    const clear = () => {
      if (this.refreshFlight === pending) this.refreshFlight = undefined;
    };
    void pending.then(clear, clear);
    return pending;
  }

  private async authenticated<T>(
    read: (token: string) => Promise<T>,
  ): Promise<T> {
    const requested = this.pair;
    const generation = this.generation;
    if (!requested)
      throw new ApiError(401, "SIGN_IN_REQUIRED", "Please sign in.");
    try {
      const result = await read(requested.accessToken);
      this.check(generation);
      return result;
    } catch (error) {
      this.check(generation);
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    const active = this.pair;
    if (!active) throw new ApiError(401, "SIGN_IN_REQUIRED", "Please sign in.");
    const renewed =
      active === requested ? await this.refresh(requested, generation) : active;
    this.check(generation);
    try {
      const result = await read(renewed.accessToken);
      this.check(generation);
      return result;
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        generation === this.generation
      ) {
        await this.end("Your session has expired. Sign in again.");
      }
      throw error;
    }
  }

  readWallet = () => this.authenticated(this.api.wallet);
  readBankCaps = () => this.authenticated(this.api.bankCaps);
  readBankDetail = (id: string) =>
    this.authenticated((token) => this.api.bankDetail(token, id));
  readBankList = (cursor?: string | null) =>
    this.authenticated((token) => this.api.bankList(token, cursor));
  readNotifications = (
    cursor?: string | null,
    options?: { unread?: boolean; limit?: number },
  ) =>
    this.authenticated((token) =>
      this.api.notifications(token, cursor, options),
    );
  readUnread = () => this.authenticated(this.api.unread);
  markRead = (id: string) =>
    this.authenticated((token) => this.api.markRead(token, id));
  readFundingCaps = () => this.authenticated(this.api.fundingCaps);
  readTransferCaps = () => this.authenticated(this.api.transferCaps);
  readPaymentCaps = () => this.authenticated(this.api.paymentCaps);
  readBusinessCaps = () => this.authenticated(this.api.businessCaps);
  readMerchant = () => this.authenticated(this.api.merchant);
  readBusinessWallet = (merchantId: string) =>
    this.authenticated((token) => this.api.businessWallet(token, merchantId));
  readBusinessSummary = (merchantId: string) =>
    this.authenticated((token) => this.api.businessSummary(token, merchantId));
  readPaymentRequests = (merchantId: string, cursor?: string | null) =>
    this.authenticated((token) =>
      this.api.paymentRequests(token, merchantId, cursor),
    );
  readPaymentRequest = (merchantId: string, id: string) =>
    this.authenticated((token) =>
      this.api.paymentRequest(token, merchantId, id),
    );
  cancelPaymentRequest = (merchantId: string, id: string) =>
    this.authenticated((token) =>
      this.api.cancelPaymentRequest(token, merchantId, id),
    );
  readRefunds = (
    merchantId: string,
    paymentId: string,
    cursor?: string | null,
  ) =>
    this.authenticated((token) =>
      this.api.refunds(token, merchantId, paymentId, cursor),
    );
  readCheckout = (ref: string) =>
    this.authenticated((token) => this.api.checkout(token, ref));
  readRecipient = (id: string) =>
    this.authenticated((token) => this.api.recipient(token, id));
  readActivity = (filter: ActivityFilter, cursor?: string | null) =>
    this.authenticated((token) => this.api.activity(token, filter, cursor));
  readTransaction = (type: ActivityType, id: string) =>
    this.authenticated((token) => this.api.transaction(token, type, id));
  readCommands = (cursor?: string | null) =>
    this.authenticated((token) => this.api.recentCommands(token, cursor));
  lookup = (
    type: RecoveryRef["operationType"],
    key: string,
    merchantId?: string,
  ) =>
    this.authenticated((token) =>
      this.api.lookup(token, type, key, merchantId),
    );

  async postMoney(scope: Scope, intent: Intent, key: string) {
    this.assertScope(scope);
    const current = this.pair;
    if (!current)
      throw new ApiError(401, "SIGN_IN_REQUIRED", "Please sign in.");
    try {
      const result = await this.api.postMoney(current.accessToken, intent, key);
      this.assertScope(scope);
      return result;
    } catch (error) {
      this.assertScope(scope);
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        this.pair === current
      ) {
        // Renew the session for a subsequent lookup. Dispatch stays a single attempt.
        await this.authenticated(this.api.session);
      }
      throw error;
    }
  }
}
