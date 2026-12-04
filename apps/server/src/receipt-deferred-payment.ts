import { sql, type SQL } from "drizzle-orm";
import { saleReissues, sales, tenders, type BankAccount, type Transaction } from "@waitron/db";
import { readBankAccount } from "@waitron/provisioning";

/**
 * Defined when `saleId`, or a sale it was made from, was closed as a deferred payment; carries the
 * venue's bank account as it is now. It follows a sale back through replacements and restatements,
 * and from a full invoice to the receipt it was made from; never through corrections by
 * differences, nor from the credit that cancelled the receipt, which asks for no payment.
 */
export async function readDeferredPayment(
  tx: Transaction,
  saleId: string,
): Promise<{ account: BankAccount | null } | undefined> {
  const found = await tx.execute(deferredTenderQuery(saleId));
  if (found.rows.length === 0) return undefined;
  return { account: await readBankAccount(tx) };
}

/** Exported for the test that pins its plan. */
export function deferredTenderQuery(saleId: string): SQL {
  // `union`, not `union all`: a sale already reached is not queued again, so a cycle ends.
  // `cross join` keeps the chain as the outer loop: with no planner statistics on a box, a plain
  // join scans every tender.
  return sql`
    with recursive replaced(id) as (
      select ${saleId}
      union
      select s.corrects_sale_id from ${sales} s join replaced r on s.id = r.id
        where (s.replaces_original = 1 or s.restates_sale_id is not null)
          and s.corrects_sale_id is not null
      union
      select x.original_sale_id from ${saleReissues} x join replaced r on x.invoice_sale_id = r.id
    )
    select 1 from replaced r cross join ${tenders} t on t.sale_id = r.id
    where t.method = 'deferred' limit 1
  `;
}
