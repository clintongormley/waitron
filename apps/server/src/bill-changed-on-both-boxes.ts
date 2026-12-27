import { and, eq, not } from "drizzle-orm";
import { correctionTargetFor, returnedCredit, type StandingCredit } from "@waitron/core";
import { removedLine, workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, decimalToCents, hasCode, isAppError } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { advancesTakenOff } from "./bill-payment-rows.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { readReturnedCorrections } from "./returned-corrections.js";
import "./errors.js";

/** What closing the reopened bill `billId` credits when staff took every dish off and another box
 * corrected its receipt too: all that is left of it, whichever box filed it. Else null, also when
 * left as the old box closed it. Refused while it holds a payment on account (`bill.overpaid`), as
 * every reopened bill is, and (`bill.changed_on_both_boxes`) when another box corrected the receipt
 * before it came to a full invoice, which does not hold that correction. */
export async function leftWithEveryDishOff(
  tx: Transaction,
  billId: string,
): Promise<StandingCredit | null> {
  const [dish] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(
      and(eq(workingOrderLines.workingOrderId, billId), not(removedLine(workingOrderLines.id))),
    )
    .limit(1);
  if (dish !== undefined) return null;
  const { id } = (await readOrderInvoice(tx, billId))!;
  const target = await correctionTargetFor(tx, id);
  if ((await readReturnedCorrections(tx, billId, target)).closedThere) return null;
  if (target !== id && (await returnedCredit(tx, id))?.vatBreakdown.length)
    throw new AppError("bill.changed_on_both_boxes", { workingOrderId: billId });
  const left = await returnedCredit(tx, target);
  if (
    left !== null &&
    decimalToCents(advancesTakenOff(await readBillAdvances(tx, [billId]), billId)) > 0
  )
    throw new AppError("bill.overpaid", { workingOrderId: billId });
  return left;
}

/** Rethrows what refused the close of the reopened bill `billId`: a `sale.correction_*` refusal as
 * `bill.changed_on_both_boxes` when another box corrected the receipt too, but for
 * `sale.correction_not_admitted`, which names its own cause. */
export function refusedClose(tx: Transaction, billId: string): (error: unknown) => Promise<never> {
  return async (error) => {
    if (
      !isAppError(error) ||
      !error.code.startsWith("sale.correction_") ||
      hasCode(error, "sale.correction_not_admitted")
    )
      throw error;
    const target = await correctionTargetFor(tx, (await readOrderInvoice(tx, billId))!.id);
    if ((await returnedCredit(tx, target)) !== null)
      throw new AppError("bill.changed_on_both_boxes", { workingOrderId: billId });
    if (!hasCode(error, "sale.correction_exceeds_total")) throw error;
    throw new AppError(error.code, { ...error.params, workingOrderId: billId });
  };
}
