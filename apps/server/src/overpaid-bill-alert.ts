import { formatInvoiceNumber } from "@waitron/core";
import { reopenedOverpaid } from "./reopened-bill-money.js";
import { reopenedColumn } from "./reopened-party-guard.js";
import { and, eq, exists, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { billPayments, parties, readVenueClock, sales, workingOrders } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { businessDayAt, businessDayBounds, centsToDecimal, partyTablesName } from "@waitron/shared";
import { excessRefunds, undecidedCentsSql } from "./closed-bill-money.js";
import { readBillExcess } from "./bill-payment-rows.js";
import { refusalOrderName } from "./current-order-label.js";
import { readPartyTables } from "./orders-list.js";

export function overpaidBillAlertSource(): AlertSource {
  return {
    area: "bills",
    permission: "report.view",
    async read({ tx, now }) {
      const clock = await readVenueClock(tx);
      const { startAt } = businessDayBounds(clock, businessDayAt(clock, now));
      const readBills = (condition: SQL | undefined) =>
        tx
          .select({
            id: workingOrders.id,
            partyId: parties.id,
            orderNumber: workingOrders.orderNumber,
            label: workingOrders.label,
            tableNames: parties.tableNames,
            status: workingOrders.status,
            reopened: reopenedColumn,
            openedAt: workingOrders.trustedOpenedAt,
            billName: workingOrders.billName,
            billNumber: workingOrders.billNumber,
            source: sales.source,
            undecided: sql<number>`case when working_orders.status = 'settled' then ${undecidedCentsSql(sql`sales.id`, sql`working_orders.id`)} else 0 end`,
          })
          .from(workingOrders)
          .leftJoin(parties, eq(parties.id, workingOrders.partyId))
          .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
          .where(
            and(
              condition,
              eq(workingOrders.beforeRestore, false),
              lt(workingOrders.trustedOpenedAt, startAt),
              or(isNull(sales.id), eq(sales.source, "business_day_close")),
            ),
          );
      const bills = [
        ...(await readBills(
          and(
            or(isNull(workingOrders.partyId), eq(parties.state, "open"), reopenedColumn),
            inArray(workingOrders.status, ["open", "placed"]),
            exists(
              tx
                .select({ id: billPayments.id })
                .from(billPayments)
                .where(
                  and(
                    eq(billPayments.workingOrderId, workingOrders.id),
                    eq(billPayments.state, "received"),
                  ),
                ),
            ),
          ),
        )),
        ...(await readBills(
          and(
            eq(workingOrders.status, "settled"),
            inArray(
              workingOrders.id,
              tx
                .select({ id: billPayments.workingOrderId })
                .from(billPayments)
                .where(and(sql`${billPayments.held} > 0`, eq(billPayments.state, "received"))),
            ),
          ),
        )),
      ];
      const tables = await readPartyTables(
        tx,
        bills.flatMap((bill) => (bill.partyId === null ? [] : [bill.partyId])),
        { currentOnly: true },
      );
      const alerts: OngoingAlert[] = [];
      for (const bill of bills) {
        const table =
          bill.partyId === null
            ? bill.label || refusalOrderName(bill.orderNumber, undefined)
            : partyTablesName(bill.tableNames ?? tables.get(bill.partyId) ?? []);
        if (table === "") continue;
        const excess =
          bill.status === "settled"
            ? centsToDecimal(bill.undecided)
            : bill.reopened
              ? await reopenedOverpaid(tx, bill.id)
              : (await readBillExcess(tx, bill.id, { receivedOnly: true })).excess;
        if (excess === undefined || excess === "0.00") continue;
        const { billName, billNumber } = bill;
        const billLabel = billName !== null ? "named" : billNumber !== null ? "numbered" : "plain";
        const alert = {
          key: `bill.refund_due:${bill.id}`,
          severity: "warning",
          since: businessDayBounds(clock, businessDayAt(clock, new Date(bill.openedAt!))).endAt,
          params: { table, amount: excess, billLabel, billName, billNumber },
        } as const;
        alerts.push(
          bill.source === null
            ? { ...alert, code: "bill.refund_due_open" }
            : { ...alert, code: "bill.refund_due_issued" },
        );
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
      return alerts;
    },
  };
}
