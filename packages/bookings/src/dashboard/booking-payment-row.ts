import { html, nothing, type TemplateResult } from "lit";
import { currentLocale, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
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

const kindName = (payment: BookingPayment) =>
  t(payment.kind === "full" ? "payment.full_invoice" : "payment.receipt");

const purposeName = (payment: BookingPayment) =>
  t(payment.purpose === "advance" ? "payment.purpose_advance" : "payment.purpose_deposit");

/** Each number, amount and date is kept whole, so the line breaks only between them. */
export function paymentLine(
  payment: BookingPayment,
  invoicePreviewHref?: DashboardModuleContext["invoicePreviewHref"],
): TemplateResult {
  const locale = currentLocale();
  const href = invoicePreviewHref?.(payment.issuedOn, payment.documentSaleId);
  const parts: Record<string, string | TemplateResult> = {
    purpose: purposeName(payment),
    kind: kindName(payment),
    number: href
      ? html`<a href=${href} part="table-text-link">${payment.invoiceNumber}</a>`
      : payment.invoiceNumber,
    amount: formatMoney(payment.total, locale),
    date: formatAbsoluteDate(payment.issuedOn, locale),
  };
  const pieces = t("payment.line").split(/(\{\w+\})/);
  return html`${pieces.map((piece) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    if (name === undefined) return piece;
    if (name === "purpose") return parts[name];
    return html`<span class="whole" part="booking-payment-word">${parts[name]}</span>`;
  })}`;
}

/** What became of the payment, or null while it still waits. */
export function paymentState(payment: BookingPayment): string | null {
  if (payment.usedOn !== null) {
    const table = payment.usedOn.table;
    return table === null
      ? t("payment.state_on_bill")
      : tf("payment.state_on_table_bill", { table });
  }
  const outcome = payment.outcome;
  if (outcome === null) return null;
  if (outcome.kind === "kept") return t("payment.state_kept");
  return tf("payment.state_given_back", { date: formatAbsoluteDate(outcome.on, currentLocale()) });
}

/** {@link paymentState} as its own line: a part, which whoever draws it styles, or a styled line in
 * the panel. */
export function paymentStateLine(
  payment: BookingPayment,
  where: "phone" | "panel",
): TemplateResult | typeof nothing {
  const state = paymentState(payment);
  if (state === null) return nothing;
  return where === "phone"
    ? html`<span part="booking-payment-line">${state}</span>`
    : html`<span class="payment-line" data-test="payment-state">${state}</span>`;
}

/** The booking's payments: parts, which whoever draws them styles. */
export function paymentLines(
  b: Booking,
  invoicePreviewHref?: DashboardModuleContext["invoicePreviewHref"],
): TemplateResult[] {
  return b.payments.map(
    (payment) =>
      html`<span part="booking-payment-line">${paymentLine(payment, invoicePreviewHref)}</span
        >${paymentStateLine(payment, "phone")}`,
  );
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
  invoicePreviewHref: DashboardModuleContext["invoicePreviewHref"] | undefined,
  on: PaymentHandlers,
): TemplateResult | typeof nothing {
  if (b.payments.length === 0) return nothing;
  return html`<div class="payments">
    ${b.payments.map(
      (payment) =>
        html`<div class="payment">
          <span class="payment-text">
            <span class="payment-line" data-test="payment-line"
              >${paymentLine(payment, invoicePreviewHref)}</span
            >${paymentStateLine(payment, "panel")}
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
