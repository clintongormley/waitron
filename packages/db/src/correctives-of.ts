import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

/**
 * A condition true when the `sales` row the caller names `corrective` is one of the correctives
 * that change what the sale `saleId` owes: the sale's own correctives except its replacement, and
 * the correctives of that replacement. A replacement repeats the original's full amounts and the
 * original carries the sale, so adding the replacement's total would count the sale twice; a later
 * refund corrects the replacement and still changes what the original owes. A receipt made a full
 * invoice (`sale_reissues`) adds the same two for its full invoice: the full invoice's correctives
 * except its replacement, and that replacement's. The credit and the full invoice themselves are
 * left out, so the receipt still carries the sale. A full invoice reissued by Change customer
 * (`recordCustomerReissue`) is a link too, its credit a corrective of the original, of an earlier
 * link's invoice, or of either's replacement; that credit is left out of every branch, so the
 * original still carries the sale.
 * Guard, with the lines it allows to read correctives directly: `scripts/corrective-sums.test.ts`.
 *
 * A condition on the caller's row rather than a list of ids: SQLite plans an id list with an extra
 * look-up by id for every corrective. The condition can be NULL, not false, for a row that
 * corrects nothing: never negate it.
 */
export function correctivesOf(corrective: SQL, saleId: SQL): SQL {
  return sql`((${ownCorrectivesOf(corrective, saleId)}
      or (${corrective}.corrects_sale_id in
        (select correctives_of_ri.invoice_sale_id
          from sale_reissues correctives_of_ri indexed by sale_reissues_original_key
          where correctives_of_ri.original_sale_id = ${saleId})
        and ${corrective}.replaces_original = 0)
      or ${corrective}.corrects_sale_id in
        (select correctives_of_ir.id
          from sale_reissues correctives_of_ri indexed by sale_reissues_original_key
          join sales correctives_of_ir indexed by sales_one_replacement_uq
            on correctives_of_ir.corrects_sale_id = correctives_of_ri.invoice_sale_id
            and correctives_of_ir.replaces_original = 1
          where correctives_of_ri.original_sale_id = ${saleId}))
      and not exists (select 1 from sale_reissues correctives_of_cr indexed by sale_reissues_credit_key
        where correctives_of_cr.credit_sale_id = ${corrective}.id))`;
}

/**
 * {@link correctivesOf} without a full invoice the sale was made into, and without leaving a link's
 * credit out: the sale's own correctives except its replacement, and that replacement's. NULL, not
 * false, for a row that corrects nothing.
 */
export function ownCorrectivesOf(corrective: SQL, saleId: SQL): SQL {
  return sql`((${corrective}.corrects_sale_id = ${saleId} and ${corrective}.replaces_original = 0)
      or ${corrective}.corrects_sale_id in
        (select correctives_of_r.id from sales correctives_of_r
          where correctives_of_r.corrects_sale_id = ${saleId} and correctives_of_r.replaces_original = 1))`;
}

/** `with recursive originals(id)`: `saleId` and every sale it was made from, back through
 * corrections, credits and full invoices (`sale_reissues`). */
export function originalsOf(saleId: SQL): SQL {
  return sql`with recursive originals(id) as (
      select ${saleId}
      union
      select coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) from sales s
        join originals o on s.id = o.id
        left join sale_reissues ri indexed by sale_reissues_invoice_key on ri.invoice_sale_id = s.id
        where coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) is not null
    )`;
}

/** The id of the document the credit `creditSaleId` cancelled when a bill was invoiced again: the
 * receipt, or the full invoice, even where the credit corrects that invoice's replacement. */
export function documentCancelledBy(creditSaleId: SQLWrapper): SQL<string | null> {
  return sql`(select coalesce(cancelled_k.credits_sale_id, cancelled_r.corrects_sale_id, cancelled_k.corrects_sale_id)
    from sales cancelled_k left join sales cancelled_r
      on cancelled_r.id = cancelled_k.corrects_sale_id and cancelled_r.replaces_original = 1
    where cancelled_k.id = ${creditSaleId})`;
}

/** A condition true when the `sale_reissues` row whose credit is `creditSaleId` made a receipt a full
 * invoice. A later move of that invoice names the receipt as its original too, and is false. */
export function linkFromReceipt(creditSaleId: SQLWrapper): SQL {
  return sql`exists (select 1 from sales link_credit
    where link_credit.id = ${creditSaleId} and link_credit.credits_sale_id is not null)`;
}

/** A condition true when the receipt or full invoice `saleId` was invoiced again: a link's credit
 * cancels it or its replacement. False for the replacement's own id. */
export function movedOn(saleId: SQLWrapper): SQL {
  return sql`exists (select 1 from sale_reissues moved_on
    where moved_on.original_sale_id = coalesce((select moved_from.original_sale_id
        from sale_reissues moved_from where moved_from.invoice_sale_id = ${saleId}), ${saleId})
      and ${documentCancelledBy(sql`moved_on.credit_sale_id`)} = ${saleId})`;
}

/** The id of the sale stamped earliest, by its own local time, among `saleId` and the sales issuing
 * that correction again: `saleId` itself when none does, answered without the slower walk. */
export function earliestOfRepeats(saleId: SQL): SQL {
  return sql`case when not exists (select 1 from sales r indexed by sales_one_repeat_uq
      where r.repeats_sale_id = ${saleId} and r.repeats_sale_id is not null) then ${saleId}
    else (with recursive line(id) as (
      select ${saleId}
      union
      select r.id from line join sales r indexed by sales_one_repeat_uq
        on r.repeats_sale_id = line.id and r.repeats_sale_id is not null
    ) select e.id from line join sales e on e.id = line.id
      order by datetime(e.issued_at, printf('%+d minutes', e.issued_offset_minutes)) limit 1) end`;
}

/** The id of the first correction in the line of repeats ending at `saleId`, the one carrying the
 * change: `saleId` itself when it repeats none. */
export function firstOfRepeatsSql(saleId: SQL): SQL {
  return sql`(with recursive repeating(id, repeats) as (
      select r.id, r.repeats_sale_id from sales r where r.id = ${saleId}
      union
      select r.id, r.repeats_sale_id from repeating join sales r on r.id = repeating.repeats
    ) select id from repeating where repeats is null)`;
}

/** Whether another box's correction `c` came back here: it has no lines, as a give-back's, or its
 * return named its bill (`returned_sale_bills`). One only copied has lines and no such row, whatever
 * filed it: Close without paying leaves neither a reopening nor a request to know it by. True too of
 * this box's own with no lines, as one that only changed the customer. */
export function cameBackSql(c: SQL): SQL<number> {
  return sql<number>`(not exists (select 1 from sale_lines cl where cl.sale_id = ${c}.id)
    or exists (select 1 from returned_sale_bills cb where cb.sale_id = ${c}.id))`;
}

/** Whether any lines the correction `c` has are of a reopened bill's close, here or on a box whose
 * records came back: only such a correction comes back with its lines. */
export function closedReopeningSql(c: SQL): SQL<number> {
  return sql<number>`(exists (select 1 from bill_reopenings cr where cr.corrective_sale_id = ${c}.id)
    or ${cameBackSql(c)})`;
}

/** What the receipt `sale` and its correctives still take off for the advance `advance`, in cents: 0 or less. */
export const standingDeduction = (sale: SQL, advance: SQL) => sql`(
  select coalesce(sum(tn.line_gross), 0)
  from sale_lines tn join sales tc on tc.id = tn.sale_id where tn.deducts_sale_id = ${advance}
    and (tc.id = ${sale} or ${correctivesOf(sql`tc`, sale)}))`;

/** What `sale` and its correctives still take off for advances, in cents: 0 or less. Below 0, dishes the
 * advances paid for are still sold. With `upTo`, a rowid, only the correctives written no later. It
 * is 0 where the lines do not say:
 * - a corrective counted has no lines, and it changed the total or came back from another box. One
 *   that only changed the customer moved nothing: its total is 0 and its VAT split empty;
 * - a new bill was opened from this one, whose whole credit can leave the advance's line alone
 *   (`standingCredit` in `packages/core/src/standing-credit.ts`). */
export function advancesStillTakenOff(sale: SQL, upTo?: SQL): SQL<number> {
  const counted = sql`${correctivesOf(sql`mc`, sale)}${upTo === undefined ? sql.empty() : sql` and mc.rowid <= ${upTo}`}`;
  return sql<number>`case
    when exists (select 1 from sales mc where ${counted}
        and (mc.total <> 0 or (mc.vat_breakdown <> '[]'
          and exists (select 1 from returned_rows mr where mr.row_id = mc.id)))
        and not exists (select 1 from sale_lines ml where ml.sale_id = mc.id))
      or exists (select 1 from sales mb join working_orders mw on mw.reopened_from = mb.working_order_id
        where mb.id = coalesce((select mi.original_sale_id from sale_reissues mi
          where mi.invoice_sale_id = ${sale}), ${sale})) then 0
    else (select coalesce(sum(ml.line_gross), 0) from sale_lines ml
        where ml.sale_id = ${sale} and ml.advance_role = 'deduction')
      + (select coalesce(sum(ml.line_gross), 0) from sales mc join sale_lines ml on ml.sale_id = mc.id
        where ${counted} and ml.advance_role = 'deduction') end`;
}

/** Whether the box `node` is not known to have sent only part of its records back after its latest switch. */
export const returnWholeSql = (node: SQL): SQL<number> => sql<number>`
        coalesce((select max(whole) from (select count(*) = hb.batch_count as whole
          from handover_activations ha join handover_return_batches hb on hb.operation_id = ha.operation_id
          where ha.source_node_id = ${node} and not exists (select 1 from handover_activations hn
            where hn.source_node_id = ha.source_node_id and hn.rowid > ha.rowid)
          group by hb.operation_id, hb.inventory)), 1)`;

/** The receipt of another bill than `bill` that still takes the advance `advance` off, null for none. Two
 * boxes can each have used one booking payment. None counts once a receipt of `bill` came back too: the
 * other box may have moved part of that bill onto the bill it used the payment on. A receipt that comes
 * back names its bill only where this box holds that bill, so one naming none counts as another bill's.
 * A full invoice made from a receipt names none either, and that receipt answers for it. Nor does one
 * count while a receipt of its bill that this box issued stands above zero, that bill being charged
 * twice, or while the return after the latest switch from the box that issued it is known to be partial.
 * That counts batches, where `returnCompletedFor` also checks their digests. */
export function advanceUsedElsewhereSql(
  advance: SQL,
  bill: SQL,
  scope: "all" | "returned" = "all",
): SQL<string | null> {
  // On reopening, an earlier local receipt can belong to this meal under a different bill id.
  const returned =
    scope === "returned"
      ? sql`and exists (select 1 from returned_rows tt where tt.row_id = te.id)`
      : sql``;
  // A bill reopened onto a new bill is still the same meal.
  const meal = sql`(with recursive meal(id) as (select ${bill}
      union select mw.reopened_from from working_orders mw join meal on mw.id = meal.id
        where mw.reopened_from is not null) select id from meal)`;
  return sql<
    string | null
  >`(select te.id from sale_lines tl cross join sales te on te.id = tl.sale_id
      where tl.deducts_sale_id = ${advance} and te.corrects_sale_id is null
        and (te.working_order_id is null or te.working_order_id not in ${meal}) ${returned}
        and not exists (select 1 from sale_reissues ti where ti.invoice_sale_id = te.id)
        and not exists (select 1 from returned_sale_bills tr join sales ts on ts.id = tr.sale_id
          where tr.working_order_id in ${meal} and ts.corrects_sale_id is null)
        and not exists (select 1 from returned_sale_bills tb
          join sales tw on tw.working_order_id = tb.working_order_id where tb.sale_id = te.id
            and tw.total + coalesce((select sum(tz.total) from sales tz
              where ${correctivesOf(sql`tz`, sql`tw.id`)}), 0) > 0)
        and ${returnWholeSql(sql`te.node_id`)}
        and ${standingDeduction(sql`te.id`, advance)} < 0 limit 1)`;
}
