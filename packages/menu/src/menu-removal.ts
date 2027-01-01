import { productNamesById } from "./product-names.js";
import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import {
  menuItems,
  menuItemVariantOverrides,
  menus,
  products,
  sectionMembers,
  type Transaction,
} from "@waitron/db";
import { batches } from "./batches.js";
import { renumber } from "./section-members.js";
import { onStructureChanged } from "./section-structure.js";
import {
  loadSectionGraph,
  menusContaining,
  reachableProducts,
  type SectionGraph,
} from "./section-graph.js";

/** Deletes the variants' prices on every menu. */
export async function dropMenuPrices(
  tx: Transaction,
  variantIds: readonly string[],
): Promise<void> {
  for (const batch of batches(variantIds))
    await tx
      .delete(menuItemVariantOverrides)
      .where(inArray(menuItemVariantOverrides.variantId, batch));
}

const ordinaryMenus = (tx: Transaction) =>
  tx.select({ id: menus.id }).from(menus).where(ne(menus.kind, "set_menu"));

/**
 * Deletes the products' own prices on every ordinary menu, deleted menus included. A set menu's
 * price on a dish is a supplement and stays.
 */
export async function dropProductMenuPrices(
  tx: Transaction,
  productIds: readonly string[],
): Promise<void> {
  for (const batch of batches(productIds))
    await tx
      .update(menuItems)
      .set({ grossPrice: null })
      .where(
        and(
          inArray(menuItems.productId, batch),
          inArray(menuItems.menuId, ordinaryMenus(tx)),
          isNotNull(menuItems.grossPrice),
        ),
      );
}

/**
 * Deletes, on every ordinary menu or only on `menuId` when it is one, the price of every product
 * that has an Active variant.
 */
export async function dropMenuPricesOfProductsWithVariants(
  tx: Transaction,
  menuId?: string,
): Promise<void> {
  const withActiveVariants = tx
    .select({ id: products.parentId })
    .from(products)
    .where(and(eq(products.active, true), isNotNull(products.parentId)));
  await tx
    .update(menuItems)
    .set({ grossPrice: null })
    .where(
      and(
        isNotNull(menuItems.grossPrice),
        inArray(menuItems.productId, withActiveVariants),
        inArray(menuItems.menuId, ordinaryMenus(tx)),
        ...(menuId === undefined ? [] : [eq(menuItems.menuId, menuId)]),
      ),
    );
}

/**
 * Takes the products off every menu, deleted menus included, as a staff removal from each list
 * would: each list renumbers and each menu that reached it resets the product's settings. A Device
 * Home Page shortcut to one becomes a missing tile in its place, so the grid does not move. Only a
 * product with no parent is a list member; a variant's menu prices go through {@link dropMenuPrices}.
 */
export async function takeOffMenus(tx: Transaction, productIds: readonly string[]): Promise<void> {
  const held: { id: string; sectionId: string; productId: string }[] = [];
  for (const batch of batches(productIds))
    for (const row of await tx
      .select({
        id: sectionMembers.id,
        sectionId: sectionMembers.sectionId,
        productId: sectionMembers.productId,
      })
      .from(sectionMembers)
      .where(inArray(sectionMembers.productId, batch)))
      held.push({ ...row, productId: row.productId! });
  if (held.length === 0) return;
  const before = await loadSectionGraph(tx);
  const homes = new Set<string>();
  for (const { sectionId } of held)
    if (before.role(sectionId) === "home_layout") homes.add(sectionId);
  if (homes.size > 0) {
    const shortcutProducts = [
      ...new Set(held.filter((row) => homes.has(row.sectionId)).map((row) => row.productId)),
    ];
    const names = await productNamesById(tx, shortcutProducts);
    for (const productId of shortcutProducts)
      for (const batch of batches([...homes]))
        await tx
          .update(sectionMembers)
          .set({ productId: null, childSectionId: null, missingName: names.get(productId)! })
          .where(
            and(eq(sectionMembers.productId, productId), inArray(sectionMembers.sectionId, batch)),
          );
  }
  await removeListMembers(
    tx,
    before,
    held.filter((row) => !homes.has(row.sectionId)),
  );
}

/** How many Active menus' structures reach any of the products; a variant counts by its product. */
export async function menusHolding(
  tx: Transaction,
  productIds: readonly string[],
): Promise<number> {
  const wanted = new Set<string>();
  for (const batch of batches(productIds))
    for (const row of await tx
      .select({ id: products.id, parentId: products.parentId })
      .from(products)
      .where(inArray(products.id, batch)))
      wanted.add(row.parentId ?? row.id);
  if (wanted.size === 0) return 0;
  const graph = await loadSectionGraph(tx);
  return graph
    .roots()
    .filter(
      ({ menuId, sectionId }) =>
        graph.menu(menuId)?.active === true &&
        reachableProducts(graph, sectionId).some((productId) => wanted.has(productId)),
    ).length;
}

export async function removeListMembers(
  tx: Transaction,
  graph: SectionGraph,
  rows: readonly { sectionId: string; id: string }[],
): Promise<void> {
  const removed = new Set(rows.map((row) => row.id));
  for (const batch of batches([...removed]))
    await tx.delete(sectionMembers).where(inArray(sectionMembers.id, batch));
  const menus = new Set<string>();
  for (const list of new Set(rows.map((row) => row.sectionId))) {
    for (const menu of menusContaining(graph, list)) menus.add(menu);
    await renumber(
      tx,
      graph.children(list).filter((member) => !removed.has(member.id)),
    );
  }
  await onStructureChanged(tx, [...menus].sort(), graph);
}
