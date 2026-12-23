import { reopenedBillMoney } from "./reopened-bill-money.js";
import { undecidedCentsSql } from "./closed-bill-money.js";
import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";

export async function openExcess(tx: Transaction) {
  const { rows } = await tx.execute<{ bill: string }>(sql`
    select distinct bp.working_order_id as bill from bill_payments bp
    join bill_reopenings br on br.working_order_id = bp.working_order_id
    where bp.held > 0 and bp.state = 'received' and br.closed_at is null`);
  const money = await reopenedBillMoney(
    tx,
    rows.map(({ bill }) => bill),
  );
  return JSON.stringify([...money].map(([id, { owed }]) => ({ id, cents: -owed })));
}

export function overpaidRelation(open: string) {
  return sql`
    select wo.id as bill, coalesce(wo.settled_at, br.settled_at_before) as closed, s.id as receipt,
      case when wo.status = 'settled' then ${undecidedCentsSql(sql`s.id`, sql`wo.id`)}
        else (select value ->> 'cents' from json_each(${open}) where value ->> 'id' = wo.id) end as cents
    from (select distinct working_order_id from bill_payments where held > 0 and state = 'received') h
    join working_orders wo on wo.id = h.working_order_id
    left join sales s on s.working_order_id = wo.id
    left join bill_reopenings br on br.working_order_id = wo.id and br.closed_at is null`;
}

export async function outstandingBills(tx: Transaction) {
  const open = await openExcess(tx);
  const { rows } = await tx.execute<{
    bill: string;
    opened: string;
    receipt: string | null;
    cents: number;
  }>(sql`
    select b.bill, wo.trusted_opened_at as opened, b.receipt, b.cents
    from (${overpaidRelation(open)}) b join working_orders wo on wo.id = b.bill
    where wo.before_restore = 0 and b.cents > 0 order by opened, b.bill`);
  return rows;
}
