import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { CustomerSearchHits } from "./customer-search-list.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { amountSearchCents, idSet, savedIdSet, type FoundSales } from "./find-bill-transactions.js";

/** The sales of the visits the list found, for `readFindTransactions`. */
export async function salesFound(
  tx: Transaction,
  { orderNumber, invoiceNumber, amount, withoutAmount }: CustomerSearchHits,
  q: string,
): Promise<FoundSales> {
  // Read once here, as the main read names each set several times.
  const idsOf = async (visits: readonly string[]) => {
    const { rows } = await tx.execute<{ ids: string }>(
      sql`select json_group_array(id) as ids from (${salesOfVisits(idSet(visits))})`,
    );
    return rows[0]!.ids;
  };
  const salesOf = async (visits: readonly string[]) => savedIdSet(await idsOf(visits));
  const all = await salesOf([...new Set([...amount, ...withoutAmount])]);
  const byOrder = await salesOf(orderNumber);
  const byInvoice = await salesOf(invoiceNumber);
  const first =
    amount.length === 0
      ? all
      : await salesOf(amountSearchCents(q)?.strong ? amount : withoutAmount);
  return {
    all,
    exact: JSON.parse(await idsOf([...orderNumber, ...invoiceNumber])) as string[],
    rank: sql`case when r.sale_id in ${byOrder} then 0 when r.sale_id in ${byInvoice} then 1
      when r.sale_id in ${first} then 2 else 3 end`,
  };
}
