import { compareDecimal, decimal, type PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { isStarted } from "./adjust-target.js";

/** Change… on a held dish recalls it; on a fired one it asks whether the kitchen started it. */
export type RecallStep = "recall" | "ask" | "started";

/**
 * Which step a sent row's Change… opens, or undefined where it is hidden: some of the parts the box
 * refuses to take back into New order (`refuseUnrecallable`, line-recall.ts), and a bill holding
 * money. `#sentChangeLines` in `till-table-order-sent-dishes.ts` checks served dishes and station
 * rules first. A bill whose payments were all given back no longer holds money, and the box
 * allows it.
 */
export function recallOffer(
  row: { dishes: readonly TabLine[]; extras: readonly TabLine[]; held: boolean },
  bill:
    | { holdsMoney?: true; discounts: readonly Pick<PendingDiscountView, "lines" | "target">[] }
    | undefined,
  setMenuDishes: ReadonlyMap<string, unknown>,
): RecallStep | undefined {
  const parts = [...row.dishes, ...row.extras];
  const discounted = discountedLineIds(bill?.discounts ?? []);
  const zero = decimal("0");
  if (
    bill?.holdsMoney === true ||
    inSetMenu(row.dishes, setMenuDishes) ||
    parts.some(
      (part) =>
        part.custom === true ||
        part.listUnitPriceGross !== undefined ||
        discounted.has(part.id) ||
        compareDecimal(decimal(part.cancelledQuantity ?? "0"), zero) > 0,
    )
  )
    return undefined;
  if (parts.some(isStarted)) return "started";
  return row.held ? "recall" : "ask";
}

/** The lines held discounts sit on: every line a given-together discount's rows sit on, and a
 * set-menu discount's set-menu line; a whole-bill one names none. */
export function discountedLineIds(
  discounts: readonly Pick<PendingDiscountView, "lines" | "target">[],
): Set<string> {
  return new Set(
    discounts.flatMap(({ lines, target }) => {
      const lineIds = lines.map(({ lineId }) => lineId);
      return target.kind === "bill" || target.lineId === null
        ? lineIds
        : [...lineIds, target.lineId];
    }),
  );
}

export function inSetMenu(
  dishes: readonly { id: string }[],
  setMenuDishes: ReadonlyMap<string, unknown>,
): boolean {
  return dishes.some(({ id }) => setMenuDishes.has(id));
}
