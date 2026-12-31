import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { centsToDecimal, subtractDecimal, type Decimal } from "@waitron/shared";
import { readLineCancellations } from "../line-service-state.js";
import { storedOrderTotal } from "../stored-order-lines.js";
import { fiscalRecordCount, inTx, type BillVenue } from "./bill-venue.js";
import { dishesOf } from "./split-after-print-fixture.js";

/** How many sales and fiscal records the venue has filed. */
export function filedNow(venue: BillVenue) {
  const [row] = venue.db.all<{ sales: number }>(sql`select count(*) as sales from sales`);
  return { sales: row!.sales, records: fiscalRecordCount(venue) };
}

/** The dish `before`, which the bill's receipt lists, kept on `billId` wholly cancelled and
 * charging nothing, the bill's total down by its charge and nothing filed. */
export async function expectKeptCancelled(
  venue: BillVenue,
  billId: string,
  before: { id: string; quantity: number; lineTotal: number },
  totalBefore: Decimal,
  filedBefore: ReturnType<typeof filedNow>,
): Promise<void> {
  const kept = (await dishesOf(venue, billId)).find((line) => line.id === before.id);
  expect(kept).toMatchObject({ quantity: before.quantity, lineTotal: 0 });
  expect(await inTx(venue, (tx) => readLineCancellations(tx, [before.id]))).toEqual(
    new Map([[before.id, before.quantity]]),
  );
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, billId))).toBe(
    subtractDecimal(totalBefore, centsToDecimal(before.lineTotal)),
  );
  const [links] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from sale_line_dishes where dish_line_id = ${before.id}`,
  );
  expect(links!.count).toBe(1);
  expect(filedNow(venue)).toEqual(filedBefore);
}

/** Seed an unserved dish on a closed table, where Finish table normally leaves only served food. */
export function seedUnserved(venue: Pick<BillVenue, "db">, billId: string, lineNo?: number) {
  venue.db
    .run(sql`update working_order_lines set served_quantity = 0, served_at = null, last_served_at = null
    where working_order_id = ${billId} and set_menu_role is not 'set_menu'
    ${lineNo === undefined ? sql`` : sql`and line_no = ${lineNo}`}`);
}

export function unservedWithoutStation(venue: Pick<BillVenue, "db">, billId: string) {
  seedUnserved(venue, billId);
  venue.db.run(sql`delete from ticket_items where working_order_line_id in
    (select id from working_order_lines where working_order_id = ${billId})`);
}
