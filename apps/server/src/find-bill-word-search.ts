import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { CustomerSearchHits } from "./customer-search-list.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { amountSearchCents, idSet, savedIdSet, type FoundSales } from "./find-bill-transactions.js";
import type { OrderZoneCondition } from "./zone-access.js";

/** Those of `visits` that may lead to a sale the device may see: a sale's own id always, and an
 * order of a hidden zone only when the other box returned a sale for it, since `scopeRelation` does
 * not count that order as the sale's. Only a shortcut: `readFindTransactions` checks the zones. */
async function inView(tx: Transaction, visits: readonly string[], inZones: OrderZoneCondition) {
  const { rows } = await tx.execute<{ ids: string }>(
    sql`select json_group_array(v.value) as ids from ${idSet(visits)} v
      where ${inZones(sql`v.value`)}
        or exists(select 1 from returned_sale_bills b where b.working_order_id = v.value)`,
  );
  return new Set(JSON.parse(rows[0]!.ids) as string[]);
}

/** The sales of the visits the list found, for `readFindTransactions`. */
export async function salesFound(
  tx: Transaction,
  { orderNumber, invoiceNumber, amount, withoutAmount }: CustomerSearchHits,
  q: string,
  inZones?: OrderZoneCondition,
): Promise<FoundSales> {
  const found = [...new Set([...amount, ...withoutAmount])];
  const shown = inZones && (await inView(tx, found, inZones));
  // Read once here, as the main read names each set several times.
  const idsOf = async (visits: readonly string[]) => {
    const read = shown === undefined ? visits : visits.filter((id) => shown.has(id));
    const { rows } = await tx.execute<{ ids: string }>(
      sql`select json_group_array(id) as ids from (${salesOfVisits(idSet(read))})`,
    );
    return rows[0]!.ids;
  };
  const salesOf = async (visits: readonly string[]) => savedIdSet(await idsOf(visits));
  const all = await salesOf(found);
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
