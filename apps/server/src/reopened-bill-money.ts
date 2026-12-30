import { sql, type SQL } from "drizzle-orm";
import { correctionTargetFor } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { readReturnedCorrections } from "./returned-corrections.js";
import {
  saleId,
  centsToDecimal,
  decimalToCents,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import { takenOffTwice } from "./closed-money-counted-once.js";
import { readBillAdvances } from "./bill-advances.js";
import { advancesTakenOff, readBillFigures } from "./bill-payment-rows.js";
import {
  deferredCentsSql,
  givenBackCentsSql,
  handedBackCentsSql,
  heldCentsSql,
  invoicedCents,
  keptCentsSql,
  owedAfterDeferred,
} from "./closed-bill-money.js";

/** A reopened bill's price after advances and give-backs, or the total left by the other box's
 * returned corrections, what both boxes took off counted once ({@link takenOffTwice}) unless that
 * money has gone back twice. `kept` includes a deferred payment, and a lower total comes off that
 * part first. Negative owed means overpaid. */
export interface ReopenedBillMoney {
  /** Apply the difference to the whole meal so its deposit stays in the displayed total. */
  returnedAdjustment?: number;
  due: number;
  kept: number;
  owed: number;
}

type SaleMoney = {
  kept: number;
  own: string;
  invoice: string | null;
  hasAdvance: number;
  deferred: number;
  givenBack: number;
  handedBack: number;
  advanceReturned: number;
};

export function waitingAdvanceRefundSql(bill: SQL): SQL {
  return sql`((select coalesce(sum(r.applied_amount), 0)
          from bill_payments p
          join bill_advances a on a.bill_payment_id = p.id
          join invoice_corrections c on c.original_sale_id = a.advance_sale_id
          join invoice_correction_refunds l on l.invoice_correction_id = c.id
          join refunds r on r.id = l.tender_refund_id
          where p.working_order_id = ${bill} and c.state = 'open'
            and +r.state = 'completed')
      + (select coalesce(sum(k.amount), 0) from bill_payments kp
          join bill_kept_tips k on k.bill_payment_id = kp.id
          join invoice_corrections kc on kc.id = k.invoice_correction_id and kc.state = 'open'
          where kp.working_order_id = ${bill}))`;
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
    sql`select s.working_order_id as bill, s.id as own,
        (select case when v.restates_sale_id is null then v.id else v.corrects_sale_id end
          from bill_reopenings br join sales v on v.id = br.reopened_version_id
          where br.working_order_id = s.working_order_id and br.closed_at is null
          and exists (select 1 from handover_activations)) as invoice,
        exists (select 1 from bill_advances a join bill_payments p on p.id = a.bill_payment_id
          where p.working_order_id = s.working_order_id) as hasAdvance,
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
        own: row.own,
        invoice: row.invoice,
        hasAdvance: row.hasAdvance,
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
  if (!sale.invoice) return;
  const invoice = saleId(sale.invoice);
  const returned = await readReturnedCorrections(tx, billId, invoice, saleId(sale.own));
  // Day close can deduct only part of a deposit, so compare prices for advances.
  const useClose = returned.closedThere && !sale.hasAdvance;
  if (!useClose && !(returned.any && returned.untouched)) return;
  if (
    (await correctionTargetFor(tx, saleId(sale.own))) !== invoice ||
    (await correctionTargetFor(tx, invoice)) !== invoice
  )
    return;

  const invoiced = invoicedCents(tx, sale.own);
  const once = invoiced + ((await takenOffTwice(tx, [billId])).get(billId) ?? 0);
  // Counting once only stops money going back again. It never asks for money already given back.
  const received = sale.kept - sale.deferred - sale.advanceReturned;
  const total = Math.min(once, Math.max(invoiced, received));
  if (useClose) return total;

  // A change of price alone leaves the same dishes. Compare with the price before the
  // corrections that came back.
  if (decimalToCents(liveDue) - sale.givenBack === invoiced - returned.deltaCents) return total;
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
