import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import { heldCentsSql, keptCentsSql } from "./closed-bill-money.js";

/**
 * Of each completed refund: the cents the filed documents still declare (all, when a correction
 * names it), and its sale's correctives' VAT rows, as JSON. A reopening's correction names no refund,
 * so what the bill and its advances declare beyond the money kept falls to the refunds given last.
 */
export function readUncorrected(tx: Transaction, refunds: readonly { id: string }[]) {
  const rows = tx.all<{ id: string; cents: number; corrected: string }>(sql`
    with asked as materialized (
      select r.id, r.applied_amount as cents, s.id as sale,
        coalesce(p.working_order_id, s.working_order_id, s.id) as family
      from json_each(${JSON.stringify(refunds.map(({ id }) => id))}) j
      join refunds r on r.id = j.value join sales s on s.id = r.sale_id
      left join bill_advances a on a.advance_sale_id = s.id
      left join bill_payments p on p.id = a.bill_payment_id
    ), own as materialized (
      select family, sale from asked
      union select family, s.id from asked join sales s on s.working_order_id = family
      union select family, a.advance_sale_id from asked
        join bill_payments p on p.working_order_id = family
        join bill_advances a on a.bill_payment_id = p.id
    ), beyond as materialized (
      select family, sum(s.total - ${keptCentsSql(sql`s.id`, sql`s.working_order_id`, sql`null`)}
          + coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, sql`s.id`)}), 0))
        - iif(exists (select 1 from bill_reopenings b where b.working_order_id = family),
          ${heldCentsSql(sql`family`)}, 0) as cents
      from own cross join sales s on s.id = own.sale group by family
    ), plain as materialized (
      select r.id, sum(r.applied_amount) over (partition by family order by r.rowid desc) as since
      from own cross join refunds r indexed by refunds_sale_submission_key on r.sale_id = own.sale
      where +r.state = 'completed' and not exists (
        select 1 from invoice_correction_refunds l where l.tender_refund_id = r.id)
    )
    select a.id, coalesce(max(0, min(a.cents, b.cents - p.since + a.cents)), a.cents) as cents,
      (select json_group_array(json(v.value)) from sales c, json_each(c.vat_breakdown) v
        where ${correctivesOf(sql`c`, sql`a.sale`)}) as corrected
    from asked a join beyond b on b.family = a.family left join plain p on p.id = a.id`);
  return new Map(rows.map((row) => [row.id, row]));
}
