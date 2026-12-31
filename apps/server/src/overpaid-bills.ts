import { readBillBalance } from "./bill-balance.js";
import { tableNames } from "./receipt-order.js";
import {
  businessDayAt,
  businessDayBounds,
  centsToDecimal,
  decimalToCents,
  type BusinessDayClock,
} from "@waitron/shared";
import { readIssuedSales } from "./sale-due.js";
import { keptTipShares } from "./kept-tip-shares.js";
import { mostOverpaid } from "./closed-money-counted-once.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import {
  advanceExcessCentsSql,
  keptOverInvoicedSql,
  wholeOverpaidSql,
} from "./closed-bill-money.js";
import { sql } from "drizzle-orm";
import { standingDeparture, type Transaction } from "@waitron/db";

/** What each unsettled bill that has its receipt was paid over what it owes, in cents, from the
 * business day after the one it was opened on; money a day close set aside counts at once. Left out
 * while a card pays for its dishes on another open bill: if that fails, they come back to this one.
 * Also names, with no amount, each settled bill that staff reopened before today, that a day close
 * reopened, or that was reopened and has no open table, and that is overpaid
 * ({@link keptOverInvoicedSql}), and each whose advances hold more than it took off:
 * {@link overpaidRelation} works out a settled bill's extra itself, and finds by itself the bills
 * with money set aside. */
export async function openExcess(tx: Transaction, clock: BusinessDayClock, now: Date) {
  const dayStartedAt = businessDayBounds(clock, businessDayAt(clock, now)).startAt;
  const { rows } = await tx.execute<{ bill: string }>(sql`
    select wo.id as bill from working_orders wo join sales s on s.working_order_id = wo.id
    where wo.status in ('open', 'placed') and wo.before_restore = 0
      and exists (select 1 from bill_payments bp
        where bp.working_order_id = wo.id and bp.state = 'received'
          and (bp.held > 0 or wo.trusted_opened_at < ${dayStartedAt}))
      and not exists (select 1 from working_orders items
        join bill_payments ip on ip.working_order_id = items.id and ip.state = 'pending'
        where items.items_paid_from = wo.id and items.status = 'open')`);
  const money = await reopenedBillMoney(
    tx,
    rows.map(({ bill }) => bill),
  );
  const { rows: closedAgain } = await tx.execute<{ id: string }>(sql`
    -- "cross" keeps SQLite from reading every settled bill first.
    select distinct wo.id from bill_reopenings br
    cross join working_orders wo on wo.id = br.working_order_id
    join sales s on s.working_order_id = wo.id
    where wo.status = 'settled' and (br.reopened_by_close = 1 or br.reopened_at < ${dayStartedAt}
        or wo.party_id is null
        or exists (select 1 from parties p where p.id = wo.party_id and p.state = 'closed'))
      and ${keptOverInvoicedSql(sql`s.id`, sql`wo.id`)}`);
  // Not in {@link overpaidRelation}, where it takes the till's Bills near SQLite's limit of nested subqueries.
  const { rows: overAdvances } = await tx.execute<{ id: string }>(sql`
    select distinct ew.id from bill_advances ea
    cross join bill_payments ep on ep.id = ea.bill_payment_id
    cross join working_orders ew on ew.id = ep.working_order_id
    left join sales es on es.working_order_id = ew.id
    where ew.status = 'settled' and ${advanceExcessCentsSql(sql`es.id`, sql`ew.id`)} > 0`);
  const holds = await tx.execute<{ id: string }>(sql`
    select distinct wo.id from service_commands c
    join working_orders wo on wo.id = c.scope_id
    where c.scope_kind = 'bill' and c.kind = 'guest-unavailable' and wo.before_restore = 0
      and (wo.status = 'placed' or (wo.status = 'open'
        and not exists (select 1 from sales where working_order_id = wo.id)))`);
  const unissued: { id: string; cents: number }[] = [];
  for (const { id } of holds.rows) {
    const { overpaid } = await readBillBalance(tx, id, { now });
    unissued.push({ id, cents: decimalToCents(overpaid) });
  }
  return JSON.stringify([
    ...unissued,
    ...[...money]
      .filter(([id]) => !unissued.some((hold) => hold.id === id))
      .map(([id, { owed }]) => ({ id, cents: -owed })),
    ...closedAgain,
    ...overAdvances,
  ]);
}

export const guestHoldAt = sql`(select min(created_at) from service_commands
  where scope_kind = 'bill' and scope_id = wo.id
  and kind = 'guest-unavailable')`;

export function overpaidRelation(open: string) {
  return sql`
    select wo.id as bill, coalesce(wo.settled_at, case when exists(select 1 from bill_payments
        where working_order_id = wo.id and held > 0) then br.settled_at_before end, wo.trusted_opened_at, ${guestHoldAt}) as closed, s.source,
      case when wo.status = 'settled' then ${wholeOverpaidSql(sql`s.id`, sql`wo.id`)}
        else (select value ->> 'cents' from json_each(${open}) where value ->> 'id' = wo.id) end as cents
    from (select working_order_id from bill_payments where held > 0 and state = 'received'
      union select value ->> 'id' from json_each(${open})) h
    join working_orders wo on wo.id = h.working_order_id
    left join sales s on s.working_order_id = wo.id
    left join bill_reopenings br on br.working_order_id = wo.id and br.closed_at is null`;
}

export { tableNames };

export const keptBillShares = sql`
    select bp.working_order_id, k.kept_by, k.kept_at, 'tip' as type,
      row_number() over (partition by bp.working_order_id order by k.kept_at desc,k.rowid desc) as position,
      sum(k.amount) over (partition by bp.working_order_id) as amount_cents
    from bill_kept_tips k cross join bill_payments bp on bp.id = k.bill_payment_id`;

export async function outstandingBills(tx: Transaction, clock: BusinessDayClock, now: Date) {
  const bills = await reportBills(
    tx,
    sql`select *, null as keptBy from (${overpaidRelation(await openExcess(tx, clock, now))})`,
  );
  const closed = bills.filter(({ open }) => !open).map(({ bill }) => bill);
  const most = await mostOverpaid(tx, closed);
  return bills
    .map((row) => ({ ...row, cents: Math.min(row.cents, most.get(row.bill) ?? Infinity) }))
    .filter(({ cents }) => cents > 0);
}

async function reportBills(tx: Transaction, relation: ReturnType<typeof overpaidRelation>) {
  const { rows } = await tx.execute<{
    bill: string;
    opened: string;
    guestHold: string | null;
    /** When staff closed it again, if theirs was the last close and it is now off its table. */
    closedAgain: string | null;
    tableName: string | null;
    billName: string | null;
    billNumber: number | null;
    orderNumber: number;
    source: string | null;
    open: number;
    cents: number;
    keptBy: string | null;
  }>(sql`
    select b.bill, ${guestHoldAt} as guestHold, wo.trusted_opened_at as opened,
      case when wo.status = 'settled' and (wo.party_id is null or p.state = 'closed') then
        (select case when closed_by is not null then closed_at end from bill_reopenings
          where working_order_id = wo.id order by closed_at desc limit 1) end as closedAgain,
      wo.status <> 'settled' as open, b.source, b.cents, b.keptBy,
      coalesce(p.name, ${tableNames}) as tableName,
      coalesce(wo.bill_name, case when wo.party_id is null then nullif(wo.label,'') end) as billName,
      wo.bill_number as billNumber, wo.order_number as orderNumber
    from (${relation}) b join working_orders wo on wo.id = b.bill
    left join parties p on p.id = wo.party_id left join dining_tables dt on dt.id = wo.delivery_table_id
    where b.cents > 0 and (wo.before_restore = 0 or
      (wo.status = 'settled' and ${guestHoldAt} is not null))
    order by opened, b.bill`);
  return rows;
}

/** Whether the day close issued every one of these bills' receipts, and whether any is open. */
export const overpaidWarning = (bills: { source: string | null; open: number }[]) => ({
  count: bills.length,
  allIssued: bills.every(({ source }) => source === "business_day_close"),
  ...(bills.some(({ open }) => open) ? { open: true } : {}),
});

export async function overpaidReport(
  tx: Transaction,
  clock: BusinessDayClock,
  from: string,
  to = from,
) {
  const bills = await outstandingBills(tx, clock, new Date());
  const kept = await reportBills(
    tx,
    sql`
    select k.working_order_id as bill, null as source, k.amount_cents as cents, person.display_name as keptBy
    from (
      ${keptBillShares}
      join working_orders w on w.id = bp.working_order_id
      where w.status = 'settled'
        and w.trusted_opened_at >= ${businessDayBounds(clock, from).startAt}
        and w.trusted_opened_at < ${businessDayBounds(clock, to).endAt}
    ) k
    join persons person on person.id = k.kept_by
    where k.position = 1`,
  );
  const remaining = new Map<string, number>();
  for (const share of await keptTipShares(
    tx,
    kept.map((row) => row.bill),
  )) {
    remaining.set(share.id, (remaining.get(share.id) ?? 0) + share.remaining);
  }
  let total = 0;
  const rows = [];
  for (const {
    bill: billId,
    opened,
    cents,
    tableName,
    billName,
    billNumber,
    orderNumber,
    keptBy,
  } of [...bills, ...kept]) {
    const day = businessDayAt(clock, new Date(opened));
    if (keptBy === null) total += cents;
    rows.push({
      billId,
      day,
      tableName,
      billName,
      billNumber,
      orderNumber,
      ...(keptBy === null ? {} : { keptBy }),
      amount: centsToDecimal(keptBy === null ? cents : remaining.get(billId)!),
    });
  }
  return {
    ...overpaidWarning(bills),
    rows,
    total: centsToDecimal(total),
  };
}

export async function openStuckBills(tx: Transaction, ids: readonly string[]) {
  const issued = await readIssuedSales(tx, ids);
  const rows = tx.all<{ id: string; orderNumber: number; openedAt: string }>(
    sql`
      select w.id, w.order_number as orderNumber,
        coalesce(r.reopened_at, w.trusted_opened_at) as openedAt
      from working_orders w
      left join bill_reopenings r on r.working_order_id = w.id and r.closed_at is null
      left join unpaid_departures u on u.working_order_id = w.id and ${standingDeparture(sql`u`)}
      where u.id is null and w.status in ('open', 'placed') and w.id in ${[...ids]}`,
  );
  return rows.filter(({ id }) => !issued.has(id));
}
