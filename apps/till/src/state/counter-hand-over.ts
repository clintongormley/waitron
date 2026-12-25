import { counterError, HAND_OVER_REFUSALS, profileZoneRefusal } from "./refusal-errors.js";
import type { TillApi } from "../api/client.js";
import type { StringKey } from "../i18n/strings.js";
import type { CounterError } from "./counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import { readyToHandOver } from "./counter-ready.js";

interface HandOverActions {
  api(): Pick<
    TillApi,
    "listCounterWaiting" | "markCollected" | "startCollectionNow" | "cancelRefundedCollection"
  >;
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

function cancelRefusal(error: unknown): CounterError | undefined {
  const { code, reason } = (error ?? {}) as { code?: string; reason?: unknown };
  if (code === "working_order.already_collected") return { code };
  return reason === "pending" ? "counter.collection_pending" : undefined;
}

export class CounterHandOver {
  readonly #handingOver = new Set<string>();
  #readyPayment?: { id: string; session: number };

  constructor(private readonly actions: HandOverActions) {}

  question?: string;

  opened(id: string, ready: boolean, ask = false): void {
    this.question = ready && ask ? id : undefined;
    this.#readyPayment = ready ? { id, session: this.actions.session() } : undefined;
  }

  loaded(id: string): void {
    if (this.#readyPayment?.id !== id) this.clear();
  }

  clear(): void {
    this.question = undefined;
    this.#readyPayment = undefined;
  }

  async afterPayment(id: string): Promise<void> {
    const visit = this.#readyPayment;
    if (visit?.id !== id || visit.session !== this.actions.session()) return;
    this.clear();

    const api = this.actions.api();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      // Another list refresh can overtake this one. Decide from this read's own result.
      const waiting = await api.listCounterWaiting({ signal: limit.signal });
      if (
        limit.signal.aborted ||
        api !== this.actions.api() ||
        visit.session !== this.actions.session()
      )
        return;
      const order = waiting.find((row) => row.id === id);
      if (order?.status === "settled" && readyToHandOver(order)) await this.order(id, true);
    } catch {
      // Paid remains available when the box cannot confirm the order is ready.
    } finally {
      limit.done();
    }
  }

  async sendCollection(
    command: "startCollectionNow" | "cancelRefundedCollection",
    id: string,
  ): Promise<boolean> {
    const session = this.actions.session();
    this.actions.setError(undefined);
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      await this.actions.api()[command](id, { signal: limit.signal });
    } catch (error) {
      if (session === this.actions.session())
        this.actions.setError(
          profileZoneRefusal(error) ?? cancelRefusal(error) ?? counterError(error, "sale.error"),
        );
      return false;
    } finally {
      limit.done();
      if (session === this.actions.session()) await this.actions.refresh("refresh.waiting");
    }
    return session === this.actions.session();
  }

  async order(
    id: string,
    fromPaid = false,
    confirmedUnsent?: readonly string[],
  ): Promise<true | HandOverRefusal | undefined> {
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
        (signal) => this.actions.api().markCollected(id, submissionId, { signal, confirmedUnsent }),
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
