import type { BillBalance, BillRefundResult } from "../api/payments-api.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";

/** Where the box emailed the corrected receipt, unless that is the address staff saw. */
function emailedElsewhere({ receipt: chosen }: BillRefunding, did: BillRefundResult["receipt"]) {
  const shown = chosen?.medium === "email" ? chosen.recipient : undefined;
  return did?.way === "emailed" && did.recipient !== shown ? did.recipient : undefined;
}

export function refundNoticeOf(
  open: BillRefunding,
  { refund, receipt }: Pick<BillRefundResult, "refund" | "receipt">,
): RefundNotice {
  return {
    emailedTo: emailedElsewhere(open, receipt),
    state: refund.state,
    ...(refund.refusalReason === "provider_balance_unavailable"
      ? { refusalReason: refund.refusalReason }
      : {}),
    amount: moneyPlus(refund.appliedAmount, refund.tipAmount),
    method: refund.method ?? (open.payment.method === "cash" ? "cash" : "card"),
    terminal: open.asked!.manualConfirmed === true,
  };
}

export interface BillRefundOutcome {
  id: string;
  notice: RefundNotice;
  current: () => boolean;
}

export function shownRefundOutcome(
  outcome: BillRefundOutcome | undefined,
  balance: BillBalance | null | undefined,
): string | undefined {
  if (!outcome?.current()) return undefined;
  const { notice } = outcome;
  if (notice.state !== "pending") return refundedText(notice);
  const saved = balance?.payments
    .flatMap(({ refunds }) => refunds)
    .find(({ id }) => id === outcome.id);
  return refundedText(
    saved ? { ...notice, state: saved.state, refusalReason: saved.refusalReason } : notice,
  );
}
