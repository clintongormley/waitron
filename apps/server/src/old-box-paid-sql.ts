import { sql, type SQL } from "drizzle-orm";
import { correctivesOf } from "@waitron/db";

/** Settled, its total plus its correctives' totals above zero, and with no deferred-payment tender
 * (Waitron records no money arriving for one later). */
export const oldBoxPaid = (saleId: SQL) =>
  sql`(exists (select 1 from sale_settlements st where st.sale_id = ${saleId})
    and (select own.total from sales own where own.id = ${saleId})
      + coalesce((select sum(c.total) from sales c where ${correctivesOf(sql`c`, saleId)}), 0) > 0
    and not exists (select 1 from tenders t where t.sale_id = ${saleId} and t.method = 'deferred'))`;
