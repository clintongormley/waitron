import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { orderEvents, workingOrderLines, type Transaction } from "@waitron/db";
import {
  placeSetMenuDiscount,
  readPendingDiscounts,
  type PendingDiscount,
} from "@waitron/adjustments";
import { readInvoiceLocales } from "@waitron/menu";
import {
  isGroupingDish,
  type GroupingCopy,
  type GroupingLine,
} from "@waitron/orders-sales/set-menu-grouping-plan.js";
import { copiesListing, setMenuCopyOf } from "@waitron/shared";
import { keptCancelledAmong } from "./kept-cancelled-dishes.js";

type Line = typeof workingOrderLines;
type KeptMenu = Line["$inferInsert"] & { id: string };
type KeptDish = Pick<
  Line["$inferSelect"],
  | "id"
  | "setMenuRole"
  | "setMenuLineId"
  | "setMenuPlace"
  | "unitPriceGross"
  | "lineTotal"
  | "listUnitPriceGross"
>;

/** A bill's set menus, the dishes they can hold and the set menus' discounts, as they stood before
 * the first of several cancels with no change between them to such a dish, or only ones since put
 * back. An event is never deleted, so it keeps no more than putting them back needs. */
interface Arrangement {
  /** Whole rows, less what is null and who each counts for, which a sort works out again. */
  menus: KeptMenu[];
  dishes: KeptDish[];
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

function keptMenu(row: Line["$inferSelect"]): KeptMenu {
  return Object.fromEntries(
    Object.entries(row).filter(([column, value]) => value !== null && column !== "creditedTo"),
  ) as KeptMenu;
}

function keptDish(line: GroupingLine): KeptDish {
  const { id, setMenuRole, setMenuLineId, setMenuPlace } = line;
  const { unitPriceGross, lineTotal, listUnitPriceGross } = line;
  return {
    id,
    setMenuRole,
    setMenuLineId,
    setMenuPlace,
    unitPriceGross,
    lineTotal,
    listUnitPriceGross,
  };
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

/** Changes when a set menu, or a dish one can hold, comes, goes, moves, is priced again or is held as
 * it is; when the bill records another set menu or takes a share of another bill's discount; and when
 * the venue's invoice languages change. */
async function standing(
  tx: Transaction,
  menus: BillMenus,
  held: readonly PendingDiscount[],
): Promise<string> {
  const rows = [
    ...menus.lines.filter(({ setMenuRole }) => setMenuRole === "set_menu"),
    ...menuDishes(menus),
    // An extra added to a dish gives it a new line number, and changes nothing a menu is made of.
  ].map((line) => JSON.stringify([{ ...line, lineNo: 0 }, menus.held.has(line.id)]));
  const facts = [
    await readInvoiceLocales(tx),
    menus.copies.map(({ copy, versionId }) => `${copy.menuId} ${versionId}`).sort(),
    held.filter(isShare).map(({ id }) => id),
    rows.sort(),
  ];
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}
const isShare = ({ origin }: { origin: string }) => origin === "bill_share";

/** The run of the bill's latest cancel that left its set menus as they stand now, when one of them
 * holds a discount, or did in the run. Later cancels, their dishes put back since, are passed over.
 * `held` are the bill's discounts. */
export async function readKeptRun(
  tx: Transaction,
  billId: string,
  held: readonly PendingDiscount[],
  menus: () => Promise<BillMenus>,
): Promise<Required<CancelRun> | null> {
  if (held.length === 0) return null;
  const cancels = await tx
    .select({
      id: orderEvents.id,
      from: sql<string | null>`json_extract(${orderEvents.detail}, '$.run.from')`,
      after: sql<string>`json_extract(${orderEvents.detail}, '$.run.after')`,
    })
    .from(orderEvents)
    .where(
      and(
        eq(orderEvents.fromOrderId, billId),
        sql`json_extract(${orderEvents.detail}, '$.run') is not null`,
      ),
    )
    .orderBy(desc(sql`${orderEvents}.rowid`));
  if (cancels.length === 0) return null;
  const now = await standing(tx, await menus(), held);
  const kept = cancels.find(({ after }) => after === now);
  if (kept === undefined) return null;
  const from = kept.from ?? kept.id;
  const before = await arrangementOf(tx, from);
  const was = new Set(before.discounts.map(({ id }) => id));
  return held.some(({ id, setMenuLineId }) => setMenuLineId !== null || was.has(id))
    ? { from, before }
    : null;
}

async function arrangementOf(tx: Transaction, eventId: string): Promise<Arrangement> {
  const [first] = await tx
    .select({ detail: orderEvents.detail })
    .from(orderEvents)
    .where(eq(orderEvents.id, eventId));
  return (first!.detail.run as CancelRun).before;
}

/** The run a cancel on the bill now belongs to: {@link readKeptRun}'s, or one starting here; null
 * when no discount is on a set menu, or the bill holds a share of another bill's. */
export async function openCancelRun(
  tx: Transaction,
  billId: string,
  menus: () => Promise<BillMenus>,
): Promise<CancelRun | null> {
  const held = await readPendingDiscounts(tx, [billId]);
  const discounts = held.flatMap(({ id, setMenuLineId }) =>
    setMenuLineId === null ? [] : [{ id, setMenuLineId }],
  );
  const kept = await readKeptRun(tx, billId, held, menus);
  const was = new Set(kept?.before.discounts.map(({ id }) => id));
  if (kept !== null && discounts.every(({ id }) => was.has(id))) return kept;
  if (discounts.length === 0 || held.some(isShare)) return null;
  const rows = await tx.select().from(l).where(setMenuRowsOf(billId)).orderBy(l.lineNo);
  const dishes = menuDishes(await menus()).map(keptDish);
  return { before: { menus: rows.map(keptMenu), dishes, discounts } };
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
    after: await standing(tx, menus, await readPendingDiscounts(tx, [billId])),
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
  for (const { id, ...columns } of left) await tx.update(l).set(columns).where(eq(l.id, id));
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
