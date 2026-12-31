import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import {
  invoiceSeries,
  linkFromReceipt,
  returnedSaleBills,
  saleLines,
  saleReissues,
  sales,
  standingDocumentId,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  firstOfRepeats,
  formatInvoiceNumber,
  leavesNoMeal,
  versionNamedBySql,
} from "@waitron/core";
import { centsToDecimal, localCalendarDate, saleId as brandSaleId } from "@waitron/shared";
import { storedInvoiceRecipient, type InvoiceRecipient } from "./invoice-selection.js";

export type TypedSale = Pick<
  typeof sales.$inferSelect,
  | "id"
  | "creditsSaleId"
  | "correctsSaleId"
  | "replacesOriginal"
  | "correctionReason"
  | "restatesSaleId"
  | "repeatsSaleId"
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

/**
 * A correction that leaves nothing of the meal on its invoice, or a receipt's credit, prints one
 * line per VAT rate instead of its dishes: in the restaurant-service words, or the takeaway words
 * for a bill taken away.
 */
export type OneLine = "service" | "takeaway";

/** A breakdown for whole removals only. Deducting an advance again would count its
 * change as part of the reduction on the dishes. */
export interface BacksOut {
  reduction: string;
  advances: { invoiceNumber: string; amount: string }[];
}

export interface InvoiceTyping {
  invoiceType?: "F1" | "F2" | "R1" | "R4" | "R5";
  /**
   * On a corrective invoice (R1, R4, R5), the version of the invoice it corrects: a restatement
   * names the version it replaces, a Q37 replacement the invoice, a correction by differences the
   * version it was filed against. `inFull` when it replaces that version whole, with `rectificationAmount` its
   * change ("0.00" on a replacement, which is the only one marked `replacement`), parted in
   * `backsOut` only when all the deductions it reversed were removed in full.
   */
  corrects?: DatedInvoice & {
    inFull?: true;
    rectificationAmount?: string;
    backsOut?: BacksOut;
    replacement?: true;
    oneLine?: OneLine;
  };
  /** On a full invoice made from a receipt (`sale_reissues`), and on the credit cancelling that
   * receipt: what stood for the receipt when both were issued, its replacement if one was already
   * recorded, else the receipt. */
  replaces?: DatedInvoice;
  credits?: DatedInvoice & { oneLine?: OneLine };
  /** The real day (`YYYY-MM-DD`) of the sale, when it is not its issue day. */
  saleDay?: string;
  recipient?: InvoiceRecipient;
}

/** Whether a document of this type prints the full-invoice layout: an F1, or an R1 or R4 corrective
 * of one. */
export function printsAsFullInvoice(invoiceType: InvoiceTyping["invoiceType"]): boolean {
  return invoiceType === "F1" || invoiceType === "R1" || invoiceType === "R4";
}

function storedRecipient(sale: TypedSale): Pick<InvoiceTyping, "recipient"> {
  const recipient = storedInvoiceRecipient(sale);
  return recipient === null ? {} : { recipient };
}

function saleDayOf(sale: TypedSale): Pick<InvoiceTyping, "saleDay"> {
  return sale.supplyDay !== null &&
    sale.supplyDay !== localCalendarDate(new Date(sale.issuedAt), sale.issuedOffsetMinutes)
    ? { saleDay: sale.supplyDay }
    : {};
}

async function namedInvoice(tx: Transaction, saleId: string | SQL<string>): Promise<DatedInvoice> {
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
 * (node:sqlite in `node:26-slim`, Node v26.13.1, 2026-11-30).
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
    )
    // Prefer the issuer's own replacement. A credit can also inherit a replacement before takeover.
    .orderBy(
      sql`(${sales.nodeId} = (select node_id from sales where id = ${creditId})) desc, ${sales}.rowid`,
    )
    .limit(1);
  return namedInvoice(tx, replacement?.id ?? receiptId);
}

/**
 * The dining of the order `invoiceId` was issued from. A replacement and a full invoice made from
 * a ticket have no order of their own, so it is read through the invoice replaced or the ticket; a
 * sale a handover returned has none either, so it is read through the bill `returned_sale_bills`
 * names.
 */
async function diningOf(tx: Transaction, invoiceId: string): Promise<string | null> {
  let id: string | null = invoiceId;
  while (id !== null) {
    const [invoice] = await tx
      .select({
        dining: workingOrders.dining,
        replaced: sql<
          string | null
        >`case when ${sales.replacesOriginal} then ${sales.correctsSaleId} end`,
        reissuedFrom: saleReissues.originalSaleId,
      })
      .from(sales)
      .leftJoin(returnedSaleBills, eq(returnedSaleBills.saleId, sales.id))
      .leftJoin(
        workingOrders,
        eq(
          workingOrders.id,
          sql`coalesce(${sales.workingOrderId}, ${returnedSaleBills.workingOrderId})`,
        ),
      )
      .leftJoin(saleReissues, eq(saleReissues.invoiceSaleId, sales.id))
      .where(eq(sales.id, id));
    if (invoice!.dining !== null) return invoice!.dining;
    id = invoice!.replaced ?? invoice!.reissuedFrom;
  }
  return null;
}

/**
 * {@link OneLine} for a document cancelling `invoiceId`, by the dining of the order that
 * invoice comes from ("service" when there is none). An advance's own document keeps its one
 * payment-on-account line, which names what was paid.
 */
async function oneLineFor(tx: Transaction, invoiceId: string): Promise<{ oneLine?: OneLine }> {
  const [advance] = await tx
    .select({ saleId: saleLines.saleId })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, invoiceId), eq(saleLines.advanceRole, "payment_on_account")))
    .limit(1);
  if (advance !== undefined) return {};
  return { oneLine: (await diningOf(tx, invoiceId)) === "takeaway" ? "takeaway" : "service" };
}

/**
 * Whether the correction by differences `sale` left nothing of the meal on `correctsSaleId`, summed as
 * `recordCorrection` checks what is left: from the invoice it names, over the corrections written
 * up to and including this one, or the first it repeats.
 */
async function cancelsInvoice(
  tx: Transaction,
  sale: TypedSale,
  correctsSaleId: string,
): Promise<boolean> {
  return leavesNoMeal(tx, brandSaleId(correctsSaleId), brandSaleId(sale.id));
}

/** Only a full invoice can be a reissue's (`sale_reissues_check_pair`), so a ticket reads nothing;
 * only one made from a receipt replaces it, never one moved from another full invoice. */
async function reissueLinks(
  tx: Transaction,
  sale: TypedSale,
  full: boolean,
): Promise<Pick<InvoiceTyping, "replaces" | "credits">> {
  if (sale.creditsSaleId !== null) {
    return {
      credits: {
        ...(await standingAtReissue(tx, sale.creditsSaleId, sale.id)),
        ...(await oneLineFor(tx, sale.creditsSaleId)),
      },
    };
  }
  if (!full) return {};
  const [reissue] = await tx
    .select({
      originalSaleId: saleReissues.originalSaleId,
      creditSaleId: saleReissues.creditSaleId,
    })
    .from(saleReissues)
    .where(
      and(eq(saleReissues.invoiceSaleId, sale.id), linkFromReceipt(saleReissues.creditSaleId)),
    );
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
  // A correction issued again names the refused one, and states that line's first change.
  const { repeatsSaleId } = sale;
  const change = repeatsSaleId === null ? sale : await firstOfRepeats(tx, brandSaleId(sale.id));
  if (sale.restatesSaleId !== null) {
    return {
      ...(await namedInvoice(tx, repeatsSaleId ?? sale.restatesSaleId)),
      inFull: true,
      rectificationAmount: centsToDecimal(change.total),
      ...(await backsOutIn(tx, change)),
    };
  }
  if (sale.replacesOriginal) {
    const [replaced] = await tx
      .select({ creditsSaleId: sales.creditsSaleId })
      .from(sales)
      .where(eq(sales.id, correctsSaleId));
    return {
      ...(await namedInvoice(tx, correctsSaleId)),
      inFull: true,
      rectificationAmount: "0.00",
      replacement: true,
      // A credit's replacement prints as the credit it replaces did.
      ...(replaced!.creditsSaleId === null ? {} : await oneLineFor(tx, replaced!.creditsSaleId)),
    };
  }
  return {
    ...(await namedInvoice(
      tx,
      repeatsSaleId ?? versionNamedBySql(sql`${sale.id}`, sql`${correctsSaleId}`),
    )),
    ...((await cancelsInvoice(tx, sale, correctsSaleId))
      ? await oneLineFor(tx, correctsSaleId)
      : {}),
  };
}

async function backsOutIn(tx: Transaction, sale: TypedSale): Promise<{ backsOut?: BacksOut }> {
  const deductions = await tx
    .select({
      gross: saleLines.lineGross,
      corrects: saleLines.correctsLineId,
      advanceId: saleLines.deductsSaleId,
      fullInvoiceId: standingDocumentId(sql`${saleLines.deductsSaleId}`, "invoice"),
    })
    .from(saleLines)
    .where(and(eq(saleLines.saleId, sale.id), eq(saleLines.advanceRole, "deduction")))
    .orderBy(saleLines.lineNo);
  if (deductions.length === 0 || deductions.some((row) => row.corrects === null)) return {};
  const advances = [];
  let reduction = sale.total;
  for (const { gross, advanceId, fullInvoiceId } of deductions) {
    const { invoiceNumber } = await namedInvoice(tx, fullInvoiceId ?? advanceId!);
    advances.push({ invoiceNumber, amount: centsToDecimal(gross!) });
    reduction -= gross!;
  }
  return { backsOut: { reduction: centsToDecimal(reduction), advances } };
}

/**
 * An ordinary sale is F1 when it names a customer and F2 otherwise. A corrective naming a customer
 * corrects a full invoice: R1 when its reason is article 80, R4 otherwise (a replacement's is
 * always "other"); one naming nobody is R5. A restatement names the version it replaces, in full; a
 * replacement the invoice it replaces, in full; and a correction by differences the version it
 * was filed against (`versionNamedBySql`).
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
