import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { CustomerSearchHits } from "./customer-search-list.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { amountSearchCents, idSet, savedIdSet, type FoundSales } from "./find-bill-transactions.js";
import type { OrderZoneCondition } from "./zone-access.js";

/** Those of `visits` the device may see: a sale's own id always, and an order unless its zone is
 * hidden. `readFindTransactions` checks the zones of each sale, but it does not count the bill of a
 * sale the other box returned, so here is where that bill's words are kept from finding the sale. */
async function inView(tx: Transaction, visits: readonly string[], inZones: OrderZoneCondition) {
  const { rows } = await tx.execute<{ ids: string }>(
    sql`select json_group_array(v.value) as ids from ${idSet(visits)} v
      where ${inZones(sql`v.value`)}`,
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
  const all = savedIdSet(await idsOf(found));
  const byOrder = await idsOf(orderNumber);
  const byInvoice = await idsOf(invoiceNumber);
  const unlessAmount = amount.length === 0 ? all : savedIdSet(await idsOf(withoutAmount));
  const typedAmount = amountSearchCents(q);
  const first = typedAmount?.strong ? savedIdSet(await idsOf(amount)) : unlessAmount;
  return {
    all,
    ...(typedAmount === null ? {} : { unlessAmount }),
    exact: [byOrder, byInvoice].flatMap((ids) => JSON.parse(ids) as string[]),
    rank: sql`case when r.sale_id in ${savedIdSet(byOrder)} then 0
      when r.sale_id in ${savedIdSet(byInvoice)} then 1 when r.sale_id in ${first} then 2 else 3 end`,
  };
}
