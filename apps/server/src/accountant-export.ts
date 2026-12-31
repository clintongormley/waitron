import { listOutsidePayments, type OutsidePayment } from "./outside-payments-report.js";
import { stampDate, validatedRangeWindow } from "@waitron/reporting";
import { earliestOfRepeats, readVenueClock, standingDocumentId } from "@waitron/db";
import {
  and,
  asc,
  between,
  eq,
  inArray,
  isNotNull,
  not,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  advanceOutcomes,
  billAdvances,
  billPayments,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  invoiceSeries,
  persons,
  refunds,
  saleLines,
  saleReissues,
  sales,
  saleVoids,
  type Transaction,
} from "@waitron/db";
import { SQL_VARIABLE_LIMIT } from "@waitron/store";
import { readRefundCoverage, refundSaleSql } from "./closed-bill-money.js";
import { advancesTakenOff, type TakenOffBy } from "./advance-taken-off.js";
import { formatInvoiceNumber, restate, storedFigures } from "@waitron/core";
import { listPurchaseInvoices } from "@waitron/purchasing";
import { addDays } from "@waitron/venue-service";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { PurchaseInvoice } from "@waitron/purchasing";
import {
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  divideDecimal,
  multiplyDecimal,
  negateDecimal,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import {
  deferredPaymentsSheet,
  listDeferredPaymentInvoices,
  type DeferredPaymentInvoice,
} from "./deferred-payment-export.js";
import { ACCOUNTANT_EXPORT_WORDS } from "./i18n/accountant-export.js";
import type { OutputLanguage } from "./i18n/output-language.js";
import { numeric, renderWorkbook, type Cell } from "./xlsx-workbook.js";

export interface AccountantInvoice {
  id: string;
  nodeId: string;
  invoiceNumber: string;
  /** `void` is a voided invoice's minus row. */
  invoiceType: "F1" | "F2" | "corrective" | "restatement" | "replacement" | "void";
  issueDate: string;
  /** The day the sale happened, present only when it is earlier than `issueDate`. */
  saleDate?: string;
  customerName: string | null;
  customerTaxId: string | null;
  customerIdentifierType: string | null;
  customerIdentifierCountry: string | null;
  customerCountry: string | null;
  customerAddress: string | null;
  total: Decimal;
  vatBreakdown: { rate: string; base: string; tax: string }[];
  /** The "Original invoice id" column: the invoice a corrective or replacement corrects, the one a
   * minus row voids, or the receipt a receipt's credit cancels (`sales.credits_sale_id`). */
  correctsSaleId: string | null;
  originalInvoiceNumber: string | null;
  voidedAt: string | null;
  /** The day a minus row is listed under. */
  listedDay?: string;
  /** On a part payment's ticket: how it was paid, and the number of the table's ticket that took
   * it off, or of the full invoice that ticket was since made. */
  advance?: AdvanceCell;
  /** On a table's ticket, or the full invoice it was since made (never a corrective or a credit):
   * the part payments it took off. */
  takesOff?: string[];
  /** On a booking payment's corrective: what the venue kept less the VAT the corrective took off,
   * what it refunded, and that VAT, which the customer could ask back. */
  bookingPayment?: { kept: Decimal | null; refunded: Decimal | null; vatOwed: Decimal | null };
}

type PaymentMethod = (typeof billPayments.$inferSelect)["method"];

export interface AdvanceCell {
  paidBy: PaymentMethod;
  takenOffBy: string | null;
}

/** A completed refund of a ticket: `amount` is what no corrective covers, `tip` its whole tip. */
export interface RefundWithoutCorrective {
  id: string;
  refundedAt: string;
  amount: Decimal;
  tip: Decimal;
  method: "cash" | "card" | "outside_waitron";
  reason: string;
  requestedBy: string | null;
  authorizedBy: string | null;
  saleId: string;
  invoiceNumber: string;
  /** The customer the refunded invoice names; each absent where the invoice has none (a simplified
   * ticket has neither). */
  customerName?: string;
  customerTaxId?: string;
  /** On a part payment's ticket, the number of the table's ticket that took it off, or of the full
   * invoice that ticket was since made. */
  takenOffBy: string | null;
  /** `amount` over the VAT rates the correctives left, as {@link refundVatShares} divides it. */
  vat: { rate: string; base: Decimal; tax: Decimal }[];
}

export interface AccountantExport {
  tips?: import("./xlsx-workbook.js").WorkbookSheet | undefined;
  invoices: readonly AccountantInvoice[];
  purchases: readonly PurchaseInvoice[];
  outsidePayments: readonly OutsidePayment[];
  refundsWithoutCorrective: readonly RefundWithoutCorrective[];
  deferredPayments: readonly DeferredPaymentInvoice[];
}

/**
 * `amount` shared over a ticket's VAT rates whose gross is above zero, in proportion to that gross,
 * in whole cents: each rate takes its proportional share rounded down, and the cents left over go
 * one at a time to the rates with the largest remainders, ties to the earlier rate in the
 * breakdown, so no share is negative and the shares sum to `amount`. A rate whose gross is at or
 * below zero is left out. Within a rate the VAT is share × rate / (100 + rate), rounded to the
 * cent, and the base is the share less that VAT. A ticket with no rate above zero gives none.
 */
export function refundVatShares(
  amount: Decimal,
  breakdown: readonly { rate: string; base: string; tax: string }[],
): RefundWithoutCorrective["vat"] {
  const sold = breakdown
    .map((vat) => ({
      vat,
      gross: BigInt(decimalToCents(addDecimal(decimal(vat.base), decimal(vat.tax)))),
    }))
    .filter(({ gross }) => gross > 0n);
  if (sold.length === 0) return [];
  const whole = sold.reduce((sum, { gross }) => sum + gross, 0n);
  const cents = BigInt(decimalToCents(amount));
  const shares = sold.map(({ gross }) => ({
    cents: (cents * gross) / whole,
    remainder: (cents * gross) % whole,
  }));
  const leftover = cents - shares.reduce((sum, share) => sum + share.cents, 0n);
  const byRemainder = shares
    .map((share, index) => ({ remainder: share.remainder, index }))
    .sort((a, b) =>
      a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
    );
  for (const { index } of byRemainder.slice(0, Number(leftover))) shares[index]!.cents += 1n;
  return sold.map(({ vat }, index) => {
    const share = centsToDecimal(Number(shares[index]!.cents));
    const rate = decimal(vat.rate);
    const tax = divideDecimal(multiplyDecimal(share, rate), addDecimal(decimal("100"), rate), 2);
    return { rate: vat.rate, base: subtractDecimal(share, tax), tax };
  });
}

export function paymentOnAccount(
  invoice: AccountantInvoice,
  words: (typeof ACCOUNTANT_EXPORT_WORDS)[OutputLanguage],
): string | null {
  if (invoice.takesOff !== undefined)
    return words.takesOff.replace("{numbers}", () => invoice.takesOff!.join(", "));
  if (invoice.advance === undefined) return null;
  const paid = words.paymentMethods[invoice.advance.paidBy];
  const takenOffBy = invoice.advance.takenOffBy;
  return takenOffBy === null
    ? paid
    : `${paid}; ${words.takenOffBy.replace("{number}", () => takenOffBy)}`;
}

/** A part payment's own ticket, as {@link partPaymentsAmong} reads it. */
export interface PartPaymentRow {
  saleId: string;
  code: string;
  number: number;
  issuedAt: string;
  method: PaymentMethod;
  /** The full invoice its receipt was made into (`sale_reissues`), if any. */
  fullInvoice: { saleId: string; number: number } | null;
  fullInvoiceCode: string | null;
}

const fullInvoiceSales = alias(sales, "full_invoice_sales");
const fullInvoiceSeries = alias(invoiceSeries, "full_invoice_series");
const reissuedAmong = alias(saleReissues, "reissued_among");

/**
 * The part payments among the sales `saleIds`, made a full invoice that is among them
 * (`sale_reissues`), or taken off by one of them. A deducting line is
 * found through `sale_lines_deducts_sale_idx`, so the read goes over every deduction line rather
 * than every line of every sale named; the box collects no planner statistics to choose it.
 */
export function partPaymentsAmong(tx: Transaction, saleIds: readonly string[]) {
  return tx
    .select({
      saleId: billAdvances.advanceSaleId,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      method: billPayments.method,
      fullInvoice: { saleId: fullInvoiceSales.id, number: fullInvoiceSales.invoiceNumber },
      fullInvoiceCode: fullInvoiceSeries.code,
    })
    .from(billAdvances)
    .innerJoin(sales, eq(sales.id, billAdvances.advanceSaleId))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
    .leftJoin(
      fullInvoiceSales,
      eq(fullInvoiceSales.id, standingDocumentId(sql`${billAdvances.advanceSaleId}`, "invoice")),
    )
    .leftJoin(fullInvoiceSeries, eq(fullInvoiceSeries.id, fullInvoiceSales.seriesId))
    .where(
      or(
        inArray(billAdvances.advanceSaleId, [...saleIds]),
        inArray(
          billAdvances.advanceSaleId,
          tx
            .select({ id: sql<string>`${saleLines.deductsSaleId}` })
            // Unnamed, the planner took `sale_lines_line_no_key` (node:26-slim, SQLite 3.54.1),
            // reading every line of every sale named.
            .from(sql`${saleLines} indexed by sale_lines_deducts_sale_idx`)
            .where(
              and(isNotNull(saleLines.deductsSaleId), inArray(saleLines.saleId, [...saleIds])),
            ),
        ),
        inArray(
          billAdvances.advanceSaleId,
          tx
            .select({ id: reissuedAmong.originalSaleId })
            .from(reissuedAmong)
            .where(inArray(reissuedAmong.invoiceSaleId, [...saleIds])),
        ),
      ),
    );
}

/**
 * How each part payment in `rows` was paid and the table's ticket that took it off (`takenOff`,
 * from {@link advancesTakenOff}), and each such ticket's part payments in the order they were
 * issued, whatever the order of `rows`. A part payment made a full invoice is taken off as that
 * full invoice, whose row carries the part payment's cell too. `reissues` holds, by ticket and
 * part payment, the full invoices the ticket was made or moved to that take it off themselves.
 */
export function linkPaymentsOnAccount(
  rows: readonly PartPaymentRow[],
  takenOff: ReadonlyMap<string, TakenOffBy>,
  reissues: ReadonlyMap<string, readonly string[]> = new Map(),
): { advances: Map<string, AdvanceCell>; takesOff: Map<string, string[]> } {
  const advances = new Map<string, AdvanceCell>();
  const takesOff = new Map<string, string[]>();
  const issued = [...rows].sort((a, b) =>
    a.issuedAt < b.issuedAt ? -1 : a.issuedAt > b.issuedAt ? 1 : a.number - b.number,
  );
  for (const row of issued) {
    if (advances.has(row.saleId)) continue;
    const final = takenOff.get(row.saleId);
    const cell = { paidBy: row.method, takenOffBy: final?.invoiceNumber ?? null };
    advances.set(row.saleId, cell);
    const { fullInvoice } = row;
    if (fullInvoice !== null) advances.set(fullInvoice.saleId, cell);
    if (final === undefined) continue;
    const number =
      fullInvoice === null
        ? formatInvoiceNumber(row.code, row.number)
        : formatInvoiceNumber(row.fullInvoiceCode!, fullInvoice.number);
    for (const taker of [final.saleId, ...(reissues.get(`${final.saleId} ${row.saleId}`) ?? [])])
      takesOff.set(taker, [...(takesOff.get(taker) ?? []), number]);
  }
  return { advances, takesOff };
}

/** {@link linkPaymentsOnAccount} of the part payments among, made into or taken off by the sales
 * `saleIds`, read once per third of {@link SQL_VARIABLE_LIMIT} sales (each id is bound three times).
 * A full invoice a table's ticket was made into or moved to says what its own lines take off. */
async function readPaymentsOnAccount(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<ReturnType<typeof linkPaymentsOnAccount>> {
  const rows: PartPaymentRow[] = [];
  const third = Math.floor(SQL_VARIABLE_LIMIT / 3);
  for (let start = 0; start < saleIds.length; start += third)
    for (const row of await partPaymentsAmong(tx, saleIds.slice(start, start + third)))
      rows.push(row);
  const advanceIds = [...new Set(rows.map((row) => row.saleId))];
  const reissues = new Map<string, string[]>();
  for (let start = 0; start < advanceIds.length; start += SQL_VARIABLE_LIMIT)
    for (const { key, invoice } of await tx
      .selectDistinct({
        key: sql<string>`${saleReissues.originalSaleId} || ' ' || ${saleLines.deductsSaleId}`,
        invoice: saleLines.saleId,
      })
      .from(saleLines)
      .innerJoin(saleReissues, eq(saleReissues.invoiceSaleId, saleLines.saleId))
      .where(inArray(saleLines.deductsSaleId, advanceIds.slice(start, start + SQL_VARIABLE_LIMIT))))
      reissues.set(key, [...(reissues.get(key) ?? []), invoice]);
  return linkPaymentsOnAccount(rows, await advancesTakenOff(tx, advanceIds), reissues);
}

/** What became of the booking payments the correctives among `saleIds` credited, by corrective. */
async function readBookingPaymentOutcomes(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, { outcome: "kept" | "given_back"; amount: Decimal }>> {
  const outcomes = new Map<string, { outcome: "kept" | "given_back"; amount: Decimal }>();
  for (let start = 0; start < saleIds.length; start += SQL_VARIABLE_LIMIT)
    for (const row of await tx
      .select({
        correctiveSaleId: advanceOutcomes.correctiveSaleId,
        outcome: advanceOutcomes.outcome,
        amount: advanceOutcomes.amount,
      })
      .from(advanceOutcomes)
      .where(
        inArray(advanceOutcomes.correctiveSaleId, saleIds.slice(start, start + SQL_VARIABLE_LIMIT)),
      ))
      if (row.outcome !== "vat_given_back")
        outcomes.set(row.correctiveSaleId!, {
          outcome: row.outcome,
          amount: centsToDecimal(row.amount),
        });
  return outcomes;
}

/** The accountant's invoice columns from the id to the void, in order; each names its heading. */
export const INVOICE_LINE_KEYS = [
  "id",
  "nodeId",
  "invoiceNumber",
  "invoiceType",
  "issueDate",
  "customerName",
  "customerTaxId",
  "customerIdentifierType",
  "customerIdentifierCountry",
  "customerCountry",
  "customerAddress",
  "vatRate",
  "base",
  "vat",
  "total",
  "correctsSaleId",
  "originalInvoiceNumber",
  "voidedAt",
] as const;
export type InvoiceLineKey = (typeof INVOICE_LINE_KEYS)[number];

/**
 * The {@link INVOICE_LINE_KEYS} cells, one line per VAT rate, the total on the first; an invoice
 * with no VAT groups is one line with its VAT facts blank. `voidedAt` shows the stored void time.
 */
export function invoiceLineCells(
  invoice: AccountantInvoice,
  words: (typeof ACCOUNTANT_EXPORT_WORDS)[OutputLanguage],
  voidedAt: (stored: string | null) => Cell = (stored) => stored,
): Cell[][] {
  const groups = invoice.vatBreakdown.length === 0 ? [null] : invoice.vatBreakdown;
  const voided = voidedAt(invoice.voidedAt);
  return groups.map((vat, index) => {
    const cells: Record<InvoiceLineKey, Cell> = {
      id: invoice.id,
      nodeId: invoice.nodeId,
      invoiceNumber: invoice.invoiceNumber,
      invoiceType:
        invoice.invoiceType === "F1" || invoice.invoiceType === "F2"
          ? invoice.invoiceType
          : words[invoice.invoiceType][invoice.customerTaxId === null ? "receipt" : "invoice"],
      issueDate: invoice.issueDate,
      customerName: invoice.customerName,
      customerTaxId: invoice.customerTaxId,
      customerIdentifierType:
        invoice.customerIdentifierType === null
          ? null
          : words.identifierTypes[
              invoice.customerIdentifierType as keyof typeof words.identifierTypes
            ],
      customerIdentifierCountry: invoice.customerIdentifierCountry,
      customerCountry: invoice.customerCountry,
      customerAddress: invoice.customerAddress,
      vatRate: vat === null ? null : numeric(vat.rate),
      base: vat === null ? null : numeric(vat.base),
      vat: vat === null ? null : numeric(vat.tax),
      total: index === 0 ? numeric(invoice.total) : null,
      correctsSaleId: invoice.correctsSaleId,
      originalInvoiceNumber: invoice.originalInvoiceNumber,
      voidedAt: voided,
    };
    return INVOICE_LINE_KEYS.map((key) => cells[key]);
  });
}

export async function renderAccountantWorkbook(
  data: AccountantExport,
  language: OutputLanguage,
): Promise<Uint8Array<ArrayBuffer>> {
  const words = ACCOUNTANT_EXPORT_WORDS[language];
  const invoiceRows: Cell[][] = [];
  for (const [position, invoice] of data.invoices.entries()) {
    if (position % 250 === 0) await nextTurn();
    const paid = invoice.bookingPayment;
    const figures =
      paid === undefined
        ? []
        : [paid.kept, paid.refunded, paid.vatOwed].map((value) =>
            value === null ? null : numeric(value),
          );
    const note =
      invoice.listedDay === undefined
        ? null
        : words.listedUnder.replace("{day}", invoice.listedDay);
    for (const [index, cells] of invoiceLineCells(invoice, words).entries()) {
      const trailing: Cell[] = [
        invoice.saleDate ?? null,
        paymentOnAccount(invoice, words),
        ...(index === 0 ? figures : []),
      ];
      // Empty trailing cells are left off rather than written blank: a missing one reads as empty.
      while (trailing.at(-1) === null) trailing.pop();
      invoiceRows.push([...cells, note, ...trailing]);
    }
  }
  const purchaseRows: Cell[][] = [];
  for (const [position, purchase] of data.purchases.entries()) {
    if (position % 250 === 0) await nextTurn();
    const entered = sumDecimals(purchase.lines.flatMap((line) => [line.base, line.tax]));
    const flags = [
      ...(compareDecimal(purchase.total, decimal("0.00")) < 0 ? [words.negative] : []),
      ...(compareDecimal(purchase.total, entered) !== 0 ? [words.unreconciled] : []),
    ].join("; ");
    for (const [index, line] of purchase.lines.entries()) {
      purchaseRows.push([
        purchase.supplierInvoiceNumber,
        purchase.id,
        purchase.supplierName,
        purchase.supplierTaxId,
        purchase.issuedOn,
        purchase.receivedOn,
        words.regimes[purchase.regime],
        numeric(purchase.deductibleProportion),
        words.vatKinds[line.kind],
        numeric(line.rate),
        numeric(line.base),
        numeric(line.tax),
        index === 0 ? numeric(purchase.total) : null,
        flags,
        purchase.note,
      ]);
    }
  }
  const outsideRows: Cell[][] = data.outsidePayments.map((payment) => [
    payment.id,
    payment.workingOrderId,
    payment.saleId,
    payment.invoiceNumber,
    payment.nodeId,
    payment.settledAt,
    numeric(payment.amount),
    payment.externalProvider === null ? null : words.outsideSources[payment.externalProvider],
    payment.externalMachine,
    payment.externalRef,
    words.paymentStates[payment.state],
    numeric(payment.refunded),
  ]);
  const refundRows: Cell[][] = [];
  for (const refund of data.refundsWithoutCorrective) {
    const groups = refund.vat.length === 0 ? [null] : refund.vat;
    for (const [index, vat] of groups.entries())
      refundRows.push([
        refund.id,
        refund.refundedAt,
        index === 0 ? numeric(refund.amount) : null,
        index === 0 ? numeric(refund.tip) : null,
        words.paymentMethods[refund.method],
        refund.reason,
        refund.requestedBy,
        refund.authorizedBy,
        refund.saleId,
        refund.invoiceNumber,
        refund.customerName ?? null,
        refund.customerTaxId ?? null,
        refund.takenOffBy,
        vat === null ? null : numeric(vat.rate),
        vat === null ? null : numeric(vat.base),
        vat === null ? null : numeric(vat.tax),
      ]);
  }
  return renderWorkbook([
    {
      name: words.invoiceSheet,
      rows: [
        [
          ...INVOICE_LINE_KEYS.map((key) => words.invoiceColumns[key]),
          words.invoiceNotesColumn,
          words.saleDateColumn,
          words.paymentOnAccountColumn,
          ...words.bookingPaymentColumns,
        ],
        ...invoiceRows,
      ],
    },
    { name: words.purchaseSheet, rows: [words.purchaseColumns, ...purchaseRows] },
    { name: words.outsideSheet, rows: [words.outsideColumns, ...outsideRows] },
    { name: words.refundSheet, rows: [[words.refundNote], words.refundColumns, ...refundRows] },
    deferredPaymentsSheet(data.deferredPayments, language),
    ...(data.tips ? [data.tips] : []),
  ]);
}

/**
 * The civil date `"YYYY-MM-DD"` the accountant workbook lists a sale under: the `supply_day` of the
 * replacement that repeats it, else the `supply_day` passed for it, else its filed issue date.
 * Where a sale's VAT counts in a return is `vatMovements`'s rule, not this.
 */
function saleVatDay(sale: {
  replacementSupplyDay: SQLWrapper;
  supplyDay: SQLWrapper;
  issuedAt: SQLWrapper;
  issuedOffsetMinutes: SQLWrapper;
}): SQL<string> {
  const filedDate = stampDate(sale.issuedAt, sale.issuedOffsetMinutes);
  return sql<string>`coalesce(${sale.replacementSupplyDay}, ${sale.supplyDay}, ${filedDate})`;
}

/** A voided invoice's minus row: the invoice's own id and number, with the invoice as its original. */
function minusRow(invoice: AccountantInvoice): AccountantInvoice {
  return {
    ...invoice,
    invoiceType: "void",
    total: negateDecimal(invoice.total),
    vatBreakdown: invoice.vatBreakdown.map((vat) => ({
      rate: vat.rate,
      base: negateDecimal(decimal(vat.base)),
      tax: negateDecimal(decimal(vat.tax)),
    })),
    correctsSaleId: invoice.id,
    originalInvoiceNumber: invoice.invoiceNumber,
  };
}

/** Which sales {@link readAccountantInvoices} reads. */
export type InvoiceSelection =
  { range: { from: string; to: string } } | { saleIds: readonly string[] };

/**
 * The invoices of `selection`, with their part payments. A range lists them by the day the
 * workbook lists them under; last come the minus rows of the invoices voided in it, replacement
 * invoices aside, by the void's day in the sale's offset. A list of sale ids reads each named sale
 * that exists, in no particular order.
 */
export async function readAccountantInvoices(
  tx: Transaction,
  selection: InvoiceSelection,
): Promise<AccountantInvoice[]> {
  const original = alias(sales, "original_invoice");
  const originalSeries = alias(invoiceSeries, "original_series");
  const replacement = alias(sales, "replacement_invoice");
  const filed = alias(sales, "filed");
  const civilDate = stampDate(sales.issuedAt, sales.issuedOffsetMinutes);
  const voidDay = stampDate(saleVoids.voidedAt, sales.issuedOffsetMinutes);
  // A receipt's credit (`credits_sale_id`) names the receipt in the original-invoice columns.
  const originalId = sql<string | null>`coalesce(${sales.correctsSaleId}, ${sales.creditsSaleId})`;
  // The day the workbook lists the sale under: a replacement goes with the original it repeats; any
  // other correction lists its change on its own issue day, whatever its `supply_day`.
  // A correction issued again goes under the earliest issue day among it and its repeats (`filed`).
  const periodDay = sql<string>`case when ${sales.replacesOriginal} = 1
    then ${saleVatDay({
      replacementSupplyDay: sales.supplyDay,
      supplyDay: original.supplyDay,
      issuedAt: original.issuedAt,
      issuedOffsetMinutes: original.issuedOffsetMinutes,
    })}
    else ${saleVatDay({
      replacementSupplyDay: replacement.supplyDay,
      supplyDay: sql`case when ${sales.correctsSaleId} is null then ${sales.supplyDay} end`,
      issuedAt: sql`coalesce(${filed.issuedAt}, ${sales.issuedAt})`,
      issuedOffsetMinutes: sql`coalesce(${filed.issuedOffsetMinutes}, ${sales.issuedOffsetMinutes})`,
    })} end`;
  const query = (listedDay: SQL<string | null> = sql<null>`null`) =>
    tx
      .select({
        id: sales.id,
        nodeId: sales.nodeId,
        code: invoiceSeries.code,
        number: sales.invoiceNumber,
        issueDate: civilDate,
        supplyDay: sales.supplyDay,
        customerName: sales.counterpartyLegalName,
        customerTaxId: sales.counterpartyTaxId,
        customerIdentifierType: sales.counterpartyIdentifierType,
        customerIdentifierCountry: sales.counterpartyIdentifierCountryCode,
        customerCountry: sales.counterpartyCountryCode,
        customerAddress: sales.counterpartyAddress,
        total: sales.total,
        vatBreakdown: sales.vatBreakdown,
        correctsSaleId: sales.correctsSaleId,
        originalId,
        replacesOriginal: sales.replacesOriginal,
        restatesSaleId: sales.restatesSaleId,
        originalCode: originalSeries.code,
        originalNumber: original.invoiceNumber,
        voidedAt: saleVoids.voidedAt,
        listedDay,
      })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .leftJoin(original, eq(original.id, originalId))
      .leftJoin(originalSeries, eq(originalSeries.id, original.seriesId))
      .leftJoin(saleVoids, eq(saleVoids.saleId, sales.id))
      .leftJoin(
        replacement,
        eq(replacement.id, standingDocumentId(sql`${sales.id}`, "replacement")),
      );
  type Row = Awaited<ReturnType<ReturnType<typeof query>["execute"]>>[number];
  let rows: Row[];
  let voided: Row[] = [];
  if ("range" in selection) {
    const { from, to } = selection.range;
    rows = await query()
      .leftJoin(
        filed,
        // Only a correction is issued again: the others are spared the look-up.
        sql`${filed.id} = case when ${sales.correctsSaleId} is not null
          then ${earliestOfRepeats(sql`${sales.id}`)} end`,
      )
      .where(between(periodDay, from, to))
      .orderBy(asc(periodDay), asc(sales.issuedAt), asc(sales.id));
    voided = await query(voidDay)
      .where(
        and(
          // Without this the planner scanned every sale (node:26-slim, SQLite 3.54.1). Its bounds
          // are a day wider each side: `sales_issued_offset_ck` keeps an offset within ±840 minutes.
          inArray(
            sales.id,
            tx
              .select({ saleId: saleVoids.saleId })
              .from(saleVoids)
              .where(between(saleVoids.voidedAt, addDays(from, -1), `${addDays(to, 1)}T24`)),
          ),
          between(voidDay, from, to),
          not(sales.replacesOriginal),
        ),
      )
      .orderBy(asc(saleVoids.voidedAt), asc(sales.id));
  } else {
    rows = [];
    // Half the limit leaves room for the values the query binds besides the ids.
    const chunk = Math.floor(SQL_VARIABLE_LIMIT / 2);
    for (let start = 0; start < selection.saleIds.length; start += chunk)
      for (const row of await query().where(
        inArray(sales.id, [...selection.saleIds.slice(start, start + chunk)]),
      ))
        rows.push(row);
  }
  const invoiceOf = ({
    code,
    number,
    originalCode,
    originalNumber,
    replacesOriginal,
    restatesSaleId,
    supplyDay,
    listedDay,
    originalId,
    ...row
  }: Row): AccountantInvoice => ({
    ...row,
    correctsSaleId: originalId,
    ...(listedDay === null ? {} : { listedDay }),
    ...(supplyDay !== null && supplyDay < row.issueDate ? { saleDate: supplyDay } : {}),
    invoiceNumber: formatInvoiceNumber(code, number),
    invoiceType: replacesOriginal
      ? "replacement"
      : restatesSaleId !== null
        ? "restatement"
        : row.correctsSaleId !== null
          ? "corrective"
          : row.customerTaxId === null
            ? "F2"
            : "F1",
    originalInvoiceNumber:
      originalCode === null || originalNumber === null
        ? null
        : formatInvoiceNumber(originalCode, originalNumber),
    total: centsToDecimal(row.total),
  });
  const invoices = rows.map(invoiceOf);
  const onAccount = await readPaymentsOnAccount(
    tx,
    invoices.map((invoice) => invoice.id),
  );
  for (const invoice of invoices) {
    const advance = onAccount.advances.get(invoice.id);
    if (advance !== undefined) invoice.advance = advance;
    const takesOff = onAccount.takesOff.get(invoice.id);
    if (takesOff !== undefined) invoice.takesOff = takesOff;
  }
  return invoices.concat(voided.map((row) => minusRow(invoiceOf(row))));
}

export async function listAccountantExport(
  tx: Transaction,
  range: { from: string; to: string },
): Promise<AccountantExport> {
  const invoices = await readAccountantInvoices(tx, { range });
  const outcomes = await readBookingPaymentOutcomes(
    tx,
    invoices.flatMap((invoice) => (invoice.invoiceType === "void" ? [] : [invoice.id])),
  );
  for (const invoice of invoices) {
    const outcome = invoice.invoiceType === "void" ? undefined : outcomes.get(invoice.id);
    if (outcome === undefined) continue;
    const vatOwed = negateDecimal(sumDecimals(invoice.vatBreakdown.map(({ tax }) => decimal(tax))));
    invoice.bookingPayment =
      outcome.outcome === "kept"
        ? { kept: subtractDecimal(outcome.amount, vatOwed), refunded: null, vatOwed }
        : { kept: null, refunded: outcome.amount, vatOwed: null };
  }
  const nextDay = new Date(`${range.to}T00:00:00.000Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const purchases = await listPurchaseInvoices(tx, {
    from: range.from,
    to: nextDay.toISOString().slice(0, 10),
  });
  const clock = await readVenueClock(tx);
  const window = validatedRangeWindow({
    fromBusinessDay: range.from,
    toBusinessDay: range.to,
    timeZone: clock.timeZone,
    dayCutover: "00:00",
    cutoverChanges: [],
  });
  const outsidePayments = await listOutsidePayments(tx, window);
  const refundsWithoutCorrective = await listRefundsWithoutCorrective(tx, window);
  const deferredPayments = await listDeferredPaymentInvoices(tx, range);
  return { invoices, purchases, outsidePayments, refundsWithoutCorrective, deferredPayments };
}

/**
 * The refunds `listRefundsWithoutCorrective` reads, found by `refunds_completed_at_idx`. Unnamed, the
 * planner took `refunds_recovery_idx` on state (node:26-slim, SQLite 3.54.1), reading every
 * completed refund. Drizzle refuses a selected column of a table named only in `sql`, hence `mapWith`.
 */
export function refundsWithoutCorrectiveQuery(tx: Transaction, window: (column: SQL) => SQL) {
  const requester = alias(persons, "requester");
  const authorizer = alias(persons, "authorizer");
  return tx
    .select({
      id: sql`${refunds.id}`.mapWith(refunds.id),
      refundedAt: sql<string>`${refunds.completedAt}`,
      // Allocate the correction once, including refunds completed before the export period.
      filedCover: sql<number | null>`case when ${invoiceCorrections.state}='filed' then
        max(0, ${invoiceCorrections.gross} - coalesce((
          select sum(r.applied_amount) from invoice_correction_refunds l
          join refunds r on r.id=l.tender_refund_id
          where l.invoice_correction_id=${invoiceCorrections.id} and +r.state='completed'
            and (r.completed_at, r.rowid) < (${refunds.completedAt}, refunds.rowid)
        ), 0)) end`,
      applied: sql`${refunds.appliedAmount}`.mapWith(refunds.appliedAmount),
      tip: sql`${refunds.tipAmount}`.mapWith(refunds.tipAmount),
      method: sql`${refunds.method}`.mapWith(refunds.method),
      reason: sql`${refunds.reason}`.mapWith(refunds.reason),
      requestedBy: requester.displayName,
      authorizedBy: authorizer.displayName,
      saleId: sales.id,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
      customerName: sales.counterpartyLegalName,
      customerTaxId: sales.counterpartyTaxId,
      vatBreakdown: sales.vatBreakdown,
    })
    .from(sql`${refunds} indexed by refunds_completed_at_idx`)
    .innerJoin(sales, eq(sales.id, refundSaleSql(sql`${refunds}`)))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(invoiceCorrectionRefunds, eq(invoiceCorrectionRefunds.tenderRefundId, refunds.id))
    .leftJoin(
      invoiceCorrections,
      eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
    )
    .leftJoin(requester, eq(requester.id, refunds.requestedBy))
    .leftJoin(authorizer, eq(authorizer.id, refunds.authorizedBy))
    .where(
      and(
        eq(refunds.state, "completed"),
        window(sql`${refunds.completedAt}`),
        notExists(
          tx
            .select({ id: advanceOutcomes.id })
            .from(advanceOutcomes)
            .where(eq(advanceOutcomes.refundId, refunds.id)),
        ),
        sql`${invoiceCorrections.state} is not 'open'`,
      ),
    )
    .orderBy(asc(refunds.completedAt), asc(refunds.id));
}

/** A direct bill refund with no sale or correction makes the money due again. */
async function listRefundsWithoutCorrective(
  tx: Transaction,
  window: (column: SQL) => SQL,
): Promise<RefundWithoutCorrective[]> {
  const rows = await refundsWithoutCorrectiveQuery(tx, window);
  const takenOff = await advancesTakenOff(tx, [...new Set(rows.map((row) => row.saleId))]);
  const coverage = readRefundCoverage(tx, rows);
  return rows.flatMap(
    ({
      applied,
      filedCover,
      tip,
      code,
      number,
      customerName,
      customerTaxId,
      vatBreakdown,
      ...row
    }) => {
      const { covered: plainCover, corrected } = coverage.get(row.id)!;
      const covered = filedCover ?? plainCover;
      if (filedCover !== null && applied === 0) return [];
      if (applied > 0 && covered >= applied) return [];
      const amount = centsToDecimal(Math.max(0, applied - covered));
      const sold = storedFigures({ total: 0, vatBreakdown });
      const taken = storedFigures({ total: 0, vatBreakdown: JSON.parse(corrected) });
      const vat = refundVatShares(amount, restate(sold, taken).vatBreakdown);
      return {
        ...row,
        amount,
        tip: centsToDecimal(tip),
        invoiceNumber: formatInvoiceNumber(code, number),
        ...(customerName === null || customerName === "" ? {} : { customerName }),
        ...(customerTaxId === null || customerTaxId === "" ? {} : { customerTaxId }),
        takenOffBy: takenOff.get(row.saleId)?.invoiceNumber ?? null,
        vat: vat.length > 0 ? vat : refundVatShares(amount, vatBreakdown),
      };
    },
  );
}
