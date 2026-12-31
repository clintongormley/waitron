import { AppError, byPayoutOrder, decimalToCents } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { money } from "./bill-allocation.js";
import { readBillBalance, refundableOverpaid } from "./bill-balance.js";
import type { BillRefundRequest } from "./bill-refunds.js";

/** The payments one request gives `total` cents back from, the first repaid first. */
export async function refundSplitShares(
  tx: Transaction,
  workingOrderId: string,
  paymentId: string,
  req: BillRefundRequest,
  total: number,
  now: Date,
) {
  const balance = await readBillBalance(tx, workingOrderId, { now });
  const offer = balance.refundDestinations?.[req.keptTip ? "keptTip" : "overpaid"].find(
    (choice) => choice.method === (req.outside ? "outside_waitron" : "cash") && choice.available,
  );
  const shares = (offer?.shares ?? []).map((share) => ({
    payment: balance.payments.find((p) => p.id === share.paymentId)!,
    cents: decimalToCents(share.amount),
  }));
  // A till that names no drawer shows its staff this order; a named drawer keeps the offer's.
  if (req.drawer === undefined && !req.outside)
    shares.sort((a, b) => byPayoutOrder(a.payment, b.payment));
  if (shares[0]?.payment.id !== paymentId || total > decimalToCents(offer!.maximum))
    throw new AppError("bill.overpaid_changed", {
      workingOrderId,
      overpaid: money(refundableOverpaid(balance)),
    });
  let left = total;
  return shares.flatMap(({ payment, cents }) => {
    const amount = Math.min(left, cents);
    left -= amount;
    return amount ? [{ payment, amount }] : [];
  });
}
