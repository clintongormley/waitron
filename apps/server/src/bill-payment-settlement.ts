import { hasBookingPayment } from "./bill-payment-method.js";
import { reconcileOldReceipt } from "./copied-bill-return.js";
import {
  completePaidGuestOrder,
  preparePaidGuestOrder,
  holdGuestCharge,
} from "./guest-pay-first-settlement.js";
import { settleEmptyBill } from "./settle-empty-bill.js";
import {
  completeCustomerPayment,
  requireTillSettlement,
  deliverCustomerReceipt,
  type CustomerPaymentConfig,
} from "./bill-payment-customer.js";
import { recordSale, settleSale } from "@waitron/core";
import {
  receivedBeforeTip,
  type Transaction,
  workingOrders,
  appendDrawerEntry,
  billPayments,
} from "@waitron/db";
import { findPaymentByBillPayment } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import {
  AppError,
  subtractDecimal,
  compareDecimal,
  type Decimal,
  addDecimal,
  centsToDecimal,
  workingOrderId as brandWorkingOrderId,
  decimal,
  sumDecimals,
  decimalToCents,
  isAppError,
  diskFullIn,
} from "@waitron/shared";
import { eq, and, sql } from "drizzle-orm";
import type { AdvanceCredit } from "./advance-deduction.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { issueAdvance, advanceWithOpenCorrection } from "./bill-advances.js";
import { ZERO } from "./bill-allocation.js";
import { type Attestation, attestationColumns } from "./payment-attestation.js";
import { crystalliseBillDiscounts } from "./bill-discounts-crystallise.js";
import {
  settlingPayments,
  partPaymentTenders,
  type PaymentMoney,
  type PaymentRow,
  type BillFigures,
  readHeld,
  readBillFigures,
  fundsOf,
  readPaymentsAndRefunds,
  advancesPaidBy,
  moneyOf,
  receivedHoldsMoney,
  linkCardBillPayments,
  readPaymentRows,
  billPaymentTotal,
} from "./bill-payment-rows.js";
import type { BillPaymentDeps } from "./bill-payment-types.js";
import { reopenedColumn } from "./reopened-party-guard.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import { billHasUnsent } from "./bill-unsent.js";
import { CANCELLED, endCancelledBill, isCancelled } from "./cancelled-bill.js";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import {
  ORDER_INVOICE_CHOICE,
  selectOrderInvoice,
  type OrderInvoiceChoice,
} from "./invoice-selection.js";
import { storePrepayMadeHere } from "./made-here.js";
import { VENUE_SERVICE } from "./modules.js";
import { linkSaleDishes } from "./order-portions.js";
import { bumpPartyRevision } from "./parties.js";
import { receiptLines } from "./receipt-adjustments.js";
import { type GuestCountChoice, saleReceiptFacts } from "./receipt-guests.js";
import { readReceiptIssuer } from "./receipt-issuer.js";
import { readReceiptOrder } from "./receipt-order.js";
import { readBillTenderLines } from "./receipt-payments.js";
import { readReceiptPresentation } from "./receipt-presentation.js";
import {
  type PrinterLookup,
  refreshWaitingOriginals,
  enqueueSaleReceipt,
  resolveDrawerAssignment,
  printerLookup,
} from "./receipt-print.js";
import { recordUndeliveredUnlessPrintable } from "./receipt-undelivered.js";
import { paymentStaffId, storedDeviceOrigin } from "./request-config.js";
import { latestAcceptance, earlier, reportedAt } from "./sale-day.js";
import { readSaleOperationDescription } from "./sale-operation-description.js";
import { hasInvoice, withSentOrderOpen } from "./sent-order-open.js";
import {
  hasStoredLines,
  priceStoredOrderForIssuance,
  readInvoiceNumber,
  toVatBreakdown,
} from "./stored-order-lines.js";
import {
  type TillSaleResult,
  settleIssuedOrder,
  recordTableSettlement,
  readSettledTicket,
  fireDishesAtPayment,
  releasePaidTableRound,
  readTenderBlock,
  receiptQr,
} from "./till-sale.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { bumpRevision } from "./working-order-edit-state.js";
import { priceOrderInvoice, filedLines } from "./working-order-invoice.js";
import { moveOrderLines } from "./working-order-transfer.js";
import { readBillTicket, wasReopened } from "./receipt-version.js";
import { settleReopenedBill } from "./reopened-bill-settle.js";
import { closeReopenedSourcesFirst } from "./bill-reopen-close.js";
import "./errors.js";

export async function latestHeldAcceptance(
  tx: Transaction,
  billId: string,
): Promise<string | undefined> {
  return latestAcceptance(
    tx,
    settlingPayments(await readHeld(tx, [billId])).map(({ row }) => row),
  );
}
// Use write order, not clock order. No invoice may intervene after reading the figures.
// A refused advance rolls the payment back with it.
export async function issueAdvanceIfOwed(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  payment: PaymentRow,
  printers: PrinterLookup,
  figures: BillFigures | undefined,
): Promise<void> {
  if (!payment.ownReceipt || payment.state !== "received" || figures?.issued !== undefined) return;
  const workingOrderId = payment.workingOrderId;
  // Read again: `payment` was written after any figures the caller read.
  const { held, advances } = await readHeld(tx, [workingOrderId], figures?.advances);
  const bill = figures ?? (await readBillFigures(tx, workingOrderId, advances));
  if (bill.issued !== undefined || advances.payments.has(payment.id)) return;
  const receivedByThen = await receivedBefore(tx, payment);
  const { received } = fundsOf(
    workingOrderId,
    ZERO,
    held.filter(({ row }) => row.id === payment.id || receivedByThen(row)),
  );
  const left = subtractDecimal(bill.meal, received);
  if (compareDecimal(left, ZERO) <= 0) return;
  // Not a refusal: money already charged is still stored, and given back later.
  if (await isCancelled(tx, workingOrderId)) return;
  await issueAdvance(tx, deps, { ...cfg, printers }, payment);
}
// A reader payment can arrive after its row was written. Compare the highest rowid
// at receipt in that case, and the payment's own rowid for immediate payments.
async function receivedBefore(
  tx: Transaction,
  payment: PaymentRow,
): Promise<(row: PaymentRow) => boolean> {
  const rows = await tx
    .select({ id: billPayments.id, written: sql<number>`${billPayments}.rowid` })
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, payment.workingOrderId));
  const written = new Map(rows.map(({ id, written }) => [id, written]));
  const own = written.get(payment.id)!;
  return (row) => row.state === "received" && (row.receivedAfterRow ?? written.get(row.id)!) < own;
}
type IssueOptions = {
  // The room can stop requiring payment while the guest is at the card provider.
  payFirstCheckout?: boolean;
  waitForReceipt?: boolean;
  moneyMoved?: boolean;
  /** A card payment taken before a switch or restore was received here, so its money has moved:
   * a copied bill still awaiting staff's answer is issued all the same. Passed only where that
   * payment is received: on its own bill, and on the bill Pay for items held for it. */
  paymentUnderWay?: true;
  /** Nobody is there to answer for a discount that no longer holds, or the money has already gone
   * back in a refund, so it is written as it stands (plan A1621 D6). `moneyMoved` implies it, and
   * also files a product taken off sale. */
  unattended?: true;
  closeZero?: boolean | "pressed";
  manualClose?: { refused?: AppError };
  keptAt?: string;
  refundCompletedAt?: string;
  /** When a payment on the bill was received, by a caller that has just received it: on a settled
   * bill, its party's bill request is then cleared once nothing of the family is left to pay. */
  received?: string;
  /** The bill's figures from earlier in this transaction, with no sale or advance issued or
   * corrected, and none of its lines or held discounts written, since. */
  figures?: BillFigures;
  printers?: PrinterLookup;
  guestCount?: GuestCountChoice;
  datedByLatestAcceptance?: true;
  /** When the meal had ended by, for an invoice issued later: the earlier of it and, with
   * `datedByLatestAcceptance`, the latest acceptance is when the meal ended. */
  mealEndedBy?: string;
};
interface IssueOutcome {
  invoice: TillSaleResult | null;
  figures?: BillFigures;
  /** The bill was reopened and its settle close ({@link settleReopenedBill}) closed it, so
   * there is no invoice to answer. */
  closedReopened?: true;
  closedEmpty?: true;
}
export async function issueWhenFullyPaid(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig | CustomerPaymentConfig,
  workingOrderId: string,
  operatorId: string | undefined,
  options: IssueOptions,
): Promise<IssueOutcome> {
  const done = await issueOrSettleWhenFullyPaid(tx, deps, cfg, workingOrderId, operatorId, options);
  await refreshWaitingOriginals(deps.backend, tx, cfg, workingOrderId, {
    justSettled: done.invoice !== null,
  });
  return done;
}
interface ReadyBill {
  order: OrderInvoiceChoice & Pick<typeof workingOrders.$inferSelect, "status" | "partyId">;
  received: PaymentRow[];
  advancePayments: Set<string>;
  credits: AdvanceCredit[];
  crediting: boolean;
  ownReceived: PaymentRow[];
  held: PaymentMoney[];
  figures: BillFigures;
  /** Cancelled, owing nothing, with the last of its money given back: it ends, and issues nothing. */
  cancelled: boolean;
  empty: boolean;
}

export async function readyToIssue(
  tx: Transaction,
  workingOrderId: string,
  options: IssueOptions,
  phone: boolean,
  guestWithoutNewPayment: boolean,
): Promise<{ ready: ReadyBill } | { outcome: IssueOutcome; settled?: true; reopened?: true }> {
  const notYet = { outcome: { invoice: null, figures: options.figures } };
  const [order] = await tx
    .select({
      status: workingOrders.status,
      partyId: workingOrders.partyId,
      beforeRestore: workingOrders.beforeRestore,
      cancelled: CANCELLED,
      reopened: reopenedColumn,
      ...ORDER_INVOICE_CHOICE,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (order?.status === "settled") return { ...notYet, settled: true };
  if (order?.status !== "open" && order?.status !== "placed") return notYet;
  // A copied bill waits for staff's answer (answerCopiedBill).
  if (order.beforeRestore && options.paymentUnderWay !== true) return notYet;
  const { rows, refunds, advanced } = await readPaymentsAndRefunds(tx, workingOrderId);
  const received = rows.filter((row) => row.state === "received");
  const adjusted = options.keptAt !== undefined || options.refundCompletedAt !== undefined;
  if (adjusted && !order.cancelled && !options.closeZero && !hasBookingPayment(received))
    return notYet;
  if (order.status === "open" && order.reopened) return { ...notYet, reopened: true };
  // The rest's invoice is settled by the payments that paid no advance; each advance's money is on
  // its own ticket, and the invoice takes the advance's credit off instead.
  const advances =
    options.figures?.advances ?? (await advancesPaidBy(tx, [workingOrderId], advanced));
  const advancePayments = new Set(advances.payments.keys());
  const credits = advances.credits.get(workingOrderId) ?? [];
  // An advance given back in full through Correct invoice pays nothing of the bill.
  const crediting = credits.some((credit) => compareDecimal(credit.gross, ZERO) > 0);
  const ownReceived = received.filter((row) => !advancePayments.has(row.id));
  if (ownReceived.length === 0 && !crediting && !options.closeZero) return notYet;
  if (rows.some((row) => row.state === "pending" && row.readerChoice !== "replace")) {
    if (!phone) return notYet;
    return {
      outcome: { invoice: null, figures: await readBillFigures(tx, workingOrderId, advances) },
    };
  }
  // A card refund still pending leaves the bill's received money unknown.
  if (refunds.some((refund) => refund.state === "pending")) return notYet;
  // An issued receipt already fixes the dishes and total covered by a completed refund.
  if (
    options.moneyMoved !== true &&
    (await billHasUnsent(tx, workingOrderId, order)) &&
    (options.refundCompletedAt === undefined || !(await hasInvoice(tx, workingOrderId)))
  )
    return notYet;
  const held = moneyOf(rows, refunds, advances.payments).filter(
    ({ row }) => !advancePayments.has(row.id),
  );
  const figures = options.figures ?? (await readBillFigures(tx, workingOrderId, advances));
  const { issued, due } = figures;
  const zero = compareDecimal(due, ZERO) === 0;
  const advancesPaidAll = zero && issued === undefined && crediting;
  const issuedAfterRefund = issued !== undefined && options.refundCompletedAt !== undefined;
  const cancelled = zero && order.cancelled;
  const unpaid = { outcome: { invoice: null, figures } };
  if (order.cancelled && !zero) return unpaid;
  const empty =
    zero &&
    !issued &&
    !crediting &&
    (adjusted || (options.closeZero === "pressed" && ownReceived.length > 0)) &&
    !(await hasStoredLines(tx, workingOrderId));
  if (zero && options.keptAt === undefined) {
    const closing = options.closeZero || advancesPaidAll || issuedAfterRefund || cancelled;
    if (!closing && !empty) return unpaid;
    const allowTips = !cancelled && (options.closeZero === "pressed" || issuedAfterRefund);
    if (!allowTips && held.some(receivedHoldsMoney)) return unpaid;
  }
  if (compareDecimal(fundsOf(workingOrderId, due, held).received, due) !== 0) return unpaid;
  // An advance's open correction could still file a corrective the invoice would not take off.
  // Money already moved cannot be refused: the invoice waits, and closing or discarding that
  // correction issues it if the bill is still paid off (`issueAdvanceBill` in invoice-corrections.ts).
  const correcting =
    credits.length === 0 ? undefined : await advanceWithOpenCorrection(tx, workingOrderId);
  if (correcting !== undefined) {
    if (options.moneyMoved === true || guestWithoutNewPayment) return unpaid;
    throw new AppError("advance.correction_open", { workingOrderId, ...correcting });
  }
  return {
    ready: {
      order,
      received,
      advancePayments,
      credits,
      crediting,
      ownReceived,
      held,
      figures,
      cancelled,
      empty,
    },
  };
}

export { partPaymentTenders, settlingPayments };
export { settleEmptyBill } from "./settle-empty-bill.js";

/** {@link issueIfFullyPaid}, answering also the bill's figures when it knows them.
 * `datedByLatestAcceptance` is for a bill completed after its payments were taken: the meal ended by the moment the last of those still holding
 * money was accepted, or by `mealEndedBy` if earlier. */
async function issueOrSettleWhenFullyPaid(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig | CustomerPaymentConfig,
  workingOrderId: string,
  operatorId: string | undefined,
  options: IssueOptions,
): Promise<IssueOutcome> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const phone =
    "customerPayment" in cfg &&
    cfg.customerPayment !== null &&
    cfg.customerPayment.phoneId !== null;
  const guestWithoutNewPayment = "customerPayment" in cfg && cfg.customerPayment === null;
  const found = await readyToIssue(tx, workingOrderId, options, phone, guestWithoutNewPayment);
  if (phone) {
    const bill = "ready" in found ? found.ready : found.outcome;
    if (
      bill.figures !== undefined &&
      bill.figures.issued === undefined &&
      (!("ready" in found) || (await billHasUnsent(tx, workingOrderId, found.ready.order)))
    ) {
      if (cfg.customerPayment?.ownReceipt) await issueAdvance(tx, deps, cfg, cfg.customerPayment);
      return { invoice: null, figures: bill.figures };
    }
  }
  if (!("ready" in found)) {
    if (guestWithoutNewPayment) return found.outcome;
    requireTillSettlement(workingOrderId, cfg);
    if ("reopened" in found)
      return settleReopenedBill(tx, deps, cfg, workingOrderId, operatorId, options);
    if (found.settled && options.received !== undefined)
      await clearBillRequestIfPaid(tx, workingOrderId, deps.log, {
        at: options.received,
        paid: true,
      });
    return found.outcome;
  }
  const { order, received, advancePayments, credits, crediting, ownReceived, held, figures } =
    found.ready;
  const { issued } = figures;
  const zero = compareDecimal(figures.due, ZERO) === 0;
  const holding = held.filter(receivedHoldsMoney);
  const paid = crediting || holding.some(({ netApplied }) => compareDecimal(netApplied, ZERO) > 0);
  const tendersOfBill = partPaymentTenders({ held, advances: figures.advances });

  const lastReceipt = ownReceived
    .map((row) => row.receivedAt!)
    .reduce<string | undefined>(
      (latest, at) => (latest === undefined || at > latest ? at : latest),
      undefined,
    );
  if (found.ready.cancelled) {
    requireTillSettlement(workingOrderId, cfg);
    if (issued !== undefined) {
      await settleSale(tx, { saleId: issued.saleId, tenders: [] });
      await linkCardBillPayments(tx, received, issued.saleId, advancePayments);
    }
    await endCancelledBill(tx, cfg, { billId: workingOrderId, partyId: order.partyId }, deps.log);
    return { invoice: null, figures };
  }
  if (issued !== undefined) {
    if (
      "customerPayment" in cfg &&
      (!phone ||
        order.status !== "placed" ||
        cfg.customerPayment?.receiptEmail !== null ||
        cfg.customerPayment.ownReceipt ||
        (await wasReopened(tx, workingOrderId)))
    )
      requireTillSettlement(workingOrderId, cfg);
    const settledAt =
      options.refundCompletedAt !== undefined
        ? new Date(options.refundCompletedAt)
        : zero
          ? deps.clock.now().instant
          : new Date(lastReceipt!);
    const context = await VENUE_SERVICE.findOrderContext(tx, workingOrderId);
    if (options.payFirstCheckout || context?.tablePayFirst === true) {
      const notSent = await releasePaidTableRound(tx, cfg, workingOrderId);
      await completePaidGuestOrder(tx, workingOrderId, notSent ? null : settledAt.toISOString());
      await storePrepayMadeHere(tx, workingOrderId, [...(cfg.madeHereSink ?? [])]);
      if (notSent !== null)
        await raiseDishesNotSent(
          tx,
          cfg,
          issued.saleId,
          workingOrderId,
          notSent,
          deps.clock.now().instant,
          deps.log,
        );
    }
    await settleIssuedOrder(
      tx,
      { workingOrderId, saleId: issued.saleId, paid, paidInFull: true },
      tendersOfBill,
      settledAt,
      deps.log,
    );
    await linkCardBillPayments(tx, received, issued.saleId, advancePayments);
    const ticket = await readSettledTicket(deps.backend, tx, cfg, workingOrderId, {
      justSettled: true,
    });
    if ("customerPayment" in cfg) {
      await refreshWaitingOriginals(deps.backend, tx, cfg, workingOrderId, { justSettled: true });
      return { invoice: ticket, figures };
    }
    if (!zero)
      await enqueueSaleReceipt(
        tx,
        cfg,
        ticket,
        issued.saleId,
        options.printers,
        "while-preparing",
        options.waitForReceipt,
      );
    const invoice = (await wasReopened(tx, workingOrderId))
      ? await readBillTicket(deps.backend, tx, cfg, workingOrderId)
      : ticket;
    return { invoice, figures };
  }

  if (found.ready.empty) {
    const closedAt =
      options.keptAt ?? options.refundCompletedAt ?? deps.clock.now().instant.toISOString();
    await settleEmptyBill(tx, workingOrderId, closedAt, paid, deps.log);
    return { invoice: null, figures, closedEmpty: true };
  }

  const asked = options.moneyMoved !== true && options.unattended !== true;
  await crystalliseBillDiscounts(tx, cfg, workingOrderId, {
    asked,
    closing: options.closeZero === "pressed" ? {} : undefined,
    discounts: figures.discounts,
  });
  // A card already captured cannot be undone by refusing its invoice, so a line whose product has
  // since gone off sale is filed as it stands, as a whole-order card recovery files it.
  const stored = await priceStoredOrderForIssuance(tx, workingOrderId, {
    refuseUnsentUnavailable: options.moneyMoved !== true,
  });
  const invoice = await priceOrderInvoice(
    tx,
    deps.clock,
    deps.backend,
    cfg,
    workingOrderId,
    stored,
    { receiptLocale: order.receiptLocale, credits },
    deps.log,
    earlier(
      options.mealEndedBy,
      options.datedByLatestAcceptance === undefined
        ? undefined
        : await latestAcceptance(
            tx,
            holding.map(({ row }) => row),
          ),
    ),
  );
  const { priced, meal, clock, gross, language, operationDate } = invoice;
  // Nothing since the read above writes the order's invoice choice.
  const selected = await selectOrderInvoice(
    tx,
    deps.backend,
    cfg,
    workingOrderId,
    meal.total,
    order,
  );
  const operationDescription = await readSaleOperationDescription(tx, cfg, {
    kind: "order",
    orderId: workingOrderId,
  });
  const receipt = await saleReceiptFacts(
    tx,
    workingOrderId,
    selected.sale.counterparty,
    options.guestCount,
  );
  // A refusal rolls back with the issue: a captured card stays pending, as when the issue is refused.
  if (!("customerPayment" in cfg) || cfg.customerPayment === null)
    await closeReopenedSourcesFirst(tx, { ...deps, clock }, cfg, workingOrderId, {
      personId: operatorId ?? null,
      asked,
    });
  const { saleId, fiscal } = await recordSale(tx, deps.backend, {
    receipt,
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    ...selected.sale,
    operationDescription,
    workingOrderId: brandWorkingOrderId(workingOrderId),
    ...language,
    total: priced.total,
    lines: filedLines(invoice),
    vatBreakdown: priced.vatBreakdown,
    clock,
    operationDate,
    operatorId,
    settlement: { kind: "deferred" },
  });
  await linkSaleDishes(tx, saleId, stored.identities);
  await settleSale(tx, { saleId, tenders: tendersOfBill });
  await linkCardBillPayments(tx, received, saleId, advancePayments);
  const notSent = options.payFirstCheckout
    ? await releasePaidTableRound(tx, cfg, workingOrderId)
    : await fireDishesAtPayment(tx, cfg, workingOrderId, order.partyId);
  await storePrepayMadeHere(tx, workingOrderId, [...(cfg.madeHereSink ?? [])]);
  const settledAt = zero ? clock.now().instant.toISOString() : lastReceipt!;
  if (phone || order.partyId !== null)
    await completePaidGuestOrder(tx, workingOrderId, notSent === null ? settledAt : null);
  const receiptOrder = await readReceiptOrder(tx, workingOrderId, { atIssuance: true });
  await tx
    .update(workingOrders)
    .set({ label: receiptOrder.orderLabel, status: "settled", unplaced: false, settledAt })
    .where(eq(workingOrders.id, workingOrderId));
  await recordTableSettlement(tx, workingOrderId);
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [workingOrderId]);
  await clearBillRequestIfPaid(tx, workingOrderId, deps.log, {
    at: settledAt,
    paid,
    paidInFull: true,
  });
  if (notSent !== null) {
    await raiseDishesNotSent(
      tx,
      cfg,
      saleId,
      workingOrderId,
      notSent,
      deps.clock.now().instant,
      deps.log,
    );
  }

  const deliverIssued = async (ticket: TillSaleResult) => {
    if ("customerPayment" in cfg) return deliverCustomerReceipt(tx, deps, cfg, saleId);
    const reserved = await enqueueSaleReceipt(
      tx,
      cfg,
      ticket,
      saleId,
      options.printers,
      "always",
      options.waitForReceipt,
    );
    if (reserved) return;
    await recordUndeliveredUnlessPrintable(
      tx,
      cfg,
      { id: saleId, full: selected.invoiceType === "F1" },
      operatorId ?? null,
      options.printers,
    );
  };
  if (fiscal === undefined) {
    const ticket = await readSettledTicket(deps.backend, tx, cfg, workingOrderId);
    await deliverIssued(ticket);
    return { invoice: ticket, figures };
  }
  const ticket = {
    ...(await readReceiptIssuer(deps.backend, tx, saleId)),
    ...(await readReceiptPresentation(
      tx,
      // The receipt columns recordSale stored from `receipt`; an order's sale corrects nothing.
      {
        id: saleId,
        correctsSaleId: null,
        receiptDepartmentId: receipt.departmentId,
        receiptTradingName: receipt.tradingName,
        receiptPrintsTradingName: receipt.printsTradingName,
      },
      language.locale,
      cfg.practiceMode === true,
    )),
    invoiceType: selected.invoiceType,
    ...(selected.recipient === undefined ? {} : { recipient: selected.recipient }),
    ...receiptOrder,
    locale: language.locale,
    namesLocale: language.invoiceLocales[0]!,
    invoiceNumber: await readInvoiceNumber(tx, saleId),
    issuedAt: fiscal.issuedAt.toISOString(),
    total: priced.total,
    vatBreakdown: toVatBreakdown(priced.vatBreakdown),
    ...(await receiptLines(
      tx,
      workingOrderId,
      gross,
      stored.identities,
      saleId,
      undefined,
      new Map(credits.map((credit) => [credit.saleId, credit])),
    )),
    tender: await readTenderBlock(tx, saleId, workingOrderId),
    ...(zero ? {} : { payments: await readBillTenderLines(tx, saleId) }),
    ...receiptQr(deps.backend, fiscal.verificationUrl),
  };
  await deliverIssued(ticket);
  return { invoice: ticket, figures };
}

export async function issueIfFullyPaid(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  workingOrderId: string,
  operatorId?: string,
  options: Pick<
    IssueOptions,
    | "moneyMoved"
    | "paymentUnderWay"
    | "unattended"
    | "keptAt"
    | "closeZero"
    | "datedByLatestAcceptance"
    | "mealEndedBy"
    | "refundCompletedAt"
  > = {},
): Promise<TillSaleResult | null> {
  return (await issueWhenFullyPaid(tx, deps, cfg, workingOrderId, operatorId, options)).invoice;
}
export async function issueHeldBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext & Pick<DeviceRequestConfig | CustomerPaymentConfig, "origin">,
  workingOrderId: string,
  operatorId: string | undefined,
  options: Pick<IssueOptions, "paymentUnderWay"> & { correctionOpenedAt?: string } = {},
): Promise<TillSaleResult | null> {
  // Issuing would settle the bill before staff could send the waiting order.
  if (await billHasUnsent(tx, workingOrderId)) return null;
  const { rows, advanced } = await readPaymentRows(tx, [workingOrderId]);
  // Rows come in creation order (createdAt, then rowid), so of two received in the same
  // millisecond the later-created one wins.
  const completing = rows
    .filter((row) => row.state === "received" && !advanced.has(row.id))
    .reduce<PaymentRow | undefined>(
      (latest, row) =>
        latest === undefined || row.receivedAt! >= latest.receivedAt! ? row : latest,
      undefined,
    );
  // Ending a correction releases a payment that arrived during it. A bill already
  // balanced by a refund or tip still waits for staff to close it.
  if (
    options.correctionOpenedAt !== undefined &&
    !hasBookingPayment(rows) &&
    (!completing || completing.receivedAt! < options.correctionOpenedAt)
  )
    return null;
  const staff = completing?.source === "customer" ? undefined : completing;
  const issuer: DeviceRequestConfig | CustomerPaymentConfig = staff
    ? { ...cfg, origin: storedDeviceOrigin(staff) }
    : cfg.origin.source === "device"
      ? { ...cfg, origin: cfg.origin }
      : { ...cfg, origin: cfg.origin, customerPayment: null };
  const issued = await issueWhenFullyPaid(
    tx,
    deps,
    issuer,
    workingOrderId,
    staff ? paymentStaffId(staff) : operatorId,
    { moneyMoved: true, datedByLatestAcceptance: true, ...options },
  );
  return issued.invoice;
}
export async function recordBillDrawerPayment(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  payment: PaymentRow,
  printers: PrinterLookup,
): Promise<void> {
  if (payment.waiterFloatId !== null) return;
  const drawer = await resolveDrawerAssignment(printers);
  if (drawer === undefined) return;
  await appendDrawerEntry(tx, {
    nodeId: cfg.nodeId,
    printerId: drawer.id,
    deviceId: cfg.origin.deviceId,
    personId: paymentStaffId(payment),
    recordedAt: payment.receivedAt!,
    kind: payment.method === "cash" ? "cash_payment" : "card_payment",
    amount: receivedBeforeTip(payment) + payment.tip,
    billPaymentId: payment.id,
  });
}
// A partial refund requires explicit net amounts because the provider charge includes returned money.
export async function completeBillPayment(
  tx: Transaction,
  deps: BillPaymentDeps,
  cfg: TradingContext,
  billPaymentId: string,
  movedAt: Date,
  options: {
    waitForReceipt?: boolean;
    attestation?: Attestation;
    guestCount?: GuestCountChoice;
    confirmedNet?: { applied: Decimal; tip: Decimal };
    datedByLatestAcceptance?: true;
  } = {},
): Promise<{ payment: PaymentRow; invoice: TillSaleResult | null; meal?: Decimal }> {
  const { attestation, guestCount, confirmedNet, datedByLatestAcceptance } = options;
  await requireEconomicWrite(tx, cfg, deps.admission);
  const [pending] = await tx
    .select({
      applied: billPayments.applied,
      tip: billPayments.tip,
      workingOrderId: billPayments.workingOrderId,
      method: billPayments.method,
    })
    .from(billPayments)
    .where(eq(billPayments.id, billPaymentId));
  const provided = await findPaymentByBillPayment(tx, billPaymentId);
  if (provided?.state === "partially_refunded") {
    const refunds = await tx
      .select()
      .from(paymentRefunds)
      .where(and(eq(paymentRefunds.paymentId, provided.id), eq(paymentRefunds.state, "succeeded")));
    const net = subtractDecimal(
      decimal(provided.amount),
      sumDecimals(refunds.map((r) => centsToDecimal(r.amount))),
    );
    if (
      !confirmedNet ||
      compareDecimal(net, ZERO) <= 0 ||
      compareDecimal(addDecimal(confirmedNet.applied, confirmedNet.tip), net) !== 0
    )
      throw new AppError("bill.attestation_contradicted", {
        id: billPaymentId,
        evidence: "captured",
      });
  } else if (confirmedNet) {
    throw new AppError("bill.attestation_contradicted", {
      id: billPaymentId,
      evidence: "captured",
    });
  }
  const actual = confirmedNet
    ? decimalToCents(addDecimal(confirmedNet.applied, confirmedNet.tip))
    : provided !== undefined && provided.state === "captured"
      ? decimalToCents(decimal(provided.amount))
      : undefined;
  const applied = confirmedNet
    ? decimalToCents(confirmedNet.applied)
    : actual === undefined
      ? undefined
      : Math.min(pending!.applied, actual);
  let remainingAfter: number | undefined;
  if (pending!.method === "card") {
    const { held, advances } = await readHeld(tx, [pending!.workingOrderId]);
    const funds = fundsOf(
      pending!.workingOrderId,
      await billPaymentTotal(tx, pending!.workingOrderId, advances),
      held,
    );
    remainingAfter = decimalToCents(
      subtractDecimal(
        subtractDecimal(funds.total, funds.received),
        centsToDecimal(applied ?? pending!.applied),
      ),
    );
  }
  const checkout = await preparePaidGuestOrder(tx, cfg, billPaymentId, deps.clock.now().instant);
  const change = checkout?.change;
  let [payment] = await tx
    .update(billPayments)
    .set({
      remainingAfter,
      applied: change?.empty ? (actual ?? pending!.applied + pending!.tip) : applied,
      tip: change?.empty ? 0 : actual === undefined ? undefined : actual - applied!,
      state: "received",
      receivedAt: await reportedAt(tx, movedAt, deps.clock.now().instant),
      receivedAfterRow: sql<number>`(select max(rowid) from ${billPayments})`,
      ...attestationColumns(attestation),
    })
    .where(eq(billPayments.id, billPaymentId))
    .returning();
  if (await reconcileOldReceipt(tx, cfg, payment!, deps.log))
    return { payment: payment!, invoice: null };
  if (change) payment = await holdGuestCharge(tx, payment!, change, deps.log);
  if (change?.empty) return { payment: payment!, invoice: null };
  if (payment!.source === "customer") {
    const result = await completeCustomerPayment(cfg, payment!, (customer) =>
      issueOrSettleWhenFullyPaid(tx, deps, customer, payment!.workingOrderId, undefined, {
        moneyMoved: true,
        paymentUnderWay: true,
        datedByLatestAcceptance,
        payFirstCheckout: checkout !== undefined,
        received: payment!.receivedAt!,
      }),
    );
    if (payment!.phoneId !== null) {
      const items = await itemsPaymentSource(tx, payment!);
      if (items) await issueHeldSource(tx, deps, cfg, payment!, items.sourceId);
    }
    return result;
  }
  // Recovery files under the device that took the payment, whoever completes it.
  const takenAt = { ...cfg, origin: storedDeviceOrigin(payment!) };
  const printers = printerLookup(tx, takenAt.origin);
  await recordBillDrawerPayment(tx, takenAt, payment!, printers);
  // Before the bill's invoice: money received while this card waited may have paid the rest, and
  // that invoice then takes this card's advance off instead of filing its money.
  await issueAdvanceIfOwed(tx, deps, takenAt, payment!, printers, undefined);
  const issued = await issueWhenFullyPaid(
    tx,
    deps,
    takenAt,
    payment!.workingOrderId,
    paymentStaffId(payment!),
    {
      moneyMoved: true,
      paymentUnderWay: true,
      guestCount,
      datedByLatestAcceptance,
      printers,
      waitForReceipt: options.waitForReceipt,
      received: payment!.receivedAt!,
    },
  );
  const items = await itemsPaymentSource(tx, payment!);
  if (items !== null) await issueHeldSource(tx, deps, takenAt, payment!, items.sourceId);
  return { payment: payment!, invoice: issued.invoice, meal: issued.figures?.meal };
}
// Pay for items creates the bill and its first payment together. Later payments cannot undo the move.
async function itemsPaymentSource(
  tx: Transaction,
  payment: PaymentRow,
): Promise<{ sourceId: string; alone: boolean } | null> {
  const [bill] = await tx
    .select({ itemsPaidFrom: workingOrders.itemsPaidFrom })
    .from(workingOrders)
    .where(eq(workingOrders.id, payment.workingOrderId));
  const sourceId = bill?.itemsPaidFrom ?? null;
  if (sourceId === null) return null;
  const { rows } = await readPaymentRows(tx, [payment.workingOrderId]);
  if (rows[0]?.id !== payment.id) return null;
  const alone = rows.slice(1).every((row) => row.state !== "pending" && row.state !== "received");
  return { sourceId, alone };
}
// Callers have read the payment as pending in this transaction.
export async function failBillPayment(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  billPaymentId: string,
  failedAt: Date,
  attestation?: Attestation,
): Promise<PaymentRow> {
  const [payment] = await tx
    .update(billPayments)
    .set({
      state: "failed",
      receiptEmail: null,
      failedAt: failedAt.toISOString(),
      ...attestationColumns(attestation),
    })
    .where(eq(billPayments.id, billPaymentId))
    .returning();
  await putItemsBack(tx, deps, cfg, payment!);
  await reconcileOldReceipt(tx, cfg, payment!, deps.log);
  return payment!;
}
// Pay for items held the source invoice back for this payment. If the dishes stay
// on the separate bill, the source may now be paid in full. The move has its own
// savepoint so a refusal cannot undo the failed payment.
async function putItemsBack(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  failed: PaymentRow,
) {
  const items = await itemsPaymentSource(tx, failed);
  if (items === null) return;
  const moved = items.alone && (await movedItemsBack(tx, cfg, failed, items.sourceId));
  if (!moved) await issueHeldSource(tx, deps, cfg, failed, items.sourceId);
}
// A copied source awaiting staff's answer may issue only after capture. The dish payer's
// receipt choice belongs to the moved dishes alone.
async function issueHeldSource(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: TradingContext,
  payment: PaymentRow,
  sourceId: string,
): Promise<void> {
  const guest = payment.source === "customer";
  const customer = { source: "customer" as const, deviceId: null };
  const payer = { ...cfg, origin: guest ? customer : storedDeviceOrigin(payment) };
  const invoice = await issueHeldBill(
    tx,
    deps,
    payer,
    sourceId,
    guest ? undefined : paymentStaffId(payment),
    payment.state === "received" ? { paymentUnderWay: true } : {},
  );
  if (invoice === null) await releaseWhenNothingOwed(tx, deps, payer, sourceId);
}
async function movedItemsBack(
  tx: Transaction,
  cfg: TradingContext,
  failed: PaymentRow,
  sourceId: string,
): Promise<boolean> {
  const billId = failed.workingOrderId;
  const [bill] = await tx
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill!.status !== "open") return false;
  let bodyError: unknown;
  try {
    await tx.transaction(async () => {
      try {
        await withSentOrderOpen(tx, sourceId, async () => {
          await moveOrderLines(tx, cfg, billId, sourceId, undefined, {
            ...(failed.source === "customer" ? {} : { actorId: paymentStaffId(failed) }),
            discounts: "undo",
          });
          await bumpRevision(
            tx,
            [sourceId, billId],
            failed.source === "customer" ? "fixed-online-allowed" : undefined,
          );
          await tx
            .update(workingOrders)
            .set({ status: "abandoned" })
            .where(eq(workingOrders.id, billId));
          const [source] = await tx
            .select({ partyId: workingOrders.partyId })
            .from(workingOrders)
            .where(eq(workingOrders.id, sourceId));
          if (source!.partyId !== null) await bumpPartyRevision(tx, source!.partyId);
        });
      } catch (error) {
        bodyError = error;
        throw error;
      }
    });
  } catch (error) {
    // Only a domain refusal whose savepoint rolled back is absorbed; a storage refusal, a full disk
    // included, or a store error that ended the whole transaction escapes.
    if (
      error !== bodyError ||
      !isAppError(error) ||
      error.code.startsWith("storage.") ||
      diskFullIn(error)
    )
      throw error;
    try {
      console.warn("payment.items_put_back_refused", {
        billPaymentId: failed.id,
        workingOrderId: billId,
        itemsPaidFrom: sourceId,
        code: error.code,
      });
    } catch {
      // Reporting must not undo the payment's failure.
    }
    return false;
  }
  return true;
}
