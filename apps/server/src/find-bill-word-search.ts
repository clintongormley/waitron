import { sql, type SQL } from "drizzle-orm";
import { diningTables, type Transaction } from "@waitron/db";
import { foldForSearch } from "@waitron/shared";
import type { CustomerSearchHits } from "./customer-search-list.js";
import { numbered } from "./customer-search-numbers.js";
import { salesOfVisits, visitsOf } from "./customer-search-visits.js";
import { amountSearchCents, idSet, savedIdSet } from "./find-bill-transactions.js";
import { tableNameList } from "./receipt-order.js";
import type { OrderZoneCondition } from "./zone-access.js";

/** What the list of customers found for the words typed, each set one of sale ids. */
export interface FoundSales {
  readonly all: SQL;
  /** The visit list can omit totals and tenders when we match them before the cut. */
  readonly directCents?: number | undefined;
  /** Given when the whole text typed is an amount: those found by something else too. Of the rest
   * of `all`, only the rows of that amount are listed. */
  readonly unlessAmount?: SQL;
  readonly cardSales?: SQL;
  /** The ids of those of an order or invoice number typed in full, which the cut to the newest
   * never drops. */
  readonly exact: readonly string[];
  /** Where a row `r` of `all` stands: the lowest first, then the newest. An order or invoice number
   * typed in full gives less than 2. */
  readonly rank: SQL;
}

/** The orders, and the sales they lead to, at the table whose name was typed in full. */
export interface NamedTable {
  readonly orders: ReadonlySet<string | null>;
  readonly sales: SQL;
}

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

/** The sales of `visits`, as a JSON array. */
async function saleIdsOf(tx: Transaction, visits: readonly string[]): Promise<string> {
  const { rows } = await tx.execute<{ ids: string }>(
    sql`select json_group_array(id) as ids from (${salesOfVisits(idSet(visits))})`,
  );
  return rows[0]!.ids;
}

/** What stands at the table named exactly `q`, of `among` when the list of customers answered. */
export async function readNamedTable(
  tx: Transaction,
  q: string,
  among: CustomerSearchHits | undefined,
  inZones?: OrderZoneCondition,
): Promise<NamedTable | undefined> {
  const name = foldForSearch(q.trim());
  const labels = await tx.select({ label: diningTables.label }).from(diningTables);
  if (!labels.some(({ label }) => foldForSearch(label) === name)) return undefined;
  const { rows } = await tx.execute<{ id: string; names: string }>(sql`
    select wo.id, ${tableNameList} as names from working_orders wo
      left join parties p on p.id = wo.party_id
      left join dining_tables dt on dt.id = wo.delivery_table_id
      where ${among ? sql`wo.id in ${idSet([...among.amount, ...among.withoutAmount])}` : sql`1`}
        and ${inZones?.(sql`wo.id`) ?? sql`1`}`);
  const orders = rows
    .filter(({ names }) =>
      (JSON.parse(names) as (string | null)[]).some(
        (label) => label !== null && foldForSearch(label) === name,
      ),
    )
    .map(({ id }) => id);
  return { orders: new Set(orders), sales: savedIdSet(await saleIdsOf(tx, orders)) };
}

/** The sales `salesFound` calls exact for `q`, read without the list of customers. */
export async function numberedSales(
  tx: Transaction,
  q: string,
  inZones?: OrderZoneCondition,
): Promise<string[]> {
  const { orders, invoices } = numbered(tx, q.trim());
  if (orders.length + invoices.length === 0) return [];
  const all = (selects: SQL[]) =>
    selects.length === 0 ? idSet([]) : sql`(${sql.join(selects, sql` union `)})`;
  const visits = tx.all<{ id: string }>(visitsOf(all(orders), all(invoices))).map(({ id }) => id);
  const shown = inZones ? [...(await inView(tx, visits, inZones))] : visits;
  return JSON.parse(await saleIdsOf(tx, shown)) as string[];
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
  const idsOf = (visits: readonly string[]) =>
    saleIdsOf(tx, shown === undefined ? visits : visits.filter((id) => shown.has(id)));
  const all = savedIdSet(await idsOf(found));
  const byOrder = await idsOf(orderNumber);
  const byInvoice = await idsOf(invoiceNumber);
  const unlessAmount = amount.length === 0 ? all : savedIdSet(await idsOf(withoutAmount));
  return {
    all,
    ...(amountSearchCents(q) === null ? {} : { unlessAmount }),
    exact: [byOrder, byInvoice].flatMap((ids) => JSON.parse(ids) as string[]),
    rank: sql`case when r.sale_id in ${savedIdSet(byOrder)} then 0
      when r.sale_id in ${savedIdSet(byInvoice)} then 1 when r.sale_id in ${unlessAmount} then 2 else 3 end`,
  };
}
