import { eq } from "drizzle-orm";
import { appendDrawerEntry, billPayments, refunds, tenders, type Transaction } from "@waitron/db";
import type { TrustedReading } from "@waitron/fiscal";
import { AppError, centsToDecimal, readSaleOrigin, type NodeId } from "@waitron/shared";
import { recordManualRefund } from "@waitron/payments";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import {
  DEFAULT_PRINTER,
  printerLookup,
  resolveDrawerAssignment,
  type PrinterLookup,
} from "./receipt-print.js";
import type { BillRefundDeps } from "./bill-refunds.js";
import { paymentStaffId } from "./request-config.js";
import "./errors.js";

type RefundRow = typeof refunds.$inferSelect;
type RefundCompletion = {
  drawer?: string;
  beforeCompletion?: (refund: RefundRow) => Promise<void>;
  alreadyPaid?: boolean;
  manualPaymentRef?: (refund: RefundRow) => Promise<string>;
  openDrawer?: (refund: RefundRow, printers: PrinterLookup) => Promise<void>;
};

export async function refuseUntilRefundable(
  tx: Transaction,
  backend: BillRefundDeps["backend"],
  nodeId: NodeId,
  reading: TrustedReading,
): Promise<void> {
  await backend.refuseUntilRecordable(tx, reading);
  await backend.refuseNewRefund(tx, nodeId);
}

export async function carryNewTenderRefund(
  tx: Transaction,
  deps: Pick<BillRefundDeps, "backend" | "attendance">,
  nodeId: NodeId,
  reading: TrustedReading,
  refund: RefundRow,
  steps: RefundCompletion = {},
): Promise<RefundRow> {
  await refuseUntilRefundable(tx, deps.backend, nodeId, reading);
  return completeRefundReservation(tx, deps, reading, refund, steps);
}

export async function completeRefundReservation(
  tx: Transaction,
  deps: Pick<BillRefundDeps, "attendance">,
  reading: TrustedReading,
  refund: RefundRow,
  steps: RefundCompletion = {},
): Promise<RefundRow> {
  await steps.beforeCompletion?.(refund);
  const source = refund.source;
  if (source === "customer" || source === "payment_check") return refund;
  if (refund.manual) {
    await recordManualRefund(tx, {
      alreadyPaid: steps.alreadyPaid === true,
      paymentRef: await steps.manualPaymentRef!(refund),
      amount: centsToDecimal(refund.appliedAmount + refund.tipAmount),
      authorizedBy: refund.authorizedBy!,
      at: reading.instant,
    });
  }
  if (refund.method !== "card" || refund.manual) {
    const [completed] = await tx
      .update(refunds)
      .set({
        state: "completed",
        completedAt: reading.instant.toISOString(),
      })
      .where(eq(refunds.id, refund.id))
      .returning();
    refund = completed!;
    if (refund.method === "cash") {
      let printers = printerLookup(tx, readSaleOrigin(source, refund.deviceId));
      if (steps.drawer !== undefined) {
        if (await resolveDrawerAssignment(printers))
          throw new AppError("drawer.assignment_changed", {});
        printers = await chosenDrawer(tx, steps.drawer);
      }
      await recordCashDrawerRefund(tx, refund, printers);
      await steps.openDrawer?.(refund, printers);
    }
  }
  await deps.attendance?.(tx, {
    source: "refund",
    key: refund.id,
    personId: paymentStaffId(refund),
    kind: "payment",
    at: refund.createdAt,
    offsetMinutes: 0,
    outcome: refund.state === "completed" ? "qualified" : "pending",
  });
  return refund;
}

/** {@link chosenDrawer} for cash the Dashboard takes, which goes in no drawer only where no till
 * uses one. */
export async function namedDrawer(tx: Transaction, id: string | undefined): Promise<PrinterLookup> {
  if (id === undefined && (await readRefundDrawers(tx)).length === 0)
    return chosenDrawer(tx, "none");
  if (id === undefined || id === "none") throw new AppError("drawer.assignment_changed", {});
  return chosenDrawer(tx, id);
}

async function chosenDrawer(tx: Transaction, id: string): Promise<PrinterLookup> {
  if (id === "none") return async () => undefined;
  if (!(await readRefundDrawers(tx)).some((drawer) => drawer.id === id))
    throw new AppError("drawer.assignment_changed", {});
  const lookup: PrinterLookup = async (role) =>
    role === "cash_drawer"
      ? { ...DEFAULT_PRINTER, id, opensDrawer: true, hasCashDrawer: true }
      : undefined;
  return Object.assign(lookup, { whileSwitchedOff: true });
}

async function recordCashDrawerRefund(
  tx: Transaction,
  refund: RefundRow,
  printers: PrinterLookup,
): Promise<void> {
  const drawer = await resolveDrawerAssignment(printers);
  if (drawer === undefined) {
    const paymentId =
      refund.billPaymentId ??
      (
        await tx
          .select({ id: tenders.billPaymentId })
          .from(tenders)
          .where(eq(tenders.id, refund.tenderId!))
      )[0]?.id;
    if (paymentId != null) {
      const [payment] = await tx
        .select({ floatId: billPayments.waiterFloatId })
        .from(billPayments)
        .where(eq(billPayments.id, paymentId));
      if (payment?.floatId != null) throw new AppError("waiter_float.refund_at_till", {});
    }
    return;
  }
  await appendDrawerEntry(tx, {
    nodeId: refund.nodeId,
    printerId: drawer.id,
    deviceId: refund.deviceId,
    personId: paymentStaffId(refund),
    recordedAt: refund.completedAt!,
    kind: "cash_refund",
    amount: -(refund.appliedAmount + refund.tipAmount),
    refundId: refund.id,
  });
}
