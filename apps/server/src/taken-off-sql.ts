import { sql, type SQL } from "drizzle-orm";

/**
 * The part payments the sale `sale` took off: their money was paid on the bill but is not in the
 * ticket's total, so the meal is that total with them added back, and its corrections are each
 * corrective's total with the deductions it reverses taken back out.
 */
export const takenOffBy = (
  sale: SQL,
) => sql`(select coalesce(-sum(dl.line_gross), 0) from sale_lines dl
       where dl.sale_id = ${sale} and dl.deducts_sale_id is not null)`;
