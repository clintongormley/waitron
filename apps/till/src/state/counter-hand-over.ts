import { HAND_OVER_REFUSALS } from "./refusal-errors.js";
import type { TillApi } from "../api/client.js";
import type { StringKey } from "../i18n/strings.js";
import type { CounterError } from "./counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";

interface HandOverActions {
  api(): Pick<TillApi, "markCollected">;
  session(): number;
  resend(
    send: (signal: AbortSignal) => Promise<void>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<void>;
  setError(error: CounterError | undefined): void;
  refresh(key: StringKey): Promise<void>;
}

export type HandOverRefusal = { code: string } | "waiting.hand_over_error";

export class CounterHandOver {
  readonly #handingOver = new Set<string>();

  constructor(private readonly actions: HandOverActions) {}

  async order(id: string, fromPaid = false): Promise<true | HandOverRefusal | undefined> {
    if (this.#handingOver.has(id)) return;
    this.#handingOver.add(id);
    if (!fromPaid) this.actions.setError(undefined);
    // Keep the submission ID when a send that received no reply is retried.
    const submissionId = crypto.randomUUID();
    const session = this.actions.session();
    const live = () => session === this.actions.session();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let refusal: HandOverRefusal | undefined;
    try {
      await this.actions.resend(
        (signal) => this.actions.api().markCollected(id, submissionId, { signal }),
        limit.signal,
        live,
      );
    } catch (error) {
      if (!live()) return;
      const code = (error as { code?: string } | undefined)?.code;
      const known = code !== undefined && HAND_OVER_REFUSALS.has(code);
      if (!fromPaid || code !== "working_order.already_collected") {
        refusal = known ? { code } : "waiting.hand_over_error";
        if (!fromPaid) this.actions.setError(refusal);
      }
    } finally {
      limit.done();
      this.#handingOver.delete(id);
    }
    if (!live()) return;
    await this.actions.refresh(
      refusal === undefined ? "refresh.waiting_after_hand_over" : "refresh.waiting",
    );
    return live() ? (refusal ?? true) : undefined;
  }
}
