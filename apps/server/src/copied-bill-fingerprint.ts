import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database, Transaction } from "@waitron/db";

/**
 * The fingerprint of what each of `billIds` holds now: each line's id, dish, quantity, price, note,
 * options, the line it is an extra of and whether it was sent, and each discount on the bill or one
 * of its lines, in id order. Serving a dish changes none of it.
 */
export async function billFingerprints(
  db: Database | Transaction,
  billIds: readonly string[],
): Promise<Map<string, string>> {
  const { rows } = await db.execute<{ id: string; held: string }>(sql`
    select bill.value as id, json_array(
      json((select json_group_array(json_array(l.id, l.product_id, l.variant_name, l.quantity,
                l.price_quantity, l.unit_price_gross, l.line_total, l.note, l.option_snapshots,
                l.parent_line_id, l.sent_at is not null) order by l.id)
            from working_order_lines l where l.working_order_id = bill.value)),
      json((select json_group_array(json_array(d.id, d.line_id, d.action, d.percent_bp, d.amount)
                order by d.id)
            from bill_discounts d
            where d.working_order_id = bill.value
               or d.line_id in (select id from working_order_lines
                                where working_order_id = bill.value)))
    ) as held
    from json_each(${JSON.stringify(billIds)}) bill`);
  return new Map(rows.map(({ id, held }) => [id, createHash("sha256").update(held).digest("hex")]));
}
