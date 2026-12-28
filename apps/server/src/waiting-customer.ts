import { and, eq } from "drizzle-orm";
import { WAITING_CUSTOMER_KEY, WAITING_CUSTOMER_KIND, type WaitingCustomer } from "@waitron/core";
import { serviceCommands, type Transaction } from "@waitron/db";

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
