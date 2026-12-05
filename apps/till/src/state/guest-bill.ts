import type { WordedAdjustment } from "@waitron/country-packs";
import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
  divideDecimal,
  sumDecimals,
  toScale,
  type BillSetMenuState,
  type PendingDiscountView,
} from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { dishAndExtraLineIds } from "../widgets/bill-discount-row.js";
import { trimQuantity } from "../widgets/dish-format.js";
import { tabLineGross } from "./adjust-target.js";
import { portionGroups } from "./portion-groups.js";
import type { BillPaying } from "./table-pay-quote.js";

const ZERO = decimal("0.00");
const above = (value: string) => compareDecimal(decimal(value), ZERO) > 0;

export function showsGuestBill(
  open: BillPaying,
  tipsEnabled: boolean,
  bill: Pick<PartyBill, "hasPayments" | "total"> | undefined,
): boolean {
  if (
    !tipsEnabled ||
    open.surface !== "table" ||
    open.way !== "whole" ||
    open.printed === true ||
    open.taken !== null ||
    open.refusal !== null ||
    open.guestHandedBack === true
  )
    return false;
  const { balance } = open;
  if (balance !== null)
    return !above(balance.received) && !above(balance.reserved) && above(balance.total);
  return bill !== undefined && !bill.hasPayments && above(bill.total);
}

/** The guest's bill is only ever Pay's first view: once the open Pay shows anything else, with the
 * bill's money known, it is marked handed back so the guest's bill never covers it again. */
export function pastGuestBill(
  open: BillPaying,
  tipsEnabled: boolean,
  partyBills: readonly PartyBill[],
): BillPaying {
  if (open.guestHandedBack === true) return open;
  const bill =
    open.surface === "table"
      ? partyBills.find((row) => row.workingOrderId === open.billId)
      : undefined;
  if ((open.balance === null && bill === undefined) || showsGuestBill(open, tipsEnabled, bill))
    return open;
  return { ...open, guestHandedBack: true };
}

export interface GuestBillDiscount {
  id: string;
  adjustment: WordedAdjustment;
  takes: string;
}

export interface GuestBillRow {
  id: string;
  quantity: string;
  name: string;
  price: string;
  /** A set menu's dish costing more than the set menu covers, whose price prints with a plus. */
  surcharge: boolean;
  discounts: GuestBillDiscount[];
}

export interface GuestBillSource {
  lines: readonly TabLine[];
  discounts: readonly PendingDiscountView[];
  setMenus?: BillSetMenuState;
  receiptTradingName: string | null;
  legalName: string;
  table: string;
  openedAt: string;
  languages: readonly string[];
  language: string;
  balance: BillBalance | null;
}

export interface GuestBillView {
  venueName: string;
  table: string;
  openedAt: string;
  languages: readonly string[];
  language: string;
  rows: GuestBillRow[];
  billDiscounts: GuestBillDiscount[];
  /** The box's total; null until its balance is read. */
  total: string | null;
}

function worded(discount: PendingDiscountView): GuestBillDiscount {
  const adjustment: WordedAdjustment =
    discount.action === "comp"
      ? { kind: "comp" }
      : discount.percentBp === null
        ? { kind: "discount" }
        : { kind: "discount", percentBp: discount.percentBp };
  return { id: discount.id, adjustment, takes: discount.takes };
}

export function guestBillView(source: GuestBillSource): GuestBillView {
  const { lines, setMenus } = source;
  const taking = source.discounts.filter((discount) => above(discount.takes));
  const dishes = lines.filter((line) => (line.parentLineNo ?? null) === null);
  const extrasOf = (dish: TabLine) => lines.filter((line) => line.parentLineNo === dish.lineNo);
  const discountsOn = (dish: TabLine) => {
    const ids = dishAndExtraLineIds([dish.id], extrasOf(dish), []).dish;
    return taking.filter(
      ({ target }) =>
        (target.kind === "line" && ids.includes(target.lineId)) ||
        (target.kind === "set_menu" && target.lineId === dish.id),
    );
  };
  const roleOf = (dish: TabLine) =>
    setMenus?.setMenus.some(({ lineId }) => lineId === dish.id)
      ? "set_menu"
      : setMenus?.dishes.some(({ lineId }) => lineId === dish.id)
        ? "dish"
        : null;
  const counted = (line: TabLine) =>
    line.unitPrecision === 0 &&
    /^[1-9]\d*$/.test(trimQuantity(line.quantity)) &&
    line.listUnitPriceGross === undefined;
  const price = (line: TabLine) => toScale(decimal(line.unitPriceGross), MONEY_SCALE);
  const receiptKey = (dish: TabLine) => {
    const extras = extrasOf(dish);
    if (discountsOn(dish).length > 0 || ![dish, ...extras].every(counted)) return null;
    return JSON.stringify([
      roleOf(dish),
      dish.customerName,
      (dish.optionSnapshots ?? []).map((answer) => JSON.stringify(answer)).sort(),
      price(dish),
      extras.map((extra) => [
        extra.customerName,
        divideDecimal(decimal(extra.quantity), decimal(dish.quantity), 3),
        price(extra),
      ]),
    ]);
  };
  const placed = new Set<string>();
  const rows = portionGroups(dishes, receiptKey, (dish) => dish.lineNo).flatMap((group) => {
    const first = group[0]!;
    const discounts = group.flatMap(discountsOn);
    const priced = group.flatMap((dish) => [dish, ...extrasOf(dish)]);
    const total = toScale(sumDecimals(priced.map(tabLineGross)), MONEY_SCALE);
    const inSetMenu = roleOf(first) === "dish";
    if (
      inSetMenu &&
      !above(total) &&
      first.listUnitPriceGross === undefined &&
      discounts.length === 0
    )
      return [];
    for (const { id } of discounts) placed.add(id);
    return [
      {
        id: first.id,
        quantity: trimQuantity(sumDecimals(group.map((dish) => decimal(dish.quantity)))),
        name: first.customerName,
        price: total,
        surcharge: inSetMenu && above(tabLineGross(first)),
        discounts: discounts.map(worded),
      },
    ];
  });
  return {
    venueName: source.receiptTradingName ?? source.legalName,
    table: source.table,
    openedAt: source.openedAt,
    languages: source.languages,
    language: source.language,
    rows,
    billDiscounts: taking.filter(({ id }) => !placed.has(id)).map(worded),
    total: source.balance?.total ?? null,
  };
}

/** The guest's bill for an open Pay, or null where it does not show. */
export function guestBillOf(
  open: BillPaying,
  tipsEnabled: boolean,
  bill: Pick<PartyBill, "hasPayments" | "total" | "discounts" | "setMenus"> | undefined,
  facts: Omit<GuestBillSource, "discounts" | "setMenus" | "balance">,
): GuestBillView | null {
  if (!showsGuestBill(open, tipsEnabled, bill)) return null;
  return guestBillView({
    ...facts,
    discounts: bill?.discounts ?? [],
    setMenus: bill?.setMenus,
    balance: open.balance,
  });
}
