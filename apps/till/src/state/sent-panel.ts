import {
  type Decimal,
  MONEY_SCALE,
  compareDecimal,
  decimal,
  divideDecimal,
  multiplyDecimal,
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import { trimQuantity } from "../widgets/dish-format.js";
import type {
  CurrentOrderGroup,
  CurrentOrderRow,
  CurrentOrders,
  TabLine,
} from "../api/kitchen-api.js";

export interface SentSlice {
  row: CurrentOrderRow;
  kind: "served" | "fired" | "held" | "cancelled_charged";
  quantity: string;
  amount: string;
}
export interface SentPanel {
  served: SentSlice[];
  fired: SentSlice[];
  held: { group: CurrentOrderGroup; rows: SentSlice[] }[];
}
/** Fire groups in firing order. */
export const byFiringOrder = (
  a: { position: number; id: string },
  b: { position: number; id: string },
): number => a.position - b.position || a.id.localeCompare(b.id);
export const time = (value: string | null) =>
  value === null ? Number.POSITIVE_INFINITY : Date.parse(value);
const zero = decimal("0");
const positive = (value: Decimal) => compareDecimal(value, zero) > 0;
/** The dishes, by line id, that sit in one of the bill's set menus. */
export type InSetMenu = Pick<ReadonlySet<string>, "has">;

/** Whether a list may leave out a dish's cancelled part: neither the dish nor an extra charges
 * anything, and it is in no set menu, whose own row would charge for it. */
export const cancelledFree = (lineId: string, charge: Decimal, inSetMenu?: InSetMenu): boolean =>
  !positive(charge) && !inSetMenu?.has(lineId);

/** How much of a dish is left to list once its cancelled part is left out where
 * {@link cancelledFree} allows; `charge` is what the dish charges with its extras. */
export const listedQuantity = (
  { id, quantity, cancelledQuantity = "0" }: TabLine,
  charge: Decimal,
  inSetMenu?: InSetMenu,
): Decimal =>
  cancelledFree(id, charge, inSetMenu)
    ? subtractDecimal(decimal(quantity), decimal(cancelledQuantity))
    : decimal(quantity);

/** Whether any of a dish is left to list. One wholly cancelled at no charge is not listed, unless it
 * is in a set menu. */
export const isListed = (...dish: Parameters<typeof listedQuantity>): boolean =>
  positive(listedQuantity(...dish));

export const partlyActive = (dish: Pick<CurrentOrderRow, "quantity" | "cancelledQuantity">) =>
  compareDecimal(decimal(dish.quantity), decimal(dish.cancelledQuantity ?? "0")) > 0;

export function hasRemainingDish(orders: CurrentOrders, billId?: string): boolean {
  const remains = (row: CurrentOrderRow) =>
    (billId === undefined || row.workingOrderId === billId) && partlyActive(row);
  return orders.ungrouped.some(remains) || orders.groups.some((group) => group.rows.some(remains));
}

const bounded = (value: Decimal, max: Decimal): Decimal =>
  compareDecimal(value, zero) < 0 ? zero : compareDecimal(value, max) > 0 ? max : value;

function splitRow(row: CurrentOrderRow, held: boolean): SentSlice[] {
  const quantity = decimal(row.quantity);
  if (!positive(quantity)) return [];
  const cancelled = bounded(decimal(row.cancelledQuantity ?? "0"), quantity);
  const active = subtractDecimal(quantity, cancelled);
  const served = bounded(decimal(row.servedQuantity), active);
  const candidates: { kind: SentSlice["kind"]; quantity: Decimal }[] = [
    { kind: "cancelled_charged", quantity: cancelled },
    { kind: "served", quantity: served },
    { kind: held ? "held" : "fired", quantity: subtractDecimal(active, served) },
  ];
  const parts = candidates.filter((part) => positive(part.quantity));
  const total = decimal(row.netAmount);
  let remaining = total;
  return parts.map((part, index) => {
    // The last nonempty slice owns the rounding remainder of the stored family amount.
    const amount =
      index === parts.length - 1
        ? remaining
        : divideDecimal(multiplyDecimal(total, part.quantity), quantity, MONEY_SCALE);
    remaining = subtractDecimal(remaining, amount);
    return {
      row,
      kind: part.kind,
      quantity: trimQuantity(part.quantity),
      amount: toScale(amount, MONEY_SCALE),
    };
  });
}

/** Whether a held group's dish still waits for Fire: not released, and some of it neither served
 * nor cancelled. */
export const waitsForFire = (row: CurrentOrderRow): boolean =>
  !row.released && splitRow(row, true).some((slice) => slice.kind === "held");

/** Whether the bill has a dish neither served nor cancelled that a station makes, itself or through
 * an extra; `lines`, the bill's own, say which extras a station makes. */
export function kitchenFoodToCome(
  current: CurrentOrders | null,
  billId: string,
  lines: readonly TabLine[],
): boolean {
  if (current === null) return false;
  const made = new Set(lines.filter((line) => line.state !== null).map((line) => line.id));
  return [...current.ungrouped, ...current.groups.flatMap((group) => group.rows)].some(
    (row) =>
      row.workingOrderId === billId &&
      row.servedAt === null &&
      (row.kitchen !== null || row.extras.some((extra) => made.has(extra.lineId))),
  );
}

export function sentPanel(
  current: Pick<CurrentOrders, "groups" | "ungrouped">,
  billId: string,
  inSetMenu?: InSetMenu,
): SentPanel {
  const served: SentSlice[] = [];
  const fired: SentSlice[] = [];
  const held: SentPanel["held"] = [];
  const take = (row: CurrentOrderRow, isHeld: boolean, heldRows: SentSlice[]) => {
    if (row.workingOrderId !== billId) return;
    const free = cancelledFree(row.lineId, decimal(row.netAmount), inSetMenu);
    for (const slice of splitRow(row, isHeld)) {
      if (free && slice.kind === "cancelled_charged") continue;
      if (slice.kind === "fired") fired.push(slice);
      else if (slice.kind === "held") heldRows.push(slice);
      else served.push(slice);
    }
  };
  for (const group of [...current.groups].sort(byFiringOrder)) {
    const rows: SentSlice[] = [];
    for (const row of group.rows) take(row, group.state === "held" && !row.released, rows);
    if (rows.length > 0) held.push({ group, rows });
  }
  for (const row of current.ungrouped) take(row, false, []);
  const when = new Map(
    fired.map((slice) => [slice, time(slice.row.readyAt ?? slice.row.firedAt)] as const),
  );
  fired.sort((a, b) => {
    const aReady = a.row.readyAt !== null;
    const bReady = b.row.readyAt !== null;
    if (aReady !== bReady) return aReady ? -1 : 1;
    return when.get(a)! - when.get(b)! || a.row.lineId.localeCompare(b.row.lineId);
  });
  return { served, fired, held };
}
