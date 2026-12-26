import { compareDecimal, decimal } from "@waitron/shared";
import type { LitElement, TemplateResult } from "lit";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { refundChoices as sharedChoices } from "@waitron/ui";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale } from "../i18n/t.js";

type Way = RefundDestination["method"];
type Paid = Pick<BillPaymentView, "id" | "method" | "cardLast4">;

export function refundChoices(
  offers: readonly RefundDestination[],
  payments: readonly Pick<BillPaymentView, "id" | "cardLast4">[],
  chosen: string,
  busy: boolean,
  choose: (offer: RefundDestination) => void,
  requested?: string | null,
  afterCash?: TemplateResult,
) {
  return sharedChoices(offers, payments, {
    locale: currentLocale(),
    chosen,
    busy,
    choose,
    requested,
    afterCash: chosen === "cash" ? afterCash : undefined,
    reason: codeMessage,
  });
}

/** Where a bill's refund sends the money. */
export class BillRefundWays<P extends Paid = BillPaymentView> {
  #way: Way = "cash";

  constructor(
    private readonly host: Pick<LitElement, "requestUpdate"> & {
      payment: P;
      takesCash: boolean;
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
    if (this.#way !== "cash" || this.host.takesCash) return this.#way;
    return this.offers()[0]?.method ?? "cash";
  }
  set way(value: Way) {
    this.#way = value;
    this.host.requestUpdate();
  }

  /** Opens where the first payment it draws on came in: no till took a booking's payment. */
  reset() {
    const { payment, overpaid } = this.host;
    const offers = this.offers();
    const cash = offers.find(({ method }) => method === "cash");
    const id = cash?.paymentId ?? cash?.shares?.[0]?.paymentId;
    const first = overpaid?.payments.find((paid) => paid.id === id) ?? payment;
    const outside =
      first.method === "booking_advance" &&
      offers.find(({ method }) => method === "outside_waitron");
    this.#way = (outside || offers[0])?.method ?? "cash";
  }

  /** What this device may offer; `most` is each way's limit where the box names no ways. */
  offers(most = "0.00"): RefundDestination[] {
    const { payment, overpaid, takesCash } = this.host;
    const here = { maximum: most, available: true, reason: null, paymentId: payment.id };
    const own: Way[] = [
      "cash",
      ...(payment.method === "card" ? (["card"] as const) : []),
      // The box lists it only for a bill paid over its total.
      ...(overpaid && payment.method === "booking_advance" ? (["outside_waitron"] as const) : []),
    ];
    const offers = overpaid?.destinations ?? own.map((method) => ({ ...here, method }));
    return offers.filter(({ method }) => method !== "cash" || takesCash);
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
      overpaid?.payments ?? [payment],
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
