import { sql } from "drizzle-orm";
import { readVenueClock } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { businessDayAt, businessDayBounds, centsToDecimal } from "@waitron/shared";
import { collectionRefundsOwed } from "./closed-bill-money.js";
import { bookingBalance } from "./booking-advance-outcome.js";
import { advancesLeftWaiting } from "./booking-advance-left.js";
import { staffBill } from "./sale-originals.js";
import { STUCK_AFTER_MS } from "./close-of-day.js";
import { outstandingBills, overpaidWarning } from "./overpaid-bills.js";

/** `stuckBills` is the bills the day close last found stuck or left to correct: each is named from an hour after the end
 * of the day it was opened or reopened in, while it stays open. */
export function overpaidBillAlertSource(
  stuckBills: { readonly current: readonly string[] } = { current: [] },
): AlertSource {
  return {
    area: "bills",
    permission: "report.view",
    async read({ tx, now }) {
      const alerts: OngoingAlert[] = [];
      const clock = await readVenueClock(tx);
      const bills = await outstandingBills(tx, clock, now);
      if (bills.length) {
        const since = bills
          .map(
            ({ guestHold, opened }) =>
              guestHold ?? businessDayBounds(clock, businessDayAt(clock, new Date(opened))).endAt,
          )
          .sort()[0]!;
        alerts.push({
          key: "bill.overpaid",
          code: "bill.overpaid",
          screen: "sales",
          severity: "warning",
          since,
          params: {
            ...overpaidWarning(bills),
            billIds: bills.map((row) => row.bill),
          },
        });
      }
      for (const { orderId, orderNumber, since, owed, returned } of collectionRefundsOwed(tx)) {
        if (returned !== null) continue;
        alerts.push({
          key: `bill.collection_refund_owed:${orderId}`,
          severity: "error",
          code: "bill.collection_refund_owed",
          screen: "orders",
          since,
          params: { orderId, orderNumber, amount: centsToDecimal(owed) },
        });
      }
      // The bookings tables need not exist on a box that has never taken a booking payment.
      if (tx.get(sql`select 1 from working_orders where advance_booking_id is not null limit 1`)) {
        const failed = tx.all<{ id: string; since: string }>(sql`
          select r.sale_id as id, r.failed_at as since
          from refunds r join booking_advances a on a.advance_sale_id = r.sale_id
          join bookings b on b.id = a.booking_id
          where b.status in ('cancelled', 'no_show') and r.method = 'card' and not r.manual
            and r.state = 'failed' and r.failed_at is not null
            and not exists (select 1 from refunds newer
              where newer.sale_id = r.sale_id and newer.rowid > r.rowid)`);
        const { left: owed } = await bookingBalance(
          tx,
          failed.map(({ id }) => id),
        );
        const late = tx.all<{ id: string; since: string }>(sql`
          with recursive guests(tab, party) as (
            select o.id, o.party_id from working_orders charge
            join bookings b on b.id = charge.advance_booking_id
            join working_orders o on o.id = b.tab_id
            where charge.advance_booking_id is not null
            union
            select g.tab, d.party_id from guests g join bill_departures d on d.bill_id = g.tab
            where g.party is null and d.kind = 'move'
            union
            select g.tab, p.merged_into_party_id from guests g join parties p on p.id = g.party
            where p.merged_into_party_id is not null
          ), bills(tab, id, status) as (
            select g.tab, w.id, w.status from guests g join working_orders w on w.id = g.tab
            union
            select g.tab, w.id, w.status from guests g join working_orders w on w.party_id = g.party
          )
          select advance.id, advance.issued_at as since
          from working_orders charge
          join bookings b on b.id = charge.advance_booking_id
          join sales advance on advance.working_order_id = charge.id
          where charge.advance_booking_id is not null
            and exists (select 1 from bills join sales meal on meal.working_order_id = bills.id
              where bills.tab = b.tab_id)
            and not exists (select 1 from bills
              where bills.tab = b.tab_id and bills.status in ('open', 'placed')
                and not exists (select 1 from sales s where s.working_order_id = bills.id))`);
        const left = await advancesLeftWaiting(
          tx,
          late.map(({ id }) => id),
        );
        for (const { id, since } of [...late, ...failed]) {
          const amount = owed.get(id) ?? left.get(id);
          if (amount === undefined) continue;
          alerts.push({
            key: `bill.booking_refund_owed:${id}`,
            severity: "error",
            code: "bill.booking_refund_owed",
            screen: "orders",
            since,
            params: { orderId: id, amount, ...(owed.has(id) && { refundFailed: true }) },
          });
        }
      }
      const stuck = tx.all<{ orderId: string; orderNumber: number; openedAt: string }>(sql`
        select id as orderId, order_number as orderNumber, coalesce((select reopened_at from bill_reopenings
          where working_order_id = working_orders.id and closed_at is null), trusted_opened_at) as openedAt
        from working_orders
        where status in ('open', 'placed') and ${staffBill(sql`advance_booking_id`)}
          and id in ${[...stuckBills.current]}`);
      for (const { orderId, orderNumber, openedAt } of stuck) {
        const since = businessDayBounds(clock, businessDayAt(clock, new Date(openedAt))).endAt;
        if (now.getTime() - Date.parse(since) < STUCK_AFTER_MS) continue;
        alerts.push({
          key: `bill.day_close_stuck:${orderId}`,
          severity: "error",
          code: "bill.day_close_stuck",
          screen: "orders",
          since,
          params: { orderId, orderNumber },
        });
      }
      return alerts;
    },
  };
}
