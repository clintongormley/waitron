import { sql, type SQL } from "drizzle-orm";
import { cameBackSql, correctivesOf, type Transaction } from "@waitron/db";
import { centsToDecimal, decimalToCents, subtractDecimal, type Decimal } from "@waitron/shared";
import { readBillAdvances } from "./bill-advances.js";
import { advancesTakenOff, readBillFigures } from "./bill-payment-rows.js";
import { otherBoxLeft } from "./bill-reopen-change.js";
import {
  deductedBySql,
  deferredCentsSql,
  givenBackCentsSql,
  handedBackCentsSql,
  heldCentsSql,
  keptCentsSql,
  owedAfterDeferred,
} from "./closed-bill-money.js";

/** A reopened bill's price after advances and give-backs, or the total
 * left by the other box's returned corrections. `kept` includes a deferred payment, and a lower
 * total comes off that part first. Negative owed means overpaid. */
export interface ReopenedBillMoney {
  /** Apply the difference to the whole meal so its deposit stays in the displayed total. */
  returnedAdjustment?: number;
  due: number;
  kept: number;
  owed: number;
}

type SaleMoney = {
  kept: number;
  deferred: number;
  otherBox: number | null;
  givenBack: number;
  handedBack: number;
  advanceReturned: number;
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
        (select sum(c.total + ${deductedBySql(sql`c.id`)}) from bill_reopenings br
          join sales c on ${correctivesOf(sql`c`, sql`s.id`)} and ${cameBackSql(sql`c`)} and c.vat_breakdown <> '[]'
          where br.working_order_id = s.working_order_id and br.closed_at is null) as "otherBox",
        ${keptCentsSql(sql`s.id`, sql`s.working_order_id`)} + ${heldCentsSql(sql`s.working_order_id`)} as kept,
        ${deferredCentsSql(sql`s.id`)} as deferred,
        ${givenBackCentsSql(sql`s.id`)} as "givenBack",
        ${handedBackCentsSql(sql`s.id`)} as "handedBack",
        ${waitingAdvanceRefundSql(sql`s.working_order_id`)} as "advanceReturned"
      from sales s where s.working_order_id in (${sql.join(
        billIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  );
  return new Map(
    rows.map((row) => [
      row.bill,
      {
        otherBox: row.otherBox,
        kept: Number(row.kept),
        deferred: Number(row.deferred),
        givenBack: Number(row.givenBack),
        handedBack: Number(row.handedBack),
        advanceReturned: Number(row.advanceReturned),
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
    const due = await returnedDue(tx, billId, liveDue, sale);
    answers.set(billId, moneyAt(liveDue, sale, due));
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
  if (!sale) return undefined;
  const returnedTotal = await returnedDue(tx, billId, liveDue, sale);
  return { ...moneyAt(liveDue, sale, returnedTotal), handedBack: sale.handedBack };
}

/** What the reopened bill `billId` owes, in cents ({@link reopenedMoneyAt}). */
export async function reopenedOwed(
  tx: Transaction,
  billId: string,
  liveDue: Decimal,
): Promise<number | undefined> {
  return (await reopenedMoneyAt(tx, billId, liveDue))?.owed;
}

async function returnedDue(tx: Transaction, billId: string, liveDue: Decimal, sale: SaleMoney) {
  if (sale.otherBox === null) return;
  return decimalToCents(liveDue) - sale.givenBack + (await otherBoxLeft(tx, billId, sale.otherBox));
}

function moneyAt(
  liveDue: Decimal,
  { kept, deferred, givenBack, advanceReturned }: SaleMoney,
  returnedTotal?: number,
): ReopenedBillMoney {
  const live = decimalToCents(liveDue) - givenBack;
  const due = (returnedTotal ?? live) + advanceReturned;
  return {
    due,
    kept,
    owed: owedAfterDeferred(due - kept, deferred),
    ...(returnedTotal === undefined ? {} : { returnedAdjustment: returnedTotal - live }),
  };
}

/** What the reopened bill is overpaid ({@link ReopenedBillMoney}), or undefined when it is not. */
export async function reopenedOverpaid(
  tx: Transaction,
  billId: string,
): Promise<Decimal | undefined> {
  const owed = (await reopenedBillMoney(tx, [billId])).get(billId)?.owed ?? 0;
  return owed < 0 ? centsToDecimal(-owed) : undefined;
}
