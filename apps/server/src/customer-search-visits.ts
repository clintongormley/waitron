import { sql, type SQL } from "drizzle-orm";
import { scopeRelation } from "./find-bill-transactions.js";

/** What `orders` and `sales` lead to, by the links saved at this moment. An order leads to the bill
 * it was merged into and to the bill reopened from it, in turn; a reopened bill is still a visit,
 * with its receipt, and a merged one is not. A sale leads to the orders of what it corrects,
 * credits or replaces, or, when there are none, to the first of those sales. A sale the other box
 * returned leads to that and to its bill as well: the bill's zone does not hide the sale, so
 * whoever may not see the bill still finds the sale by what the sale itself holds. */
export function visitsOf(orders: SQL, sales: SQL): SQL {
  // `union`, not `union all`: a bill already reached is not followed again, so a cycle ends.
  return sql`${scopeRelation(sales)}, reached(id) as (
      select id from working_orders where id in ${orders}
      union select order_id from scope_orders
      union select b.working_order_id from invoice_scope g
        join returned_sale_bills b on b.sale_id = g.source_sale_id
      union select w.merged_into_bill_id from reached r join working_orders w on w.id = r.id
        where w.merged_into_bill_id is not null
      union select w.id from reached r join working_orders w on w.reopened_from = r.id
    )
    select r.id from reached r cross join working_orders w on w.id = r.id
      where w.merged_into_bill_id is null
    union select s.id from invoice_scope g cross join sales s on s.id = g.source_sale_id
      where s.corrects_sale_id is null and s.credits_sale_id is null
        and not exists (select 1 from sale_reissues r where r.invoice_sale_id = s.id)
        and g.sale_id not in (select sale_id from scope_orders)`;
}

/** For each of `orders`, as `visit`, itself and the orders whose links lead to it, by the links
 * {@link visitsOf} follows between orders: the bills merged into it and the bill it was reopened
 * from, in turn. */
export function ordersLeadingTo(orders: SQL): SQL {
  return sql`with recursive leading(visit, id) as (
      select id, id from working_orders where id in ${orders}
      union select l.visit, w.id from leading l join working_orders w on w.merged_into_bill_id = l.id
      union select l.visit, w.reopened_from from leading l join working_orders w on w.id = l.id
        where w.reopened_from is not null
    )
    select visit, id from leading`;
}

/** The receipts and invoices of `visits`: each order's own, those of the advances paid on it, and
 * what corrects, credits or replaces them. */
export function salesOfVisits(visits: SQL): SQL {
  return sql`with recursive documents(id) as (
      select id from sales where working_order_id in ${visits}
      union select id from sales where id in ${visits}
      union select sale_id from returned_sale_bills where working_order_id in ${visits}
      union select ba.advance_sale_id from bill_payments bp
        join bill_advances ba on ba.bill_payment_id = bp.id where bp.working_order_id in ${visits}
      union select s.id from documents d join sales s on s.corrects_sale_id = d.id
      union select s.id from documents d join sales s on s.credits_sale_id = d.id
      union select r.invoice_sale_id from documents d
        join sale_reissues r on r.original_sale_id = d.id
    )
    select id from documents`;
}
