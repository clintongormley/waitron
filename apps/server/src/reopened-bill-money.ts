import { sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { centsToDecimal, decimalToCents, subtractDecimal, type Decimal } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { advancesTakenOff, readBillFigures } from "./bill-payment-rows.js";
import {
  givenBackCentsSql,
  handedBackCentsSql,
  heldCentsSql,
  keptCentsSql,
  paidForReturnedSql,
} from "./closed-bill-money.js";

/** A reopened bill's money, in cents: its live total less its advances and less what its give-backs
 * took off ({@link givenBackCentsSql}), which its close leaves given; what its sale has kept; and
 * what it owes (negative when overpaid). */
export interface ReopenedBillMoney {
  due: number;
  kept: number;
  owed: number;
}

type SaleMoney = {
  kept: number;
  givenBack: number;
  handedBack: number;
  advanceReturned: number;
  forReturned: number;
};

export function waitingAdvanceRefundSql(bill: SQL): SQL {
  return sql`(select coalesce(sum(r.applied_amount), 0)
          from bill_payments p
          join bill_advances a on a.bill_payment_id = p.id
          join invoice_corrections c on c.original_sale_id = a.advance_sale_id
          join invoice_correction_refunds l on l.invoice_correction_id = c.id
          join refunds r on r.id = l.tender_refund_id
          where p.working_order_id = ${bill} and c.state = 'open'
            and +r.state = 'completed')`;
}

/** What each of these bills that has issued a sale has kept on it, and given back off it, in
 * cents. */
async function readOnSale(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, SaleMoney>> {
  if (billIds.length === 0) return new Map();
  // Once filed, the smaller advance deduction already accounts for this payout.
  const { rows } = await tx.execute<SaleMoney & { bill: string }>(
    sql`select s.working_order_id as bill,
        ${keptCentsSql(sql`s.id`, sql`s.working_order_id`)} + ${heldCentsSql(sql`s.working_order_id`)} as kept,
        ${givenBackCentsSql(sql`s.id`)} as "givenBack",
        ${handedBackCentsSql(sql`s.id`)} as "handedBack",
        ${waitingAdvanceRefundSql(sql`s.working_order_id`)} as "advanceReturned",
        ${paidForReturnedSql(keptCentsSql(sql`s.id`, sql`s.working_order_id`), sql`s.working_order_id`)} as "forReturned"
      from sales s where s.working_order_id in (${sql.join(
        billIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  );
  return new Map(
    rows.map((row) => [
      row.bill,
      {
        kept: Number(row.kept),
        givenBack: Number(row.givenBack),
        handedBack: Number(row.handedBack),
        advanceReturned: Number(row.advanceReturned),
        forReturned: Number(row.forReturned),
      },
    ]),
  );
}

/** {@link ReopenedBillMoney} of each of these unsettled bills that has issued a sale. The open bill's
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
): Promise<(ReopenedBillMoney & { handedBack: number }) | undefined> {
  const sale = (await readOnSale(tx, [billId])).get(billId);
  return sale && { ...moneyAt(liveDue, sale), handedBack: sale.handedBack };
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
  { kept, givenBack, advanceReturned, forReturned }: SaleMoney,
): ReopenedBillMoney {
  const due = decimalToCents(liveDue) + advanceReturned - givenBack;
  // With every dish off, the money still pays the other box's sale of the bill.
  return { due, kept, owed: due - kept + (due === 0 ? forReturned : 0) };
}

/** What the reopened bill is overpaid ({@link ReopenedBillMoney}), or undefined when it is not. */
export async function reopenedOverpaid(
  tx: Transaction,
  billId: string,
): Promise<Decimal | undefined> {
  const owed = (await reopenedBillMoney(tx, [billId])).get(billId)?.owed ?? 0;
  return owed < 0 ? centsToDecimal(-owed) : undefined;
}
