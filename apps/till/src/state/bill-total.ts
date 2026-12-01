import { type Decimal, addDecimal, decimal, subtractDecimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";

/**
 * What an open bill's guest owes before any payment: the box's `total`, which takes the bill's
 * held discounts off, when that bill was read at the same revision as the lines; otherwise the
 * lines' own sum, since the lines and the bills are separate reads and either can be the newer.
 */
export function openBillTotal(
  linesSum: Decimal,
  shown: Pick<PartyBill, "status" | "total" | "revision"> | undefined,
  linesRevision: number,
): Decimal {
  return shown?.status === "open" && shown.revision === linesRevision
    ? decimal(shown.total)
    : linesSum;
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
  basket: { persisted: boolean; dirty: boolean; revision: number },
): Decimal {
  return box !== undefined && basket.persisted && !basket.dirty && box.revision === basket.revision
    ? decimal(box.total)
    : linesSum;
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
