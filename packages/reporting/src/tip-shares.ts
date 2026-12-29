import { sql } from "drizzle-orm";
import { removedLine, type Transaction } from "@waitron/db";
import { centsToDecimal, decimalToCents, shareByWeight } from "@waitron/shared";
import { arrivedOr } from "./business-day.js";
import { cashMovements } from "./cash-up.js";
import type { DailyCloseInput } from "./types.js";

export async function tipMovements(
  tx: Transaction,
  input: DailyCloseInput,
  to = input.businessDay,
  returnedFrom?: DailyCloseInput,
) {
  const { rows } = await tx.execute<{
    movedAt: string;
    returnedBefore: number;
    tip: number;
    paymentId: string | null;
    refundId: string | null;
    orderId: string | null;
    departmentId: string | null;
    paidAt: string | null;
    taker: string | null;
  }>(sql`
    select m.moved_at as movedAt, m.tip, m.payment_id as paymentId, m.refund_id as refundId,
      coalesce(m.working_order_id,h.working_order_id) as orderId,
      coalesce(h.receipt_department_id, wo.department_id) as departmentId, m.paid_at as paidAt, m.taker,
      case when m.refund_id is null then 0 else (
        select coalesce(sum(r.tip_amount - r.kept_tip_amount), 0)
        from refunds r
        where r.state = 'completed'
          and (${arrivedOr(sql`r.id`, sql`r.completed_at`)}, r.id) < (m.moved_at, m.refund_id)
          and (r.bill_payment_id = m.payment_id or r.tender_id = m.payment_id
            or r.tender_id in (select id from tenders where bill_payment_id = m.payment_id))
      ) end as returnedBefore
    ${payments(input, to)}
    where m.tip <> 0
    ${
      returnedFrom
        ? sql`and m.refund_id is not null and m.payment_id in (
      select payment_id from (${cashMovements(returnedFrom)}) where refund_id is null and tip > 0
      union all select row_id from returned_rows
    )`
        : sql``
    }
  `);
  return rows;
}

function splitTips(cents: number, weights: ReadonlyMap<string, number>) {
  const people = [...weights].filter(([, weight]) => weight > 0);
  const result = new Map<string | null, number>();
  if (!people.length) return result.set(null, cents);
  const amounts = shareByWeight(
    centsToDecimal(Math.abs(cents)),
    people.map(([, weight]) => centsToDecimal(weight)),
  );
  people.forEach(([id], i) => result.set(id, Math.sign(cents) * decimalToCents(amounts[i]!)));
  return result;
}

export function tipServiceWeights(
  ids: readonly string[],
  credits: ReadonlyMap<string, ReadonlyMap<string | null, number>>,
  bill: { orderId: string | null; taker: string | null },
) {
  const lines = bill.orderId === null ? undefined : credits.get(bill.orderId);
  const weights = new Map<string, number>();
  if (lines?.size && ![...lines.values()].some((value) => value > 0)) {
    if (bill.taker && ids.includes(bill.taker)) weights.set(bill.taker, 1);
  } else if (lines) {
    for (const id of ids) {
      const value = lines.get(id) ?? 0;
      if (value > 0) weights.set(id, value);
    }
  }
  return weights;
}

export function dailyTipShares(
  choice: { method: "own" | "hours" | "equal"; personIds: readonly string[] } | null,
  minutes: ReadonlyMap<string, number>,
  credits: ReadonlyMap<string, ReadonlyMap<string | null, number>>,
  bills: readonly { orderId: string | null; tip: number; taker: string | null }[],
) {
  const ids = choice?.personIds ?? [];
  const worked = new Map<string, number>();
  for (const id of ids) {
    const time = minutes.get(id) ?? 0;
    if (time > 0) worked.set(id, choice?.method === "equal" ? 1 : time);
  }
  if (choice?.method !== "own")
    return splitTips(
      bills.reduce((sum, b) => sum + b.tip, 0),
      worked,
    );
  const servers = new Set<string | null>();
  for (const lines of credits.values()) for (const id of lines.keys()) servers.add(id);
  const fallback = new Map([...worked].filter(([id]) => servers.has(id)));
  const totals = new Map<string | null, number>();
  let unassigned = 0;
  for (const bill of bills) {
    const weights = tipServiceWeights(ids, credits, bill);
    if (!weights.size) unassigned += bill.tip;
    else add(splitTips(bill.tip, weights));
  }
  if (unassigned) add(splitTips(unassigned, fallback));
  return totals;
  function add(shares: Map<string | null, number>) {
    for (const [id, amount] of shares) totals.set(id, (totals.get(id) ?? 0) + amount);
  }
}

export async function servedValues(
  tx: Transaction,
  input: DailyCloseInput,
  departmentId: string | null,
) {
  const { rows } = await tx.execute<{
    orderId: string;
    personId: string | null;
    value: number;
  }>(sql`
  select l.working_order_id as orderId,l.credited_to as personId,sum(l.line_total) as value
  from working_order_lines l
  where l.working_order_id in (
    select coalesce(m.working_order_id,h.working_order_id)
    ${payments(input)}
    where m.refund_id is null
      and coalesce(h.receipt_department_id, wo.department_id) is ${departmentId}
  )
  and not ${removedLine(sql`l.id`)}
  group by l.working_order_id,l.credited_to
 `);
  const orders = new Map<string, Map<string | null, number>>();
  for (const { orderId, personId, value } of rows) {
    const lines = orders.get(orderId) ?? new Map<string | null, number>();
    lines.set(personId, value);
    orders.set(orderId, lines);
  }
  return orders;
}

function payments(input: DailyCloseInput, to = input.businessDay) {
  return sql`
    from (${cashMovements(input, to)}) m
    left join sales s on s.working_order_id = m.working_order_id
    left join sales h on h.id = coalesce(m.sale_id, s.id)
    left join working_orders wo on wo.id = m.working_order_id
 `;
}
