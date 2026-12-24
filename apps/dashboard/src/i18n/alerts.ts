import {
  alertMessage as registeredMessage,
  alertWords,
  registerAlertMessages,
  registerAlertWords,
} from "@waitron/dashboard-kit";
import { ALERT_MESSAGES, ALERT_WORDS, OVERPAID_RECEIPTS } from "./alert-messages.js";

export { hasAlertMessage } from "@waitron/dashboard-kit";

registerAlertMessages(ALERT_MESSAGES);
registerAlertWords(ALERT_WORDS);

export function alertMessage(
  code: string,
  params: Readonly<Record<string, unknown>>,
  locale?: string,
) {
  const message = registeredMessage(code, params, locale);
  return code === "bill.overpaid" && params.allIssued
    ? message + " " + alertWords(OVERPAID_RECEIPTS, params, locale)
    : message;
}
