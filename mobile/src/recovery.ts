import { z } from "zod";
import { recoveryRef, type RecoveryRef } from "./money-contract";

interface RecoveryStorage {
  read(): Promise<unknown>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
}

const shelf = z.object({ actorId: z.uuid(), refs: z.array(recoveryRef) });

export class RecoveryJournal {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: RecoveryStorage) {}

  private serialize<T>(operation: () => Promise<T>) {
    const pending = this.queue.then(operation);
    this.queue = pending.catch(() => undefined);
    return pending;
  }

  private async read() {
    const saved = await this.storage.read();
    return saved == null ? null : shelf.parse(saved);
  }

  claim(actorId: string) {
    return this.serialize(async () => {
      const saved = await this.read();
      if (saved?.actorId !== actorId) {
        await this.storage.write(JSON.stringify({ actorId, refs: [] }));
      }
    });
  }

  clear() {
    return this.serialize(() => this.storage.clear());
  }

  list(actorId: string, environmentEpoch: string) {
    return this.serialize(async () => {
      const saved = await this.read();
      if (saved?.actorId !== actorId) return [];
      const current = saved.refs.filter(
        (ref) =>
          ref.actorId === actorId && ref.environmentEpoch === environmentEpoch,
      );
      return current;
    });
  }

  add(ref: RecoveryRef) {
    return this.serialize(async () => {
      const saved = await this.read();
      if (saved?.actorId !== ref.actorId)
        throw new Error("Recovery belongs to a different session.");
      const current = saved.refs.filter(
        (item) =>
          item.actorId === ref.actorId &&
          item.environmentEpoch === ref.environmentEpoch,
      );
      if (!current.some((item) => item.key === ref.key)) {
        await this.storage.write(
          JSON.stringify({ actorId: ref.actorId, refs: [ref, ...current] }),
        );
      }
    });
  }

  remove(ref: RecoveryRef) {
    return this.serialize(async () => {
      const saved = await this.read();
      if (saved?.actorId !== ref.actorId) return;
      const current = saved.refs.filter(
        (item) =>
          !(
            item.key === ref.key &&
            item.environmentEpoch === ref.environmentEpoch
          ),
      );
      if (current.length !== saved.refs.length) {
        await this.storage.write(
          JSON.stringify({ actorId: ref.actorId, refs: current }),
        );
      }
    });
  }
}
