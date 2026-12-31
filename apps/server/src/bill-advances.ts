import { hasInvoice } from "./sent-order-open.js";
import { refundableOf } from "./bill-balance.js";
import { advancesTakenOff, readPaymentRows } from "./bill-payment-rows.js";
import { deductedHereSql, refundsOfPayments, spentOnReopeningSql } from "./closed-bill-money.js";
import { reopenedMoneyAt, waitingAdvanceRefundSql } from "./reopened-bill-money.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { deliverCustomerReceipt, type CustomerPaymentConfig } from "./bill-payment-customer.js";
import type { BillPaymentMethod } from "./bill-payment-method.js";
import { paymentStaffId } from "./request-config.js";
import "./errors.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  billAdvances,
  billPayments,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  invoiceSeries,
  standingDocumentId,
  returnedRows,
  sales,
  refunds,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber, recordSale, settleSale } from "@waitron/core";
import { prepareIssueClock, readIssueZone } from "@waitron/fiscal";
import { rateLines, readVenueVatRates, splitGross, type PricedLines } from "@waitron/menu";
import { findPaymentByBillPayment, associatePaymentWithSale } from "@waitron/payments";
import { receiptLabelsFor } from "@waitron/country-packs";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  localCalendarDate,
  subtractDecimal,
  sumDecimals,
  timeZoneOffsetMinutes,
  type Decimal,
} from "@waitron/shared";
import type { AdvanceCredit, AdvanceGroup } from "./advance-deduction.js";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { money } from "./bill-allocation.js";
import { pinnedAt, type IssueAdvances } from "./issue-moment.js";
import { saleReceiptFacts } from "./receipt-guests.js";
import { enqueueOriginalReceipt, type PrinterLookup } from "./receipt-print.js";
import { recordUndeliveredUnlessPrintable } from "./receipt-undelivered.js";
import { readReceiptOrder } from "./receipt-order.js";
import { optionalDocument } from "./optional-document.js";
import { cardSaleMoment } from "./sale-day.js";
import { readSaleOperationDescription } from "./sale-operation-description.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { reserveStagedInvoiceDelivery } from "./invoice-choice-delivery.js";
import { paymentInvoiceChoice } from "./bill-payment-invoice.js";
import { selectOrderInvoice } from "./invoice-selection.js";
import { saleReceiptLookup } from "./staged-invoice-printer.js";
import { saleLanguageFor } from "./venue-locale.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";

type PaymentRow = typeof billPayments.$inferSelect;

/**
 * One "payment on account" line of `amount` at the venue's dine-in rate on `on`, named by
 * `lineText` in English and described in each of `invoiceLocales`.
 */
export async function paymentOnAccountLines(
  tx: Transaction,
  lineText: (locale: string) => string,
  invoiceLocales: readonly string[],
  amount: Decimal,
  on: string,
): Promise<PricedLines> {
  const { dineIn } = await readVenueVatRates(tx);
  return rateLines(
    {
      lines: [
        {
          lineNo: 1,
          name: lineText("en-GB"),
          descriptions: Object.fromEntries(
            invoiceLocales.map((locale) => [locale, lineText(locale)]),
          ),
          optionSnapshots: [],
          quantity: "1",
          category: null,
          unitName: null,
          unitPrecision: null,
          parentLineNo: null,
          variantName: null,
          variantDescriptions: null,
          variantKitchenName: null,
          kitchenName: null,
          advanceRole: "payment_on_account",
          vatRates: dineIn,
          grossUnitPrice: amount,
          lineGross: amount,
        },
      ],
      total: amount,
    },
    on,
  );
}

/**
 * The advance invoice of a received bill payment whose payer wants their own receipt: one line of
 * its applied money at the area's dine-in rate on the payment's local day, of the invoice kind and
 * customer stored on the payment, settled by one tender carrying the payment's money and tip, linked
 * to its bill in `bill_advances`, and sent as the payment chose, else queued on the receipt printer
 * `printers` resolves, else recorded as not delivered unless its device can still print it.
 */
export async function issueAdvance(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock" | "log">,
  cfg: (DeviceRequestConfig & { printers: PrinterLookup }) | CustomerPaymentConfig,
  payment: PaymentRow,
): Promise<{ saleId: string }> {
  const workingOrderId = payment.workingOrderId;
  const applied = centsToDecimal(payment.applied);
  const tip = centsToDecimal(payment.tip);
  const receivedAt = new Date(payment.receivedAt!);
  const card = await findPaymentByBillPayment(tx, payment.id);
  const movedAt = new Date((card && cardSaleMoment(card)) ?? receivedAt);

  const clock = await prepareIssueClock(tx, cfg, deps.clock);
  const reading = clock.now();
  deps.backend.assertRecordableAt(reading);
  const zone = await readIssueZone(tx, cfg);
  const paidOn = localCalendarDate(movedAt, timeZoneOffsetMinutes(zone, movedAt));

  const [order] = await tx
    .select({
      receiptLocale: workingOrders.receiptLocale,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  const language = await saleLanguageFor(tx, order!.receiptLocale ?? undefined, {
    log: deps.log,
    workingOrderId,
  });
  const lineText = (locale: string) => receiptLabelsFor(locale).paymentOnAccount;
  const priced = await paymentOnAccountLines(
    tx,
    lineText,
    language.invoiceLocales,
    applied,
    paidOn,
  );

  const selected = await selectOrderInvoice(
    tx,
    deps.backend,
    cfg,
    workingOrderId,
    applied,
    "customerPayment" in cfg ? undefined : paymentInvoiceChoice(payment, order!.receiptLocale),
  );
  const { saleId } = await recordSale(tx, deps.backend, {
    receipt: await saleReceiptFacts(tx, workingOrderId, null, null),
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    ...selected.sale,
    operationDescription:
      (await readSaleOperationDescription(tx, cfg, { kind: "order", orderId: workingOrderId })) ===
      ""
        ? ""
        : lineText("es-ES"),
    ...language,
    total: priced.total,
    lines: priced.lines,
    vatBreakdown: priced.vatBreakdown,
    clock: pinnedAt(clock, reading),
    operatorId: "customerPayment" in cfg ? undefined : paymentStaffId(payment),
    settlement: { kind: "deferred" },
  });
  await settleSale(tx, {
    saleId,
    tenders: [
      {
        method: payment.method,
        amount: money(addDecimal(applied, tip)),
        tipAmount: money(tip),
        cashTendered: payment.tendered === null ? null : centsToDecimal(payment.tendered),
        settledAt: receivedAt,
        billPaymentId: payment.id,
      },
    ],
  });
  const { orderLabel } = await readReceiptOrder(tx, workingOrderId, { atIssuance: true });
  await tx
    .insert(billAdvances)
    .values({ workingOrderId, advanceSaleId: saleId, billPaymentId: payment.id, orderLabel });
  if (card !== undefined)
    await associatePaymentWithSale(tx, {
      provider: card.provider,
      paymentRef: card.paymentRef,
      saleId,
    });
  if ("customerPayment" in cfg) {
    await deliverCustomerReceipt(tx, deps, cfg, saleId);
    return { saleId };
  }
  const { printers } = cfg;
  if ((await reserveStagedInvoiceDelivery(tx, saleId)) === true) return { saleId };
  const printed = await optionalDocument(tx, "enqueueAdvanceReceipt", saleId, async () => {
    // Built as Find a bill's copy is, so a duplicate prints what the original printed.
    const ticket = await readTransactionReceipt(deps.backend, tx, cfg, saleId);
    const made = await enqueueOriginalReceipt(tx, cfg, ticket, saleId, {
      printers: await saleReceiptLookup(tx, cfg, saleId, printers),
      personId: paymentStaffId(payment),
    });
    return typeof made === "object";
  });
  if (printed !== true)
    await recordUndeliveredUnlessPrintable(
      tx,
      cfg,
      { id: saleId, full: selected.invoiceType === "F1" },
      payment.requestedBy,
      printers,
    );
  return { saleId };
}

/**
 * True for a `bill_payments` row of the query that paid no advance, whose money is on its bill
 * rather than on an advance's own ticket or invoice. `${billPayments}.id` renders table-qualified, so the
 * subquery's own table cannot capture a bare `"id"`.
 */
export const paidNoAdvance = sql`not exists (select 1 from ${billAdvances} where ${billAdvances.billPaymentId} = ${billPayments}.id)`;

/** Links a booking's payment, `advanceSaleId`, or an advance the old box issued, to the bill payment
 * that takes it off its bill. No receipt heading is known here. */
export async function linkBookingAdvance(
  tx: Transaction,
  payment: { workingOrderId: string; billPaymentId: string },
  advanceSaleId: string,
): Promise<void> {
  await tx.insert(billAdvances).values({ ...payment, advanceSaleId, orderLabel: null });
}

/** An advance's own ticket or invoice, as printed: its number, local issue day, total and VAT breakdown. */
export interface AdvanceTicket {
  invoiceNumber: string;
  kind: "ticket" | "full";
  issuedOn: string;
  total: Decimal;
  vatBreakdown: (typeof sales.$inferSelect)["vatBreakdown"];
}

/** What the bill payment that paid an advance holds on its bill. */
export interface AdvancePaymentMoney {
  bookingRecord?: { at: string; operatorId: string | null };
  /** The advance's own sale. */
  saleId: string;
  /** Keep the difference took less off the bill than the booking paid: none of it is given back. */
  keptPart: boolean;
  /** Once the advance's receipt was made a full invoice: that invoice's sale, which `ticket`
   * shows and Refund opens; the money stays on `saleId`. */
  fullInvoiceSaleId?: string;
  ticket: AdvanceTicket;
  /** A booking refund from the old box reduces a zeroed advance's payment only once the
   * receipt stops deducting it. On reopening, money spent on another bill pays nothing here. */
  left: Decimal;
  /** Still part of the issued advance until the correction is filed. */
  waitingTip?: Decimal;
  /** The tips, in cents, of the completed `refunds` against its tender on the advance. */
  tipGivenBack: number;
  /** Refunded cents still included in `left` outside an invoice correction. */
  givenBack: number;
  /** A late card refund that the advance can no longer cover with a correction. */
  lateRefund?: number;
}

/** The named bills' advances, each with its correctives (`correctivesOf`) included, oldest first
 * (a bill with none is absent from `credits`), and by the bill payment that paid each. A bill's
 * advances are those whose payment is on it: a reopen moves the payment, not the advance's row. */
export interface BillAdvances {
  credits: Map<string, AdvanceCredit[]>;
  payments: Map<string, AdvancePaymentMoney>;
}

const fullInvoiceSales = alias(sales, "full_invoice_sales");
const fullInvoiceSeries = alias(invoiceSeries, "full_invoice_series");

/** {@link BillAdvances} of these bills. */
export async function readBillAdvances(
  tx: Transaction,
  workingOrderIds: readonly string[],
): Promise<BillAdvances> {
  const credits: BillAdvances["credits"] = new Map();
  const payments = new Map<string, AdvancePaymentMoney>();
  if (workingOrderIds.length === 0) return { credits, payments };
  const advances = await tx
    .select({
      workingOrderId: billPayments.workingOrderId,
      billPaymentId: billAdvances.billPaymentId,
      applied: billPayments.applied,
      spentElsewhere: sql<number>`case when ${billPayments.method} = 'booking_advance'
        then ${spentOnReopeningSql(sql`${sales.id}`, sql`${billPayments.workingOrderId}`)}
        else 0 end`,
      deducted: deductedHereSql(sql`${sales.id}`, sql`${billPayments.workingOrderId}`),
      kept: keptOfPaymentSql,
      waitingTip: sql<number>`(select coalesce(sum(k.amount), 0) from bill_kept_tips k
        join invoice_corrections c on c.id = k.invoice_correction_id
        where k.bill_payment_id = ${billPayments}.id and c.state = 'open')`.mapWith(Number),
      method: billPayments.method,
      saleId: sales.id,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      operatorId: sales.operatorId,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      taxId: sales.counterpartyTaxId,
      fullInvoice: {
        saleId: fullInvoiceSales.id,
        number: fullInvoiceSales.invoiceNumber,
        issuedAt: fullInvoiceSales.issuedAt,
        issuedOffsetMinutes: fullInvoiceSales.issuedOffsetMinutes,
        total: fullInvoiceSales.total,
        vatBreakdown: fullInvoiceSales.vatBreakdown,
      },
      fullInvoiceCode: fullInvoiceSeries.code,
    })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(sales, eq(sales.id, billAdvances.advanceSaleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(
      fullInvoiceSales,
      eq(fullInvoiceSales.id, standingDocumentId(sql`${sales.id}`, "invoice")),
    )
    .leftJoin(fullInvoiceSeries, eq(fullInvoiceSeries.id, fullInvoiceSales.seriesId))
    .where(inArray(billPayments.workingOrderId, [...workingOrderIds]))
    .orderBy(sales.issuedAt, sales.invoiceNumber, sales.id);
  if (advances.length === 0) return { credits, payments };
  const own = await advanceOwnGroups(
    tx,
    advances.map((advance) => advance.saleId),
  );
  const late = sql`${refunds.lateRefundOf} is not null`;
  const credited = sql`case when ${late} then ${invoiceCorrections.gross} else ${refunds.appliedAmount} end`;
  const refundsBack = await tx
    .select({
      saleId: refunds.saleId,
      returned:
        sql<number>`sum(case when ${returnedRows.rowId} is not null then ${refunds.appliedAmount} else 0 end)`.mapWith(
          Number,
        ),
      tips: sql<number>`sum(${refunds.tipAmount})`.mapWith(Number),
      filed:
        sql<number>`sum(case when ${invoiceCorrections.state} = 'filed' then ${credited} else 0 end)`.mapWith(
          Number,
        ),
      late: sql<number>`sum(case when ${late} and ${invoiceCorrections.state}='filed' then ${refunds.appliedAmount}-${credited}
        when (${refunds.failedAt} is not null and ${invoiceCorrections.state} = 'discarded')
        or (${late} and not exists (select 1 from returned_rows where row_id=${refunds.id})
          and coalesce(${invoiceCorrections.state},'') <> 'filed')
        then ${refunds.appliedAmount} else 0 end)`.mapWith(Number),
      plain:
        sql<number>`sum(case when ${invoiceCorrectionRefunds.id} is null then ${refunds.appliedAmount} else 0 end)`.mapWith(
          Number,
        ),
    })
    .from(refunds)
    .leftJoin(returnedRows, eq(returnedRows.rowId, refunds.id))
    .leftJoin(invoiceCorrectionRefunds, eq(invoiceCorrectionRefunds.tenderRefundId, refunds.id))
    .leftJoin(
      invoiceCorrections,
      eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
    )
    .where(
      and(
        inArray(
          refunds.saleId,
          advances.map((advance) => advance.saleId),
        ),
        eq(refunds.state, "completed"),
      ),
    )
    .groupBy(refunds.saleId);

  for (const advance of advances) {
    const { groups, gross } = keptCredit(
      advance.spentElsewhere ? { ...advance, applied: 0, kept: 0 } : advance,
      own.get(advance.saleId)!,
    );
    // Once the advance's receipt is made a full invoice, the payer holds that invoice: it names
    // the ticket, while the money stays keyed on the receipt.
    const paper =
      advance.fullInvoice === null
        ? advance
        : { ...advance.fullInvoice, code: advance.fullInvoiceCode! };
    const invoiceNumber = formatInvoiceNumber(paper.code, paper.number);
    const list = credits.get(advance.workingOrderId) ?? [];
    list.push({
      saleId: advance.saleId,
      invoiceNumber,
      issuedAt: paper.issuedAt,
      groups,
      gross,
    });
    credits.set(advance.workingOrderId, list);
    const givenBack = refundsBack.find((row) => row.saleId === advance.saleId);
    const returnedBack =
      advance.method === "booking_advance" && compareDecimal(gross, ZERO) === 0 && !advance.deducted
        ? (givenBack?.returned ?? 0)
        : 0;
    payments.set(advance.billPaymentId, {
      saleId: advance.saleId,
      ...(advance.method === "booking_advance" && {
        bookingRecord: { at: advance.issuedAt, operatorId: advance.operatorId },
      }),
      keptPart: tookLessThanPaid(advance),
      ...(advance.waitingTip > 0 && { waitingTip: centsToDecimal(advance.waitingTip) }),
      ...(advance.fullInvoice === null ? {} : { fullInvoiceSaleId: advance.fullInvoice.saleId }),
      ticket: {
        invoiceNumber,
        kind: advance.fullInvoice === null && advance.taxId === null ? "ticket" : "full",
        issuedOn: localCalendarDate(new Date(paper.issuedAt), paper.issuedOffsetMinutes),
        total: centsToDecimal(paper.total),
        vatBreakdown: paper.vatBreakdown,
      },
      // A backed-out advance can still pay the invoice that took it off, even at zero credit.
      left: advance.spentElsewhere
        ? ZERO
        : compareDecimal(gross, ZERO) === 0
          ? centsToDecimal(Math.max(0, advance.applied - (givenBack?.filed ?? 0) - returnedBack))
          : gross,
      tipGivenBack: givenBack?.tips ?? 0,
      givenBack: (givenBack?.plain ?? 0) - returnedBack,
      ...(givenBack?.late && { lateRefund: givenBack.late }),
    });
  }
  return { credits, payments };
}

// A tip reduces applied immediately. Its correction reduces the receipt on filing.
// Only Keep the difference caps the credit below the receipt’s remaining amount.
function keptCredit(
  advance: { method: string; applied: number; kept: number },
  own: { groups: AdvanceGroup[]; gross: Decimal },
): { groups: AdvanceGroup[]; gross: Decimal } {
  const applied = centsToDecimal(advance.applied + advance.kept);
  if (advance.method !== "booking_advance" || compareDecimal(applied, own.gross) >= 0) return own;
  const rate = own.groups[0]!.rate;
  return { groups: [{ rate, ...splitGross(applied, rate) }], gross: applied };
}

/** The tips staff kept from the payment of the query, in cents: a bill took them off with the rest. */
export const keptOfPaymentSql =
  sql<number>`(select coalesce(sum(k.amount), 0) from bill_kept_tips k where k.bill_payment_id = ${billPayments}.id)`.mapWith(
    Number,
  );

/** Whether Keep the difference took a booking's payment off its bill for less than it paid. */
export function tookLessThanPaid(advance: {
  method: BillPaymentMethod;
  applied: number;
  /** {@link keptOfPaymentSql}. */
  kept: number;
  total: number;
}): boolean {
  return advance.method === "booking_advance" && advance.applied + advance.kept < advance.total;
}

/** Only a reopened bill counts a refund before its correction is filed. */
export async function refuseBelowAdvances(
  tx: Transaction,
  billId: string,
  left: () => Promise<Decimal>,
  edit?: "adjustment",
): Promise<void> {
  const advances = await readBillAdvances(tx, [billId]);
  const credits = advances.credits.get(billId);
  if (credits === undefined) return;
  const remaining = await left();
  let waiting = sumDecimals(
    [...advances.payments.values()].map((payment) => payment.waitingTip ?? ZERO),
  );
  if (await isReopenedIn(tx, null, billId)) {
    const { rows } = await readPaymentRows(tx, [billId]);
    const isKept = (row: { id: string }) => advances.payments.get(row.id)?.keptPart === true;
    const kept = rows.filter(isKept);
    if (kept.length > 0) {
      const refunds = await refundsOfPayments(
        tx,
        rows.map((row) => row.id),
      );
      const held = rows
        .filter((row) => !isKept(row))
        .map((row) => {
          const own = refunds.filter((r) => r.paymentId === row.id && r.state === "completed");
          return refundableOf(row, own, undefined).applied;
        });
      const due = subtractDecimal(remaining, advancesTakenOff(advances, billId));
      const { owed } = (await reopenedMoneyAt(tx, billId, due))!;
      const booking = sumDecimals(kept.map((row) => advances.payments.get(row.id)!.left));
      const worth = sumDecimals([booking, ...held, centsToDecimal(owed)]);
      if (compareDecimal(worth, booking) < 0)
        throw new AppError("advance.exceeds_bill", {
          mealTotal: compareDecimal(worth, ZERO) < 0 ? ZERO : worth,
          advances: booking,
        });
    }
    if (edit === "adjustment") return;
    const row = await tx.get<{ cents: number }>(
      sql`select ${waitingAdvanceRefundSql(sql`${billId}`)} as cents`,
    );
    waiting = centsToDecimal(row.cents);
  }
  const adjustable = await advancesBeforeIssue(tx, billId);
  for (const payment of advances.payments.values())
    if (payment.keptPart) adjustable.delete(payment.saleId);
  const protectedCredits =
    adjustable.size === 0 || (await advanceWithOpenCorrection(tx, billId))
      ? credits
      : credits.filter((credit) => !adjustable.has(credit.saleId));
  const credited = subtractDecimal(
    sumDecimals(protectedCredits.map((credit) => credit.gross)),
    waiting,
  );
  const excess = subtractDecimal(credited, remaining);
  if (compareDecimal(excess, ZERO) <= 0) return;
  throw new AppError("bill.below_advances", {
    workingOrderId: billId,
    advances: money(credited),
    excess: money(excess),
  });
}

// Reopening a printed bill can move the payment to a new order. Its advance stays on the original.
export async function advancesBeforeIssue(tx: Transaction, billId: string) {
  if (await hasInvoice(tx, billId)) return new Set<string>();
  const guests = await tx
    .select({ id: billAdvances.advanceSaleId })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .where(
      and(
        eq(billAdvances.workingOrderId, billId),
        eq(billPayments.workingOrderId, billId),
        eq(billPayments.state, "received"),
      ),
    );
  return new Set(guests.map((row) => row.id));
}

/** The payment of the advance `saleId` and the bill it is on; undefined when `saleId` is no advance. */
export async function billOfAdvance(tx: Transaction, saleId: string) {
  const [advance] = await tx
    .select({
      workingOrderId: billPayments.workingOrderId,
      billPaymentId: billPayments.id,
      method: billPayments.method,
    })
    .from(billAdvances)
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .where(eq(billAdvances.advanceSaleId, saleId));
  return advance;
}

/**
 * The first advance on the bill `workingOrderId` with a correction still open, which could yet file
 * a corrective on it after the bill's invoice took it off by its filed figures. A correction with
 * a refund pending stays open.
 */
export async function advanceWithOpenCorrection(
  tx: Transaction,
  workingOrderId: string,
): Promise<{ saleId: string; invoiceNumber: string } | undefined> {
  const [open] = await tx
    .select({ saleId: sales.id, code: invoiceSeries.code, number: sales.invoiceNumber })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(sales, eq(sales.id, billAdvances.advanceSaleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .innerJoin(
      invoiceCorrections,
      and(eq(invoiceCorrections.originalSaleId, sales.id), eq(invoiceCorrections.state, "open")),
    )
    .where(eq(billPayments.workingOrderId, workingOrderId))
    .orderBy(sales.issuedAt, sales.invoiceNumber)
    .limit(1);
  return open === undefined
    ? undefined
    : { saleId: open.saleId, invoiceNumber: formatInvoiceNumber(open.code, open.number) };
}

/** Refuses `advance.correction_open` while {@link advanceWithOpenCorrection} finds one. */
export async function refuseWhileAdvanceCorrectionOpen(
  tx: Transaction,
  workingOrderId: string,
): Promise<void> {
  const open = await advanceWithOpenCorrection(tx, workingOrderId);
  if (open !== undefined)
    throw new AppError("advance.correction_open", { workingOrderId, ...open });
}

/**
 * What the bill's invoice takes off: its advances `credits` as they stand, worded in `languages`,
 * the invoice languages `saleLanguageFor` files the invoice in.
 */
export function advancesToTakeOff(
  credits: readonly AdvanceCredit[] | undefined,
  languages: readonly string[],
): IssueAdvances {
  return { credits: credits ?? [], languages };
}

const ZERO = decimal("0.00");
