import { sql, type SQL } from "drizzle-orm";
import { correctivesOf, newestVersionFirst, type Transaction } from "@waitron/db";
import { listedWithoutOrder } from "./orders-list.js";

type Corrected = Record<"filed" | "code", string> & Record<"number" | "receipt" | "amount", number>;

/**
 * Corrections a request, or the close of a reopened bill, filed for a refund an earlier box sent,
 * once another box's correction for it is back. A returned correction has no lines.
 *
 * For a request: another box's of the same total is back and that box's returned corrections, on the
 * sale and the advances it took off, come to more than its refunds no request here made, leaving
 * out any stored before a refund of this one's that it sent: a return stores its refunds last.
 *
 * For a close: `payment_refunds`, which a return never writes, has at least as many succeeded rows as
 * `refunds` has completed ones for the same card payment and provider reference (none matches none);
 * and no earlier correction by a close here covers it, while a returned one that is not 0 does.
 * `since` says which do: a later box's, or its own box's filed after it was asked for. Two boxes'
 * times are never compared.
 *
 * One that ever had its alert is left out, or handling it would raise it again.
 * `+` keeps SQLite on the sale's index.
 */
export const correctedByBothBoxes = (tx: Transaction) => {
  const paying = sql`(select s.id as id union
    select line.deducts_sale_id from sale_lines line where line.sale_id = s.id)`;
  const linked = sql`select tender_refund_id from invoice_correction_refunds`;
  const returned = sql`from ${paying} paid join sales k on ${correctivesOf(sql`k`, sql`paid.id`)}
    where k.node_id <> filed.node_id and not exists (select 1 from sale_lines o where o.sale_id = k.id)`;
  const tookOverAfter = (node: SQL) => sql`exists (select 1 from handover_activations sent
    join handover_activations later on later.rowid >= sent.rowid
    where sent.source_node_id = r.node_id and later.destination_node_id = ${node})`;
  const since = (node: SQL, at: SQL) =>
    sql`(${tookOverAfter(node)} or (${node} = r.node_id and ${at} >= r.created_at))`;
  const request = sql`refunds r where r.state = 'completed' and (
    r.id in (${linked} where invoice_correction_id = c.request) or (c.bill is not null and r.id not in (${linked})
      and (r.sale_id in ${paying} or r.bill_payment_id in (select id from bill_payments
        where working_order_id = c.bill))
      and r.applied_amount > 0 and ${tookOverAfter(sql`filed.node_id`)}
      and not exists (select 1 from bill_reopenings b join sales x on x.id = b.corrective_sale_id
        where b.working_order_id = c.bill and b.rowid < c.turn and ${since(sql`x.node_id`, sql`b.closed_at`)})
      and exists (select 1 ${returned} and k.total <> 0 and ${since(sql`k.node_id`, sql`k.issued_at`)})
      and (select count(*) from payments p join payment_refunds held on held.payment_id = p.id
          where p.provider = r.provider and p.payment_ref = r.provider_payment_ref
            and held.state = 'succeeded' and held.provider_refund_ref is r.provider_refund_ref)
        >= (select count(*) from refunds t where t.state = 'completed' and t.provider is r.provider
          and t.provider_payment_ref is r.provider_payment_ref and t.provider_refund_ref is r.provider_refund_ref)))`;
  return tx.all<Corrected & { orderId: string | null }>(sql`
    select filed.id as filed, i.code, n.invoice_number as number, n.counterparty_tax_id is null as receipt,
      (select sum(r.applied_amount) from ${request}) as amount,
      case when ${listedWithoutOrder(sql`s`)} then s.id else s.working_order_id end as orderId
    from (select id as request, original_sale_id as sale, corrective_sale_id as filed, null as bill,
        null as turn from invoice_corrections
      union all select null, o.id, k.corrective_sale_id, k.working_order_id, k.rowid
        from bill_reopenings k join sales o on o.working_order_id = k.working_order_id) c
    join sales s on s.id = c.sale join sales filed on filed.id = c.filed join sales own on own.id = filed.corrects_sale_id
    join sales n on n.id = iif(own.replaces_original = 1
      and not exists (select 1 ${returned} and k.corrects_sale_id = own.id), own.corrects_sale_id, own.id)
    join invoice_series i on i.id = n.series_id
    where exists (select 1 from ${request} and r.node_id <> filed.node_id)
      and not exists (select 1 from incidents a where a.code = 'bill.corrected_twice' and a.sale_id = filed.id)
      and exists (select 1 ${returned}
        group by k.node_id having c.bill is not null or max(k.total = filed.total) and -sum(k.total) >
          (select coalesce(sum(p.applied_amount), 0) from refunds p where p.sale_id in ${paying}
            and p.node_id = k.node_id and +p.state = 'completed'
            and p.id not in (${linked})
            and not exists (select 1 from ${request} and r.node_id = p.node_id and r.rowid > p.rowid)))`);
};

/** A credit and its invoice are one issue. Rank before excluding handled alerts so
 * handling one document cannot change which invoice the others name. */
export function issuedByBothBoxes(tx: Transaction) {
  return tx.all<{
    filed: string;
    orderId: string | null;
    event:
      | "invoiceReceipt"
      | "invoiceInvoice"
      | "replaceReceipt"
      | "replaceInvoice"
      | "repeatCorrection";
    originalCode: string;
    originalNumber: number;
    returnedCode: string;
    returnedNumber: number;
    standingCode: string;
    standingNumber: number;
  }>(sql`
    with issues(original, kind, id) as (
      select original_sale_id, 'invoice', invoice_sale_id from sale_reissues
      union all select corrects_sale_id, 'replacement', id from sales where replaces_original = 1
      union all select repeats_sale_id, 'repeat', id from sales where repeats_sale_id is not null
    ), ranked as (
      select issues.*, first_value(version.id) over (
        partition by original, kind order by ${newestVersionFirst}) as standing
      from issues join sales version on version.id = issues.id
    )
    select r.id as filed, a.code as originalCode, o.invoice_number as originalNumber,
      case when r.kind = 'repeat' then 'repeatCorrection'
        when r.kind = 'invoice' then iif(o.counterparty_tax_id is null, 'invoiceReceipt', 'invoiceInvoice')
        else iif(o.counterparty_tax_id is null, 'replaceReceipt', 'replaceInvoice') end as event,
      (with recursive originals(id) as (
        select o.id union
        select coalesce(link.original_sale_id, doc.corrects_sale_id) from originals
        join sales doc on doc.id = originals.id
        left join sale_reissues link on link.invoice_sale_id = doc.id
      ) select case when ${listedWithoutOrder(sql`root`)} then root.id else root.working_order_id end
        from originals join sales root on root.id = originals.id
        where root.working_order_id is not null or ${listedWithoutOrder(sql`root`)} limit 1) as orderId,
      b.code as returnedCode, f.invoice_number as returnedNumber,
      c.code as standingCode, s.invoice_number as standingNumber
    from ranked r
    join sales o on o.id = r.original join invoice_series a on a.id = o.series_id
    join sales f on f.id = r.id join invoice_series b on b.id = f.series_id
    join sales s on s.id = r.standing join invoice_series c on c.id = s.series_id
    where r.id <> r.standing and not exists (
      select 1 from incidents i where i.code = 'bill.corrected_twice' and i.sale_id = r.id)`);
}
