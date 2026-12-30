import "./errors.js";
import { and, eq, inArray, ne } from "drizzle-orm";
import { correctionTargetFor } from "@waitron/core";
import { billPayments, recordActivity, workingOrders, type Transaction } from "@waitron/db";
import { authorize, type Override, type PinAttempts } from "@waitron/identity";
import type { BookingPayments } from "@waitron/module";
import {
  AppError,
  addDecimal,
  compareDecimal,
  decimalToCents,
  saleId,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import { linkBookingAdvance, refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { money, ZERO } from "./bill-allocation.js";
import { readTillBalance } from "./guest-split.js";
import type { BillBalance } from "./bill-balance.js";
import { advancesLeftWaiting } from "./booking-advance-left.js";
import { waitingBookingAdvances } from "./booking-advance-waiting.js";
import { fundsOf, readBillFigures, readHeld } from "./bill-payment-rows.js";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import { issueWhenFullyPaid } from "./bill-payment-settlement.js";
import { checkTradingFor, findSubmission } from "./bill-payments.js";
import { OUTSIDE_WAITRON } from "./give-back-read.js";
import { overpaidRefundReason } from "./i18n/bill-refund.js";
import { giveCorrectionCash } from "./invoice-correction-cash.js";
import { refuseWhileCorrectionOpen } from "./invoice-correction-legs.js";
import { fingerprint } from "./parties.js";
import { pinnedAt } from "./issue-moment.js";
import { openReopenedAdvanceCorrection } from "./reopened-advance-correction.js";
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
  /** Or give that difference back this way, under `sale.refund`: the whole payment is taken off and
   * its own document corrected to what the bill still owed, in the same step. */
  refundDifference?: "cash" | typeof OUTSIDE_WAITRON;
  outsideNote?: string;
  /** For cash: where it comes from, and whether this till must have or name a drawer. */
  drawer?: string;
  requireDrawer?: boolean;
  /** With either: the difference the till showed. */
  expectedKept?: Decimal;
  override?: Override;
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
  const settling = req.keepDifference === true ? "keep" : req.refundDifference;
  const from = req.drawer === undefined ? "" : `:${req.drawer}`;
  const note = req.outsideNote === undefined ? "" : `:${fingerprint({ note: req.outsideNote })}`;
  return settling === undefined
    ? `booking_advance:${req.advanceSaleId}:take`
    : `booking_advance:${req.advanceSaleId}:${settling}:${money(req.expectedKept ?? ZERO)}${from}${note}`;
}

/**
 * Take what is left of a waiting booking payment off the open bill, for good (under
 * `keepDifference`, only what the meal still owes; under `refundDifference`, all of it, giving back
 * what is over): a received `booking_advance` bill payment of
 * that amount, linked to the advance in `bill_advances`, then the bill's invoice when that leaves
 * it paid. Through each `bookingPayments` seat it also completes a booked or seated booking none of
 * whose other payments still waits. Taking the payment off moves no money; its money came on the
 * advance's own invoice. A retry of `submissionId` answers the bill as it stands.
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
  const { held, advances } = await readHeld(tx, [workingOrderId]);
  const { meal } = await readBillFigures(tx, workingOrderId, advances);
  const { received } = fundsOf(workingOrderId, meal, held);
  const settling = req.keepDifference === true || req.refundDifference !== undefined;
  let difference = ZERO;
  if (compareDecimal(addDecimal(received, left), meal) > 0) {
    if (!settling) {
      if (compareDecimal(received, ZERO) > 0)
        throw new AppError("bill.overpaid", { workingOrderId });
      throw new AppError("advance.exceeds_bill", { mealTotal: money(meal), advances: money(left) });
    }
    const owed = subtractDecimal(meal, received);
    if (compareDecimal(owed, ZERO) <= 0)
      throw new AppError("bill.nothing_outstanding", { workingOrderId });
    difference = subtractDecimal(left, owed);
  }
  // With no difference this would be a plain Take off shown to staff as closing the bill.
  if (
    settling &&
    (compareDecimal(difference, ZERO) <= 0 ||
      compareDecimal(difference, req.expectedKept ?? ZERO) !== 0)
  )
    throw new AppError("advance.keep_changed", { workingOrderId, kept: money(difference) });
  const applied = req.keepDifference === true ? subtractDecimal(left, difference) : left;
  await assertPaymentAllergyAnswered(tx, workingOrderId, order.partyId);
  if (req.keepDifference === true) await refuseOtherOpenBill(tx, workingOrderId, order.partyId);
  if (req.refundDifference !== undefined) {
    await refuseWhileCorrectionOpen(tx, advanceSaleId);
    await refuseWhileCorrectionOpen(tx, await correctionTargetFor(tx, saleId(advanceSaleId)));
  }
  const approval = settling
    ? await authorize(
        tx,
        {
          sessionId: operator.sessionId,
          permission: req.keepDifference === true ? "sale.rectify" : "sale.refund",
          override: req.override,
        },
        operator.attempts,
      )
    : undefined;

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
  if (approval !== undefined && req.keepDifference === true)
    await recordActivity(tx, {
      kind: "bill.booking_payment_difference_kept",
      subjectId: workingOrderId,
      personId: operator.personId,
      deviceId: cfg.origin.deviceId,
      data: {
        billPaymentId: payment!.id,
        kept: money(difference),
        authorizedBy: approval.authorizedBy,
      },
    });
  const pinned = { ...deps, clock: pinnedAt(deps.clock, reading) };
  if (approval !== undefined && req.refundDifference !== undefined) {
    const { correction } = await openReopenedAdvanceCorrection(
      tx,
      pinned,
      cfg,
      saleId(advanceSaleId),
      { submissionId, gross: difference, reason: overpaidRefundReason(cfg.locale) },
      { personId: operator.personId, authorization: approval },
    );
    await giveCorrectionCash(
      tx,
      pinned,
      cfg,
      correction.id,
      {
        submissionId,
        amount: difference,
        ...(req.drawer === undefined ? {} : { drawer: req.drawer }),
        ...(req.requireDrawer && { requireDrawer: true }),
        ...(req.refundDifference === OUTSIDE_WAITRON
          ? { outside: true as const, outsideNote: req.outsideNote }
          : {}),
      },
      {
        personId: operator.personId,
        authz: { advanceCorrectionId: correction.id, billPaymentId: payment!.id },
        authorization: approval,
      },
    );
  }
  await issueWhenFullyPaid(tx, pinned, cfg, workingOrderId, operator.personId, {});
  return readTillBalance(tx, workingOrderId, {
    waiting: { seats: deps.bookingPayments, now: reading.instant },
    now: reading.instant,
  });
}
