import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { RECIPIENT_REFUSAL_FIELDS } from "../widgets/invoice-details-fields.js";
import type { InvoiceDeliveryAttempt } from "../api/invoice-delivery-api.js";
import type { CustomerChangeOutcome } from "../api/customer-change-api.js";

/** A move's refusals, by `sale.reissue_not_admitted`'s `reason`. The till's own wording of that code
 * speaks of a receipt becoming a full invoice, so any other reason reads the generic sentence. */
const MOVE_REFUSALS: Record<string, () => string> = {
  unpaid: () => t("customer_change.not_fully_paid"),
  advance_taken_off: () => t("customer_change.advance_taken_off"),
  is_advance: () => t("customer_change.is_advance"),
  already_moved: () => t("customer_change.already_moved"),
  correction_open: () => codeMessage("customer_change.give_back_open"),
  refund_pending: () => codeMessage("invoice_correction.refund_pending"),
};

/** What a refusal of Change customer says, and the recipient field it stands under ("" for the
 * bottom of the screen). */
export function customerChangeRefusal(error: unknown): { message: string; field: string } {
  const refused = (error ?? {}) as Record<string, unknown> & { code?: unknown };
  const code = typeof refused.code === "string" ? refused.code : "server.internal";
  if (code === "sale.reissue_not_admitted") {
    const reason = typeof refused.reason === "string" ? refused.reason : "";
    const message = Object.hasOwn(MOVE_REFUSALS, reason)
      ? MOVE_REFUSALS[reason]!()
      : codeMessage("server.internal");
    return { message, field: "" };
  }
  const field =
    code === "invoice.recipient_invalid" &&
    typeof refused.field === "string" &&
    RECIPIENT_REFUSAL_FIELDS.includes(refused.field)
      ? refused.field
      : "";
  return {
    message: codeMessage(code, undefined, refused as Parameters<typeof codeMessage>[2]),
    field,
  };
}

function sentWords(sent: InvoiceDeliveryAttempt | null): string {
  if (sent === null || sent.status === "failed" || sent.status === "unknown")
    return t("customer_change.sent_issued");
  const done = sent.status === "sent";
  if (sent.medium === "email") {
    const email = sent.invoiceRecipientEmail;
    if (email === undefined) return t("customer_change.sent_issued");
    return fill(t(done ? "customer_change.sent_emailed" : "customer_change.sent_emailing"), {
      email,
    });
  }
  if (done) return t("customer_change.sent_printed");
  return t(
    sent.printerHold === null ? "customer_change.sent_printing" : "customer_change.sent_held",
  );
}

/** The line the invoice shows once Change customer has filed `outcome`; `old` is the number of the
 * version a move cancels. */
export function customerChangeDone(outcome: CustomerChangeOutcome, old = ""): string {
  if (outcome.kind === "details")
    return fill(t("customer_change.done_same"), {
      number: outcome.corrective.number,
      customer: outcome.corrective.customer ?? "",
      sent: sentWords(outcome.corrective.sent),
    });
  return fill(t("customer_change.done_other"), {
    number: outcome.invoice.number,
    customer: outcome.invoice.customer ?? "",
    sent: sentWords(outcome.invoice.sent),
    corrective: outcome.corrective.number,
    old,
  });
}
