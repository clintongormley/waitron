import { sql, type SQL } from "drizzle-orm";

/** Prefer an issuer never taken over, then the issuer taken over last. A later return
 * can put an older box's document last in storage. */
export const newestVersionFirst = sql`(select max(taken.rowid) from handover_activations taken
  where taken.source_node_id = version.node_id) desc nulls first, version.rowid desc`;

/** The document to act on when `original` has several: a bill's invoice moved more than once, or
 * another issue a return brought. */
export function standingDocumentId(
  original: SQL,
  action: "invoice" | "replacement",
): SQL<string | null> {
  const candidates =
    action === "invoice"
      ? sql`join sale_reissues link on link.invoice_sale_id = version.id
          where link.original_sale_id = ${original}`
      : sql`where version.corrects_sale_id = ${original} and version.replaces_original = 1`;
  return sql`(select version.id from sales version ${candidates} order by ${newestVersionFirst} limit 1)`;
}
