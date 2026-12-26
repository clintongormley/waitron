import "./errors.js";
import { and, eq, inArray, ne } from "drizzle-orm";
import { billPayments, recordActivity, workingOrders, type Transaction } from "@waitron/db";
import { authorize, type Override, type PinAttempts } from "@waitron/identity";
import type { BookingPayments } from "@waitron/module";
import {
  AppError,
  addDecimal,
  compareDecimal,
  decimalToCents,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import { linkBookingAdvance, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { money, ZERO } from "./bill-allocation.js";
import { readBillBalance, type BillBalance } from "./bill-balance.js";
import { advancesLeftWaiting } from "./booking-advance-left.js";
import { waitingBookingAdvances } from "./booking-advance-waiting.js";
import { fundsOf, readBillFigures, readHeld } from "./bill-payment-rows.js";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import { issueWhenFullyPaid } from "./bill-payment-settlement.js";
import { checkTradingFor, findSubmission } from "./bill-payments.js";
import { pinnedAt } from "./issue-moment.js";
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
  /** When the payment is more than the bill still owes: take off only that, under `sale.rectify`,
   * and leave the rest declared on the payment's own invoice. */
  keepDifference?: boolean;
  /** With `keepDifference`: what the till showed staying on the payment's document. */
  expectedKept?: Decimal;
  override?: Override;
}

/** What is left of the booking payment `advanceSaleId` while {@link waitingBookingAdvances} lists it. */
async function waitingLeft(
  tx: Transaction,
  seats: readonly BookingPayments[],
  advanceSaleId: string,
  now: Date,
): Promise<Decimal | undefined> {
  return (await waitingBookingAdvances(tx, seats, now)).find(
    ({ payment }) => payment.saleId === advanceSaleId,
  )?.left;
}

async function refuseOtherOpenBill(
  tx: Transaction,
  workingOrderId: string,
  partyId: string | null,
): Promise<void> {
  if (partyId === null) return;
  const [other] = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        eq(workingOrders.partyId, partyId),
        ne(workingOrders.id, workingOrderId),
        inArray(workingOrders.status, ["open", "placed"]),
      ),
    )
    .limit(1);
  if (other !== undefined)
    throw new AppError("advance.party_bill_open", { workingOrderId: other.id });
}

function fingerprintOf(req: TakeOffBookingAdvanceRequest): string {
  return req.keepDifference === true
    ? `booking_advance:${req.advanceSaleId}:keep:${money(req.expectedKept ?? ZERO)}`
    : `booking_advance:${req.advanceSaleId}:take`;
}

/**
 * Take what is left of a waiting booking payment off the open bill, for good (under
 * `keepDifference`, only what the meal still owes): a received `booking_advance` bill payment of
 * that amount, linked to the advance in `bill_advances`, then the bill's invoice when that leaves
 * it paid. Through each `bookingPayments` seat it also completes a booked or seated booking none of
 * whose other payments still waits. The payment moves no money; its money came on the advance's
 * own invoice. A retry of `submissionId` answers the bill as it stands.
 */
export async function takeOffBookingAdvance(
  tx: Transaction,
  deps: TillSaleDeps & { bookingPayments: readonly BookingPayments[] },
  cfg: DeviceRequestConfig,
  req: TakeOffBookingAdvanceRequest,
  operator: { personId: string; sessionId: string; attempts?: PinAttempts },
): Promise<BillBalance> {
  const { workingOrderId, advanceSaleId, submissionId } = req;
  await assertStillSignedIn(tx, {
    deviceId: cfg.origin.deviceId,
    sessionId: operator.sessionId,
    personId: operator.personId,
  });
  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  if (earlier.payment?.fingerprint === fingerprintOf(req)) {
    const now = deps.clock.now().instant;
    return readBillBalance(tx, workingOrderId, {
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
  const left = await waitingLeft(tx, deps.bookingPayments, advanceSaleId, reading.instant);
  if (left === undefined) throw new AppError("advance.not_waiting", { advanceSaleId });
  await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
  const { held, advances } = await readHeld(tx, [workingOrderId]);
  const { meal } = await readBillFigures(tx, workingOrderId, advances);
  const { received } = fundsOf(workingOrderId, meal, held);
  let applied = left;
  let approvedBy: string | undefined;
  if (compareDecimal(addDecimal(received, left), meal) > 0) {
    if (req.keepDifference !== true) {
      if (compareDecimal(received, ZERO) > 0)
        throw new AppError("bill.overpaid", { workingOrderId });
      throw new AppError("advance.exceeds_bill", { mealTotal: money(meal), advances: money(left) });
    }
    applied = subtractDecimal(meal, received);
    if (compareDecimal(applied, ZERO) <= 0)
      throw new AppError("bill.nothing_outstanding", { workingOrderId });
  }
  if (req.keepDifference === true) {
    const kept = subtractDecimal(left, applied);
    // A Keep that keeps nothing would be a plain Take off shown to staff as closing the bill.
    if (compareDecimal(kept, ZERO) <= 0 || compareDecimal(kept, req.expectedKept ?? ZERO) !== 0)
      throw new AppError("advance.keep_changed", { workingOrderId, kept: money(kept) });
  }
  if (compareDecimal(applied, left) < 0) {
    await refuseOtherOpenBill(tx, workingOrderId, order.partyId);
    approvedBy = (
      await authorize(
        tx,
        { sessionId: operator.sessionId, permission: "sale.rectify", override: req.override },
        operator.attempts,
      )
    ).authorizedBy;
  }

  await requireEconomicWrite(tx, cfg, deps.admission);
  const [payment] = await tx
    .insert(billPayments)
    .values({
      workingOrderId,
      submissionId,
      fingerprint: fingerprintOf(req),
      kind: "contribution",
      method: "booking_advance",
      applied: decimalToCents(applied),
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
      advancesLeftWaiting(tx, ids).then((left) => left.size > 0),
    );
  if (approvedBy !== undefined)
    await recordActivity(tx, {
      kind: "bill.booking_payment_difference_kept",
      subjectId: workingOrderId,
      personId: operator.personId,
      deviceId: cfg.origin.deviceId,
      data: {
        billPaymentId: payment!.id,
        kept: money(subtractDecimal(left, applied)),
        authorizedBy: approvedBy,
      },
    });
  await issueWhenFullyPaid(
    tx,
    { ...deps, clock: pinnedAt(deps.clock, reading) },
    cfg,
    workingOrderId,
    operator.personId,
    { beforeClosing: () => assertPaymentAllergyAnswered(tx, workingOrderId, order.partyId) },
  );
  return readBillBalance(tx, workingOrderId, {
    waiting: { seats: deps.bookingPayments, now: reading.instant },
    now: reading.instant,
  });
}
