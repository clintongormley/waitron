import { html, nothing } from "lit";
import type { InvoiceFallback } from "../api/invoice-delivery-api.js";
import { fill, t } from "../i18n/t.js";

/** Said only when the receipt printer chosen for a full invoice was gone and it printed elsewhere;
 * `announce` makes it a status of its own, for a screen where it appears beside one. */
export function invoiceFallbackNote(fallback: InvoiceFallback | undefined, announce = false) {
  return fallback === undefined
    ? nothing
    : html`<p
        class="invoice-fallback"
        role=${announce ? "status" : nothing}
        data-test="invoice-fallback"
      >
        ${fill(t("invoice.printer_fallback"), fallback)}
      </p>`;
}
