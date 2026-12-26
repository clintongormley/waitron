import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import { listedWithoutOrder } from "./orders-list.js";

type Corrected = Record<"filed" | "code", string> & Record<"number" | "receipt" | "amount", number>;

/**
 * Corrections a request filed for a refund an earlier box sent, once another box's of the same total
 * is back and that box's returned corrections, on the sale and the advances it took off, come to
 * more than its refunds no request here made, leaving out any stored before a refund of this one's
 * that it sent: a return stores its refunds last. A returned correction has no lines, nor has one
 * totalling 0. One that ever had its alert is left out, or handling it would raise it again. The
 * first condition spares a box with no takeover the scan; `+` keeps SQLite on the sale's index.
 */
export const correctedByBothBoxes = (tx: Transaction) => {
  const paying = sql`(select s.id as id union
    select line.deducts_sale_id from sale_lines line where line.sale_id = s.id)`;
  const request = sql`invoice_correction_refunds l join refunds r on r.id = l.tender_refund_id
    where l.invoice_correction_id = c.id and r.state = 'completed'`;
  return tx.all<Corrected & { orderId: string | null }>(sql`
    select filed.id as filed, i.code, n.invoice_number as number, n.counterparty_tax_id is null as receipt,
      (select sum(r.applied_amount) from ${request}) as amount,
      case when ${listedWithoutOrder(sql`s`)} then s.id else s.working_order_id end as orderId
    from invoice_corrections c join sales s on s.id = c.original_sale_id
    join sales filed on filed.id = c.corrective_sale_id join sales n on n.id = filed.corrects_sale_id
    join invoice_series i on i.id = n.series_id
    where exists (select 1 from handover_activations)
      and exists (select 1 from ${request} and r.node_id <> filed.node_id)
      and not exists (select 1 from incidents a where a.code = 'bill.corrected_twice' and a.sale_id = filed.id)
      and exists (select 1 from ${paying} paid join sales k on ${correctivesOf(sql`k`, sql`paid.id`)}
        where k.node_id <> filed.node_id and not exists (select 1 from sale_lines o where o.sale_id = k.id)
        group by k.node_id having max(k.total = filed.total) and -sum(k.total) >
          (select coalesce(sum(p.applied_amount), 0) from refunds p where p.sale_id in ${paying}
            and p.node_id = k.node_id and +p.state = 'completed'
            and p.id not in (select tender_refund_id from invoice_correction_refunds)
            and not exists (select 1 from ${request} and r.node_id = p.node_id and r.rowid > p.rowid)))`);
};
