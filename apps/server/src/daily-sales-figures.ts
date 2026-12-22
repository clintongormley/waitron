import { inArray, sql } from "drizzle-orm";
import { receivedBeforeTip, devices, type Transaction } from "@waitron/db";
import {
  computeTopSellers,
  computeDailyClose,
  validatedRangeWindow,
  type CashUp,
  type DailyClose,
  type DailyCloseInput,
} from "@waitron/reporting";
import {
  addDecimal,
  businessDayBounds,
  decimal,
  rawCentsToDecimal,
  type NodeId,
} from "@waitron/shared";
import { listOutsidePayments } from "./outside-payments-report.js";

export async function readDailySalesFigures(
  tx: Transaction,
  input: DailyCloseInput & { nodeIds: readonly NodeId[] },
) {
  const close = await computeDailyClose(tx, input);
  const range = { ...input, fromBusinessDay: input.businessDay, toBusinessDay: input.businessDay };
  const topSellers = await computeTopSellers(tx, { ...range, limit: 10 });
  const cash = await namedCashUp(tx, close.cash);
  const outsidePayments = await listOutsidePayments(tx, validatedRangeWindow(range), input.nodeIds);
  return { close, cash, topSellers, closureSummary: summariseClosures(close), outsidePayments };
}

/** Extra held at cutover on the receipts the day close issued for that day. */
export async function readHeldToGiveBack(
  tx: Transaction,
  input: DailyCloseInput & { nodeIds: readonly NodeId[] },
) {
  const { startAt, endAt } = businessDayBounds(input, input.businessDay);
  const [row] = tx.all<{ total: string }>(sql`
    select cast(coalesce(sum(max(coalesce((
      select sum(${receivedBeforeTip(sql`p`)} + coalesce((
        select sum(k.amount) from bill_kept_tips k
        where k.bill_payment_id = p.id and k.kept_at >= ${endAt}
      ), 0) - coalesce((
        select sum(r.applied_amount) from refunds r
        where r.bill_payment_id = p.id and r.state = 'completed' and r.completed_at < ${endAt}
      ), 0))
      from bill_payments p
      where p.working_order_id = wo.id and p.state = 'received' and p.received_at < ${endAt}
        and not exists (select 1 from bill_advances a where a.bill_payment_id = p.id)
    ), 0) - s.total, 0)), 0) as text) as total
    from sales s
    join working_orders wo on wo.id = s.working_order_id
    where s.source = 'business_day_close' and ${inArray(sql`s.node_id`, [...input.nodeIds])}
      and wo.trusted_opened_at >= ${startAt} and wo.trusted_opened_at < ${endAt}
  `);
  return rawCentsToDecimal(row!.total);
}

/** A deferred line is a final classification, never money received, so it stays out of `received`. */
export function summariseClosures(close: DailyClose) {
  const cash = close.cash;
  const billsClosed = close.departmentTakings.reduce(
    (total, row) => ({
      count: total.count + row.billsClosed.count,
      total: addDecimal(total.total, row.billsClosed.total),
    }),
    { count: 0, total: decimal("0.00") },
  );
  let deferredPayments = decimal("0.00");
  let received = decimal("0.00");
  for (const line of cash.byOrigin.flatMap((row) => row.byMethod)) {
    if (line.method === "deferred") deferredPayments = addDecimal(deferredPayments, line.amount);
    else received = addDecimal(received, line.amount);
  }
  return { billsClosed, deferredPayments, received };
}

/**
 * The cash-up with each device row's name. Read with no `active` filter, so a device revoked after
 * it took money is still named on the day it took it.
 */
async function namedCashUp(tx: Transaction, cash: CashUp) {
  const ids = cash.byOrigin.flatMap((row) => (row.deviceId === null ? [] : [row.deviceId]));
  const named =
    ids.length === 0
      ? []
      : await tx
          .select({ id: devices.id, label: devices.label })
          .from(devices)
          .where(inArray(devices.id, ids));
  const names = new Map(named.map((row) => [row.id, row.label]));
  return {
    ...cash,
    byOrigin: cash.byOrigin.map((row) => ({
      ...row,
      deviceName: row.deviceId === null ? null : (names.get(row.deviceId) ?? null),
    })),
  };
}
