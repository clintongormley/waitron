import "@waitron/ui/src/components/wt-stop-screen.js";
import { html, nothing, type TemplateResult } from "lit";
import type { StaffNotice } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import type { CounterError } from "../state/counter-error.js";
import { recoveryLink, recoveryRefusalOf, recoveryRefusalText } from "./recovery-refusal.js";
import { trackDialog } from "./track-dialog.js";

export function diskStopScreen(
  notices: readonly StaffNotice[],
  covered: boolean,
  paymentRefusal: unknown,
) {
  if (
    covered ||
    !notices.some((notice) => notice.owner === "box" && notice.code === "storage.disk_full")
  ) {
    return nothing;
  }

  return html`<wt-stop-screen
    ${trackDialog()}
    .open=${true}
    .heading=${t("disk_stop.heading")}
    .description=${t("disk_stop.description")}
  >
    <p>${paymentWords(paymentRefusal) ?? t("staff_notice.tell_manager")}</p>
  </wt-stop-screen>`;
}

function paymentWords(refusal: unknown): string | TemplateResult | undefined {
  switch (refusal) {
    case "sale.disk_full":
    case "sale.disk_full_manual_card":
    case "sale.charged_disk_full":
    case "sale.unconfirmed":
      return t(refusal);
  }
  if (
    typeof refusal === "object" &&
    refusal !== null &&
    "code" in refusal &&
    refusal.code === "sale.charged_not_recorded"
  ) {
    const recovery = recoveryRefusalOf(refusal);
    return recovery === undefined
      ? codeMessage(refusal.code)
      : html`${recoveryRefusalText(recovery)} ${recoveryLink(recovery, true)}`;
  }
  return undefined;
}

/** What a payment came to that the stop screen does not repeat. */
const OTHER_OUTCOMES: ReadonlySet<CounterError> = new Set<StringKey>([
  "sale.refused",
  "sale.clock_unconfirmed",
  "sale.charged_clock_unusable",
  "sale.charged_clock_unconfirmed",
  "sale.chain_handed_over_manual_card",
  "sale.invoice_changed_manual_card",
  "tender.tip_not_recorded",
  "tender.owed_changed",
  "tender.owed_changed_manual_card",
  "bill_pay.unconfirmed_elsewhere",
  "bill_pay.unconfirmed_elsewhere_handheld",
  "bill_pay.ticket_unread",
]);

/** Whether a refusal on an order screen says what became of a payment. */
export function saysPaymentOutcome(refusal: CounterError): boolean {
  return (
    paymentWords(refusal) !== undefined ||
    OTHER_OUTCOMES.has(refusal) ||
    (typeof refusal === "object" &&
      ("clockUnusable" in refusal ||
        ("manualCard" in refusal && refusal.manualCard === true) ||
        ("code" in refusal &&
          (refusal.printedInstead === true || refusal.code === "fiscal.fingerprint_mismatch"))))
  );
}
