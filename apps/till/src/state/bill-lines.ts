import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { GuestBillLinesRead } from "./guest-bill.js";

interface LinesShown {
  loading: boolean;
  lines: readonly TabLine[];
  revision: number;
  /** The read `lines` came from; undefined only in tests that mount the screen alone. */
  linesRead?: Pick<GuestBillLinesRead, "billId" | "failed" | "settled"> | null;
}

/** A bill and the lines its set menus are drawn from; `null` lines are unknown, not none. */
export interface SavedSetMenuBill {
  bill: PartyBill;
  lines: readonly TabLine[] | null;
}

/** Whether the lines shown are `bill`'s own, from a read that did not fail; true with no
 * `linesRead`. */
export function linesOf(bill: PartyBill, { linesRead }: Pick<LinesShown, "linesRead">): boolean {
  if (linesRead === undefined) return true;
  return linesRead?.billId === bill.workingOrderId && linesRead.failed !== true;
}

/** Whether the lines shown are `bill`'s own, read at its revision. */
export function linesCurrent(bill: PartyBill | undefined, shown: LinesShown): boolean {
  return bill !== undefined && bill.revision === shown.revision && linesOf(bill, shown);
}

/** The bill on screen paired with its lines; the last pair stays while the two reads are at
 * different revisions. After a failed read the last lines stay only at the bill's own revision, as a
 * newer bill can hold dishes they lack. */
export function savedSetMenuBill(
  last: SavedSetMenuBill | undefined,
  bill: PartyBill | undefined,
  shown: LinesShown,
): SavedSetMenuBill | undefined {
  if (bill === undefined || shown.loading) return undefined;
  if (linesCurrent(bill, shown)) return { bill, lines: shown.lines };
  if (linesOf(bill, shown)) return last;
  const lines = last?.bill.revision === bill.revision ? last.lines : null;
  if (bill.revision === shown.revision) return { bill, lines };
  return last && { bill: last.bill, lines };
}
