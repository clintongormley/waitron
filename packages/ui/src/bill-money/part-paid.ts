import { billMoneyWords } from "../i18n/bill-money-strings.js";

export function paymentStatusText(locale: string, paid: boolean, stopRequested = false) {
  const words = billMoneyWords(locale);
  if (paid) return words["paid.title"];
  return words[stopRequested ? "bill_pay.stop_requested" : "bill_pay.online_pending"];
}
