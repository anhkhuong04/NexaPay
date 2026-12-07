import { ApiError } from "./api";
import type { BankAcceptance, BankOperation } from "./bank-contract";
import type { RequestResult } from "./business-contract";
import type { Command, Intent, RecoveryRef, Scope } from "./money-contract";
import type { RecoveryJournal } from "./recovery";
import type { SessionClient } from "./session";

type MoneyClient = Pick<
  SessionClient,
  "assertScope" | "readTransferCaps" | "lookup" | "postMoney"
>;
export type Outcome =
  | { kind: "terminal"; command: Command }
  | { kind: "bank"; operation: BankAcceptance | BankOperation }
  | { kind: "request"; request: RequestResult["request"] }
  | { kind: "unknown"; ref: RecoveryRef };

export class MoneyActions {
  private readonly drafts = new Map<string, Intent>();
  private sending = false;

  constructor(
    private readonly client: MoneyClient,
    private readonly journal: RecoveryJournal,
    private readonly scope: Scope,
    private readonly makeKey: () => string,
  ) {}

  private async currentEpoch() {
    this.client.assertScope(this.scope);
    const caps = await this.client.readTransferCaps();
    this.client.assertScope(this.scope);
    return caps.environmentEpoch;
  }

  async saved(merchantId?: string) {
    const epoch = await this.currentEpoch();
    const refs = await this.journal.list(this.scope.actorId, epoch);
    this.client.assertScope(this.scope);
    return refs.filter((ref) => ref.merchantId === merchantId);
  }

  hasDraft(ref: RecoveryRef) {
    return this.drafts.has(ref.key);
  }

  async confirm(environmentEpoch: string, intent: Intent) {
    return this.serialize(async () => {
      if ((await this.currentEpoch()) !== environmentEpoch) {
        throw new Error(
          "The demo environment changed. Open this action again to review its current limits.",
        );
      }
      const ref = {
        actorId: this.scope.actorId,
        environmentEpoch,
        operationType: intent.operationType,
        key: this.makeKey(),
        ...("merchantId" in intent ? { merchantId: intent.merchantId } : {}),
      };
      try {
        await this.journal.add(ref);
      } catch {
        throw new Error(
          "Could not save the command securely. Try confirming again.",
        );
      }
      this.client.assertScope(this.scope);
      this.drafts.set(ref.key, intent);
      return this.dispatch(ref, intent);
    });
  }

  async check(ref: RecoveryRef): Promise<Outcome> {
    if (
      ref.actorId !== this.scope.actorId ||
      (await this.currentEpoch()) !== ref.environmentEpoch
    ) {
      throw new Error("This command belongs to a different demo environment.");
    }
    return this.lookup(ref);
  }

  async retry(ref: RecoveryRef) {
    return this.serialize(async () => {
      const intent = this.drafts.get(ref.key);
      if (!intent)
        throw new Error(
          "The original details are unavailable. Check the status again after reconnecting.",
        );
      const checked = await this.check(ref);
      if (checked.kind !== "unknown") return checked;
      this.client.assertScope(this.scope);
      return this.dispatch(ref, intent);
    });
  }

  private async serialize(action: () => Promise<Outcome>) {
    if (this.sending) throw new Error("A command is already being sent.");
    this.sending = true;
    try {
      return await action();
    } finally {
      this.sending = false;
    }
  }

  private async lookup(ref: RecoveryRef): Promise<Outcome> {
    const stored = await this.journal.list(ref.actorId, ref.environmentEpoch);
    this.client.assertScope(this.scope);
    if (
      !stored.some(
        (saved) =>
          saved.key === ref.key &&
          saved.operationType === ref.operationType &&
          saved.merchantId === ref.merchantId,
      )
    ) {
      throw new Error("Refresh Saved Commands to load the latest status.");
    }
    try {
      const result = await this.client.lookup(
        ref.operationType,
        ref.key,
        ref.merchantId,
      );
      this.client.assertScope(this.scope);
      return await this.confirmed(ref, result);
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        (error.code === "COMMAND_NOT_OBSERVED" ||
          (ref.operationType === "PAYMENT_REQUEST" &&
            error.code === "REQUEST_NOT_OBSERVED"))
      ) {
        return { kind: "unknown", ref };
      }
      throw error;
    }
  }

  private async dispatch(ref: RecoveryRef, intent: Intent): Promise<Outcome> {
    try {
      const result = await this.client.postMoney(this.scope, intent, ref.key);
      return await this.confirmed(ref, result);
    } catch (error) {
      if (
        ref.merchantId &&
        error instanceof ApiError &&
        [
          "VALIDATION_ERROR",
          "MERCHANT_NOT_FOUND",
          "PAYMENT_NOT_FOUND",
          "MERCHANT_INACTIVE",
        ].includes(error.code)
      ) {
        this.drafts.delete(ref.key);
        await this.journal.remove(ref).catch(() => undefined);
        throw error;
      }
      return { kind: "unknown", ref };
    }
  }

  private async confirmed(
    ref: RecoveryRef,
    command: Command | BankAcceptance | BankOperation | RequestResult,
  ): Promise<Outcome> {
    const key = "commandKey" in command ? command.commandKey : command.key;
    if (key !== ref.key || command.operationType !== ref.operationType) {
      throw new Error(
        "NexPay returned a different command. Check this command again.",
      );
    }
    if (
      command.operationType === "REFUND" &&
      "result" in command &&
      command.result.merchantId !== ref.merchantId
    ) {
      throw new Error("NexPay returned a refund for a different business.");
    }
    this.drafts.delete(ref.key);
    // Keep the server outcome if a local cleanup fails. Another lookup is safe.
    await this.journal.remove(ref).catch(() => undefined);
    if ("request" in command)
      return { kind: "request", request: command.request };
    return "operationId" in command
      ? { kind: "bank", operation: command }
      : { kind: "terminal", command };
  }
}
