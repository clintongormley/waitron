import { eq } from "drizzle-orm";
import { menuItems, menuItemVariantOverrides, type Transaction } from "@waitron/db";
import { stringToCents, type MenuVariant } from "@waitron/shared";
import { menuPrices } from "../src/operations.js";

/** Makes `prices` the menu item's only variant price rows, written straight into their table, past
 * every menu write's checks. A null price stores no row. */
export async function writeMenuVariantPrices(
  tx: Transaction,
  menuItemId: string,
  prices: readonly MenuVariant[],
): Promise<void> {
  const [item] = await tx
    .select({ productId: menuItems.productId })
    .from(menuItems)
    .where(eq(menuItems.id, menuItemId));
  if (item === undefined) throw new Error(`writeMenuVariantPrices: no menu item ${menuItemId}`);
  await tx
    .delete(menuItemVariantOverrides)
    .where(eq(menuItemVariantOverrides.menuItemId, menuItemId));
  for (const { variantId, price } of prices)
    if (price !== null)
      await tx.insert(menuItemVariantOverrides).values({
        menuItemId,
        productId: item.productId,
        variantId,
        price: stringToCents(price),
      });
}

/** What the menu editor reads for the menu item's variants, without whether each is for sale. */
export async function readMenuVariantPrices(
  tx: Transaction,
  menuId: string,
  menuItemId: string,
): Promise<MenuVariant[]> {
  const row = (await menuPrices(tx, menuId)).find((offer) => offer.menuItemId === menuItemId);
  if (row === undefined) throw new Error(`readMenuVariantPrices: no menu item ${menuItemId}`);
  return row.variants.map(({ variantId, price }) => ({ variantId, price }));
}
