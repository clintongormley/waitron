import { eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import { withTransaction, saleLines, sales, type Database } from "@waitron/db";
import { correctiveRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { expectNoDishOnTwoLiveReceipts } from "./live-receipts.js";

/**
 * That the receipt `invoiceId` was corrected once, by an R5 substitution (or the `record` given, for
 * a full invoice) whose lines each name the
 * receipt's row of that name for `taken` thousandths of it, at the gross given in cents (0.00 when
 * none is), its figures the receipt's own when they all are 0.00; that the
 * substitution was filed before the receipt of `newBillId`; and that no
 * dish is charged on two live receipts of the two bills.
 */
export async function expectZeroSubstitution(
  db: Database,
  invoiceId: string,
  newBillId: string,
  taken: [name: string, quantity: number, gross?: number][],
  { record = { type: "R5", purpose: "corrective", customer: null as string | null } } = {},
): Promise<void> {
  const total = taken.reduce((sum, [, , gross = 0]) => sum + gross, 0);
  expect(correctiveRecordsOf(db, invoiceId)).toEqual([{ ...record, by: "replacement", total }]);
  const [invoice] = await db.select().from(sales).where(eq(sales.id, invoiceId));
  const [corrective] = await db.select().from(sales).where(eq(sales.correctsSaleId, invoiceId));
  expect(corrective).toMatchObject({
    restatesSaleId: invoiceId,
    total,
    restatedTotal: invoice!.total + total,
    ...(total === 0 ? { restatedVatBreakdown: invoice!.vatBreakdown } : {}),
  });
  const rows = new Map(
    (await db.select().from(saleLines).where(eq(saleLines.saleId, invoiceId))).map((row) => [
      row.id,
      row.name,
    ]),
  );
  const lines = await db
    .select({
      of: saleLines.correctsLineId,
      quantity: saleLines.quantity,
      gross: saleLines.lineGross,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, corrective!.id))
    .orderBy(saleLines.lineNo);
  expect(lines.map(({ of, ...line }) => ({ ...line, name: rows.get(of!) }))).toEqual(
    taken.map(([name, quantity, gross = 0]) => ({ name, quantity: -quantity, gross })),
  );
  const order = db.all<{ id: string }>(sql`select id from sales
    where id = ${corrective!.id} or working_order_id = ${newBillId} order by rowid`);
  expect(order.map(({ id }) => id)[0]).toBe(corrective!.id);
  expect(order.length).toBeGreaterThan(1);
  await withTransaction(db, (tx) =>
    expectNoDishOnTwoLiveReceipts(tx, invoice!.workingOrderId!, newBillId),
  );
}
