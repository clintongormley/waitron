import { compareDecimal, decimal } from "@waitron/shared";
import type { LitElement, TemplateResult } from "lit";
import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { refundChoices } from "./give-back-lines.js";

/** Where a bill's Refund window sends the money. */
export class BillRefundWays {
  #cashInstead = false;

  constructor(
    private readonly host: LitElement & {
      payment: BillPaymentView;
      takesCash: boolean;
      busy: boolean;
      overpaid?: {
        payments: readonly BillPaymentView[];
        destinations?: readonly RefundDestination[];
      };
    },
    private readonly requested: () => string | null,
    private readonly chosen: (payment?: BillPaymentView) => void,
  ) {}

  get cashInstead() {
    return this.#cashInstead;
  }
  set cashInstead(value: boolean) {
    this.#cashInstead = value;
    this.host.requestUpdate();
  }

  reset() {
    this.#cashInstead = this.host.overpaid?.destinations
      ? this.offers()[0]?.method === "cash"
      : this.host.takesCash && this.host.payment.method === "card";
  }

  offers() {
    return (this.host.overpaid?.destinations ?? []).filter(
      (offer) => offer.method === "card" || this.host.takesCash,
    );
  }

  #selected() {
    return this.offers().find((offer) =>
      this.cashInstead && this.host.takesCash
        ? offer.method === "cash"
        : offer.method === "card" && offer.paymentId === this.host.payment.id,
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
    return this.cashInstead && this.host.takesCash && this.host.payment.method === "card";
  }

  /** Whether the money leaves in cash. */
  cash(): boolean {
    return this.host.payment.method !== "card" || this.cashPayout();
  }

  render(most: string, afterCash?: TemplateResult) {
    const { payment, overpaid, busy } = this.host;
    const destinations = overpaid?.destinations;
    const here = { maximum: most, available: true, reason: null };
    const toCard = { ...here, method: "card" as const, paymentId: payment.id };
    const offers: RefundDestination[] = destinations
      ? this.offers()
      : [{ ...here, method: "cash" }, ...(payment.method === "card" ? [toCard] : [])];
    return refundChoices(
      offers,
      overpaid?.payments ?? [payment],
      this.cash() ? "cash" : payment.id,
      busy,
      (offer) => {
        this.cashInstead = offer.method === "cash";
        const other = overpaid?.payments.find((p) => p.id === offer.paymentId);
        this.chosen(other?.id === payment.id ? undefined : other);
      },
      destinations ? this.requested() : null,
      afterCash,
    );
  }
}
