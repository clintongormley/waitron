import type { PartyAllergySnapshot } from "@waitron/module";
import {
  type BillSetMenuState,
  type PendingDiscountView,
  optionSnapshotNames,
} from "@waitron/shared";
import type { StationQueueItem } from "../api/client.js";
import type { ExpoItem, LineNutrition, TabLine } from "../api/kitchen-api.js";
import { trimQuantity } from "../widgets/dish-format.js";
import { allergyGuestId } from "../widgets/party-allergy-mark.js";
import type { SentSlice } from "./sent-panel.js";

/**
 * Rows of identical portions shown as one (A803 design §3.1): rows with the same key form one
 * group at the place of the first one met, its members ordered by line number. A row whose key
 * is null stands alone.
 */
export function portionGroups<T>(
  rows: readonly T[],
  keyOf: (row: T) => string | null,
  lineNoOf: (row: T) => number,
): T[][] {
  const byKey = new Map<string, T[]>();
  const groups: T[][] = [];
  for (const row of rows) {
    const key = keyOf(row);
    const found = key === null ? undefined : byKey.get(key);
    if (found !== undefined) {
      found.push(row);
      continue;
    }
    const group = [row];
    if (key !== null) byKey.set(key, group);
    groups.push(group);
  }
  for (const group of groups) group.sort((a, b) => lineNoOf(a) - lineNoOf(b));
  return groups;
}

const one = (value: string | undefined) => value === undefined || trimQuantity(value) === "1";

/** A dish line the server reads as bound to a whole, unmeasured portion, and still a line of one in
 * a unit with no decimals, priced per one unit. */
function wholePortion(line: TabLine): boolean {
  return (
    line.portion === true &&
    (line.parentLineNo ?? null) === null &&
    line.unitPrecision === 0 &&
    trimQuantity(line.quantity) === "1" &&
    one(line.priceQuantity)
  );
}

function nutritionFacts(nutrition: LineNutrition | undefined) {
  if (nutrition === undefined) return null;
  return [
    nutrition.allergens === null
      ? null
      : Object.keys(nutrition.allergens)
          .sort()
          .map((code) => [code, [...new Set(nutrition.allergens![code]!.kinds ?? [])].sort()]),
    [...new Set(nutrition.dietaryDeclarations)].sort(),
  ];
}

export function portionLineFacts(line: TabLine) {
  return [
    line.productId,
    line.parentProductId,
    line.menuItemId,
    line.name ?? null,
    line.listId,
    trimQuantity(line.quantity),
    trimQuantity(line.priceQuantity ?? "1"),
    line.unitPriceGross,
    line.listUnitPriceGross ?? null,
    trimQuantity(line.cancelledQuantity ?? "0"),
    (line.optionSnapshots ?? []).map((answer) => JSON.stringify(answer)).sort(),
    line.note,
    line.sentAt !== null,
    nutritionFacts(line.nutrition),
  ];
}

const extrasOf = (dish: TabLine, lines: readonly TabLine[]) =>
  lines.filter((line) => line.parentLineNo === dish.lineNo);

/** The facts of a dish line, its extras and `shown` that serving it does not change. */
function unservedFacts(dish: TabLine, lines: readonly TabLine[], shown: unknown) {
  const extras = extrasOf(dish, lines)
    .map((extra) => JSON.stringify(portionLineFacts(extra)))
    .sort();
  return [
    portionLineFacts(dish),
    // Custom items rung apart can share a hidden product but are separate items.
    dish.custom === true ? (dish.portionGroup ?? dish.id) : null,
    dish.courseId,
    dish.groupId,
    dish.stationId,
    dish.firedAt,
    extras,
    shown,
  ];
}

export function tabLinePortionKey(
  dish: TabLine,
  lines: readonly TabLine[],
  shown: unknown = null,
): string | null {
  if (!wholePortion(dish)) return null;
  return JSON.stringify([
    unservedFacts(dish, lines, shown),
    dish.state,
    dish.servedAt !== null,
    dish.movable,
  ]);
}

/** `keyOf`, with each set menu and each dish of one standing alone: which set menu a dish is in
 * decides what leaves the bill with it. */
export function apartInSetMenus(
  setMenus: BillSetMenuState | undefined,
  keyOf: (dish: TabLine) => string | null,
): (dish: TabLine) => string | null {
  const apart = new Set(
    [...(setMenus?.setMenus ?? []), ...(setMenus?.dishes ?? [])].map(({ lineId }) => lineId),
  );
  return (dish) => (apart.has(dish.id) ? null : keyOf(dish));
}

/** What makes two sent portions one row: `dish`, the facts serving does not change, and
 * `progress`, how far the kitchen got with an unserved portion (null once served). */
export interface SentRowPortionKey {
  dish: string;
  progress: string | null;
}

/**
 * {@link tabLinePortionKey} for a sent row's slice, which lacks the product, answers and prices:
 * those come from the bill line of the same id and number. Null when the slice is not the whole of
 * a one-portion line, or when that bill line is not known. Serving changes the slice's kind, the
 * line's served time, state and movability and the kitchen's progress, so `dish` leaves them out
 * and an unserved portion's progress travels apart, letting a dish's served and unserved portions
 * share one row; the basket's and the kitchen's keys still keep them in.
 */
export function sentRowPortionKey(
  slice: SentSlice,
  lines: readonly TabLine[],
  shown: unknown = null,
  notPrinted = false,
): SentRowPortionKey | null {
  const { row } = slice;
  const dish = lines.find((line) => line.id === row.lineId && line.lineNo === row.lineNo);
  if (
    dish === undefined ||
    !wholePortion(dish) ||
    slice.quantity !== "1" ||
    trimQuantity(row.quantity) !== "1"
  )
    return null;
  return {
    dish: JSON.stringify([
      unservedFacts(dish, lines, shown),
      row.extras
        .map(({ name, perDish, amount, unitName }) =>
          JSON.stringify([name, perDish, amount, unitName && Object.entries(unitName).sort()]),
        )
        .sort(),
      slice.kind === "cancelled_charged",
      row.workingOrderId,
      row.netAmount,
      row.released,
      row.firedAt,
      row.kitchen === null ? null : row.kitchen.stationId,
      row.sentAt !== undefined,
      nutritionFacts(row.nutrition),
    ]),
    progress:
      slice.kind === "served"
        ? null
        : JSON.stringify([dish.state, dish.movable, row.readyAt, row.kitchen, notPrinted]),
  };
}

/** Equal exactly when two keys' parts are: `dish` is a JSON array, so where it ends is never in
 * doubt, and `progress` is null or another. */
export const sentRowId = (key: SentRowPortionKey): string => key.dish + (key.progress ?? "");

export function sentSliceNotPrinted(slice: SentSlice, lineIds: ReadonlySet<string>): boolean {
  return (
    (slice.kind === "fired" || slice.kind === "held") &&
    slice.row.readyAt === null &&
    (lineIds.has(slice.row.lineId) || slice.row.extras.some((extra) => lineIds.has(extra.lineId)))
  );
}

/** The discounts held on a dish or its extras, sorted, one id per given-together group. The box's
 * `heldKeys` (apps/server/src/adjustment-rows.ts) compares the same groups but counts each of a
 * group's rows on the portion. */
export function heldDiscountIds(
  dish: { lineId: string; extras: readonly { lineId: string }[] },
  discounts: readonly PendingDiscountView[],
): string[] {
  const own = new Set([dish.lineId, ...dish.extras.map(({ lineId }) => lineId)]);
  return discounts
    .filter(({ lines }) => lines.some(({ lineId }) => own.has(lineId)))
    .map(({ id }) => id)
    .sort();
}

/** {@link heldDiscountIds} for a bill line, its extras found among `lines`. */
export function tabLineHeldDiscountIds(
  dish: TabLine,
  lines: readonly TabLine[],
  discounts: readonly PendingDiscountView[],
): string[] {
  return heldDiscountIds(
    { lineId: dish.id, extras: extrasOf(dish, lines).map((extra) => ({ lineId: extra.id })) },
    discounts,
  );
}

/** What besides the dish keeps sent portions apart, as {@link sentRowPortionKey}'s `shown`: each
 * one's guest allergy, set menu and held discounts. */
export function sentPortionsApart(
  allergy: PartyAllergySnapshot | null,
  setMenuDishes: ReadonlyMap<string, { setMenuId: string }>,
  discounts: readonly PendingDiscountView[],
): (slice: SentSlice) => unknown[] {
  return ({ row }) => [
    allergyGuestId(allergy, { kind: "working", id: row.lineId }),
    setMenuDishes.get(row.lineId)?.setMenuId,
    heldDiscountIds(row, discounts),
  ];
}

/** The portion facts shared by the station queue and Pass. */
type KitchenDish = Pick<
  StationQueueItem & ExpoItem,
  | "name"
  | "unitName"
  | "unitPrecision"
  | "soldInEach"
  | "optionSnapshots"
  | "modifiers"
  | "crossRefs"
  | "asServed"
  | "asServedDiet"
  | "allergy"
  | "note"
  | "state"
  | "firedAt"
>;

/**
 * Match the dish's details, including its recorded diet and extras (compared as a set),
 * its state and whether it is held, plus `shown` — whatever else the caller
 * draws or acts on, such as its bill or its station. Null unless the item is a whole portion: a count of
 * one in a unit with no decimals and no unit shown, and not an extra made for a dish elsewhere.
 */
export function kitchenPortionKey(
  dish: KitchenDish,
  quantity: string,
  shown: unknown,
): string | null {
  const unitShows = dish.unitName != null && dish.soldInEach !== true;
  if (
    dish.unitPrecision !== 0 ||
    unitShows ||
    trimQuantity(quantity) !== "1" ||
    (dish.crossRefs ?? []).some((ref) => ref.kind === "for")
  ) {
    return null;
  }
  return JSON.stringify([
    dish.name,
    (dish.optionSnapshots ?? [])
      .map((answer) => JSON.stringify(optionSnapshotNames(answer)))
      .sort(),
    (dish.modifiers ?? []).map((modifier) => JSON.stringify(modifier)).sort(),
    dish.crossRefs ?? [],
    dish.asServed ?? null,
    dish.asServedDiet ?? null,
    dish.allergy,
    dish.note ?? null,
    dish.state,
    dish.firedAt === null,
    shown,
  ]);
}
