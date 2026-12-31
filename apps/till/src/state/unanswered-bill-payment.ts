import type { PayRequest } from "../widgets/bill-pay-confirmation.js";
import { afterCheckAgain, chargedRefusal, unansweredAfter } from "./bill-payment.js";
import type { PendingBillPayment } from "./till-app-types.js";

export function unansweredBillPayment(
  submission: PendingBillPayment,
  asked: PayRequest,
  error: unknown,
  { pending, noAnswer, checking }: { pending: boolean; noAnswer: boolean; checking: boolean },
): PendingBillPayment | null {
  let unanswered =
    pending && submission.pendingRefusal !== undefined
      ? { ...submission, pendingRefusal: afterCheckAgain(submission.pendingRefusal) }
      : unansweredAfter(submission, error, noAnswer);
  const code = (error as { code?: unknown } | undefined)?.code;
  // The box checks for an earlier payment under this id before refusing a changed tip request.
  if (asked.useTip && code === "bill.changed") return null;
  const charged = submission.pendingRefusal?.code === "sale.charged_not_recorded";
  if (error !== undefined && (checking || charged))
    unanswered = { ...submission, unconfirmed: true };
  if (
    unanswered !== null &&
    (code === "storage.disk_full" || code === "sale.charged_not_recorded")
  ) {
    const refusal = chargedRefusal(submission.pendingRefusal, error);
    const manual = asked.pay.method === "card" && asked.card?.entry === "manual";
    if (manual) refusal.manualCard = true;
    unanswered = {
      ...unanswered,
      pendingRefusal: refusal,
      unconfirmed: refusal.code === "sale.charged_not_recorded" || asked.card?.entry === "reader",
    };
  }
  return unanswered;
}
