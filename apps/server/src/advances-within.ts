import { splitGross } from "@waitron/menu";
import { centsToDecimal, decimalToCents, type Decimal } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { readBillAdvances, type BillAdvances } from "./bill-advances.js";
import { readBillFigures } from "./bill-payment-rows.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";

/** The bill's advances cut, newest first, to take off no more than `meal`. Their own receipts stay
 * as they are, holding the rest until it is given back. One cut to 0.00 stays listed: a reopened
 * bill's close reverses only a deduction whose advance it finds. */
export function advancesWithin(
  advances: BillAdvances,
  billId: string,
  meal: Decimal,
): BillAdvances {
  let left = decimalToCents(meal);
  const credits = (advances.credits.get(billId) ?? []).map((credit) => {
    const whole = decimalToCents(credit.gross);
    const take = Math.min(left, whole);
    left -= take;
    if (take === whole) return credit;
    const gross = centsToDecimal(take);
    const { rate } = credit.groups[0]!;
    return { ...credit, gross, groups: [{ rate, ...splitGross(gross, rate) }] };
  });
  return { ...advances, credits: new Map(advances.credits).set(billId, credits) };
}

export const noAdvances = (): BillAdvances => ({ credits: new Map(), payments: new Map() });

/** What closing the reopened bill takes off for its advances: all of them, or at the day close no
 * more than the meal comes to. */
export async function advancesAtClose(
  tx: Transaction,
  cfg: TradingContext & Partial<Pick<SaleOriginConfig, "origin">>,
  billId: string,
): Promise<BillAdvances> {
  const advances = await readBillAdvances(tx, [billId]);
  if (cfg.origin?.source !== "business_day_close" || !advances.credits.has(billId)) return advances;
  const { meal } = await readBillFigures(tx, billId, advances);
  return advancesWithin(advances, billId, meal);
}
