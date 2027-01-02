import "./errors.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { carryReceivedPayments } from "./split-after-print-money.js";
import type { BookingAdvanceDeps } from "./booking-advance.js";
import { eq } from "drizzle-orm";
import { billPayments, tenders, workingOrders, type Transaction } from "@waitron/db";
import type { BookingPayments } from "@waitron/module";
import { AppError } from "@waitron/shared";
import {
  billOfAdvance,
  linkBookingAdvance,
  refuseWhileAdvanceCorrectionOpen,
} from "./bill-advances.js";
import { readTillBalance } from "./guest-split.js";
import type { BillBalance } from "./bill-balance.js";
import { advancesLeftHere, advancesLeftWaiting } from "./booking-advance-left.js";
import { waitingBookingAdvances } from "./booking-advance-waiting.js";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import { checkTradingFor } from "./bill-payments.js";
import { assertStillSignedIn } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig, SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePendingPartPayment } from "./working-order-edit-state.js";
import { refuseReopenedBills } from "./reopened-party-guard.js";

export interface TakeOffBookingAdvanceRequest {
  workingOrderId: string;
  advanceSaleId: string;
}

/** Whether {@link waitingBookingAdvances} lists the booking payment `advanceSaleId`. */
async function isWaiting(
  tx: Transaction,
  seats: readonly BookingPayments[],
  advanceSaleId: string,
  now: Date,
  bill: string,
): Promise<boolean> {
  return (await waitingBookingAdvances(tx, seats, now, bill)).some(
    ({ payment }) => payment.saleId === advanceSaleId,
  );
}

/** The advance already has its own invoice. A retry returns the bill as it stands. */
export async function takeOffBookingAdvance(
  tx: Transaction,
  deps: TillSaleDeps & { bookingPayments: readonly BookingPayments[] },
  cfg: DeviceRequestConfig,
  req: TakeOffBookingAdvanceRequest,
  operator: { personId: string; sessionId: string },
): Promise<BillBalance> {
  const { workingOrderId, advanceSaleId } = req;
  await assertStillSignedIn(tx, {
    deviceId: cfg.origin.deviceId,
    sessionId: operator.sessionId,
    personId: operator.personId,
  });
  if ((await billOfAdvance(tx, advanceSaleId))?.workingOrderId === workingOrderId) {
    const now = deps.clock.now().instant;
    return readTillBalance(tx, workingOrderId, {
      waiting: { seats: deps.bookingPayments, now },
      now,
    });
  }
  const reading = deps.clock.now();
  await checkTradingFor(tx, deps, cfg, reading);

  const [order] = await tx
    .select({ status: workingOrders.status, partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order?.status !== "open") throw new AppError("working_order.not_open", { workingOrderId });
  await refuseReopenedBills(tx, [workingOrderId]);
  await refusePendingPartPayment(tx, [workingOrderId], "any");
  const waiting = await isWaiting(
    tx,
    deps.bookingPayments,
    advanceSaleId,
    reading.instant,
    workingOrderId,
  );
  if (!waiting) throw new AppError("advance.not_waiting", { advanceSaleId });
  await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
  await assertPaymentAllergyAnswered(tx, workingOrderId, order.partyId);
  await requireEconomicWrite(tx, cfg, deps.admission);
  await receiveAdvance(tx, req, reading.instant);
  for (const seat of deps.bookingPayments)
    await seat.usedOnBill(tx, advanceSaleId, (ids) =>
      advancesLeftHere(tx, ids).then((left) => left.size > 0),
    );
  await releaseWhenNothingOwed(tx, deps, cfg, workingOrderId);
  return readTillBalance(tx, workingOrderId, {
    waiting: { seats: deps.bookingPayments, now: reading.instant },
    now: reading.instant,
  });
}

export async function applySeatedAdvances(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  workingOrderId: string,
  _personId: string,
  saleIds: readonly string[],
): Promise<void> {
  const waiting = await advancesLeftWaiting(tx, saleIds);
  if (!waiting.size) return;
  const reading = deps.clock.now();
  await checkTradingFor(tx, deps, cfg, reading);
  await requireEconomicWrite(tx, cfg, deps.admission);
  for (const advanceSaleId of waiting.keys())
    await receiveAdvance(tx, { workingOrderId, advanceSaleId }, reading.instant);
}

/** Moves the booking's payment from the bill it waited on to `workingOrderId`. The link goes first:
 * the payment may leave only for the bill its advance names (`bill_payments_guard_update`). */
async function receiveAdvance(
  tx: Transaction,
  { workingOrderId, advanceSaleId }: TakeOffBookingAdvanceRequest,
  cameAt: Date,
): Promise<void> {
  const [payment] = await tx
    .select({ id: billPayments.id, waitedOn: billPayments.workingOrderId })
    .from(tenders)
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(eq(tenders.saleId, advanceSaleId));
  const link = { workingOrderId, billPaymentId: payment!.id };
  await linkBookingAdvance(tx, link, advanceSaleId, cameAt);
  await carryReceivedPayments(tx, payment!.waitedOn, workingOrderId);
}
