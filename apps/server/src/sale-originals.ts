import { type SQL, sql } from "drizzle-orm";
import { sales } from "@waitron/db";

/** `with recursive originals(id)`: `saleId` and every sale it was made from, back through
 * corrections, credits and full invoices (`sale_reissues`) to the original receipt. */
export function originalsOf(saleId: string): SQL {
  return sql`with recursive originals(id) as (
      select ${saleId}
      union
      select coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) from ${sales} s
        join originals o on s.id = o.id
        left join sale_reissues ri indexed by sale_reissues_invoice_key on ri.invoice_sale_id = s.id
        where coalesce(s.corrects_sale_id, s.credits_sale_id, ri.original_sale_id) is not null
    )`;
}
