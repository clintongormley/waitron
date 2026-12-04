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

export class CounterHandOver {
  readonly #handingOver = new Set<string>();

  constructor(private readonly actions: HandOverActions) {}

  async order(id: string, fromPaid = false): Promise<boolean | undefined> {
    if (this.#handingOver.has(id)) return;
    this.#handingOver.add(id);
    if (!fromPaid) this.actions.setError(undefined);
    // Keep the submission ID when a send that received no reply is retried.
    const submissionId = crypto.randomUUID();
    const session = this.actions.session();
    const live = () => session === this.actions.session();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let handedOver = false;
    try {
      await this.actions.resend(
        (signal) => this.actions.api().markCollected(id, submissionId, { signal }),
        limit.signal,
        live,
      );
      handedOver = true;
    } catch (error) {
      if (!live()) return false;
      const code = (error as { code?: string } | undefined)?.code;
      if (fromPaid) handedOver = code === "working_order.already_collected";
      else
        this.actions.setError(
          code !== undefined && HAND_OVER_REFUSALS.has(code) ? { code } : "waiting.hand_over_error",
        );
    } finally {
      limit.done();
      this.#handingOver.delete(id);
    }
    if (!live()) return false;
    await this.actions.refresh(handedOver ? "refresh.waiting_after_hand_over" : "refresh.waiting");
    return handedOver;
  }
}
