import { and, eq } from "drizzle-orm";
import {
  customerOfVersion,
  latestVersionOf,
  readWaitingCustomers,
  storedCounterparty,
  WAITING_CUSTOMER_KEY,
  WAITING_CUSTOMER_KIND,
  type WaitingCustomer,
} from "@waitron/core";
import { sameCustomer } from "@waitron/country-packs";
import { serviceCommands, type Transaction } from "@waitron/db";

/** Whether the latest version of the invoice `waiting` waits on names nobody, or another customer than
 * them: an address given for them then gets no document of whoever it names. */
export async function waitsForAnother(tx: Transaction, waiting: WaitingCustomer): Promise<boolean> {
  const latest = await customerOfVersion(tx, await latestVersionOf(tx, waiting.invoiceSaleId));
  const named = storedCounterparty(latest);
  return named === null || !sameCustomer(named, waiting.customer);
}

/** The bills of `billIds` another customer waits on ({@link waitsForAnother}): Pay for items gives
 * the dishes paid from one a receipt. */
export async function billsAwaitingAnother(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Set<string>> {
  const another = new Set<string>();
  for (const [billId, waiting] of await readWaitingCustomers(tx, billIds))
    if (await waitsForAnother(tx, waiting)) another.add(billId);
  return another;
}

/** Makes `waiting` the customer waiting on the reopened bill, in place of any before. */
export async function storeWaitingCustomer(
  tx: Transaction,
  billId: string,
  waiting: WaitingCustomer,
): Promise<void> {
  const result = { value: waiting };
  await tx
    .insert(serviceCommands)
    .values({
      scopeKind: "bill",
      scopeId: billId,
      submissionId: WAITING_CUSTOMER_KEY,
      kind: WAITING_CUSTOMER_KIND,
      fingerprint: "",
      result,
    })
    .onConflictDoUpdate({
      target: [serviceCommands.scopeKind, serviceCommands.scopeId, serviceCommands.submissionId],
      set: { result },
    });
}

export async function deleteWaitingCustomer(tx: Transaction, billId: string): Promise<void> {
  await tx
    .delete(serviceCommands)
    .where(
      and(
        eq(serviceCommands.scopeKind, "bill"),
        eq(serviceCommands.scopeId, billId),
        eq(serviceCommands.submissionId, WAITING_CUSTOMER_KEY),
      ),
    );
}
