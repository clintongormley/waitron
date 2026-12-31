import { html, nothing, type TemplateResult } from "lit";
import { currentLocale, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { paymentLines as sharedPaymentLines } from "@waitron/ui/src/booking-payment-line.js";
import "@waitron/ui/src/components/wt-button.js";
import { t, tf } from "./strings.js";
import type { Booking, BookingPayment } from "./client.js";

/** What a payment's ⋮ items open, for the booking they were drawn for. */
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

/** The ⋮'s items for each of the booking's payments: Refund… on one still waiting, then Email. */
export function paymentMenuItems(b: Booking, on: PaymentHandlers): TemplateResult[] {
  return b.payments.map(
    (payment) =>
      html`${
          payment.waiting
            ? html`<wt-button
                icon="menu-undo"
                data-test=${`refund-payment-${payment.saleId}`}
                @click=${() => on.refund(payment)}
                >${tf("payment.refund_item_advance", {
                  amount: formatMoney(payment.left!, currentLocale()),
                })}…</wt-button
              >`
            : nothing
        }<wt-button
          icon="menu-resend"
          data-test=${`email-payment-${payment.saleId}`}
          @click=${() => on.email(payment)}
          >${emailHeading(payment)}…</wt-button
        >`,
  );
}
