import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  billPayments,
  billReopenings,
  recordActivity,
  sales,
  saleSettlements,
  saleVoids,
  billKeptTips,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  rawCentsToDecimal,
  saleId as brandSaleId,
} from "@waitron/shared";
import type { Decimal } from "@waitron/shared";
import { ZERO, money } from "./bill-allocation.js";
import { findSubmission, requireRefundableBill } from "./bill-payments.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { checkGuestRefund } from "./guest-advance-refund.js";
import { fileCorrectionIn } from "./invoice-corrections.js";
import { openReopenedAdvanceCorrection } from "./reopened-advance-correction.js";
import { heldInAdvances, refundsOfPayments, undecidedPayments } from "./closed-bill-money.js";
import { advanceExcessesOnce, closedMoneyCountedOnce } from "./closed-money-counted-once.js";
import { readTillBalance } from "./guest-split.js";
import {
  advancesForTip,
  byBooking,
  excessShares,
  overpaidShares,
  type BillBalance,
} from "./bill-balance.js";
import { overpaidBy } from "./bill-payment-money.js";
import {
  type HeldMoney,
  advancesTakenOff,
  readBillExcess,
  stillOwedOnIssuedBill,
} from "./bill-payment-rows.js";
import { correctionsCents } from "./sale-due.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { reopenedOverpaid } from "./reopened-bill-money.js";
import {
  checkBillActor,
  requireSettledBill,
  requireDashboardPermission,
  type ActingConfig,
  type ActingPerson,
} from "./acting-person.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { isDeviceConfig } from "./trading-context.js";
import {
  refusePaymentInFlight,
  refusePendingPartPayment,
  refuseRefundInProgress,
} from "./working-order-edit-state.js";
import { type TillSaleDeps } from "./working-order-context.js";
import { overpaidRefundReason } from "./i18n/bill-refund.js";
import "./errors.js";

/** What an issued bill not yet settled is paid over what it owes; undefined when nothing is, unless
 * the bill is `cancelled` and so waits for all its money to be given back, tips included. */
export async function excessOnIssuedSale(
  tx: Transaction,
  workingOrderId: string,
  cancelled = false,
) {
  const [sale] = await tx
    .select({ total: sales.total, corrections: sql<string>`cast(${correctionsCents} as text)` })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
    .where(
      and(
        eq(sales.workingOrderId, workingOrderId),
        eq(workingOrders.status, "placed"),
        isNull(saleSettlements.saleId),
        isNull(saleVoids.id),
      ),
    );
  if (sale === undefined) return undefined;
  const due = addDecimal(centsToDecimal(sale.total), rawCentsToDecimal(sale.corrections));
  const excess = overpaidBy(await stillOwedOnIssuedBill(tx, workingOrderId, due));
  return excess ?? (cancelled ? ZERO : undefined);
}

export async function keepOverpaidAsTip(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: ActingConfig,
  workingOrderId: string,
  submissionId: string,
  ask: { overpaid: Decimal },
  operator: ActingPerson,
): Promise<BillBalance> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const dashboard = await checkBillActor(tx, cfg, operator);
  if (dashboard) {
    await requireSettledBill(tx, workingOrderId);
    requireDashboardPermission(dashboard, "payment.take");
  }
  const issuedExtra = await excessOnIssuedSale(tx, workingOrderId);
  const closed = (await closedMoneyCountedOnce(tx, [workingOrderId])).get(workingOrderId);
  const undecided = await undecidedPayments(tx, workingOrderId, undefined, closed?.own);
  const [closedAgain] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(
      and(
        eq(workingOrders.id, workingOrderId),
        eq(workingOrders.status, "settled"),
        isNotNull(billReopenings.closedAt),
      ),
    )
    .limit(1);
  const mealExtra = Math.max(0, -((closedAgain && closed?.owed) ?? 0));
  const { excess: billExtra, held, advances } = await readBillExcess(tx, workingOrderId);
  const excesses = await advanceExcessesOnce(tx, workingOrderId, closed?.most);
  const extra = advancesForTip(excesses, advances.payments);
  const settled = undecided.length > 0 || mealExtra > 0 || extra.length > 0;
  const own = undecided.reduce((sum, move) => sum + move.cents, mealExtra);
  if (dashboard && !settled)
    throw new AppError("bill.overpaid_changed", { workingOrderId, overpaid: money(ZERO) });
  const open =
    issuedExtra === undefined &&
    !settled &&
    (await requireRefundableBill(tx, workingOrderId)) === "open";
  if (!open) {
    await refuseRefundInProgress(tx, [workingOrderId]);
    await refusePendingPartPayment(tx, [workingOrderId], "any");
  } else {
    await refusePaymentInFlight(tx, [workingOrderId]);
  }
  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  if (earlier.payment !== undefined || earlier.refund !== undefined)
    throw new AppError("submission.id_reused", { submissionId });
  await checkGuestRefund(tx, workingOrderId, null);
  const reopening = await isReopenedIn(tx, null, workingOrderId);
  if (reopening) await refuseUnansweredCopiedBill(tx, [workingOrderId]);
  const reopened = !settled && reopening;
  const excess = settled
    ? centsToDecimal(own + heldInAdvances(extra))
    : reopened
      ? await reopenedOverpaid(tx, workingOrderId)
      : (issuedExtra ?? billExtra);
  if (excess === undefined) throw new AppError("bill.not_overpaid", { workingOrderId });
  if (compareDecimal(excess, ask.overpaid) !== 0)
    throw new AppError("bill.overpaid_changed", { workingOrderId, overpaid: money(excess) });

  if (reopened) await refuseGoodwillGivenAway(tx, deps, cfg, workingOrderId);
  const shares = settled
    ? undecided
    : await undecidedPayments(tx, workingOrderId, decimalToCents(excess));
  const moves = await excessPayments(
    tx,
    workingOrderId,
    { held, advances },
    settled ? centsToDecimal(own) : excess,
    shares,
    open || reopened,
  );
  for (const { paymentId, held: cents } of extra) {
    const { row } = held.find(({ row }) => row.id === paymentId)!;
    moves.push({ row, cents });
  }
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  const keptAt = reading.instant.toISOString();
  for (const { row, cents } of moves) {
    // When the meal shrinks too, the same Keep can draw on both the hold and the meal.
    const fromHold = Math.min(cents, shares.find((move) => move.row.id === row.id)?.cents ?? 0);
    const payment = and(
      eq(billPayments.id, row.id),
      eq(billPayments.workingOrderId, workingOrderId),
    );
    if (fromHold)
      await tx
        .update(billPayments)
        .set({ held: row.held - fromHold, tip: row.tip + fromHold })
        .where(payment);
    const advance = advances.payments.get(row.id);
    const correction =
      advance &&
      (
        await openReopenedAdvanceCorrection(
          tx,
          deps,
          cfg,
          brandSaleId(advance.saleId),
          {
            submissionId: randomUUID(),
            gross: centsToDecimal(cents),
            reason: overpaidRefundReason(cfg.locale),
            kept: true,
          },
          {
            personId: operator.personId,
            authorization: {
              authorizedBy: operator.personId,
              permission: "payment.take",
              viaOverride: false,
            },
          },
        )
      ).correction.id;
    await tx.insert(billKeptTips).values({
      billPaymentId: row.id,
      amount: cents,
      keptBy: operator.personId,
      keptAt,
      invoiceCorrectionId: correction ?? null,
    });
    if (cents > fromHold)
      await tx
        .update(billPayments)
        .set({ applied: row.applied - (cents - fromHold), tip: row.tip + cents })
        .where(payment);
    if (correction && !reopened)
      await fileCorrectionIn(
        tx,
        deps,
        cfg,
        correction,
        { advanceCorrectionId: correction, billPaymentId: row.id },
        operator.personId,
        isDeviceConfig(cfg) ? cfg.origin : null,
      );
  }
  await recordActivity(tx, {
    kind: "bill.overpaid_kept_as_tip",
    subjectId: workingOrderId,
    personId: operator.personId,
    deviceId: cfg.origin.deviceId,
    data: {
      amount: money(excess),
      payments: moves.map(({ row, cents }) => ({
        billPaymentId: row.id,
        amount: centsToDecimal(cents),
      })),
    },
  });
  if (!settled && isDeviceConfig(cfg))
    await issueIfFullyPaid(tx, deps, cfg, workingOrderId, operator.personId, {
      keptAt,
      moneyMoved: issuedExtra !== undefined,
    });
  return readTillBalance(tx, workingOrderId, { now: deps.clock.now().instant });
}

export async function excessPayments(
  tx: Transaction,
  workingOrderId: string,
  { held, advances }: HeldMoney,
  excess: Decimal,
  shares: Awaited<ReturnType<typeof undecidedPayments>> = [],
  fromAdvances = false,
) {
  const received = held.filter(
    ({ row }) => row.state === "received" && !advances.payments.has(row.id),
  );
  const refunds = await refundsOfPayments(
    tx,
    received.map(({ row }) => row.id),
  );
  let moves: { row: (typeof held)[number]["row"]; cents: number }[];
  if (shares.length) {
    const mealExtra = decimalToCents(excess) - shares.reduce((sum, move) => sum + move.cents, 0);
    const amounts = overpaidShares(received, refunds, mealExtra, shares);
    moves = received.flatMap(({ row }) => {
      const cents = amounts.get(row.id);
      return cents ? [{ row, cents }] : [];
    });
  } else {
    moves = excessShares(received, refunds, excess);
  }
  let left = decimalToCents(excess) - moves.reduce((sum, move) => sum + move.cents, 0);
  if (left > 0 && fromAdvances) {
    const { guests, booked } = byBooking(
      held.filter(
        ({ row }) => row.state === "received" && advances.payments.get(row.id)?.keptPart === false,
      ),
    );
    const back = await refundsOfPayments(
      tx,
      [...guests, ...booked].map(({ row }) => row.id),
    );
    for (const some of [guests, booked]) {
      const more = excessShares(some, back, centsToDecimal(left));
      left -= more.reduce((sum, move) => sum + move.cents, 0);
      moves = [...moves, ...more];
    }
  }
  if (left > 0)
    throw new AppError("bill.below_advances", {
      workingOrderId,
      advances: money(advancesTakenOff(advances, workingOrderId)),
      excess: centsToDecimal(left),
    });
  return moves;
}
