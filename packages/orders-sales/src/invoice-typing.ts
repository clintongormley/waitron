import { eq } from "drizzle-orm";
import { invoiceSeries, saleReissues, sales, type Transaction } from "@waitron/db";
import { formatInvoiceNumber, replacementOrSelf } from "@waitron/core";
import { localCalendarDate, saleId as brandSaleId } from "@waitron/shared";
import { storedRecipientIdentifier, type InvoiceRecipient } from "./invoice-selection.js";

export type TypedSale = Pick<
  typeof sales.$inferSelect,
  | "id"
  | "creditsSaleId"
  | "correctsSaleId"
  | "replacesOriginal"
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

export interface NamedInvoice {
  invoiceNumber: string;
  issuedAt: string;
  issuedOffsetMinutes?: number;
}

export interface InvoiceTyping {
  invoiceType?: "F1" | "F2" | "R1" | "R4" | "R5";
  /** On a corrective invoice (R1, R4, R5), the invoice it corrects; `inFull` when it replaces it whole. */
  corrects?: NamedInvoice & { inFull?: true };
  /** On a full invoice a receipt was made into (`sale_reissues`), and on the credit cancelling that
   * receipt: the receipt's replacement when it has one, else the receipt. */
  replaces?: NamedInvoice;
  credits?: NamedInvoice;
  /** The real day (`YYYY-MM-DD`) of the sale, when it is not its issue day: an F1/F2 issued on a later day, or a replacement. */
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

async function namedInvoice(tx: Transaction, saleId: string): Promise<NamedInvoice> {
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

async function standingReceipt(tx: Transaction, receiptId: string): Promise<NamedInvoice> {
  return namedInvoice(tx, await replacementOrSelf(tx, brandSaleId(receiptId)));
}

/** Only a full invoice can be a reissue's (`sale_reissues_check_pair`), so a ticket reads nothing. */
async function reissueLinks(
  tx: Transaction,
  sale: TypedSale,
  full: boolean,
): Promise<Pick<InvoiceTyping, "replaces" | "credits">> {
  if (sale.creditsSaleId !== null) {
    return { credits: await standingReceipt(tx, sale.creditsSaleId) };
  }
  if (!full) return {};
  const [reissue] = await tx
    .select({ originalSaleId: saleReissues.originalSaleId })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, sale.id));
  return reissue === undefined
    ? {}
    : { replaces: await standingReceipt(tx, reissue.originalSaleId) };
}

/**
 * An ordinary sale is F1 when it names a customer and F2 otherwise. A corrective naming a customer
 * corrects a full invoice: R4 when it replaces it, R1 otherwise; one naming nobody is R5. Each
 * names the invoice it corrects.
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
    invoiceType: full ? (sale.replacesOriginal ? "R4" : "R1") : "R5",
    corrects: {
      ...(await namedInvoice(tx, sale.correctsSaleId)),
      ...(sale.replacesOriginal ? { inFull: true as const } : {}),
    },
    ...saleDayOf(sale),
    ...recipient,
  };
}
