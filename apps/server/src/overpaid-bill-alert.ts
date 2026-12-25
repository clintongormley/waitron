import { formatInvoiceNumber } from "@waitron/core";
import { readVenueClock } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { businessDayAt, businessDayBounds, centsToDecimal } from "@waitron/shared";
import { collectionRefundsOwed, excessRefunds } from "./closed-bill-money.js";
import { outstandingBills, overpaidWarning } from "./overpaid-bills.js";

export function overpaidBillAlertSource(): AlertSource {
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
        alerts.push({
          key: `bill.collection_refund_owed:${orderId}`,
          severity: "error",
          code: "bill.collection_refund_owed",
          screen: "orders",
          since,
          params: {
            orderId,
            orderNumber,
            amount: centsToDecimal(returned ?? owed),
            ...(returned === null ? {} : { returned: true }),
          },
        });
      }
      return alerts;
    },
  };
}
