import { sql, type SQL } from "drizzle-orm";

/**
 * The id of the latest version of the invoice `invoiceId` (`latestVersionOf` in `@waitron/core`),
 * as an expression a list can select for every row in one statement: the restatement of it that no
 * sale restates, else the invoice itself. Every restatement corrects the invoice it restates
 * (`sales_restatement_names_latest`), so a sale no restatement corrects answers itself.
 */
export function latestVersionIdSql(invoiceId: SQL): SQL {
  return sql`coalesce((select version.id from sales version
    where version.corrects_sale_id = ${invoiceId} and version.restates_sale_id is not null
      and not exists (select 1 from sales later where later.restates_sale_id = version.id)),
    ${invoiceId})`;
}
