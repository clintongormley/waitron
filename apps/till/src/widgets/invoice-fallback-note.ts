import { html, nothing } from "lit";
import type { InvoiceFallback } from "../api/invoice-delivery-api.js";
import { fill, t } from "../i18n/t.js";

/** Said only when the receipt printer chosen for a full invoice was gone and it printed elsewhere. */
export function invoiceFallbackNote(fallback: InvoiceFallback | undefined) {
  return fallback === undefined
    ? nothing
    : html`<p data-test="invoice-fallback">${fill(t("invoice.printer_fallback"), fallback)}</p>`;
}
