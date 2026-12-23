import type { BillBalance, BillRefundResult } from "../api/payments-api.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";

export function refundNoticeOf(
  open: BillRefunding,
  refund: BillRefundResult["refund"],
): RefundNotice {
  return {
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
