import { isUnreachableReadError } from "@waitron/dashboard-kit";
import type { ReactiveControllerHost } from "lit";

export type BackupRead = "status" | "pack" | "stream";

/** The grouped panel draws in the place of the first of these it holds. */
const PLACES: readonly BackupRead[] = ["status", "pack", "stream"];

/**
 * The Backups page's reads that failed because the box could not be reached, when there are two or
 * more: one failed-load panel stands for them all and its Try again repeats exactly those reads.
 * A read that failed for its own reason keeps its own panel.
 */
export class BackupReadGroup {
  readonly #failed = new Map<BackupRead, unknown>();
  /** Held from Try again until every read it repeated has settled, so the one panel stays one. */
  #retrying: readonly BackupRead[] | null = null;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly statusError: () => unknown,
    private readonly retries: Record<BackupRead, () => Promise<unknown>>,
  ) {}

  /** A card's failed first read, or null once it has none. */
  report(read: Exclude<BackupRead, "status">, failure: { error: unknown } | null): void {
    if (this.#failed.get(read) === failure?.error) return;
    if (failure) this.#failed.set(read, failure.error);
    else this.#failed.delete(read);
    this.host.requestUpdate();
  }

  get grouped(): readonly BackupRead[] {
    if (this.#retrying) return this.#retrying;
    const down = PLACES.filter((read) =>
      isUnreachableReadError(read === "status" ? this.statusError() : this.#failed.get(read)),
    );
    return down.length > 1 ? down : [];
  }

  /** Whether `read`'s own failed-load panel gives way to the grouped one drawn elsewhere. */
  hides(read: BackupRead): boolean {
    const grouped = this.grouped;
    return grouped.includes(read) && grouped[0] !== read;
  }

  /** The grouped panel's Try again when the panel draws in `read`'s place. */
  retryAt(read: BackupRead): (() => Promise<unknown>) | undefined {
    return this.grouped[0] === read ? this.#retry : undefined;
  }

  readonly #retry = (): Promise<unknown> => {
    const reads = this.grouped;
    this.#retrying = reads;
    return Promise.allSettled(reads.map((read) => this.retries[read]())).finally(() => {
      this.#retrying = null;
      this.host.requestUpdate();
    });
  };
}
