import type { Transaction } from "@waitron/db";
import { AppError, MONEY_SCALE, decimal, subtractDecimal, toScale } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { readUnsentDrafts } from "./order-drafts.js";
import type { PartyBill } from "./parties.js";
import { readDraftPreview } from "./set-menu-draft-preview.js";
import type { TradingContext } from "./trading-context.js";

const unpaid = (bill: PartyBill) =>
  (bill.status === "open" || bill.status === "placed") && bill.leftUnpaid !== true;

/**
 * `bills` with `unsentAmount` set on each of the party's own open bills, other than `shownBillId`,
 * that holds a saved draft with dishes, while two or more of the bills are unpaid. A bill whose
 * quote is refused is left without it, so one stale draft does not take the table's bill list down.
 */
export async function withUnsentAmounts(
  tx: Transaction,
  cfg: TradingContext,
  log: Logger,
  partyId: string,
  bills: PartyBill[],
  shownBillId?: string,
): Promise<PartyBill[]> {
  if (bills.filter(unpaid).length < 2) return bills;
  const own = bills.filter(
    (bill) =>
      bill.status === "open" &&
      bill.partyId.toLowerCase() === partyId.toLowerCase() &&
      bill.workingOrderId.toLowerCase() !== shownBillId?.toLowerCase(),
  );
  const drafts = (await readUnsentDrafts(tx, [partyId], new Map([[partyId, own]]))).get(partyId)!;
  const amounts = new Map<string, string>();
  for (const { billId } of drafts) {
    const bill = own.find(({ workingOrderId }) => workingOrderId === billId)!;
    try {
      const quote = await readDraftPreview(tx, cfg, bill.partyId, billId);
      amounts.set(
        billId,
        toScale(subtractDecimal(decimal(quote.total), decimal(bill.total)), MONEY_SCALE),
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      log("warn", "bill_list.unsent_unpriced", { billId, errorCode: error.code });
    }
  }
  return bills.map((bill) => {
    const unsentAmount = amounts.get(bill.workingOrderId);
    return unsentAmount === undefined ? bill : { ...bill, unsentAmount };
  });
}
