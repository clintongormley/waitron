import { inArray } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { readReopenedChoices } from "./reopened-choices.js";
import { INVOICE_CHOICE_SELECT } from "./working-order-invoice.js";

/** What each of these bills has stored of its own: its revision, its invoice, customer and receipt
 * language as staff chose them, and the bill it was reopened from; for a bill ever reopened in place, the
 * invoice and customer are those {@link readReopenedChoices} answers. */
export async function readBillChoices(tx: Transaction, billIds: readonly string[]) {
  if (billIds.length === 0) return new Map<string, never>();
  const choices = await tx
    .select({
      id: workingOrders.id,
      revision: workingOrders.revision,
      ...INVOICE_CHOICE_SELECT,
      receiptLocale: workingOrders.receiptLocale,
      reopenedFrom: workingOrders.reopenedFrom,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, [...billIds]));
  const reopened = await readReopenedChoices(tx, choices);
  return new Map(choices.map((choice) => [choice.id, { ...choice, ...reopened.get(choice.id) }]));
}
