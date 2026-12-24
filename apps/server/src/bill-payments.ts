import { paymentStaffId } from "./request-config.js";
import { refuseClosedCharge } from "./missing-reader-charge.js";
import { isUnansweredCopy } from "./copied-bill-mark.js";
import { isReopenedIn, reopenedColumn } from "./reopened-party-guard.js";
import { outsideCardDetails, resolveOtherCardMachine } from "./outside-card.js";
import { withIssuanceTransaction } from "@waitron/core";
import { prepareIssueClock, type TrustedReading } from "@waitron/fiscal";
import { requireEconomicWrite } from "./trading-admission.js";
import { requireOrderBillEditor } from "./bill-editing.js";
import { readSaleOperationDescription } from "./sale-operation-description.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { selectOrderInvoice } from "./invoice-selection.js";
import { refuseGoodwillGivenAway } from "./bill-reopen-goodwill.js";
import { mayCoverBill, refuseSourcesNotClosing } from "./bill-reopen-close.js";
import { reopenedChainIds } from "./reopened-bills.js";
import { reopenedOwed } from "./reopened-bill-money.js";
import { hasInvoice } from "./sent-order-open.js";
import { and, eq, sql } from "drizzle-orm";
import {
  receivedBeforeTip,
  refunds as refundRows,
  billPayments,
  openWaiterFloat,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { AppError, centsToDecimal, compareDecimal, decimal, decimalToCents } from "@waitron/shared";
import type { Decimal, Dining, SaleOrigin } from "@waitron/shared";
import { refuseOtherDining } from "./order-dining.js";
import { readPaymentsSettings, recordManualCardPayment } from "@waitron/payments";
import { confirmAllocation, invalid, previewAllocation, ZERO } from "./bill-allocation.js";
import type { AllocationPreview, AllocationRequest, BillFunds } from "./bill-allocation.js";
import { operatorCustomItemConfirmation } from "./custom-item.js";
import { pinnedAt } from "./issue-moment.js";
import {
  enqueueBillCardSlipDrawer,
  enqueueBillPaymentDrawer,
  printerLookup,
} from "./receipt-print.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";
import {
  captureWholePayment,
  refuseBillPaymentInFlight,
  refuseUnavailableInvoiceRequest,
  storeSentReceiptLanguage,
} from "./till-sale.js";
import type { TillSaleResult } from "./till-sale.js";
import { billPaymentFingerprint } from "./bill-payment-fingerprint.js";
import { parseSetMenuWireLines } from "./set-menu-wire-lines.js";
import { paymentInvoiceColumns } from "./bill-payment-invoice.js";
import { refuseUnavailableFullInvoice } from "./working-order-invoice.js";
import { saveHeldOrderIn } from "./working-order-held-write.js";
import { refusePaymentInFlight, refuseRefundInProgress } from "./working-order-edit-state.js";
import { readBillTicket } from "./receipt-version.js";
import { createOpenOrder } from "./working-order-open.js";
import { captureOrderEdit } from "./working-order-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { refuseDiscountsNotHolding } from "./bill-discounts-crystallise.js";
import { assertStillSignedIn } from "./till-session.js";
import { refuseChangedInvoice } from "./merge-invoice.js";
import "./errors.js";
import { CANCELLED } from "./cancelled-bill.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
import type { Logger } from "./logger.js";
import { refuseForDiskStop } from "./disk-full-state.js";
import {
  type HeldMoney,
  paysOff,
  readHeld,
  fundsOf,
  type PaymentRow,
  type RefundRow,
  type BillFigures,
  readBillFigures,
  HOLDING_STATES,
} from "./bill-payment-rows.js";
import { type BillBalance, readBillBalance } from "./bill-balance.js";
import {
  payableFunds,
  settledBillOwing,
  tenderRefundBySubmission,
} from "./settled-bill-payable.js";
import type {
  SettledBill,
  BillPaymentAsk,
  BillPaymentResult,
  BillPaymentRequest,
  BillPaymentDeps,
  CounterPayment,
} from "./bill-payment-types.js";
import {
  issueWhenFullyPaid,
  recordBillDrawerPayment,
  issueAdvanceIfOwed,
} from "./bill-payment-settlement.js";

function settledBill(balance: BillBalance, invoice: TillSaleResult): SettledBill {
  return { outcome: "settled", balance, invoice };
}

function allocationRequestFor(ask: BillPaymentAsk): AllocationRequest {
  const payment =
    ask.method === "cash"
      ? { method: "cash" as const, tendered: decimal(ask.tendered!) }
      : { method: "card" as const, addedTip: decimal(ask.addedTip ?? "0.00") };
  return ask.kind === "contribution"
    ? { kind: "contribution", amount: decimal(ask.amount!), payment }
    : { kind: "share", shareOf: ask.shareOf!, payment };
}

/** An open bill, else `working_order.not_found` or `working_order.not_open`. */
export async function requireOpenBill(tx: Transaction, workingOrderId: string): Promise<void> {
  const [order] = await tx
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order === undefined) {
    throw new AppError("working_order.not_found", { workingOrderId });
  }
  if (order.status !== "open") {
    throw new AppError("working_order.not_open", { workingOrderId });
  }
}

/** Refuses `working_order.not_found` or `working_order.not_open` unless the bill is open, or sent
 * or presented with no invoice issued, or, with `closed`, placed or settled whatever it issued;
 * returns which it found. */
export async function requireRefundableBill(
  tx: Transaction,
  workingOrderId: string,
  { closed = false }: { closed?: boolean } = {},
): Promise<"open" | "placed" | "settled"> {
  const [order] = await tx
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (closed && (order?.status === "placed" || order?.status === "settled")) return order.status;
  if (order?.status === "placed" && !(await hasInvoice(tx, workingOrderId))) return "placed";
  await requireOpenBill(tx, workingOrderId);
  return "open";
}

/** A Counter order closed after its money was taken happened when the last of it was accepted. */
function datedLate({ partyId }: PayableBill): { datedByLatestAcceptance?: true } {
  return partyId === null ? { datedByLatestAcceptance: true } : {};
}

interface PayableBill {
  partyId: string | null;
  status: "open" | "placed" | "settled";
  dining: Dining;
  revision: number;
  receiptLocale: string | null;
  held?: HeldMoney;
  invoiced?: true;
  reopened?: true;
  /** A settled or reopened bill's cents still to pay (frame 8), none or less when it owes nothing:
   * money taken on it is received, never tendered. {@link checkBillPayable} adds a reopened
   * bill's, from its figures. */
  owed?: number;
}

async function requirePayableBill(tx: Transaction, workingOrderId: string): Promise<PayableBill> {
  const [row] = await tx
    .select({
      status: workingOrders.status,
      partyId: workingOrders.partyId,
      dining: workingOrders.dining,
      revision: workingOrders.revision,
      receiptLocale: workingOrders.receiptLocale,
      beforeRestore: workingOrders.beforeRestore,
      cancelled: CANCELLED,
      reopened: reopenedColumn,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (row === undefined) throw new AppError("working_order.not_found", { workingOrderId });
  const { beforeRestore, cancelled, reopened, ...order } = row;
  if (isUnansweredCopy({ beforeRestore, status: order.status }))
    throw new AppError("copied_bill.unanswered", { workingOrderId });
  const owed = order.status === "settled" ? await settledBillOwing(tx, workingOrderId) : undefined;
  if (order.status !== "open" && order.status !== "placed" && owed === undefined)
    throw new AppError("working_order.not_open", { workingOrderId });
  if (cancelled) throw new AppError("bill.nothing_outstanding", { workingOrderId });
  if (order.status === "open") {
    if (!reopened) return { ...order, status: "open" };
    // The database refuses a tender on a reopened bill's sale, so its payment stays received.
    const held = await readHeld(tx, [workingOrderId]);
    return { ...order, status: "open", held, invoiced: true, reopened: true };
  }
  if (owed !== undefined) {
    const held = await readHeld(tx, [workingOrderId]);
    return { ...order, status: "settled", held, invoiced: true, owed };
  }
  if (!(await hasInvoice(tx, workingOrderId))) return { ...order, status: "placed" };
  const held = await readHeld(tx, [workingOrderId]);
  return { ...order, status: "placed", held, invoiced: true };
}

/** Design §3.6: what a payment of the bill would be, writing nothing, through the payment's checks
 * from its trading check to its covering checks, but for the own-receipt check its ask does not
 * carry, in the payment's order. */
export async function previewBillPayment(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  ask: BillPaymentAsk,
  operatorId: string | undefined,
): Promise<AllocationPreview> {
  const pending = diskFullBeforePayment(deps);
  const preRead = pending !== false && (await pending);
  const diskFull = () => preRead || (deps.disk?.noted() ?? false);
  return withTransaction(deps.db, async (tx) => {
    const reading = deps.clock.now();
    await checkTradingFor(tx, deps, cfg, reading);
    const { payable, held, advances, figures } = await checkBillPayable(
      tx,
      workingOrderId,
      { personId: operatorId },
      ask,
    );
    const total = figures.meal;
    const { doc } = await readPaymentsSettings(tx);
    await checkIssuable(
      tx,
      deps,
      cfg,
      workingOrderId,
      { payable, total, reading },
      { diskFull, log: deps.log },
    );
    const funds = payableFunds(workingOrderId, total, held, payable.owed);
    const preview = previewAllocation(funds, allocationRequestFor(ask), {
      tipsEnabled: doc.tipsEnabled,
    });
    // A hand-keyed card is charged before its payment is sent, so this is where it is asked.
    if (paysOff(funds, preview.applied))
      await checkCoveringPayment(tx, deps, cfg, workingOrderId, { payable, advances, figures });
    else if (await mayCoverBill(tx, payable, funds, preview.applied))
      await checkLateCardCompleting(tx, deps, cfg, workingOrderId, advances);
    await checkPayingOffPrintedBill(tx, workingOrderId, payable, funds, preview.applied);
    return preview;
  });
}

/** `total` is the bill's total when the caller has priced its current lines in this transaction
 * already; `now` is {@link readBillBalance}'s, null for a replay, which answers without reading the
 * clock. */
export async function resultOf(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  payment: PaymentRow,
  invoice: TillSaleResult | null,
  now: Date | null,
  total?: Decimal,
): Promise<BillPaymentResult> {
  const balance = await readBillBalance(tx, payment.workingOrderId, { total, now });
  const view = balance.payments.find((candidate) => candidate.id === payment.id)!;
  const ticket =
    invoice ??
    (balance.status === "settled"
      ? await readBillTicket(deps.backend, tx, cfg, payment.workingOrderId)
      : null);
  return {
    outcome: payment.state,
    payment: view,
    balance,
    ...(ticket === null ? {} : { invoice: ticket }),
  };
}

/** What already uses `submissionId` on the bill or a bill reopened from it (design §5.1): one of
 * their payments, or a refund of one of them. */
export async function findSubmission(
  tx: Database | Transaction,
  workingOrderId: string,
  submissionId: string,
): Promise<{ payment: PaymentRow | undefined; refund: RefundRow | undefined }> {
  const bills = reopenedChainIds(workingOrderId);
  const [payment] = await tx
    .select()
    .from(billPayments)
    .where(
      and(
        sql`${billPayments.workingOrderId} in ${bills}`,
        eq(billPayments.submissionId, submissionId),
      ),
    );
  const [found] = await tx
    .select({ refund: refundRows })
    .from(refundRows)
    .innerJoin(billPayments, eq(billPayments.id, refundRows.billPaymentId))
    .where(
      and(
        sql`${billPayments.workingOrderId} in ${bills}`,
        eq(refundRows.submissionId, submissionId),
      ),
    );
  return {
    payment,
    refund: found?.refund ?? (await tenderRefundBySubmission(tx, bills, submissionId)),
  };
}

async function requireReadyForPayment(
  tx: Transaction,
  workingOrderId: string,
  payable: PayableBill,
  operator: { personId: string | undefined },
  req: Pick<BillPaymentRequest, "dining" | "expectedEdit">,
): Promise<void> {
  refuseOtherDining(workingOrderId, payable, req.dining);
  await requireOrderBillEditor(tx, workingOrderId, {
    operatorId: operator.personId,
    expectedEdit: req.expectedEdit,
  });
  await assertBillHasNoUnsent(tx, workingOrderId);
  await refuseRefundInProgress(tx, [workingOrderId]);
}

/** Close a bill with nothing left to pay, in the issuance transaction a money payment uses. A
 * reopened bill closes here only when it comes to 0.00, once `mayCloseReopened` has not refused. */
export async function closeZeroBill(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
  mayCloseReopened?: (tx: Transaction) => Promise<void>,
): Promise<SettledBill> {
  const pending = diskFullBeforePayment(deps);
  const preRead = pending !== false && (await pending);
  return withIssuanceTransaction(
    deps.db,
    async (tx) => {
      await assertStillSignedIn(tx, {
        deviceId: cfg.origin.deviceId,
        sessionId: operator.sessionId,
        personId: operator.personId,
      });
      const earlier = await findSubmission(tx, workingOrderId, req.submissionId);
      if (earlier.payment !== undefined || earlier.refund !== undefined) {
        throw new AppError("submission.id_reused", { submissionId: req.submissionId });
      }
      await refuseChangedInvoice(tx, workingOrderId, req.shownInvoice);
      // A repeat close answers from this balance before any clock check, so it reads no clock.
      const balance = await readBillBalance(tx, workingOrderId, { now: null });
      const reopened = balance.status === "open" && (await isReopenedIn(tx, null, workingOrderId));
      if (reopened) await mayCloseReopened?.(tx);
      else if (balance.status === "open" || balance.status === "placed")
        await refuseBillPaymentInFlight(tx, workingOrderId, balance.status);
      if (
        compareDecimal(balance.total, ZERO) !== 0 &&
        (reopened || compareDecimal(balance.outstanding, ZERO) !== 0)
      )
        throw invalid("amount");
      if (compareDecimal(decimal(req.applied), ZERO) !== 0) throw invalid("applied");
      if (
        compareDecimal(decimal(req.tip), ZERO) !== 0 ||
        compareDecimal(decimal(req.addedTip ?? ZERO), ZERO) !== 0
      ) {
        throw new AppError("bill.tip_not_allowed", { workingOrderId, chargeable: ZERO });
      }
      return closeZeroBillIn(
        tx,
        deps,
        cfg,
        workingOrderId,
        req,
        operator,
        balance,
        preRead || (deps.disk?.noted() ?? false),
      );
    },
    deps.log,
  );
}

/** The answer for a reopened bill its settle close just closed. */
async function closedBySettling(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  now: Date,
): Promise<SettledBill> {
  return settledBill(
    await readBillBalance(tx, workingOrderId, { now }),
    await readBillTicket(deps.backend, tx, cfg, workingOrderId),
  );
}

async function closeZeroBillIn(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string },
  balance: BillBalance,
  diskFull: boolean,
): Promise<SettledBill> {
  if (balance.status === "settled") {
    return settledBill(balance, await readBillTicket(deps.backend, tx, cfg, workingOrderId));
  }

  const payable = await requirePayableBill(tx, workingOrderId);
  await requireReadyForPayment(tx, workingOrderId, payable, operator, req);
  if (diskFull) refuseForDiskStop(deps.log, workingOrderId);
  const reading = deps.clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  await deps.backend.refuseNewIssuance(tx, cfg.nodeId);
  if (!payable.invoiced)
    await storeSentReceiptLanguage(tx, workingOrderId, payable, req.receiptLanguage);
  const { invoice, closedReopened } = await issueWhenFullyPaid(
    tx,
    { ...deps, clock: pinnedAt(deps.clock, reading) },
    cfg,
    workingOrderId,
    operator.personId,
    {
      waitForReceipt: !req.noReceiptRequest,
      closeZero: true,
      guestCount: req.guestCount,
      ...datedLate(payable),
    },
  );
  if (invoice === null) {
    if (closedReopened) return closedBySettling(tx, deps, cfg, workingOrderId, reading.instant);
    throw new AppError("bill.nothing_outstanding", { workingOrderId });
  }
  await captureWholePayment(
    tx,
    deps.attendance,
    workingOrderId,
    operator.personId,
    reading.instant,
  );
  return settledBill(await readBillBalance(tx, workingOrderId, { now: reading.instant }), invoice);
}

async function saveCounterBasket(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operatorId: string,
  basket: CounterPayment,
  status: typeof workingOrders.$inferSelect.status | undefined,
): Promise<void> {
  refuseUnavailableInvoiceRequest(basket.invoiceType, basket.recipient);
  const lines = parseSetMenuWireLines(basket.lines);
  const zoneConfirmation = {
    zoneId: basket.closedZoneId,
    closedOrder: basket.closedOrder,
    personId: operatorId,
  };
  const customItemConfirmation =
    basket.customItemConfirmation ?? operatorCustomItemConfirmation(operatorId);
  if (status !== undefined) {
    if (status !== "open") throw new AppError("working_order.not_open", { workingOrderId });
    await refusePaymentInFlight(tx, [workingOrderId]);
    await refuseUnavailableFullInvoice(tx, workingOrderId);
    if (basket.revision !== undefined) {
      const attendance =
        deps.attendance === undefined
          ? undefined
          : { recorder: deps.attendance, clock: deps.clock };
      const saved = await saveHeldOrderIn(
        tx,
        cfg,
        workingOrderId,
        {
          ...basket,
          lines,
          zoneConfirmation,
          revision: basket.revision,
          expectedEdit: req.expectedEdit,
          dining: req.dining,
          operatorId,
          customItemConfirmation,
        },
        attendance,
      );
      if (saved.changed)
        await captureOrderEdit(
          tx,
          attendance,
          workingOrderId,
          operatorId,
          saved.revision,
          "save",
          saved.at,
        );
    }
    return;
  }
  if (basket.revision !== undefined)
    throw new AppError("working_order.not_open", { workingOrderId });
  if (lines.length === 0) throw new AppError("sale.empty_basket", {});
  await createOpenOrder(tx, cfg, workingOrderId, lines, null, {
    kitchenNote: basket.kitchenNote,
    zoneId: basket.zoneId,
    creditedTo: operatorId,
    invalidMakeAt: "ignore",
    lateSend: basket.lateSend,
    zoneConfirmation,
    dining: req.dining,
    customItemConfirmation,
  });
}

/**
 * The shared checks of a bill payment and its preview come in four steps, because the payment
 * runs its own steps between them and each refusal keeps its precedence: the counter basket is
 * saved after the first, a counter basket's bill already paid or costing nothing is closed after the
 * second, and the allocation comes between the third and the fourth. This first
 * step refuses while trading is stopped, at `reading`.
 */
export async function checkTradingFor(
  tx: Transaction,
  deps: Pick<BillPaymentDeps, "admission" | "backend">,
  cfg: TradingContext,
  reading: TrustedReading,
): Promise<void> {
  deps.admission.require();
  if (!Number.isFinite(reading.instant.getTime()))
    throw new AppError("venue.time_zone_conversion_failed", { reason: "invalid_instant" });
  await deps.backend.refuseUntilRecordable(tx, reading);
  await deps.backend.refuseNewIssuance(tx, cfg.nodeId);
}

/** The second step of {@link checkTradingFor}'s four: the bill is payable now, and its figures. */
export async function checkBillPayable(
  tx: Transaction,
  workingOrderId: string,
  operator: { personId: string | undefined },
  req: Pick<BillPaymentRequest, "dining" | "expectedEdit">,
): Promise<{ payable: PayableBill; figures: BillFigures } & HeldMoney> {
  const payable = await requirePayableBill(tx, workingOrderId);
  await requireReadyForPayment(tx, workingOrderId, payable, operator, req);
  const { held, advances } = payable.held ?? (await readHeld(tx, [workingOrderId]));
  const figures = await readBillFigures(tx, workingOrderId, advances);
  if (payable.reopened) payable.owed = (await reopenedOwed(tx, workingOrderId, figures.due)) ?? 0;
  return { payable, held, advances, figures };
}

/** The third step of {@link checkTradingFor}'s four: the time check, the full-disk stop, and, for a
 * bill with no invoice yet, the invoice the payment would issue and its department's operation
 * description. */
export async function checkIssuable(
  tx: Transaction,
  deps: Pick<BillPaymentDeps, "backend">,
  cfg: TradingContext,
  workingOrderId: string,
  bill: { payable: { invoiced?: true }; total: Decimal; reading: TrustedReading },
  refusals: { diskFull: () => boolean; log?: Logger },
): Promise<void> {
  deps.backend.assertRecordableAt(bill.reading);
  if (refusals.diskFull()) refuseForDiskStop(refusals.log, workingOrderId);
  if (!bill.payable.invoiced) {
    await selectOrderInvoice(tx, deps.backend, cfg, workingOrderId, bill.total);
    await readSaleOperationDescription(tx, cfg, { kind: "order", orderId: workingOrderId });
  }
}

/** The fourth step of {@link checkTradingFor}'s four, for a payment that pays the bill off: what
 * issuing its invoice, or closing it when it is reopened, would refuse over its discounts, over the
 * dishes give-backs were made on, or over a reopened bill its dishes came from
 * ({@link refuseSourcesNotClosing}). Nothing of a bill whose invoice stands. */
export async function checkCoveringPayment(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext & { origin: SaleOrigin },
  workingOrderId: string,
  bill: {
    payable: Pick<PayableBill, "invoiced" | "reopened">;
    advances: HeldMoney["advances"];
    figures: BillFigures;
  },
): Promise<void> {
  const { payable, advances, figures } = bill;
  if (payable.invoiced && !payable.reopened) return;
  if (!payable.reopened && advances.credits.has(workingOrderId))
    await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
  await refuseDiscountsNotHolding(tx, workingOrderId, figures.discounts);
  await refuseSourcesNotClosing(tx, deps, cfg, workingOrderId);
  if (payable.reopened) await refuseGoodwillGivenAway(tx, deps, cfg, workingOrderId);
}

/** Refuses `advance.correction_open` for a payment that would pay off a printed bill. Asked by the
 * till's check before any payment, cash included, and before a card reader is started. Money
 * already taken is refused by the bill's settling, or recorded. */
async function checkPayingOffPrintedBill(
  tx: Transaction,
  workingOrderId: string,
  payable: PayableBill,
  funds: BillFunds,
  applied: Decimal,
): Promise<void> {
  if (payable.invoiced && payable.status === "placed" && paysOff(funds, applied))
    await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
}

/** {@link checkCoveringPayment} for a payment that covers the bill only with replaced cards charged
 * late, without its discount checks: a late card writes discounts as they stood. */
async function checkLateCardCompleting(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext & { origin: SaleOrigin },
  workingOrderId: string,
  advances: HeldMoney["advances"],
): Promise<void> {
  if (advances.credits.has(workingOrderId))
    await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
  await refuseSourcesNotClosing(tx, deps, cfg, workingOrderId, false);
}

/**
 * The start every payment of a bill shares, in the caller's transaction: the operator must still
 * be signed in on the requesting device ({@link assertStillSignedIn}); a retry finds its first row;
 * otherwise the bill must be payable (`requirePayableBill`) with no payment of the whole order in
 * flight, the allocation must be the one the operator saw (design §3.6), and the payment is
 * inserted in `state`. A new payment answers the bill's total too, which the insert leaves as it
 * was.
 *
 * Keyed by `submissionId` within the bill (design §5.1): a matched retry returns the first row
 * without changing it here. A different fingerprint or an id already used for a refund is
 * `submission.id_reused`.
 */
export async function beginBillPayment(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
  state: "received" | "pending",
  read: TillSaleDeps["clock"]["now"],
  refusals: { diskFull: () => boolean; log?: Logger },
  attendance?: AttendanceRecorder,
  basket?: CounterPayment,
  printOverride?: string,
): Promise<
  | { replay: PaymentRow }
  | { payment: PaymentRow; figures: BillFigures; reading: TrustedReading }
  | { settled: SettledBill }
> {
  // Before the replay lookup: a retry the route would now refuse is refused too.
  await assertStillSignedIn(tx, {
    deviceId: cfg.origin.deviceId,
    sessionId: operator.sessionId,
    personId: operator.personId,
  });
  const print = printOverride ?? billPaymentFingerprint(req, basket);
  const earlier = await findSubmission(tx, workingOrderId, req.submissionId);
  if (earlier.payment !== undefined) {
    if (earlier.payment.fingerprint !== print) {
      throw new AppError("submission.id_reused", { submissionId: req.submissionId });
    }
    return { replay: earlier.payment };
  }
  if (earlier.refund !== undefined) {
    throw new AppError("submission.id_reused", { submissionId: req.submissionId });
  }
  if (req.entry === "reader") await refuseClosedCharge(tx, workingOrderId, req.submissionId);
  if (req.invoiceEmailUnreadable !== undefined) throw req.invoiceEmailUnreadable.error;
  let counterStatus: typeof workingOrders.$inferSelect.status | undefined;
  if (basket !== undefined) {
    const [order] = await tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId));
    counterStatus = order?.status;
    if (counterStatus === "settled") {
      if (basket.revision !== undefined)
        throw new AppError("working_order.not_open", { workingOrderId });
      return {
        settled: settledBill(
          await readBillBalance(tx, workingOrderId, { now: null }),
          await readBillTicket(deps.backend, tx, cfg, workingOrderId),
        ),
      };
    }
  }
  const reading = read();
  await checkTradingFor(tx, deps, cfg, reading);

  if (basket !== undefined) {
    if (refusals.diskFull()) refuseForDiskStop(refusals.log, workingOrderId);
    await requireEconomicWrite(tx, cfg, deps.admission);
    await saveCounterBasket(
      tx,
      deps,
      cfg,
      workingOrderId,
      req,
      operator.personId,
      basket,
      counterStatus,
    );
  }
  await refuseChangedInvoice(tx, workingOrderId, req.shownInvoice);
  const { payable, held, advances, figures } = await checkBillPayable(
    tx,
    workingOrderId,
    operator,
    req,
  );
  const total = figures.meal;
  if (basket !== undefined && held.some(({ row }) => HOLDING_STATES.includes(row.state))) {
    if (
      basket.revision !== undefined &&
      (payable.owed === undefined
        ? compareDecimal(fundsOf(workingOrderId, total, held).received, total) === 0
        : payable.owed === 0)
    ) {
      const { invoice, closedReopened } = await issueWhenFullyPaid(
        tx,
        { ...deps, clock: pinnedAt(deps.clock, reading) },
        cfg,
        workingOrderId,
        operator.personId,
        {
          waitForReceipt: !req.noReceiptRequest,
          figures,
          guestCount: req.guestCount,
          ...datedLate(payable),
        },
      );
      if (invoice !== null) {
        return {
          settled: settledBill(
            await readBillBalance(tx, workingOrderId, { total, now: reading.instant }),
            invoice,
          ),
        };
      }
      if (closedReopened)
        return {
          settled: await closedBySettling(tx, deps, cfg, workingOrderId, reading.instant),
        };
    }
    throw new AppError("bill.payments_received", { workingOrderId });
  }
  if (basket !== undefined && compareDecimal(total, ZERO) === 0) {
    if (compareDecimal(decimal(req.addedTip ?? ZERO), ZERO) > 0 && req.entry !== "reader")
      throw new AppError("bill.tip_not_allowed", { workingOrderId, chargeable: ZERO });
    return {
      settled: await closeZeroBillIn(
        tx,
        { ...deps, clock: pinnedAt(deps.clock, reading) },
        cfg,
        workingOrderId,
        req,
        operator,
        await readBillBalance(tx, workingOrderId, { total, now: reading.instant }),
        refusals.diskFull(),
      ),
    };
  }
  const { tipsEnabled } = (await readPaymentsSettings(tx)).doc;
  const addedTip =
    basket !== undefined && req.entry === "reader" && !tipsEnabled ? ZERO : req.addedTip;
  await checkIssuable(tx, deps, cfg, workingOrderId, { payable, total, reading }, refusals);
  const funds = payableFunds(workingOrderId, total, held, payable.owed);
  const allocation = confirmAllocation(
    funds,
    allocationRequestFor({ ...req, addedTip }),
    { tipsEnabled },
    {
      applied: basket === undefined ? decimal(req.applied) : total,
      tip: decimal(basket === undefined ? req.tip : (addedTip ?? ZERO)),
    },
  );
  const covers = paysOff(funds, allocation.applied);
  // Refused before any card is charged: the payment would issue the bill's invoice, or close it when
  // reopened. On a bill with no invoice, also when it would only do so with a replaced card charged
  // late.
  if (covers)
    await checkCoveringPayment(tx, deps, cfg, workingOrderId, { payable, advances, figures });
  else if (await mayCoverBill(tx, payable, funds, allocation.applied))
    await checkLateCardCompleting(tx, deps, cfg, workingOrderId, advances);
  if (state === "pending")
    await checkPayingOffPrintedBill(tx, workingOrderId, payable, funds, allocation.applied);
  // Checked even when it covers the bill: money pending on another reader may yet be declined.
  const ownInvoice =
    req.ownReceipt === true
      ? await paymentInvoiceColumns(
          tx,
          deps.backend,
          cfg,
          workingOrderId,
          req,
          operator.personId,
          allocation.applied,
        )
      : {};
  // A reserved card may finish on recovery, so save the language once the bill is covered.
  if (req.receiptLanguage !== undefined && covers && !payable.invoiced)
    await storeSentReceiptLanguage(tx, workingOrderId, payable, req.receiptLanguage);

  await requireEconomicWrite(tx, cfg, deps.admission);
  if (state === "pending") await prepareIssueClock(tx, cfg, pinnedAt(deps.clock, reading));
  const float = req.method === "cash" ? await openWaiterFloat(tx, operator.personId) : undefined;
  const [payment] = await tx
    .insert(billPayments)
    .values({
      workingOrderId,
      submissionId: req.submissionId,
      fingerprint: print,
      kind: req.kind,
      shareOf: req.kind === "share" ? req.shareOf! : null,
      method: req.method,
      applied: decimalToCents(allocation.applied),
      tip: decimalToCents(allocation.tip),
      tendered: req.method === "cash" ? decimalToCents(decimal(req.tendered!)) : null,
      ownReceipt: req.ownReceipt === true,
      ...ownInvoice,
      state,
      requestedBy: operator.personId,
      waiterFloatId: float?.id,
      source: cfg.origin.source,
      deviceId: cfg.origin.deviceId,
      receivedAt: state === "received" ? reading.instant.toISOString() : null,
    })
    .returning();
  await captureBillPaymentAttendance(tx, payment!, attendance, {
    at: reading.instant.toISOString(),
  });
  return { payment: payment!, figures, reading };
}

async function captureBillPaymentAttendance(
  tx: Transaction,
  payment: PaymentRow,
  attendance: AttendanceRecorder | undefined,
  requested: { at: string },
): Promise<void> {
  if (attendance === undefined) return;
  await attendance(tx, {
    source: "bill-payment",
    key: payment.id,
    personId: paymentStaffId(payment),
    kind: "payment",
    at: requested.at,
    offsetMinutes: 0,
    outcome: "qualified",
  });
}

/**
 * Take a cash or hand-keyed card payment against a bill `requirePayableBill` admits, in one
 * transaction: it is received at once, and when it leaves the bill fully paid the same transaction
 * issues the invoice.
 */
export async function takeBillPayment(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
  basket: CounterPayment | undefined,
): Promise<BillPaymentResult | SettledBill>;
export async function takeBillPayment(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
): Promise<BillPaymentResult>;
export async function takeBillPayment(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
  basket?: CounterPayment,
): Promise<BillPaymentResult | SettledBill> {
  const pending = diskFullBeforePayment(deps);
  const preRead = pending !== false && (await pending);
  return withIssuanceTransaction(
    deps.db,
    (tx) =>
      takeBillPaymentWithin(tx, deps, cfg, workingOrderId, req, operator, { preRead, basket }),
    deps.log,
  );
}

/**
 * The full-disk refusal a payment reads before it opens its transaction, asked of the disk only
 * while `since()` names a refusal. Otherwise it is `false` with no promise, so a caller that awaits
 * only a promise enters the write queue in its own turn.
 */
export function diskFullBeforePayment(
  deps: Pick<BillPaymentDeps, "disk">,
): false | Promise<boolean> {
  return deps.disk !== undefined && deps.disk.since() !== null && deps.disk.full();
}

/** What {@link takeBillPaymentIn} may be told besides the request. */
export interface TakeBillPaymentOptions {
  /** The full-disk refusal {@link takeBillPayment} reads before it opens its transaction. */
  preRead?: boolean;
  /** The retry fingerprint to store and compare in place of the request's own. */
  print?: string;
  /** Takes the payment's one clock reading, for a caller that answers beside it on the same one. */
  read?: () => TrustedReading;
  /** When the meal of the bill's items had ended by, for an invoice issued later. */
  mealEndedBy?: string;
}

/** {@link takeBillPayment} of a bill with no counter basket, in the caller's issuance transaction. */
export async function takeBillPaymentIn(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
  options: TakeBillPaymentOptions = {},
): Promise<BillPaymentResult> {
  return (await takeBillPaymentWithin(
    tx,
    deps,
    cfg,
    workingOrderId,
    req,
    operator,
    options,
  )) as BillPaymentResult;
}

async function takeBillPaymentWithin(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  req: BillPaymentRequest,
  operator: { personId: string; sessionId: string },
  {
    preRead = false,
    print,
    basket,
    read = () => deps.clock.now(),
    mealEndedBy,
  }: TakeBillPaymentOptions & { basket?: CounterPayment },
): Promise<BillPaymentResult | SettledBill> {
  const begun = await beginBillPayment(
    tx,
    deps,
    cfg,
    workingOrderId,
    req,
    operator,
    "received",
    read,
    { diskFull: () => preRead || (deps.disk?.noted() ?? false), log: deps.log },
    deps.attendance,
    basket,
    print,
  );
  if ("settled" in begun) return begun.settled;
  if ("replay" in begun) return resultOf(tx, deps, cfg, begun.replay, null, null);
  const { payment, reading } = begun;
  const receivedAt = new Date(payment.receivedAt!);
  const printers = printerLookup(tx, cfg.origin);
  const outside =
    req.otherCardMachineId === undefined
      ? outsideCardDetails(req)
      : await resolveOtherCardMachine(tx, req.otherCardMachineId, deps.paymentsEnabled);
  if (req.method === "card") {
    await recordManualCardPayment(tx, {
      origin: cfg.origin,
      workingOrderId,
      nodeId: cfg.nodeId,
      amount: centsToDecimal(receivedBeforeTip(payment) + payment.tip),
      settledAt: receivedAt,
      externalRef: req.externalRef,
      ...outside,
      billPaymentId: payment.id,
      requestedBy: operator.personId,
    });
    await enqueueBillCardSlipDrawer(tx, cfg, payment.id, operator.personId, printers);
  } else if (payment.waiterFloatId === null) {
    await enqueueBillPaymentDrawer(tx, cfg, payment.id, operator.personId, printers);
  }
  await recordBillDrawerPayment(tx, cfg, payment, printers);
  const paidAt = { ...deps, clock: pinnedAt(deps.clock, reading) };
  const { invoice, figures } = await issueWhenFullyPaid(
    tx,
    paidAt,
    cfg,
    workingOrderId,
    operator.personId,
    {
      waitForReceipt: !req.noReceiptRequest,
      figures: begun.figures,
      printers,
      guestCount: req.guestCount,
      received: payment.receivedAt!,
      ...(mealEndedBy === undefined ? {} : { mealEndedBy }),
    },
  );
  // An invoice issued or settled is answered, so with none `figures` still stand.
  if (invoice === null) await issueAdvanceIfOwed(tx, paidAt, cfg, payment, printers, figures);
  return resultOf(tx, deps, cfg, payment, invoice, reading.instant, figures?.meal);
}
