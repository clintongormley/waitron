import { and, eq, exists, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { readWaitingCustomers } from "@waitron/core";
import { billReopenings, sales, standingDocumentId, type Transaction } from "@waitron/db";
import { latestVersionIdSql } from "./latest-version-sql.js";
import { recipientColumns, type InvoiceChoiceRow } from "./working-order-invoice.js";

/** A full-invoice customer as the till names one: legal name and address are not compared. */
export interface InvoiceIdentity {
  taxId: string;
  identifierType: string | null;
  identifierCountryCode: string | null;
}

export type NamedInvoice = Omit<InvoiceChoiceRow, "invoiceDelivery">;

export function identityOf(bill: NamedInvoice): InvoiceIdentity | null {
  if (bill.invoiceType !== "F1" || bill.recipientTaxId === null) return null;
  return {
    taxId: bill.recipientTaxId,
    identifierType: bill.recipientIdentifierType,
    identifierCountryCode: bill.recipientIdentifierCountryCode,
  };
}

export function sameIdentity(a: InvoiceIdentity | null, b: InvoiceIdentity | null): boolean {
  return (
    a?.taxId === b?.taxId &&
    a?.identifierType === b?.identifierType &&
    a?.identifierCountryCode === b?.identifierCountryCode
  );
}

/** `now` with the delivery of `stored` while both name the same customer or none, else with none. */
export function withDelivery(now: NamedInvoice, stored: InvoiceChoiceRow): InvoiceChoiceRow {
  const same = sameIdentity(identityOf(now), identityOf(stored));
  return { ...now, invoiceDelivery: same ? stored.invoiceDelivery : null };
}

/** What {@link readReopenedInvoices} names for each of `bills`, in place of its order's stored
 * choice, which filing never updates; its delivery as {@link withDelivery} keeps it. */
export async function readReopenedChoices(
  tx: Transaction,
  bills: readonly (InvoiceChoiceRow & { id: string })[],
): Promise<Map<string, InvoiceChoiceRow>> {
  const stored = new Map(bills.map((bill) => [bill.id, bill]));
  const invoices = await readReopenedInvoices(tx, [...stored.keys()]);
  return new Map([...invoices].map(([id, now]) => [id, withDelivery(now, stored.get(id)!)]));
}

/** The type and customer each bill's invoice names: the customer waiting on the bill, else the one
 * its latest version names. Leaves out a bill never reopened, whose stored choice stands. */
export async function readReopenedInvoices(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, NamedInvoice>> {
  if (billIds.length === 0) return new Map();
  const latest = alias(sales, "latest_version");
  const invoice = sql`coalesce(${standingDocumentId(sql`${sales.id}`, "invoice")}, ${sales.id})`;
  const named = await tx
    .select({
      billId: sales.workingOrderId,
      recipientTaxId: latest.counterpartyTaxId,
      recipientLegalName: latest.counterpartyLegalName,
      recipientAddress: latest.counterpartyAddress,
      recipientCountryCode: latest.counterpartyCountryCode,
      recipientIdentifierType: latest.counterpartyIdentifierType,
      recipientIdentifierCountryCode: latest.counterpartyIdentifierCountryCode,
    })
    .from(sales)
    .innerJoin(latest, eq(latest.id, latestVersionIdSql(invoice)))
    .where(
      and(
        inArray(sales.workingOrderId, [...billIds]),
        exists(
          tx
            .select({ id: billReopenings.id })
            .from(billReopenings)
            .where(eq(billReopenings.workingOrderId, sales.workingOrderId)),
        ),
      ),
    );
  const reopened = named.map((row) => row.billId!);
  const waiting = await readWaitingCustomers(tx, reopened);
  return new Map(
    named.map(({ billId, ...latestNames }) => {
      const customer = waiting.get(billId!)?.customer;
      const recipient = customer === undefined ? latestNames : recipientColumns(customer);
      return [
        billId!,
        { invoiceType: recipient.recipientTaxId === null ? "F2" : "F1", ...recipient },
      ];
    }),
  );
}
