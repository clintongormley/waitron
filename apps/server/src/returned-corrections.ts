import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import { billFingerprints } from "./copied-bill-fingerprint.js";

/** What closing files when the returned corrections stand. */
export const UNCHANGED = { lines: [], split: [], identities: [], changed: false };

/**
 * Another box's corrections of the invoice's money come back without their lines, so what they
 * changed on the bill cannot be read. `some`: nobody ever answered for a copy of the reopened
 * `billId`, so it was closed at the switch, and it has such corrections. `closedThere`: the box
 * taken over last closed it after the last copy, and nobody has changed it or its advances since,
 * so what that box filed stands. A bill open at the switch goes by `closedThere` alone: matching
 * its first receipt again does not undo what that box filed. No box corrects a reopened bill's
 * money before closing it, so such a correction proves the close; one by an earlier box proves
 * nothing here, as it may predate the reopening. Read before pricing writes the bill's discounts,
 * which the comparison counts.
 */
export async function readReturnedCorrections(
  tx: Transaction,
  billId: string,
  invoiceId: SaleId,
): Promise<{ some: boolean; closedThere: boolean }> {
  const { some, proofs, copied, answered } = tx.get<{
    some: number;
    proofs: number;
    copied: string | null;
    answered: number;
  }>(
    sql`select count(c.id) as some, count(a.operation_id) as proofs,
        (select copied_fingerprint from working_orders where id = ${billId}) as copied,
        exists (select 1 from copied_bill_answers where working_order_id = ${billId}) as answered
      from sales c left join handover_activations a on a.source_node_id = c.node_id
        and a.rowid = (select max(rowid) from handover_activations)
        and not exists (select 1 from bill_payments p join bill_advances d on d.bill_payment_id = p.id
          join sales o on ${correctivesOf(sql`o`, sql`d.advance_sale_id`)}
          where p.working_order_id = ${billId} and o.node_id <> c.node_id)
      where ${correctivesOf(sql`c`, sql`${invoiceId}`)} and c.vat_breakdown <> '[]'
        and not exists (select 1 from sale_lines l where l.sale_id = c.id)`,
  )!;
  return {
    some: some > 0 && !answered,
    closedThere: proofs > 0 && copied === (await billFingerprints(tx, [billId])).get(billId),
  };
}
