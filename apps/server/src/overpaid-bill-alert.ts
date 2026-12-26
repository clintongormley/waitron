import { formatInvoiceNumber } from "@waitron/core";
import { sql } from "drizzle-orm";
import { readVenueClock } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { businessDayAt, businessDayBounds, centsToDecimal } from "@waitron/shared";
import { collectionRefundsOwed, excessRefunds } from "./closed-bill-money.js";
import { STUCK_AFTER_MS } from "./close-of-day.js";
import { outstandingBills, overpaidWarning } from "./overpaid-bills.js";

/** `stuckBills` is the bills the day close last found stuck: each is named from an hour after the end
 * of the day it was opened in, while it stays open. */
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
        const first = businessDayAt(clock, new Date(bills[0]!.opened));
        alerts.push({
          key: "bill.overpaid",
          code: "bill.overpaid",
          screen: "sales",
          severity: "warning",
          since: businessDayBounds(clock, first).endAt,
          params: {
            ...overpaidWarning(bills),
            billIds: bills.map((row) => row.bill),
          },
        });
      }
      for (const row of excessRefunds(tx)) {
        alerts.push({
          key: `bill.excess_refund:${row.payment}`,
          severity: "error",
          code: "bill.excess_refund",
          ...(row.orderId ? { screen: "orders" } : {}),
          since: row.since,
          params: {
            ...(row.orderId ? { orderId: row.orderId } : {}),
            ...(row.receipt ? { receipt: true } : {}),
            invoice: formatInvoiceNumber(row.code, row.number),
            amount: centsToDecimal(row.excess),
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
      const stuck = tx.all<{ orderId: string; orderNumber: number; openedAt: string }>(sql`
        select id as orderId, order_number as orderNumber, trusted_opened_at as openedAt
        from working_orders
        where status in ('open', 'placed') and id in ${[...stuckBills.current]}`);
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
