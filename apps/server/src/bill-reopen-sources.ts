import { eq, sql } from "drizzle-orm";
import { correctivesOf, workingOrderLines, type Transaction } from "@waitron/db";
import { productKey } from "./added-rows.js";
import {
  dishLinesStillCharged,
  productsChargedBeyondHeld,
  readLastClosed,
} from "./bill-reopen-change.js";
import { groupBy } from "./group-by.js";

/** `found` with every reopened bill closing `billId`'s sources would close, their own included. */
export async function closesBefore(
  tx: Transaction,
  billId: string,
  found: Set<string>,
): Promise<ReadonlySet<string>> {
  for await (const source of reopenedSources(tx, billId, found))
    await closesBefore(tx, source, found);
  return found;
}

/**
 * Each still-reopened bill {@link nextSource} finds for `billId` outside `excluded`, added to
 * `excluded` as it is yielded; read again after the caller is done with each, as closing one may
 * close another this bill also took dishes from.
 */
export async function* reopenedSources(
  tx: Transaction,
  billId: string,
  excluded: Set<string>,
): AsyncGenerator<string> {
  for (let source = await nextSource(tx, billId, excluded); source !== undefined;) {
    excluded.add(source);
    yield source;
    source = await nextSource(tx, billId, excluded);
  }
}

async function nextSource(
  tx: Transaction,
  billId: string,
  excluded: ReadonlySet<string>,
): Promise<string | undefined> {
  // Every reopened bill, oldest reopening first, that still charges, as its own close would read
  // it, a dish now on `billId` or one a dish there was split off, where its receipt or a
  // corrective of it linked that dish; or, by product, a dish there that none of its rows links,
  // where the bill is of the same party, `billId` holds items paid for from it, or it holds a line
  // one on `billId` was split off. Nothing records where a line moved whole came from, so a
  // reopened bill of the same party charging a product beyond what it holds closes first. So does
  // the bill `billId`, with no receipt yet, holds items paid for from: a dish whose own row was
  // taken off when it joined a set menu is still charged there, in the menu's price.
  const open = sql`r.closed_at is null
    and r.working_order_id not in (select value from json_each(${JSON.stringify([...excluded])}))`;
  const family = sql`(filed.id = own.id or ${correctivesOf(sql`filed`, sql`own.id`)})`;
  const { rows } = await tx.execute<{ id: string; dish: string | null; paid: number }>(sql`
    with recursive dish(id) as (
      select id from working_order_lines where working_order_id = ${billId}
      union
      select line.split_from from working_order_lines line join dish on line.id = dish.id
      where line.split_from is not null
    )
    select r.working_order_id as id, dish.id as dish, r.rowid as seq, 0 as paid
    from bill_reopenings r join sales own on own.working_order_id = r.working_order_id join dish
    where ${open} and exists (
      select 1 from sale_line_dishes link
      join sale_lines sl on sl.id = link.sale_line_id
      join sales filed on filed.id = sl.sale_id
      where link.dish_line_id = dish.id and ${family})
    union all
    select r.working_order_id, null, r.rowid, 1
    from bill_reopenings r join working_orders bill on bill.items_paid_from = r.working_order_id
    where ${open} and bill.id = ${billId}
      and not exists (select 1 from sales where working_order_id = bill.id)
    union all
    select r.working_order_id, null, r.rowid, 0
    from bill_reopenings r join sales own on own.working_order_id = r.working_order_id
    join working_orders source on source.id = r.working_order_id
    join working_orders bill on bill.id = ${billId}
    where ${open} and (source.party_id = bill.party_id or bill.items_paid_from = source.id
      or exists (select 1 from dish join working_order_lines line on line.id = dish.id
        where line.working_order_id = source.id))
    and exists (
      select 1 from sale_lines sl join sales filed on filed.id = sl.sale_id
      join working_order_lines held on held.working_order_id = ${billId}
        and held.product_id is sl.product_id and held.name = sl.name
        and held.variant_name is sl.variant_name
      where ${family} and sl.corrects_line_id is null
        and not exists (select 1 from sale_line_dishes link where link.sale_line_id = sl.id))
    order by seq`);
  const products = rows.some(({ dish }) => dish === null)
    ? new Set(
        (
          await tx
            .select({
              productId: workingOrderLines.productId,
              name: workingOrderLines.name,
              variantName: workingOrderLines.variantName,
            })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, billId))
        ).map(productKey),
      )
    : new Set<string>();
  for (const [id, lines] of groupBy(rows, (row) => row.id)) {
    const lastClosed = await readLastClosed(tx, id);
    if (lines.some(({ paid }) => paid === 1)) return id;
    const dishes = lines.flatMap(({ dish }) => (dish === null ? [] : [dish]));
    if (dishes.length > 0) {
      const charged = dishLinesStillCharged(lastClosed);
      if (dishes.some((dish) => charged.has(dish))) return id;
    }
    if (dishes.length < lines.length)
      for (const product of await productsChargedBeyondHeld(tx, lastClosed))
        if (products.has(product)) return id;
  }
  return undefined;
}
