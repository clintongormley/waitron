import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { RECIPIENT_REFUSAL_FIELDS } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import type { InvoiceDeliveryAttempt } from "../api/invoice-delivery-api.js";
import type { CustomerChangeOutcome } from "../api/customer-change-api.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { refusalOf } from "./bill-payment.js";
import { documentWent } from "./document-went.js";
import { definitelyRefused } from "./write-answer.js";

/** A move's refusals, by `sale.reissue_not_admitted`'s `reason`. The till's own wording of that code
 * speaks of a receipt becoming a full invoice, so any other reason reads the generic sentence. */
const MOVE_REFUSALS: Record<string, () => string> = {
  advance_taken_off: () => t("customer_change.advance_taken_off"),
  is_advance: () => t("customer_change.is_advance"),
  already_moved: () => t("customer_change.already_moved"),
  unanswered: () => codeMessage("customer_change.unanswered"),
  correction_open: () => codeMessage("customer_change.give_back_open"),
  refund_pending: () => codeMessage("invoice_correction.refund_pending"),
};

/** Codes whose own words speak of a refund or a cancellation. */
export const ABOUT_REFUNDS = /^(invoice_correction\.chain_unsound|sale\.correction_unsupported)$/;

/** What a refusal of Change customer says, and the recipient field it stands under ("" for the
 * bottom of the screen). */
export function customerChangeRefusal(error: unknown): { message: string; field: string } {
  const refused = (error ?? {}) as Record<string, unknown> & { code?: unknown };
  const worded = !ABOUT_REFUNDS.test(String(refused.code));
  const code = worded && typeof refused.code === "string" ? refused.code : "server.internal";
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

/** Why a reopened bill's customer could not be read, in the words of a refused change. */
export const customerReadRefusal = (error: unknown): PayRefusal =>
  definitelyRefused(error)
    ? { ...refusalOf(error), text: customerChangeRefusal(error).message }
    : { code: "network", text: t("deferred_close.unanswered") };

const SENT_WORDS = {
  printed: "customer_change.sent_printed",
  printing: "customer_change.sent_printing",
  held: "customer_change.sent_held",
  emailed: "customer_change.sent_emailed",
  emailing: "customer_change.sent_emailing",
  failed: "customer_change.sent_failed",
} as const;

/** Why an email failed, by the box's `emailFailure`; a cause missing here reads the generic sentence. */
const EMAIL_FAILURES: Record<string, StringKey> = {
  "mail.not_set_up": "customer_change.email_failed_not_set_up",
  "mail.no_receipt_contact": "customer_change.email_failed_no_receipt_contact",
  "email.test_host_not_found": "customer_change.email_failed_host_not_found",
  "email.test_connection_refused": "customer_change.email_failed_connection_refused",
  "email.test_starttls_refused": "customer_change.email_failed_encryption",
  "email.test_tls_refused": "customer_change.email_failed_encryption",
  "email.test_certificate_untrusted": "customer_change.email_failed_certificate",
  "email.test_login_refused": "customer_change.email_failed_login_refused",
  "email.test_login_required": "customer_change.email_failed_login_required",
  "email.test_timeout": "customer_change.email_failed_timeout",
  "email.test_refused": "customer_change.email_failed_server_refused",
  "mail.relay_refused": "customer_change.email_failed_cloud_refused",
  "mail.address_refused": "customer_change.email_failed_address_refused_unnamed",
  "mail.relay_allowance_exhausted": "customer_change.email_failed_allowance",
};

/** The red line for a failed email `sent`: its cause, else the generic sentence; "" for any other
 * send. */
function emailFailureLine(sent: InvoiceDeliveryAttempt | null): string {
  if (sent?.medium !== "email" || sent.status !== "failed") return "";
  const cause = sent.emailFailure;
  if (cause === "mail.address_refused" && sent.invoiceRecipientEmail !== undefined)
    return fill(t("customer_change.email_failed_address_refused"), {
      email: sent.invoiceRecipientEmail,
    });
  return cause !== undefined && Object.hasOwn(EMAIL_FAILURES, cause)
    ? t(EMAIL_FAILURES[cause]!)
    : codeMessage("server.internal");
}

/** How a document was sent, as the end line's `{sent}`, and a held print's hold. */
function sentWords(sent: InvoiceDeliveryAttempt | null): { sent: string; hold: string } {
  const went = documentWent(sent);
  if (went === null) return { sent: t("customer_change.sent_issued"), hold: "" };
  return {
    sent: fill(t(SENT_WORDS[went.way]), { email: "email" in went ? went.email : "" }),
    hold: went.way === "held" && went.hold !== null ? ` ${went.hold}` : "",
  };
}

/** The end line once Change customer has filed `outcome`, `old` being the number of the version a
 * move cancels: `line` in the ticket's normal text and `failure`, a send that failed, as its one red
 * line ("" when none did). `refusal`, the box's refusal of sending that document again, takes the
 * failure's place, the document then said as issued. */
export function customerChangeEnd(
  outcome: CustomerChangeOutcome,
  old = "",
  refusal = "",
): { line: string; failure: string } {
  const document = outcome.kind === "details" ? outcome.corrective : outcome.invoice;
  const failed = documentWent(document.sent)?.way === "failed";
  // A failed email says its cause in the red line, as a refusal of sending again does.
  if (refusal === "") refusal = emailFailureLine(document.sent);
  const { sent, hold } =
    failed && refusal !== ""
      ? { sent: t("customer_change.sent_issued"), hold: "" }
      : sentWords(document.sent);
  const named =
    fill(
      t(outcome.kind === "details" ? "customer_change.done_same" : "customer_change.done_moved"),
      { number: document.number, customer: document.customer ?? "", sent },
    ) + hold;
  const cancels =
    outcome.kind === "details"
      ? ""
      : fill(t("customer_change.done_cancels"), { corrective: outcome.corrective.number, old });
  if (failed && refusal === "") return { line: cancels, failure: named };
  return { line: cancels === "" ? named : `${named} ${cancels}`, failure: refusal };
}

/** The document numbers `customerChangeEnd` names, for the ticket to keep each on one line, and
 * whether its document could not be sent. */
export function customerChangeParts(
  outcome: CustomerChangeOutcome,
  old = "",
): { numbers: string[]; failed: boolean } {
  const sent = outcome.kind === "details" ? outcome.corrective.sent : outcome.invoice.sent;
  return {
    numbers:
      outcome.kind === "details"
        ? [outcome.corrective.number]
        : [outcome.invoice.number, outcome.corrective.number, old],
    failed: documentWent(sent)?.way === "failed",
  };
}
