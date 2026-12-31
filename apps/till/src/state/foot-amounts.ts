import {
  type Decimal,
  MONEY_SCALE,
  addDecimal,
  compareDecimal,
  decimal,
  subtractDecimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import { leftToPay, owing, paidInPart, settledOwes, stillOwed } from "./bill-state.js";
import { panelTotal } from "./draft-layout.js";
import type { OrderLine } from "./working-order.js";

/** The bill's unsent dishes: a colleague's draft while one is listed, since this device's copy is
 * then locked and counting both would count the same dishes twice; never the local recovery copy. */
export function unsentLines(
  draftLines: readonly OrderLine[] | null,
  otherDrafts: readonly { readonly lines: readonly OrderLine[] }[],
): readonly OrderLine[] {
  return otherDrafts.length === 0 ? (draftLines ?? []) : otherDrafts.flatMap(({ lines }) => lines);
}

/** What the bill holds before its unsent dishes: `openTotal` ({@link openBillTotal}'s answer) for
 * an open bill not paid in part or one not read yet, else what it still owes. */
export function savedBillAmount(shown: PartyBill | undefined, openTotal: Decimal): string {
  return shown === undefined || (shown.status === "open" && !paidInPart(shown))
    ? openTotal
    : stillOwed(shown);
}

/** What the bill held before its unsent dishes and before anything was paid: `openTotal` for an
 * open bill or one not read yet, else the bill's own total. */
export function savedBillTotal(shown: PartyBill | undefined, openTotal: Decimal): string {
  return shown === undefined || shown.status === "open" ? openTotal : shown.total;
}

/** What the bill's unsent dishes add: what `quotedTotal`, the box's figure for the bill with them
 * (its set menus and discounts counted), holds beyond the saved total, otherwise the dishes' own
 * prices. */
function unsentAmount(
  shown: PartyBill | undefined,
  openTotal: Decimal,
  unsent: readonly OrderLine[],
  quotedTotal: string | undefined,
): Decimal {
  if (quotedTotal === undefined) return decimal(panelTotal("0", unsent));
  return subtractDecimal(decimal(quotedTotal), decimal(savedBillTotal(shown, openTotal)));
}

/** {@link unsentAmount} at money scale. */
export function unsentAdds(
  shown: PartyBill | undefined,
  openTotal: Decimal,
  unsent: readonly OrderLine[],
  quotedTotal: string | undefined,
): string {
  return toScale(unsentAmount(shown, openTotal, unsent, quotedTotal), MONEY_SCALE);
}

/** `bills` with the bill `left` carrying `adds` as its `unsentAmount` (none at zero), so Still to
 * pay at this table counts what Pay counted on it until a bills read brings the box's figure; the
 * same list when that changes nothing. */
export function withLeftUnsent(
  bills: PartyBill[],
  left: string | undefined,
  adds: string | undefined,
): PartyBill[] {
  const bill = bills.find(({ workingOrderId }) => workingOrderId === left);
  if (bill === undefined || adds === undefined) return bills;
  const unsentAmount = compareDecimal(decimal(adds), decimal("0")) === 0 ? undefined : adds;
  if (bill.unsentAmount === unsentAmount) return bills;
  return bills.map((each) => (each === bill ? { ...bill, unsentAmount } : each));
}

/** The bill on screen as staff leave it, taken before its draft is saved: whether it held unsent
 * dishes or an edit still to save. */
export type LeftBill = { id: string | undefined; unsent: boolean };

/** {@link withLeftUnsent} for the bill `left`, and whether to read the bills again: at a table of
 * several bills, after one that held unsent dishes or an edit, or whose figure changed, since a read
 * sent before its save could otherwise land last with the figure the save replaced. */
export function afterLeaving(
  bills: PartyBill[],
  left: LeftBill | undefined,
  adds: string | undefined,
): { bills: PartyBill[]; reread: boolean } {
  if (left === undefined) return { bills, reread: false };
  const kept = withLeftUnsent(bills, left.id, adds);
  return { bills: kept, reread: kept.length > 1 && (left.unsent || kept !== bills) };
}

/** What the bill owes: everything ordered on it, sent or not, less what is already paid. Money a
 * waiting card holds is not taken off here; Pay's own amount does take it off. */
export function footPayAmount(
  shown: PartyBill | undefined,
  openTotal: Decimal,
  unsent: readonly OrderLine[],
  quotedTotal?: string,
): string {
  const saved = decimal(savedBillAmount(shown, openTotal));
  return toScale(
    addDecimal(saved, unsentAmount(shown, openTotal, unsent, quotedTotal)),
    MONEY_SCALE,
  );
}

const counted = (bill: PartyBill) =>
  (owing(bill) && !bill.leftUnpaid) || (settledOwes(bill) && !bill.deferred);

/** `owed` when above zero, else nothing: the floor counts a bill paid over its total at zero. */
function aboveZero(owed: Decimal): Decimal[] {
  return compareDecimal(owed, decimal("0")) > 0 ? [owed] : [];
}

/** What each of the table's bills leaves to pay (open, placed, or closed and left owing by a refund;
 * not left unpaid or deferred), those leaving nothing left out: the shown bill at `shownOwes`, a
 * bill not yet in `bills` included, and every other bill at its {@link leftToPay}. The shown
 * bill's unsent dishes come from `shownOwes`, since this device's copy may be newer than the
 * box's. */
function billsOwed(
  bills: readonly PartyBill[],
  shownBillId: string | undefined,
  shownOwes: string,
): Decimal[] {
  const shown = bills.find((bill) => bill.workingOrderId === shownBillId);
  const others = bills.flatMap((bill) =>
    bill === shown || !counted(bill) ? [] : aboveZero(decimal(leftToPay(bill))),
  );
  if (shown !== undefined && !counted(shown)) return others;
  return [...aboveZero(decimal(shownOwes)), ...others];
}

/** What the whole table leaves to pay, counted as {@link billsOwed} counts it. */
export function tableStillToPay(
  bills: readonly PartyBill[],
  shownBillId: string | undefined,
  shownOwes: string,
): string {
  return toScale(sumDecimals(billsOwed(bills, shownBillId, shownOwes)), MONEY_SCALE);
}

/** Still to pay shows only while more than one of the table's bills leaves something to pay, as
 * {@link billsOwed} counts them. */
export function stillToPayShows(
  bills: readonly PartyBill[],
  shownBillId: string | undefined,
  shownOwes: string,
): boolean {
  return billsOwed(bills, shownBillId, shownOwes).length > 1;
}
