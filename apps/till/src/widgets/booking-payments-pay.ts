import { css, html, nothing, type LitElement, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-answer-row.js";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
import { formMessage, formMessageStyles } from "@waitron/ui";
import type { BillBalance, WaitingBookingPayment } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { refusalOf } from "../state/bill-payment.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";

export type TakeOff = (advanceSaleId: string) => Promise<void>;

const NBSP = " ";
const money = (amount: string): string => formatMoney(amount, currentLocale());

/** "Full invoice F/3 · Acme SL", the payer's name kept on one line. */
function paymentName(payment: WaitingBookingPayment): string {
  const kind = t(payment.kind === "full" ? "bill_pay.kind_full" : "bill_pay.kind_ticket");
  return `${kind} ${payment.invoiceNumber} · ${payment.payer.replaceAll(" ", NBSP)}`;
}

function bookingLine(payment: WaitingBookingPayment): string {
  const guests =
    payment.partySize === 1
      ? t("bill_pay.booking_guest_one")
      : fill(t("bill_pay.booking_guests"), {
          n: new Intl.NumberFormat(currentLocale()).format(payment.partySize),
        });
  return fill(t("bill_pay.booking_for"), {
    date: formatAbsoluteDate(payment.bookingDate, currentLocale()),
    guests,
  });
}

export class BookingTakeOff {
  #sending: string | null = null;

  get sending() {
    return this.#sending !== null;
  }

  #refusal: { payment: WaitingBookingPayment; reason: PayRefusal } | null = null;

  constructor(
    private readonly host: LitElement & {
      takeOff?: TakeOff;
      rereadBalance?: () => Promise<BillBalance | undefined>;
    },
  ) {}

  async #apply(payment: WaitingBookingPayment) {
    const { saleId } = payment;
    const { takeOff: take, rereadBalance } = this.host;
    if (!take || this.sending) return;
    this.#sending = saleId;
    this.#refusal = null;
    this.host.requestUpdate();
    try {
      await take(saleId);
    } catch (error) {
      const reason = refusalOf(error);
      this.#refusal = { payment, reason };
      if (reason.code === "advance.not_waiting") await rereadBalance?.();
    } finally {
      this.#sending = null;
      this.host.requestUpdate();
    }
  }

  list(balance: BillBalance | null, busy: boolean): TemplateResult | typeof nothing {
    if (
      this.#refusal &&
      balance?.payments.some(
        (p) => p.method === "booking_advance" && p.saleId === this.#refusal?.payment.saleId,
      )
    )
      this.#refusal = null;
    const refused = this.#refusal;
    const waiting = [...(balance?.bookingPaymentsWaiting ?? [])];
    if (refused && !waiting.some((p) => p.saleId === refused.payment.saleId))
      waiting.unshift(refused.payment);
    if (waiting.length === 0) return nothing;
    return html`<section
      class="booking-payments"
      data-booking-payments
      aria-labelledby="booking-payments-heading"
    >
      <h3 id="booking-payments-heading">${t("bill_pay.booking_payments")}</h3>
      ${waiting.map((payment) => {
        const reason = refused?.payment.saleId === payment.saleId ? refused.reason : null;
        const disabled = busy || reason?.code === "advance.not_waiting";
        return html`<wt-answer-row
            data-booking-payment=${payment.saleId}
            .label=${paymentName(payment)}
            .description=${bookingLine(payment)}
            .amount=${money(payment.left)}
            .busy=${this.#sending === payment.saleId}
            .disabled=${disabled}
            @click=${() => !disabled && this.#apply(payment)}
          ></wt-answer-row>
          ${reason ? formMessage(refusalText(reason)) : nothing}`;
      })}
    </section>`;
  }
}

export const bookingPaymentsStyles = [
  formMessageStyles,
  css`
    .booking-payments {
      display: grid;
      gap: var(--wt-space-2);
      padding: var(--wt-space-3) var(--wt-space-3) 0;
    }
    .booking-payments h3 {
      margin: 0;
      font-size: var(--wt-font-size-md);
    }
  `,
];
