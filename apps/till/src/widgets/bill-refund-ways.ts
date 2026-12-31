import { compareDecimal, decimal } from "@waitron/shared";
import { html, type LitElement, type TemplateResult } from "lit";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import type { RefundAsk, RefundSubmission } from "../state/bill-payment.js";
import {
  bookingCard,
  outsideNote,
  paidByCard,
  refundChoices as sharedChoices,
  uncountedCash,
  whoseMoney,
} from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { sumOf } from "./give-back-result.js";
import { cashPayoutRefusal } from "./refund-payout.js";

type Way = RefundDestination["method"];
type Paid = Pick<
  BillPaymentView,
  "id" | "method" | "entry" | "cardLast4" | "payer" | "uncountedCash"
>;

/** The ways on a device whose cash back for money that was not paid in cash the box refuses
 * (`drawer.no_printer`): Cash gives back only what was paid in cash. */
export function waysWithoutDrawer(
  offers: readonly RefundDestination[],
  payments: readonly Paid[],
): RefundDestination[] {
  return offers.map((offer) => {
    if (offer.method !== "cash") return offer;
    const all = offer.shares ?? [{ paymentId: offer.paymentId!, amount: offer.maximum }];
    const shares = all.filter((share) =>
      payments.some(({ id, method }) => id === share.paymentId && method === "cash"),
    );
    if (shares.length === all.length) return offer;
    if (!shares.length)
      return { ...offer, available: false, reason: { code: "drawer.no_printer" } };
    return { ...offer, shares, maximum: sumOf(shares.map(({ amount }) => amount)) };
  });
}

/** What a window says while a refund that no answer came back for may have succeeded. */
export const maybeRefunded = (sent?: object) => (sent ? t("bill_refund.unconfirmed") : "");

/** The card an unanswered refund was sent back to. */
export function refundedCard(payments: readonly Paid[], sent?: RefundSubmission | null) {
  if (!sent?.unconfirmed || sent.request.outside || sent.request.cashInstead) return undefined;
  const own = (paid: Paid) => paidByCard(paid) && paid.id === JSON.parse(sent.key)[1];
  return payments.find(own)?.id;
}

/** The way a refund opens on: the way of one that has no answer yet, or, when a booking's
 * payment goes back first, the card that paid it, else outside Waitron. */
export function openingWay(
  offers: readonly RefundDestination[],
  payments: readonly Paid[],
  payment?: Paid,
  sent?: RefundSubmission,
): RefundDestination | undefined {
  const card = refundedCard(payments, sent);
  const to = card ? "card" : sent?.request.outside ? "outside_waitron" : "cash";
  const same = (o: RefundDestination) => o.method === to && (!card || o.paymentId === card);
  const again = sent && offers.find((offer) => offer.available && same(offer));
  if (again) return again;
  const cash = offers.find(({ method }) => method === "cash");
  const id = cash?.paymentId ?? cash?.shares?.[0]?.paymentId;
  const first = payments.find((paid) => paid.id === id) ?? payment;
  const outside =
    first?.method === "booking_advance" &&
    offers.find(({ method }) => method === "outside_waitron");
  return bookingCard(offers, first) || outside || offers.find(({ available }) => available);
}

export function refundChoices(
  offers: readonly RefundDestination[],
  payments: readonly Paid[],
  chosen: string,
  busy: boolean,
  choose: (offer: RefundDestination) => void,
  requested?: string | null,
  afterCash?: TemplateResult,
  history?: { payments: readonly BillPaymentView[]; timeZone?: string },
  afterOutside?: TemplateResult,
  showBookingPayer = false,
) {
  const ways = sharedChoices(offers, payments, {
    locale: currentLocale(),
    history,
    chosen,
    busy,
    choose,
    requested,
    afterCash: chosen === "cash" ? afterCash : undefined,
    afterOutside: chosen === "outside_waitron" ? afterOutside : undefined,
    reason: (code) => cashPayoutRefusal(code) ?? codeMessage(code),
    detail: whoseMoney(payments, currentLocale(), requested, showBookingPayer),
  });
  return noteWithWay(ways, chosen === "outside_waitron" && offers.length === 1);
}

/** The only way and its note stay together, clear of the gap between the window's parts. */
export const noteWithWay = (ways: TemplateResult, alone: boolean) =>
  alone ? html`<div>${ways}</div>` : ways;

export function sentNote(way: string, note: string): { outsideNote?: string } {
  const outsideNote = way === "outside_waitron" && note.trim();
  return outsideNote ? { outsideNote } : {};
}

/** Where a bill's refund sends the money. */
export class BillRefundWays<P extends Paid = BillPaymentView> {
  #way: Way = "cash";
  #note = "";

  constructor(
    private readonly host: Pick<LitElement, "requestUpdate"> & {
      payment: P;
      historyPayments?: readonly BillPaymentView[];
      timeZone?: string;
      takesCash: boolean;
      noDrawer?: boolean;
      busy: boolean;
      unanswered?: RefundAsk;
      inDoubt?: RefundSubmission;
      overpaid?: {
        payments: readonly P[];
        /** Every payment on the bill, to name whose money each way gives back. */
        onBill?: readonly P[];
        destinations?: readonly RefundDestination[];
      };
    },
    private readonly requested: () => string | null,
    private readonly chosen: (payment?: P) => void,
    private readonly noted: () => void = () => {},
  ) {}

  get way(): Way {
    if (this.#way !== "cash") return this.#way;
    return this.offers().find(({ available }) => available)?.method ?? "cash";
  }
  set way(value: Way) {
    this.#way = value;
    this.host.requestUpdate();
  }

  /** A note sent with a refund that has no answer yet stays as sent. */
  get note(): string {
    const { unanswered } = this.host;
    return unanswered?.outside ? (unanswered.outsideNote ?? "") : this.#note;
  }
  set note(value: string) {
    this.#note = value;
    this.host.requestUpdate();
  }

  get outsideNote() {
    return sentNote(this.way, this.note);
  }

  get #payments(): readonly P[] {
    return this.host.overpaid?.payments ?? [this.host.payment];
  }

  reset() {
    this.#note = "";
    const { payment, inDoubt } = this.host;
    this.#way = openingWay(this.offers(), this.#payments, payment, inDoubt)?.method ?? "cash";
  }

  /** What this device may offer; `most` is each way's limit where the box names no ways. */
  offers(most = "0.00"): RefundDestination[] {
    const { payment, overpaid, takesCash } = this.host;
    const here = { maximum: most, available: true, reason: null, paymentId: payment.id };
    const own: Way[] = [
      "cash",
      ...(paidByCard(payment) ? (["card"] as const) : []),
      "outside_waitron",
    ];
    const offers = (overpaid?.destinations ?? own.map((method) => ({ ...here, method }))).filter(
      ({ method }) => method !== "cash" || takesCash,
    );
    return this.host.noDrawer ? waysWithoutDrawer(offers, this.#payments) : offers;
  }

  #selected() {
    return this.offers().find(
      ({ method, paymentId }) =>
        method === this.way && (method !== "card" || paymentId === this.host.payment.id),
    );
  }

  partAmount(): string | null {
    const requested = this.requested();
    if (!this.host.overpaid?.destinations || !requested) return requested;
    const offer = this.#selected();
    if (!offer?.available) return null;
    return compareDecimal(decimal(requested), decimal(offer.maximum)) > 0
      ? offer.maximum
      : requested;
  }

  uncounted(amount: string): boolean {
    const cash = this.offers(amount).find(({ method }) => method === "cash");
    return !!cash && uncountedCash(this.#payments, cash, amount);
  }

  cashPayout(): boolean {
    return this.way === "cash" && paidByCard(this.host.payment);
  }

  /** What the request says of the chosen way. */
  ask() {
    if (this.cashPayout()) return { cashInstead: true as const };
    if (this.way !== "outside_waitron") return {};
    const split = this.#selected()?.shares && { split: true as const };
    return { outside: true as const, ...split, ...this.outsideNote };
  }

  render(most: string, afterCash?: TemplateResult, showBookingPayer = false) {
    const { payment, overpaid, busy } = this.host;
    const note = outsideNote({
      locale: currentLocale(),
      value: this.note,
      busy: busy || !!this.host.unanswered?.outside,
      change: (value) => {
        this.note = value;
        this.noted();
      },
    });
    return refundChoices(
      this.offers(most),
      overpaid?.onBill ?? this.#payments,
      this.way === "card" ? payment.id : this.way,
      busy,
      (offer) => {
        this.way = offer.method;
        const other = overpaid?.payments.find((p) => p.id === offer.paymentId);
        this.chosen(other?.id === payment.id ? undefined : other);
      },
      overpaid?.destinations ? this.requested() : null,
      afterCash,
      this.host.historyPayments && {
        payments: this.host.historyPayments,
        timeZone: this.host.timeZone,
      },
      note,
      showBookingPayer,
    );
  }
}
