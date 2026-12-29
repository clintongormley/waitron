import { sql, type SQL } from "drizzle-orm";
import {
  advanceUsedElsewhereSql,
  cameBackSql,
  correctivesOf,
  documentCancelledBy,
  movedOn,
  newestVersionFirst,
  refundedByReplacedBoxSql,
  returnWholeSql,
  standingDeduction,
  standingDocumentId,
  type Transaction,
} from "@waitron/db";
import { listedWithoutOrder } from "./orders-list.js";

type Corrected = Record<"filed" | "code", string> & Record<"number" | "receipt", number>;

/**
 * Receipts two boxes corrected: another box's correction came back after this box, or one before it,
 * had corrected the same receipt. One with no VAT split only changed the customer. Whether both
 * were due is for a person to say: nothing kept tells.
 *
 * Said once for each receipt, naming the document both corrected, or the receipt itself where the
 * two corrected different ones. The hint and `is not null` skip the sales that correct nothing.
 */
export const correctedByBothBoxes = (tx: Transaction) =>
  tx.all<Corrected & { orderId: string | null }>(sql`
    select min(filed.id) as filed, i.code, n.invoice_number as number,
      n.counterparty_tax_id is null as receipt,
      case when ${listedWithoutOrder(sql`s`)} then s.id else s.working_order_id end as orderId
    from sales k indexed by sales_corrects_idx join sales own on own.id = k.corrects_sale_id
    left join sale_reissues ri on ri.invoice_sale_id = iif(own.replaces_original = 1, own.corrects_sale_id, own.id)
    join sales s on s.id = coalesce(ri.original_sale_id, iif(own.replaces_original = 1, own.corrects_sale_id, own.id))
    join sales filed on ${correctivesOf(sql`filed`, sql`s.id`)} and filed.node_id <> k.node_id
      and filed.rowid < k.rowid
    join sales n on n.id = iif(filed.corrects_sale_id = own.id, own.id, s.id)
    join invoice_series i on i.id = n.series_id
    where k.corrects_sale_id is not null and ${correctivesOf(sql`k`, sql`s.id`)}
      and json_array_length(k.vat_breakdown) > 0 and (filed.total <> 0
        or exists (select 1 from json_each(k.vat_breakdown) v where v.value ->> 'base' + 0 <> 0))
      and ${cameBackSql(sql`k`)}
      and not exists (select 1 from incidents a join sales x on x.id = a.sale_id
        where a.code = 'bill.corrected_twice' and ${correctivesOf(sql`x`, sql`s.id`)})
    group by s.id`);

type AdvanceElsewhere = Record<"filed" | "orderId" | "code", string> &
  Record<"amount" | "number", number> & { otherCode: string | null; otherNumber: number | null };
const standing = (id: SQL) => sql`coalesce(${standingDocumentId(id, "invoice")}, ${id})`;

/** Each bill here whose receipt takes off booking payments whose `amount` is below 0: `code` and `number` name
 * this bill's document, `otherCode` and `otherNumber` the document `other`. */
const advancesElsewhere = (tx: Transaction, amount: SQL, other: SQL) =>
  tx.all<AdvanceElsewhere>(sql`
    select own.id as filed, own.working_order_id as orderId, -sum(${amount}) as amount,
      mi.code as code, mine.invoice_number as number,
      ti.code as otherCode, theirs.invoice_number as otherNumber
    from bill_advances a join bill_payments p on p.id = a.bill_payment_id
    join sales own on own.working_order_id = p.working_order_id
    join sales mine on mine.id = ${standing(sql`own.id`)}
    join invoice_series mi on mi.id = mine.series_id
    left join sales theirs on theirs.id = ${other}
    left join invoice_series ti on ti.id = theirs.series_id
    where ${amount} < 0
    group by own.id`);

const USED_ELSEWHERE = advanceUsedElsewhereSql(sql`a.advance_sale_id`, sql`p.working_order_id`);

/** Each bill here whose booking payment {@link advanceUsedElsewhereSql} finds on another bill's receipt. */
export const advancesUsedTwice = (tx: Transaction) =>
  advancesElsewhere(
    tx,
    sql`iif(theirs.id is null, 0, ${standingDeduction(sql`own.id`, sql`a.advance_sale_id`)})`,
    standing(USED_ELSEWHERE),
  );

/** Each bill here that takes more off for a booking payment than its receipt still stands at, by money
 * a box replaced before the bill was sold gave back, where {@link advanceUsedElsewhereSql} finds no
 * other bill. The refund is looked up first, as few payments have one. None while a box that refunded
 * the payment may still send a receipt using it, nor for one corrected below zero, whose bill Reopen
 * bill cannot put right. */
export function advancesGivenBack(tx: Transaction) {
  const advance = sql`a.advance_sale_id`;
  const refunded = refundedByReplacedBoxSql(advance, sql`own.issued_at`);
  const left = sql`((select total from sales where id = ${advance})
    + (select coalesce(sum(st.total), 0) from sales st where ${correctivesOf(sql`st`, advance)}))`;
  const amount = sql`iif(p.method = 'booking_advance' and ${refunded} > 0 and ${USED_ELSEWHERE} is null
    and not exists (select 1 from refunds rw where rw.sale_id = ${advance}
      and rw.state = 'completed' and not ${returnWholeSql(sql`rw.node_id`)}) and ${left} >= 0,
    max(${standingDeduction(sql`own.id`, advance)} + ${left}, -${refunded}), 0)`;
  return advancesElsewhere(tx, amount, sql`null`);
}

/** Two boxes' sales of one bill: `back` came back from another box, `own` is the one the bill holds.
 * A correction that came back is no sale. */
export const SOLD_BY_BOTH = sql`returned_sale_bills back
  join sales returned on returned.id = back.sale_id and returned.corrects_sale_id is null
  join sales own on own.working_order_id = back.working_order_id`;

/** One of another box's sales for each bill both sold, whose payments differ, where no alert speaks
 * of the bill: too few of its sales still stood at the check. */
export const differsUnsaid = (tx: Transaction) =>
  tx.all<{ id: string }>(sql`
    select min(d.sale_id) as id from handover_payment_differences d cross join ${SOLD_BY_BOTH}
    where back.sale_id = d.sale_id and not exists (select 1 from incidents i
      where i.code in ('bill.corrected_twice', 'handover.payment_difference')
        and i.sale_id in (select said.sale_id from returned_sale_bills said
          where said.working_order_id = back.working_order_id))
    group by back.working_order_id`);

/** A credit and its invoice are one issue; an invoice since moved to another customer is none.
 * Every move is recorded against the first sale, so walk back to the document where the boxes parted.
 * Rank before excluding handled alerts so handling one document cannot change which invoice the others name. */
export function issuedByBothBoxes(tx: Transaction) {
  return tx.all<{
    filed: string;
    orderId: string | null;
    event:
      | "invoiceReceipt"
      | "invoiceInvoice"
      | "replaceReceipt"
      | "replaceInvoice"
      | "repeatCorrection"
      | "sameSale";
    originalCode: string;
    originalNumber: number;
    returnedCode: string;
    returnedNumber: number;
    standingCode: string;
    standingNumber: number;
  }>(sql`
    with issues(original, kind, id) as (
      select ri.original_sale_id, 'invoice', ri.invoice_sale_id from sale_reissues ri
        where not ${movedOn(sql`ri.invoice_sale_id`)}
      union all select corrects_sale_id, 'replacement', id from sales where replaces_original = 1
      union all select repeats_sale_id, 'repeat', id from sales where repeats_sale_id is not null
      union all select own.id, 'sameSale', sold.id from ${SOLD_BY_BOTH}
        join sales sold on sold.id in (own.id, back.sale_id)
        where not exists (select 1 from sale_voids v where v.sale_id = sold.id)
          and sold.total + coalesce((select sum(c.total) from sales c
            where ${correctivesOf(sql`c`, sql`sold.id`)}), 0) <> 0
    ), ranked as (
      select issues.*, first_value(version.id) over (
        partition by original, kind order by ${newestVersionFirst}) as standing
      from issues join sales version on version.id = issues.id
    )
    select r.id as filed, a.code as originalCode, o.invoice_number as originalNumber,
      case when r.kind = 'repeat' then 'repeatCorrection'
        when r.kind = 'sameSale' then r.kind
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
    join sales o on o.id = iif(r.kind <> 'invoice', r.original, (with recursive line(id, moves) as (
        select r.id, 0 union all select r.standing, 0
        union all select ${documentCancelledBy(sql`link.credit_sale_id`)}, line.moves + 1
          from line join sale_reissues link on link.invoice_sale_id = line.id
      ) select id from line group by id having count(*) = 2 order by min(moves) limit 1))
    join invoice_series a on a.id = o.series_id
    join sales f on f.id = r.id join invoice_series b on b.id = f.series_id
    join sales s on s.id = r.standing join invoice_series c on c.id = s.series_id
    where r.id <> r.standing and not exists (
      select 1 from incidents i where i.code = 'bill.corrected_twice' and i.sale_id = r.id)`);
}
