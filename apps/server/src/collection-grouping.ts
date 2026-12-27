import type { Transaction } from "@waitron/db";
import { expandPortionRows } from "./order-portions.js";
import { groupingLine } from "./set-menu-grouping-line.js";
import { newSetMenuVersionsFor } from "./set-menu-links.js";
import { planGrouping, readGroupingCopies } from "./set-menu-regroup.js";
import type { priceOrderLines } from "./working-order-pricing.js";

export async function groupCollectionPrices(
  tx: Transaction,
  billId: string,
  priced: Awaited<ReturnType<typeof priceOrderLines>>,
  parents: number[],
  amounts: number[],
) {
  const versions = await newSetMenuVersionsFor(tx, billId, priced.setMenuLinks);
  if (!versions.length) return [];
  const copies = await readGroupingCopies(tx, billId, versions);
  const expanded = expandPortionRows(priced.lineRows, priced.lineContexts, priced.portionable, 1);
  const offers = new Map(priced.offers.offers.map((offer) => [offer.id, offer]));
  const lines = expanded.rows.map((row, i) =>
    groupingLine(row, expanded.lineContexts[i]!, offers, null),
  );
  const plan = await planGrouping(tx, lines, copies);
  const updates = new Map(plan.dishUpdates.map((update) => [update.id, update]));
  const menus = new Map(plan.inserts.map((menu) => [menu.id, menu.priceCents]));
  const groups = new Map<string, { indices: number[]; cents: number }>();
  amounts.fill(0);
  lines.forEach((line, i) => {
    const index = parents[expanded.requestOfRow[i]!]!;
    const update = updates.get(line.id);
    amounts[index] = amounts[index]! + (update?.lineTotal ?? line.lineTotal);
    // The guest basket has no separate row for an automatic set. Count its base price once.
    const menu = update?.setMenuLineId;
    if (menu) {
      const group = groups.get(menu) ?? { indices: [], cents: menus.get(menu)! };
      group.indices.push(index);
      group.cents += update!.lineTotal;
      groups.set(menu, group);
      amounts[index] += menus.get(menu) ?? 0;
      menus.delete(menu);
    }
  });
  return [...groups.values()];
}
