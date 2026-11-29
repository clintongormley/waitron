import {
  type Decimal,
  MONEY_SCALE,
  addDecimal,
  compareDecimal,
  decimal,
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import { owing, paidInPart, stillOwed } from "./bill-state.js";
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

/** What the bill's unsent dishes add: what `setMenuTotal`, the set-menu bill's whole figure when
 * one is drawn, holds beyond the saved total, otherwise the dishes' own prices. */
function unsentAmount(
  shown: PartyBill | undefined,
  openTotal: Decimal,
  unsent: readonly OrderLine[],
  setMenuTotal: string | undefined,
): Decimal {
  if (setMenuTotal === undefined) return decimal(panelTotal("0", unsent));
  return subtractDecimal(decimal(setMenuTotal), decimal(savedBillTotal(shown, openTotal)));
}

/** Pay's amount: everything ordered on the bill, sent or not, less what is already paid. */
export function footPayAmount(
  shown: PartyBill | undefined,
  openTotal: Decimal,
  unsent: readonly OrderLine[],
  setMenuTotal?: string,
): string {
  const saved = decimal(savedBillAmount(shown, openTotal));
  return toScale(
    addDecimal(saved, unsentAmount(shown, openTotal, unsent, setMenuTotal)),
    MONEY_SCALE,
  );
}

/** What the whole table still owes, the shown bill's unsent dishes included as Pay counts them. */
export function tableStillToPay(
  party: { readonly outstanding: string },
  shown: PartyBill | undefined,
  openTotal: Decimal,
  unsent: readonly OrderLine[],
  setMenuTotal?: string,
): string {
  const unsentPart = unsentAmount(shown, openTotal, unsent, setMenuTotal);
  return toScale(addDecimal(decimal(party.outstanding), unsentPart), MONEY_SCALE);
}

/** Still to pay shows only while more than one of the table's bills owes money; the shown bill
 * owes `shownOwes` (Pay's amount), a bill not yet in `bills` included. */
export function stillToPayShows(
  bills: readonly PartyBill[],
  shownBillId: string | undefined,
  shownOwes: string,
): boolean {
  const zero = decimal("0");
  const others = bills.filter(
    (bill) =>
      bill.workingOrderId !== shownBillId &&
      owing(bill) &&
      !bill.leftUnpaid &&
      compareDecimal(decimal(stillOwed(bill)), zero) > 0,
  ).length;
  return others + (compareDecimal(decimal(shownOwes), zero) > 0 ? 1 : 0) > 1;
}
