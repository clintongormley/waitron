import "./errors.js";
import { correctionTargetFor } from "@waitron/core";
import { eq } from "drizzle-orm";
import {
  advanceOutcomes,
  billAdvances,
  billPayments,
  sales,
  workingOrders,
  tenders,
  type Transaction,
} from "@waitron/db";
import type {
  ConfirmedAdvance,
  CreditBookingAdvancesRequest,
  CreditedAdvance,
  GiveBackBookingAdvanceRequest,
} from "@waitron/module";
import {
  AppError,
  compareDecimal,
  decimalToCents,
  saleId as brandSaleId,
  type Decimal,
} from "@waitron/shared";
import { advancesLeftWaiting, currentDocuments } from "./booking-advance-left.js";
import { creditToZero } from "./cancel-credit.js";
import { readInvoiceDeliveriesFor } from "./invoice-delivery-status.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { refuseWhileCorrectionOpen } from "./invoice-correction-legs.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { enqueueRefundDrawer } from "./receipt-print.js";
import { insertRefundReservation, refundPrint } from "./tender-refund-reservation.js";
import { carryNewTenderRefund } from "./tender-refund-completion.js";
import { readVenuePrinters } from "./venue-printers.js";

type Documents = Awaited<ReturnType<typeof currentDocuments>>;

/** Answers the current documents of the payments `left` holds, which it compared. */
async function refuseUnlessConfirmed(
  tx: Transaction,
  left: ReadonlyMap<string, Decimal>,
  payments: readonly ConfirmedAdvance[],
): Promise<Documents> {
  const documents: Documents =
    left.size === 0 ? new Map() : await currentDocuments(tx, [...left.keys()]);
  const named = new Map(payments.map((payment) => [payment.saleId, payment]));
  const matches =
    named.size === payments.length &&
    named.size === left.size &&
    [...left].every(([saleId, amount]) => {
      const payment = named.get(saleId);
      return (
        payment !== undefined &&
        compareDecimal(payment.amount, amount) === 0 &&
        payment.invoiceNumber === documents.get(saleId)!.invoiceNumber
      );
    });
  if (!matches) throw new AppError("booking.payments_changed", {});
  return documents;
}

/** Refuses `booking.payments_changed` while any of `saleIds` is waiting. */
export async function refuseWaitingAdvances(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<void> {
  if ((await advancesLeftWaiting(tx, saleIds)).size > 0)
    throw new AppError("booking.payments_changed", {});
}

export async function creditBookingAdvances(
  tx: Transaction,
  deps: Parameters<typeof creditToZero>[1] & { admission: TradingAdmission },
  cfg: SaleOriginConfig,
  req: CreditBookingAdvancesRequest,
): Promise<CreditedAdvance[]> {
  const left = await advancesLeftWaiting(tx, req.saleIds);
  const documents = await refuseUnlessConfirmed(tx, left, req.payments);
  if (left.size === 0) return [];
  await requireEconomicWrite(tx, cfg, deps.admission);
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  if (req.outcome === "given_back" && req.place === undefined)
    throw new AppError("management.request_invalid", { field: "place" });
  const venue = await readVenuePrinters(tx);
  const credited: { saleId: string; correctiveSaleId: string }[] = [];
  for (const saleId of req.saleIds) {
    const amount = left.get(saleId);
    if (amount === undefined) continue;
    const advance = brandSaleId(saleId);
    await refuseWhileCorrectionOpen(tx, advance);
    const target = await correctionTargetFor(tx, advance);
    if (target !== advance) await refuseWhileCorrectionOpen(tx, target);
    const correctiveSaleId = await creditToZero(
      tx,
      deps,
      cfg,
      { id: advance, total: documents.get(saleId)!.total },
      req.authz,
      { reason: "article_80", personId: req.personId, askedAt: null, venue },
    );
    let refundId: string | null = null;
    if (req.outcome === "given_back") {
      const [tender] = await tx
        .select({ id: tenders.id })
        .from(tenders)
        .where(eq(tenders.saleId, saleId));
      const outside = req.place === "outside_waitron";
      const fields = {
        saleId,
        tenderId: tender!.id,
        appliedAmount: decimalToCents(amount),
        tipAmount: 0,
        reason: documents.get(saleId)!.invoiceNumber,
      };
      const refund = await insertRefundReservation(tx, cfg, {
        ...fields,
        note: outside ? req.note : null,
        method: outside ? "outside_waitron" : "cash",
        submissionId: correctiveSaleId,
        fingerprint: refundPrint({
          ...fields,
          manualConfirmed: false,
          ...(outside ? { outside: true } : { drawer: req.place! }),
        }),
        authorizedBy: req.personId,
        requestedBy: req.personId,
        createdAt: reading.instant.toISOString(),
      });
      refundId = refund.id;
      await carryNewTenderRefund(tx, deps, cfg.nodeId, reading, refund, {
        ...(!outside ? { drawer: req.place! } : {}),
        ...(credited.length === 0
          ? {
              openDrawer: (done, printers) =>
                enqueueRefundDrawer(
                  tx,
                  cfg,
                  done.id,
                  req.personId,
                  {
                    authorizedBy: req.personId,
                    viaOverride: false,
                  },
                  printers,
                ),
            }
          : {}),
      });
    }
    await tx.insert(advanceOutcomes).values({
      advanceSaleId: saleId,
      correctiveSaleId,
      refundId,
      outcome: req.outcome,
      amount: decimalToCents(amount),
      recordedBy: req.personId,
    });
    credited.push({ saleId, correctiveSaleId });
  }
  const correctives = credited.map((each) => each.correctiveSaleId);
  const deliveries = await readInvoiceDeliveriesFor(tx, correctives, {
    emailAvailable: false,
    includeSimplifiedEmail: true,
  });
  const numbers = await readInvoiceNumbers(tx, correctives);
  return credited.map((each) => {
    const current = deliveries.get(each.correctiveSaleId)?.current;
    return {
      ...each,
      invoiceNumber: numbers.get(each.correctiveSaleId)!,
      emailed: current?.medium === "email" && current.status !== "failed",
    };
  });
}

export async function recordGivenBackOnBill(
  tx: Transaction,
  saleId: string,
  refundId: string | null,
  given: { correctiveSaleId: string; amount: number; recordedBy: string },
): Promise<void> {
  const [advance] = await tx
    .select({ bookingId: workingOrders.advanceBookingId, method: billPayments.method })
    .from(sales)
    .leftJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(billAdvances, eq(billAdvances.advanceSaleId, sales.id))
    .leftJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .where(eq(sales.id, saleId));
  const applied = advance?.method === "booking_advance";
  if (!applied && !advance?.bookingId) return;
  await tx.insert(advanceOutcomes).values({
    ...given,
    refundId: applied ? null : refundId,
    advanceSaleId: saleId,
    outcome: "given_back",
  });
}

/**
 * Gives back the whole of what is left of the booking's payment `saleId`, as
 * {@link creditBookingAdvances} credits it with `given_back`, once `payment` names what is left.
 * Refuses `advance.not_waiting` when it is not waiting: a bill took it off, nothing is left, or it
 * was already kept or given back.
 */
export async function giveBackBookingAdvance(
  tx: Transaction,
  deps: Parameters<typeof creditBookingAdvances>[1],
  cfg: SaleOriginConfig,
  req: GiveBackBookingAdvanceRequest,
): Promise<CreditedAdvance[]> {
  const left = await advancesLeftWaiting(tx, [req.saleId]);
  if (left.size === 0) {
    throw new AppError("advance.not_waiting", { advanceSaleId: req.saleId });
  }
  return creditBookingAdvances(tx, deps, cfg, {
    saleIds: [req.saleId],
    payments: [req.payment],
    place: req.place,
    note: req.note,
    outcome: "given_back",
    authz: req.authz,
    personId: req.personId,
  });
}
