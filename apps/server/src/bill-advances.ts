import { hasInvoice } from "./sent-order-open.js";
import {
  deductedHereSql,
  returnedByCardSql,
  spentOnReopeningSql,
  takenOffSql,
} from "./closed-bill-money.js";
import { waitingAdvanceRefundSql } from "./reopened-bill-money.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { deliverCustomerReceipt, type CustomerPaymentConfig } from "./bill-payment-customer.js";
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
  correctivesOf,
  returnedRows,
  sales,
  refunds,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber, recordSale, settleSale, type RecordSaleInput } from "@waitron/core";
import { prepareIssueClock, readIssueZone } from "@waitron/fiscal";
import { rateLines, readVenueVatRates, type PricedLines } from "@waitron/menu";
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
import type { AdvanceCredit } from "./advance-deduction.js";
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
import { selectOrderInvoice, type OrderInvoiceChoice } from "./invoice-selection.js";
import { saleReceiptLookup } from "./staged-invoice-printer.js";
import { saleLanguageFor } from "./venue-locale.js";
import type { ActingConfig } from "./acting-person.js";
import type { SaleOriginConfig } from "./trading-context.js";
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

/** Files the receipt of `payment` alone, one line of its applied money, settled by its own tender. */
export async function recordPaymentReceipt(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend">,
  cfg: SaleOriginConfig | CustomerPaymentConfig,
  payment: PaymentRow,
  on: {
    lineText: (locale: string) => string;
    language: Awaited<ReturnType<typeof saleLanguageFor>>;
    /** The local day whose VAT rate applies. */
    paidOn: string;
    receipt: RecordSaleInput["receipt"];
    described: boolean;
    /** The local day the money arrived, when the receipt is recorded on a later one. */
    operationDate?: string;
    clock: RecordSaleInput["clock"];
    choice: OrderInvoiceChoice | undefined;
  },
) {
  const applied = centsToDecimal(payment.applied);
  const tip = centsToDecimal(payment.tip);
  const priced = await paymentOnAccountLines(
    tx,
    on.lineText,
    on.language.invoiceLocales,
    applied,
    on.paidOn,
  );
  const selected = await selectOrderInvoice(
    tx,
    deps.backend,
    cfg,
    payment.workingOrderId,
    applied,
    on.choice,
  );
  const { saleId } = await recordSale(tx, deps.backend, {
    receipt: on.receipt,
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    ...selected.sale,
    operationDescription: on.described ? on.lineText("es-ES") : "",
    ...on.language,
    total: priced.total,
    lines: priced.lines,
    vatBreakdown: priced.vatBreakdown,
    clock: on.clock,
    operatorId: "customerPayment" in cfg ? undefined : paymentStaffId(payment),
    operationDate: on.operationDate,
    settlement: { kind: "deferred" },
  });
  await settleSale(tx, {
    saleId,
    tenders: [
      {
        method: payment.method === "outside_waitron" ? "other" : payment.method,
        amount: money(addDecimal(applied, tip)),
        tipAmount: money(tip),
        cashTendered: payment.tendered === null ? null : centsToDecimal(payment.tendered),
        settledAt: new Date(payment.receivedAt!),
        billPaymentId: payment.id,
      },
    ],
  });
  return { saleId, selected };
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
  cfg: (ActingConfig & { printers: PrinterLookup }) | CustomerPaymentConfig,
  payment: PaymentRow,
): Promise<{ saleId: string }> {
  const workingOrderId = payment.workingOrderId;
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
  const configured = await readSaleOperationDescription(tx, cfg, {
    kind: "order",
    orderId: workingOrderId,
  });
  const { saleId, selected } = await recordPaymentReceipt(tx, deps, cfg, payment, {
    lineText,
    language,
    paidOn,
    receipt: await saleReceiptFacts(tx, workingOrderId, null, null),
    described: configured !== "",
    clock: pinnedAt(clock, reading),
    choice:
      "customerPayment" in cfg ? undefined : paymentInvoiceChoice(payment, order!.receiptLocale),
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
 * that takes it off its bill, as of `at` by the box's trusted clock. No receipt heading is known here. */
export async function linkBookingAdvance(
  tx: Transaction,
  payment: { workingOrderId: string; billPaymentId: string },
  advanceSaleId: string,
  at: Date,
): Promise<void> {
  const createdAt = at.toISOString();
  await tx.insert(billAdvances).values({ ...payment, advanceSaleId, orderLabel: null, createdAt });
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
  /** Once the advance's receipt was made a full invoice: that invoice's sale, which `ticket`
   * shows and Refund opens; the money stays on `saleId`. */
  fullInvoiceSaleId?: string;
  ticket: AdvanceTicket;
  /** For an advance standing at 0.00, a refund from the old box comes off this only once the receipt
   * stops deducting the advance; when that box took any of it back with no refund coming back for
   * it, this is 0.00 at once. On reopening, money spent on another bill pays nothing here. */
  left: Decimal;
  /** Still part of the issued advance until the correction is filed. */
  waitingTip?: Decimal;
  /** The tips, in cents, of the completed `refunds` against its tender on the advance. */
  tipGivenBack: number;
  /** Refunded cents still included in `left` outside an invoice correction. */
  givenBack: number;
  /** What the card company gave back that no filed correction takes off, less what the old box took
   * back with no refund coming back for it. */
  lateRefund?: number;
  /** The applied cents of its completed refunds that no filed correction takes off. */
  toCorrect: number;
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
      spentElsewhere: sql<number>`case when ${billPayments.bookingId} is not null
        then ${spentOnReopeningSql(sql`${sales.id}`, sql`${billPayments.workingOrderId}`)}
        else 0 end`,
      deducted: deductedHereSql(sql`${sales.id}`, sql`${billPayments.workingOrderId}`),
      takenBackThere: sql<number>`${sales.total} + (select coalesce(sum(c.total), 0) from sales c
        join returned_rows b on b.row_id = c.id
        where ${correctivesOf(sql`c`, sql`${sales.id}`)}) = 0`.mapWith(Boolean),
      waitingTip: sql<number>`(select coalesce(sum(k.amount), 0) from bill_kept_tips k
        join invoice_corrections c on c.id = k.invoice_correction_id
        where k.bill_payment_id = ${billPayments}.id and c.state = 'open')`.mapWith(Number),
      bookingId: billPayments.bookingId,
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
  const standing = await advanceOwnGroups(
    tx,
    advances.map((advance) => advance.saleId),
  );
  const late = returnedByCardSql(sql`refunds`);
  const credited = takenOffSql(sql`refunds`, sql`invoice_corrections`);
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
      applied: sql<number>`sum(case when ${returnedRows.rowId} is not null
        and ${invoiceCorrectionRefunds.id} is null then 0 else ${refunds.appliedAmount} end)`.mapWith(
        Number,
      ),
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
    const own = standing.get(advance.saleId)!;
    const { groups, gross } = advance.spentElsewhere
      ? { groups: own.groups.map(({ rate }) => ({ rate, base: ZERO, tax: ZERO })), gross: ZERO }
      : own;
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
      compareDecimal(gross, ZERO) === 0 && !advance.deducted ? (givenBack?.returned ?? 0) : 0;
    // What that box took back with no refund coming back for it: kept as a charge or a tip, or
    // refunded in a row this box already holds.
    const unreturned = advance.takenBackThere
      ? Math.max(0, advance.total - (givenBack?.returned ?? 0))
      : 0;
    const lateRefund = Math.max(0, (givenBack?.late ?? 0) - unreturned);
    payments.set(advance.billPaymentId, {
      saleId: advance.saleId,
      ...(advance.bookingId !== null && {
        bookingRecord: { at: advance.issuedAt, operatorId: advance.operatorId },
      }),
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
      left:
        compareDecimal(gross, ZERO) !== 0
          ? gross
          : advance.spentElsewhere || unreturned > 0
            ? ZERO
            : centsToDecimal(Math.max(0, advance.applied - (givenBack?.filed ?? 0) - returnedBack)),
      tipGivenBack: givenBack?.tips ?? 0,
      givenBack: (givenBack?.plain ?? 0) - returnedBack,
      ...(lateRefund > 0 && { lateRefund }),
      toCorrect: givenBack ? givenBack.applied - givenBack.filed : 0,
    });
  }
  return { credits, payments };
}

/** The tips staff kept from the payment of the query, in cents: a bill took them off with the rest. */
export const keptOfPaymentSql =
  sql<number>`(select coalesce(sum(k.amount), 0) from bill_kept_tips k where k.bill_payment_id = ${billPayments}.id)`.mapWith(
    Number,
  );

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
  let waiting = sumDecimals(
    [...advances.payments.values()].map((payment) => payment.waitingTip ?? ZERO),
  );
  if (await isReopenedIn(tx, null, billId)) {
    if (edit === "adjustment") return;
    const row = await tx.get<{ cents: number }>(
      sql`select ${waitingAdvanceRefundSql(sql`${billId}`)} as cents`,
    );
    waiting = centsToDecimal(row.cents);
  }
  const adjustable = await advancesBeforeIssue(tx, billId);
  const protectedCredits =
    adjustable.size === 0 || (await advanceWithOpenCorrection(tx, billId))
      ? credits
      : credits.filter((credit) => !adjustable.has(credit.saleId));
  const credited = subtractDecimal(
    sumDecimals(protectedCredits.map((credit) => credit.gross)),
    waiting,
  );
  const excess = subtractDecimal(credited, await left());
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
      bookingId: billPayments.bookingId,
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
