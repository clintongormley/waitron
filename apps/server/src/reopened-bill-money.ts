import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { centsToDecimal, decimalToCents, type Decimal } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { readBillFigures } from "./bill-payment-rows.js";
import { keptCentsSql } from "./closed-bill-money.js";

/** A reopened bill's money, in cents: its live total less its advances, what its sale has kept,
 * and what it owes (negative when overpaid). */
export interface ReopenedBillMoney {
  due: number;
  kept: number;
  owed: number;
}

/** What each of these bills that has issued a sale has kept on it, in cents ({@link keptCentsSql}). */
export async function keptOnSale(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, number>> {
  if (billIds.length === 0) return new Map();
  const { rows } = await tx.execute<{ bill: string; kept: number }>(
    sql`select s.working_order_id as bill,
        ${keptCentsSql(sql`s.id`, sql`s.working_order_id`)} as kept
      from sales s where s.working_order_id in (${sql.join(
        billIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  );
  return new Map(rows.map((row) => [row.bill, Number(row.kept)]));
}

/** {@link ReopenedBillMoney} of each of these reopened bills that has issued a sale. The open bill's
 * own money reads do not see a refund given back through a tender, so a reopened bill's money is
 * read here instead. */
export async function reopenedBillMoney(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, ReopenedBillMoney>> {
  const kept = await keptOnSale(tx, billIds);
  const answers = new Map<string, ReopenedBillMoney>();
  if (kept.size === 0) return answers;
  const advances = await readBillAdvances(tx, [...kept.keys()]);
  for (const [billId, keptCents] of kept) {
    const due = decimalToCents((await readBillFigures(tx, billId, advances)).due);
    answers.set(billId, { due, kept: keptCents, owed: due - keptCents });
  }
  return answers;
}

/** What the reopened bill is paid over its live total, or undefined when it is not. */
export async function reopenedOverpaid(
  tx: Transaction,
  billId: string,
): Promise<Decimal | undefined> {
  const owed = (await reopenedBillMoney(tx, [billId])).get(billId)?.owed ?? 0;
  return owed < 0 ? centsToDecimal(-owed) : undefined;
}
