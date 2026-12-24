import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { latestVersionOf } from "@waitron/core";
import { correctivesOf, saleLineDishes, saleLines, sales, type Transaction } from "@waitron/db";
import { saleId as brandSaleId } from "@waitron/shared";
import { productKey } from "../added-rows.js";

/** Dishes a live receipt charges more of than its bill holds. */
interface Overcharge {
  receipt: string;
  /** The dish lines no line was split off, each standing for itself and every part split off it. */
  dishes: string[];
  /** For rows that link no dish line, the product they charge (`productKey`). */
  product?: string;
  /** In thousandths: what the receipt still charges, and what its bill holds of the dishes. */
  charged: number;
  held: number;
}

/**
 * Where a receipt of `billIds`, read at its latest version, charges more of some dishes than its own
 * bill holds of them: the rest are on another bill, so charged twice once that bill's receipt is
 * filed. A receipt row, or one its correctives added, still charges: a priced row its
 * quantity in proportion to the money corrections have left of it, a row charged 0.00 its quantity
 * less what 0.00 lines naming it took. A dish line stands for the line it was split off
 * (`split_from`), and dishes one row links are compared together. Rows that link no dish line are
 * compared by product (`productKey`) with the bill's lines of that product that no row of the
 * receipt links. It does not read a full invoice the receipt was made (`sale_reissues`), or a
 * replacement, so it misreads those bills. It also misreads a receipt whose correction raised a
 * row's price: the added amount counts as another dish.
 */
export async function dishesChargedTwice(
  tx: Transaction,
  billIds: string[],
): Promise<Overcharge[]> {
  const receipts = await tx
    .select({ id: sales.id, bill: sales.workingOrderId })
    .from(sales)
    .where(
      sql`${sales.workingOrderId} in (select value from json_each(${JSON.stringify(billIds)}))`,
    );
  const standing: {
    receipt: string;
    bill: string;
    row: string;
    charged: number;
    product: string;
    family: string[];
  }[] = [];
  for (const { id, bill } of receipts) {
    const latest = await latestVersionOf(tx, brandSaleId(id));
    const family = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(sql`${sales}.id = ${id} or ${correctivesOf(sql`${sales}`, sql`${id}`)}`);
    const ids = family.map((row) => row.id);
    expect(ids).toContain(latest);
    const rows = await tx
      .select({
        id: saleLines.id,
        quantity: saleLines.quantity,
        gross: saleLines.lineGross,
        of: saleLines.correctsLineId,
        productId: saleLines.productId,
        name: saleLines.name,
        variantName: saleLines.variantName,
      })
      .from(saleLines)
      .where(sql`${saleLines.saleId} in (select value from json_each(${JSON.stringify(ids)}))`);
    const own = new Map<
      string,
      { quantity: number; gross: number; left: number; zero: number; product: string }
    >();
    for (const row of rows)
      if (row.of === null && row.quantity > 0 && (row.gross ?? 0) >= 0)
        own.set(row.id, {
          product: productKey(row),
          quantity: row.quantity,
          gross: row.gross ?? 0,
          left: row.gross ?? 0,
          zero: row.quantity,
        });
    for (const row of rows) {
      const named = row.of === null ? undefined : own.get(row.of);
      if (named === undefined) continue;
      named.left += row.gross ?? 0;
      if (named.gross === 0 && (row.gross ?? 0) === 0) named.zero += row.quantity;
    }
    for (const [row, { quantity, gross, left, zero, product }] of own) {
      const charged = gross === 0 ? zero : left <= 0 ? 0 : Math.round((quantity * left) / gross);
      if (charged > 0)
        standing.push({ receipt: id, bill: bill!, row, charged, product, family: ids });
    }
  }
  if (standing.length === 0) return [];
  const links = await tx
    .select({ row: saleLineDishes.saleLineId, dish: saleLineDishes.dishLineId })
    .from(saleLineDishes)
    .where(
      sql`${saleLineDishes.saleLineId} in (select value from json_each(${JSON.stringify(standing.map(({ row }) => row))}))`,
    );
  const rootOf = new Map(
    (
      await tx.all<{ line: string; root: string }>(sql`
        with recursive up(line, id) as (
          select id, id from working_order_lines
          where id in (select value from json_each(${JSON.stringify(links.map(({ dish }) => dish))}))
          union
          select up.line, l.split_from from up join working_order_lines l on l.id = up.id
          where l.split_from is not null
        )
        select up.line, up.id as root from up join working_order_lines l on l.id = up.id
        where l.split_from is null
          or not exists (select 1 from working_order_lines o where o.id = l.split_from)`)
    ).map(({ line, root }) => [line, root]),
  );
  // Dishes one row links are one group: union-find over their roots.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : find(up);
  };
  const rootsOfRow = new Map<string, string[]>();
  for (const { row, dish } of links) {
    const root = rootOf.get(dish) ?? dish;
    rootsOfRow.set(row, [...(rootsOfRow.get(row) ?? []), root]);
  }
  for (const roots of rootsOfRow.values())
    for (const root of roots) parent.set(find(root), find(roots[0]!));
  const roots = [...new Set([...rootsOfRow.values()].flat())];
  const held = await tx.all<{ root: string; bill: string; held: number }>(sql`
    with recursive down(root, id) as (
      select id, id from working_order_lines
      where id in (select value from json_each(${JSON.stringify(roots)}))
      union
      select down.root, l.id from working_order_lines l join down on l.split_from = down.id
    )
    select down.root, l.working_order_id as bill, sum(l.quantity) as held from down
    join working_order_lines l on l.id = down.id group by down.root, l.working_order_id`);
  const groups = new Map<string, Overcharge>();
  for (const { receipt, bill, row, charged } of standing) {
    const rowRoots = rootsOfRow.get(row);
    if (rowRoots === undefined) continue;
    const key = JSON.stringify([receipt, find(rowRoots[0]!)]);
    let group = groups.get(key);
    if (group === undefined) {
      const dishes = roots.filter((root) => find(root) === find(rowRoots[0]!));
      group = {
        receipt,
        dishes,
        charged: 0,
        held: held
          .filter((entry) => entry.bill === bill && dishes.includes(entry.root))
          .reduce((sum, entry) => sum + entry.held, 0),
      };
      groups.set(key, group);
    }
    group.charged += charged;
  }
  const linked = new Set(links.map(({ row }) => row));
  for (const { receipt, bill, row, charged, product, family } of standing) {
    if (linked.has(row)) continue;
    const key = JSON.stringify([receipt, product]);
    let group = groups.get(key);
    if (group === undefined) {
      const [productId, name, variantName] = JSON.parse(product) as (string | null)[];
      const [{ held }] = await tx.all<{ held: number | null }>(sql`
        select sum(l.quantity) as held from working_order_lines l
        where l.working_order_id = ${bill} and l.product_id is ${productId} and l.name = ${name}
          and l.variant_name is ${variantName}
          and l.id not in (select link.dish_line_id from sale_line_dishes link
            join sale_lines sl on sl.id = link.sale_line_id
            where sl.sale_id in (select value from json_each(${JSON.stringify(family)})))`);
      group = { receipt, dishes: [], product, charged: 0, held: held ?? 0 };
      groups.set(key, group);
    }
    group.charged += charged;
  }
  return [...groups.values()].filter(({ charged, held }) => charged > held);
}

/** That the live receipts of `billIds` charge no dish more than once ({@link dishesChargedTwice}). */
export async function expectNoDishOnTwoLiveReceipts(
  tx: Transaction,
  ...billIds: string[]
): Promise<void> {
  expect(await dishesChargedTwice(tx, billIds)).toEqual([]);
}
