import { and, eq } from "drizzle-orm";
import { type Database, withTransaction } from "@waitron/db";
import { payments, type CheckoutResult } from "@waitron/payments";
import { ONLINE_PAYMENT_PROVIDER } from "@waitron/composition";

export async function saveCheckoutResult(
  db: Database,
  paymentRef: string,
  result: CheckoutResult,
  now: Date,
) {
  // A verified charge must survive a refusal to issue the receipt. A late
  // checkout link must never overwrite a capture or revive a released hold.
  const key = and(
    eq(payments.provider, ONLINE_PAYMENT_PROVIDER),
    eq(payments.paymentRef, paymentRef),
  );
  const [changed] = await withTransaction(db, (tx) =>
    tx
      .update(payments)
      .set({
        checkoutId: result.checkoutId,
        updatedAt: now.toISOString(),
        ...(result.state === "paid" && {
          state: "captured" as const,
          externalRef: result.externalRef,
          settledAt: now.toISOString(),
        }),
      })
      .where(and(key, eq(payments.state, "initiated")))
      .returning({ id: payments.billPaymentId }),
  );
  return changed;
}
