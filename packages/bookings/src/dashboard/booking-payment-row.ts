import { html, nothing, type TemplateResult } from "lit";
import { currentLocale, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import {
  drawerWarning,
  paymentLine,
  paymentNote,
  paymentLines as sharedPaymentLines,
  paymentState,
} from "@waitron/ui/src/booking-payment-line.js";
import "@waitron/ui/src/components/wt-button.js";
import { t, tf } from "./strings.js";
import type { Booking, BookingPayment } from "./client.js";

/** What a payment's buttons and ⋮ items open, for the booking they were drawn for. */
export interface PaymentHandlers {
  email: (payment: BookingPayment) => void;
  refund: (payment: BookingPayment) => void;
}

export function emailHeading(payment: BookingPayment): string {
  const key =
    payment.kind === "full" ? "payment.email_heading_full" : "payment.email_heading_ticket";
  return t(key).replace("{number}", () => payment.invoiceNumber);
}

type InvoicePreviewHref = DashboardModuleContext["invoicePreviewHref"];

const hrefFrom = (invoicePreviewHref?: InvoicePreviewHref) => (payment: BookingPayment) =>
  invoicePreviewHref?.(payment.issuedOn, payment.documentSaleId);

/** The booking's payments, as {@link sharedPaymentLines} draws them. */
export const paymentLines = (b: Booking, invoicePreviewHref?: InvoicePreviewHref) =>
  sharedPaymentLines(b.payments, currentLocale(), hrefFrom(invoicePreviewHref), true);

function paymentStateLine(payment: BookingPayment): TemplateResult | typeof nothing {
  const state = paymentState(payment, currentLocale());
  return state === null
    ? nothing
    : html`<span class="payment-line" data-test="payment-state">${state}</span>`;
}

/** The ⋮'s items for each of the booking's payments: Refund… on one still waiting, then Email. */
export function paymentMenuItems(b: Booking, on: PaymentHandlers): TemplateResult[] {
  return b.payments.map(
    (payment) =>
      html`${
          payment.waiting
            ? html`<wt-button icon="menu-undo" @click=${() => on.refund(payment)}
                >${tf(`payment.refund_item_${payment.purpose}`, {
                  amount: formatMoney(payment.left!, currentLocale()),
                })}…</wt-button
              >`
            : nothing
        }<wt-button icon="menu-resend" @click=${() => on.email(payment)}
          >${emailHeading(payment)}…</wt-button
        >`,
  );
}

/** The wide row's payment lines, each with its own buttons. */
export function paymentPanel(
  b: Booking,
  invoicePreviewHref: InvoicePreviewHref | undefined,
  on: PaymentHandlers,
): TemplateResult | typeof nothing {
  if (b.payments.length === 0) return nothing;
  return html`<div class="payments">
    ${b.payments.map(
      (payment) =>
        html`<div class="payment">
          <span class="payment-text">
            <span class="payment-line" data-test="payment-line"
              >${paymentLine(payment, currentLocale(), hrefFrom(invoicePreviewHref)(payment))}</span
            >${paymentNote(payment.note, currentLocale())}${drawerWarning(payment.place, currentLocale())}${paymentStateLine(payment)}${payment.outcome?.kind === "given_back" ? paymentNote(payment.outcome.note, currentLocale()) : nothing}${drawerWarning(payment.outcome?.place, currentLocale())}
          </span>
          <span class="payment-actions">
            ${
              payment.waiting
                ? html`<wt-button
                    size="sm"
                    variant="secondary"
                    data-test=${`refund-payment-${payment.saleId}`}
                    @click=${() => on.refund(payment)}
                    >${t("payment.refund")}…</wt-button
                  >`
                : nothing
            }
            <wt-button
              size="sm"
              variant="secondary"
              data-test=${`email-payment-${payment.saleId}`}
              @click=${() => on.email(payment)}
              >${t("payment.email")}</wt-button
            >
          </span>
        </div>`,
    )}
  </div>`;
}
