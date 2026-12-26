import { html, type ReactiveControllerHost, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { formatMoney } from "@waitron/shared";
import type { BookingKeep } from "../api/payments-api.js";
import { currentLocale } from "../i18n/t.js";
import { BillRefundWays } from "./bill-refund-ways.js";
import { refundText } from "./refund-payout.js";

const PAID = { id: "booking", method: "booking_advance" } as const;

/** Refund the difference's own parts of the Take off step: how it goes back, and its press. */
export class BookingDifferenceRefund {
  readonly #view: ConstructorParameters<typeof BillRefundWays<typeof PAID>>[0];
  readonly #ways: BillRefundWays<typeof PAID>;

  constructor(host: ReactiveControllerHost, chosen: () => void) {
    this.#view = {
      payment: PAID,
      overpaid: { payments: [PAID] },
      takesCash: true,
      busy: false,
      requestUpdate: () => host.requestUpdate(),
    };
    this.#ways = new BillRefundWays(this.#view, () => null, chosen);
  }

  open(takesCash: boolean): void {
    this.#view.takesCash = takesCash;
    this.#ways.reset();
  }

  render(amount: string, takesCash: boolean, busy: boolean): TemplateResult {
    Object.assign(this.#view, { takesCash, busy });
    return this.#ways.render(amount);
  }

  get way(): NonNullable<BookingKeep["refundDifference"]> {
    return this.#ways.way === "outside_waitron" ? "outside_waitron" : "cash";
  }

  button(amount: string, busy: boolean, press: () => void): TemplateResult {
    return html`<wt-button
      variant="primary"
      data-take-off-refund
      .loading=${busy}
      .disabled=${busy}
      @click=${press}
      >${refundText(formatMoney(amount, currentLocale()), this.way)}</wt-button
    >`;
  }
}
