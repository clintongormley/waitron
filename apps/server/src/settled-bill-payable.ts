import { and, eq, sql, type SQL } from "drizzle-orm";
import { billPayments, refunds, tenders, type Database, type Transaction } from "@waitron/db";
import { centsToDecimal, subtractDecimal, type Decimal } from "@waitron/shared";
import type { BillFunds } from "./bill-allocation.js";
import { fundsOf, type PaymentMoney } from "./bill-payment-rows.js";
import { closedBillMoney } from "./closed-bill-money.js";

/** What the settled bill still owes, in cents (frame 8), or undefined when it owes nothing. */
export async function settledBillOwing(
  tx: Transaction,
  workingOrderId: string,
): Promise<number | undefined> {
  const owed = (await closedBillMoney(tx, [workingOrderId])).get(workingOrderId)?.owed ?? 0;
  return owed > 0 ? owed : undefined;
}

/** {@link fundsOf}, except that a settled bill owing `owed` cents counts as received all but that:
 * its payments' tenders and their refunds are what it has kept, not the payments' own figures. */
export function payableFunds(
  workingOrderId: string,
  total: Decimal,
  held: readonly PaymentMoney[],
  owed: number | undefined,
): BillFunds {
  const funds = fundsOf(workingOrderId, total, held);
  return owed === undefined
    ? funds
    : { ...funds, received: subtractDecimal(total, centsToDecimal(owed)) };
}

/** A refund given back through the tender one of `bills`' payments became, by its submission id. */
export async function tenderRefundBySubmission(
  tx: Database | Transaction,
  bills: SQL,
  submissionId: string,
): Promise<typeof refunds.$inferSelect | undefined> {
  const [found] = await tx
    .select({ refund: refunds })
    .from(refunds)
    .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(
      and(sql`${billPayments.workingOrderId} in ${bills}`, eq(refunds.submissionId, submissionId)),
    );
  return found?.refund;
}
