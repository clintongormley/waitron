import { recordIncidentOnce } from "@waitron/core";
import { AppError, jobOrigin, saleId } from "@waitron/shared";
import { asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  handoverActivations as a,
  handoverPaymentDifferences as d,
  nodes,
  type Transaction,
} from "@waitron/db";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { SOLD_BY_BOTH } from "./taken-over-correction.js";

export async function savePaymentDifference(
  tx: Transaction,
  operationId: string,
  row: Omit<typeof d.$inferInsert, "operationId">,
  now: Date,
) {
  const inserted = await tx
    .insert(d)
    .values({ ...row, operationId })
    .onConflictDoNothing({ target: [d.operationId, d.saleId, d.differenceKey] })
    .returning({ id: d.operationId });
  // `raiseCorrectedTwice` chooses the alert for two boxes' sales of one bill.
  if (
    inserted.length &&
    !tx.get(sql`select 1 from ${SOLD_BY_BOTH} where back.sale_id = ${row.saleId}`)
  ) {
    // Kept on another box's first receipt for a bill here, so that `raiseCorrectedTwice` finds it.
    const kept = tx.get<{ id: string }>(sql`select said.sale_id as id from returned_sale_bills back
      join returned_sale_bills said on said.working_order_id = back.working_order_id
      where back.sale_id = ${row.saleId} order by said.rowid limit 1`);
    await recordIncidentOnce(tx, {
      origin: jobOrigin("handover_return"),
      ...(kept && { saleId: saleId(kept.id) }),
      error: new AppError("handover.payment_difference", {}),
      severity: "warning",
      detectedAt: now,
    });
  }
}

export async function readPaymentDifferences(tx: Transaction) {
  const source = alias(nodes, "source");
  const destination = alias(nodes, "destination");
  const rows = await tx
    .select({
      saleId: d.saleId,
      sourceName: source.name,
      destinationName: destination.name,
      oldBox: d.oldBox,
      newBox: d.newBox,
    })
    .from(d)
    .innerJoin(a, eq(a.operationId, d.operationId))
    .innerJoin(source, eq(source.id, a.sourceNodeId))
    .innerJoin(destination, eq(destination.id, a.destinationNodeId))
    .orderBy(desc(a.activatedAt), asc(d.operationId), asc(d.saleId), asc(d.differenceKey));
  const numbers = await readInvoiceNumbers(
    tx,
    rows.map((row) => row.saleId),
  );
  return rows.map(({ saleId, ...row }) => ({ ...row, invoice: numbers.get(saleId)! }));
}
export type PaymentDifference = Awaited<ReturnType<typeof readPaymentDifferences>>[number];
