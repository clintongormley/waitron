import { TickingClock } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { codeOf } from "../i18n/codes.js";
import type { DashboardApi } from "./client.js";

export const PAIRING_RENEW_MS = 60_000;
export type PairingHoldStatus = "idle" | "held" | "lapsed" | "failed";

/** Codes after which renewing again cannot succeed: the hold or the login is gone. */
const FINAL = new Set([
  "device.pairing_hold_lapsed",
  "management_session.required",
  "management_session.expired",
  "authorization.not_permitted",
  "person.suspended",
]);

/**
 * Holds the venue's join window open while one dashboard dialog is open. When `stop` is handed an
 * unanswered save, the hold is not renewed but is released only once that save answers. `status`
 * goes to `idle` at `stop` either way.
 * `onChange` is told of each status change; a change to `held` carries the taken hold's lapse, so a
 * screen can show it before its own read of the window answers.
 */
export class PairingHold {
  #holdId: string | null = null;
  #status: PairingHoldStatus = "idle";
  #epoch = 0;
  readonly #renewal: TickingClock;

  constructor(
    host: ReactiveControllerHost,
    private readonly api: () => DashboardApi,
    private readonly onChange: (
      status: PairingHoldStatus,
      errorCode: string | null,
      openUntil: string | null,
    ) => void,
    renewMs = PAIRING_RENEW_MS,
  ) {
    this.#renewal = new TickingClock(host, renewMs, undefined, {
      startOnConnect: false,
      onTick: () => void this.#renew(),
    });
  }

  get holdId(): string | null {
    return this.#holdId;
  }

  get status(): PairingHoldStatus {
    return this.#status;
  }

  async start(): Promise<void> {
    if (this.#holdId !== null) this.stop();
    const epoch = ++this.#epoch;
    try {
      const { holdId, openUntil } = await this.api().takePairingHold();
      if (epoch !== this.#epoch) {
        this.#release(holdId);
        return;
      }
      this.#holdId = holdId;
      this.#set("held", null, openUntil);
      this.#renewal.start();
    } catch (error) {
      if (epoch === this.#epoch) this.#set("failed", codeOf(error));
    }
  }

  /**
   * Given `until`, the hold is released once `until` settles, not before, since releasing it ends
   * every claim checked under it. A failed release is ignored: the server lets an unrenewed hold
   * lapse on its own.
   */
  stop(until?: Promise<unknown>): void {
    this.#epoch++;
    this.#renewal.stop();
    const holdId = this.#holdId;
    this.#holdId = null;
    if (holdId !== null) {
      if (until === undefined) this.#release(holdId);
      else {
        const release = (): void => this.#release(holdId);
        void until.then(release, release);
      }
    }
    if (this.#status !== "idle") this.#set("idle", null);
  }

  #release(holdId: string): void {
    void this.api()
      .releasePairingHold(holdId)
      .catch(() => undefined);
  }

  async #renew(): Promise<void> {
    const holdId = this.#holdId;
    if (holdId === null) return;
    const epoch = this.#epoch;
    try {
      // Test stubs have no `background`; the real client always does.
      const api = this.api();
      await (api.background ?? api).renewPairingHold(holdId);
    } catch (error) {
      const code = codeOf(error);
      if (epoch !== this.#epoch || !FINAL.has(code)) return;
      this.#renewal.stop();
      this.#holdId = null;
      this.#set(code === "device.pairing_hold_lapsed" ? "lapsed" : "failed", code);
    }
  }

  #set(status: PairingHoldStatus, errorCode: string | null, openUntil: string | null = null): void {
    this.#status = status;
    this.onChange(status, errorCode, openUntil);
  }
}
