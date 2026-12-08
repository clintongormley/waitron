import { sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { latestVersionIdSql } from "./latest-version-sql.js";

/**
 * Left-joins `newest_customer`, the newest version (`latestVersionIdSql`) of the invoice the sale
 * `own` (an alias of `sales`) now stands for: the new invoice it was moved to (`sale_reissues`),
 * else its own full invoice once corrected. No row while neither, so a bill whose invoice still
 * names the bill's own customer carries nothing beside it.
 */
export function newestCustomerJoin(own: SQL): SQL {
  return sql`left join sale_reissues newest_move on newest_move.original_sale_id = ${own}.id
    left join sales newest_customer
      on newest_customer.id = ${latestVersionIdSql(sql`coalesce(newest_move.invoice_sale_id, ${own}.id)`)}
      and (newest_move.id is not null
        or (${own}.counterparty_tax_id is not null and newest_customer.id <> ${own}.id))`;
}

/** The customer {@link newestCustomerJoin} names for each of `saleIds`, by sale id; absent for a
 * sale it names none for. */
export async function readNewestCustomers(
  tx: Transaction,
  saleIds: string[],
): Promise<Map<string, { reissuedTo: string; reissuedTaxId: string }>> {
  if (saleIds.length === 0) return new Map();
  const { rows } = await tx.execute<{
    sale_id: string;
    legal_name: string | null;
    tax_id: string | null;
  }>(sql`select own.id as sale_id, newest_customer.counterparty_legal_name as legal_name,
      newest_customer.counterparty_tax_id as tax_id
    from sales own ${newestCustomerJoin(sql`own`)}
    where own.id in (${sql.join(
      saleIds.map((id) => sql`${id}`),
      sql`, `,
    )})`);
  return new Map(
    rows.flatMap(({ sale_id: saleId, legal_name: legalName, tax_id: taxId }) =>
      legalName === null || taxId === null
        ? []
        : [[saleId, { reissuedTo: legalName, reissuedTaxId: taxId }] as const],
    ),
  );
}
