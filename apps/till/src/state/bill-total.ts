import { type Decimal, decimal } from "@waitron/shared";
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
