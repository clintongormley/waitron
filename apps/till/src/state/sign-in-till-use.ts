import type { TillApi } from "../api/client.js";
import { diag } from "../diagnostics.js";

/** A sign-in's till use that the login held back until the person answered the clock-in prompt. */
export class SignInTillUse {
  #owed = false;

  constructor(private readonly api: () => Pick<TillApi, "noteTillUse">) {}

  hold(owed: boolean): void {
    this.#owed = owed;
  }

  drop(): void {
    this.#owed = false;
  }

  /** Starts the request without waiting for it; a failure is only logged. */
  record(): void {
    this.#owed = false;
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
    if (this.#owed) this.record();
  }
}
