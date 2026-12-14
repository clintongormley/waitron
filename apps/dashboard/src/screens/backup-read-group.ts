import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { dashboardReadNotice } from "../widgets/dashboard-read-notice.js";

export type BackupRead = "status" | "pack" | "stream";

const READS: readonly BackupRead[] = ["status", "pack", "stream"];

/** What a Backups card sends its screen whenever its read starts or stops failing for want of the box. */
export interface BackupReadFailure {
  unreachable: boolean;
}

/** Sends `backup-read-failure` from `card` only when whether its read cannot reach the box changes. */
export class BackupReadReport {
  #sent = false;

  constructor(private readonly card: HTMLElement) {}

  send(unreachable: boolean): void {
    if (unreachable === this.#sent) return;
    this.#sent = unreachable;
    this.card.dispatchEvent(
      new CustomEvent<BackupReadFailure>("backup-read-failure", {
        bubbles: true,
        composed: true,
        detail: { unreachable },
      }),
    );
  }
}

/**
 * The Backups page's reads that failed because the box could not be reached, one or more: one
 * failed-load panel at the top of the page stands for them all and its Try again repeats exactly
 * those reads. A read that failed for its own reason keeps its own panel.
 */
export class BackupReadGroup implements ReactiveController {
  readonly #down = new Set<BackupRead>();
  /** Held from Try again until every read it repeated has settled, so the one panel stays one. */
  #retrying = false;
  #shown: readonly BackupRead[] = [];

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly statusError: () => unknown,
    private readonly retries: Record<BackupRead, () => Promise<unknown> | undefined>,
  ) {
    host.addController(this);
  }

  /** Each card's `backup-read-failure` listener. */
  readonly listen = {
    pack: (event: CustomEvent<BackupReadFailure>) => this.report("pack", event.detail.unreachable),
    stream: (event: CustomEvent<BackupReadFailure>) =>
      this.report("stream", event.detail.unreachable),
  };

  report(read: Exclude<BackupRead, "status">, unreachable: boolean): void {
    if (this.#down.has(read) === unreachable) return;
    if (unreachable) this.#down.add(read);
    else this.#down.delete(read);
    this.host.requestUpdate();
  }

  hostUpdate(): void {
    if (this.#retrying) return;
    this.#shown = READS.filter((read) =>
      read === "status" ? isUnreachableReadError(this.statusError()) : this.#down.has(read),
    );
  }

  /** Whether `read`'s own failed-load panel gives way to the one panel. */
  hides(read: BackupRead): boolean {
    return this.#shown.includes(read);
  }

  notice() {
    return this.#shown.length
      ? html`<div class="card read-failed" data-test="backup-reads-failed">
          ${dashboardReadNotice({ code: "connection.failed" }, this.retry)}
        </div>`
      : nothing;
  }

  readonly retry = (): Promise<unknown> => {
    this.#retrying = true;
    // Each retry runs inside a promise, so a retry that throws cannot hold Try again.
    return Promise.allSettled(
      this.#shown.map((read) => new Promise((resolve) => resolve(this.retries[read]()))),
    ).finally(() => {
      this.#retrying = false;
      this.host.requestUpdate();
    });
  };
}
