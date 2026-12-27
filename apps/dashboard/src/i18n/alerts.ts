import { roundedShortfall } from "@waitron/shared/src/i18n/disk-space.js";
import {
  alertMessage as registeredMessage,
  alertWords,
  registerAlertMessages,
  registerAlertWords,
} from "@waitron/dashboard-kit";
import {
  ALERT_MESSAGES,
  ALERT_WORDS,
  OVERPAID_RECEIPTS,
  SETTLE_OVERPAID,
} from "./alert-messages.js";

import { currentLocale, t } from "./t.js";

export { hasAlertMessage } from "@waitron/dashboard-kit";

registerAlertMessages(ALERT_MESSAGES);
registerAlertWords(ALERT_WORDS);

export function alertMessage(
  code: string,
  params: Readonly<Record<string, unknown>>,
  locale?: string,
) {
  if (code === "backup.run_stopped" && params.spaceLow === true) {
    const reason = roundedShortfall(
      "backup",
      params.neededBytes,
      params.availableBytes,
      locale ?? currentLocale(),
    );
    if (reason) return `${t("backup.fault.disk_low.first", locale)}. ${reason}`;
  }
  const message = registeredMessage(code, params, locale);
  if (code !== "bill.overpaid") return message;
  return [
    message,
    ...(params.allIssued ? [alertWords(OVERPAID_RECEIPTS, params, locale)] : []),
    ...(params.open ? [alertWords(SETTLE_OVERPAID, params, locale)] : []),
  ].join(" ");
}
