import { createHash } from "node:crypto";
import { and, desc, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import { billReopenings, orderEvents, workingOrderLines, type Transaction } from "@waitron/db";
import { placeSetMenuDiscount, readPendingDiscounts } from "@waitron/adjustments";
import { readInvoiceLocales } from "@waitron/menu";
import {
  isGroupingDish,
  type GroupingCopy,
  type GroupingLine,
} from "@waitron/orders-sales/set-menu-grouping-plan.js";
import { copiesListing, setMenuCopyOf } from "@waitron/shared";
import { keptCancelledAmong } from "./kept-cancelled-dishes.js";

/** Who a line counts for is left out: an event is never deleted, and a sort works it out again. */
type Kept<Line extends { creditedTo: string | null }> = Omit<Line, "creditedTo">;

/** A bill's set menus, the dishes they can hold and the set menus' discounts, as they stood before
 * the first of several cancels with no change between them to such a dish. */
interface Arrangement {
  menus: Kept<typeof workingOrderLines.$inferSelect>[];
  dishes: Kept<GroupingLine>[];
  discounts: { id: string; setMenuLineId: string }[];
}
/** `from` is the event holding `before`, once one does. */
export interface CancelRun {
  from?: string;
  before: Arrangement;
}
/** What a cancel's event keeps: its run, and how it left the set menus. */
export interface KeptRun extends Partial<CancelRun> {
  after: string;
}
/** `held` are the lines a sort leaves as they are. */
export interface BillMenus {
  lines: readonly GroupingLine[];
  copies: readonly GroupingCopy[];
  held: ReadonlySet<string>;
}

const l = workingOrderLines;
const setMenuRowsOf = (billId: string) =>
  and(eq(l.workingOrderId, billId), eq(l.setMenuRole, "set_menu"));

function withoutCredit<Line extends { creditedTo: string | null }>(line: Line): Kept<Line> {
  return { ...line, creditedTo: undefined };
}

/** The dishes in a set menu, and those one of `copies` lists on a course it takes. */
function menuDishes({ lines, copies }: BillMenus): GroupingLine[] {
  const offers = copies.map(({ copy, versionId }) => setMenuCopyOf(copy, versionId));
  return lines.filter(
    (line) =>
      line.setMenuRole === "dish" ||
      (isGroupingDish(line, new Set()) &&
        line.menuItemId !== null &&
        copiesListing(offers, line.listedProductId!, line.listedVariantId).some((offer) =>
          offer.lines.some(({ courseIds }) => courseIds.includes(line.countsAsCourseId ?? "")),
        )),
  );
}

/**
 * Changes when a set menu, or a dish one can hold, comes, goes, moves, is priced again or is held
 * as it is; when the bill records another set menu, takes a share of another bill's discount or is
 * reopened once paid; and when a saved set-menu row could no longer be written back as it was.
 */
async function standing(tx: Transaction, billId: string, menus: BillMenus): Promise<string> {
  const reopened = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .where(and(eq(billReopenings.workingOrderId, billId), isNull(billReopenings.closedAt)));
  const shares = (await readPendingDiscounts(tx, [billId])).filter(isShare);
  const rows = [
    ...menus.lines.filter(({ setMenuRole }) => setMenuRole === "set_menu"),
    ...menuDishes(menus),
    // An extra added to a dish gives it a new line number, and changes nothing a menu is made of.
  ].map((line) => JSON.stringify([{ ...line, lineNo: 0 }, menus.held.has(line.id)]));
  const facts = [
    Object.keys(getTableColumns(l)),
    await readInvoiceLocales(tx),
    menus.copies.map(({ copy, versionId }) => `${copy.menuId} ${versionId}`).sort(),
    reopened,
    shares.map(({ id }) => id),
    rows.sort(),
  ];
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}
const isShare = ({ origin }: { origin: string }) => origin === "bill_share";

/** The run of the bill's last cancel, when its set menus still stand as that cancel left them and one
 * holds a discount, or did in the run. */
export async function readKeptRun(
  tx: Transaction,
  billId: string,
  menus: () => Promise<BillMenus>,
): Promise<Required<CancelRun> | null> {
  const [last] = await tx
    .select({ id: orderEvents.id, detail: orderEvents.detail })
    .from(orderEvents)
    .where(
      and(
        eq(orderEvents.fromOrderId, billId),
        sql`json_extract(${orderEvents.detail}, '$.run') is not null`,
      ),
    )
    .orderBy(desc(sql`${orderEvents}.rowid`))
    .limit(1);
  if (last === undefined) return null;
  const { after, from = last.id } = last.detail.run as KeptRun;
  if (after !== (await standing(tx, billId, await menus()))) return null;
  const [first] = await tx
    .select({ detail: orderEvents.detail })
    .from(orderEvents)
    .where(eq(orderEvents.id, from));
  const { before } = first!.detail.run as CancelRun;
  const was = new Set(before.discounts.map(({ id }) => id));
  const held = await readPendingDiscounts(tx, [billId]);
  return held.some(({ id, setMenuLineId }) => setMenuLineId !== null || was.has(id))
    ? { from, before }
    : null;
}

/** The run a cancel on the bill now belongs to: its last one, or one starting here. Null when no
 * discount is on a set menu: the order of the cancels then changes nothing. */
export async function openCancelRun(
  tx: Transaction,
  billId: string,
  menus: () => Promise<BillMenus>,
): Promise<CancelRun | null> {
  const held = await readPendingDiscounts(tx, [billId]);
  const discounts = held.flatMap(({ id, setMenuLineId }) =>
    setMenuLineId === null ? [] : [{ id, setMenuLineId }],
  );
  const kept = await readKeptRun(tx, billId, menus);
  const was = new Set(kept?.before.discounts.map(({ id }) => id));
  if (kept !== null && discounts.every(({ id }) => was.has(id))) return kept;
  if (discounts.length === 0 || held.some(isShare)) return null;
  const rows = await tx.select().from(l).where(setMenuRowsOf(billId)).orderBy(l.lineNo);
  const dishes = menuDishes(await menus()).map(withoutCredit);
  return { before: { menus: rows.map(withoutCredit), dishes, discounts } };
}

/** What the event of the cancel just done keeps of its run, for the next to carry on from. */
export async function keptRunOf(
  tx: Transaction,
  billId: string,
  { from, before }: CancelRun,
  menus: BillMenus,
): Promise<KeptRun> {
  return {
    ...(from === undefined ? { before } : { from }),
    after: await standing(tx, billId, menus),
  };
}

/**
 * Puts the bill's set menus back as `run` found them, less the dishes cancelled since: those `lines`
 * leave out, or hold cancelled and charging nothing. A set menu with no dish
 * left goes. Answers the set menus that hold a discount and lost no dish, which are not sorted again.
 */
export async function restoreRun(
  tx: Transaction,
  billId: string,
  { before }: CancelRun,
  lines: readonly GroupingLine[],
): Promise<string[]> {
  const here = new Set(lines.map(({ id }) => id));
  const cancelled = await keptCancelledAmong(tx, [...here]);
  const left = before.dishes.filter(({ id }) => here.has(id) && !cancelled.has(id));
  const dishesIn = (dishes: Arrangement["dishes"], menuId: string) =>
    dishes.filter(({ setMenuLineId }) => setMenuLineId === menuId).length;
  const menus = before.menus.filter(({ id }) => dishesIn(left, id) > 0);

  const rows = await tx
    .select({ id: l.id, lineNo: l.lineNo, setMenuRole: l.setMenuRole })
    .from(l)
    .where(eq(l.workingOrderId, billId))
    .orderBy(l.lineNo);
  const now = new Set(rows.map(({ id }) => id));
  let lineNo = rows.at(-1)?.lineNo ?? 0;
  // A line added since can hold a deleted row's number. All move together, as their order decides
  // between sorts equal in price.
  const renumber = menus.some(({ id }) => !now.has(id));
  for (const menu of menus) {
    const { id, unitPriceGross, lineTotal } = menu;
    const place = renumber ? { lineNo: ++lineNo } : {};
    if (now.has(id))
      await tx
        .update(l)
        .set({ unitPriceGross, lineTotal, ...place })
        .where(eq(l.id, id));
    else await tx.insert(l).values({ ...menu, ...place });
  }
  await tx
    .update(l)
    .set({ setMenuRole: null, setMenuLineId: null, setMenuPlace: null })
    .where(and(eq(l.workingOrderId, billId), eq(l.setMenuRole, "dish")));
  for (const dish of left) {
    const { setMenuRole, setMenuLineId, setMenuPlace } = dish;
    const { unitPriceGross, lineTotal, listUnitPriceGross } = dish;
    const prices = { unitPriceGross, lineTotal, listUnitPriceGross };
    await tx
      .update(l)
      .set({ setMenuRole, setMenuLineId, setMenuPlace, ...prices })
      .where(eq(l.id, dish.id));
  }
  const kept = new Set(menus.map(({ id }) => id));
  const held = new Set((await readPendingDiscounts(tx, [billId])).map(({ id }) => id));
  const discounts = before.discounts.filter((d) => held.has(d.id) && kept.has(d.setMenuLineId));
  for (const { id, setMenuLineId } of discounts)
    await placeSetMenuDiscount(tx, id, billId, setMenuLineId);
  for (const { id, setMenuRole } of rows)
    if (setMenuRole === "set_menu" && !kept.has(id)) await tx.delete(l).where(eq(l.id, id));

  return discounts.flatMap(({ setMenuLineId: id }) =>
    dishesIn(left, id) === dishesIn(before.dishes, id) ? [id] : [],
  );
}
