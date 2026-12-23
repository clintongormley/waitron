import type { Transaction } from "@waitron/db";
import { AppError, MONEY_SCALE, decimal, subtractDecimal, toScale } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { readUnsentDrafts } from "./order-drafts.js";
import type { PartyBill } from "./parties.js";
import { readDraftPreview } from "./set-menu-draft-preview.js";
import type { TradingContext } from "./trading-context.js";

/**
 * `bills` with `unsentAmount` set on each open bill that holds a saved draft with dishes, while the
 * list holds another bill, paid or not, that was not abandoned. A bill whose quote is refused is left
 * without it, so one stale draft does not take the table's bill list down.
 */
export async function withUnsentAmounts(
  tx: Transaction,
  cfg: TradingContext,
  log: Logger,
  partyId: string,
  bills: PartyBill[],
): Promise<PartyBill[]> {
  if (bills.filter((bill) => bill.status !== "abandoned").length < 2) return bills;
  const open = bills.filter((bill) => bill.status === "open");
  const drafts = await readUnsentDrafts(tx, [partyId], new Map([[partyId, open]]));
  const drafted = new Set([...drafts.values()].flat().map(({ billId }) => billId));
  const amounts = new Map<string, string>();
  for (const bill of open) {
    if (!drafted.has(bill.workingOrderId)) continue;
    try {
      const quote = await readDraftPreview(tx, cfg, partyId, bill.workingOrderId);
      amounts.set(
        bill.workingOrderId,
        toScale(subtractDecimal(decimal(quote.total), decimal(bill.total)), MONEY_SCALE),
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      log("warn", "bill.unsent_unpriced", { billId: bill.workingOrderId, errorCode: error.code });
    }
  }
  return bills.map((bill) => {
    const unsentAmount = amounts.get(bill.workingOrderId);
    return unsentAmount === undefined ? bill : { ...bill, unsentAmount };
  });
}
