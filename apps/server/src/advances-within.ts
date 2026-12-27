import { splitGross } from "@waitron/menu";
import { centsToDecimal, decimalToCents, type Decimal } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { readBillAdvances, type BillAdvances } from "./bill-advances.js";
import { readBillFigures } from "./bill-payment-rows.js";
import { goodwillCents } from "./closed-bill-money.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";

/** The bill's advances cut, newest first, to take off no more than `most`. Their own receipts stay
 * as they are, holding the rest until it is given back. One cut to 0.00 stays listed: a reopened
 * bill's close reverses only a deduction whose advance it finds. */
export function advancesWithin(
  advances: BillAdvances,
  billId: string,
  most: Decimal,
): BillAdvances {
  let left = decimalToCents(most);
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

/** What closing the reopened bill takes off for its advances: all of them, or at the day close, or
 * when another box already closed it (`closedThere`), as its own day close may have, no more than the
 * meal comes to, less the goodwill given on the bill, which stays given. */
export async function advancesAtClose(
  tx: Transaction,
  cfg: TradingContext & Partial<Pick<SaleOriginConfig, "origin">>,
  billId: string,
  closedThere = false,
): Promise<BillAdvances> {
  const advances = await readBillAdvances(tx, [billId]);
  const cut = closedThere || cfg.origin?.source === "business_day_close";
  if (!cut || !advances.credits.has(billId)) return advances;
  const { meal } = await readBillFigures(tx, billId, advances);
  const charged = Math.max(0, decimalToCents(meal) - goodwillCents(tx, billId));
  return advancesWithin(advances, billId, centsToDecimal(charged));
}
