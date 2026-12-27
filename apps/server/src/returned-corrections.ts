import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import type { NodeId, SaleId } from "@waitron/shared";
import { billFingerprints } from "./copied-bill-fingerprint.js";

/** What closing files when the returned corrections stand. */
export const UNCHANGED = { lines: [], split: [], identities: [], changed: false };

/**
 * Another box's corrections of the invoice's money come back without their lines, so what they
 * changed on the bill cannot be read: whether a bill with no fingerprint, as one closed at the
 * switch has none, has any (`some`), and whether the box taken over closed the reopened `billId`
 * after the last copy and nobody has changed it or its advances since the switch (`closedThere`),
 * when what that box filed stands. A bill open at the switch goes by `closedThere` alone: matching
 * its first receipt again does not undo what that box filed. No box corrects a reopened bill's
 * money before closing it, so any such correction proves the close; one by a box taken over earlier
 * proves it only of a bill already reopened at that switch. Read before pricing writes the bill's
 * discounts, which the comparison counts.
 */
export async function readReturnedCorrections(
  tx: Transaction,
  nodeId: NodeId,
  billId: string,
  invoiceId: SaleId,
): Promise<{ some: boolean; closedThere: boolean }> {
  const { some, proofs, copied } = tx.get<{ some: number; proofs: number; copied: string | null }>(
    sql`select count(c.id) as some, count(a.operation_id) as proofs,
        (select copied_fingerprint from working_orders where id = ${billId}) as copied
      from sales c left join handover_activations a on a.source_node_id = c.node_id
        and (a.destination_node_id = ${nodeId} or exists (select 1 from bill_reopenings r
          where r.working_order_id = ${billId} and r.reopened_at < a.activated_at
            and (r.closed_at is null or r.closed_at > a.activated_at)))
        and not exists (select 1 from bill_payments p join bill_advances d on d.bill_payment_id = p.id
          join sales o on ${correctivesOf(sql`o`, sql`d.advance_sale_id`)}
          where p.working_order_id = ${billId} and o.node_id <> c.node_id)
      where ${correctivesOf(sql`c`, sql`${invoiceId}`)} and c.vat_breakdown <> '[]'
        and not exists (select 1 from sale_lines l where l.sale_id = c.id)`,
  )!;
  return {
    some: some > 0 && copied === null,
    closedThere: proofs > 0 && copied === (await billFingerprints(tx, [billId])).get(billId),
  };
}
