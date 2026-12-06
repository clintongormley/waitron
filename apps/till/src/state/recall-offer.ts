import { compareDecimal, decimal, type PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { isStarted } from "./adjust-target.js";

/** Change… on a held dish recalls it; on a fired one it asks whether the kitchen started it. */
export type RecallStep = "recall" | "ask" | "started";

/**
 * Which step a sent row's Change… opens, or undefined where it is hidden: some of the parts the box
 * refuses to take back into New order (`refuseUnrecallable`, line-recall.ts), and a bill holding
 * money. Served dishes and a station's no-changes rule are hidden earlier by the Sent dish actions'
 * `#sentChangeLines`. A bill whose payments were all given back no longer holds money, and the box
 * allows it.
 */
export function recallOffer(
  row: { dishes: readonly TabLine[]; extras: readonly TabLine[]; held: boolean },
  bill:
    { holdsMoney?: true; discounts: readonly Pick<PendingDiscountView, "target">[] } | undefined,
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

/** The lines a held discount names; a whole-bill one names none. */
export function discountedLineIds(
  discounts: readonly Pick<PendingDiscountView, "target">[],
): Set<string> {
  return new Set(
    discounts.flatMap(({ target }) =>
      target.kind === "bill" || target.lineId === null ? [] : [target.lineId],
    ),
  );
}

export function inSetMenu(
  dishes: readonly { id: string }[],
  setMenuDishes: ReadonlyMap<string, unknown>,
): boolean {
  return dishes.some(({ id }) => setMenuDishes.has(id));
}
