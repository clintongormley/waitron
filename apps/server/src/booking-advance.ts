import { randomUUID } from "node:crypto";
import { ZERO } from "./bill-allocation.js";
import "./errors.js";
import { recordBookingCash } from "./booking-drawer.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { advancePlacesOf, refundDrawers } from "./refund-drawers.js";
import { and, eq, inArray, sql, sum } from "drizzle-orm";
import {
  advanceOutcomes,
  advancePlaces,
  allocateOrderNumber,
  billAdvances,
  billPayments,
  diningTables,
  orderTableLabels,
  refunds,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { correctionTargetsFor, withIssuanceTransaction } from "@waitron/core";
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
  type Decimal,
} from "@waitron/shared";
import { applySeatedAdvances } from "./booking-advance-take-off.js";
import {
  advancesLeftHere,
  advancesUsedElsewhere,
  currentDocuments,
} from "./booking-advance-left.js";
import { recordPaymentReceipt } from "./bill-advances.js";
import { paymentInvoiceChoice } from "./bill-payment-invoice.js";
import { checkBookingDelivery, readBookingPaymentDelivery } from "./booking-payment-delivery.js";
import { wholeCreditGoes } from "./cancel-credit.js";
import { sendFiledInvoice } from "./corrective-delivery.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import {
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

/** The booking's payment, received `at`, on a bill of its own that is settled as it is made and holds
 * the payment until its guests have a bill. That bill gets no party, dishes, receipt or order event:
 * any of them would list it among the orders (`LISTED_BILL`). */
async function receiveOnOwnBill(
  tx: Transaction,
  cfg: SaleOriginConfig,
  req: IssueBookingAdvanceRequest,
  at: string,
) {
  const { source, deviceId } = cfg.origin;
  const [bill] = await tx
    .insert(workingOrders)
    .values({
      source,
      deviceId,
      nodeId: cfg.nodeId,
      orderNumber: await allocateOrderNumber(tx),
      status: "settled",
      dining: "eat_in",
      openedAt: at,
      trustedOpenedAt: at,
      settledAt: at,
    })
    .returning({ id: workingOrders.id });
  const recipient = req.invoice.kind === "full" ? req.invoice.recipient : null;
  const applied = decimalToCents(req.amount);
  const inCash = req.place !== "outside_waitron";
  const [payment] = await tx
    .insert(billPayments)
    .values({
      workingOrderId: bill!.id,
      bookingId: req.bookingId,
      submissionId: randomUUID(),
      fingerprint: `booking:${req.bookingId}`,
      kind: "contribution",
      method: inCash ? "cash" : "outside_waitron",
      applied,
      tendered: inCash ? applied : null,
      state: "received",
      requestedBy: req.operatorId,
      source,
      deviceId,
      createdAt: at,
      receivedAt: at,
      ownReceipt: true,
      invoiceType: recipient === null ? "F2" : "F1",
      ...recipientColumns(recipient),
    })
    .returning();
  return payment!;
}

/**
 * A booking's payment before its day: one line of `amount` at the dine-in rate of the day it
 * arrived, filed from the dashboard with that day as its operation date, settled by the tender of
 * the payment {@link receiveOnOwnBill} stores. A `req.delivery` this box cannot use is refused before anything is
 * filed; a filed payment whose document then reaches nobody stays filed, its document listed.
 */
export async function issueBookingAdvance(
  tx: Transaction,
  deps: BookingAdvanceDeps,
  cfg: SaleOriginConfig,
  req: IssueBookingAdvanceRequest,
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
  const document = req.invoice.kind === "full" ? "invoice" : "receipt";
  const receipt = await receiptFacts(tx, req.tableId);
  const printer = await checkBookingDelivery(
    tx,
    deps,
    receipt.departmentId,
    document,
    req.delivery,
  );
  const configured = await readSaleOperationDescription(tx, cfg, {
    kind: "department",
    departmentId: receipt.departmentId,
  });
  const payment = await receiveOnOwnBill(tx, cfg, req, reading.instant.toISOString());
  const { saleId } = await recordPaymentReceipt(tx, deps, cfg, payment, {
    lineText: (locale) => bookingLineText(locale, req),
    language,
    paidOn: req.receivedOn,
    receipt: { ...receipt, guestCount: null },
    described: configured !== "",
    operationDate: req.receivedOn,
    clock: pinnedAt(clock, reading),
    choice: paymentInvoiceChoice(payment, null),
  });
  await tx
    .insert(advancePlaces)
    .values({ advanceSaleId: saleId, printerId, note: printerId === null ? req.note : null });
  if (printerId !== null)
    await recordBookingCash(tx, {
      printerId,
      saleId,
      payment,
      nodeId: cfg.nodeId,
      personId: req.operatorId,
      receivedOn: req.receivedOn,
      today,
    });
  if (req.delivery?.medium === "email")
    await sendFiledInvoice(
      tx,
      deps,
      cfg,
      {
        operation: "emailBookingPayment",
        requestKey: `issuance:${saleId}`,
        personId: req.operatorId,
      },
      saleId,
      req.delivery,
    );
  else if (document === "receipt")
    await printOnVenueReceiptPrinter(tx, deps, cfg, saleId, req.operatorId, printer);
  else await printOnVenueInvoicePrinter(tx, deps, cfg, saleId, req.operatorId, printer);
  return { saleId };
}

// A refund after a bill took the payment off has no refundId here. It appears on the bill line.
async function outcomesOf(tx: Transaction, saleIds: readonly string[]) {
  const rows = await tx
    .select({
      saleId: advanceOutcomes.advanceSaleId,
      kind: advanceOutcomes.outcome,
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
    );
  const drawers = await refundDrawers(
    tx,
    rows.flatMap((row) => (row.refundId ? [row.refundId] : [])),
    Date.now(),
  );
  const outcomes = new Map<string, DescribedAdvance["outcome"]>();
  for (const row of rows) {
    const on = localCalendarDate(new Date(row.issuedAt), row.offset);
    if (row.kind === "kept") outcomes.set(row.saleId, { kind: "kept", on });
    else if (row.refundId)
      outcomes.set(row.saleId, {
        kind: "given_back",
        on,
        ...(row.note && { note: row.note }),
        place: row.method === "outside_waitron" ? "outside_waitron" : drawers!.get(row.refundId)!,
      });
  }
  return outcomes;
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
  const back = new Map<string | null, { refunded?: Decimal; refundedOutside?: Decimal }>();
  for (const { saleId, method, amount } of rows)
    back.set(saleId, {
      ...back.get(saleId),
      [method === "outside_waitron" ? "refundedOutside" : "refunded"]: centsToDecimal(amount),
    });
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
  const waiting = await advancesLeftHere(tx, saleIds);
  const places = await advancePlacesOf(tx, saleIds, Date.now());
  const outcomes = await outcomesOf(tx, saleIds);
  const billTables = await billTablesOf(tx, saleIds);
  for (const id of await advancesUsedElsewhere(tx, saleIds)) {
    waiting.delete(id);
    if (!billTables.has(id) && !outcomes.has(id)) billTables.set(id, { table: null, open: false });
  }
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
      decimalToCents(back?.refunded ?? ZERO) + decimalToCents(back?.refundedOutside ?? ZERO);
    described.push({
      saleId,
      ...places.get(saleId)!,
      documentSaleId: row.documentSaleId,
      invoiceNumber: row.invoiceNumber,
      issuedOn: localCalendarDate(new Date(row.issuedAt), row.offset),
      total: centsToDecimal(row.total),
      kind: row.kind,
      waiting: left !== null,
      left,
      outcome: used ? null : (outcomes.get(saleId) ?? null),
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

/** Core's booking-payment verbs, filed from the dashboard under `cfg` as it reads at each call. */
export function bookingAdvanceServices(
  cfg: TradingContext,
  deps: BookingAdvanceDeps,
): BookingAdvanceServices {
  const fromDashboard = (): SaleOriginConfig => ({ ...cfg, origin: jobOrigin("dashboard") });
  return {
    withIssuance: (db, fn) => withIssuanceTransaction(db, fn, deps.log),
    applySeatedAdvances: (tx, tabId, personId, saleIds) =>
      applySeatedAdvances(tx, deps, fromDashboard(), tabId, personId, saleIds),
    readBookingPaymentDelivery: async (tx, tableId) =>
      readBookingPaymentDelivery(tx, deps, (await receiptFacts(tx, tableId)).departmentId),
    issueBookingAdvance: (tx, req) => issueBookingAdvance(tx, deps, fromDashboard(), req),
    describeAdvances: (tx, saleIds) => describeAdvances(tx, deps, fromDashboard(), saleIds),
    creditBookingAdvances: (tx, req) => creditBookingAdvances(tx, deps, fromDashboard(), req),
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
