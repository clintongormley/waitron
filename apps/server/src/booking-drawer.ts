import { and, desc, eq, inArray } from "drizzle-orm";
import {
  appendDrawerEntry,
  drawerEntries,
  drawerOpens,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import { enqueuePrintJob } from "@waitron/printing";
import { businessDayAt, decimalToCents, type Decimal } from "@waitron/shared";
import type { PaymentRow } from "./bill-payment-rows.js";
import { DRAWER_KICK, resolveDrawerAssignment, type PrinterLookup } from "./receipt-print.js";
import { ownSaleOf } from "./bill-reopen-close.js";
import { paymentStaffId } from "./request-config.js";
import { namedDrawer } from "./tender-refund-completion.js";

async function alreadyCounted(tx: Transaction, printerId: string, receivedOn: string) {
  const [last] = await tx
    .select({ at: drawerEntries.recordedAt })
    .from(drawerEntries)
    .where(
      and(
        eq(drawerEntries.printerId, printerId),
        inArray(drawerEntries.kind, ["count", "recount", "finish"]),
      ),
    )
    .orderBy(desc(drawerEntries.sequence))
    .limit(1);
  // A backdated payment has no time of day. A count covers that whole business day.
  return (
    last !== undefined && businessDayAt(await readVenueClock(tx), new Date(last.at)) >= receivedOn
  );
}

export async function recordBookingCash(
  tx: Transaction,
  cash: {
    printerId: string;
    nodeId: string;
    saleId: string;
    personId: string;
    amount: Decimal;
    receivedOn: string;
    today: string;
    recordedAt: string;
  },
) {
  const { printerId, personId, saleId } = cash;
  const today = cash.receivedOn === cash.today;
  if (!today && (await alreadyCounted(tx, printerId, cash.receivedOn))) return;
  await appendDrawerEntry(tx, {
    printerId,
    personId,
    nodeId: cash.nodeId,
    recordedAt: cash.recordedAt,
    kind: "cash_payment",
    amount: decimalToCents(cash.amount),
    advanceSaleId: saleId,
  });
  if (!today) return;
  await openDrawer(tx, { printerId, personId, saleId, jobId: saleId });
}

/** Opens the drawer `named` for the Dashboard's cash `payment` of a reopened bill, recorded against
 * the bill's receipt, and answers its lookup. The job takes the payment's id, because a bill may take
 * several. */
export async function openNamedDrawer(
  tx: Transaction,
  payment: PaymentRow,
  named: string | undefined,
): Promise<PrinterLookup> {
  const printers = await namedDrawer(tx, named);
  const drawer = await resolveDrawerAssignment(printers);
  if (drawer === undefined) return printers;
  await openDrawer(tx, {
    printerId: drawer.id,
    personId: paymentStaffId(payment),
    saleId: await ownSaleOf(tx, payment.workingOrderId),
    jobId: payment.id,
  });
  return printers;
}

async function openDrawer(
  tx: Transaction,
  open: { printerId: string; personId: string; saleId: string; jobId: string },
): Promise<void> {
  const { jobId, ...opened } = open;
  await tx.insert(drawerOpens).values({ ...opened, reason: "cash_sale" });
  await enqueuePrintJob(tx, open.printerId, DRAWER_KICK, null, {
    kind: "drawer",
    id: jobId,
    whileSwitchedOff: true,
  });
}
