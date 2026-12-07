import { and, asc, between, eq, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  correctivesOf,
  ownCorrectivesOf,
  invoiceSeries,
  saleReissues,
  sales,
  deferredClosures,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber } from "@waitron/core";
import { centsToDecimal, decimal, sumDecimals, toScale, type Decimal } from "@waitron/shared";
import { numeric, type WorkbookSheet } from "./xlsx-workbook.js";
import { DEFERRED_PAYMENT_EXPORT_WORDS } from "./i18n/deferred-payment-export.js";
import { latestVersionIdSql } from "./latest-version-sql.js";

export interface DeferredPaymentInvoice {
  invoiceNumber: string;
  invoiceType: "F1" | "F2";
  issueDate: string;
  closedOn: string;
  recipientName: string | null;
  recipientTaxId: string | null;
  base: Decimal;
  vat: Decimal;
  total: Decimal;
  correctedBy: string[];
  correctionsTotal: Decimal;
  /** The replacement's number; its total repeats the invoice's and is in no column. */
  replacedBy: string | null;
  /** The full invoice made from this receipt, or that full invoice's replacement: the number the
   * customer's latest paper quotes. */
  reissuedAs: string | null;
}

function moneySum(values: readonly string[]): Decimal {
  return toScale(sumDecimals(values.map(decimal)), 2);
}

/** Every invoice whose bill was closed as a deferred payment on a business day in the range,
 * venue-wide. */
export async function listDeferredPaymentInvoices(
  tx: Transaction,
  range: { from: string; to: string },
): Promise<DeferredPaymentInvoice[]> {
  const inRange = between(deferredClosures.businessDay, range.from, range.to);
  // The customer as the invoice's newest version names them, after any Change customer.
  const latest = alias(sales, "latest");
  const rows = await tx
    .select({
      saleId: sales.id,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      offset: sales.issuedOffsetMinutes,
      closedOn: deferredClosures.businessDay,
      recipientName: latest.counterpartyLegalName,
      recipientTaxId: latest.counterpartyTaxId,
      vatBreakdown: sales.vatBreakdown,
      total: sales.total,
    })
    .from(deferredClosures)
    .innerJoin(sales, eq(sales.id, deferredClosures.saleId))
    .innerJoin(latest, eq(latest.id, latestVersionIdSql(sql`${sales.id}`)))
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(inRange)
    .orderBy(
      asc(deferredClosures.businessDay),
      asc(deferredClosures.closedAt),
      asc(deferredClosures.id),
    );

  // No date limit on the corrections: one issued weeks after the close is still named.
  const closed = alias(sales, "closed");
  const correction = alias(sales, "correction");
  const correctionSeries = alias(invoiceSeries, "correction_series");
  const correctives = await tx
    .select({
      saleId: deferredClosures.saleId,
      code: correctionSeries.code,
      number: correction.invoiceNumber,
      total: correction.total,
      replacesOriginal: correction.replacesOriginal,
    })
    .from(deferredClosures)
    .innerJoin(closed, eq(closed.id, deferredClosures.saleId))
    .innerJoin(
      correction,
      or(
        // A full invoice moved to another customer reads as an R4 and an unrelated new invoice
        // would: its own correctives, the move's credit among them.
        sql`(case when ${closed.counterpartyTaxId} is not null
          then ${ownCorrectivesOf(sql`${correction}`, sql`${deferredClosures.saleId}`)}
          else ${correctivesOf(sql`${correction}`, sql`${deferredClosures.saleId}`)} end)`,
        and(
          eq(correction.correctsSaleId, deferredClosures.saleId),
          eq(correction.replacesOriginal, true),
        ),
      ),
    )
    .innerJoin(correctionSeries, eq(correctionSeries.id, correction.seriesId))
    .where(inRange)
    .orderBy(asc(correction.issuedAt), asc(correction.id));
  const replacedBy = new Map(
    correctives
      .filter((row) => row.replacesOriginal)
      .map((row) => [row.saleId, formatInvoiceNumber(row.code, row.number)]),
  );

  const madeFrom = alias(sales, "made_from");
  const fullInvoice = alias(sales, "full_invoice");
  const fullReplacement = alias(sales, "full_replacement");
  const fullSeries = alias(invoiceSeries, "full_series");
  const reissues = await tx
    .select({
      saleId: deferredClosures.saleId,
      code: fullSeries.code,
      number: sql<number>`coalesce(${fullReplacement.invoiceNumber}, ${fullInvoice.invoiceNumber})`,
    })
    .from(deferredClosures)
    .innerJoin(saleReissues, eq(saleReissues.originalSaleId, deferredClosures.saleId))
    .innerJoin(
      madeFrom,
      and(eq(madeFrom.id, saleReissues.originalSaleId), isNull(madeFrom.counterpartyTaxId)),
    )
    .innerJoin(fullInvoice, eq(fullInvoice.id, saleReissues.invoiceSaleId))
    .leftJoin(
      fullReplacement,
      and(
        eq(fullReplacement.correctsSaleId, fullInvoice.id),
        eq(fullReplacement.replacesOriginal, true),
      ),
    )
    .innerJoin(
      fullSeries,
      eq(fullSeries.id, sql`coalesce(${fullReplacement.seriesId}, ${fullInvoice.seriesId})`),
    )
    .where(inRange);
  const reissuedAs = new Map(
    reissues.map((row) => [row.saleId, formatInvoiceNumber(row.code, row.number)]),
  );

  const bySale = new Map<string, { numbers: string[]; totals: Decimal[] }>();
  for (const row of correctives.filter((row) => !row.replacesOriginal)) {
    const entry = bySale.get(row.saleId) ?? { numbers: [], totals: [] };
    entry.numbers.push(formatInvoiceNumber(row.code, row.number));
    entry.totals.push(centsToDecimal(row.total));
    bySale.set(row.saleId, entry);
  }

  return rows.map((row) => {
    const corrected = bySale.get(row.saleId);
    return {
      invoiceNumber: formatInvoiceNumber(row.code, row.number),
      invoiceType: row.recipientTaxId === null ? "F2" : "F1",
      issueDate: new Date(Date.parse(row.issuedAt) + row.offset * 60_000)
        .toISOString()
        .slice(0, 10),
      closedOn: row.closedOn,
      recipientName: row.recipientName,
      recipientTaxId: row.recipientTaxId,
      base: moneySum(row.vatBreakdown.map((rate) => rate.base)),
      vat: moneySum(row.vatBreakdown.map((rate) => rate.tax)),
      total: centsToDecimal(row.total),
      correctedBy: corrected?.numbers ?? [],
      correctionsTotal: moneySum(corrected?.totals ?? []),
      replacedBy: replacedBy.get(row.saleId) ?? null,
      reissuedAs: reissuedAs.get(row.saleId) ?? null,
    };
  });
}

export function deferredPaymentsSheet(
  rows: readonly DeferredPaymentInvoice[],
  language: "en" | "es",
): WorkbookSheet {
  const { sheet, note, ...columns } = DEFERRED_PAYMENT_EXPORT_WORDS[language];
  return {
    name: sheet,
    rows: [
      [note],
      Object.values(columns),
      ...rows.map((row) => [
        row.invoiceNumber,
        row.invoiceType,
        row.issueDate,
        row.closedOn,
        row.recipientName,
        row.recipientTaxId,
        numeric(row.base),
        numeric(row.vat),
        numeric(row.total),
        row.correctedBy.join(" "),
        numeric(row.correctionsTotal),
        row.replacedBy,
        row.reissuedAs,
      ]),
    ],
  };
}
