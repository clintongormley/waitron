import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { rawCentsToDecimal } from "@waitron/shared";
import { businessDayWindow, nodeScopeClause, saleCountsAt } from "./business-day.js";
import type { DailyCloseInput } from "./types.js";

export async function computeDepartmentClosedBills(tx: Transaction, input: DailyCloseInput) {
  const window = businessDayWindow(input);
  const { rows } = await tx.execute<{
    department_id: string | null;
    department_name: string | null;
    active: number | null;
    count: number;
    total: string;
  }>(sql`
    select s.receipt_department_id as department_id, d.name as department_name, d.active,
      count(*) as count, cast(sum(s.total) as text) as total
    from working_orders wo
    join sales s on s.working_order_id = wo.id
    left join departments d on d.id = s.receipt_department_id
    left join bill_reopenings open on open.working_order_id = wo.id and open.closed_at is null
    where coalesce(wo.settled_at, open.settled_at_before) is not null
      and ${window(sql`case
        when s.source = 'business_day_close' and s.total = 0 and not exists (
          select 1 from bill_payments p
          join refunds r on r.bill_payment_id = p.id
          where p.working_order_id = wo.id and r.state = 'completed' and r.completed_at > s.issued_at
            and r.source <> 'payment_check'
        ) then ${saleCountsAt("s")}
        when s.source = 'business_day_close'
          then max(coalesce(wo.settled_at, open.settled_at_before), ${saleCountsAt("s")})
        else coalesce(wo.settled_at, open.settled_at_before)
      end`)}
      ${nodeScopeClause(input.nodeIds, sql`wo.node_id`)}
    group by s.receipt_department_id
    order by s.receipt_department_id
  `);
  return rows.map((r) => ({
    departmentId: r.department_id,
    departmentName: r.department_name,
    active: r.active === null ? null : r.active === 1,
    billsClosed: { count: Number(r.count), total: rawCentsToDecimal(r.total) },
  }));
}
