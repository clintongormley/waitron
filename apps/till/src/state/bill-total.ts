import { type Decimal, addDecimal, decimal, subtractDecimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { WorkingOrderStore } from "./working-order.js";

/**
 * What an open bill's guest owes before any payment: the box's `total`, which takes the bill's
 * held discounts off; for any other bill, or none, the lines' own sum.
 */
export function openBillTotal(
  linesSum: Decimal,
  shown: Pick<PartyBill, "status" | "total"> | undefined,
): Decimal {
  return shown?.status === "open" ? decimal(shown.total) : linesSum;
}

type CounterBasket = Pick<WorkingOrderStore, "persisted" | "dirty" | "revision">;

const boxTotalHolds = (box: { revision: number } | undefined, basket: CounterBasket) =>
  box !== undefined && basket.persisted && !basket.dirty && box.revision === basket.revision;

/** Whether only the box can say what the counter order in `basket` comes to, and has not since it
 * last changed: it holds discounts, which the box works out from the lines as saved. */
export function discountedTotalOut(
  basket: CounterBasket & { boxTotal: { revision: number } | undefined },
  discounts: readonly unknown[] = [],
): boolean {
  return discounts.length > 0 && !boxTotalHolds(basket.boxTotal, basket);
}

/**
 * What a saved counter order comes to before any payment: the box's `total`, which takes the
 * order's held discounts off, while the basket still holds the order exactly as the box answered it
 * (saved, unedited, and at the revision that answer holds for; see
 * `WorkingOrderStore.markChoiceSaved`); otherwise the lines' own sum.
 */
export function savedOrderTotal(
  linesSum: Decimal,
  box: { total: string; revision: number } | undefined,
  basket: CounterBasket,
): Decimal {
  return box !== undefined && boxTotalHolds(box, basket) ? decimal(box.total) : linesSum;
}

/**
 * What the box would total a saved counter order at if the basket were saved now: the box's
 * `total`, read at the basket's revision, moved by what the lines' sum has moved since they last
 * matched the box's copy (`savedSum`), so the held discounts take off what they took at that read;
 * otherwise the lines' own sum. This leaves out what an edit does to a held discount: removing a
 * dish ends the discount held on it; the box works out a held percentage, and a fixed amount cut
 * down to what it was given on, from the lines as they are, a percentage following its dish to a
 * new variant; and a fixed amount on a dish whose price changes waits for staff's answer. The
 * box's own refusal of a save over the limit covers what this misses (`boxOverLimitRefusal`).
 */
export function editedOrderTotal(
  linesSum: Decimal,
  box: { total: string; revision: number } | undefined,
  basket: { persisted: boolean; revision: number; savedSum: Decimal | undefined },
): Decimal {
  return box !== undefined &&
    basket.persisted &&
    basket.savedSum !== undefined &&
    box.revision === basket.revision
    ? addDecimal(decimal(box.total), subtractDecimal(linesSum, basket.savedSum))
    : linesSum;
}
