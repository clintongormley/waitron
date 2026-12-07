import { html, nothing } from "lit";
import { formMessage } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import type { CustomerChangeDocument } from "../api/customer-change-api.js";

/** A document Change customer filed that could not be sent, as the end line offers it again. */
export interface EndLineResend {
  document: CustomerChangeDocument;
  /** How Print prints it, as Find a bill would: a corrective by its reprint, an invoice on the
   * printer the box offers it; null while no way is offered. */
  print: "reprint" | { printerId: string } | null;
  busy: boolean;
  /** What the box's refusal of the last press said; "" for none. */
  refusal: string;
}

/** What a refused press says: the box's code in the till's words, else the generic sentence. */
export function resendRefusal(error: unknown, printing: boolean): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (typeof code !== "string") return codeMessage("server.internal");
  // The code's own text speaks of a copy; Print prints the original, as Find a bill words it.
  return codeMessage(
    printing && code === "receipt.no_printer" ? "invoice_delivery.receipt_unavailable" : code,
  );
}

/** Send again, where the box resends the failed email, and Print, under a failed end line. */
export function endLineResendControls(
  resend: EndLineResend,
  on: { sendAgain: (deliveryId: string) => void; print: () => void },
) {
  const { document, busy, print } = resend;
  const failedEmail =
    document.sent?.medium === "email" && document.sent.id !== null ? document.sent.id : null;
  return html`<div class="end-line-controls">
    ${
      failedEmail === null
        ? nothing
        : html`<wt-button
            variant="secondary"
            data-end-line-send-again
            ?disabled=${busy}
            @click=${() => on.sendAgain(failedEmail)}
            >${fill(t("customer_change.send_again"), { number: document.number })}</wt-button
          >`
    }
    ${
      print === null
        ? nothing
        : html`<wt-button
            variant="secondary"
            data-end-line-print
            ?disabled=${busy}
            @click=${on.print}
            >${fill(t("customer_change.print_document"), { number: document.number })}</wt-button
          >`
    }
    ${resend.refusal === "" ? nothing : html`<div data-end-line-refusal>${formMessage(resend.refusal)}</div>`}
  </div>`;
}
