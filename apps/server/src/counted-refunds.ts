import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { billStaffNames } from "./kept-tip-shares.js";
import type { RefundLookup } from "@waitron/payments";
import { raiseRefundFound, refundAmountOf } from "./bill-refund-alerts.js";
import { and, eq, ne, isNotNull, sql, type SQL } from "drizzle-orm";
import { billPayments, refunds, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { closedAndOwing } from "./pay-again.js";
import { readBillBalance } from "./bill-balance.js";
import type { TenderRefundDeps } from "./tender-refunds.js";
import { capture, checkCountedRefund } from "./tender-refund-sends.js";

export const week = 7 * 86400000;
export const countedOpen = (r: typeof refunds.$inferSelect) =>
  r.state === "failed" &&
  r.attestedBy !== null &&
  r.sentAt !== null &&
  (r.providerStatus === null || r.providerStatus === "pending");

export const awaitingNumber = (r: Row) =>
  r.state === "completed" &&
  r.reviewedBy !== null &&
  (r.providerStatus === null || r.providerStatus === "pending");

// A second refund may have returned the tip while the first waited for the provider.
// Both the payment and its receipt can carry those returns.
export function completedTipAmounts(tx: Transaction, row: Row) {
  if (!row.tipAmount) return;
  const left = tx.get<{ tip: number; kept: number }>(sql`
    with payment as (
      select p.id, coalesce(p.tip, t.tip_amount) as tip,
        coalesce((select sum(amount) from bill_kept_tips where bill_payment_id = p.id), 0) as kept
      from (select 1) left join tenders t on t.id = ${row.tenderId}
      left join bill_payments p on p.id = coalesce(${row.billPaymentId}, t.bill_payment_id)
    ), paid as (
      select r.tip_amount, r.kept_tip_amount from refunds r
      left join tenders rt on rt.id = r.tender_id
      join payment p on r.bill_payment_id = p.id or rt.bill_payment_id = p.id
        or r.tender_id = ${row.tenderId}
      where r.state = 'completed'
    )
    select tip - kept - coalesce((select sum(tip_amount - kept_tip_amount) from paid), 0) as tip,
      kept - coalesce((select sum(kept_tip_amount) from paid), 0) as kept from payment`)!;
  const keptTipAmount = Math.min(row.keptTipAmount, Math.max(0, left.kept));
  const tipAmount =
    keptTipAmount + Math.min(row.tipAmount - row.keptTipAmount, Math.max(0, left.tip));
  if (tipAmount === row.tipAmount) return;
  return {
    appliedAmount: row.appliedAmount + row.tipAmount - tipAmount,
    tipAmount,
    keptTipAmount,
  };
}

export async function addProviderNumber(tx: Transaction, id: string, providerRef: string) {
  return (
    await tx
      .update(refunds)
      .set({ providerRefundRef: providerRef, providerStatus: "completed", nextRetryAt: null })
      .where(eq(refunds.id, id))
      .returning()
  )[0]!;
}

export function canReview(r: Row, now: Date) {
  return (
    r.counted &&
    r.reviewedBy === null &&
    countedOpen(r) &&
    now.getTime() - Date.parse(r.sentAt!) < week
  );
}

/** Whether a counted refund of a deposit came through and is stored as a refund of its own. */
export const arrivedLate = (
  rows: readonly { lateRefundOf: string | null }[],
  counted: { id: string; state: string },
) => counted.state === "failed" && rows.some((row) => row.lateRefundOf === counted.id);

export const countedLookup = sql`${refunds.state} = 'failed' and ${refunds.attestedBy} is not null
  and ${refunds.sentAt} is not null and coalesce(${refunds.providerStatus},'pending') = 'pending'`;
export const countedSql = sql`${countedLookup}
  and not exists (select 1 from refunds arrived where arrived.sale_id = ${refunds.saleId}
    and arrived.late_refund_of = ${refunds.id})`;

export async function checkBeforeRefund(
  deps: TenderRefundDeps,
  target: string | { saleId: string },
  toCard: boolean | string = false,
) {
  const sale = typeof target === "string" ? undefined : target.saleId;
  const bill =
    typeof target === "string"
      ? target
      : deps.db.get<{ id: string }>(sql`select coalesce(p.working_order_id,s.working_order_id) as id
    from sales s left join bill_advances a on a.advance_sale_id=s.id left join bill_payments p on p.id=a.bill_payment_id
    where s.id=${target.saleId}`)?.id;
  const where = sql`(${refunds.saleId}=${sale ?? null} or ${parent(sql`${refunds}`)}=${bill ?? null})`;
  const prior = await deps.db.select().from(refunds).where(where).orderBy(refunds.id);
  const card =
    typeof toCard === "boolean"
      ? toCard
      : (
          await deps.db
            .select()
            .from(billPayments)
            .where(and(eq(billPayments.id, toCard), eq(billPayments.workingOrderId, bill!)))
        )[0]?.method === "card";
  for (const row of prior) {
    if (!countedOpen(row) || arrivedLate(prior, row)) continue;
    const checked = await checkCountedRefund(deps, row.id);
    const found = checked?.lookup;
    if (checked?.refund.state === "completed")
      throw new AppError("bill.refund_confirmed", {
        provider: row.provider!,
        money: refundAmountOf(checked.refund),
      });
    if (checked?.refund.providerStatus === "failed") continue;
    if (found?.kind === "none" && (!card || row.providerStatus !== "pending")) continue;
    if (card && (!found || found.kind === "unreachable"))
      throw new AppError("bill.refund_not_sent", { provider: row.provider! });
    if (
      card ||
      !checked ||
      (found?.kind === "match" && found.outcome !== "pending") ||
      found?.kind === "ambiguous"
    )
      throw bill
        ? new AppError("bill.refund_in_progress", { workingOrderId: bill })
        : new AppError("tender.refund_in_progress", { tenderId: row.tenderId! });
  }
  if (!card && sale !== undefined) return;
  return (tx: Transaction, own: string[] = []) => {
    const current = tx
      .select({ id: refunds.id, state: refunds.state })
      .from(refunds)
      .where(where)
      .orderBy(refunds.id)
      .all()
      .filter(({ id }) => !own.includes(id));
    if (
      current.length !== prior.length ||
      current.some(({ id, state }, i) => id !== prior[i]!.id || state !== prior[i]!.state)
    )
      throw sale
        ? new AppError("give_back.changed", { saleId: sale })
        : new AppError("bill.changed", { workingOrderId: bill! });
  };
}

type Row = typeof refunds.$inferSelect;

export async function shareEqual(
  deps: TenderRefundDeps,
  row: Row,
  answer: RefundLookup,
): Promise<RefundLookup> {
  const matches =
    answer.kind === "match" ? [answer] : answer.kind === "ambiguous" ? answer.matches : undefined;
  if (!matches) return answer;
  if (row.providerRefundRef)
    return matches.find((m) => m.providerRefundRef === row.providerRefundRef) ?? answer;
  const rows = await deps.db
    .select()
    .from(refunds)
    .where(
      and(
        eq(refunds.provider, row.provider!),
        eq(refunds.providerPaymentRef, row.providerPaymentRef!),
      ),
    )
    .orderBy(
      sql`case ${refunds.state} when 'completed' then 0 when 'pending' then 1 else 2 end`,
      // A late number given to another equal request could file the same return twice.
      sql`exists (select 1 from refunds late
        join invoice_correction_refunds leg on leg.tender_refund_id = late.id
        join invoice_corrections i on i.id = leg.invoice_correction_id
        where late.late_refund_of = ${refunds.id} and late.attested_by is not null
          and i.state = 'filed') desc`,
      refunds.sentAt,
      sql`${refunds}.rowid`,
    );
  const confirmed = new Set(
    rows.filter((r) => r.lateRefundOf && r.attestedBy).map((r) => r.lateRefundOf),
  );
  const equal = rows.filter(
    (r) =>
      r.sentAt &&
      !r.providerRefundRef &&
      (r.state === "pending" ||
        awaitingNumber(r) ||
        (countedOpen(r) && (confirmed.has(r.id) || !arrivedLate(rows, r)))) &&
      r.tipAmount + r.appliedAmount === row.tipAmount + row.appliedAmount,
  );
  if (!equal.some((r) => countedOpen(r) || awaitingNumber(r))) return answer;
  const free = matches.filter(
    (m) => !rows.some((r) => r.providerRefundRef === m.providerRefundRef),
  );
  // A failed attempt must not hide money already returned or still on its way.
  const priority = { completed: 0, pending: 1, failed: 2 };
  free.sort((a, b) => priority[a.outcome] - priority[b.outcome]);
  const counted = rows.filter((r) => countedOpen(r) && r.failedAt);
  const outside = counted.length
    ? await deps.db
        .select()
        .from(refunds)
        .where(
          and(
            eq(refunds.method, "outside_waitron"),
            eq(refunds.state, "completed"),
            sql`${paidBy(sql`${refunds}`)} = (select ${paidBy(sql`m`)} from refunds m where m.id = ${row.id})`,
          ),
        )
    : [];
  for (const o of outside) {
    const i = free.findIndex(
      (m) => m.at && counted.every((r) => m.at!.toISOString() > r.failedAt!),
    );
    if (i >= 0 && o.appliedAmount + o.tipAmount === row.appliedAmount + row.tipAmount)
      free.splice(i, 1);
  }
  equal.sort((a, b) => Number(confirmed.has(b.id)) - Number(confirmed.has(a.id)));
  for (const r of equal) {
    const i = free.findIndex((m) => !r.refsBeforeSend?.includes(m.providerRefundRef));
    const selected = i < 0 ? undefined : free.splice(i, 1)[0];
    if (r.id === row.id) return selected ?? { kind: "none" };
  }
  return { kind: "none" };
}

const parent = (
  r: SQL,
) => sql`(select p.working_order_id from bill_payments p where p.id=coalesce(${r}.bill_payment_id,
  (select bill_payment_id from tenders where id=${r}.tender_id),
  (select bill_payment_id from bill_advances where advance_sale_id=${r}.sale_id)))`;

const paidBy = (r: SQL) =>
  sql`coalesce(${r}.bill_payment_id,(select bill_payment_id from tenders where id=${r}.tender_id))`;

// Either the replacement or the late refund can finish first.
export async function alertLateRefund(tx: Transaction, row: Row, now: Date, providerTime?: Date) {
  const late = tx.all<{
    id: string;
    bill: string;
    person: string;
    returned: number;
    kept: number;
  }>(sql`select * from (select c.id,${parent(sql`c`)} as bill, original.attested_by as person,
    coalesce((select sum(r.applied_amount + r.tip_amount) from refunds r
      where r.state='completed' and r.id<>c.id and r.created_at between original.failed_at and c.completed_at
      and ${parent(sql`r`)}=${parent(sql`c`)}),0) as returned,
    coalesce((select sum(k.amount) from bill_kept_tips k join bill_payments q on q.id=k.bill_payment_id
      where q.working_order_id=${parent(sql`c`)} and k.kept_at between original.failed_at and c.completed_at),0) as kept
    from refunds c join refunds original on original.id=coalesce(c.late_refund_of,c.id)
    where c.state='completed' and ((c.failed_at is not null and c.attested_by is not null)
      or c.late_refund_of is not null)
      and ${parent(sql`c`)}=(select ${parent(sql`m`)} from refunds m where m.id=${row.id})
    ) as late where returned>0 or kept>0
      or exists(select 1 from invoice_correction_refunds l join invoice_corrections i on i.id=l.invoice_correction_id where l.tender_refund_id=late.id and i.state='discarded')`);
  const names = await billStaffNames(
    tx,
    late.map((item) => item.person),
  );
  for (const { id, bill, person, returned, kept } of late) {
    const [refund] = await tx.select().from(refunds).where(eq(refunds.id, id));
    const amount = refund!.appliedAmount + refund!.tipAmount;
    await raiseRefundFound(tx, refund!, bill, now, id === row.id ? providerTime : undefined, {
      countedBy: names.get(person)!,
      ...(returned === amount && !kept
        ? { lateOutcome: "twice" }
        : kept === amount && !returned
          ? { lateOutcome: "tip" }
          : {}),
    });
  }
  const own = tx.get<{ bill: string | null }>(
    sql`select ${parent(sql`m`)} as bill from refunds m where m.id=${row.id}`,
  )?.bill;
  if (row.failedAt && own && !late.some((l) => l.id === row.id))
    if (closedAndOwing(await readBillBalance(tx, own, { now }))) {
      const person = row.attestedBy;
      const countedBy = person && (await billStaffNames(tx, [person])).get(person);
      await raiseRefundFound(
        tx,
        row,
        own,
        now,
        providerTime,
        countedBy ? { countedBy } : undefined,
      );
    }
}

export async function excludedRefs(tx: Transaction, refund: Row): Promise<string[]> {
  const payment = await capture(tx, refund);
  const others = await tx
    .select({ ref: refunds.providerRefundRef })
    .from(refunds)
    .where(
      and(
        eq(refunds.provider, refund.provider!),
        eq(refunds.providerPaymentRef, refund.providerPaymentRef!),
        ne(refunds.id, refund.id),
        isNotNull(refunds.providerRefundRef),
      ),
    );
  const recorded = await tx
    .select({ ref: paymentRefunds.providerRefundRef })
    .from(paymentRefunds)
    .where(
      and(eq(paymentRefunds.paymentId, payment.id), isNotNull(paymentRefunds.providerRefundRef)),
    );
  return [
    ...new Set([
      ...others.map((row) => row.ref!),
      ...recorded.map((row) => row.ref!).filter((ref) => ref !== refund.providerRefundRef),
    ]),
  ];
}
