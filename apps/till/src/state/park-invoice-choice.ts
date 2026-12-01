import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";
import type { CounterError } from "./counter-error.js";
import type { WorkingOrderStore } from "./working-order.js";
import { definitelyRefused } from "./write-answer.js";

/** This till's full-invoice choice for a Counter order; `saved` once the box holds it. */
export interface HeldInvoiceChoice {
  orderId: string;
  invoice: InvoiceRecipientDetail;
  saved?: true;
}

type ParkRequest = Parameters<TillApi["parkOrder"]>[0];

/** An add refused for the limit: on an empty basket there is nothing to remove, so it offers Full
 * invoice instead. */
export function overLimitError(
  limit: string,
  store: WorkingOrderStore,
  fullInvoices: boolean,
): CounterError {
  return store.lineCount === 0 && fullInvoices
    ? { overLimit: limit, fullInvoice: true }
    : { overLimit: limit };
}

/** `error`, unless it is an over-limit refusal, which a chosen full invoice answers. */
export function withoutOverLimit(error: CounterError | undefined): CounterError | undefined {
  return typeof error === "object" && "overLimit" in error ? undefined : error;
}

/** The box refuses a Counter order over the simplified-invoice limit that reaches it without its
 * customer, so a basket over the limit takes this till's unsaved full-invoice choice with it: in
 * its park, or saved ahead of an update of a saved order. Below the limit nothing changes. */
export class OverLimitChoice {
  /** Per order, what its first park whose answer never came carried (null: no choice). The box
   * answers a later park of the order with that one's order and ignores what the later one carries. */
  readonly #unanswered = new Map<string, HeldInvoiceChoice | null>();
  /** Choices a park or {@link saveFirst} saved, which a later save of the same choice skips. */
  readonly #carried = new WeakSet<HeldInvoiceChoice>();

  constructor(
    private readonly store: WorkingOrderStore,
    private readonly facts: () => {
      choice: HeldInvoiceChoice | undefined;
      limit: string | null;
    },
  ) {}

  #unsaved(orderId: string): HeldInvoiceChoice | undefined {
    const { choice, limit } = this.facts();
    return choice?.orderId === orderId &&
      choice.saved !== true &&
      limit !== null &&
      compareDecimal(this.store.total, decimal(limit)) > 0
      ? choice
      : undefined;
  }

  /** Parks `request`, carrying the choice when the basket is over the limit, and marks saved only
   * the choice the order was opened with. */
  async park(api: TillApi, request: ParkRequest): ReturnType<TillApi["parkOrder"]> {
    const carried = this.#unsaved(request.id);
    try {
      const parked = await api.parkOrder(
        carried === undefined ? request : { ...request, invoiceChoice: carried.invoice },
      );
      const opened = this.#unanswered.has(request.id) ? this.#unanswered.get(request.id) : carried;
      this.#unanswered.delete(request.id);
      if (carried !== undefined && opened === carried) {
        carried.saved = true;
        this.#carried.add(carried);
      }
      return parked;
    } catch (error) {
      if (!definitelyRefused(error) && !this.#unanswered.has(request.id))
        this.#unanswered.set(request.id, carried ?? null);
      throw error;
    }
  }

  /** Before an update takes a saved order over the limit, saves the choice with `save`; false when
   * the basket moved on meanwhile. */
  async saveFirst(
    orderId: string,
    save: () => Promise<number | undefined>,
    movedOn: () => boolean,
  ): Promise<boolean> {
    const choice = this.#unsaved(orderId);
    if (choice === undefined) return true;
    const revision = await save();
    this.#carried.add(choice);
    if (movedOn()) return false;
    if (revision !== undefined) this.store.markChoiceSaved(revision);
    return true;
  }

  carried(choice: HeldInvoiceChoice): boolean {
    return this.#carried.has(choice);
  }
}
