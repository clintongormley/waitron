import { html } from "lit";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import type { refusalOf } from "../state/bill-payment.js";
import { recoveryLinkOf, refusalWords } from "./give-back-steps.js";

/** Says that the receipt is being read, or why it could not be. */
export function refundReadNotice(
  refusal: ReturnType<typeof refusalOf> | null,
  fullInvoice: boolean,
  readAgain?: () => void,
) {
  if (refusal === null)
    return html`<p class="muted" data-loading role="status">${t("give_back.loading")}</p>`;
  const noAnswer = refusal.code === "network";
  const message =
    refusal.code === "sale.not_found"
      ? t("give_back.read_failed")
      : refusal.code === "cancel_item.refund_at_till"
        ? t(refusal.code)
        : refusalWords(refusal, fullInvoice, null);
  const retry = noAnswer || message === codeMessage("server.internal");
  return html`<div data-receipt-read-error>
    ${firstReadNotice(
      noAnswer ? "unreachable" : { failed: message },
      readStateCopy(currentLocale()),
      retry ? readAgain : undefined,
      true,
    )}
    ${recoveryLinkOf(refusal)}
  </div>`;
}
