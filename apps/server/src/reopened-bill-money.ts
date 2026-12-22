import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { centsToDecimal, decimalToCents, subtractDecimal, type Decimal } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { advancesTakenOff, readBillFigures } from "./bill-payment-rows.js";
import { givenBackCentsSql, heldCentsSql, keptCentsSql } from "./closed-bill-money.js";

/** A reopened bill's money, in cents: its live total less its advances and less what its give-backs
 * took off ({@link givenBackCentsSql}), which its close leaves given; what its sale has kept; and
 * what it owes (negative when overpaid). */
export interface ReopenedBillMoney {
  due: number;
  kept: number;
  owed: number;
}

/** What each of these bills that has issued a sale has kept on it, and given back off it, in
 * cents. */
async function readOnSale(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, { kept: number; givenBack: number }>> {
  if (billIds.length === 0) return new Map();
  const { rows } = await tx.execute<{ bill: string; kept: number; givenBack: number }>(
    sql`select s.working_order_id as bill,
        ${keptCentsSql(sql`s.id`, sql`s.working_order_id`)} + ${heldCentsSql(sql`s.working_order_id`)} as kept,
        ${givenBackCentsSql(sql`s.id`)} as "givenBack"
      from sales s where s.working_order_id in (${sql.join(
        billIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  );
  return new Map(
    rows.map((row) => [row.bill, { kept: Number(row.kept), givenBack: Number(row.givenBack) }]),
  );
}

/** {@link ReopenedBillMoney} of each of these reopened bills that has issued a sale. The open bill's
 * own money reads do not see a refund given back through a tender, so a reopened bill's money is
 * read here instead. `totals` holds the live totals the caller has read already; a bill it leaves
 * out is priced. */
export async function reopenedBillMoney(
  tx: Transaction,
  billIds: readonly string[],
  totals: ReadonlyMap<string, Decimal> = new Map(),
): Promise<Map<string, ReopenedBillMoney>> {
  const onSale = await readOnSale(tx, billIds);
  const answers = new Map<string, ReopenedBillMoney>();
  if (onSale.size === 0) return answers;
  const advances = await readBillAdvances(tx, [...onSale.keys()]);
  for (const [billId, sale] of onSale) {
    const total = totals.get(billId);
    const liveDue =
      total === undefined
        ? (await readBillFigures(tx, billId, advances)).due
        : subtractDecimal(total, advancesTakenOff(advances, billId));
    answers.set(billId, moneyAt(liveDue, sale));
  }
  return answers;
}

/** {@link ReopenedBillMoney} of the reopened bill `billId`, whose live total less its advances is
 * `liveDue`; undefined when it has issued no sale. */
export async function reopenedMoneyAt(
  tx: Transaction,
  billId: string,
  liveDue: Decimal,
): Promise<ReopenedBillMoney | undefined> {
  const sale = (await readOnSale(tx, [billId])).get(billId);
  return sale && moneyAt(liveDue, sale);
}

/** What the reopened bill `billId` owes, in cents ({@link reopenedMoneyAt}). */
export async function reopenedOwed(
  tx: Transaction,
  billId: string,
  liveDue: Decimal,
): Promise<number | undefined> {
  return (await reopenedMoneyAt(tx, billId, liveDue))?.owed;
}

function moneyAt(
  liveDue: Decimal,
  { kept, givenBack }: { kept: number; givenBack: number },
): ReopenedBillMoney {
  const due = decimalToCents(liveDue) - givenBack;
  return { due, kept, owed: due - kept };
}

/** What the reopened bill is overpaid ({@link ReopenedBillMoney}), or undefined when it is not. */
export async function reopenedOverpaid(
  tx: Transaction,
  billId: string,
): Promise<Decimal | undefined> {
  const owed = (await reopenedBillMoney(tx, [billId])).get(billId)?.owed ?? 0;
  return owed < 0 ? centsToDecimal(-owed) : undefined;
}
