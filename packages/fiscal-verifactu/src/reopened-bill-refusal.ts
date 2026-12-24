import "./errors.js";
import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";

/** Refuses `bill.reopened` when the bill of `saleId`, or of a sale it replaced
 * (`sales.replaces_original`) or was made or moved from (`sale_reissues`), followed back to the
 * first, holds an open reopening. */
export async function refuseReopenedBillOf(tx: Transaction, saleId: string): Promise<void> {
  const [reopened] = await tx.all<{ workingOrderId: string }>(sql`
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
    select reopening.working_order_id as workingOrderId
    from made_from
    join sales on sales.id = made_from.sale_id
    join bill_reopenings reopening
      on reopening.working_order_id = sales.working_order_id and reopening.closed_at is null
    limit 1`);
  if (reopened !== undefined)
    throw new AppError("bill.reopened", { workingOrderId: reopened.workingOrderId });
}
