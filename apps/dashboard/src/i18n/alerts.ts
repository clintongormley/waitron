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

export { hasAlertMessage } from "@waitron/dashboard-kit";

registerAlertMessages(ALERT_MESSAGES);
registerAlertWords(ALERT_WORDS);

export function alertMessage(
  code: string,
  params: Readonly<Record<string, unknown>>,
  locale?: string,
) {
  const message = registeredMessage(code, params, locale);
  if (code !== "bill.overpaid") return message;
  return [
    message,
    ...(params.allIssued ? [alertWords(OVERPAID_RECEIPTS, params, locale)] : []),
    ...(params.open ? [alertWords(SETTLE_OVERPAID, params, locale)] : []),
  ].join(" ");
}
