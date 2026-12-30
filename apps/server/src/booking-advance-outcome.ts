import "./errors.js";
import { returnedElsewhere } from "./closed-bill-money.js";
import type { AuthzInput } from "@waitron/identity";
import { correctionTargetFor } from "@waitron/core";
import { and, eq, inArray, isNull, gt, or, sql } from "drizzle-orm";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  refunds,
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
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  saleId as brandSaleId,
  type Decimal,
} from "@waitron/shared";
import { advancesLeftWaiting, currentDocuments } from "./booking-advance-left.js";
import { deliverCorrection, filePartialCorrective } from "./partial-corrective.js";
import { creditToZero } from "./cancel-credit.js";
import { readInvoiceDeliveriesFor } from "./invoice-delivery-status.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import {
  linkRefundToCorrection,
  refuseWhileCorrectionOpen,
  openCorrectionOf,
  readCorrectionLegs,
  correctionOpenRefusal,
} from "./invoice-correction-legs.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { ActingConfig } from "./acting-person.js";
import {
  closeInvoiceCorrection,
  checkCorrectionOpenable,
  insertCorrection,
  fileCorrectionIn,
  type InvoiceCorrectionEndDeps,
} from "./invoice-corrections.js";
import { fingerprint } from "./parties.js";
import { deviceDrawer, enqueueRefundDrawer } from "./receipt-print.js";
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

export async function pendingBookingRefunds(tx: Transaction, left: ReadonlyMap<string, Decimal>) {
  if (!left.size) return [];
  return tx
    .select({ id: refunds.id, saleId: refunds.saleId, amount: refunds.appliedAmount })
    .from(refunds)
    .where(
      and(
        inArray(refunds.saleId, [...left.keys()]),
        eq(refunds.method, "card"),
        eq(refunds.manual, false),
        eq(refunds.state, "pending"),
      ),
    );
}

async function allBeingRefunded(tx: Transaction, left: ReadonlyMap<string, Decimal>) {
  if (!left.size) return true;
  const unfiled = await tx
    .select({ saleId: refunds.saleId, amount: refunds.appliedAmount })
    .from(refunds)
    .where(sql`${inArray(refunds.saleId, [...left.keys()])} and ${refunds.state} = 'completed'
      and exists (select 1 from invoice_correction_refunds r
        join invoice_corrections c on c.id = r.invoice_correction_id
        where r.tender_refund_id = ${refunds.id} and c.state = 'open')`);
  const pending = [...(await pendingBookingRefunds(tx, left)), ...unfiled];
  return [...left].every(([id, amount]) =>
    pending.some((row) => row.saleId === id && row.amount === decimalToCents(amount)),
  );
}

export async function refuseWaitingAdvances(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<void> {
  if (!(await allBeingRefunded(tx, await advancesLeftWaiting(tx, saleIds))))
    throw new AppError("booking.payments_changed", {});
}

// A provider return reduces the choice on the Dashboard before its correction
// exists. A bill still needs the uncorrected amount until that document is filed.
export async function bookingBalance(tx: Transaction, saleIds: readonly string[]) {
  const uncorrected = await advancesLeftWaiting(tx, saleIds);
  const left = new Map(uncorrected);
  const found =
    left.size === 0
      ? []
      : await tx
          .select({
            saleId: refunds.saleId,
            amount: refunds.appliedAmount,
            id: refunds.id,
            submissionId: refunds.submissionId,
            reason: refunds.reason,
            discarded: {
              id: invoiceCorrections.id,
              originalSaleId: invoiceCorrections.originalSaleId,
              source: invoiceCorrections.source,
              delivery: invoiceCorrections.delivery,
            },
          })
          .from(refunds)
          .leftJoin(
            invoiceCorrectionRefunds,
            eq(invoiceCorrectionRefunds.tenderRefundId, refunds.id),
          )
          .leftJoin(
            invoiceCorrections,
            eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
          )
          .leftJoin(advanceOutcomes, eq(advanceOutcomes.refundId, refunds.id))
          .where(
            and(
              inArray(refunds.saleId, [...left.keys()]),
              isNull(advanceOutcomes.id),
              eq(refunds.state, "completed"),
              gt(refunds.appliedAmount, 0),
              or(
                and(
                  eq(refunds.source, "payment_check"),
                  isNull(invoiceCorrectionRefunds.tenderRefundId),
                ),
                and(eq(refunds.method, "card"), eq(invoiceCorrections.state, "discarded")),
              ),
            ),
          )
          .orderBy(refunds.createdAt, refunds.id);
  for (const row of found) {
    const id = row.saleId!;
    const balance = left.get(id);
    if (balance === undefined) continue;
    const remaining = decimalToCents(balance) - row.amount;
    if (remaining <= 0) left.delete(id);
    else left.set(id, centsToDecimal(remaining));
  }
  return { left, found, uncorrected };
}

export async function checkedAdvance(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: ActingConfig,
  saleId: string,
  personId: string,
) {
  const advance = brandSaleId(saleId);
  const open = await openCorrectionOf(tx, advance);
  if (open !== undefined) {
    // The receipt can still retry this correction until staff settle the booking.
    const { refunds: legs, money } = await readCorrectionLegs(tx, open);
    const [leg] = legs;
    if (
      legs.length !== 1 ||
      leg?.saleId !== advance ||
      leg.method !== "card" ||
      leg.manual ||
      leg.state !== "failed" ||
      leg.providerStatus === "completed" ||
      money.completed !== 0
    )
      throw correctionOpenRefusal(advance, open);
    await closeInvoiceCorrection(tx, deps, cfg, open, { personId });
  }
  const target = await correctionTargetFor(tx, advance);
  if (target !== advance) await refuseWhileCorrectionOpen(tx, target);
  return advance;
}

export async function creditBookingAdvances(
  tx: Transaction,
  deps: InvoiceCorrectionEndDeps,
  cfg: ActingConfig,
  req:
    | (Omit<CreditBookingAdvancesRequest, "outcome"> & {
        outcome: CreditBookingAdvancesRequest["outcome"] | "prepare_card";
      })
    | (Omit<CreditBookingAdvancesRequest, "authz" | "outcome"> & {
        outcome: CreditBookingAdvancesRequest["outcome"] | "prepare_card";
        authz: AuthzInput;
        authorizedBy: string;
      }),
): Promise<CreditedAdvance[]> {
  const authorizedBy = "authorizedBy" in req ? req.authorizedBy : req.personId;
  const viaOverride = "override" in req.authz && req.authz.override !== undefined;
  const { left, found } = await bookingBalance(tx, req.saleIds);
  if (!req.payments.length && !found.length && (await allBeingRefunded(tx, left))) return [];
  const documents = await refuseUnlessConfirmed(tx, left, req.payments);
  await requireEconomicWrite(tx, cfg, deps.admission);
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  if (req.outcome === "given_back" && req.place === undefined)
    throw new AppError("management.request_invalid", { field: "place" });
  const venue = await readVenuePrinters(tx);
  const credited: { saleId: string; correctiveSaleId: string }[] = [];
  for (const row of found) {
    const saleId = row.saleId!;
    const available = (await advancesLeftWaiting(tx, [saleId])).get(saleId);
    if (available === undefined || decimalToCents(available) < row.amount) continue;
    const advance = await checkedAdvance(tx, deps, cfg, saleId, req.personId);
    const preview = await checkCorrectionOpenable(
      tx,
      deps.backend,
      cfg,
      reading,
      advance,
      { gross: centsToDecimal(row.amount) },
      row.amount,
    );
    if (row.discarded) {
      // A discarded correction cannot reopen and the refund can only link to it once.
      const { saleId: correctiveSaleId } = await filePartialCorrective(
        tx,
        deps,
        cfg,
        advance,
        preview,
        req.authz,
      );
      await recordGivenBackOnBill(tx, saleId, row.id, {
        correctiveSaleId,
        amount: row.amount,
        recordedBy: req.personId,
      });
      await deliverCorrection(tx, deps, cfg, row.discarded, {
        saleId: correctiveSaleId,
        fullInvoice: preview.fullInvoice === true,
        requestedBy: req.personId,
        personAsked: false,
      });
      credited.push({ saleId, correctiveSaleId });
      continue;
    }
    const actor = {
      personId: req.personId,
      authorization: { authorizedBy, permission: "sale.rectify", viaOverride },
    };
    const createdAt = reading.instant.toISOString();
    const ask = { submissionId: row.submissionId };
    const correction = await insertCorrection(
      tx,
      { deps, cfg, actor },
      advance,
      ask,
      preview,
      fingerprint(ask),
      row.reason,
      createdAt,
    );
    await linkRefundToCorrection(tx, {
      invoiceCorrectionId: correction.id,
      tenderRefundId: row.id,
      requestId: row.submissionId,
      createdAt,
    });
    const { id } = correction;
    const { authz, personId } = req;
    const correctiveSaleId = await fileCorrectionIn(tx, deps, cfg, id, authz, personId, null);
    credited.push({ saleId, correctiveSaleId });
  }
  if (found.length) {
    const after = await bookingBalance(tx, req.saleIds);
    await refuseUnlessConfirmed(tx, after.left, req.payments);
  }
  if (req.outcome === "prepare_card") return [];
  let drawerOpened = false;
  for (const saleId of req.saleIds) {
    const amount = left.get(saleId);
    if (amount === undefined) continue;
    const advance = await checkedAdvance(tx, deps, cfg, saleId, req.personId);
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
      const money = returnedElsewhere(tx, sql`paid.sale_id = ${saleId}`);
      if (money) throw new AppError("tender.refunded_elsewhere", { money });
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
        authorizedBy,
        requestedBy: req.personId,
        createdAt: reading.instant.toISOString(),
      });
      refundId = refund.id;
      const assigned =
        !outside && cfg.origin.source === "device"
          ? (await deviceDrawer(tx, cfg.origin.deviceId)).drawerPrinterId
          : null;
      if (assigned && assigned !== req.place) throw new AppError("drawer.assignment_changed", {});
      await carryNewTenderRefund(tx, deps, cfg.nodeId, reading, refund, {
        ...(!outside && !assigned ? { drawer: req.place! } : {}),
        ...(!drawerOpened
          ? {
              openDrawer: (done, printers) =>
                enqueueRefundDrawer(
                  tx,
                  cfg,
                  done.id,
                  req.personId,
                  {
                    authorizedBy,
                    viaOverride,
                  },
                  printers,
                ),
            }
          : {}),
      });
      drawerOpened = true;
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
  return creditedDocuments(tx, credited);
}
export async function creditedDocuments(
  tx: Transaction,
  credited: { saleId: string; correctiveSaleId: string }[],
) {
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
  cfg: ActingConfig,
  req: GiveBackBookingAdvanceRequest,
): Promise<CreditedAdvance[]> {
  const left = await advancesLeftWaiting(tx, [req.saleId]);
  if (left.size === 0) {
    throw new AppError("advance.not_waiting", { advanceSaleId: req.saleId });
  }
  const returned = req.place === "already_returned";
  if (returned) {
    await refuseUnlessConfirmed(tx, left, [req.payment]);
    const { found } = await bookingBalance(tx, [req.saleId]);
    if (found.reduce((sum, row) => sum + row.amount, 0) !== decimalToCents(req.payment.amount))
      throw new AppError("booking.payments_changed", {});
  }
  return creditBookingAdvances(tx, deps, cfg, {
    saleIds: [req.saleId],
    payments: returned ? [] : [req.payment],
    place: req.place,
    note: req.note,
    outcome: "given_back",
    authz: req.authz,
    personId: req.personId,
  });
}
