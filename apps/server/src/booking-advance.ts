import { ZERO } from "./bill-allocation.js";
import "./errors.js";
import { tenderRefundIsLive } from "./tender-refund-sends.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { payments } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { bookingAdvances, BOOKINGS_PAYMENTS, storeBookingAdvance } from "@waitron/bookings";
import { readIssueZone } from "@waitron/fiscal";
import { civilDateOf } from "@waitron/reporting";
import { linkCardBillPayments, type PaymentRow } from "./bill-payment-rows.js";
import { paymentStaffId } from "./request-config.js";
import { storedBillRecipient } from "./parties.js";
import { cardSaleMoment, type CardTiming } from "./sale-day.js";
import { recordBookingCash } from "./booking-drawer.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { advancePlacesOf, refundDrawers } from "./refund-drawers.js";
import { and, eq, inArray, isNotNull, sql, sum } from "drizzle-orm";
import {
  advanceOutcomes,
  advancePlaces,
  billAdvances,
  billPayments,
  diningTables,
  orderTableLabels,
  refunds,
  sales,
  workingOrders,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  type SettleSaleTender,
  correctionTargetsFor,
  recordSale,
  withIssuanceTransaction,
} from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import { prepareIssueClock, type FiscalBackend, type TrustedClock } from "@waitron/fiscal";
import type {
  BookingAdvanceServices,
  DescribedAdvance,
  IssueBookingAdvanceRequest,
} from "@waitron/module";
import type { Logger } from "@waitron/server-kit";
import {
  AppError,
  centsToDecimal,
  decimalToCents,
  jobOrigin,
  localCalendarDate,
  saleId as brandSaleId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { advancesLeftWaiting, currentDocuments } from "./booking-advance-left.js";
import { applySeatedAdvances } from "./booking-advance-take-off.js";
import { paymentOnAccountLines } from "./bill-advances.js";
import { checkBookingDelivery, readBookingPaymentDelivery } from "./booking-payment-delivery.js";
import { wholeCreditGoes } from "./cancel-credit.js";
import { sendFiledInvoice } from "./corrective-delivery.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import { selectOrderInvoice } from "./invoice-selection.js";
import {
  bookingBalance,
  pendingBookingRefunds,
  creditBookingAdvances,
  giveBackBookingAdvance,
  refuseWaitingAdvances,
} from "./booking-advance-outcome.js";
import { pinnedAt } from "./issue-moment.js";
import { VENUE_SERVICE } from "./modules.js";
import { receiptDayNumeric } from "./receipt-dates.js";
import { readTradingNameHeader } from "./receipt-guests.js";
import { readSaleOperationDescription } from "./sale-operation-description.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { SaleOriginConfig, TradingContext } from "./trading-context.js";
import { saleLanguageFor } from "./venue-locale.js";
import { printOnVenueInvoicePrinter, printOnVenueReceiptPrinter } from "./venue-print.js";
import { readVenuePrinters } from "./venue-printers.js";
import { recipientColumns } from "./working-order-invoice.js";

export interface BookingAdvanceDeps {
  admission: TradingAdmission;
  backend: FiscalBackend;
  clock: TrustedClock;
  log?: Logger;
  /** Whether this box can send invoice email now; absent, it cannot. */
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
}

function bookingLineText(locale: string, req: IssueBookingAdvanceRequest): string {
  return receiptLabelsFor(locale)
    .paymentOnAccountForBooking.replace("{date}", () => receiptDayNumeric(req.bookingDate, locale))
    .replace("{guests}", () => String(req.partySize));
}

/** The receipt's department and heading: the table's zone's, else the venue's default department's. */
async function receiptFacts(tx: Transaction, tableId: string | null) {
  if (tableId !== null) {
    const [table] = await tx
      .select({ zoneId: diningTables.zoneId })
      .from(diningTables)
      .where(eq(diningTables.id, tableId));
    if (table !== undefined) return VENUE_SERVICE.saleReceiptHeader(tx, table.zoneId);
  }
  const departmentId = await VENUE_SERVICE.receiptDefaultDepartment(tx);
  if (departmentId === null) return { departmentId, tradingName: "", printsTradingName: false };
  const header = await readTradingNameHeader(tx, departmentId);
  return {
    departmentId,
    tradingName: header!.tradingName,
    printsTradingName: header!.printTradingName,
  };
}

export async function bookingDocument(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  req: Pick<
    IssueBookingAdvanceRequest,
    "bookingId" | "tableId" | "amount" | "invoice" | "delivery"
  >,
) {
  const recipient = req.invoice.kind === "full" ? req.invoice.recipient : null;
  const invoice = await selectOrderInvoice(tx, deps.backend, cfg, req.bookingId, req.amount, {
    invoiceType: recipient === null ? "F2" : "F1",
    ...recipientColumns(recipient),
    receiptLocale: null,
  });
  const receipt = await receiptFacts(tx, req.tableId);
  const printer = await checkBookingDelivery(
    tx,
    deps,
    receipt.departmentId,
    recipient === null ? "receipt" : "invoice",
    req.delivery,
  );
  return { invoice, receipt, printer, recipient };
}

export async function abandonBookingCard(tx: Transaction, orderId: string) {
  const [charge] = await tx
    .update(workingOrders)
    .set({ status: "abandoned" })
    .where(
      and(
        eq(workingOrders.id, orderId),
        isNotNull(workingOrders.advanceBookingId),
        eq(workingOrders.status, "open"),
      ),
    )
    .returning({ bookingId: workingOrders.advanceBookingId });
  if (!charge?.bookingId) return;

  // Applying an earlier advance leaves completion waiting for this reader reply.
  const [used] = await tx
    .select({ saleId: bookingAdvances.advanceSaleId })
    .from(bookingAdvances)
    .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, bookingAdvances.advanceSaleId))
    .where(eq(bookingAdvances.bookingId, charge.bookingId))
    .limit(1);
  if (used)
    await BOOKINGS_PAYMENTS.usedOnBill(
      tx,
      used.saleId,
      async (ids) => (await advancesLeftWaiting(tx, ids)).size > 0,
    );
}

export async function settleBookingCard(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  payment: PaymentRow,
  provided: CardTiming | undefined,
): Promise<boolean> {
  const [order] = await tx
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.id, payment.workingOrderId));
  if (!order?.advanceBookingId) return false;
  const operatorId = paymentStaffId(payment);
  const moment = provided && cardSaleMoment(provided);
  const receivedOn = civilDateOf(
    new Date(moment ?? payment.receivedAt!),
    await readIssueZone(tx, cfg),
  );
  const recipient = storedBillRecipient(order);
  const delivery = order.invoiceDelivery;
  const printerId =
    delivery?.medium === "a4"
      ? delivery.pagePrinterId
      : delivery?.medium === "receipt"
        ? delivery.printerId
        : undefined;
  const { saleId } = await issueBookingAdvance(
    tx,
    deps,
    cfg,
    {
      bookingId: order.advanceBookingId,
      bookingDate: order.advanceBookingDate!,
      tableId: order.advanceTableId,
      partySize: order.advancePartySize!,
      invoice: recipient ? { kind: "full", recipient } : { kind: "ticket" },
      delivery:
        delivery?.medium === "email" ? delivery : printerId ? { medium: "print", printerId } : null,
      operatorId,
      receivedOn,
      amount: centsToDecimal(payment.applied),
      place: "outside_waitron",
    },
    payment,
  );
  await storeBookingAdvance(tx, {
    bookingId: order.advanceBookingId,
    advanceSaleId: saleId,
    recordedBy: operatorId,
    submissionId: payment.submissionId,
    fingerprint: payment.fingerprint,
  });
  await linkCardBillPayments(tx, [payment], saleId, new Set());
  await tx
    .update(workingOrders)
    .set({ status: "settled", settledAt: payment.receivedAt })
    .where(eq(workingOrders.id, order.id));
  return true;
}

export async function issueBookingAdvance(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  req: IssueBookingAdvanceRequest,
  card?: PaymentRow,
): Promise<{ saleId: string }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const reading = clock.now();
  await deps.backend.refuseUntilRecordable(tx, reading);
  deps.backend.assertRecordableAt(reading);
  const today = localCalendarDate(reading.instant, reading.offsetMinutes);
  if (req.receivedOn > today) {
    throw new AppError("management.request_invalid", { field: "receivedOn" });
  }

  const printerId = req.place === "outside_waitron" ? null : req.place;
  if (
    printerId !== null &&
    !(await readRefundDrawers(tx)).some((drawer) => drawer.id === printerId)
  )
    throw new AppError("drawer.assignment_changed", {});

  const language = await saleLanguageFor(tx, undefined, {
    log: deps.log,
    workingOrderId: req.bookingId,
  });
  const priced = await paymentOnAccountLines(
    tx,
    (locale) => bookingLineText(locale, req),
    language.invoiceLocales,
    req.amount,
    req.receivedOn,
  );
  const { invoice, receipt, printer, recipient } = await bookingDocument(
    tx,
    deps,
    cfg,
    // The reader already took the money. Delivery can fail without undoing the invoice.
    card ? { ...req, delivery: null } : req,
  );
  const configured = await readSaleOperationDescription(tx, cfg, {
    kind: "department",
    departmentId: receipt.departmentId,
  });
  const tender: SettleSaleTender = {
    method: card ? "card" : "other",
    billPaymentId: card?.id,
    amount: card ? centsToDecimal(card.applied + card.tip) : req.amount,
    tipAmount: centsToDecimal(card?.tip ?? 0),
    cashTendered: null,
    settledAt: card ? new Date(card.receivedAt!) : reading.instant,
  };
  const { saleId } = await recordSale(tx, deps.backend, {
    workingOrderId: card && brandWorkingOrderId(card.workingOrderId),
    receipt: { ...receipt, guestCount: null },
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    ...invoice.sale,
    operationDescription: configured === "" ? "" : bookingLineText("es-ES", req),
    ...language,
    total: priced.total,
    lines: priced.lines,
    vatBreakdown: priced.vatBreakdown,
    clock: pinnedAt(clock, reading),
    operatorId: req.operatorId,
    operationDate: req.receivedOn,
    settlement: { kind: "immediate", tenders: [tender] },
  });
  if (!card)
    await tx
      .insert(advancePlaces)
      .values({ advanceSaleId: saleId, printerId, note: printerId === null ? req.note : null });
  if (printerId !== null)
    await recordBookingCash(tx, {
      printerId,
      saleId,
      nodeId: cfg.nodeId,
      personId: req.operatorId,
      amount: req.amount,
      receivedOn: req.receivedOn,
      today,
      recordedAt: reading.instant.toISOString(),
    });
  if (req.delivery && (card || req.delivery.medium === "email"))
    await sendFiledInvoice(
      tx,
      deps,
      cfg,
      {
        operation: req.delivery.medium === "email" ? "emailBookingPayment" : "printOnVenuePrinter",
        waitsOn: req.delivery.medium === "print" ? req.delivery.printerId : undefined,
        requestKey: `issuance:${saleId}`,
        personId: req.operatorId,
      },
      saleId,
      req.delivery,
    );
  else if (recipient === null)
    await printOnVenueReceiptPrinter(tx, deps, cfg, saleId, req.operatorId, printer);
  else await printOnVenueInvoicePrinter(tx, deps, cfg, saleId, req.operatorId, printer);
  return { saleId };
}

// A refund after a bill took the payment off has no refundId here. It appears on the bill line.
async function outcomesOf(
  tx: Transaction,
  saleIds: readonly string[],
  uncorrected: ReadonlyMap<string, string>,
) {
  const rows = await tx
    .select({
      saleId: advanceOutcomes.advanceSaleId,
      kind: advanceOutcomes.outcome,
      source: refunds.source,
      amount: advanceOutcomes.amount,
      refundId: advanceOutcomes.refundId,
      method: refunds.method,
      note: refunds.note,
      issuedAt: sales.issuedAt,
      offset: sales.issuedOffsetMinutes,
    })
    .from(advanceOutcomes)
    .leftJoin(refunds, eq(refunds.id, advanceOutcomes.refundId))
    .innerJoin(sales, eq(sales.id, advanceOutcomes.correctiveSaleId))
    .where(
      and(
        inArray(advanceOutcomes.advanceSaleId, [...saleIds]),
        inArray(advanceOutcomes.outcome, ["kept", "given_back"]),
      ),
    )
    .orderBy(advanceOutcomes.createdAt, sales.invoiceNumber, advanceOutcomes.id);
  const drawers = await refundDrawers(
    tx,
    rows.flatMap((row) => (row.refundId ? [row.refundId] : [])),
    Date.now(),
  );
  const cardReturns = new Map<string, NonNullable<DescribedAdvance["cardReturns"]>>();
  const last = new Map(rows.map((row) => [row.saleId, row]));
  const amounts = new Map<string, DescribedAdvance["outcomeAmount"]>();
  const outcomes = new Map<string, DescribedAdvance["outcome"]>();
  for (const row of rows) {
    const amount = centsToDecimal(row.amount);
    if (
      row.source === "payment_check" ||
      (row.method === "card" && (uncorrected.has(row.saleId) || last.get(row.saleId) !== row))
    ) {
      cardReturns.set(row.saleId, [...(cardReturns.get(row.saleId) ?? []), amount]);
      continue;
    }
    amounts.set(row.saleId, amount);
    const on = localCalendarDate(new Date(row.issuedAt), row.offset);
    if (row.kind === "kept") outcomes.set(row.saleId, { kind: "kept", on });
    else if (row.refundId)
      outcomes.set(row.saleId, {
        kind: "given_back",
        on,
        ...(row.note && { note: row.note }),
        place:
          row.method === "card" || row.method === "outside_waitron"
            ? row.method
            : drawers!.get(row.refundId)!,
      });
  }
  return { outcomes, cardReturns, amounts };
}

/** What has gone back each way from each of `saleIds` with a refund, whichever receipt it
 * corrected. */
async function refundedOf(tx: Transaction, saleIds: readonly string[]) {
  const rows = await tx
    .select({
      saleId: refunds.saleId,
      method: refunds.method,
      amount: sum(refunds.appliedAmount).mapWith(Number),
    })
    .from(refunds)
    .where(and(inArray(refunds.saleId, [...saleIds]), eq(refunds.state, "completed")))
    .groupBy(refunds.saleId, refunds.method);
  const field = {
    cash: "refunded",
    card: "refundedCard",
    outside_waitron: "refundedOutside",
  } as const;
  const back = new Map<string | null, Omit<NonNullable<DescribedAdvance["usedOn"]>, "table">>();
  for (const { saleId, method, amount } of rows)
    back.set(saleId, { ...back.get(saleId), [field[method]]: centsToDecimal(amount) });
  return back;
}

/** The table named by the bill that took off each of `saleIds` that a bill took off: an issued
 * bill by the name issuance froze onto it, as its receipt names it (`readReceiptOrder`); an open
 * one by its table now. */
async function billTablesOf(tx: Transaction, saleIds: readonly string[]) {
  const rows = await tx
    .select({
      saleId: billAdvances.advanceSaleId,
      id: workingOrders.id,
      status: workingOrders.status,
      partyId: workingOrders.partyId,
      deliveryTableId: workingOrders.deliveryTableId,
      deliveryTableLabel: workingOrders.deliveryTableLabel,
      label: workingOrders.label,
      issued: sql<number>`exists (select 1 from ${sales} where ${sales.workingOrderId} = ${workingOrders.id})`,
    })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .where(inArray(billAdvances.advanceSaleId, [...saleIds]));
  const open = rows.filter((row) => !row.issued);
  const labels = open.length === 0 ? new Map() : await orderTableLabels(tx, open);
  return new Map(
    rows.map((row) => [
      row.saleId,
      {
        table: row.issued ? row.label || null : (labels.get(row.id) ?? null),
        open: row.status === "open" || row.status === "placed",
      },
    ]),
  );
}

/** Each advance by its current document: a ticket made a full invoice reads as that invoice. A
 * waiting one's corrective way is read from `cfg`'s origin as {@link wholeCreditGoes} reads it. */
export async function describeAdvances(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  saleIds: readonly string[],
): Promise<DescribedAdvance[]> {
  if (saleIds.length === 0) return [];
  const byId = await currentDocuments(tx, saleIds);
  const { left: waiting, found, uncorrected } = await bookingBalance(tx, saleIds);
  const pending = new Map(
    (await pendingBookingRefunds(tx, waiting)).map(({ saleId, id, amount }) => [
      saleId,
      { id, amount: centsToDecimal(amount) },
    ]),
  );
  const due = new Map<string, NonNullable<DescribedAdvance["correctionDue"]>>();
  const ids = found.filter((row) => !waiting.has(row.saleId!)).map((row) => row.id);
  if (ids.length) {
    const zone = await readIssueZone(tx, cfg);
    const dates = await tx
      .select({
        saleId: refunds.saleId,
        amount: refunds.appliedAmount,
        at: paymentRefunds.createdAt,
      })
      .from(refunds)
      .innerJoin(
        payments,
        and(
          eq(payments.provider, refunds.provider),
          eq(payments.paymentRef, refunds.providerPaymentRef),
        ),
      )
      .innerJoin(
        paymentRefunds,
        and(
          eq(paymentRefunds.paymentId, payments.id),
          eq(paymentRefunds.providerRefundRef, refunds.providerRefundRef),
        ),
      )
      .where(and(inArray(refunds.id, ids), eq(paymentRefunds.state, "succeeded")))
      .orderBy(paymentRefunds.createdAt, refunds.id);
    for (const row of dates) {
      const id = row.saleId!;
      due.set(id, [
        ...(due.get(id) ?? []),
        { amount: centsToDecimal(row.amount), on: civilDateOf(new Date(row.at), zone) },
      ]);
    }
  }
  const places = await advancePlacesOf(tx, saleIds, Date.now());
  const { outcomes, cardReturns, amounts } = await outcomesOf(tx, saleIds, uncorrected);
  for (const row of found) {
    const id = row.saleId!;
    cardReturns.set(id, [...(cardReturns.get(id) ?? []), centsToDecimal(row.amount)]);
  }
  const billTables = await billTablesOf(tx, saleIds);
  const refunded = await refundedOf(tx, [...billTables.keys()]);
  const targets = await correctionTargetsFor(
    tx,
    [...waiting.keys()].map((saleId) => brandSaleId(saleId)),
  );
  const venue = targets.size === 0 ? {} : await readVenuePrinters(tx);
  const described: DescribedAdvance[] = [];
  for (const saleId of saleIds) {
    const row = byId.get(saleId)!;
    const left = waiting.get(saleId) ?? null;
    const target = targets.get(brandSaleId(saleId));
    const used = billTables.get(saleId);
    const back = refunded.get(saleId);
    const returned =
      decimalToCents(back?.refunded ?? ZERO) +
      decimalToCents(back?.refundedCard ?? ZERO) +
      decimalToCents(back?.refundedOutside ?? ZERO);
    const correctionDue = due.get(saleId);
    const pendingRefund = pending.get(saleId);
    const card =
      left !== null && !pendingRefund && !places.has(saleId)
        ? (await readRefundableTenders(tx, saleId)).find(
            (entry) =>
              entry.method === "card" &&
              !entry.manual &&
              entry.pendingRefundId === null &&
              entry.appliedRemaining === left,
          )
        : undefined;
    described.push({
      saleId,
      ...(pendingRefund && { pendingRefund }),
      ...(card && { originalCard: { tenderId: card.tenderId, last4: card.last4 } }),
      ...(places.get(saleId) ?? { place: "card" }),
      documentSaleId: row.documentSaleId,
      invoiceNumber: row.invoiceNumber,
      issuedOn: localCalendarDate(new Date(row.issuedAt), row.offset),
      total: centsToDecimal(row.total),
      kind: row.kind,
      waiting: left !== null,
      ...(correctionDue &&
        correctionDue.reduce((sum, item) => sum + decimalToCents(item.amount), 0) ===
          decimalToCents(uncorrected.get(saleId)!) && { correctionDue }),
      left,
      ...(!used &&
        cardReturns.has(saleId) && {
          cardReturns: cardReturns.get(saleId)!,
          ...(amounts.has(saleId) && { outcomeAmount: amounts.get(saleId)! }),
        }),
      outcome: used || left !== null ? null : (outcomes.get(saleId) ?? null),
      correctiveGoes:
        target === undefined
          ? null
          : await wholeCreditGoes(tx, deps, cfg, brandSaleId(saleId), target, venue),
      usedOn: used
        ? {
            table: used.table,
            ...back,
            ...(used.open && returned < row.total && { countsOnOpenBill: true as const }),
          }
        : null,
    });
  }
  return described;
}

export async function refuseLiveBookingRefund(tx: Transaction, db: Database, bookingId: string) {
  const rows = await tx
    .select({ id: refunds.id, tenderId: refunds.tenderId })
    .from(bookingAdvances)
    .innerJoin(refunds, eq(refunds.saleId, bookingAdvances.advanceSaleId))
    .where(eq(bookingAdvances.bookingId, bookingId));
  for (const row of rows)
    if (row.tenderId && tenderRefundIsLive(db, row.id))
      throw new AppError("tender.refund_in_progress", { tenderId: row.tenderId });
}

/** Core's booking-payment verbs, filed from the dashboard under `cfg` as it reads at each call. */
export function bookingAdvanceServices(
  cfg: TradingContext,
  deps: BookingAdvanceDeps & { db: Database },
): BookingAdvanceServices {
  const fromDashboard = () => ({ ...cfg, origin: jobOrigin("dashboard") });
  return {
    withIssuance: (db, fn) => withIssuanceTransaction(db, fn, deps.log),
    applySeatedAdvances: (tx, tabId, personId, saleIds) =>
      applySeatedAdvances(tx, deps, fromDashboard(), tabId, personId, saleIds),
    readBookingPaymentDelivery: async (tx, tableId) =>
      readBookingPaymentDelivery(tx, deps, (await receiptFacts(tx, tableId)).departmentId),
    issueBookingAdvance: (tx, req) => issueBookingAdvance(tx, deps, fromDashboard(), req),
    describeAdvances: (tx, saleIds) => describeAdvances(tx, deps, fromDashboard(), saleIds),
    creditBookingAdvances: (tx, req) => creditBookingAdvances(tx, deps, fromDashboard(), req),
    refuseLiveBookingRefund: (tx, id) => refuseLiveBookingRefund(tx, deps.db, id),
    refuseWaitingAdvances,
    giveBackBookingAdvance: (tx, req) => giveBackBookingAdvance(tx, deps, fromDashboard(), req),
    emailBookingAdvance: async (tx, saleId, req) => {
      const document = (await currentDocuments(tx, [saleId])).get(saleId)!;
      return requestEmailDelivery(tx, document.documentSaleId, {
        ...req,
        explainMissingContact: true,
        transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
      });
    },
  };
}
