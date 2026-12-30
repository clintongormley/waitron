import { advancesLeftWaiting } from "./booking-advance-left.js";
import { leftUnpaidPartyClosed } from "./bill-reopen-state.js";
import { partyOfOrder } from "./parties.js";
import { releaseCollection } from "./collection-release.js";
import { outsideCardDetails } from "./outside-card.js";
import { seatedReservations } from "./bill-payment-rows.js";
import type { TenderBlock, TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
import { readReceiptPresentation } from "./receipt-presentation.js";
import { readReceiptIssuer } from "./receipt-issuer.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
// Side-effect only: keeps this host's error registry (errors.ts) reachable from a file that throws
// its codes.
import "./errors.js";
import { cardOf } from "./card-details.js";
import { readReceiptPayments } from "./receipt-payments.js";
import { replayPrepayMadeHere, storePrepayMadeHere } from "./made-here.js";
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import {
  AppError,
  centsToDecimal,
  diskFullIn,
  isAppError,
  saleId as brandSaleId,
  subtractDecimal,
} from "@waitron/shared";
import {
  billPayments,
  invoiceSeries,
  saleSettlements,
  sales,
  tenders,
  withRecoverableWrite,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import { payments } from "@waitron/payments";
import { formatInvoiceNumber, settleSale } from "@waitron/core";
import type { SettleSaleTender } from "@waitron/core";
import type { FiscalBackend } from "@waitron/fiscal";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import { lateUnsentDishes } from "./working-order-late-send.js";
import { fireLines, unsentDishLines, routingOnce } from "./working-order-kitchen-fire.js";
import { readStoredOrder, toVatBreakdown } from "./stored-order-lines.js";
import { paysAfterSending } from "./working-order-context.js";
import type {
  TillSaleDeps as BaseTillSaleDeps,
  WorkingOrderStatus,
} from "./working-order-context.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
type TillSaleDeps = BaseTillSaleDeps & {
  attendance?: AttendanceRecorder;
  /**
   * Unset in suites that test no full-disk stop; unset, nothing is refused for a full disk. A live
   * boot supplies it.
   */
  disk?: DiskFullState;
};
import { type DiskFullState } from "./disk-full-state.js";
import { type DishesNotSent } from "./dish-not-sent-alert.js";
import { readIssuedSales, type IssuedSale } from "./sale-due.js";
import { ALL_MODULES, enabledBookingPayments, VENUE_SERVICE } from "./modules.js";
import { newestCustomerJoin } from "./newest-customer.js";
import { readReceiptOrder } from "./receipt-order.js";
import { receiptLines } from "./receipt-adjustments.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
import { enqueueOriginalReceipt, enqueueReceiptReprint, printerLookup } from "./receipt-print.js";
import { queueOriginal, saleReceiptLookup } from "./staged-invoice-printer.js";
import { owesOriginal } from "./owed-receipts.js";
import { billCopiesOf, wasReopened, type ReceiptCopy } from "./receipt-version.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { readFiledReceiptLines } from "./transaction-receipt.js";

export type { TenderBlock, TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
export type { ReceiptAdjustment, TillSaleLine } from "./receipt-lines.js";

export interface TillMoneyOperator {
  personId: string;
  sessionId: string;
}

export async function captureWholePayment(
  tx: Transaction,
  attendance: AttendanceRecorder | undefined,
  orderId: string,
  personId: string | undefined,
  at: Date | undefined,
): Promise<void> {
  if (attendance === undefined || personId === undefined || at === undefined) return;
  await attendance(tx, {
    source: "whole-payment",
    key: orderId,
    personId,
    kind: "payment",
    at: at.toISOString(),
    offsetMinutes: 0,
    outcome: "qualified",
  });
}

/** A receipt's QR, with the fiscal backend's words around it only when there is a QR to print. */
export function receiptQr(
  backend: FiscalBackend,
  verificationUrl: string | undefined,
): Pick<TillSaleResult, "qr" | "qrText"> {
  const qr = verificationUrl ?? "";
  if (qr === "" || backend.receiptQrText === undefined) return { qr };
  return { qr, qrText: { ...backend.receiptQrText } };
}

export async function readTenderBlock(
  tx: Transaction,
  saleId: SaleId,
  workingOrderId: string | null,
): Promise<TenderBlock> {
  const [row] = await tx
    .select({
      method: tenders.method,
      amount: tenders.amount,
      tip: tenders.tipAmount,
      cashTendered: tenders.cashTendered,
      billPaymentId: tenders.billPaymentId,
    })
    .from(tenders)
    .where(eq(tenders.saleId, saleId))
    // A sale holding a deferred line reads as deferred, whatever part payments it holds besides.
    // Two tenders can share a millisecond; a tie falls back to `rowid`, the order the rows were
    // written in.
    .orderBy(sql`${tenders.method} <> 'deferred'`, tenders.settledAt, sql`${tenders}.rowid`)
    .limit(1);
  // Invoice-first issuance legitimately precedes the tender.
  if (row === undefined) return { method: "unpaid" };
  if (row.method === "other") return { method: "other" };
  if (row.method === "deferred") return { method: "deferred" };
  const tender = {
    ...row,
    amount: centsToDecimal(row.amount),
    tip: centsToDecimal(row.tip),
    cashTendered: row.cashTendered === null ? null : centsToDecimal(row.cashTendered),
  };
  if (tender.method === "cash") {
    return {
      method: "cash",
      change: subtractDecimal(tender.cashTendered ?? tender.amount, tender.amount),
    };
  }
  const [payment] = await tx
    .select({
      externalRef: payments.externalRef,
      externalProvider: payments.externalProvider,
      externalMachine: payments.externalMachine,
    })
    .from(payments)
    .where(
      and(
        eq(payments.saleId, saleId),
        workingOrderId === null
          ? isNull(payments.workingOrderId)
          : eq(payments.workingOrderId, workingOrderId),
        eq(payments.provider, "manual"),
      ),
    )
    .limit(1);
  const [captured] = await tx
    .select(CARD_COLUMNS)
    .from(payments)
    .where(
      and(
        eq(payments.saleId, saleId),
        tender.billPaymentId === null
          ? isNull(payments.billPaymentId)
          : eq(payments.billPaymentId, tender.billPaymentId),
        // The card was charged: every capture writes `settled_at`, and a refund or a void keeps it.
        isNotNull(payments.settledAt),
      ),
    )
    .orderBy(payments.settledAt, sql`${payments}.rowid`)
    .limit(1);
  return {
    method: "card",
    charged: tender.amount,
    tip: tender.tip,
    reference: payment?.externalRef ?? null,
    ...outsideCardDetails(payment ?? {}),
    ...cardOf(captured),
  };
}

const CARD_COLUMNS = {
  scheme: payments.cardScheme,
  last4: payments.cardLast4,
  entryMode: payments.cardEntryMode,
  authCode: payments.cardAuthCode,
};

export function refuseUnavailableInvoiceRequest(invoiceType: unknown, recipient: unknown): void {
  if (invoiceType !== undefined && invoiceType !== "F1" && invoiceType !== "F2") {
    throw new AppError("management.request_invalid", { field: "invoiceType" });
  }
  if (invoiceType === "F1") throw new AppError("sale.full_invoice_unavailable", {});
  if (recipient !== undefined && recipient !== null) {
    throw new AppError("management.request_invalid", { field: "recipient" });
  }
}

/**
 * Store the receipt language a pay request sent on an existing order that has no sale yet, as its
 * own update one revision on: `working_orders_enforce_transition` refuses a placed order's language
 * changing in the update that settles it. `order` is the row as the caller read it in this
 * transaction, with nothing written to it since.
 */
export async function storeSentReceiptLanguage(
  tx: Transaction,
  workingOrderId: string,
  order: { revision: number; receiptLocale: string | null },
  language: string | undefined,
): Promise<void> {
  if (language === undefined || order.receiptLocale === language) return;
  await tx
    .update(workingOrders)
    .set({ receiptLocale: language, revision: order.revision + 1 })
    .where(eq(workingOrders.id, workingOrderId));
}

/** Reconstruct the recorded sale and persisted payment facts for original, duplicate or pay replay.
 * `justSettled`, as {@link readReceiptPayments} takes it, only from the call that settled the sale. */
export async function readSettledTicket(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  settlement: { justSettled?: boolean } = {},
): Promise<TillSaleResult> {
  await replayPrepayMadeHere(tx, cfg, workingOrderId);
  // `sales_working_order_id_key` allows at most one.
  const [issued] = await tx
    .select({
      saleId: sales.id,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      total: sales.total,
      locale: sales.locale,
      invoiceLocales: sales.invoiceLocales,
      fiscalBackend: sales.fiscalBackend,
      vatBreakdown: sales.vatBreakdown,
      correctsSaleId: sales.correctsSaleId,
      receiptDepartmentId: sales.receiptDepartmentId,
      receiptTradingName: sales.receiptTradingName,
      receiptPrintsTradingName: sales.receiptPrintsTradingName,
      advanceBookingId: workingOrders.advanceBookingId,
      settlementId: saleSettlements.id,
    })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(sales.workingOrderId, workingOrderId));

  /* v8 ignore start */
  if (issued === undefined) {
    // The settle UPDATE and the sale INSERT commit in one transaction, so this is corruption.
    throw new Error(`readSettledTicket: settled working order ${workingOrderId} has no sale`);
  }
  /* v8 ignore stop */

  const ticketLines =
    issued.advanceBookingId !== null || (await wasReopened(tx, workingOrderId))
      ? await readFiledReceiptLines(tx, issued.saleId)
      : await billReceiptLines(tx, workingOrderId, issued.saleId);

  // Reads the already-filed record; never re-files.
  const filed = await backend.filedReceiptFor(tx, brandSaleId(issued.saleId));
  if (filed === undefined && issued.fiscalBackend !== "none") {
    // Fail rather than reprint a legal receipt with an invented breakdown (§5).
    throw new Error(
      `readSettledTicket: settled working order ${workingOrderId} has no filed fiscal record`,
    );
  }

  const tender = await readTenderBlock(tx, brandSaleId(issued.saleId), workingOrderId);
  const { rows: newest } = await tx.execute<{ sale_id: string; code: string; number: number }>(
    sql`select newest_customer.id as sale_id, series.code, newest_customer.invoice_number as number
      from sales own ${newestCustomerJoin(sql`own`)}
      join invoice_series series on series.id = newest_customer.series_id
      where own.id = ${issued.saleId}`,
  );
  const newestVersion = newest[0];

  return {
    ...(await readReceiptOrder(tx, workingOrderId)),
    ...(await readReceiptPresentation(
      tx,
      { id: issued.saleId, ...issued },
      issued.locale,
      cfg.practiceMode === true,
    )),
    locale: issued.locale,
    namesLocale: issued.invoiceLocales[0]!,
    invoiceNumber: formatInvoiceNumber(issued.code, issued.number),
    // So a replay's `issuedAt` reads identically to the original's `fiscal.issuedAt.toISOString()`.
    issuedAt: new Date(issued.issuedAt).toISOString(),
    total: centsToDecimal(issued.total),
    vatBreakdown: filed === undefined ? issued.vatBreakdown : toVatBreakdown(filed.vatBreakdown),
    ...ticketLines,
    tender,
    ...(await readReceiptPayments(
      tx,
      brandSaleId(issued.saleId),
      workingOrderId,
      issued.settlementId !== null,
      { ...settlement, printed: { id: issued.saleId, total: issued.total } },
    )),
    ...receiptQr(backend, filed?.verificationUrl),
    ...(await readReceiptIssuer(backend, tx, brandSaleId(issued.saleId))),
    ...(newestVersion === undefined
      ? {}
      : {
          newestVersion: {
            saleId: newestVersion.sale_id,
            number: formatInvoiceNumber(newestVersion.code, newestVersion.number),
          },
        }),
  };
}

async function billReceiptLines(tx: Transaction, workingOrderId: string, saleId: string) {
  const stored = await readStoredOrder(tx, workingOrderId);
  return receiptLines(tx, workingOrderId, stored.gross, stored.identities, saleId);
}

/**
 * Queues the order's sale's original receipt, on a switched-off printer too, when the sale still
 * owes it and has no original job; says whether it queued one.
 */
export async function queueOwedOriginal(
  tx: Transaction,
  backend: FiscalBackend,
  cfg: OriginConfig,
  workingOrderId: string,
  personId: string | null,
): Promise<boolean> {
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, workingOrderId));
  if (sale === undefined || !(await owesOriginal(tx, sale.id))) return false;
  const ticket = await readSettledTicket(backend, tx, cfg, workingOrderId);
  return queueOriginal(tx, cfg, ticket, sale.id, personId);
}

/** Every mode only enqueues paper for an existing sale. */
export async function printSaleReceipt(
  deps: { db: Database; backend: FiscalBackend },
  cfg: OriginConfig,
  workingOrderId: string,
  mode: "original" | "duplicate" | "owed",
  { language, personId }: { language?: string; personId?: string } = {},
): Promise<void> {
  await withTransaction(deps.db, async (tx) => {
    const [existing] = await tx
      .select({ id: sales.id, locale: sales.locale })
      .from(sales)
      .where(eq(sales.workingOrderId, workingOrderId));
    if (language !== undefined && language !== existing?.locale) {
      // The sale's own language stays accepted after the venue stops offering it.
      const offered = await readOfferedReceiptLanguages(tx);
      if (!offered.includes(language)) {
        throw new AppError("management.request_invalid", { field: "language" });
      }
    }
    // No filed sale → nothing to print. This keeps `readSettledTicket`'s "no sale" throw unreachable.
    if (existing === undefined) return;
    if (mode === "owed") {
      await queueOwedOriginal(tx, deps.backend, cfg, workingOrderId, personId ?? null);
      return;
    }
    if (mode === "duplicate") {
      const { documents, owedEarlier } = await billCopiesOf(
        deps.backend,
        tx,
        cfg,
        workingOrderId,
        existing.id,
      );
      const reprint = async ({ saleId, readTicket }: ReceiptCopy) =>
        enqueueReceiptReprint(tx, cfg, await readTicket(), saleId, language, personId);
      for (const document of documents) await reprint(document);
      await deliverOwedEarlier(tx, owedEarlier, personId ?? null, reprint);
      return;
    }
    const ticket = await readSettledTicket(deps.backend, tx, cfg, workingOrderId);
    const printers = await saleReceiptLookup(tx, cfg, existing.id, printerLookup(tx, cfg.origin));
    const made = await enqueueOriginalReceipt(tx, cfg, ticket, existing.id, { personId, printers });
    // "not_queued" also covers a receipt that could not be built; only a missing printer is refused.
    if (made === "not_queued" && (await printers("receipt")) === undefined)
      throw new AppError("receipt.no_printer", {});
  });
}

export async function readOutstandingSaleForOrder(
  tx: Transaction,
  workingOrderId: string,
): Promise<IssuedSale | undefined> {
  return (await readIssuedSales(tx, [workingOrderId])).get(workingOrderId);
}

/** A placed bill cannot be changed while a provider payment could still file its sale. */
export async function refusePlacedPaymentInFlight(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<void> {
  const unfiled = await ordersWithUnfiledPayment(tx, orderIds);
  const inFlight = orderIds.find((id) => unfiled.has(id));
  if (inFlight !== undefined) {
    throw new AppError("order.payment_in_flight", { workingOrderId: inFlight });
  }
}

export async function refusePendingBookingPayment(tx: Transaction, billId: string): Promise<void> {
  if ((await seatedReservations(tx, [billId])).some(({ row }) => row.readerChoice !== "replace"))
    throw new AppError("order.payment_in_flight", { workingOrderId: billId });
}

/** Refuse while a bill's payment or refund is still moving. */
export async function refuseBillPaymentInFlight(
  tx: Transaction,
  billId: string,
  status: WorkingOrderStatus,
): Promise<void> {
  await refuseRefundInProgress(tx, [billId]);
  await refusePendingPartPayment(tx, [billId], "any");
  await refusePendingBookingPayment(tx, billId);
  if (status !== "open") await refusePlacedPaymentInFlight(tx, [billId]);
}

/**
 * Which of these orders has a payment that is, or could still become, a capture no sale records:
 * an attempt its provider has not resolved, or a capture not yet filed.
 */
export async function ordersWithUnfiledPayment(
  tx: Transaction,
  orderIds: readonly string[],
): Promise<Set<string>> {
  const rows = await tx
    .selectDistinct({ id: payments.workingOrderId })
    .from(payments)
    .leftJoin(billPayments, eq(billPayments.id, payments.billPaymentId))
    .where(
      and(
        inArray(payments.workingOrderId, [...orderIds]),
        or(
          eq(payments.state, "attempting"),
          and(
            inArray(payments.state, ["captured", "partially_refunded"]),
            isNull(payments.saleId),
            or(ne(payments.source, "customer"), isNull(payments.reconcileRemediatedAt)),
            or(isNull(billPayments.id), ne(billPayments.state, "received")),
          ),
        ),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

/**
 * Scheduled collections use their preparation time. Otherwise fire an open order’s
 * unsent dishes at payment when its service mode (prepay for
 * an order with none) is prepay, or when it is a counter order (no party) in a mode that sends
 * before payment; a party's bill in such a mode is left alone. A bill moved here from a table has
 * dishes already sent, which are not sent again. A zoned order's dish no station can take is not
 * sent and does not refuse the payment; it is returned, for the caller to raise
 * `raiseDishesNotSent` once the sale exists.
 */
export async function fireDishesAtPayment(
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
  // The order's party as the caller already read it in `tx`; omitted, it is read here.
  partyId?: string | null,
): Promise<DishesNotSent | null> {
  if ("customerPayment" in cfg) {
    const result = await releaseCollection(tx, cfg, workingOrderId, new Date());
    if (result !== undefined) return result;
  }
  const serviceContext = await VENUE_SERVICE.findOrderContext(tx, workingOrderId);
  if (serviceContext?.tablePayFirst === true) return releasePaidTableRound(tx, cfg, workingOrderId);
  if ((serviceContext?.serviceMode ?? "prepay") !== "prepay") {
    if (!paysAfterSending(serviceContext?.serviceMode)) return null;
    const party =
      partyId !== undefined
        ? partyId
        : (
            await tx
              .select({ partyId: workingOrders.partyId })
              .from(workingOrders)
              .where(eq(workingOrders.id, workingOrderId))
          )[0]!.partyId;
    if (party !== null) return null;
  }
  const unsent = await unsentDishLines(tx, workingOrderId);
  const routing = routingOnce(tx, new Date());
  await lateUnsentDishes(tx, workingOrderId, unsent, "mark", routing);
  const unrouted = await fireLines(tx, cfg, workingOrderId, unsent, {
    unroutable: "skip",
    routing,
  });
  await storePrepayMadeHere(tx, workingOrderId, [...(cfg.madeHereSink ?? [])]);
  return unrouted.length === 0 ? null : { dishes: unrouted };
}

/** Keep an already recorded payment if a kitchen refusal rolls back the release. */
export async function releasePaidTableRound(
  tx: Transaction,
  cfg: TradingContext,
  workingOrderId: string,
): Promise<DishesNotSent | null> {
  const lines = await unsentDishLines(tx, workingOrderId, "ungrouped");
  if (lines.length === 0) return null;
  const partyId = await partyOfOrder(tx, workingOrderId);
  if (partyId && (await leftUnpaidPartyClosed(tx, workingOrderId, partyId))) return null;
  const madeHereSink = new Set<string>();
  const outcome = await withRecoverableWrite(
    tx,
    async () => {
      const routing = routingOnce(tx, new Date());
      await lateUnsentDishes(tx, workingOrderId, lines, "mark", routing);
      const unrouted = await fireLines(
        tx,
        { ...cfg, madeHereSink },
        workingOrderId,
        lines.map((line) => ({ ...line, release: true })),
        { routing, paymentRelease: true, unroutable: "skip" },
      );
      return { unrouted };
    },
    (error): { notSent: DishesNotSent } => {
      if (
        !isAppError(error) ||
        diskFullIn(error) ||
        !["station.no_default", "allergy.unanswered"].includes(error.code)
      )
        throw error;
      return {
        notSent: {
          dishes: lines.filter((line) => line.productId !== null),
          ...(error.code === "allergy.unanswered" ? { allergyUnanswered: true } : {}),
        },
      };
    },
  );
  if ("notSent" in outcome) return outcome.notSent;
  for (const id of madeHereSink) cfg.madeHereSink?.add(id);
  const { unrouted } = outcome;
  return unrouted.length === 0 ? null : { dishes: unrouted };
}

/** Close a bill whose issued sale owes nothing without taking a tender. */
export async function settleIssuedOwingNothing(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "clock" | "log">,
  workingOrderId: string,
  saleId: SaleId,
): Promise<void> {
  await settleIssuedOrder(tx, { workingOrderId, saleId }, [], deps.clock.now().instant, deps.log);
}

export async function completePrepaidBooking(tx: Transaction, billId: string) {
  const payment = await tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, billId), eq(billPayments.method, "booking_advance")))
    .get();
  if (payment)
    for (const seat of enabledBookingPayments(ALL_MODULES))
      await seat.completeSeatedBill(
        tx,
        billId,
        async (ids) => (await advancesLeftWaiting(tx, ids)).size > 0,
      );
}

export async function recordTableSettlement(tx: Transaction, billId: string) {
  await tx.run(sql`insert into bill_departures (bill_id, party_id, kind)
    select id, party_id, 'settlement' from working_orders
    where id = ${billId} and party_id is not null`);
  await completePrepaidBooking(tx, billId);
}

/**
 * Settle an order's issued sale with these tenders and mark the order settled. `label` is for a
 * sale issued in this transaction: a presented order's label changes only as it settles.
 */
export async function settleIssuedOrder(
  tx: Transaction,
  order: {
    workingOrderId: string;
    saleId: SaleId;
    label?: string | null;
    paid?: boolean;
    /** Settled by payments covering it: see {@link clearBillRequestIfPaid}. */
    paidInFull?: true;
  },
  tenders: SettleSaleTender[],
  settledAt: Date,
  log: TillSaleDeps["log"],
): Promise<void> {
  await settleSale(tx, { saleId: order.saleId, tenders });
  await tx
    .update(workingOrders)
    .set({
      ...(order.label === undefined ? {} : { label: order.label }),
      unplaced: false,
      status: "settled",
      settledAt: settledAt.toISOString(),
    })
    .where(eq(workingOrders.id, order.workingOrderId));
  await recordTableSettlement(tx, order.workingOrderId);
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [order.workingOrderId]);
  await clearBillRequestIfPaid(
    tx,
    order.workingOrderId,
    log,
    order.paid === undefined
      ? undefined
      : {
          at: settledAt.toISOString(),
          paid: order.paid,
          ...(order.paidInFull ? { paidInFull: true as const } : {}),
        },
  );
}

export async function reprintSale(
  deps: { db: Database; backend: FiscalBackend },
  cfg: OriginConfig,
  workingOrderId: string,
  language?: string,
  personId?: string,
): Promise<void> {
  await printSaleReceipt(deps, cfg, workingOrderId, "duplicate", { language, personId });
}
