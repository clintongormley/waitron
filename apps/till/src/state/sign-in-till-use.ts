import { signInClockAction, type SignInClockAction } from "@waitron/workforce/attendance-contract";
import type { TillApi } from "../api/client.js";
import { diag } from "../diagnostics.js";
import type { ClockingSnapshot } from "./clocking.js";

/**
 * Whether this sign-in still owes its till-use record: "held" when the PIN login held it back for
 * the clock-in prompt, "unknown" when no login reply came with this sign-in (a reload's restore, a
 * profile switch), "none" when the login recorded it, once it is recorded, once I'm not working or
 * a made clock-in dropped it, and before any sign-in.
 */
type Owed = "held" | "unknown" | "none";

export class SignInTillUse {
  #owed: Owed = "none";
  #clockingIn = false;

  constructor(private readonly api: () => Pick<TillApi, "noteTillUse">) {}

  /** `deferred` is the login reply's answer for this sign-in, or undefined without one. */
  begin(deferred: boolean | undefined): void {
    this.#owed = deferred === undefined ? "unknown" : deferred ? "held" : "none";
    this.#clockingIn = false;
  }

  /** The `begin` argument that carries this sign-in's state into a restart of the same sign-in. */
  get deferred(): boolean | undefined {
    return this.#owed === "unknown" ? undefined : this.#owed === "held";
  }

  /** I'm not working is offered only while the record is held back or unknown. */
  get skippable(): boolean {
    return this.#owed !== "none";
  }

  drop(): void {
    this.#owed = "none";
  }

  /** The record stays owed until a clock-in is made, so a refused or lost one leaves the choice
   * open; until it settles, its own state change must not release the record. */
  clockingIn(): void {
    this.#clockingIn = true;
  }

  clockInSettled(made: boolean): void {
    this.#clockingIn = false;
    if (made) this.drop();
  }

  notNow(): void {
    if (this.#owed !== "none") this.record();
  }

  /** Starts the request without waiting for it; a failure is only logged. */
  record(): void {
    this.#owed = "none";
    this.api()
      .noteTillUse()
      .catch((error: unknown) => {
        const code = (error as { code?: unknown } | null | undefined)?.code;
        diag.record(
          "warn",
          "till_use.request_failed",
          typeof code === "string"
            ? { code }
            : { errorType: error instanceof Error ? error.name : "Unknown" },
        );
      });
  }

  release(): void {
    if (this.#owed === "held") this.record();
  }

  /** Sends a held-back record once a settled read shows the prompt is not, or no longer, asking to
   * clock in. */
  follow(page: SignInClockAction | false, clock: ClockingSnapshot): void {
    if (this.#clockingIn || clock.reading || clock.state === null) return;
    if (page !== "in" || signInClockAction(clock.state) !== "in") this.release();
  }
}
