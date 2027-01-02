import { type SQL, sql } from "drizzle-orm";

/** Whether `sale`, an alias or table of `sales`, is listed on its own: it has no order, and is
 * neither a correction, a receipt's credit nor the full invoice a receipt was made. */
export function listedWithoutOrder(sale: SQL): SQL {
  return sql`${sale}.working_order_id is null and ${originalSale(sale)}`;
}

export function originalSale(sale: SQL): SQL {
  return sql`${sale}.corrects_sale_id is null
    and ${sale}.credits_sale_id is null
    and not exists (select 1 from sale_reissues ri indexed by sale_reissues_invoice_key
      where ri.invoice_sale_id = ${sale}.id)`;
}
