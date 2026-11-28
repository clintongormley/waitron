import { eq, inArray, sql } from "drizzle-orm";
import {
  billSetMenuCopies,
  menus,
  products,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type { ZoneSelling, ZoneSetMenus } from "@waitron/module";
import { copiesListing, newBillVersionOf, setMenuCopyOf, type SetMenuCopy } from "@waitron/shared";
import { serveRecordedSetMenus } from "@waitron/venue-service";
import { VENUE_SERVICE } from "./modules.js";
import {
  isSetMenuBill,
  readBillSetMenuVersions,
  type RecordedSetMenuVersion,
} from "./set-menu-bill.js";

/** A dish as a set menu lists it: a variant by its parent's id and its own. */
interface ListedDish {
  productId: string;
  variantId: string | null;
}

/** What linking a priced round's set menus needs, as pricing resolved it. */
export interface SetMenuLinks {
  zoneId: string | undefined;
  /** What the zone sold at the instant the lines were priced, or that instant when pricing
   *  resolved no service: a link never reads the clock again. */
  selling: Date | ZoneSelling;
  /** Every dish the round orders a portion of, a raised quantity included. */
  dishes: readonly (ListedDish & { sourceMenuIds?: readonly string[] })[];
}

type DishRow = Pick<
  typeof workingOrderLines.$inferInsert,
  "productId" | "parentLineId" | "setMenuRole"
>;

/** The newest copy on sale of each set menu the zone sells, with the version a new bill records. */
function copiesOnSale(zone: ZoneSetMenus): SetMenuCopy[] {
  const selling = new Set(zone.sellingVersionIds);
  return zone.setMenus
    .filter(({ newestOnSale }) => newestOnSale)
    .map((copy) => setMenuCopyOf(copy, newBillVersionOf(copy.versionIds, selling)!));
}

function listingAny(copies: readonly SetMenuCopy[], dishes: readonly ListedDish[]) {
  const listed = new Map<string, SetMenuCopy>();
  for (const { productId, variantId } of dishes) {
    for (const copy of copiesListing(copies, productId, variantId))
      listed.set(copy.setMenuId, copy);
  }
  return [...listed.values()];
}

// No product path deletes a `menus` row or changes its kind, so a published document can hold a set
// menu only while a `set_menu` row exists, active or not.
async function venueHasSetMenus(tx: Transaction): Promise<boolean> {
  const [row] = await tx
    .select({ id: menus.id })
    .from(menus)
    .where(eq(menus.kind, "set_menu"))
    .limit(1);
  return row !== undefined;
}

function topLevelProductIds(rows: readonly DishRow[]): string[] {
  return [
    ...new Set(
      rows.flatMap(({ productId, parentLineId, setMenuRole }) =>
        productId == null || parentLineId != null || setMenuRole === "set_menu" ? [] : [productId],
      ),
    ),
  ];
}

async function listedDishes(tx: Transaction, productIds: readonly string[]) {
  const rows = await tx
    .select({ id: products.id, parentId: products.parentId })
    .from(products)
    .where(inArray(products.id, sql`(select value from json_each(${JSON.stringify(productIds)}))`));
  return rows.map(({ id, parentId }) => ({
    productId: parentId ?? id,
    variantId: parentId === null ? null : id,
  }));
}

/** The new copies these dishes would link. A set menu the bill already records keeps its copy. */
export async function newSetMenuVersionsFor(
  tx: Transaction,
  billId: string,
  { zoneId, selling, dishes }: SetMenuLinks,
): Promise<RecordedSetMenuVersion[]> {
  if (dishes.length === 0 || zoneId === undefined || !(await venueHasSetMenus(tx))) return [];
  if (!(await isSetMenuBill(tx, billId))) return [];
  const bySource = new Map<readonly string[], ListedDish[]>();
  for (const dish of dishes) {
    const { sourceMenuIds } = dish;
    if (sourceMenuIds === undefined) continue;
    const batch = bySource.get(sourceMenuIds) ?? [];
    batch.push(dish);
    bySource.set(sourceMenuIds, batch);
  }
  const recorded = new Set((await readBillSetMenuVersions(tx, billId)).map(({ menuId }) => menuId));
  const linked: RecordedSetMenuVersion[] = [];
  const collect = async (when: Date | ZoneSelling, batch: readonly ListedDish[]) => {
    const onSale = copiesOnSale(await VENUE_SERVICE.listZoneSetMenus(tx, zoneId, when));
    for (const copy of listingAny(onSale, batch)) {
      if (recorded.has(copy.setMenuId)) continue;
      recorded.add(copy.setMenuId);
      linked.push({ menuId: copy.setMenuId, versionId: copy.versionId });
    }
  };
  if (!(selling instanceof Date)) {
    for (const [source, batch] of bySource)
      await collect({ ...selling, orderableMenuIds: source }, batch);
  }
  await collect(selling, dishes);
  return linked;
}

export async function linkSetMenusFor(
  tx: Transaction,
  billId: string,
  links: SetMenuLinks,
): Promise<void> {
  const linked = await newSetMenuVersionsFor(tx, billId, links);
  if (linked.length === 0) return;
  await tx
    .insert(billSetMenuCopies)
    .values(
      linked.map(({ menuId, versionId }) => ({
        workingOrderId: billId,
        setMenuId: menuId,
        menuVersionId: versionId,
      })),
    )
    .onConflictDoNothing({
      target: [
        billSetMenuCopies.workingOrderId,
        billSetMenuCopies.setMenuId,
        billSetMenuCopies.menuVersionId,
      ],
    });
}

/** {@link linkSetMenusFor} the dishes `billId` already holds, as its zone sells now. */
export async function linkSetMenusForHeldDishes(tx: Transaction, billId: string): Promise<void> {
  const [bill] = await tx
    .select({ zoneId: workingOrders.zoneId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill?.zoneId == null) return;
  const productIds = topLevelProductIds(
    await tx
      .select({
        productId: workingOrderLines.productId,
        parentLineId: workingOrderLines.parentLineId,
        setMenuRole: workingOrderLines.setMenuRole,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
  await linkSetMenusFor(tx, billId, {
    zoneId: bill.zoneId,
    selling: new Date(),
    dishes: await listedDishes(tx, productIds),
  });
}

/** The (set menu, version) pairs `billId` records whose copy lists one of the top-level dishes among
 *  `rows`; another version of the same set menu that lists none of them is left out. */
export async function recordedSetMenusListing(
  tx: Transaction,
  billId: string,
  rows: readonly DishRow[],
): Promise<RecordedSetMenuVersion[]> {
  const productIds = topLevelProductIds(rows);
  if (productIds.length === 0) return [];
  const requests = await readBillSetMenuVersions(tx, billId);
  if (requests.length === 0) return [];
  const copies = (await serveRecordedSetMenus(tx, requests, "recorded")).map((copy, index) =>
    setMenuCopyOf(copy, requests[index]!.versionId),
  );
  const listing = new Set(
    (await listedDishes(tx, productIds)).flatMap(({ productId, variantId }) =>
      copiesListing(copies, productId, variantId),
    ),
  );
  return copies
    .filter((copy) => listing.has(copy))
    .map(({ setMenuId, versionId }) => ({ menuId: setMenuId, versionId }));
}
