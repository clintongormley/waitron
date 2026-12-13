import { eq, sql } from "drizzle-orm";
import { lineGross } from "@waitron/adjustments";
import { unpaidDepartures, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, stringToThousandths, sumDecimals } from "@waitron/shared";
import { familyAt, familyOf, type Row } from "./adjustment-rows.js";
import type { DishComingOff } from "./close-without-paying.js";
import { isUnansweredCopy } from "./copied-bill-mark.js";
import type { DishKitchenItem } from "./dish-kitchen.js";
import type { UnservedBillDish } from "./meal-end.js";
import type { FamilyBill } from "./parties.js";
import type { DishTakenOff } from "./unserved-dishes-off.js";
import "./errors.js";

/** What closing without paying reads of the bill it closes and of its party's other bills. */
export type ClosingBill = Pick<
  FamilyBill,
  "workingOrderId" | "status" | "lines" | "leftUnpaid" | "fromCopy"
>;

/** The bill `billId`, of no party, as {@link readBillsOfParties} reads a party's bill. */
export async function readCounterBill(tx: Transaction, billId: string): Promise<ClosingBill> {
  const [row] = await tx
    .select({
      workingOrderId: workingOrders.id,
      status: workingOrders.status,
      beforeRestore: workingOrders.beforeRestore,
      leftUnpaid: sql<boolean>`${unpaidDepartures.id} is not null`.mapWith(Boolean),
      lines: sql<number>`count(${workingOrderLines.id})`,
    })
    .from(workingOrders)
    .leftJoin(unpaidDepartures, eq(unpaidDepartures.workingOrderId, workingOrders.id))
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, billId))
    .groupBy(workingOrders.id);
  const { workingOrderId, status, leftUnpaid, lines } = row!;
  const bill = { workingOrderId, status, leftUnpaid, lines };
  return { ...bill, ...(isUnansweredCopy(row!) ? { fromCopy: true as const } : {}) };
}

/**
 * Refuses a close sent with a revision other than the one read: the party's for a bill at a table,
 * the bill's own for one with none. A revision of the other kind means the bill moved since the
 * till read it.
 */
export function refuseStaleRevision(
  billId: string,
  read: { partyId: string | null; revision: number; billRevision: number },
  sent: { expectedPartyRevision?: number; expectedRevision?: number },
): void {
  const { partyId, revision } = read;
  const expected = partyId === null ? sent.expectedRevision : sent.expectedPartyRevision;
  if (expected === revision) return;
  if (partyId !== null && expected !== undefined)
    throw new AppError("party.out_of_date", { partyId, revision });
  throw new AppError("working_order.out_of_date", {
    workingOrderId: billId,
    revision: read.billRevision,
  });
}

/**
 * The `unserved` dishes of a placed bill with no receipt, as they stay on it: the database will
 * not open a placed bill to take them off. Each is at the bill's own prices, its extras included,
 * and a set menu's price is on its first dish.
 */
export function dishesStaying(
  rows: readonly Row[],
  work: ReadonlyMap<string, DishKitchenItem[]>,
  unserved: readonly UnservedBillDish[],
): (DishComingOff & DishTakenOff & { menu?: Row })[] {
  const menusOff = new Set<string>();
  return unserved.map((dish) => {
    const line = rows.find(({ id }) => id === dish.lineId)!;
    const family = familyOf(line, rows);
    const covered = familyAt(family, stringToThousandths(dish.quantity));
    const menuId = line.setMenuLineId;
    const menu =
      menuId === null || menusOff.has(menuId) ? undefined : rows.find(({ id }) => id === menuId);
    if (menu !== undefined) menusOff.add(menu.id);
    const charges = family.map((row) => lineGross(row, covered.get(row.id)!));
    return {
      ...dish,
      amount: sumDecimals(
        menu === undefined ? charges : [...charges, centsToDecimal(menu.lineTotal)],
      ),
      chargeKept: false,
      menuLineId: menu?.id ?? null,
      family,
      work: work.get(dish.lineId) ?? [],
      menu,
    };
  });
}
