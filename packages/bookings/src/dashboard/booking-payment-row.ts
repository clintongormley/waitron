import { html, nothing, type TemplateResult } from "lit";
import { currentLocale, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
import { t, tf } from "./strings.js";
import type { BookingPayment } from "./client.js";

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

/** {@link paymentState} as its own line: a part on the phone row, a styled line in the panel. */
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
