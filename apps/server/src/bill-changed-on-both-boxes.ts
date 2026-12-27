import { and, eq, not } from "drizzle-orm";
import {
  correctionTargetFor,
  leftAtEachRate,
  restate,
  returnedCredit,
  sameFigures,
  type StandingCredit,
} from "@waitron/core";
import { removedLine, workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, decimalToCents, hasCode, isAppError } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { advancesTakenOff } from "./bill-payment-rows.js";
import type { ReopenedBillChange } from "./bill-reopen-change.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { readReturnedCorrections } from "./returned-corrections.js";
import "./errors.js";

/** The invoice of the reopened bill `billId` and the one a correction of it is filed against, when
 * staff took every dish off; null with a dish on it, or left as the old box closed it. */
async function invoiceWithEveryDishOff(tx: Transaction, billId: string) {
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
  const { closedThere } = await readReturnedCorrections(tx, billId, target);
  return closedThere ? null : { id, target };
}

/** What closing the reopened bill `billId` credits when staff took every dish off and another box
 * corrected its receipt too: all that is left of it, whichever box filed it. Else null. Refused
 * while it holds a payment on account (`bill.overpaid`), as every reopened bill is. */
export async function leftWithEveryDishOff(
  tx: Transaction,
  billId: string,
): Promise<StandingCredit | null> {
  const invoice = await invoiceWithEveryDishOff(tx, billId);
  const left = invoice === null ? null : await returnedCredit(tx, invoice.target);
  if (
    left !== null &&
    decimalToCents(advancesTakenOff(await readBillAdvances(tx, [billId]), billId)) > 0
  )
    throw new AppError("bill.overpaid", { workingOrderId: billId });
  return left;
}

/** `change`, or nothing to file when the bill's receipt holds it already: one box corrected the
 * receipt and the other made it a full invoice. Refused when they differ and it holds another. */
export async function notOnReceipt(tx: Transaction, billId: string, change: ReopenedBillChange) {
  const none = { total: centsToDecimal(0), vatBreakdown: [] };
  const receipt = restate(await leftAtEachRate(tx, (await readOrderInvoice(tx, billId))!.id), none);
  const full = restate(await leftAtEachRate(tx, change.correctsSaleId), none);
  if (!change.changed || sameFigures(receipt, full)) return change;
  const dishes = restate(full, { total: change.total, vatBreakdown: change.split });
  if (sameFigures(receipt, dishes)) return { ...change, changed: false };
  throw new AppError("bill.changed_on_both_boxes", { workingOrderId: billId });
}

/** Refuses the close that just filed for `billId` when, with every dish off, its receipt still
 * stands at something: one box corrected the receipt and the other made it a full invoice, which
 * does not hold that correction. Asked after filing, as a correction of the full invoice counts on
 * the receipt too. */
export async function refuseSomethingLeft(tx: Transaction, billId: string): Promise<void> {
  const invoice = await invoiceWithEveryDishOff(tx, billId);
  if (invoice === null) return;
  if ((await leftAtEachRate(tx, invoice.id)).vatBreakdown.length > 0)
    throw new AppError("bill.changed_on_both_boxes", { workingOrderId: billId });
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
