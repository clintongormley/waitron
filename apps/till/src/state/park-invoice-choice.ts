import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";
import type { storedInvoiceOf } from "./bill-state.js";
import type { CounterError } from "./counter-error.js";
import type { WorkingOrderStore } from "./working-order.js";
import { overLimitOf } from "./refusal-errors.js";
import { definitelyRefused } from "./write-answer.js";
import type { HeldOrder } from "../api/orders-api.js";
import type { KitchenNoteSnapshot } from "../api/order-types.js";

/** This till's full-invoice choice for a Counter order; `saved` once the box holds it. */
export interface HeldInvoiceChoice {
  orderId: string;
  invoice: InvoiceRecipientDetail;
  saved?: true;
}

export function placementInvoiceKey(invoiceChoice: HeldInvoiceChoice | undefined, id: string) {
  const choice = invoiceChoice?.orderId === id ? invoiceChoice.invoice : undefined;
  const delivery = choice?.delivery;
  return choice === undefined
    ? undefined
    : JSON.stringify([
        choice.invoiceType,
        choice.recipient.taxId,
        choice.recipient.identifierType ?? "tax-number",
        choice.recipient.identifierCountryCode ?? "ES",
        choice.recipient.legalName,
        choice.recipient.address,
        choice.recipient.countryCode,
        delivery?.medium ?? null,
        delivery?.medium === "a4"
          ? delivery.pagePrinterId
          : delivery?.medium === "email"
            ? delivery.recipient
            : null,
      ]);
}

type ParkRequest = Parameters<TillApi["parkOrder"]>[0];

/** The refusal Pay, Send and Hold show for a Counter basket over `limit` with no full-invoice
 * choice, which the box would refuse; undefined when the basket may go on. */
export function overLimitRefusal(
  limit: string | null,
  total: Decimal,
  fullInvoices: boolean,
  chosen: boolean,
): Extract<CounterError, { orderOverLimit: string }> | undefined {
  if (limit === null || chosen || compareDecimal(total, decimal(limit)) <= 0) return undefined;
  return orderOverLimit(limit, fullInvoices);
}

/** The refusal {@link overLimitRefusal} gives, for the box's own refusal of a save as over the
 * limit, which the till's figure for the basket can miss: an edit can end a held discount. */
export function boxOverLimitRefusal(
  error: unknown,
  fullInvoices: boolean,
): Extract<CounterError, { orderOverLimit: string }> | undefined {
  const over = overLimitOf(error);
  return over === undefined
    ? undefined
    : { ...orderOverLimit(over.overLimit, fullInvoices), byBox: true };
}

function orderOverLimit(
  limit: string,
  fullInvoices: boolean,
): Extract<CounterError, { orderOverLimit: string }> {
  return fullInvoices ? { orderOverLimit: limit, fullInvoice: true } : { orderOverLimit: limit };
}

/** Whether the box takes a save of `store`'s saved order over the limit: one with no unsaved change,
 * or one whose lines' sum does not rise above `savedSum`, as the box refuses only a raise
 * (`refuseOrderOverSimplifiedLimit`, which compares its own stored totals). */
export function savesWithoutRaise(
  store: Pick<WorkingOrderStore, "persisted" | "dirty" | "savedSum" | "total">,
): boolean {
  return (
    store.persisted &&
    (!store.dirty ||
      (store.savedSum !== undefined && compareDecimal(store.total, store.savedSum) <= 0))
  );
}

/** `error`, unless it is the refusal {@link overLimitRefusal} gives and the basket is within its
 * limit: by `expected`, the till's estimate of the box's total, for the till's own refusal; by
 * `total`, for the box's ({@link boxOverLimitRefusal}), which the estimate missed. */
export function unlessWithinLimit(
  error: CounterError | undefined,
  expected: Decimal,
  total: Decimal,
): CounterError | undefined {
  return typeof error === "object" &&
    "orderOverLimit" in error &&
    compareDecimal(error.byBox === true ? total : expected, decimal(error.orderOverLimit)) <= 0
    ? undefined
    : error;
}

/** Whether {@link unlessWithinLimit} takes `error` down for `store`'s totals. */
export const withinLimit = (
  error: CounterError | undefined,
  store: { expectedTotal: Decimal; total: Decimal },
): boolean =>
  error !== undefined && unlessWithinLimit(error, store.expectedTotal, store.total) === undefined;

/** `error`, unless it is an over-limit refusal, which a chosen full invoice answers. */
export function withoutOverLimit(error: CounterError | undefined): CounterError | undefined {
  return typeof error === "object" && ("overLimit" in error || "orderOverLimit" in error)
    ? undefined
    : error;
}

/** The box refuses a Counter order over the simplified-invoice limit that reaches it without its
 * customer, so a basket over the limit takes this till's unsaved full-invoice choice with it: in
 * its park, or saved ahead of an update of a saved order. Below the limit nothing changes. */
export class OverLimitChoice {
  /** Choices a park or {@link saveFirst} saved, which a later save of the same choice skips. */
  readonly #carried = new WeakSet<HeldInvoiceChoice>();

  constructor(
    private readonly store: WorkingOrderStore,
    private readonly facts: () => {
      choice: HeldInvoiceChoice | undefined;
      limit: string | null;
      /** What the box held when the basket's order was last read. */
      stored: ReturnType<typeof storedInvoiceOf> | undefined;
    },
  ) {}

  pendingChoice(id: string): boolean {
    const { choice } = this.facts();
    return choice?.orderId === id && choice.saved !== true;
  }

  canParkChoice(id: string): boolean {
    return !this.pendingChoice(id) || (!this.store.persisted && this.#unsaved(id) !== undefined);
  }

  #unsaved(orderId: string): HeldInvoiceChoice | undefined {
    const { choice, limit } = this.facts();
    return choice?.orderId === orderId &&
      choice.saved !== true &&
      limit !== null &&
      compareDecimal(this.store.total, decimal(limit)) > 0
      ? choice
      : undefined;
  }

  /** The order and basket of the first park that may have opened the order, refused by no answer,
   * and the kitchen notes of every such park. */
  #opened?: { id: string; basket: string; notes: Set<string | null> };

  /** Parks `request`, carrying the choice when the basket is over the limit. A replay holds what
   * the earlier park carried, so the choice stays unsaved for the ordinary save to send; `behind`
   * when that earlier park may have held another basket, which the box kept. */
  async park(
    api: TillApi,
    request: ParkRequest,
  ): Promise<Awaited<ReturnType<TillApi["parkOrder"]>> & { behind: boolean }> {
    if (this.store.unplaced) request = { ...request, unplaced: true };
    const carried = this.#unsaved(request.id);
    const basket = JSON.stringify([
      request.lines,
      request.label ?? null,
      request.dining,
      request.kitchenNote ?? null,
      request.allergy,
    ]);
    if (this.#opened?.id !== request.id) this.#opened = undefined;
    let parked: Awaited<ReturnType<TillApi["parkOrder"]>>;
    try {
      parked = await api.parkOrder(
        carried === undefined ? request : { ...request, invoiceChoice: carried.invoice },
      );
    } catch (error) {
      if (!definitelyRefused(error)) {
        this.#opened ??= { id: request.id, basket, notes: new Set() };
        this.#opened.notes.add(request.kitchenNote ?? null);
      }
      throw error;
    }
    if (carried !== undefined && parked.replayed !== true) {
      carried.saved = true;
      this.#carried.add(carried);
    }
    return { ...parked, behind: parked?.replayed === true && this.#opened?.basket !== basket };
  }

  /** Whether `note`, the box's kitchen note for the order `id`, is as a park that may have opened
   * the order left it: never written, or written once with that park's note, as the park writes it
   * from revision 0 (`apps/server/src/working-order-open.ts`). */
  keptOpeningNote(id: string, note: Pick<KitchenNoteSnapshot, "note" | "revision">): boolean {
    return (
      note.revision === 0 ||
      (note.revision === 1 && this.#opened?.id === id && this.#opened.notes.has(note.note))
    );
  }

  /** Before an update takes a saved order over the limit, saves the choice with `save`; false when
   * the basket moved on meanwhile. */
  async saveFirst(
    api: TillApi,
    orderId: string,
    save: () => Promise<number | undefined>,
    movedOn: () => boolean,
  ): Promise<boolean> {
    const choice = this.#unsaved(orderId);
    if (choice === undefined) return true;
    const before = this.store.revision;
    let revision: number | undefined;
    try {
      revision = await save();
      this.#carried.add(choice);
    } catch (error) {
      revision = await this.#landed(api, orderId, choice, before, error);
      if (revision === undefined) throw error;
    }
    if (movedOn()) return false;
    if (revision !== undefined) this.store.markChoiceSaved(revision);
    return true;
  }

  /** The box's revision when a save whose answer was lost, or refused as out of date, may have
   * landed: the order last read did not hold this choice, and the box now holds it, as {@link names}
   * compares, exactly one revision on. The update then sent at that revision is refused if the
   * box's revision has moved since this read (`requireEditableOrder`,
   * `apps/server/src/working-order-edit-state.ts`).
   * The choice stays unsaved so the ordinary save sends it whole. */
  async #landed(
    api: TillApi,
    orderId: string,
    choice: HeldInvoiceChoice,
    before: number,
    error: unknown,
  ): Promise<number | undefined> {
    const code = (error as { code?: unknown } | null | undefined)?.code;
    if (definitelyRefused(error) && code !== "working_order.out_of_date") return undefined;
    const stored = this.facts().stored;
    if (stored?.orderId !== orderId || names(stored, choice)) return undefined;
    const order = await api.retrieveWorkingOrder(orderId).catch(() => undefined);
    return order?.revision === before + 1 && names(order, choice) ? order.revision : undefined;
  }

  /** Pay sends its choice each time it opens, even one another path saved (the two-Pay-windows case
   * in till-app-counter-payment-window.test.ts); it skips only one the park or early save sent. */
  carried(choice: HeldInvoiceChoice): boolean {
    return this.#carried.has(choice);
  }
}

type BoxInvoice = Pick<HeldOrder, "invoiceType" | "recipient" | "invoiceDelivery">;

/** The box holds `choice` as the invoice-choice save writes it: a full invoice, every field of its
 * customer, and every field of the delivery the choice sets but its device, which the box writes as
 * the device that saved it, or no delivery when the choice sets none. */
function names(held: BoxInvoice, choice: HeldInvoiceChoice): boolean {
  const { recipient, delivery } = choice.invoice;
  return (
    held.invoiceType === "F1" &&
    held.recipient !== undefined &&
    holds(held.recipient, recipient) &&
    holds(recipient, held.recipient) &&
    (delivery === undefined
      ? held.invoiceDelivery === undefined
      : held.invoiceDelivery !== undefined &&
        holds(held.invoiceDelivery, { ...delivery, deviceId: undefined }))
  );
}

/** Every field `part` sets holds the same value in `whole`. */
function holds(whole: object, part: object): boolean {
  const fields = new Map(Object.entries(whole));
  return Object.entries(part).every(
    ([key, value]) => value === undefined || fields.get(key) === value,
  );
}
