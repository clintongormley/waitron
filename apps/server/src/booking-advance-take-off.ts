import "./errors.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { eq } from "drizzle-orm";
import { billPayments, workingOrders, type Transaction } from "@waitron/db";
import type { BookingPayments } from "@waitron/module";
import { AppError, decimalToCents, type Decimal } from "@waitron/shared";
import { linkBookingAdvance, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { readTillBalance } from "./guest-split.js";
import type { BillBalance } from "./bill-balance.js";
import { advancesLeftHere } from "./booking-advance-left.js";
import { waitingBookingAdvances } from "./booking-advance-waiting.js";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import { checkTradingFor, findSubmission } from "./bill-payments.js";
import { assertStillSignedIn } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refusePendingPartPayment } from "./working-order-edit-state.js";
import { refuseReopenedBills } from "./reopened-party-guard.js";

export interface TakeOffBookingAdvanceRequest {
  workingOrderId: string;
  advanceSaleId: string;
  submissionId: string;
}

/** What is left of the booking payment `advanceSaleId` while {@link waitingBookingAdvances} lists it. */
async function waitingLeft(
  tx: Transaction,
  seats: readonly BookingPayments[],
  advanceSaleId: string,
  now: Date,
  bill: string,
): Promise<Decimal | undefined> {
  return (await waitingBookingAdvances(tx, seats, now, bill)).find(
    ({ payment }) => payment.saleId === advanceSaleId,
  )?.left;
}

/** The advance already has its own invoice. A retry returns the bill as it stands. */
export async function takeOffBookingAdvance(
  tx: Transaction,
  deps: TillSaleDeps & { bookingPayments: readonly BookingPayments[] },
  cfg: DeviceRequestConfig,
  req: TakeOffBookingAdvanceRequest,
  operator: { personId: string; sessionId: string },
): Promise<BillBalance> {
  const { workingOrderId, advanceSaleId, submissionId } = req;
  await assertStillSignedIn(tx, {
    deviceId: cfg.origin.deviceId,
    sessionId: operator.sessionId,
    personId: operator.personId,
  });
  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  const fingerprint = `booking_advance:${advanceSaleId}:take`;
  if (earlier.payment?.fingerprint === fingerprint) {
    const now = deps.clock.now().instant;
    return readTillBalance(tx, workingOrderId, {
      waiting: { seats: deps.bookingPayments, now },
      now,
    });
  }
  if (earlier.payment !== undefined || earlier.refund !== undefined)
    throw new AppError("submission.id_reused", { submissionId });
  const reading = deps.clock.now();
  await checkTradingFor(tx, deps, cfg, reading);

  const [order] = await tx
    .select({ status: workingOrders.status, partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order?.status !== "open") throw new AppError("working_order.not_open", { workingOrderId });
  await refuseReopenedBills(tx, [workingOrderId]);
  await refusePendingPartPayment(tx, [workingOrderId], "any");
  const left = await waitingLeft(
    tx,
    deps.bookingPayments,
    advanceSaleId,
    reading.instant,
    workingOrderId,
  );
  if (left === undefined) throw new AppError("advance.not_waiting", { advanceSaleId });
  await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
  await assertPaymentAllergyAnswered(tx, workingOrderId, order.partyId);
  await requireEconomicWrite(tx, cfg, deps.admission);
  const [payment] = await tx
    .insert(billPayments)
    .values({
      workingOrderId,
      submissionId,
      fingerprint,
      kind: "contribution",
      method: "booking_advance",
      applied: decimalToCents(left),
      tip: 0,
      tendered: null,
      state: "received",
      requestedBy: operator.personId,
      source: cfg.origin.source,
      deviceId: cfg.origin.deviceId,
      receivedAt: reading.instant.toISOString(),
    })
    .returning({ id: billPayments.id });
  await linkBookingAdvance(tx, { workingOrderId, billPaymentId: payment!.id }, advanceSaleId);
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
