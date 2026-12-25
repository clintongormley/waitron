import { sql, type SQL } from "drizzle-orm";

/** The orders that `orders` live on as: the bill each was merged into and the bill reopened from
 * it, in turn. A reopened bill is one still, with its receipt; a merged one is not. */
export function visitsOf(orders: SQL): SQL {
  // `union`, not `union all`: a bill already reached is not followed again, so a cycle ends.
  return sql`with recursive reached(id) as (
      select id from working_orders where id in ${orders}
      union select w.merged_into_bill_id from reached r join working_orders w on w.id = r.id
        where w.merged_into_bill_id is not null
      union select w.id from reached r join working_orders w on w.reopened_from = r.id
    )
    select r.id from reached r cross join working_orders w on w.id = r.id
      where w.merged_into_bill_id is null`;
}

/** The receipts and invoices of `visits`, with everything that corrects or credits them. */
export function salesOfVisits(visits: SQL): SQL {
  return sql`with recursive documents(id) as (
      select id from sales where working_order_id in ${visits}
      union select s.id from documents d join sales s on s.corrects_sale_id = d.id
      union select s.id from documents d join sales s on s.credits_sale_id = d.id
    )
    select id from documents`;
}
