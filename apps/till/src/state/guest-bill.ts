import type { WordedAdjustment } from "@waitron/country-packs";
import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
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
import { apartInSetMenus, portionGroups, tabLinePortionKey } from "./portion-groups.js";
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
  const guestKey = apartInSetMenus(setMenus, (dish) => {
    if (extrasOf(dish).length > 0 || discountsOn(dish).length > 0) return null;
    const key = tabLinePortionKey(dish, lines);
    return key === null ? null : JSON.stringify((JSON.parse(key) as unknown[])[0]);
  });
  const placed = new Set<string>();
  const rows = portionGroups(dishes, guestKey, (dish) => dish.lineNo).map((group) => {
    const first = group[0]!;
    const discounts = group.flatMap(discountsOn);
    for (const { id } of discounts) placed.add(id);
    const priced = group.flatMap((dish) => [dish, ...extrasOf(dish)]);
    return {
      id: first.id,
      quantity: trimQuantity(sumDecimals(group.map((dish) => decimal(dish.quantity)))),
      name: first.customerName,
      price: toScale(sumDecimals(priced.map(tabLineGross)), MONEY_SCALE),
      discounts: discounts.map(worded),
    };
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
