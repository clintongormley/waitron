import { sql, type SQL } from "drizzle-orm";
import { newestVersionFirst } from "@waitron/core";
import { standingDocumentId } from "@waitron/db";

/**
 * The id of the newest version of the sale `invoiceId`, as an expression a list can select for
 * every row in one statement. It starts from the sale's replacement when it has one, else the sale
 * (`replacementOrSelf` in `@waitron/core`), and answers the restatement correcting that
 * sale which no sale restates, the first by `newestVersionFirst` when an old box's return left two,
 * else that sale. So an invoice answers its newest version, and a
 * correction other than a replacement, which core never corrects again (`refuseCorrectiveTarget`),
 * answers itself: an earlier restatement too, which core's `latestVersionOf` follows on to the
 * newest.
 */
export function latestVersionIdSql(invoiceId: SQL): SQL {
  // From one constant row, so the left joins answer when neither finds a sale.
  return sql`(select coalesce(version.id, replacement.id, ${invoiceId})
    from (select 1) one
    left join sales replacement
      on replacement.id = ${standingDocumentId(invoiceId, "replacement")}
    left join sales version
      on version.corrects_sale_id = coalesce(replacement.id, ${invoiceId})
      and version.restates_sale_id is not null
      and not exists (select 1 from sales later where later.restates_sale_id = version.id)
    order by ${newestVersionFirst})`;
}
