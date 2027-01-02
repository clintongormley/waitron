import { asc, eq, inArray } from "drizzle-orm";
import { extraListItems, extraLists, products, type Transaction } from "@waitron/db";
import { buildMenuDocuments, documentSetMenuOffers } from "./menu-document.js";
import { readRequiredProductRows } from "./required-product-rows.js";
import { productsUsingUnit } from "./units.js";

export interface ExtraOfferUsage {
  productId: string;
  productName: string;
  lists: { id: string; name: string; menus: { id: string; name: string }[] }[];
}

export async function extraOfferUsage(
  tx: Transaction,
  productIds: readonly string[],
): Promise<ExtraOfferUsage[]> {
  if (productIds.length === 0) return [];
  const rows = await tx
    .select({
      productId: products.id,
      productName: products.name,
      listId: extraLists.id,
      listName: extraLists.name,
    })
    .from(extraListItems)
    .innerJoin(products, eq(products.id, extraListItems.productId))
    .innerJoin(extraLists, eq(extraLists.id, extraListItems.listId))
    .where(inArray(extraListItems.productId, [...new Set(productIds)]))
    .orderBy(asc(products.id), asc(extraLists.name), asc(extraLists.id));
  if (rows.length === 0) return [];

  const offeredMenus = new Map<string, { id: string; name: string }[]>();
  const { menus } = await buildMenuDocuments(tx);
  for (const { document } of menus.values()) {
    const offeredLists = new Set(
      [...Object.values(document.offers), ...documentSetMenuOffers(document)].flatMap((offer) =>
        offer.offeredModifiers
          .filter((modifier) => modifier.kind === "extras")
          .map((list) => list.id),
      ),
    );
    for (const listId of offeredLists) {
      const using = offeredMenus.get(listId) ?? [];
      using.push({ id: document.menuId, name: document.menuName });
      offeredMenus.set(listId, using);
    }
  }
  for (const using of offeredMenus.values())
    using.sort(
      (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
    );

  const byProduct = new Map<string, ExtraOfferUsage>();
  for (const row of rows) {
    let usage = byProduct.get(row.productId);
    if (usage === undefined) {
      usage = { productId: row.productId, productName: row.productName, lists: [] };
      byProduct.set(row.productId, usage);
    }
    usage.lists.push({
      id: row.listId,
      name: row.listName,
      menus: offeredMenus.get(row.listId) ?? [],
    });
  }
  return [...byProduct.values()];
}

export async function extraOfferUsageForUnitChange(
  tx: Transaction,
  productId: string,
): Promise<ExtraOfferUsage[]> {
  await readRequiredProductRows(tx, [productId], "any");
  const inherited = await tx
    .select({ id: products.id })
    .from(products)
    .where(eq(products.parentId, productId));
  return extraOfferUsage(tx, [productId, ...inherited.map((row) => row.id)]);
}

export async function extraOfferUsageForUnitPrecisionChange(
  tx: Transaction,
  unitId: string,
): Promise<ExtraOfferUsage[]> {
  const parents = await productsUsingUnit(tx, unitId);
  if (parents.length === 0) return [];
  const children = await tx
    .select({ id: products.id })
    .from(products)
    .where(
      inArray(
        products.parentId,
        parents.map((parent) => parent.id),
      ),
    );
  return extraOfferUsage(tx, [
    ...parents.map((parent) => parent.id),
    ...children.map((row) => row.id),
  ]);
}
