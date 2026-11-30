import { and, inArray } from "drizzle-orm";
import { products, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { oneBoundList } from "./batches.js";
import {
  isTopLevelProduct,
  manageableProduct,
  parentJoin,
  parentProducts,
  type ProductScope,
} from "./variant-fallback.js";
import "./errors.js";

export interface RequiredProductRow {
  id: string;
  parentId: string | null;
  active: boolean;
  parentActive: boolean | null;
}

/** Each named product's row, in the order named, read in one statement; refused as
 * `product.not_found` for an id that names no product within `scope`, a hidden one included. */
export async function readRequiredProductRows(
  tx: Transaction,
  ids: readonly string[],
  scope: ProductScope,
): Promise<RequiredProductRow[]> {
  const scopeFilter = scope === "top-level" ? isTopLevelProduct : undefined;
  if (ids.length === 0) return [];
  const found = new Map<string, RequiredProductRow>();
  for (const row of await tx
    .select({
      id: products.id,
      parentId: products.parentId,
      active: products.active,
      parentActive: parentProducts.active,
    })
    .from(products)
    .leftJoin(parentProducts, parentJoin)
    .where(and(inArray(products.id, oneBoundList(ids)), scopeFilter, manageableProduct)))
    found.set(row.id, row);
  return ids.map((id) => {
    const row = found.get(id);
    if (row === undefined) throw new AppError("product.not_found", { productId: id });
    return row;
  });
}

/** {@link readRequiredProductRows} for products a write changes: one deleted, or a variant of a
 * deleted product, is refused as `product.deleted`. */
export async function readLiveProductRows(
  tx: Transaction,
  ids: readonly string[],
): Promise<RequiredProductRow[]> {
  const rows = await readRequiredProductRows(tx, ids, "any");
  const deleted = rows.find((row) => !row.active || row.parentActive === false);
  if (deleted !== undefined) throw new AppError("product.deleted", { productId: deleted.id });
  return rows;
}
