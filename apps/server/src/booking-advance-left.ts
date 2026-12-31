import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  advanceUsedElsewhereSql,
  billAdvances,
  invoiceSeries,
  standingDocumentId,
  sales,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber } from "@waitron/core";
import { compareDecimal, type Decimal } from "@waitron/shared";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { ZERO } from "./bill-allocation.js";

const fullInvoiceSales = alias(sales, "booking_full_invoice_sales");
const fullInvoiceSeries = alias(invoiceSeries, "booking_full_invoice_series");

/** Each advance's current document, by its sale: a ticket made a full invoice reads as that
 * invoice, and `documentSaleId` is that invoice's sale. */
export async function currentDocuments(tx: Transaction, saleIds: readonly string[]) {
  const rows = await tx
    .select({
      saleId: sales.id,
      documentSaleId: sql<string>`coalesce(${fullInvoiceSales.id}, ${sales.id})`,
      total: sales.total,
      code: sql<string>`coalesce(${fullInvoiceSeries.code}, ${invoiceSeries.code})`,
      number: sql<number>`coalesce(${fullInvoiceSales.invoiceNumber}, ${sales.invoiceNumber})`,
      issuedAt: sql<string>`coalesce(${fullInvoiceSales.issuedAt}, ${sales.issuedAt})`,
      offset: sql<number>`coalesce(${fullInvoiceSales.issuedOffsetMinutes}, ${sales.issuedOffsetMinutes})`,
      taxId: sql<
        string | null
      >`coalesce(${fullInvoiceSales.counterpartyTaxId}, ${sales.counterpartyTaxId})`,
      identifierType: sql<string | null>`case when ${fullInvoiceSales.id} is null
        then ${sales.counterpartyIdentifierType} else ${fullInvoiceSales.counterpartyIdentifierType} end`,
      identifierCountryCode: sql<string | null>`case when ${fullInvoiceSales.id} is null
        then ${sales.counterpartyIdentifierCountryCode} else ${fullInvoiceSales.counterpartyIdentifierCountryCode} end`,
      customer: sql<
        string | null
      >`coalesce(${fullInvoiceSales.counterpartyLegalName}, ${sales.counterpartyLegalName})`,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(
      fullInvoiceSales,
      eq(fullInvoiceSales.id, standingDocumentId(sql`${sales.id}`, "invoice")),
    )
    .leftJoin(fullInvoiceSeries, eq(fullInvoiceSeries.id, fullInvoiceSales.seriesId))
    .where(inArray(sales.id, [...saleIds]));
  return new Map(
    rows.map((row) => [
      row.saleId,
      {
        ...row,
        invoiceNumber: formatInvoiceNumber(row.code, row.number),
        kind: row.taxId === null ? ("ticket" as const) : ("full" as const),
      },
    ]),
  );
}

/** Payments deducted on a standing receipt elsewhere. Without a bill id,
 * the same-bill exception cannot apply. */
export async function advancesUsedElsewhere(
  tx: Transaction,
  saleIds: readonly string[],
  bill = "",
): Promise<Set<string>> {
  const used = advanceUsedElsewhereSql(sql`${sales}.id`, sql`${bill}`);
  const rows = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(inArray(sales.id, [...saleIds]), sql`${used} is not null`));
  return new Set(rows.map(({ id }) => id));
}

/** Unlike booking completion, Pay and Dashboard credits must account for returned receipts. */
export async function advancesLeftWaiting(
  tx: Transaction,
  saleIds: readonly string[],
  bill?: string,
): Promise<Map<string, Decimal>> {
  if (saleIds.length === 0) return new Map();
  const elsewhere = await advancesUsedElsewhere(tx, saleIds, bill);
  return advancesLeftHere(
    tx,
    saleIds.filter((id) => !elsewhere.has(id)),
  );
}

/** A returned receipt can rule out a payment on one bill while another can still use it.
 * Completing the booking would hide that payment from both. */
export async function advancesLeftHere(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, Decimal>> {
  if (saleIds.length === 0) return new Map();
  const taken = new Set(
    (
      await tx
        .select({ saleId: billAdvances.advanceSaleId })
        .from(billAdvances)
        .where(inArray(billAdvances.advanceSaleId, [...saleIds]))
    ).map(({ saleId }) => saleId),
  );
  const open = saleIds.filter((saleId) => !taken.has(saleId));
  if (open.length === 0) return new Map();
  const own = await advanceOwnGroups(tx, open);
  return new Map(
    open.flatMap((saleId) => {
      const left = own.get(saleId)?.gross;
      return left === undefined || compareDecimal(left, ZERO) <= 0 ? [] : [[saleId, left]];
    }),
  );
}
