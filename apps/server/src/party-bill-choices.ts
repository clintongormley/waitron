import { inArray } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";

/** What each of these bills has stored of its own: its revision, its invoice, customer and receipt
 * language as staff chose them, and the bill it was reopened from. */
export async function readBillChoices(tx: Transaction, billIds: readonly string[]) {
  if (billIds.length === 0) return new Map<string, never>();
  const choices = await tx
    .select({
      id: workingOrders.id,
      revision: workingOrders.revision,
      invoiceType: workingOrders.invoiceType,
      invoiceDelivery: workingOrders.invoiceDelivery,
      taxId: workingOrders.recipientTaxId,
      identifierType: workingOrders.recipientIdentifierType,
      identifierCountryCode: workingOrders.recipientIdentifierCountryCode,
      legalName: workingOrders.recipientLegalName,
      address: workingOrders.recipientAddress,
      countryCode: workingOrders.recipientCountryCode,
      receiptLocale: workingOrders.receiptLocale,
      reopenedFrom: workingOrders.reopenedFrom,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, [...billIds]));
  return new Map(choices.map((choice) => [choice.id, choice]));
}
