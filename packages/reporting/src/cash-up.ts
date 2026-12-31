import { sql, type SQL } from "drizzle-orm";
import { receivedBeforeTip, tipUsedSql, type Transaction } from "@waitron/db";
import { addDecimal, decimal, rawCentsToDecimal, readOrigin } from "@waitron/shared";
import {
  arrivedOr,
  businessDayRangeWindow,
  countsIn,
  nodeScopeClause,
  saleCountsAt,
} from "./business-day.js";
import type {
  DailyCloseInput,
  DepartmentTakings,
  OriginCashUp,
  TenderMethodLine,
} from "./types.js";

/** Bill-derived tenders and provider refund evidence are excluded: their payment/refund ledgers already count the movement.
 * A booking payment taken off a bill moved no money there: it came on its own invoice's tender.
 * Nor did a tip used to pay the bill: only the tip changes.
 * Zero method lines stay: a drawer that moved cash still needs counting. */
export async function computeCashUp(tx: Transaction, input: DailyCloseInput) {
  // Unique working-order, sale and department keys keep these joins from multiplying money.
  const { rows } = await tx.execute<{
    source: string;
    device_id: string | null;
    method: TenderMethodLine["method"];
    department_id: string | null;
    department_name: string | null;
    active: number | null;
    amount: string;
    tip: string;
    cash_for_card: string;
  }>(sql`
    select m.source, m.device_id, m.method, d.id as department_id, d.name as department_name, d.active,
      cast(sum(m.amount) as text) as amount, cast(sum(m.tip) as text) as tip,
      cast(sum(m.cash_for_card) as text) as cash_for_card
    from (${attributedMovements(input)}) m
    left join sales s on s.working_order_id = m.working_order_id
    left join sales h on h.id = coalesce(m.sale_id, s.id)
    left join working_orders wo on wo.id = m.working_order_id
    left join departments d on d.id = coalesce(h.receipt_department_id, wo.department_id)
    group by m.source, m.device_id, m.method, d.id
    order by m.source, m.device_id, m.method, d.id
  `);
  const origins = new Map<string, Omit<OriginCashUp, "cashTakings">>();
  const departments = new Map<string | null, DepartmentTakings>();
  let tenderTotal = decimal("0.00");
  let tipTotal = decimal("0.00");
  let cashGivenBackForCardPayments = decimal("0.00");
  for (const r of rows) {
    const line: TenderMethodLine = {
      method: r.method,
      amount: rawCentsToDecimal(r.amount),
      tip: rawCentsToDecimal(r.tip),
    };
    const key = JSON.stringify([r.source, r.device_id]);
    let origin = origins.get(key);
    if (origin === undefined) {
      origin = { ...readOrigin(r.source, r.device_id), byMethod: [] };
      origins.set(key, origin);
    }
    addMethod(origin.byMethod, line);
    let department = departments.get(r.department_id);
    if (department === undefined) {
      department = {
        departmentId: r.department_id,
        departmentName: r.department_name,
        active: r.active === null ? null : r.active === 1,
        byMethod: [],
        billsClosed: { count: 0, total: decimal("0.00") },
      };
      departments.set(r.department_id, department);
    }
    addMethod(department.byMethod, line);
    tenderTotal = addDecimal(tenderTotal, line.amount);
    tipTotal = addDecimal(tipTotal, line.tip);
    cashGivenBackForCardPayments = addDecimal(
      cashGivenBackForCardPayments,
      rawCentsToDecimal(r.cash_for_card),
    );
  }
  const byOrigin: OriginCashUp[] = [...origins.values()].map((row) => ({
    ...row,
    cashTakings: row.byMethod.find((m) => m.method === "cash")?.amount ?? decimal("0.00"),
  }));
  const departmentTakings = [...departments.values()];
  for (const row of departmentTakings)
    row.byMethod.sort((a, b) => Number(a.method > b.method) - Number(a.method < b.method));
  return {
    cash: {
      byOrigin,
      tenderTotal,
      tipTotal,
      ...(cashGivenBackForCardPayments === "0.00" ? {} : { cashGivenBackForCardPayments }),
    },
    departmentTakings,
  };
}

function addMethod(lines: TenderMethodLine[], line: TenderMethodLine): void {
  const existing = lines.find((row) => row.method === line.method);
  if (existing === undefined) lines.push({ ...line });
  else {
    existing.amount = addDecimal(existing.amount, line.amount);
    existing.tip = addDecimal(existing.tip, line.tip);
  }
}

/** When payment `bp` counts: when it was received. Where the close of day then issued its bill's sale,
 * which then counts on the day the bill was opened, when it was asked for instead; not one with its own
 * receipt, whose sale is that receipt. Reopening a bill can carry its payments to a copy, so the sale
 * is looked for on the bills this one was reopened from too; a copy's own sale counts on the day the
 * copy was opened, so it moves no payment asked for before. Slow: ask only when needed. */
const COUNTED_AT = sql`case when exists (
    with recursive bills(id) as (
      select bp.working_order_id
      union select o.reopened_from from working_orders o join bills on o.id = bills.id
        where o.reopened_from is not null)
    select 1 from bills join sales closed on closed.working_order_id = bills.id
      join working_orders opened on opened.id = bills.id
      where closed.source = 'business_day_close' and closed.issued_at >= bp.received_at
        and ${saleCountsAt("closed")} < closed.issued_at
        and opened.trusted_opened_at <= bp.created_at
  ) and not exists (select 1 from bill_advances a where a.bill_payment_id = bp.id)
  then bp.created_at else bp.received_at end`;

const USED = tipUsedSql(sql`r`);

/** The money refund `r` gave back, its tip included: none for a tip used to pay the bill. */
const GIVEN_BACK = sql`case when ${USED} then 0 else r.applied_amount + r.tip_amount end`;

/** How refund `r` was paid out. A tip used to pay the bill counts under `paid`, the method of the
 * payment that held it. */
const refundedBy = (paid: SQL) => sql`case when ${USED} then ${paid} else r.method end`;

// Match each keep or payout to the oldest unused cents, including earlier days.
// A booking's receipt no card reader took, and tips used a second time, keep the cash fallback.
function attributedMovements(input: DailyCloseInput) {
  return sql`
    with moves as materialized (${cashMovements(input)}),
    used as (
      select distinct bp.id, bp.fingerprint from moves m join bill_payments bp on bp.id = m.payment_id
      where ${tipUsedSql(sql`bp`)}
    ), parts as (
      select u.id, r.tip_amount as size, p.method,
        sum(r.tip_amount) over (partition by u.id order by p.received_at, p.rowid, r.rowid) as finish
      from used u join refunds r on r.fingerprint = u.fingerprint and r.state = 'completed'
      left join tenders t on t.id = r.tender_id
      left join bill_payments p on p.id = coalesce(r.bill_payment_id, t.bill_payment_id)
    ), events as (
      select u.id, k.id as event, k.amount as size, k.kept_at as at_time, 0 as payout, k.rowid as seq
      from used u join bill_kept_tips k on k.bill_payment_id = u.id
      union all
      select u.id, r.id, r.applied_amount, r.completed_at, 1, r.rowid
      from refunds r left join tenders t on t.id = r.tender_id
      join used u on u.id = coalesce(r.bill_payment_id, t.bill_payment_id)
      where r.state = 'completed'
    ), spent as (
      select *, sum(size) over (partition by id order by at_time, payout, seq) as finish from events
    ), card as (
      select s.id, s.event, sum(max(0, min(p.finish, s.finish) -
        max(p.finish - p.size, s.finish - s.size))) as share
      from spent s join parts p on p.id = s.id and p.method = 'card'
      group by s.id, s.event
    ), split as (
      select m.*, coalesce(c.share, 0) as share from moves m
      left join card c on c.id = m.payment_id and c.event = coalesce(m.keep_id, m.refund_id)
    )
    select source, device_id, method, amount, tip - case when keep_id is null then 0 else share end as tip,
      sale_id, working_order_id, cash_for_card + case when amount < 0 and method = 'cash' then share else 0 end as cash_for_card
    from split where keep_id is null or share <> tip
    union all
    select source, device_id, 'card', 0, share, sale_id, working_order_id, 0
    from split where keep_id is not null and share > 0
  `;
}

export function cashMovements(input: DailyCloseInput, to = input.businessDay) {
  const window = businessDayRangeWindow({
    ...input,
    fromBusinessDay: input.businessDay,
    toBusinessDay: to,
  });
  return sql`
      select s.source as source, s.device_id as device_id, case when place.advance_sale_id is null then t.method
             when place.printer_id is null then 'outside_waitron'
             else 'cash' end as method,
        t.amount as amount, t.tip_amount as tip, s.id as sale_id, null as working_order_id,
        0 as cash_for_card, t.id as payment_id, null as refund_id, t.settled_at as paid_at, s.operator_id as taker, ${arrivedOr(sql`t.id`, sql`t.settled_at`)} as moved_at, null as keep_id
      from tenders t
      join sales s on s.id = t.sale_id
      left join advance_places place on place.advance_sale_id = s.id
      where t.bill_payment_id is null
        and ${countsIn(window, sql`t.id`, sql`t.settled_at`)}
        ${nodeScopeClause(input.nodeIds)}
      union all
      select bp.source, bp.device_id, bp.method, ${receivedBeforeTip(sql`bp`)} + bp.tip,
        bp.tip - (select coalesce(sum(k.amount), 0) from bill_kept_tips k where k.bill_payment_id = bp.id),
        null, bp.working_order_id, 0, bp.id, null, ${COUNTED_AT}, bp.requested_by, ${COUNTED_AT}, null
      from bill_payments bp
      join working_orders wo on wo.id = bp.working_order_id
      where bp.state = 'received'
        and bp.method <> 'booking_advance'
        and not ${tipUsedSql(sql`bp`)}
        and (${window(sql`bp.received_at`)} or ${window(sql`bp.created_at`)})
        and (${window(sql`bp.received_at`)} and ${window(sql`bp.created_at`)} or ${window(COUNTED_AT)})
        ${nodeScopeClause(input.nodeIds, sql`wo.node_id`)}
      union all
      select bp.source, bp.device_id,
        case when bp.method <> 'booking_advance' then bp.method
          when place.advance_sale_id is null then taken.method
          when place.printer_id is null then 'outside_waitron' else 'cash' end,
        0, k.amount, null, bp.working_order_id, 0, bp.id, null, k.kept_at, bp.requested_by, k.kept_at, k.id
      from bill_kept_tips k
      join bill_payments bp on bp.id = k.bill_payment_id
      left join bill_advances booked on booked.bill_payment_id = bp.id and bp.method = 'booking_advance'
      left join tenders taken on taken.sale_id = booked.advance_sale_id
      left join advance_places place on place.advance_sale_id = booked.advance_sale_id
      join working_orders wo on wo.id = bp.working_order_id
      where bp.state = 'received'
        and ${window(sql`k.kept_at`)}
        ${nodeScopeClause(input.nodeIds, sql`wo.node_id`)}
      union all
      select r.source, r.device_id, ${refundedBy(sql`bp.method`)}, -(${GIVEN_BACK}), -r.tip_amount, null, bp.working_order_id,
        case when r.method = 'cash' and bp.method = 'card' then ${GIVEN_BACK} else 0 end, bp.id, r.id, ${COUNTED_AT}, bp.requested_by, r.completed_at, null
      from refunds r
      join bill_payments bp on bp.id = r.bill_payment_id
      join working_orders wo on wo.id = bp.working_order_id
      where r.state = 'completed'
        and ${window(sql`r.completed_at`)}
        ${nodeScopeClause(input.nodeIds, sql`wo.node_id`)}
      union all
      select r.source, r.device_id, ${refundedBy(sql`case when place.advance_sale_id is null then t.method
          when place.printer_id is null then 'outside_waitron' else 'cash' end`)}, -(${GIVEN_BACK}), -r.tip_amount,
        case when bp.method = 'booking_advance' then null else r.sale_id end, bp.working_order_id,
        case when r.method = 'cash' and t.method = 'card' then ${GIVEN_BACK} else 0 end,
        coalesce(bp.id, t.id), r.id, coalesce(${COUNTED_AT}, t.settled_at), coalesce(bp.requested_by, original.operator_id), ${arrivedOr(sql`r.id`, sql`r.completed_at`)}, null
      from refunds r
      left join tenders t on t.id = r.tender_id
      left join bill_payments bp on bp.id = coalesce(case when r.kept_tip_amount > 0 then
        (select a.bill_payment_id from bill_advances a where a.advance_sale_id = r.sale_id) end, t.bill_payment_id)
      left join sales original on original.id = r.sale_id
      left join advance_places place on place.advance_sale_id = r.sale_id
      where r.sale_id is not null and r.state = 'completed'
        and ${countsIn(window, sql`r.id`, sql`r.completed_at`)}
        ${nodeScopeClause(input.nodeIds, sql`r.node_id`)}
  `;
}
