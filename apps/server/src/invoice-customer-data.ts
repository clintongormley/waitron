import { setImmediate as nextTurn } from "node:timers/promises";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import { normaliseInvoiceTaxId, type RecipientIdentifierType } from "@waitron/country-packs";
import { invoiceDeliveries, invoiceSeries, sales } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { jsonFile, type PersonalDataFile } from "@waitron/module";
import { centsToDecimal, saleId as brandSaleId } from "@waitron/shared";
import { readInvoiceDocument } from "./invoice-document.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { storedRecipientIdentifier } from "./invoice-selection.js";
import { invoicePdfFileName } from "./orders-invoice-pdf.js";
import type { Logger } from "./logger.js";
import { SALE_LOOKUP_CHUNK } from "./personal-data-actions.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import type { TradingContext } from "./trading-context.js";

export const INVOICE_CUSTOMER_FILE = "invoices.json";

export interface InvoiceCustomerSale {
  saleId: string;
  invoice: string;
  code: string;
  number: number;
  issuedAt: string;
  name: string;
  taxId: string;
  identifierType?: RecipientIdentifierType;
  identifierCountryCode?: string;
  countryCode: string;
  address: string;
  total: string;
}

export async function findInvoiceCustomerSales(
  tx: Transaction,
  taxId: string,
  options?: {
    chunk?: number;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  },
): Promise<InvoiceCustomerSale[]> {
  const chunk = options?.chunk ?? SALE_LOOKUP_CHUNK;
  // No ORDER BY: ordering by issued_at walks the issue-time index and fetches every row by
  // position, slower than the plain scan (plan decision 6).
  const named = tx.all<{
    id: string;
    counterparty_tax_id: string;
    counterparty_identifier_type: string | null;
    counterparty_identifier_country_code: string | null;
  }>(
    sql`select id, counterparty_tax_id, counterparty_identifier_type, counterparty_identifier_country_code from sales where counterparty_tax_id is not null`,
  );
  const matched = named
    .filter((row) =>
      options?.identifierType === undefined
        ? row.counterparty_identifier_type === null &&
          row.counterparty_identifier_country_code === null &&
          normaliseInvoiceTaxId(row.counterparty_tax_id) === taxId
        : row.counterparty_identifier_type === options.identifierType &&
          row.counterparty_identifier_country_code === options.identifierCountryCode &&
          row.counterparty_tax_id === taxId,
    )
    .map((row) => row.id);
  return readInvoiceCustomerSales(tx, matched, chunk);
}

/** The sales `ids` name, the earliest first; one without a customer has empty customer fields. */
export async function readInvoiceCustomerSales(
  tx: Transaction,
  ids: readonly string[],
  chunk = SALE_LOOKUP_CHUNK,
): Promise<InvoiceCustomerSale[]> {
  const found: InvoiceCustomerSale[] = [];
  for (let start = 0; start < ids.length; start += chunk) {
    const rows = await tx
      .select({
        id: sales.id,
        code: invoiceSeries.code,
        number: sales.invoiceNumber,
        issuedAt: sales.issuedAt,
        name: sales.counterpartyLegalName,
        taxId: sales.counterpartyTaxId,
        identifierType: sales.counterpartyIdentifierType,
        identifierCountryCode: sales.counterpartyIdentifierCountryCode,
        countryCode: sales.counterpartyCountryCode,
        address: sales.counterpartyAddress,
        total: sales.total,
      })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(inArray(sales.id, ids.slice(start, start + chunk)));
    for (const row of rows)
      found.push({
        saleId: row.id,
        invoice: formatInvoiceNumber(row.code, row.number),
        code: row.code,
        number: row.number,
        issuedAt: row.issuedAt,
        name: row.name ?? "",
        taxId: row.taxId ?? "",
        ...storedRecipientIdentifier(row.identifierType, row.identifierCountryCode),
        countryCode: row.countryCode ?? "",
        address: row.address ?? "",
        total: centsToDecimal(row.total),
      });
  }
  return found.sort((a, b) => {
    if (a.issuedAt !== b.issuedAt) return a.issuedAt < b.issuedAt ? -1 : 1;
    return a.saleId < b.saleId ? -1 : 1;
  });
}

export interface InvoiceCustomerFilesDeps {
  db: Database;
  backend: FiscalBackend;
  tradingContext: TradingContext;
  log: Logger;
  /** Default `renderInvoicePdf`; a test passes a stub. */
  render?: (document: ReceiptDocumentInput) => Promise<Uint8Array>;
  /** Default `readInvoiceDocument`; a test passes one that throws. */
  readDocument?: typeof readInvoiceDocument;
}

/** Decision 8: an invoice whose file name an earlier one holds takes the first free `-2`, `-3`, …
 * before `.pdf`; a suffixed name can be another invoice's own, so each is checked. Names are
 * compared ignoring letter case, because a case-insensitive disk unpacks `fa-1.pdf` and
 * `FA-1.pdf` as one file. */
export function uniquePdfPath(
  taken: Set<string>,
  code: string,
  number: number,
  folder: "invoices" | "receipts" = "invoices",
): string {
  const stem = invoicePdfFileName(code, number).slice(0, -".pdf".length);
  let path = `${folder}/${stem}.pdf`;
  for (let suffix = 2; taken.has(path.toLowerCase()); suffix++) {
    path = `${folder}/${stem}-${suffix}.pdf`;
  }
  taken.add(path.toLowerCase());
  return path;
}

interface InvoiceRead {
  sale: InvoiceCustomerSale;
  isReceipt: boolean;
  pdf: string | undefined;
  document: ReceiptDocumentInput;
  taxRecord: boolean;
  emails: {
    to: string;
    requestedAt: string;
    status: (typeof invoiceDeliveries.$inferSelect)["status"];
    sentAt: string | null;
    reportedOutcome: (typeof invoiceDeliveries.$inferSelect)["reportedOutcome"];
    reportedAt: string | null;
  }[];
}

/** With `keepsEmail`, for the visits a person ticked: only the addresses it admits are named, and a
 * sale without a customer is one of `receipts`, with a PDF only if it was sent to one of them. */
export async function buildInvoiceCustomerFiles(
  deps: InvoiceCustomerFilesDeps,
  taxId: string | undefined,
  sales: readonly InvoiceCustomerSale[],
  keepsEmail?: (email: string) => boolean,
) {
  const readDocument = deps.readDocument ?? readInvoiceDocument;
  const render = deps.render ?? renderInvoicePdf;
  // A plain Error, so the boundary answers an opaque 500 rather than the reader's own AppError;
  // a full disk stays findable in the cause chain.
  async function made<T>(saleId: string, step: () => Promise<T>): Promise<T> {
    try {
      return await step();
    } catch (cause) {
      deps.log("error", "invoice_customer.pdf_failed", { saleId });
      throw new Error("an invoice customer's invoice could not be made", { cause });
    }
  }
  // Lock turns read through the database itself, not `withTransaction`: nothing is written, and
  // its closing change-log drain is a write a full disk refuses.
  const tx = deps.db;
  const read: InvoiceRead[] = [];
  const taken = new Set<string>();
  for (const sale of sales) {
    read.push(
      await made(sale.saleId, () =>
        deps.db.withWriteLock(async () => {
          const document = await readDocument(deps.backend, tx, deps.tradingContext, sale.saleId);
          // Decision 11: a filed record is what the box sends to the tax authority. A regime
          // that kept records without sending them would make this flag, and the README's line
          // it gates, wrong.
          const taxRecord =
            (await deps.backend.filedReceiptFor(tx, brandSaleId(sale.saleId))) !== undefined;
          const deliveries = await tx
            .select({
              recipient: invoiceDeliveries.recipient,
              createdAt: invoiceDeliveries.createdAt,
              status: invoiceDeliveries.status,
              completedAt: invoiceDeliveries.completedAt,
              reportedOutcome: invoiceDeliveries.reportedOutcome,
              reportedAt: invoiceDeliveries.reportedAt,
            })
            .from(invoiceDeliveries)
            .where(
              and(eq(invoiceDeliveries.saleId, sale.saleId), eq(invoiceDeliveries.medium, "email")),
            )
            .orderBy(asc(invoiceDeliveries.createdAt), asc(invoiceDeliveries.id));
          const kept = deliveries.filter(({ recipient }) => keepsEmail?.(recipient!) ?? true);
          const isReceipt = keepsEmail !== undefined && sale.taxId === "";
          const wasSent = kept.some(
            (row) => row.status === "sent" || row.reportedOutcome === "sent",
          );
          return {
            sale,
            isReceipt,
            pdf:
              isReceipt && !wasSent
                ? undefined
                : uniquePdfPath(taken, sale.code, sale.number, isReceipt ? "receipts" : "invoices"),
            document: { ...document, duplicate: true },
            taxRecord,
            emails: kept.map((row) => ({
              to: row.recipient!,
              requestedAt: row.createdAt,
              status: row.status,
              sentAt: row.completedAt,
              // Can say "sent" where `status` does not: a late report on an attempt a newer one replaced.
              reportedOutcome: row.reportedOutcome,
              reportedAt: row.reportedAt,
            })),
          };
        }),
      ),
    );
    await nextTurn();
  }
  const pdfs: PersonalDataFile[] = [];
  for (const invoice of read) {
    if (invoice.pdf === undefined) continue;
    pdfs.push({
      name: invoice.pdf,
      content: await made(invoice.sale.saleId, () => render(invoice.document)),
    });
    await nextTurn();
  }
  const invoices = read.filter(({ isReceipt }) => !isReceipt);
  const file = {
    taxId,
    invoices: invoices.map(({ sale, pdf, taxRecord, emails }) => ({
      invoice: sale.invoice,
      issuedAt: sale.issuedAt,
      name: sale.name,
      taxId: sale.taxId,
      ...(sale.identifierType === undefined
        ? {}
        : {
            identifierType: sale.identifierType,
            identifierCountryCode: sale.identifierCountryCode,
          }),
      countryCode: sale.countryCode,
      address: sale.address,
      total: sale.total,
      pdf,
      taxRecord,
      emails,
    })),
  };
  return {
    files: [
      ...(keepsEmail === undefined || invoices.length > 0
        ? [jsonFile(INVOICE_CUSTOMER_FILE, file)]
        : []),
      ...pdfs,
    ],
    receipts: read
      .filter(({ isReceipt }) => isReceipt)
      .map(({ sale, pdf, emails }) => ({
        receipt: sale.invoice,
        issuedAt: sale.issuedAt,
        total: sale.total,
        pdf,
        emails,
      })),
    anyTaxRecord: invoices.some((invoice) => invoice.taxRecord),
    anyEmail: read.some((invoice) => invoice.emails.length > 0),
  };
}
