import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { invoiceSeries, saleReissues, sales, type Transaction } from "@waitron/db";
import { formatInvoiceNumber, latestVersionOf } from "@waitron/core";
import { centsToDecimal, localCalendarDate, saleId as brandSaleId } from "@waitron/shared";
import { storedRecipientIdentifier, type InvoiceRecipient } from "./invoice-selection.js";

export type TypedSale = Pick<
  typeof sales.$inferSelect,
  | "id"
  | "creditsSaleId"
  | "correctsSaleId"
  | "replacesOriginal"
  | "correctionReason"
  | "restatesSaleId"
  | "total"
  | "supplyDay"
  | "issuedAt"
  | "issuedOffsetMinutes"
  | "counterpartyTaxId"
  | "counterpartyLegalName"
  | "counterpartyCountryCode"
  | "counterpartyIdentifierType"
  | "counterpartyIdentifierCountryCode"
  | "counterpartyAddress"
>;

/** Where an invoice was dated: its number, instant and the offset it was filed at. */
export interface DatedInvoice {
  invoiceNumber: string;
  issuedAt: string;
  issuedOffsetMinutes?: number;
}

export interface InvoiceTyping {
  invoiceType?: "F1" | "F2" | "R1" | "R4" | "R5";
  /**
   * On a corrective invoice (R1, R4, R5), the version of the invoice it corrects: a restatement
   * names the version it replaces, a Q37 replacement the invoice, a correction by differences the
   * latest version. `inFull` when it replaces that version whole, with `rectificationAmount` its
   * change ("0.00" on a replacement, which is the only one marked `replacement`).
   */
  corrects?: DatedInvoice & { inFull?: true; rectificationAmount?: string; replacement?: true };
  /** On a full invoice made from a receipt (`sale_reissues`), and on the credit cancelling that
   * receipt: what stood for the receipt when both were issued, its replacement if one was already
   * recorded, else the receipt. */
  replaces?: DatedInvoice;
  credits?: DatedInvoice;
  /** The real day (`YYYY-MM-DD`) of the sale, when it is not its issue day: an F1/F2 issued on a later day, a restatement or a replacement. */
  saleDay?: string;
  recipient?: InvoiceRecipient;
}

/** Whether a document of this type prints the full-invoice layout: an F1, or an R1 or R4 corrective
 * of one. */
export function printsAsFullInvoice(invoiceType: InvoiceTyping["invoiceType"]): boolean {
  return invoiceType === "F1" || invoiceType === "R1" || invoiceType === "R4";
}

function storedRecipient(sale: TypedSale): Pick<InvoiceTyping, "recipient"> {
  const { counterpartyTaxId: taxId, counterpartyLegalName: legalName } = sale;
  const { counterpartyCountryCode: countryCode, counterpartyAddress: address } = sale;
  if (taxId === null) return {};
  if (legalName === null || countryCode === null || address === null) {
    throw new Error("A sale names a customer's tax number without their name, country or address");
  }
  return {
    recipient: {
      taxId,
      ...storedRecipientIdentifier(
        sale.counterpartyIdentifierType,
        sale.counterpartyIdentifierCountryCode,
      ),
      legalName,
      countryCode,
      address,
    },
  };
}

function saleDayOf(sale: TypedSale): Pick<InvoiceTyping, "saleDay"> {
  return sale.supplyDay !== null &&
    sale.supplyDay !== localCalendarDate(new Date(sale.issuedAt), sale.issuedOffsetMinutes)
    ? { saleDay: sale.supplyDay }
    : {};
}

async function namedInvoice(tx: Transaction, saleId: string): Promise<DatedInvoice> {
  const [named] = await tx
    .select({
      code: invoiceSeries.code,
      invoiceNumber: sales.invoiceNumber,
      issuedAt: sales.issuedAt,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, saleId));
  return {
    invoiceNumber: formatInvoiceNumber(named!.code, named!.invoiceNumber),
    issuedAt: new Date(named!.issuedAt).toISOString(),
    issuedOffsetMinutes: named!.issuedOffsetMinutes,
  };
}

/**
 * The receipt's replacement written before its credit, else the receipt: what `recordReissue`
 * read as the receipt's standing. Ordered by `rowid`, not `issued_at`, which a clock stepped back
 * can put out of order: `sales` is append-only, so SQLite gives a new row one more than the
 * table's largest `rowid`, and `VACUUM` and `VACUUM INTO` kept that order when measured
 * (node:sqlite in `node:26-slim`, Node v26.13.1, 2026-11-30). That is the order rows were written
 * on this box. A handover return writes them by issue time, so after a clock stepped back a
 * replacement recorded after the swap can sort before the credit on the box that receives them.
 */
async function standingAtReissue(
  tx: Transaction,
  receiptId: string,
  creditId: string,
): Promise<DatedInvoice> {
  const [replacement] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        eq(sales.correctsSaleId, receiptId),
        eq(sales.replacesOriginal, true),
        sql`${sales}.rowid < (select credit.rowid from sales credit where credit.id = ${creditId})`,
      ),
    );
  return namedInvoice(tx, replacement?.id ?? receiptId);
}

/** Only a full invoice can be a reissue's (`sale_reissues_check_pair`), so a ticket reads nothing. */
async function reissueLinks(
  tx: Transaction,
  sale: TypedSale,
  full: boolean,
): Promise<Pick<InvoiceTyping, "replaces" | "credits">> {
  if (sale.creditsSaleId !== null) {
    return { credits: await standingAtReissue(tx, sale.creditsSaleId, sale.id) };
  }
  if (!full) return {};
  const [reissue] = await tx
    .select({
      originalSaleId: saleReissues.originalSaleId,
      creditSaleId: saleReissues.creditSaleId,
    })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, sale.id));
  return reissue === undefined
    ? {}
    : { replaces: await standingAtReissue(tx, reissue.originalSaleId, reissue.creditSaleId) };
}

/** {@link readInvoiceTyping}'s `invoiceType` as an SQL expression over `table`, `sales` or an
 * alias of it. */
export function invoiceTypeSql(
  table: Record<"correctsSaleId" | "counterpartyTaxId" | "correctionReason", SQLWrapper> = sales,
): SQL<NonNullable<InvoiceTyping["invoiceType"]>> {
  return sql`case
    when ${table.correctsSaleId} is not null then case
      when ${table.counterpartyTaxId} is null then 'R5'
      when ${table.correctionReason} = 'article_80' then 'R1'
      else 'R4' end
    when ${table.counterpartyTaxId} is not null then 'F1'
    else 'F2' end`;
}

async function correctedVersion(
  tx: Transaction,
  sale: TypedSale,
  correctsSaleId: string,
): Promise<NonNullable<InvoiceTyping["corrects"]>> {
  if (sale.restatesSaleId !== null) {
    return {
      ...(await namedInvoice(tx, sale.restatesSaleId)),
      inFull: true,
      rectificationAmount: centsToDecimal(sale.total),
    };
  }
  if (sale.replacesOriginal) {
    return {
      ...(await namedInvoice(tx, correctsSaleId)),
      inFull: true,
      rectificationAmount: "0.00",
      replacement: true,
    };
  }
  return namedInvoice(tx, await latestVersionOf(tx, brandSaleId(correctsSaleId)));
}

/**
 * An ordinary sale is F1 when it names a customer and F2 otherwise. A corrective naming a customer
 * corrects a full invoice: R1 when its reason is article 80, R4 otherwise (a replacement's is
 * always "other"); one naming nobody is R5. A restatement names the version it replaces, in full; a
 * replacement the invoice it replaces, in full; and a correction by differences the latest version
 * of the invoice it corrects.
 */
export async function readInvoiceTyping(tx: Transaction, sale: TypedSale): Promise<InvoiceTyping> {
  const recipient = storedRecipient(sale);
  const full = sale.counterpartyTaxId !== null;
  if (sale.correctsSaleId === null) {
    return {
      invoiceType: full ? "F1" : "F2",
      ...(await reissueLinks(tx, sale, full)),
      ...saleDayOf(sale),
      ...recipient,
    };
  }
  return {
    invoiceType: full ? (sale.correctionReason === "article_80" ? "R1" : "R4") : "R5",
    corrects: await correctedVersion(tx, sale, sale.correctsSaleId),
    ...saleDayOf(sale),
    ...recipient,
  };
}
