import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

/**
 * A condition true when the `sales` row the caller names `corrective` is one of the correctives
 * that change what the sale `saleId` owes: the sale's own correctives except its replacement, and
 * the correctives of that replacement. A replacement repeats the original's full amounts and the
 * original carries the sale, so adding the replacement's total would count the sale twice; a later
 * refund corrects the replacement and still changes what the original owes. A receipt made a full
 * invoice (`sale_reissues`) adds the same two for its full invoice: the full invoice's correctives
 * except its replacement, and that replacement's. The credit and the full invoice themselves are
 * left out, so the receipt still carries the sale. A full invoice reissued by Change customer
 * (`recordCustomerReissue`) is a link too, its credit a corrective of the original or of its
 * replacement; that credit is left out of every branch, so the original still carries the sale.
 * Guard, with the lines it allows to read correctives directly: `scripts/corrective-sums.test.ts`.
 *
 * A condition on the caller's row rather than a list of ids: SQLite plans an id list with an extra
 * look-up by id for every corrective. The condition can be NULL, not false, for a row that
 * corrects nothing: never negate it.
 */
export function correctivesOf(corrective: SQL, saleId: SQL): SQL {
  return sql`((${ownCorrectivesOf(corrective, saleId)}
      or (${corrective}.corrects_sale_id in
        (select correctives_of_ri.invoice_sale_id
          from sale_reissues correctives_of_ri indexed by sale_reissues_original_key
          where correctives_of_ri.original_sale_id = ${saleId})
        and ${corrective}.replaces_original = 0)
      or ${corrective}.corrects_sale_id in
        (select correctives_of_ir.id
          from sale_reissues correctives_of_ri indexed by sale_reissues_original_key
          join sales correctives_of_ir indexed by sales_one_replacement_uq
            on correctives_of_ir.corrects_sale_id = correctives_of_ri.invoice_sale_id
            and correctives_of_ir.replaces_original = 1
          where correctives_of_ri.original_sale_id = ${saleId}))
      and not exists (select 1 from sale_reissues correctives_of_cr indexed by sale_reissues_credit_key
        where correctives_of_cr.credit_sale_id = ${corrective}.id))`;
}

/**
 * {@link correctivesOf} without a full invoice the sale was made into, and without leaving a link's
 * credit out: the sale's own correctives except its replacement, and that replacement's. NULL, not
 * false, for a row that corrects nothing.
 */
export function ownCorrectivesOf(corrective: SQL, saleId: SQL): SQL {
  return sql`((${corrective}.corrects_sale_id = ${saleId} and ${corrective}.replaces_original = 0)
      or ${corrective}.corrects_sale_id in
        (select correctives_of_r.id from sales correctives_of_r
          where correctives_of_r.corrects_sale_id = ${saleId} and correctives_of_r.replaces_original = 1))`;
}

/**
 * A condition true when `originalSaleId`, a `sale_reissues` row's original, is a receipt: the link
 * made a receipt a full invoice. False when the original is a full invoice (it names a customer),
 * which the link invoiced again, to another customer or to the same one with corrected details.
 */
export function originalIsReceipt(originalSaleId: SQLWrapper): SQL {
  return sql`exists (select 1 from sales original_is_receipt_o
    where original_is_receipt_o.id = ${originalSaleId} and original_is_receipt_o.counterparty_tax_id is null)`;
}

/** The id of the last sale issuing the correction `saleId` again; NULL when none does. */
export function lastRepeatOf(saleId: SQL): SQL {
  return sql`(with recursive repeated_by(id, step) as (
      select r.id, 1 from sales r indexed by sales_one_repeat_uq
      where r.repeats_sale_id = ${saleId} and r.repeats_sale_id is not null
      union all
      select r.id, step + 1 from repeated_by
      join sales r indexed by sales_one_repeat_uq
        on r.repeats_sale_id = repeated_by.id and r.repeats_sale_id is not null
    ) select id from repeated_by order by step desc limit 1)`;
}

/** The id of the first correction in the line of repeats ending at `saleId`, the one carrying the
 * change: `saleId` itself when it repeats none. */
export function firstOfRepeatsSql(saleId: SQL): SQL {
  return sql`(with recursive repeating(id, repeats) as (
      select r.id, r.repeats_sale_id from sales r where r.id = ${saleId}
      union all
      select r.id, r.repeats_sale_id from repeating join sales r on r.id = repeating.repeats
    ) select id from repeating where repeats is null)`;
}
