import { and, eq, inArray, sql } from "drizzle-orm";
import {
  insertInChunks,
  newId,
  nowIso,
  products,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  moveShare,
  placeLineDiscount,
  readPendingDiscounts,
  workOutBillDiscounts,
  type BillDiscountLine,
  type Ending,
  type PendingBillDiscount,
  type PendingDiscount,
} from "@waitron/adjustments";
import { readInvoiceLocales, readRecordedDocuments } from "@waitron/menu";
import {
  frozenLinesOf,
  planBillGrouping,
  type FrozenLineSources,
  type GroupingCopy,
  type GroupingLine,
  type GroupingPlan,
} from "@waitron/orders-sales/set-menu-grouping-plan.js";
import type { MenuDocument, SetMenuGrouping, SetMenuGroupingInput } from "@waitron/shared";
import { serveRecordedSetMenus } from "@waitron/venue-service";
import {
  hasBillSetMenuLines,
  isSetMenuBill,
  isSetMenuBillRow,
  readBillSetMenuVersions,
  setMenuLineDescriptions,
  type RecordedSetMenuVersion,
} from "./set-menu-bill.js";
import { frozenLineIdSources } from "./set-menu-freeze.js";
import { readBillDiscountLines, targetOf } from "./bill-discounts-read.js";
import { keptOf, noteDiscountOrigin } from "./bill-discounts-moves.js";

type Calculate = (input: SetMenuGroupingInput) => SetMenuGrouping;

/** The set-menu copies the bill records, served once for the whole bill. */
export async function readGroupingCopies(
  tx: Transaction,
  billId: string,
  additional: readonly RecordedSetMenuVersion[] = [],
): Promise<GroupingCopy[]> {
  const requests = [...(await readBillSetMenuVersions(tx, billId)), ...additional];
  if (requests.length === 0) return [];
  const served = await serveRecordedSetMenus(tx, requests, "recorded");
  return served.map((copy, index) => ({ copy, versionId: requests[index]!.versionId }));
}

/**
 * Whether the offer a line was ordered from sold it by measure, as its recorded menu version froze
 * it: a unit changed since must not move a dish out of a set menu, or removing another dish could
 * make the bill dearer.
 */
function orderedByMeasure(
  document: MenuDocument,
  menuItemId: string,
  productId: string | null,
): boolean {
  const offer = Object.hasOwn(document.offers, menuItemId)
    ? document.offers[menuItemId]
    : Object.values(document.setMenus ?? {}).find((copy) => Object.hasOwn(copy.offers, menuItemId))
        ?.offers[menuItemId];
  const sold = offer?.variants.find(({ id }) => id === productId) ?? offer;
  return sold?.unit.measure === true;
}

/**
 * Every row of the bill, each dish as a set menu lists it (D12: the course is the line's own), and
 * each row `ending` gives back at the price it gives it back at.
 */
export async function readGroupingLines(
  tx: Transaction,
  billId: string,
  ending?: Ending,
): Promise<GroupingLine[]> {
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      parentProductId: products.parentId,
      countsAsCourseId: workingOrderLines.countsAsCourseId,
      menuItemId: workingOrderLines.menuItemId,
      menuVersionId: workingOrderLines.menuVersionId,
      quantity: workingOrderLines.quantity,
      listUnitPriceGross: workingOrderLines.listUnitPriceGross,
      unitPriceGross: workingOrderLines.unitPriceGross,
      lineTotal: workingOrderLines.lineTotal,
      aLaCarteUnitPrice: workingOrderLines.aLaCarteUnitPrice,
      creditedTo: workingOrderLines.creditedTo,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuId: workingOrderLines.setMenuId,
      setMenuVersionId: workingOrderLines.setMenuVersionId,
      setMenuLineId: workingOrderLines.setMenuLineId,
      setMenuPlace: workingOrderLines.setMenuPlace,
    })
    .from(workingOrderLines)
    .leftJoin(products, eq(products.id, workingOrderLines.productId))
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const documents = await readRecordedDocuments(
    tx,
    rows.flatMap(({ parentLineId, menuVersionId }) =>
      parentLineId === null && menuVersionId !== null ? [menuVersionId] : [],
    ),
  );
  const restores = new Map(ending?.restores.map(({ lineId, ...price }) => [lineId, price]));
  return rows.map(({ productId, parentProductId, menuVersionId, ...line }) => ({
    ...line,
    ...restores.get(line.id),
    soldByMeasure:
      line.parentLineId === null &&
      line.menuItemId !== null &&
      menuVersionId !== null &&
      orderedByMeasure(documents.get(menuVersionId)!, line.menuItemId, productId),
    listedProductId: parentProductId ?? productId,
    listedVariantId: parentProductId === null ? null : productId,
  }));
}

/**
 * Saves the bill's grouping over `copies`, leaving every frozen row as it is (D2, D15). Writes new
 * set-menu rows, then dishes, then surviving set-menu rows, then moves the shares of a bill held on
 * rows it deletes or on dishes it puts in a set menu ({@link keepSharesOfRegroupedLines}), then
 * deletes, so no dish points at a deleted row.
 */
export async function saveBillGrouping(
  tx: Transaction,
  billId: string,
  copies: readonly GroupingCopy[],
  calculate?: Calculate,
): Promise<{ changed: boolean; exact: boolean }> {
  const [bill] = await tx
    .select({ setMenusExact: workingOrders.setMenusExact })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  return writeBillGrouping(tx, billId, bill!.setMenusExact, copies, calculate);
}

export async function planGrouping(
  tx: Transaction,
  lines: readonly GroupingLine[],
  copies: readonly GroupingCopy[],
  calculate?: Calculate,
  ending?: Ending,
): Promise<GroupingPlan> {
  const sources = await frozenLineIdSources(
    tx,
    lines.map(({ id }) => id),
    ending,
  );
  return planBillGrouping(lines, frozenLinesOf(lines, sources), copies, newId, calculate);
}

/** Whether `row` is a share of a bill (D8) held on a line `dishesOf` names. */
const regroupedShare =
  (dishesOf: ReadonlyMap<string, readonly string[]>) =>
  ({ lineId, origin }: PendingDiscount): boolean =>
    origin === "bill_share" && dishesOf.has(lineId!);

/**
 * Where each share of a bill (D8) among `held` that is held on a line `dishesOf` names goes, once
 * the regrouping has put that line's dishes on their rows `lines`: onto the lines now holding them
 * (its homes: the set-menu row holding one, or the dish itself when it is in none), dearest home
 * first, each home taking only what it can still take as `workOutBillDiscounts` works out the
 * bill's discounts for its shown total. What no home can take stays on the dearest, to be asked
 * about. `dishesOf` names, by the line, each set-menu row the regrouping deletes, which `lines`
 * leave out, with its dishes still on the bill (a row it leaves out, none left, takes its shares
 * with it), and each dish it puts in a set menu with itself. Answers each such share with the
 * cents each of its homes takes, the one taking most first.
 */
export function homesOfShares(
  held: readonly PendingDiscount[],
  lines: readonly BillDiscountLine[],
  dishesOf: ReadonlyMap<string, readonly string[]>,
): { share: PendingDiscount; homes: [lineId: string, cents: number][] }[] {
  const kept = held.filter(regroupedShare(dishesOf));
  const byId = new Map(lines.map((line) => [line.id, line]));
  const homesOf = (lineId: string) =>
    [...new Set(dishesOf.get(lineId)!.map((dishId) => byId.get(dishId)!.setMenuLineId ?? dishId))]
      .map((id) => byId.get(id)!)
      .sort((a, b) => b.lineTotal - a.lineTotal);
  const shares = kept.map((share) => ({ share, homes: homesOf(share.lineId!) }));
  const moving = new Set(shares.map(({ share }) => share.id));
  // The whole bill's discounts come after the shares, so they leave what a home can take as it is.
  const placed: PendingBillDiscount[] = held.flatMap((row) =>
    moving.has(row.id) ||
    (row.lineId === null && row.setMenuId === null) ||
    (row.lineId !== null && !byId.has(row.lineId))
      ? []
      : [{ ...row, target: targetOf(row) }],
  );
  let base = workOutBillDiscounts(lines, placed).takes;
  return shares.map(({ share, homes }) => {
    let left = share.amount!;
    const cents = new Map<string, number>();
    for (const home of homes) {
      if (left === 0) break;
      const probe: PendingBillDiscount = {
        ...share,
        id: `${share.id}:${home.id}`,
        target: { kind: "line", lineId: home.id },
        amount: left,
      };
      const taken = workOutBillDiscounts(lines, [...placed, probe]).takes - base;
      if (taken <= 0) continue;
      const amount = Math.min(taken, left);
      cents.set(home.id, amount);
      placed.push({ ...probe, amount });
      base = workOutBillDiscounts(lines, placed).takes;
      left -= amount;
    }
    const dearest = homes[0]!.id;
    if (left > 0) cents.set(dearest, (cents.get(dearest) ?? 0) + left);
    return { share, homes: [...cents].sort(([, a], [, b]) => b - a) };
  });
}

/**
 * Moves each share of a bill (D8) held on a line of `billId` that `dishesOf` names as
 * {@link homesOfShares} places it, the home taking most keeping the share itself. `gone` are the
 * set-menu rows the regrouping is about to delete. Called once every dish is on its new row.
 */
async function keepSharesOfRegroupedLines(
  tx: Transaction,
  billId: string,
  dishesOf: ReadonlyMap<string, readonly string[]>,
  gone: ReadonlySet<string>,
): Promise<void> {
  const held = await readPendingDiscounts(tx, [billId]);
  if (!held.some(regroupedShare(dishesOf))) return;
  const lines = ((await readBillDiscountLines(tx, [billId])).get(billId) ?? []).filter(
    ({ id }) => !gone.has(id),
  );
  for (const { share, homes } of homesOfShares(held, lines, dishesOf)) {
    const [[keeper], ...rest] = homes;
    for (const [lineId, amount] of rest) {
      noteDiscountOrigin(
        tx,
        await moveShare(tx, share.id, amount, { ...keptOf(share), lineId }),
        share.id,
      );
    }
    await placeLineDiscount(tx, share.id, keeper!);
  }
}

/** What {@link keepSharesOfRegroupedLines} is told of `plan` over `lines`: each set-menu row it
 * deletes with the dishes placed in it, those of a row holding any, and each dish it puts in a set
 * menu from none, with itself. */
function regroupedDishes(
  lines: readonly GroupingLine[],
  plan: Omit<GroupingPlan, "exact">,
): Map<string, string[]> {
  const wasInNone = new Set(
    lines.flatMap(({ id, setMenuLineId }) => (setMenuLineId === null ? [id] : [])),
  );
  return new Map([
    ...plan.deletes
      .map((rowId): [string, string[]] => [
        rowId,
        lines.flatMap(({ id, setMenuRole, setMenuLineId }) =>
          setMenuRole === "dish" && setMenuLineId === rowId ? [id] : [],
        ),
      ])
      .filter(([, dishes]) => dishes.length > 0),
    ...plan.dishUpdates.flatMap(({ id, setMenuLineId }): [string, string[]][] =>
      setMenuLineId !== null && wasInNone.has(id) ? [[id, [id]]] : [],
    ),
  ]);
}

/** {@link saveBillGrouping} for a bill whose stored `set_menus_exact` is `wasExact`. */
async function writeBillGrouping(
  tx: Transaction,
  billId: string,
  wasExact: boolean,
  copies: readonly GroupingCopy[],
  calculate?: Calculate,
): Promise<{ changed: boolean; exact: boolean }> {
  const lines = await readGroupingLines(tx, billId);
  const plan = await planGrouping(tx, lines, copies, calculate);

  if (plan.inserts.length > 0) {
    const locales = await readInvoiceLocales(tx);
    const now = nowIso();
    await insertInChunks(
      tx,
      workingOrderLines,
      plan.inserts.map(({ id, lineNo, copy: { copy, versionId }, priceCents, creditedTo }) => ({
        id,
        workingOrderId: billId,
        lineNo,
        name: copy.name,
        descriptions: setMenuLineDescriptions(copy, locales),
        quantity: 1000,
        unitPrecision: 0,
        sentAt: now,
        servedAt: now,
        servedQuantity: 1000,
        unitPriceGross: priceCents,
        lineTotal: priceCents,
        creditedTo,
        setMenuRole: "set_menu" as const,
        setMenuId: copy.menuId,
        setMenuVersionId: versionId,
      })),
    );
  }
  for (const { id, ...columns } of plan.dishUpdates) {
    await tx.update(workingOrderLines).set(columns).where(eq(workingOrderLines.id, id));
  }
  for (const { id, priceCents, creditedTo } of plan.menuUpdates) {
    await tx
      .update(workingOrderLines)
      .set({ unitPriceGross: priceCents, lineTotal: priceCents, creditedTo })
      .where(eq(workingOrderLines.id, id));
  }
  const dishesOf = regroupedDishes(lines, plan);
  if (dishesOf.size > 0) {
    await keepSharesOfRegroupedLines(tx, billId, dishesOf, new Set(plan.deletes));
  }
  if (plan.deletes.length > 0) {
    await tx
      .delete(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.workingOrderId, billId),
          inArray(
            workingOrderLines.id,
            sql`(select value from json_each(${JSON.stringify(plan.deletes)}))`,
          ),
        ),
      );
  }

  const exactFlipped = wasExact !== plan.exact;
  if (exactFlipped) {
    await tx
      .update(workingOrders)
      .set({ setMenusExact: plan.exact })
      .where(eq(workingOrders.id, billId));
  }
  return {
    changed:
      exactFlipped ||
      plan.inserts.length +
        plan.dishUpdates.length +
        plan.menuUpdates.length +
        plan.deletes.length >
        0,
    exact: plan.exact,
  };
}

/**
 * Regroups each open bill among `billIds`, in turn, and answers the bills whose lines or `exact`
 * changed.
 */
export async function regroupBills(
  tx: Transaction,
  billIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const changed = new Set<string>();
  for (const billId of new Set(billIds)) {
    const bill = await readOpenBill(tx, billId);
    if (bill === null) continue;
    if (bill.copies.length === 0 && !(await hasBillSetMenuLines(tx, billId))) continue;
    if ((await writeBillGrouping(tx, billId, bill.setMenusExact, bill.copies)).changed) {
      changed.add(billId);
    }
  }
  return changed;
}

/** Whether {@link regroupBills} groups the bill over any set menu: a set-menu bill recording one. */
export async function takesSetMenus(tx: Transaction, billId: string): Promise<boolean> {
  return (
    (await isSetMenuBill(tx, billId)) && (await readBillSetMenuVersions(tx, billId)).length > 0
  );
}

/** An open bill's stored `set_menus_exact` and the copies it is grouped over; null when not open. */
async function readOpenBill(
  tx: Transaction,
  billId: string,
): Promise<{ setMenusExact: boolean; copies: GroupingCopy[] } | null> {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      dining: workingOrders.dining,
      partyId: workingOrders.partyId,
      serviceMode: workingOrders.serviceMode,
      setMenusExact: workingOrders.setMenusExact,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill?.status !== "open") return null;
  return { setMenusExact: bill.setMenusExact, copies: await copiesOf(tx, billId, bill) };
}

/** The copies a bill is grouped over: none when it takes no set menus. */
async function copiesOf(
  tx: Transaction,
  billId: string,
  bill: Parameters<typeof isSetMenuBillRow>[0],
): Promise<GroupingCopy[]> {
  return isSetMenuBillRow(bill) ? readGroupingCopies(tx, billId) : [];
}

/** A removal's line writes: rows deleted with their extras, and rows left at a new size. */
export interface BillRowRemoval {
  deleted: ReadonlySet<string>;
  resized: ReadonlyMap<string, { quantity: number; lineTotal: number }>;
}

/**
 * By how much, in cents, {@link regroupBills} would lower the bill's total once `ending` had ended
 * and `removal`'s writes were made, writing nothing (D24, D59).
 */
export async function regroupDropAfter(
  tx: Transaction,
  billId: string,
  removal: BillRowRemoval,
  ending?: Ending,
): Promise<number> {
  const bill = await readOpenBill(tx, billId);
  if (bill === null) return 0;
  const gone = (line: GroupingLine) =>
    removal.deleted.has(line.id) ||
    (line.parentLineId !== null && removal.deleted.has(line.parentLineId));
  const lines = (await readGroupingLines(tx, billId, ending)).flatMap((line) =>
    gone(line) ? [] : [{ ...line, ...removal.resized.get(line.id) }],
  );
  return planDrop(tx, lines, bill.copies, ending);
}

/** A bill's rows taken to a bill of their own: whole with their extras, or at a new size. */
export interface TakenRows {
  ids: ReadonlySet<string>;
  resized: ReadonlyMap<string, { quantity: number; lineTotal: number }>;
}

/** A line of a bill as a move would leave it ({@link MovedBill}), and the set menu it is when it
 * is a set-menu row. */
export type AdjustedLine = BillDiscountLine & { setMenuOfRow: string | null };

/**
 * A bill as a move would leave it, writing nothing: its lines once {@link regroupBills} had
 * grouped them; what the grouping is about to delete or put in a set menu, by the line, as
 * {@link homesOfShares} takes it; and the name of each set-menu row it adds.
 */
export interface MovedBill {
  lines: AdjustedLine[];
  regrouped: Map<string, string[]>;
  added: Map<string, { name: string; variantName: null }>;
}

/**
 * A bill read once for working out what a move of some of its rows leaves on each bill: its rows
 * once `ending` had ended, the set-menu copies it is grouped over, and, when it has a set menu to
 * group, what freezes its rows by name, which is a fact of each row alone.
 */
export interface BillMoveReading {
  lines: GroupingLine[];
  copies: GroupingCopy[];
  frozen: FrozenLineSources | null;
}

type Plan = Omit<GroupingPlan, "exact">;

const groupsNothing = (lines: readonly GroupingLine[], copies: readonly GroupingCopy[]) =>
  copies.length === 0 && !lines.some(({ setMenuRole }) => setMenuRole !== null);

/** A bill's rows once `ending` had ended, and the set-menu copies it is grouped over. */
async function readBillGrouping(
  tx: Transaction,
  billId: string,
  ending?: Ending,
): Promise<{ lines: GroupingLine[]; copies: GroupingCopy[] }> {
  const [bill] = await tx
    .select({
      dining: workingOrders.dining,
      partyId: workingOrders.partyId,
      serviceMode: workingOrders.serviceMode,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const lines = await readGroupingLines(tx, billId, ending);
  return { lines, copies: await copiesOf(tx, billId, bill!) };
}

/** `billId`'s {@link BillMoveReading} once `ending` had ended. */
export async function readBillForMove(
  tx: Transaction,
  billId: string,
  ending?: Ending,
): Promise<BillMoveReading> {
  const { lines, copies } = await readBillGrouping(tx, billId, ending);
  const frozen = groupsNothing(lines, copies)
    ? null
    : await frozenLineIdSources(
        tx,
        lines.map(({ id }) => id),
        ending,
      );
  return { lines, copies, frozen };
}

/** `reading`'s rows as `rowsAfter` answers each (none, or itself changed), and how
 * {@link regroupBills} would group them, writing nothing. */
function planAfter(
  reading: BillMoveReading,
  rowsAfter: (line: GroupingLine) => readonly GroupingLine[],
): { lines: GroupingLine[]; plan: Plan } {
  const lines = reading.lines.flatMap((line) => rowsAfter(line));
  if (reading.frozen === null || groupsNothing(lines, reading.copies)) {
    return { lines, plan: { inserts: [], dishUpdates: [], menuUpdates: [], deletes: [] } };
  }
  const ids = new Set(lines.map(({ id }) => id));
  const kept = (of: ReadonlySet<string>) => new Set([...of].filter((id) => ids.has(id)));
  const sources = { reduced: kept(reading.frozen.reduced), held: kept(reading.frozen.held) };
  return {
    lines,
    plan: planBillGrouping(lines, frozenLinesOf(lines, sources), reading.copies, newId),
  };
}

/**
 * The line number of each part a split of `taken` cuts off `lines`, a bill's every line in line
 * order: after the bill's last line, in the order the parts are chosen, each dish's extras after
 * it, as the split numbers them.
 */
export function numberParts(
  lines: readonly { id: string; lineNo: number; parentLineId: string | null }[],
  taken: TakenRows,
): Map<string, number> {
  let next = lines.reduce((last, { lineNo }) => Math.max(last, lineNo), 0);
  const chosen = new Map([...taken.resized.keys()].map((id, at) => [id, at]));
  const numbers = new Map<string, number>();
  for (const line of lines
    .filter(({ id, parentLineId }) => parentLineId === null && chosen.has(id))
    .sort((a, b) => chosen.get(a.id)! - chosen.get(b.id)!)) {
    numbers.set(line.id, ++next);
    for (const extra of lines.filter(
      ({ id, parentLineId }) => parentLineId === line.id && chosen.has(id),
    )) {
      numbers.set(extra.id, ++next);
    }
  }
  return numbers;
}

/** The rows a new bill holding only `taken` would hold, each part numbered as
 * {@link numberParts} numbers it. */
function rowsOnOwnBill(reading: BillMoveReading, taken: TakenRows) {
  const numbers = numberParts(reading.lines, taken);
  return (line: GroupingLine): GroupingLine[] => {
    if (!taken.ids.has(line.id)) return [];
    const lineNo = numbers.get(line.id);
    return [
      { ...line, ...taken.resized.get(line.id), ...(lineNo === undefined ? {} : { lineNo }) },
    ];
  };
}

/** The rows `reading`'s bill would keep once `taken` had left it. */
function rowsLeftBehind(taken: TakenRows) {
  return (line: GroupingLine): GroupingLine[] => {
    const part = taken.resized.get(line.id);
    if (part === undefined) return taken.ids.has(line.id) ? [] : [line];
    const { quantity, lineTotal } = line;
    return [{ ...line, quantity: quantity - part.quantity, lineTotal: lineTotal - part.lineTotal }];
  };
}

/**
 * The bill `rowsAfter` and the grouping would leave of `reading`'s rows, `stored` each of them as
 * `workOutBillDiscounts` takes it, by id. A part a split cuts (`parted`) belongs to no portion,
 * as the split stores it.
 */
function movedBill(
  reading: BillMoveReading,
  stored: ReadonlyMap<string, BillDiscountLine>,
  rowsAfter: (line: GroupingLine) => readonly GroupingLine[],
  parted: ReadonlySet<string> = new Set(),
): MovedBill {
  const { lines, plan } = planAfter(reading, rowsAfter);
  const deleted = new Set(plan.deletes);
  const dishes = new Map(plan.dishUpdates.map((update) => [update.id, update]));
  const menus = new Map(plan.menuUpdates.map(({ id, priceCents }) => [id, priceCents]));
  const menuOf = new Map(
    lines.flatMap(({ id, setMenuRole, setMenuId }): [string, string | null][] =>
      setMenuRole === "set_menu" ? [[id, setMenuId]] : [],
    ),
  );
  const kept = lines.flatMap((line): AdjustedLine[] => {
    if (deleted.has(line.id)) return [];
    const dish = dishes.get(line.id);
    const price = dish?.lineTotal ?? menus.get(line.id);
    return [
      {
        ...stored.get(line.id)!,
        lineNo: line.lineNo,
        quantity: line.quantity,
        unit: dish?.unitPriceGross ?? menus.get(line.id) ?? line.unitPriceGross,
        lineTotal: price ?? line.lineTotal,
        setMenuLineId: dish === undefined ? line.setMenuLineId : dish.setMenuLineId,
        ...(parted.has(line.id) ? { portion: null } : {}),
        setMenuOfRow: menuOf.get(line.id) ?? null,
      },
    ];
  });
  const added = plan.inserts.map(({ id, lineNo, copy, priceCents }): AdjustedLine => ({
    id,
    lineNo,
    parentLineId: null,
    setMenuLineId: null,
    quantity: 1000,
    priceQuantity: 1000,
    unit: priceCents,
    unitPrecision: 0,
    lineTotal: priceCents,
    portion: null,
    setMenuOfRow: copy.copy.menuId,
  }));
  return {
    lines: [...kept, ...added],
    regrouped: regroupedDishes(lines, plan),
    added: new Map(
      plan.inserts.map(({ id, copy }) => [id, { name: copy.copy.name, variantName: null }]),
    ),
  };
}

/**
 * A new bill holding only `taken` of `reading`'s bill, once {@link regroupBills} had grouped it
 * over the set menus that bill records, writing nothing; `stored` is each of that bill's rows as
 * `workOutBillDiscounts` takes it. The payment refuses `bill.allocation_changed` where the bill
 * turns out otherwise.
 */
export function linesOnOwnBill(
  reading: BillMoveReading,
  stored: ReadonlyMap<string, BillDiscountLine>,
  taken: TakenRows,
): MovedBill {
  return movedBill(reading, stored, rowsOnOwnBill(reading, taken), new Set(taken.resized.keys()));
}

/** `reading`'s bill once `taken` had left it and {@link regroupBills} had grouped what stays,
 * writing nothing, as {@link linesOnOwnBill} reads `stored`. */
export function linesLeftBehind(
  reading: BillMoveReading,
  stored: ReadonlyMap<string, BillDiscountLine>,
  taken: TakenRows,
): MovedBill {
  return movedBill(reading, stored, rowsLeftBehind(taken));
}

/** What `reading`'s rows would come to, in cents, before any discount, each as `rowsAfter`
 * answers it and grouped as {@link regroupBills} groups them, writing nothing. */
function chargedAfter(
  reading: BillMoveReading,
  rowsAfter: (line: GroupingLine) => readonly GroupingLine[],
): number {
  const { lines, plan } = planAfter(reading, rowsAfter);
  return sum(lines.map(({ lineTotal }) => lineTotal)) - dropOf(lines, plan);
}

/** What {@link linesOnOwnBill}'s bill would come to, in cents, before any discount. */
export function chargedOnOwnBill(reading: BillMoveReading, taken: TakenRows): number {
  return chargedAfter(reading, rowsOnOwnBill(reading, taken));
}

/** What {@link linesLeftBehind}'s bill would come to, in cents, before any discount. */
export function chargedLeftBehind(reading: BillMoveReading, taken: TakenRows): number {
  return chargedAfter(reading, rowsLeftBehind(taken));
}

/**
 * What `billId` would come to, in cents, with each row as `rowsAfter` answers it (none, itself
 * changed, or the rows a split would make of it, each with an id of its own) once `ending` had ended,
 * and grouped as {@link regroupBills} groups them, writing nothing.
 */
export async function totalAfterAdjusting(
  tx: Transaction,
  billId: string,
  rowsAfter: (line: GroupingLine) => readonly GroupingLine[],
  ending?: Ending,
): Promise<number> {
  return chargedAfter(await readBillForMove(tx, billId, ending), rowsAfter);
}

function sum(cents: readonly number[]): number {
  return cents.reduce((total, one) => total + one, 0);
}

/** By how much, in cents, grouping `lines` over `copies` would lower their total. */
async function planDrop(
  tx: Transaction,
  lines: readonly GroupingLine[],
  copies: readonly GroupingCopy[],
  ending?: Ending,
): Promise<number> {
  if (groupsNothing(lines, copies)) return 0;
  return dropOf(lines, await planGrouping(tx, lines, copies, undefined, ending));
}

/** By how much, in cents, `plan` lowers the total of `lines`. */
function dropOf(lines: readonly GroupingLine[], plan: Plan): number {
  const was = new Map(lines.map(({ id, lineTotal }) => [id, lineTotal]));
  return (
    sum(plan.deletes.map((id) => was.get(id)!)) +
    sum(plan.dishUpdates.map(({ id, lineTotal }) => was.get(id)! - lineTotal)) +
    sum(plan.menuUpdates.map(({ id, priceCents }) => was.get(id)! - priceCents)) -
    sum(plan.inserts.map(({ priceCents }) => priceCents))
  );
}
