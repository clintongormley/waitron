import type { PayInvoice } from "../widgets/pay-invoice-line.js";
import type { PayPrinter } from "./pay-equipment.js";

/** What the run reads from a payment just taken: `paymentId` names it when the answer did; a card
 * still at the reader holds `pending`; `settled` marks a card the balance already included. */
export interface ShareTaken {
  paymentId?: string;
  pending?: string;
  settled?: true;
}

export interface PaidShare {
  /** What the share applied to the bill, tip left out: its payment's record once the bill lists
   * it, as a reader may capture another amount than the one sent. */
  readonly amount: string;
  readonly method: "card" | "cash";
  readonly tip: string;
  readonly state: "received" | "card";
  /** The bill's payment it is, when the answer named it. */
  readonly paymentId?: string;
  /** The guest asked for a receipt of their own. */
  readonly ownReceipt?: true;
  /** The device's receipt printer when the payment was received, or for a card still at the
   * reader when it was answered; unset if its equipment was not read then. */
  readonly printer?: PayPrinter;
  /** The full invoice sent with the payer's own receipt; unset for a receipt. */
  readonly invoice?: PayInvoice;
}

type Paid = { -readonly [K in keyof PaidShare]: PaidShare[K] };

/** The equal shares paid in a row in one opening of Pay: `of` is the count the
 * first was split among. A card still in progress counts as paid; one later declined ends the run,
 * since it may leave its share owing. */
export class ShareRun {
  #of: number | null = null;
  #paid: Paid[] = [];
  #cards = new Map<ShareTaken, Paid>();
  #sending: {
    of: number;
    applied: string;
    method: "card" | "cash";
    tip: string;
    ownReceipt: boolean;
    invoice: PayInvoice | null;
  } | null = null;

  get of(): number | null {
    return this.#of;
  }

  get paidCount(): number {
    return this.#paid.length;
  }

  /** The guests still to pay in the run, 0 outside one. */
  get left(): number {
    return this.#of === null ? 0 : this.#of - this.#paid.length;
  }

  get paid(): readonly PaidShare[] {
    return this.#paid.map((share) => ({ ...share }));
  }

  get cardInProgress(): boolean {
    return this.#cards.size > 0;
  }

  /** Whether `taken` is a card the run counted while it was still in progress. */
  counts(taken: ShareTaken): boolean {
    return this.#cards.has(taken);
  }

  /** The payment about to be sent: a share split among `shareOf`, or null for any other, with the
   * full invoice its own receipt asks for. A null `ownReceipt` is the same request sent again,
   * which keeps what it first asked. */
  sending(
    shareOf: number | null,
    applied: string,
    method: "card" | "cash",
    tip: string,
    ownReceipt: boolean | null,
    invoice: PayInvoice | null = null,
  ): void {
    const own = ownReceipt ?? this.#sending?.ownReceipt ?? false;
    const sent = ownReceipt === null ? (this.#sending?.invoice ?? null) : invoice;
    this.#sending =
      shareOf === null
        ? null
        : { of: shareOf, applied, method, tip, ownReceipt: own, invoice: own ? sent : null };
  }

  /** Only the payment answered after `sending` counts, so an earlier answer counts nothing. */
  taken(taken: ShareTaken, printer: PayPrinter | null = null): void {
    const sent = this.#sending;
    this.#sending = null;
    if (taken.settled === true) return;
    if (sent === null) return this.end();
    if (this.#of === null || this.left !== sent.of) {
      this.end();
      this.#of = sent.of;
    }
    const entry: Paid = {
      amount: sent.applied,
      method: sent.method,
      tip: sent.tip,
      state: taken.pending === undefined ? "received" : "card",
      ...(taken.paymentId === undefined ? {} : { paymentId: taken.paymentId }),
      ...(sent.ownReceipt ? { ownReceipt: true as const } : {}),
      ...(printer === null ? {} : { printer }),
      ...(sent.invoice === null ? {} : { invoice: sent.invoice }),
    };
    this.#paid.push(entry);
    if (taken.pending !== undefined) this.#cards.set(taken, entry);
  }

  /** A card the run counted while in progress was charged. `printer` is the device's receipt printer
   * when the till learns of it, as the box chooses the printer only once the card goes through. */
  received(taken: ShareTaken, printer: PayPrinter | null): void {
    const entry = this.#cards.get(taken);
    if (entry === undefined) return;
    entry.state = "received";
    if (printer === null) delete entry.printer;
    else entry.printer = printer;
    this.#cards.delete(taken);
  }

  /** Each paid guest's amount and tip as the bill's payment `id` recorded them. */
  recorded(payments: readonly { id: string; applied: string; tip: string }[]): void {
    for (const entry of this.#paid) {
      const payment = payments.find(({ id }) => id === entry.paymentId);
      if (payment === undefined) continue;
      entry.amount = payment.applied;
      entry.tip = payment.tip;
    }
  }

  /** The run's count chosen again, its guests paid kept; outside a run, nothing. */
  regroup(of: number): void {
    if (this.#of !== null) this.#of = of;
  }

  /** Ends the run; a payment being sent then counts nothing when it is answered. */
  end(): void {
    this.#sending = null;
    this.#of = null;
    this.#paid = [];
    this.#cards.clear();
  }
}
