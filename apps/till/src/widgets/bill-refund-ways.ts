import { compareDecimal, decimal } from "@waitron/shared";
import { css, type LitElement, type TemplateResult } from "lit";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { refundChoices as sharedChoices, refundMaximum } from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { sumOf } from "./give-back-result.js";
import { cashPayoutRefusal, payoutParts } from "./refund-payout.js";

type Way = RefundDestination["method"];
type Paid = Pick<BillPaymentView, "id" | "method" | "cardLast4" | "payer" | "uncountedCash">;

export const refundWayStyles = css`
  [data-how] wt-choice-tile::part(detail) {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
  }
`;

/** Whose money each way gives back of `requested`, named when the ways differ, or when it is the
 * guests' on a bill headed by a booking's customer, `heading`. */
function whoseMoney(
  offers: readonly RefundDestination[],
  payments: readonly Paid[],
  requested?: string | null,
  heading?: string | null,
) {
  const names = offers.map((offer) => {
    const most = refundMaximum(offer.maximum, requested);
    const from = payoutParts(payments, offer, most, "as-offered").flatMap(
      ({ payment }) => payment ?? [],
    );
    if (!from.length) return "";
    const booked = from.filter(({ method }) => method === "booking_advance");
    const all = booked.length === from.length;
    if (all && !booked.some((paid) => paid.payer)) return t("bill_pay.method_booking");
    const payer = [
      ...new Set(booked.map((paid) => paid.payer || t("bill_pay.method_booking"))),
    ].join(" · ");
    if (all) return fill(t("refund_payout.paid_booking"), { payer });
    return [t("refund_payout.paid_guests"), payer].filter(Boolean).join(" · ");
  });
  const differ = new Set(names.filter(Boolean)).size > 1;
  const booked = !!heading && payments.some(({ payer }) => payer === heading);
  return (offer: RefundDestination) => {
    const name = names[offers.indexOf(offer)]!;
    return differ || (booked && name === t("refund_payout.paid_guests")) ? name : "";
  };
}

export const uncountedCash = (
  payments: readonly Paid[],
  cash: RefundDestination,
  amount: string,
): boolean =>
  payoutParts(payments, cash, amount, "as-offered").every(({ payment }) => payment?.uncountedCash);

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

/** The way a refund opens on: outside Waitron when a booking's payment, which no till took, goes
 * back first. */
export function openingWay(
  offers: readonly RefundDestination[],
  payments: readonly Paid[],
  payment?: Paid,
): RefundDestination | undefined {
  const cash = offers.find(({ method }) => method === "cash");
  const id = cash?.paymentId ?? cash?.shares?.[0]?.paymentId;
  const first = payments.find((paid) => paid.id === id) ?? payment;
  const outside =
    first?.method === "booking_advance" &&
    offers.find(({ method }) => method === "outside_waitron");
  return outside || offers.find(({ available }) => available);
}

export function refundChoices(
  offers: readonly RefundDestination[],
  payments: readonly Paid[],
  chosen: string,
  busy: boolean,
  choose: (offer: RefundDestination) => void,
  requested?: string | null,
  afterCash?: TemplateResult,
  heading?: string | null,
) {
  return sharedChoices(offers, payments, {
    locale: currentLocale(),
    chosen,
    busy,
    choose,
    requested,
    afterCash: chosen === "cash" ? afterCash : undefined,
    reason: (code) => cashPayoutRefusal(code) ?? codeMessage(code),
    detail: whoseMoney(offers, payments, requested, heading),
  });
}

/** Where a bill's refund sends the money. */
export class BillRefundWays<P extends Paid = BillPaymentView> {
  #way: Way = "cash";

  constructor(
    private readonly host: Pick<LitElement, "requestUpdate"> & {
      payment: P;
      takesCash: boolean;
      noDrawer?: boolean;
      busy: boolean;
      overpaid?: {
        payments: readonly P[];
        destinations?: readonly RefundDestination[];
      };
    },
    private readonly requested: () => string | null,
    private readonly chosen: (payment?: P) => void,
  ) {}

  get way(): Way {
    if (this.#way !== "cash") return this.#way;
    return this.offers().find(({ available }) => available)?.method ?? "cash";
  }
  set way(value: Way) {
    this.#way = value;
    this.host.requestUpdate();
  }

  get #payments(): readonly P[] {
    return this.host.overpaid?.payments ?? [this.host.payment];
  }

  reset() {
    this.#way = openingWay(this.offers(), this.#payments, this.host.payment)?.method ?? "cash";
  }

  /** What this device may offer; `most` is each way's limit where the box names no ways. */
  offers(most = "0.00"): RefundDestination[] {
    const { payment, overpaid, takesCash } = this.host;
    const here = { maximum: most, available: true, reason: null, paymentId: payment.id };
    const own: Way[] = [
      "cash",
      ...(payment.method === "card" ? (["card"] as const) : []),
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

  /** Whether all the cash given back is money no drawer or float counted. The box takes the
   * payments of one request in the order offered. */
  uncounted(amount: string): boolean {
    const cash = this.offers(amount).find(({ method }) => method === "cash");
    return !!cash && uncountedCash(this.#payments, cash, amount);
  }

  cashPayout(): boolean {
    return this.way === "cash" && this.host.payment.method === "card";
  }

  /** What the request says of the chosen way. */
  ask() {
    if (this.cashPayout()) return { cashInstead: true as const };
    if (this.way !== "outside_waitron") return {};
    return { outside: true as const, ...(this.#selected()?.shares && { split: true as const }) };
  }

  render(most: string, afterCash?: TemplateResult) {
    const { payment, overpaid, busy } = this.host;
    return refundChoices(
      this.offers(most),
      this.#payments,
      this.way === "card" ? payment.id : this.way,
      busy,
      (offer) => {
        this.way = offer.method;
        const other = overpaid?.payments.find((p) => p.id === offer.paymentId);
        this.chosen(other?.id === payment.id ? undefined : other);
      },
      overpaid?.destinations ? this.requested() : null,
      afterCash,
    );
  }
}
