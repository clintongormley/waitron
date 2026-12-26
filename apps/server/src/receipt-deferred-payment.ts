import { sql, type SQL } from "drizzle-orm";
import { originalIsReceipt, saleReissues, sales, tenders, type Transaction } from "@waitron/db";
import { readBankAccount } from "@waitron/provisioning";
import { centsToDecimal } from "@waitron/shared";
import { closedBillMoney } from "./closed-bill-money.js";
import type { DeferredPayment } from "./receipt-facts.js";

/**
 * Defined when `saleId`, or a sale it was made from, was closed as a deferred payment; carries the
 * venue's bank account as it is now, and, when that sale also holds other payments, its deferred
 * line's amount as what is still owed: `saleId`'s total less the money the bill has received, and no
 * more than was deferred. Undefined once that is nothing. It follows a sale back through replacements and
 * restatements, and from a full invoice to the receipt it was made from or the full invoice it was
 * moved from; never through corrections by differences, nor from the credit that cancelled
 * either. A version a later restatement restates answers nothing. A full invoice moved to another
 * customer, and every version of it, answers nothing: the new invoice carries the debt, and the old
 * customer must not be asked to pay it too.
 */
export async function readDeferredPayment(
  tx: Transaction,
  saleId: string,
): Promise<DeferredPayment | undefined> {
  const [found] = (await tx.execute(deferredTenderQuery(saleId))).rows as {
    amount: number;
    bill: string;
    total: number;
    partPaid: number;
  }[];
  if (found === undefined) return undefined;
  if (found.partPaid !== 1) return { account: await readBankAccount(tx) };
  // What the bill has kept counts the deferred payment, though it was never received. A sale an old
  // box sent back can have no bill here, and owes what was deferred.
  const kept = (await closedBillMoney(tx, [found.bill])).get(found.bill)?.kept ?? found.total;
  const owed = Math.min(found.amount, found.total - (kept - found.amount));
  if (owed <= 0) return undefined;
  return { account: await readBankAccount(tx), owed: centsToDecimal(owed) };
}

/** Exported for the test that pins its plan. */
export function deferredTenderQuery(saleId: string): SQL {
  // `union`, not `union all`: a sale already reached is not queued again, so a cycle ends.
  // `cross join` keeps the chain as the outer loop: with no planner statistics on a box, a plain
  // join scans every tender or every reissue link.
  return sql`
    with recursive versions(id) as (
      select ${saleId}
      union
      select s.corrects_sale_id from ${sales} s join versions v on s.id = v.id
        where (s.replaces_original = 1 or s.restates_sale_id is not null)
          and s.corrects_sale_id is not null
    ), replaced(id) as (
      select ${saleId}
      union
      select s.corrects_sale_id from ${sales} s join replaced r on s.id = r.id
        where (s.replaces_original = 1 or s.restates_sale_id is not null)
          and s.corrects_sale_id is not null
      union
      select x.original_sale_id from ${saleReissues} x join replaced r on x.invoice_sale_id = r.id
    )
    select t.amount as amount,
      (select coalesce(first.working_order_id, '') from ${sales} first where first.id = t.sale_id) as bill,
      (select coalesce(now.restated_total, now.total) from ${sales} now where now.id = ${saleId}) as total,
      exists (
        select 1 from ${tenders} paid where paid.sale_id = t.sale_id and paid.method <> 'deferred'
      ) as partPaid
    from replaced r cross join ${tenders} t on t.sale_id = r.id
    where t.method = 'deferred'
      and not exists (select 1 from ${sales} later where later.restates_sale_id = ${saleId})
      and not exists (
        select 1 from versions v cross join ${saleReissues} m on m.original_sale_id = v.id
        where not ${originalIsReceipt(sql`m.original_sale_id`)}
      )
    limit 1
  `;
}
