import { expireGuestApprovals } from "./guest-approval.js";
import { clockUnusableAt } from "./clock-unusable.js";
import { IssuanceRefusal, withIssuanceTransaction } from "@waitron/core";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { requireEconomicWrite } from "./trading-admission.js";
import { billPayments, sales, withTransaction, workingOrders } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { recordIncidentOnce } from "@waitron/core";
import { codeOf } from "@waitron/server-kit";
import {
  abandonExpiredOrders,
  checkCheckout,
  releaseCheckout,
  type CheckoutRelease,
} from "./online-payment-result.js";
import { ONLINE_PAYMENT_PROVIDER } from "@waitron/composition";
import { payments, type PolledPaymentProvider, findPaymentByBillPayment } from "@waitron/payments";
import { AppError, jobOrigin } from "@waitron/shared";
import { billPaymentIsLive } from "./bill-reader-payment.js";
import { clockUnconfirmedRefusal } from "./bill-payment-failures.js";
import { paymentStaffId, storedDeviceOrigin } from "./request-config.js";
import { sentCounterOrderWithoutReceipt } from "./sent-order-open.js";
import {
  completeBillPayment,
  failBillPayment,
  issueHeldBill,
  issueWhenFullyPaid,
} from "./bill-payment-settlement.js";
import type { BillPaymentDeps } from "./bill-payment-types.js";
import type { TradingContext } from "./trading-context.js";
import type { TillSaleResult } from "./till-sale.js";
import type { GuestCountChoice } from "./receipt-guests.js";
import "./errors.js";

export interface BillPaymentsLoopDeps extends BillPaymentDeps {
  /** The box's till configuration; an invoice is recorded on the bill payment's node. */
  cfg: TradingContext;
  onlineProvider?: () => Promise<PolledPaymentProvider>;
  counterReceipts?: { due: boolean };
  /** True while the start clock gate holds. */
  clockUnconfirmed?: () => boolean;
}

export interface BillPaymentsPass {
  received: number;
  failed: number;
  /** Payments this pass found pending and did not settle. */
  pending: number;
  checkoutPending?: true;
  /** A payment this pass could not settle, left for the next. */
  errors: { billPaymentId: string; error: string }[];
}

const PAYMENT_CHECK = jobOrigin("payment_check");

/** The provider row's states that mean the card was charged. */
export const CHARGED = new Set(["captured"]);

/** What {@link settleFromProviderRow} did; `left` names the provider row's state, or `pending` for a
 * payment no longer pending or live in this process; `copied` marks one with no provider row on a
 * bill from a copy. */
export type SettledFromRow =
  | { settled: "received"; invoice: TillSaleResult | null }
  | { settled: "failed" }
  | { settled: "left"; providerState: string; copied?: true; checkoutPending?: true };

/**
 * Settle one pending card bill payment nothing in this process drives, from its provider's row
 * alone (design §5.4), in the caller's transaction. Shared by the loop and the manager's resolve.
 */
export async function settleFromProviderRow(
  tx: Transaction,
  deps: BillPaymentsLoopDeps,
  billPaymentId: string,
  now: Date,
  guestCount?: GuestCountChoice,
  waitForReceipt = false,
): Promise<SettledFromRow> {
  await requireEconomicWrite(tx, deps.cfg, deps.admission);
  const [payment] = await tx.select().from(billPayments).where(eq(billPayments.id, billPaymentId));
  // Read in the transaction: a P1 registers its payment as live in its own, which this one excludes.
  if (payment?.state !== "pending" || billPaymentIsLive(deps.db, billPaymentId)) {
    return { settled: "left", providerState: "pending" };
  }
  const failed = async (): Promise<SettledFromRow> => {
    await failBillPayment(tx, deps, deps.cfg, billPaymentId, now, undefined);
    return { settled: "failed" };
  };
  const provided = await findPaymentByBillPayment(tx, billPaymentId);
  if (provided === undefined) {
    // On one box no row means no reader was asked: the server's reader providers commit theirs
    // before any network call (`insertAttempting` in `collect`); the on-device provider, which
    // nothing under `apps/` builds, writes its row after charging (design §5.4). On a bill from a
    // copy (an emergency switch or a restore) the reader's row may not have reached it, so a
    // manager decides. The mark is on the bill, so a payment started here after the switch waits too.
    const [order] = await tx
      .select({ beforeRestore: workingOrders.beforeRestore })
      .from(workingOrders)
      .where(eq(workingOrders.id, payment.workingOrderId));
    if (order?.beforeRestore === true) {
      return { settled: "left", providerState: "pending", copied: true };
    }
    return failed();
  }
  if (provided.state === "refunded") {
    return failed();
  }
  if (
    provided.state === "failed" &&
    provided.resolutionOutcome === "failed" &&
    provided.resolvedBy === null
  ) {
    const result = await failed();
    if (provided.cancelRequestedAt && payment.phoneId)
      await expireGuestApprovals(tx, now, payment.workingOrderId);
    return result;
  }
  // An unaudited failure can be an uncertain charge (SumUp's not-found checkout).
  if (provided.state === "initiated" && provided.externalRef === null)
    return { settled: "left", providerState: provided.state, checkoutPending: true };
  if (!CHARGED.has(provided.state)) return { settled: "left", providerState: provided.state };
  const done = await completeBillPayment(
    tx,
    deps,
    deps.cfg,
    billPaymentId,
    provided.settledAt === null ? now : new Date(provided.settledAt),
    { guestCount, datedByLatestAcceptance: true, waitForReceipt },
  );
  return { settled: "received", invoice: done.invoice };
}

/** Staff payments pending at the start of this pass go before guest lookups. */
export async function settlePendingBillPayments(
  deps: BillPaymentsLoopDeps,
  stopSignal?: AbortSignal,
  passKind?: "local" | "online",
): Promise<BillPaymentsPass> {
  deps.admission.require();
  const pending = await withTransaction(deps.db, async (tx) => {
    if (passKind !== "online" && !deps.clockUnconfirmed?.() && !stopSignal?.aborted) {
      await requireEconomicWrite(tx, deps.cfg, deps.admission);
      const now = deps.clock.now().instant;
      await expireGuestApprovals(tx, now);
      if (deps.onlineProvider) await abandonExpiredOrders(tx, now);
    }
    return tx
      .select({ id: billPayments.id, source: billPayments.source })
      .from(billPayments)
      .where(
        and(
          eq(billPayments.state, "pending"),
          passKind === "online" ? eq(billPayments.source, "customer") : undefined,
        ),
      )
      .orderBy(
        sql`${billPayments.source} = 'customer'`,
        billPayments.createdAt,
        sql`${billPayments}.rowid`,
      );
  });
  const pass: BillPaymentsPass = {
    received: 0,
    failed: 0,
    pending: pending.length,
    errors: [],
  };
  // While the gate holds it refuses the invoice, which is no failure to alert on: each payment
  // stays pending until it lets go. It can start holding mid-pass, when a clock set begins.
  for (const { id, source } of pending) {
    if (deps.clockUnconfirmed?.() === true || stopSignal?.aborted === true) break;
    const now = deps.clock.now().instant;
    try {
      let release: CheckoutRelease | undefined;
      if (passKind !== "local" && source === "customer" && deps.onlineProvider) {
        const [row] = await deps.db
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.billPaymentId, id),
              eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
              eq(payments.state, "initiated"),
            ),
          );
        if (row) {
          release = await checkCheckout(
            deps,
            row,
            deps.onlineProvider,
            now,
            () => stopSignal?.aborted === true,
            stopSignal,
          );
          if (stopSignal?.aborted || deps.clockUnconfirmed?.()) break;
        }
      }
      const result = await withIssuanceTransaction(
        deps.db,
        // The stop can arrive while this waits for the write lock.
        async (tx): Promise<SettledFromRow | { settled: "stopped" }> => {
          if (stopSignal?.aborted === true) return { settled: "stopped" };
          if (release) await releaseCheckout(tx, release, now);
          return settleFromProviderRow(tx, deps, id, now);
        },
        deps.log,
      );
      const { settled } = result;
      if (settled === "stopped") break;
      if (settled === "left" && result.checkoutPending) pass.checkoutPending = true;
      if (settled !== "left") pass[settled] += 1;
      if (settled === "received" || settled === "failed") pass.pending -= 1;
    } catch (error) {
      if (clockUnconfirmedRefusal(error)) break;
      if (source === "customer") pass.checkoutPending = true;
      pass.errors.push({ billPaymentId: id, error: String(error) });
      if (!(error instanceof IssuanceRefusal)) {
        await raiseSettleFailed(deps, id, error, now).catch((alertError: unknown) => {
          pass.errors.push({ billPaymentId: id, error: String(alertError) });
        });
      }
    }
  }
  const stopped = () => deps.clockUnconfirmed?.() === true || stopSignal?.aborted === true;
  const recovery = passKind === "online" ? undefined : deps.counterReceipts;
  if (recovery?.due && !stopped() && !clockUnusableAt(deps.backend, deps.clock.now())) {
    // Consume this wake before awaiting so a new clock release during the scan stays due.
    recovery.due = false;
    try {
      // A round can finish during a clock hold, after the last payment has already been received.
      const candidates = await withTransaction(deps.db, (tx) =>
        tx
          .select({
            id: billPayments.id,
            billId: workingOrders.id,
            requestedBy: billPayments.requestedBy,
            source: billPayments.source,
            deviceId: billPayments.deviceId,
          })
          .from(workingOrders)
          .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
          .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
          .where(
            and(
              isNull(sales.id),
              eq(workingOrders.status, "placed"),
              isNull(workingOrders.partyId),
              eq(billPayments.state, "received"),
            ),
          )
          .orderBy(desc(billPayments.receivedAt), sql`${billPayments}.rowid desc`),
      );
      const checked = new Set<string>();
      for (const payment of candidates) {
        if (stopped()) {
          recovery.due = true;
          break;
        }
        const { billId } = payment;
        if (checked.has(billId)) continue;
        checked.add(billId);
        try {
          await withIssuanceTransaction(
            deps.db,
            async (tx) => {
              if (stopped()) {
                recovery.due = true;
                return;
              }
              const [order] = await tx
                .select({ status: workingOrders.status, partyId: workingOrders.partyId })
                .from(workingOrders)
                .where(eq(workingOrders.id, billId));
              if (order && (await sentCounterOrderWithoutReceipt(tx, billId, order))) {
                if (payment.source === "customer") {
                  await issueWhenFullyPaid(
                    tx,
                    deps,
                    {
                      ...deps.cfg,
                      origin: { source: "customer", deviceId: null },
                      customerPayment: null,
                    },
                    billId,
                    undefined,
                    { datedByLatestAcceptance: true, unattended: true },
                  );
                  return;
                }
                await issueHeldBill(
                  tx,
                  deps,
                  { ...deps.cfg, origin: storedDeviceOrigin(payment) },
                  billId,
                  paymentStaffId(payment),
                );
              }
            },
            deps.log,
          );
        } catch (error) {
          recovery.due = true;
          if (clockUnconfirmedRefusal(error)) break;
          pass.errors.push({ billPaymentId: payment.id, error: String(error) });
        }
      }
    } catch (error) {
      recovery.due = true;
      throw error;
    }
  }
  return pass;
}

/**
 * `payment.bill_settle_failed` for a pending bill payment whose card was charged for it but which
 * could not be recorded, its invoice included: the bill stays locked, and the box's operator reads
 * the dashboard, not the log.
 */
async function raiseSettleFailed(
  deps: BillPaymentsLoopDeps,
  billPaymentId: string,
  error: unknown,
  now: Date,
): Promise<void> {
  await withTransaction(deps.db, async (tx) => {
    await requireEconomicWrite(tx, deps.cfg, deps.admission);
    const [payment] = await tx
      .select()
      .from(billPayments)
      .where(eq(billPayments.id, billPaymentId));
    const provided = await findPaymentByBillPayment(tx, billPaymentId);
    if (payment?.state !== "pending" || provided === undefined || !CHARGED.has(provided.state)) {
      return;
    }
    await recordIncidentOnce(tx, {
      origin: PAYMENT_CHECK,
      error: new AppError("payment.bill_settle_failed", {
        billPaymentId,
        workingOrderId: payment.workingOrderId,
        amount: provided.amount,
        errorCode: codeOf(error),
      }),
      severity: "error",
      detectedAt: now,
    });
  });
}
