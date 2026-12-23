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

export function overpaidNotice(params: Readonly<Record<string, unknown>>, locale?: string) {
  const count = registeredMessage("bill.overpaid", params, locale);
  return {
    message: params.allIssued ? count + " " + alertWords(OVERPAID_RECEIPTS, params, locale) : count,
    instruction: alertWords(SETTLE_OVERPAID, params, locale),
  };
}

export function alertMessage(
  code: string,
  params: Readonly<Record<string, unknown>>,
  locale?: string,
) {
  if (code !== "bill.overpaid") return registeredMessage(code, params, locale);
  const { message, instruction } = overpaidNotice(params, locale);
  return message + " " + instruction;
}
