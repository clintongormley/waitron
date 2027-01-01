import { check, foreignKey } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { enumCheck, enumText, id, newId, now, table, ts } from "./columns.js";
import { billPayments } from "./bill-payments.js";
import { persons } from "./identity/persons.js";
import { devices } from "./devices.js";
import { sales } from "./sales.js";
import { printers } from "./printers.js";
import { refunds } from "./refunds.js";

/**
 * The cash-drawer audit log: one row per drawer open. The kick itself is a separate `drawer` print
 * job; printing a receipt never opens the drawer (CLAUDE.md §5). A `card_slip` open is a hand-keyed
 * card payment's, so the slip goes in the drawer; it names the sale, or, for a bill payment, the bill
 * payment, the one that issues the invoice included.
 *
 * No trigger refuses an update or a delete: the table is declared with `classify()`, not
 * `appendOnly()`, in `../classification.ts`.
 */
export const drawerOpens = table(
  "drawer_opens",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    deviceId: id("device_id").references(() => devices.id),
    printerId: id("printer_id").references(() => printers.id),
    personId: id("person_id").notNull(),
    openedAt: ts("opened_at").notNull().$defaultFn(now),
    reason: enumText("reason", [
      "cash_sale",
      "manual",
      "calibration",
      "bill_payment",
      "bill_refund",
      "card_slip",
      "tender_refund",
    ] as const).notNull(),
    saleId: id("sale_id").references(() => sales.id),
    // Set for every open a till's bill payment causes — the payment that issues the invoice
    // included, because the row is written before the invoice exists — and for a cash refund
    // recorded against a bill payment. Cash the Dashboard takes for a reopened bill names the
    // bill's receipt in `saleId` instead.
    billPaymentId: id("bill_payment_id").references(() => billPayments.id),
    tenderRefundId: id("tender_refund_id").references(() => refunds.id),
  },
  (t) => [
    foreignKey({
      columns: [t.personId],
      foreignColumns: [persons.id],
      name: "drawer_opens_person_id_fk",
    }).onDelete("restrict"),
    check("drawer_opens_reason_ck", enumCheck(t.reason)),
    check(
      "drawer_opens_target_ck",
      sql`(
        ${t.tenderRefundId} is null and (
          (${t.reason} = 'calibration' and ${t.printerId} is not null and ${t.deviceId} is null and ${t.saleId} is null and ${t.billPaymentId} is null)
          or (${t.reason} = 'bill_payment' and ${t.deviceId} is not null and ${t.billPaymentId} is not null and ${t.saleId} is null)
          or (${t.reason} = 'bill_refund' and (${t.deviceId} is not null or ${t.printerId} is not null) and ${t.billPaymentId} is not null and ${t.saleId} is null)
          or (${t.reason} in ('cash_sale', 'manual') and ${t.deviceId} is not null and ${t.billPaymentId} is null)
          or (${t.reason} = 'cash_sale' and ${t.printerId} is not null and ${t.saleId} is not null and ${t.billPaymentId} is null)
          or (${t.reason} = 'card_slip' and ${t.deviceId} is not null and (${t.saleId} is null) <> (${t.billPaymentId} is null))
        )
      ) or (
        ${t.reason} = 'tender_refund' and (${t.deviceId} is not null or ${t.printerId} is not null) and ${t.saleId} is not null
        and ${t.tenderRefundId} is not null and ${t.billPaymentId} is null
      )`,
    ),
  ],
);

export type DrawerOpenReason = (typeof drawerOpens.reason.enumValues)[number];
