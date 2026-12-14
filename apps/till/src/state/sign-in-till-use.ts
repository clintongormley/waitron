import { signInClockAction, type SignInClockAction } from "@waitron/workforce/attendance-contract";
import type { TillApi } from "../api/client.js";
import { diag } from "../diagnostics.js";
import type { ClockingSnapshot } from "./clocking.js";

/**
 * Whether this sign-in still owes its till-use record: "held" when the PIN login held it back for
 * the clock-in prompt, "unknown" when no login reply came with this sign-in (a reload's restore, a
 * Retry, a profile switch), "none" once it is recorded or dropped.
 */
type Owed = "held" | "unknown" | "none";

export class SignInTillUse {
  #owed: Owed = "none";

  constructor(private readonly api: () => Pick<TillApi, "noteTillUse">) {}

  /** `deferred` is the login reply's answer for this sign-in, or undefined without one. */
  begin(deferred: boolean | undefined): void {
    this.#owed = deferred === undefined ? "unknown" : deferred ? "held" : "none";
  }

  /** I'm not working is offered only for a sign-in the login did not already record. */
  get skippable(): boolean {
    return this.#owed !== "none";
  }

  drop(): void {
    this.#owed = "none";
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
    if (clock.reading || clock.state === null) return;
    if (page !== "in" || signInClockAction(clock.state) !== "in") this.release();
  }
}
