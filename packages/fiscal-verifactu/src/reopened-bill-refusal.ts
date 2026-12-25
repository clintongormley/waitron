import "./errors.js";
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";

/** The bill holding an open reopening among those of `saleId` and of the sales it replaced, was made
 * or was moved from (`sale_reissues`), followed back to the first; null when none does. */
export function reopenedBillOf(saleId: SQLWrapper): SQL<string | null> {
  return sql`(
    with recursive made_from(sale_id) as (
      select ${saleId}
      union
      select reissue.original_sale_id from sale_reissues reissue
      join made_from on made_from.sale_id = reissue.invoice_sale_id
      union
      select reissue.original_sale_id from sale_reissues reissue
      join made_from on made_from.sale_id = reissue.credit_sale_id
      union
      select replacement.corrects_sale_id from sales replacement
      join made_from on made_from.sale_id = replacement.id and replacement.replaces_original = 1
    )
    select reopening.working_order_id
    from made_from
    join sales billed on billed.id = made_from.sale_id
    join bill_reopenings reopening
      on reopening.working_order_id = billed.working_order_id and reopening.closed_at is null
    limit 1)`;
}

/** Refuses `bill.reopened` when `reopenedBillOf` finds one. */
export async function refuseReopenedBillOf(tx: Transaction, saleId: string): Promise<void> {
  const [row] = await tx.all<{ workingOrderId: string | null }>(
    sql`select ${reopenedBillOf(sql`${saleId}`)} as workingOrderId`,
  );
  const workingOrderId = row!.workingOrderId;
  if (workingOrderId !== null) throw new AppError("bill.reopened", { workingOrderId });
}
