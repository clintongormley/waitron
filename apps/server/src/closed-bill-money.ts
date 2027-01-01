import { returnCompletedFor } from "./return-completion.js";
import { and, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import {
  receivedBeforeTip,
  workingOrders,
  billPayments,
  advanceUsedElsewhereSql,
  standingDeduction,
  correctivesOf,
  invoiceCorrections,
  refunds as refundRows,
  tenders,
  tipUsedSql,
  type Transaction,
} from "@waitron/db";
import { centsToDecimal } from "@waitron/shared";
import { listedWithoutOrder } from "./sale-originals.js";
import type { PaymentRow, RefundRow } from "./bill-payment-rows.js";
import { tendersOfPayments } from "./bill-payment-tenders.js";

// Direct refunds can predate the close. The tender freezes the meal share,
// even when a later refund returns some of that meal through the sale.
function heldShareSql(payment: SQL) {
  return sql<number>`${receivedBeforeTip(payment)}
        - coalesce((select sum(r.applied_amount) from refunds r
          where r.bill_payment_id = ${payment}.id and r.state = 'completed'), 0)
        - coalesce((select t.amount - t.tip_amount from tenders t
          where t.bill_payment_id = ${payment}.id), 0)`;
}

export function heldCentsSql(bill: SQL) {
  return sql`(select coalesce(sum(max(0, ${heldShareSql(sql`hp`)})), 0)
    from bill_payments hp where hp.working_order_id = ${bill}
    and hp.state = 'received' and hp.held > 0)`;
}

// Money the day close set aside pays what a refund leaves owing. Only the rest is overpaid.
export function usedCentsSql(sale: SQL, bill: SQL) {
  return sql`min(${heldCentsSql(bill)}, max(0, ${beforeHeldSql(sale, bill)}))`;
}

// Use the oldest money first, leaving the newest available to return.
export function usedByPayment(
  tx: Transaction,
  payments: readonly { held: number; workingOrderId: string }[],
) {
  const result = new Map<string, number>();
  for (const id of new Set(
    payments.filter((row) => row.held > 0).map((row) => row.workingOrderId),
  )) {
    let left =
      tx.get<{ used: number }>(
        sql`select ${usedCentsSql(sql`s.id`, sql`s.working_order_id`)} as used from sales s where s.working_order_id = ${id}`,
      )?.used ?? 0;
    if (left <= 0) continue;
    const rows = tx.all<{
      id: string;
      cents: number;
    }>(sql`select hp.id, ${heldShareSql(sql`hp`)} as cents from bill_payments hp
      where hp.working_order_id=${id} and hp.state='received' and hp.held>0 order by hp.received_at,hp.rowid`);
    for (const row of rows) {
      const share = Math.min(left, row.cents);
      if (share <= 0) continue;
      result.set(row.id, share);
      left -= share;
    }
  }
  return result;
}

export function undecidedCentsSql(sale: SQL, bill: SQL) {
  return sql`(${heldCentsSql(bill)} - coalesce(${usedCentsSql(sale, bill)}, 0)
    + max(0, ${overpaidBeforeHeldSql(sale, bill)}))`;
}

/** The money a day close set aside that nobody has decided on, by payment, at most `most` cents. */
export async function undecidedPayments(
  tx: Transaction,
  billId: string,
  liveExcess?: number,
  most = Infinity,
) {
  const rows = await tx
    .select({
      row: billPayments,
      cents: heldShareSql(sql`${billPayments}`),
    })
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(
      and(
        eq(workingOrders.status, liveExcess === undefined ? "settled" : "open"),
        eq(billPayments.workingOrderId, billId),
        gt(billPayments.held, 0),
        eq(billPayments.state, "received"),
      ),
    )
    .orderBy(sql`bill_payments.received_at desc, bill_payments.rowid desc`);
  if (!rows.length) return [];
  let left =
    liveExcess ??
    Number(
      (
        await tx.get<{ cents: number }>(sql`
    select ${undecidedCentsSql(sql`s.id`, sql`wo.id`)} as cents
    from working_orders wo left join sales s on s.working_order_id = wo.id where wo.id = ${billId}`)
      )?.cents ?? 0,
    );
  left = Math.min(left, most);
  return rows.flatMap(({ row, cents }) => {
    const share = Math.min(left, cents);
    if (share <= 0) return [];
    left -= share;
    return [{ row, cents: share }];
  });
}

/** A closed bill's money, in cents: the applied money its sale has kept, a deferred payment included,
 * and what it owes (negative when overpaid). */
export interface ClosedBillMoney {
  kept: number;
  owed: number;
}

/** What the sale `sale` took off for the advances it deducts, in cents, as a positive amount. */
export function deductedBySql(sale: SQL): SQL {
  return sql`(select coalesce(-sum(dl.line_gross), 0) from sale_lines dl
       where dl.sale_id = ${sale} and dl.deducts_sale_id is not null)`;
}

/**
 * The applied money, in cents, the bill `bill` has kept on its sale `sale`: the sale's tenders
 * less their tips; less what the sale's filed corrections gave back, from its own tenders or from
 * an advance's it took off; less each completed refund of its own tenders made for no correction;
 * less plain refunds of advances after give-back, found at the provider or confirmed late;
 * plus each received bill payment no tender names and that paid no advance, net of its completed
 * refunds. A refund made for a correction that has not filed is still counted as kept, as the
 * sale's total still holds it. An advance's money sits on the advance's own sale, which the sale's
 * total has already taken off; a booking's payment is the one an advance's tender does not name.
 * A null `advancesOf` counts no plain refund of an advance: the caller reads the advances' sales.
 * `counted` picks the tenders (`kt`) counted.
 */
export function keptCentsSql(sale: SQL, bill: SQL, advancesOf = bill, counted = sql`1`): SQL {
  // A correction opens only on a settled sale (`invoice_correction.not_settled`), and Give money
  // back on a full invoice opens it on the receipt it was made from (`correctionSaleOf`), so
  // `original_sale_id` is the bill's own sale. The unary `+`
  // keeps the planner off `refunds_recovery_idx`, through which it reads every completed refund.
  // A tender freezes the tip at settlement. For a later Keep, use the payment,
  // whose applied amount still includes refunds made before settlement.
  // Compare refund order with the bill’s give-back because the clock can step back.
  return sql`((select coalesce(sum(case when kt.bill_payment_id is not null
      then (select min(kt.amount - kt.tip_amount, ${receivedBeforeTip(sql`bp`)} - coalesce((select sum(br.applied_amount) from refunds br
        where br.bill_payment_id = bp.id and +br.state = 'completed'), 0))
        from bill_payments bp where bp.id = kt.bill_payment_id)
      else kt.amount - kt.tip_amount end), 0) from tenders kt
      where kt.sale_id = ${sale} and ${counted})
    - (select coalesce(sum(tr.applied_amount), 0) from invoice_corrections ic
      join invoice_correction_refunds icr on icr.invoice_correction_id = ic.id
      join refunds tr on tr.id = icr.tender_refund_id
      where ic.original_sale_id = ${sale} and +tr.state = 'completed'
        and (ic.state = 'filed' or (ic.state = 'discarded' and tr.failed_at is not null)))
    - (select coalesce(sum(kr.applied_amount), 0) from refunds kr
      indexed by refunds_sale_submission_key
      where kr.sale_id = ${sale} and +kr.state = 'completed'
        and not exists(select 1 from invoice_correction_refunds kl where kl.tender_refund_id = kr.id))
    - (select coalesce(sum(ar.applied_amount - case when ${returnedByCardSql(sql`ar`)}
        and ad.state='filed' then ${takenOffSql(sql`ar`, sql`ad`)} else 0 end), 0) from bill_payments ab
      join bill_advances aa on aa.bill_payment_id = ab.id
      join refunds ar on ar.sale_id = aa.advance_sale_id
      left join invoice_correction_refunds al on al.tender_refund_id = ar.id
      left join invoice_corrections ad on ad.id = al.invoice_correction_id
      where ab.working_order_id = ${advancesOf} and +ar.state = 'completed'
        and (+ar.source = 'payment_check' or ar.failed_at is not null or (ar.late_refund_of is not null
          and not exists(select 1 from returned_rows where row_id=ar.id)) or exists(select 1 from invoice_corrections ac
          join invoice_correction_refunds af on af.invoice_correction_id = ac.id
          join refunds prior on prior.id = af.tender_refund_id
          where ac.original_sale_id = ${sale} and ac.state = 'filed'
            and +prior.state = 'completed' and prior.rowid < ar.rowid))
        and (al.id is null or ad.state='discarded' or (${returnedByCardSql(sql`ar`)} and ad.state<>'open')))
    + (select coalesce(sum(kp.applied - coalesce((
      select sum(kb.applied_amount) from refunds kb
      where kb.bill_payment_id = kp.id and +kb.state = 'completed'
        and not exists(select 1 from invoice_correction_refunds bl where bl.tender_refund_id = kb.id)), 0)), 0)
    from bill_payments kp where kp.working_order_id = ${bill} and kp.state = 'received' and kp.held = 0
      and not exists(select 1 from tenders kn where kn.bill_payment_id = kp.id)
      and not exists(select 1 from bill_advances ka where ka.bill_payment_id = kp.id)))`;
}

/** Whether the card company returned the money of the refund `r` with no staff refund waiting for it:
 * late, or made in its own app. */
export const returnedByCardSql = (r: SQL) =>
  sql`(${r}.late_refund_of is not null or ${r}.source = 'payment_check')`;

/** What the completed refund `r` takes off its receipt through its correction `c`, in cents: one the
 * card company returned ({@link returnedByCardSql}) that opened its own correction can have given
 * back more than was left to take off. */
export const takenOffSql = (r: SQL, c: SQL) =>
  sql<number>`iif(${returnedByCardSql(r)} and ${c}.submission_id = ${r}.submission_id, ${c}.gross, ${r}.applied_amount)`;

/** A payment taken after settlement has no receipt tender. Only its correction links the refund to a sale. */
export function refundSaleSql(refund: SQL) {
  return sql<string>`coalesce(${refund}.sale_id, (select c.original_sale_id
    from invoice_correction_refunds l join invoice_corrections c on c.id = l.invoice_correction_id
    where l.tender_refund_id = ${refund}.id))`;
}

/** Per refund: `covered`, the cents its bill no longer declares (it can exceed the refund, and
 * counts money the guest paid again), and its sale's correctives' VAT rows, as JSON. Nothing is
 * covered if a correction names the refund, or if this box lacks the bill or the origin of a
 * correction not for 0.00. An advance's needs none when the same box also corrected the bill. */
export function readRefundCoverage(tx: Transaction, refunds: readonly { id: string }[]) {
  const rows = tx.all<{ id: string; covered: number; corrected: string }>(sql`
    with asked as materialized (
      select r.id, s.id as sale, coalesce(p.working_order_id, s.working_order_id) as family
      from json_each(${JSON.stringify(refunds.map(({ id }) => id))}) j
      join refunds r on r.id = j.value join sales s on s.id = ${refundSaleSql(sql`r`)} left join bill_advances a
        on a.advance_sale_id = s.id left join bill_payments p on p.id = a.bill_payment_id
    ), own as materialized (
      select distinct family, s.id as sale from asked join sales s on s.working_order_id = family
        or s.id in (select a.advance_sale_id from bill_payments p
          join bill_advances a on a.bill_payment_id = p.id where p.working_order_id = family)
    ), beyond as materialized (
      select family, sum(s.total - ${keptCentsSql(sql`s.id`, sql`s.working_order_id`, sql`null`)}
          + coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, sql`s.id`)}), 0))
        - iif(family in (select working_order_id from bill_reopenings), ${heldCentsSql(sql`family`)}, 0)
      as cents from own cross join sales s on s.id = own.sale group by family having not max(
        exists (select 1 from sales c where ${correctivesOf(sql`c`, sql`s.id`)} and c.total <> 0
          and (s.working_order_id = family or not exists (select 1 from sales o, sales b
            where o.working_order_id = family and b.node_id = c.node_id and ${correctivesOf(sql`b`, sql`o.id`)}))
          and not exists (select 1 from bill_reopenings k
            where k.corrective_sale_id = c.id union all select 1 from invoice_corrections k
            where k.original_sale_id = s.id and k.corrective_sale_id = c.id)))
    ), plain as materialized (
      select r.id, sum(r.applied_amount) over (partition by family order by r.rowid desc) as since
      from own cross join refunds r indexed by refunds_sale_submission_key on r.sale_id = own.sale
      where +r.state = 'completed' and not exists (
        select 1 from invoice_correction_refunds l where l.tender_refund_id = r.id)
    )
    select a.id, coalesce(max(0, p.since - b.cents), 0) as covered,
      (select json_group_array(json(v.value)) from sales c, json_each(c.vat_breakdown) v
        where ${correctivesOf(sql`c`, sql`a.sale`)}) as corrected
    from asked a left join beyond b on b.family = a.family left join plain p on p.id = a.id`);
  return new Map(rows.map((row) => [row.id, row]));
}

/** Whether the correction `correction` is a give-back's. The one test for the corrections a
 * reopened bill leaves out, both of what its close charges again (`changeSinceLastClose`) and of
 * what it owes (`reopenedBillMoney`): the guest keeps what was given back, whether or not it named
 * a dish left on the bill. */
export function givenBackSql(correction: SQL): SQL<number> {
  return sql<number>`exists (select 1 from ${invoiceCorrections}
    where ${invoiceCorrections.correctiveSaleId} = ${correction}.id)`;
}

/** What a reopened bill's live total less its advances loses, in cents, to what the sale `sale`'s
 * give-backs ({@link givenBackSql}) took off it: what each gave back, and any advance deduction it
 * reversed, which the live total no longer makes while {@link keptCentsSql} still leaves that
 * advance's money out. */
export function givenBackCentsSql(sale: SQL): SQL {
  return giveBacksSql(sale, sql`gc.total + 2 * ${deductedBySql(sql`gc.id`)}`);
}

/** What the sale `sale`'s give-backs handed back, tips aside, in cents: what each took off the sale's
 * total and off the advances whose deduction it reversed. Never for what the bill owes
 * ({@link givenBackCentsSql}). */
export function handedBackCentsSql(sale: SQL): SQL {
  return giveBacksSql(sale, sql`gc.total + ${deductedBySql(sql`gc.id`)}`);
}

/** {@link handedBackCentsSql} of the bill `billId`'s sale. */
export function goodwillCents(tx: Transaction, billId: string): number {
  const row = tx.get<{ goodwill: number }>(sql`
    select ${handedBackCentsSql(sql`s.id`)} as goodwill
    from sales s where s.working_order_id = ${billId}`);
  return row?.goodwill ?? 0;
}

function giveBacksSql(sale: SQL, each: SQL): SQL {
  return sql`(select coalesce(-sum(${each}), 0) from sales gc
      where ${correctivesOf(sql`gc`, sale)} and ${givenBackSql(sql`gc`)})`;
}

/** Whether the correction `c` closed a reopened bill, here or on a box whose records came back, where
 * `back` is its joined `returned_sale_bills` row. Joined, not asked for in a subquery: Find a bill
 * repeats this until SQLite refuses the query as nested too deep. */
const closedReopening = (c: SQL, back: SQL) =>
  sql`(${back}.sale_id is not null
    or exists (select 1 from bill_reopenings br where br.corrective_sale_id = ${c}.id))`;

export const deductedHereSql = (advance: SQL, bill: SQL) =>
  sql<number>`exists (select 1 from sales own where own.working_order_id = ${bill}
    and ${standingDeduction(sql`own.id`, advance)} < 0)`;

// Late records cannot change a settled bill while its own receipt still deducts the payment.
export const spentOnReopeningSql = (advance: SQL, bill: SQL) =>
  sql<number>`case when exists (select 1 from bill_reopenings br
    where br.working_order_id = ${bill} and (br.closed_at is null or not ${deductedHereSql(advance, bill)}))
    then ${advanceUsedElsewhereSql(advance, bill, "returned")} is not null else 0 end`;

/** What the advance `av`, paid by `ap`, is for in cents over what the settled bill's sale `sale` and
 * the corrections its reopenings filed take off for it; a deduction reversed outside a reopening
 * still counts, as in {@link owedCentsSql}. A booking's payment counts for nothing where
 * `spentOnReopeningSql` holds. `less` is what the advance no longer holds although its receipts
 * still say it does. */
function overBillSql(sale: SQL, less: SQL): SQL {
  return sql`max(0, case
          when ap.method = 'booking_advance'
            and ${spentOnReopeningSql(sql`av.id`, sql`ap.working_order_id`)} then 0
          else av.total + coalesce((select sum(ac.total) from sales ac
            where ${correctivesOf(sql`ac`, sql`av.id`)}), 0) - ${less} end
        + coalesce((select sum(dl.line_gross) from sale_lines dl
          cross join sales dc on dc.id = dl.sale_id
          left join returned_sale_bills db on db.sale_id = dc.id
          where dl.deducts_sale_id = av.id and (dc.id = ${sale} or (${correctivesOf(sql`dc`, sale)}
            and ${closedReopening(sql`dc`, sql`db`)}))), 0))`;
}

/** What the advance `av` has given back toward its own corrections not filed, or by the card company
 * with none yet, in cents. */
const unfiledBackSql = sql`(coalesce((select sum(ur.applied_amount) from invoice_corrections uc
            join invoice_correction_refunds ul on ul.invoice_correction_id = uc.id
            join refunds ur on ur.id = ul.tender_refund_id
            where uc.original_sale_id = av.id and uc.state <> 'filed' and +ur.state = 'completed'), 0)
          + coalesce((select sum(wr.applied_amount) from refunds wr where wr.sale_id = av.id
            and ${returnedByCardSql(sql`wr`)} and +wr.state = 'completed' and not exists
            (select 1 from invoice_correction_refunds wl where wl.tender_refund_id = wr.id)), 0))`;

/** The money each of the settled bill `bill`'s advances holds over it ({@link overBillSql}), added up. */
export function advanceExcessCentsSql(sale: SQL, bill: SQL): SQL {
  return sql`coalesce((select sum(${overBillSql(sale, unfiledBackSql)})
        from bill_payments ap join bill_advances ba on ba.bill_payment_id = ap.id
        join sales av on av.id = ba.advance_sale_id where ap.working_order_id = ${bill}), 0)`;
}

/** What one of a settled bill's advances has over the bill, in cents: the money it holds (`held`), and
 * what its receipts say (`declared`), which is more while a refund's correction is not filed. */
export interface AdvanceExcess {
  paymentId: string;
  held: number;
  declared: number;
}

/** Each {@link AdvanceExcess} of the bill `billId`; none for a bill not settled. */
export function advanceExcesses(tx: Transaction, billId: string): AdvanceExcess[] {
  return tx
    .all<AdvanceExcess>(
      sql`
    select ap.id as "paymentId", ${overBillSql(sql`s.id`, unfiledBackSql)} as held,
      ${overBillSql(sql`s.id`, sql`0`)} as declared
    from working_orders wo left join sales s on s.working_order_id = wo.id
    join bill_payments ap on ap.working_order_id = wo.id
    join bill_advances ba on ba.bill_payment_id = ap.id join sales av on av.id = ba.advance_sale_id
    where wo.id = ${billId} and wo.status = 'settled'`,
    )
    .filter(({ declared }) => declared > 0);
}

export const heldInAdvances = (excesses: readonly AdvanceExcess[]) =>
  excesses.reduce((sum, { held }) => sum + held, 0);

/** All the settled bill `bill` is overpaid, in cents: its own payments' part and its advances'. */
export const wholeOverpaidSql = (sale: SQL, bill: SQL) =>
  sql`${undecidedCentsSql(sale, bill)} + ${advanceExcessCentsSql(sale, bill)}`;

/** What of the sale `sale` was closed as a deferred payment, in cents. {@link keptCentsSql} counts it,
 * though it was never received. */
export function deferredCentsSql(sale: SQL): SQL {
  return sql`(select coalesce(sum(dt.amount), 0) from tenders dt
    where dt.sale_id = ${sale} and dt.method = 'deferred')`;
}

/** What the sale `os` and its correctives come to, in cents, excluding advance reversals outside a
 * reopening. A reopened bill already refunds those on the advance itself. */
const invoicedOfOs = sql`os.total + coalesce((select sum(oc.total +
      case when ${closedReopening(sql`oc`, sql`ob`)}
        then 0 else ${deductedBySql(sql`oc.id`)} end)
      from sales oc left join returned_sale_bills ob on ob.sale_id = oc.id
      where ${correctivesOf(sql`oc`, sql`os.id`)}), 0)`;

/** What the sale `saleId` and its correctives come to, in cents, as {@link owedCentsSql} counts them. */
export function invoicedCents(tx: Transaction, saleId: string): number {
  return tx.get<{ cents: number }>(
    sql`select ${invoicedOfOs} as cents from sales os where os.id = ${saleId}`,
  )!.cents;
}

/** What the bill owes on its sale, in cents: the sale's total and its correctives' less {@link keptCentsSql}.
 * A deferred payment counts as kept, so below zero read {@link overpaidBeforeHeldSql}. */
function beforeHeldSql(sale: SQL, bill: SQL, kept = keptCentsSql(sale, bill)): SQL {
  return sql`(select ${invoicedOfOs} - ${kept}
    from sales os where os.id = ${sale})`;
}

/** What the bill was paid over its sale, in cents, zero or below when nothing: a lower total comes off
 * the deferred payment, never received, before anything is overpaid. The payment is left out of what
 * was kept, not added back by a subquery, for {@link closedReopening}'s reason. */
const overpaidBeforeHeldSql = (sale: SQL, bill: SQL) =>
  sql`-coalesce(${beforeHeldSql(sale, bill, keptCentsSql(sale, bill, bill, sql`kt.method <> 'deferred'`))}, 0)`;

/** What a bill owes, in cents (negative when overpaid), from its total less all it kept, as
 * {@link overpaidBeforeHeldSql} works out what is overpaid. */
export const owedAfterDeferred = (owed: number, deferred: number) =>
  Math.max(owed, Math.min(0, owed + deferred));

/** Whether the bill `bill`, holding no money set aside (`held`), is overpaid on its sale `sale`
 * ({@link overpaidBeforeHeldSql}): exactly when {@link undecidedCentsSql} is above zero for it. */
export function keptOverInvoicedSql(sale: SQL, bill: SQL): SQL {
  return sql`${overpaidBeforeHeldSql(sale, bill)} > 0`;
}

function owedCentsSql(sale: SQL, bill: SQL): SQL {
  return sql`(${beforeHeldSql(sale, bill)} - ${usedCentsSql(sale, bill)})`;
}

const correctedThereSql = (advance: SQL) => sql`exists (select 1 from sales tc
      join returned_rows tb on tb.row_id = tc.id where ${correctivesOf(sql`tc`, advance)})`;

/** For the deposits the old box corrected, in cents: what the bill's receipt takes off for each, less
 * what it still holds after all its refunds, never below 0 nor over its `counted` refunds (`tr`). */
function depositsShortSql(sale: SQL, bill: SQL, counted = sql`1`): SQL {
  return sql`coalesce((select sum((select max(0, min(sum(iif(${counted}, tr.applied_amount, 0)),
            sum(tr.applied_amount) - tv.total - ${standingDeduction(sale, sql`tv.id`)}))
          from refunds tr where tr.sale_id = tv.id and +tr.state = 'completed'))
        from bill_payments tp join bill_advances ta on ta.bill_payment_id = tp.id
        join sales tv on tv.id = ta.advance_sale_id
        where tp.working_order_id = ${bill} and ${correctedThereSql(sql`tv.id`)}), 0)`;
}

/** What a closed bill owes on its sale, in cents, those deposits counted by {@link depositsShortSql}. */
function owedPastOldBoxSql(sale: SQL, bill: SQL): SQL {
  // Reads as `ab.working_order_id = <bill> and not (…)`, which keeps that column's index.
  const others = sql`${bill} and not ${correctedThereSql(sql`aa.advance_sale_id`)}`;
  return sql`(${beforeHeldSql(sale, bill, keptCentsSql(sale, bill, others))} + ${depositsShortSql(sale, bill)})`;
}

// A plain refund recorded here can also leave the bill owing. Only the provider's
// returns count, less what earlier corrections already used without a new payout.
export function alreadyBackSql(sale: SQL) {
  return sql`coalesce((select max(0, min(${owedCentsSql(sql`orig.id`, sql`wo.id`)}, ${owedPastOldBoxSql(sql`orig.id`, sql`wo.id`)},
    (select coalesce(sum(r.applied_amount), 0) from refunds r
      where r.source = 'payment_check' and r.state = 'completed' and
        (r.sale_id = orig.id or r.sale_id in (select a.advance_sale_id from bill_advances a
          join bill_payments p on p.id = a.bill_payment_id where p.working_order_id = wo.id
            and not ${correctedThereSql(sql`a.advance_sale_id`)})
        or r.bill_payment_id in (select p.id from bill_payments p where p.working_order_id = wo.id and p.held = 0
          and not exists (select 1 from tenders t where t.bill_payment_id = p.id)
          and not exists (select 1 from bill_advances a where a.bill_payment_id = p.id))))
    + ${depositsShortSql(sql`orig.id`, sql`wo.id`, sql`tr.source = 'payment_check'`)}
    - (select coalesce(sum(max(0, -s.total - ${deductedBySql(sql`s.id`)} - coalesce((select sum(r.applied_amount)
        from invoice_correction_refunds l join refunds r on r.id = l.tender_refund_id
        where l.invoice_correction_id = prior.id and r.state = 'completed'), 0)
        - coalesce((select sum(k.amount) from bill_kept_tips k where k.invoice_correction_id = prior.id), 0))), 0)
      from invoice_corrections prior join sales s on s.id = prior.corrective_sale_id
      where prior.original_sale_id = orig.id and prior.state = 'filed')))
    from sales orig join working_orders wo on wo.id = orig.working_order_id
    where orig.id = ${sale} and wo.status = 'settled'), 0)`;
}

export function alreadyBackCents(tx: Transaction, saleId: string, correction: number) {
  return Math.min(
    correction,
    tx.get<{ cents: number }>(sql`select ${alreadyBackSql(sql`${saleId}`)} as cents`)!.cents,
  );
}

/** {@link owedPastOldBoxSql}, never below 0, asked only of bills that seem to owe. */
function owedPastOldBox(tx: Transaction, billIds: readonly string[]) {
  const bill = sql`s.working_order_id`;
  const rows = tx.all<{ bill: string; cents: number }>(sql`
    select ${bill} as bill, ${owedPastOldBoxSql(sql`s.id`, bill)} as cents
    from sales s where ${bill} in (select value from json_each(${JSON.stringify(billIds)}))`);
  return new Map(rows.map((row) => [row.bill, Math.max(0, row.cents)]));
}

/** {@link ClosedBillMoney} of each of these bills that has issued a sale. */
export async function closedBillMoney(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, ClosedBillMoney>> {
  if (billIds.length === 0) return new Map();
  const { rows } = await tx.execute<{
    bill: string;
    kept: number;
    owed: number;
    deferred: number;
  }>(
    sql`select s.working_order_id as bill,
        ${keptCentsSql(sql`s.id`, sql`s.working_order_id`)} + ${usedCentsSql(sql`s.id`, sql`s.working_order_id`)} as kept,
        ${owedCentsSql(sql`s.id`, sql`s.working_order_id`)} as owed,
        ${deferredCentsSql(sql`s.id`)} as deferred
      from sales s where s.working_order_id in (${sql.join(
        billIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  );
  const money = new Map(
    rows.map((row) => [
      row.bill,
      { kept: Number(row.kept), owed: owedAfterDeferred(Number(row.owed), Number(row.deferred)) },
    ]),
  );
  const owing = [...money].flatMap(([bill, { owed }]) => (owed > 0 ? [bill] : []));
  if (owing.length > 0)
    for (const [bill, cents] of owedPastOldBox(tx, owing)) {
      const read = money.get(bill)!;
      read.owed = Math.min(read.owed, cents);
    }
  return money;
}

// The exceptions accept the risk that the old box paid after its last copy.
// An outright refusal can leave no provider status and settles only the send it
// answered. A failed refund still blocks when the provider listed the payment as returned in full.
// A completed one leaves the rest of its payment refundable, unless it gave back a kept tip, the old box's
// records so far show its payments differ, its correction is still open here (the old box may have filed
// it, and this box would then count a second refund on it as filed too), or more went back than its
// payment holds beside its tips.
// Cancelled collections use canRetryCollection.
export function emergencyRefundTenders(tx: Transaction, saleIds: string[]) {
  return new Set(
    tx
      .all<{ id: string }>(
        sql`
    select r.tender_id as id from refunds r
    join handover_activations a on a.source_node_id = r.node_id
    where a.scenario = 'emergency' and r.sale_id in (select value from json_each(${JSON.stringify(saleIds)})) and r.tender_id is not null
      and ((r.state = 'failed' and r.provider_status is not 'completed'
          and (r.provider_status = 'failed' or r.attested_by is not null or r.sent_at is null
            or (r.method = 'card' and r.send_count = 1 and r.provider_status is null))
          or r.state = 'completed' and r.kept_tip_amount = 0
          and not exists (select 1 from handover_payment_differences d where d.sale_id = r.sale_id)
          and not exists (select 1 from invoice_correction_refunds l join invoice_corrections c on c.id = l.invoice_correction_id
            where l.tender_refund_id = r.id and c.state = 'open')
          and not exists (select 1 from tenders t left join bill_advances v on v.advance_sale_id = t.sale_id
            join bill_payments p on p.id = coalesce(t.bill_payment_id, v.bill_payment_id)
            where t.id = r.tender_id and ${receivedBeforeTip(sql`p`)} < (select sum(g.applied_amount) from refunds g
              where g.state = 'completed' and (g.tender_id = t.id or g.bill_payment_id = p.id))))
        and not exists (select 1 from sales s join collection_schedule c on c.order_id = s.working_order_id
          where s.id = r.sale_id and c.cancelled_at is not null)) is not true
  `,
      )
      .map(({ id }) => id),
  );
}

export async function canRetryCollection(tx: Transaction, tenderId: string) {
  // Completed refunds travel with the invoice. Without that record the balance can be too high.
  const operations = tx.all<{ id: string; cancellation: number }>(sql`select a.operation_id as id,
      max(r.created_at=c.cancelled_at and r.method='card' and r.provider='sumup' and r.state='failed') as cancellation
    from refunds r join handover_activations a on a.source_node_id=r.node_id and a.scenario='emergency'
    join sales s on s.id=r.sale_id join collection_schedule c on c.order_id=s.working_order_id
    where r.tender_id=${tenderId} and s.fiscal_state='recorded'
      and not exists (${marksSql(sql`seen.tender_id = r.tender_id`)})
      and not exists (select 1 from handover_payment_differences d where d.sale_id=s.id)
    group by a.operation_id`);
  if (!operations.some((row) => row.cancellation)) return false;
  for (const { id } of operations) if (!(await returnCompletedFor(tx, id))) return false;
  return true;
}

/** The marks `of` picks, each a failed card refund of a payment the provider listed as returned in
 * full. One lasts for good: a later failure does not say whether the provider was
 * read, and allowing cash again by mistake would pay the guest twice. */
const marksSql = (of: SQL) => sql`select seen.provider, seen.provider_payment_ref from refunds seen
    where seen.state = 'failed' and seen.provider_status = 'completed' and ${of}`;
/** The marks of the tenders `which` picks, and of the bill payments they came from. */
const onTenders = (which: SQL) => sql`exists (select 1 from tenders paid where (${which})
    and (seen.tender_id = paid.id or seen.bill_payment_id = paid.bill_payment_id))`;

/** What the provider showed returned beyond this box's own card refunds, in cents, or null, over
 * the marked payments. Without the payments module there is no `payments` table, and no mark. */
function returnedCents(tx: Transaction, of: SQL) {
  if (!tx.get(marksSql(of))) return null;
  return tx.get<{ cents: number | null }>(sql`select nullif(sum(p.amount - coalesce((
      select sum(r.applied_amount + r.tip_amount) from refunds r where r.state = 'completed'
        and r.provider = p.provider and r.provider_payment_ref = p.payment_ref), 0)), 0) as cents
    from payments p where (p.provider, p.payment_ref) in (${marksSql(of)})`)!.cents;
}
function returnedOf(tx: Transaction, of: SQL) {
  const cents = returnedCents(tx, of);
  return cents === null ? undefined : centsToDecimal(cents);
}
export const returnedElsewhere = (tx: Transaction, which: SQL) => returnedOf(tx, onTenders(which));
export const paymentReturned = (tx: Transaction, provider: string | null, ref: string | null) =>
  returnedOf(tx, sql`(seen.provider, seen.provider_payment_ref) = (${provider}, ${ref})`);
export function refundDecision(tx: Transaction, refund: RefundRow, names: Map<string, string>) {
  return {
    ...(refund.reviewedBy &&
      (refund.providerStatus === null || refund.providerStatus === "pending") && {
        recordedBy: names.get(refund.reviewedBy)!,
        recordedAt: refund.reviewedAt!,
      }),
    ...(refund.counted &&
      !refund.reviewedBy &&
      refund.state === "failed" &&
      refund.providerStatus !== "failed" && {
        countedBy: names.get(refund.attestedBy!)!,
        countedAt: refund.failedAt!,
      }),
    ...(refund.attestedBy &&
      !refund.counted &&
      !(refund.failedAt && refund.completedAt) && {
        recordedBy: names.get(refund.attestedBy)!,
        recordedAt: (refund.failedAt ?? refund.completedAt)!,
      }),
    ...(refund.sentAt && refund.provider && { sentAt: refund.sentAt, provider: refund.provider }),
    ...failedRefundReturned(tx, refund),
  };
}

export function failedRefundReturned(tx: Transaction, r: RefundRow) {
  // An unsent attempt remembers only the new events that stopped it. A full-return mark
  // would also block cash for the balance.
  if (r.state === "failed" && r.sentAt === null && r.refsBeforeSend?.length) {
    const found = tx.get<{
      amount: number | null;
    }>(sql`select sum(applied_amount + tip_amount) as amount from refunds
      where provider = ${r.provider} and provider_payment_ref = ${r.providerPaymentRef}
        and source = 'payment_check' and provider_refund_ref in
        (select value from json_each(${JSON.stringify(r.refsBeforeSend)}))`);
    if (found?.amount) return { returned: centsToDecimal(found.amount) };
  }
  const returned = r.state === "failed" && paymentReturned(tx, r.provider, r.providerPaymentRef);
  return returned ? { returned } : {};
}

export type PaymentRefund = RefundRow & { paymentId: string; emergencySource?: true };

/** Every refund of these bill payments, oldest first: those given back from a payment before
 * its bill settled, and those given back from the tender it became. */
export async function refundsOfPayments(
  tx: Transaction,
  paymentIds: readonly string[],
): Promise<PaymentRefund[]> {
  if (paymentIds.length === 0) return [];
  const ids = [...paymentIds];
  const columns = { refund: refundRows, rowid: sql<number>`${refundRows}.rowid` };
  const direct = await tx
    .select(columns)
    .from(refundRows)
    .where(inArray(refundRows.billPaymentId, ids));
  const tendered = await tendersOfPayments(tx, ids);
  const viaTender =
    tendered.length === 0
      ? []
      : await tx
          .select(columns)
          .from(refundRows)
          .where(inArray(refundRows.saleId, [...new Set(tendered.map((tender) => tender.saleId))]));
  const blocked = viaTender.length
    ? emergencyRefundTenders(
        tx,
        tendered.map((t) => t.saleId),
      )
    : undefined;
  const paymentOfTender = new Map(tendered.map((tender) => [tender.tenderId, tender.paymentId]));
  // Two refunds can share a millisecond; a tie falls back to `rowid`, the order the rows were
  // written in.
  return [
    ...direct.map(({ refund, rowid }) => ({ refund, rowid, paymentId: refund.billPaymentId! })),
    ...viaTender.flatMap(({ refund, rowid }) => {
      const paymentId = refund.tenderId === null ? undefined : paymentOfTender.get(refund.tenderId);
      return paymentId === undefined ? [] : [{ refund, rowid, paymentId }];
    }),
  ]
    .sort((a, b) => a.refund.createdAt.localeCompare(b.refund.createdAt) || a.rowid - b.rowid)
    .map(({ refund, paymentId }) => ({
      ...refund,
      paymentId,
      ...(refund.tenderId && blocked?.has(refund.tenderId) && { emergencySource: true as const }),
    }));
}

/** Where `payment` is the id of one made with a tip, the payments whose tips its bill used. */
export const tipSourcesSql = (payment: SQL) => sql`(select b.id from bill_payments made
  join bill_payments b on b.working_order_id = made.working_order_id
  left join bill_advances ba on ba.bill_payment_id = b.id
  left join tenders bt on bt.bill_payment_id = b.id
  join refunds r on r.bill_payment_id = b.id or (r.sale_id = bt.sale_id and r.tender_id = bt.id)
    or r.sale_id = ba.advance_sale_id
  where made.id = ${payment} and ${tipUsedSql(sql`made`)} and not ${tipUsedSql(sql`b`)}
    and ${tipUsedSql(sql`r`)})`;

/** How a payment was paid; one made with a tip, as the payment the tip came from. */
export function paidBy(tx: Transaction, row: PaymentRow): PaymentRow["method"] {
  const from = sql`select method from bill_payments where id in ${tipSourcesSql(sql`${row.id}`)}`;
  return (tx.get<PaymentRow>(from) ?? row).method;
}

/** Those of these bill payments a tender names: money a settled sale holds. */
export async function tenderedPayments(
  tx: Transaction,
  paymentIds: readonly string[],
): Promise<Set<string>> {
  if (paymentIds.length === 0) return new Set();
  const rows = await tx
    .select({ id: tenders.billPaymentId })
    .from(tenders)
    .where(inArray(tenders.billPaymentId, [...paymentIds]));
  return new Set(rows.map((row) => row.id!));
}

/** Whether a whole payment may move to another bill, or why not. */
export type PaymentMove =
  | { allowed: true }
  | { refusal: "bill.payment_settled" | "bill.refund_in_progress" | "bill.advance_not_moved" };

export function paymentMove(payment: {
  advance: boolean;
  tendered: boolean;
  refunding: boolean;
}): PaymentMove {
  if (payment.advance) return { refusal: "bill.advance_not_moved" };
  if (payment.tendered) return { refusal: "bill.payment_settled" };
  if (payment.refunding) return { refusal: "bill.refund_in_progress" };
  return { allowed: true };
}

// The tender already excludes pre-settlement refunds. Only add them back
// when comparing against the bill payment's original gross.
// Two boxes can also give one tip back twice within the payment. A box taken over may have kept, and
// given back, tips never heard of here: its kept-tip refunds beyond the tips kept by the time it was
// taken over count as more tip on the payment, unless the tender's own tip is higher still.
// A tip of a payment with a receipt of its own, used to pay the bill, gave no money back.
// Leaves out a payment whose alert, open or handled, already names at least this much.
export function excessRefunds(tx: Transaction) {
  const knownToRefunder = (at: SQL) => sql`not exists (select 1 from handover_activations h
    where h.source_node_id = o.node_id and h.activated_at < ${at})`;
  return tx.all<{
    paymentId: string;
    filed: string;
    orderId: string | null;
    receipt: number;
    code: string;
    number: number;
    excess: number;
  }>(sql`
    select * from (
    select coalesce(p.id,t.id) as paymentId, s.id as filed, i.code, s.invoice_number as number,
      case when ${listedWithoutOrder(sql`s`)} then s.id else s.working_order_id end as orderId,
      s.counterparty_tax_id is null as receipt,
      max(sum(r.applied_amount + iif(a.bill_payment_id is not null and ${tipUsedSql(sql`r`)}, 0, r.tip_amount)) - coalesce(${receivedBeforeTip(sql`p`)} + p.tip, t.amount)
        + coalesce((select sum(b.applied_amount + b.tip_amount) from refunds b
          where b.bill_payment_id = p.id and b.state = 'completed'), 0),
        sum(r.tip_amount) + coalesce((select sum(b.tip_amount) from refunds b
            where b.bill_payment_id = p.id and b.state = 'completed'), 0)
        - max(t.tip_amount, coalesce(p.tip, advance.tip, t.tip_amount)
          + (select sum(unheard) from (select max(0, sum(o.kept_tip_amount)
              + coalesce((select sum(b.kept_tip_amount) from refunds b where b.bill_payment_id = p.id
                and b.state = 'completed' and ${knownToRefunder(sql`b.created_at`)}), 0)
              - coalesce((select sum(k.amount) from bill_kept_tips k where k.bill_payment_id = coalesce(p.id, advance.id)
                and ${knownToRefunder(sql`k.kept_at`)}), 0)) as unheard
            from refunds o where o.sale_id = s.id and o.tender_id = t.id and o.state = 'completed'
            group by o.node_id)))) as excess
    from refunds r join tenders t on r.tender_id = t.id
    join sales s on s.id = t.sale_id join invoice_series i on i.id = s.series_id
    left join bill_payments p on p.id = t.bill_payment_id
    left join bill_advances a on a.advance_sale_id = s.id
    left join bill_payments advance on advance.id = a.bill_payment_id
    where r.state = 'completed'
    group by t.id having excess > sum(case when (r.failed_at is not null or r.late_refund_of is not null)
      and exists (select 1 from incidents i where i.code = 'bill.refund_found'
        and i.params ->> 'foundRefundId' = r.id
        and not exists (select 1 from refunds other join returned_rows back on back.row_id = other.id
          where other.tender_id = t.id and other.id <> r.id and back.returned_at >= i.detected_at))
      then r.applied_amount + r.tip_amount else 0 end)
    union all
    select p.id, s.id, i.code, s.invoice_number, s.working_order_id, s.counterparty_tax_id is null,
      sum(r.applied_amount + r.tip_amount) - ${receivedBeforeTip(sql`p`)} - p.tip
    from refunds r join bill_payments p on p.id = r.bill_payment_id
    join sales s on s.working_order_id = p.working_order_id join invoice_series i on i.id = s.series_id
    where r.state = 'completed' and p.held = 0
      and not exists (select 1 from tenders t where t.bill_payment_id = p.id)
      and not exists (select 1 from bill_advances a where a.bill_payment_id = p.id)
    group by p.id
    ) totals where excess > 0 and not exists (select 1 from incidents a
      where a.code = 'bill.excess_refund' and a.sale_id = totals.filed
        and a.params ->> 'paymentId' = totals.paymentId and round(a.params ->> 'amount' * 100) >= totals.excess)
    order by excess desc`);
}

// A late payment belongs to the bill, not to the tender frozen at settlement.
// Cancellation and its refund share one reading. The clock may move before the failure arrives.
export function collectionRefundsOwed(tx: Transaction, orderId?: string) {
  const rows = tx.all<{
    orderId: string;
    orderNumber: number;
    since: string;
    owed: number;
    tenderId: string;
  }>(sql`
    select o.id as orderId, o.order_number as orderNumber,
      min(r.failed_at) filter (where r.created_at = c.cancelled_at) as since,
      t.amount - sum(case when r.state = 'completed' then r.applied_amount + r.tip_amount else 0 end) as owed,
      t.id as tenderId
    from collection_schedule c join working_orders o on o.id = c.order_id
    join sales s on s.working_order_id = o.id join tenders t on t.sale_id = s.id
    join refunds r on r.tender_id = t.id and r.sale_id = s.id
    where c.cancelled_at is not null
      ${orderId === undefined ? sql`` : sql`and c.order_id = ${orderId}`}
    group by t.id having since is not null and owed > 0`);
  return rows.map(({ tenderId, ...row }) => ({
    ...row,
    returned: returnedCents(tx, onTenders(sql`paid.id = ${tenderId}`)),
  }));
}

// Keep this query separate to avoid nesting it inside the transaction search.
export function paidWithTips(tx: Transaction, ids: SQL) {
  const rows = tx.all<{ id: string; methods: string }>(sql`select s.id,
      json_group_array(distinct json_object('method',b.method,'last4',p.card_last4)) as methods
    from sales s join tenders t on t.sale_id =
      coalesce((select original_sale_id from sale_reissues where invoice_sale_id = s.id), s.id)
    join bill_payments b on b.id in ${tipSourcesSql(sql`t.bill_payment_id`)}
      or (b.id = t.bill_payment_id and not ${tipUsedSql(sql`b`)})
    left join payments p on b.method = 'card' and p.bill_payment_id = b.id
      and p.state in ('captured','refunded','partially_refunded')
    where s.id in ${ids} group by s.id having max(b.id <> t.bill_payment_id)`);
  return new Map(rows.map(({ id, methods }) => [`sale:${id}`, methods]));
}
