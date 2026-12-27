import type { WordedAdjustment } from "@waitron/country-packs";
import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
  divideDecimal,
  optionAnswersKey,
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
import { billGross, tabLineGross } from "./adjust-target.js";
import { lineDiscountShare } from "./discounted-whole.js";
import { portionGroups } from "./portion-groups.js";
import type { BillPaying } from "./table-pay-quote.js";

const ZERO = decimal("0.00");
const above = (value: string) => compareDecimal(decimal(value), ZERO) > 0;

export function showsGuestBill(
  open: BillPaying,
  bill: Pick<PartyBill, "hasPayments" | "total"> | undefined,
): boolean {
  if (
    open.surface !== "table" ||
    open.way !== "whole" ||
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
export function pastGuestBill(open: BillPaying, partyBills: readonly PartyBill[]): BillPaying {
  if (open.guestHandedBack === true) return open;
  const bill =
    open.surface === "table"
      ? partyBills.find((row) => row.workingOrderId === open.billId)
      : undefined;
  if ((open.balance === null && bill === undefined) || showsGuestBill(open, bill)) return open;
  return { ...open, guestHandedBack: true };
}

export interface GuestBillDiscount {
  id: string;
  adjustment: WordedAdjustment;
  takes: string;
}

interface GuestBillItem extends Pick<TabLine, "unitName" | "hardwareUnit"> {
  quantity: string;
  name: string;
  price: string;
}

export interface GuestBillRow extends GuestBillItem {
  id: string;
  dishPrice: string | null;
  extras: GuestBillItem[];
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
  shownAt: string;
  languages: readonly string[];
  language: string;
  total: string | null;
  /** The bill's lines could not be read. */
  failed?: boolean;
}

export interface GuestBillView {
  venueName: string;
  table: string;
  shownAt: string;
  languages: readonly string[];
  language: string;
  rows: GuestBillRow[];
  billDiscounts: GuestBillDiscount[];
  /** Null until Pay's balance and the party bill are read at the rows' revision. */
  total: string | null;
  failed: boolean;
}

/** The language the guest's bill is shown in: the guest's pick while it is one the bill offers. */
export function guestLanguage(
  view: Pick<GuestBillView, "languages" | "language">,
  picked: string | null,
): string {
  return picked !== null && view.languages.includes(picked) ? picked : view.language;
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
  const extrasByDish = new Map<number, TabLine[]>();
  for (const line of lines) {
    if ((line.parentLineNo ?? null) === null) continue;
    const extras = extrasByDish.get(line.parentLineNo!) ?? [];
    extras.push(line);
    extrasByDish.set(line.parentLineNo!, extras);
  }
  const extrasOf = (dish: TabLine) => extrasByDish.get(dish.lineNo) ?? [];
  const discountsByDish = new Map(
    dishes.map((dish) => {
      const ids = dishAndExtraLineIds([dish.id], extrasOf(dish), []).dish;
      const on = taking.flatMap((discount) =>
        discount.target.kind === "set_menu"
          ? discount.target.lineId === dish.id
            ? [discount]
            : []
          : (lineDiscountShare(discount, ids)?.discount ?? []),
      );
      return [dish.id, on];
    }),
  );
  const discountsOn = (dish: TabLine) => discountsByDish.get(dish.id)!;
  const setMenuIds = new Set(setMenus?.setMenus.map(({ lineId }) => lineId));
  const setMenuDishIds = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
  const roleOf = (dish: TabLine) =>
    setMenuIds.has(dish.id) ? "set_menu" : setMenuDishIds.has(dish.id) ? "dish" : null;
  const counted = (line: TabLine) =>
    line.unitName == null &&
    line.unitPrecision === 0 &&
    /^[1-9]\d*$/.test(trimQuantity(line.quantity)) &&
    line.listUnitPriceGross === undefined;
  const price = (line: TabLine) => [
    toScale(decimal(line.unitPriceGross), MONEY_SCALE),
    trimQuantity(line.priceQuantity ?? "1"),
  ];
  const receiptKey = (dish: TabLine) => {
    const extras = extrasOf(dish);
    if (discountsOn(dish).length > 0 || ![dish, ...extras].every(counted)) return null;
    return JSON.stringify([
      roleOf(dish),
      dish.customerName,
      optionAnswersKey(dish.optionSnapshots),
      price(dish),
      extras.map((extra) => [
        extra.customerName,
        divideDecimal(decimal(extra.quantity), decimal(dish.quantity), 3),
        price(extra),
      ]),
    ]);
  };
  const item = (lines: TabLine[]): GuestBillItem => ({
    quantity: trimQuantity(sumDecimals(lines.map((line) => decimal(line.quantity)))),
    unitName: lines[0]!.unitName,
    hardwareUnit: lines[0]!.hardwareUnit,
    name: lines[0]!.customerName,
    price: billGross(lines),
  });
  const placed = new Set<string>();
  const rows = portionGroups(dishes, receiptKey, (dish) => dish.lineNo).flatMap((group) => {
    const first = group[0]!;
    const discounts = group.flatMap(discountsOn);
    const dish = item(group);
    const extras = extrasOf(first).map((_, i) =>
      item(group.map((portion) => extrasOf(portion)[i]!)),
    );
    const total = billGross(group.flatMap((portion) => [portion, ...extrasOf(portion)]));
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
        ...dish,
        dishPrice:
          inSetMenu &&
          !above(dish.price) &&
          first.listUnitPriceGross === undefined &&
          !discounts.some((discount) => lineDiscountShare(discount, [first.id]))
            ? null
            : dish.price,
        extras,
        price: total,
        surcharge: inSetMenu && above(tabLineGross(first)),
        discounts: discounts.map(worded),
      },
    ];
  });
  return {
    venueName: source.receiptTradingName ?? source.legalName,
    table: source.table,
    shownAt: source.shownAt,
    languages: source.languages,
    language: source.language,
    rows,
    billDiscounts: taking.filter(({ id }) => !placed.has(id)).map(worded),
    total: source.total,
    failed: source.failed === true,
  };
}

/** What the app last read of a bill's lines: the bill they belong to, its receipt's trading name and
 * whether it was paid by then, or that the read failed. */
export interface GuestBillLinesRead {
  billId: string;
  receiptTradingName: string | null;
  failed?: true;
  settled?: true;
}

export interface GuestBillFacts {
  read: GuestBillLinesRead | null;
  /** The lines of {@link read}'s bill, read at {@link revision}. */
  lines: readonly TabLine[];
  revision: number;
  legalName: string;
  table: string;
  languages: readonly string[];
  language: string;
}

/** What one guest's share of the bill shows around it: the venue, the table and the whole bill's
 * total, in the guest's languages, with none of the bill's lines. */
export function guestShareView(facts: GuestBillFacts, balance: BillBalance | null): GuestBillView {
  const { read } = facts;
  const ofBill = balance === null || read?.billId === balance.workingOrderId;
  return {
    venueName: (ofBill ? read?.receiptTradingName : null) ?? facts.legalName,
    table: facts.table,
    shownAt: "",
    languages: facts.languages,
    language: facts.language,
    rows: [],
    billDiscounts: [],
    total: balance?.total ?? null,
    failed: false,
  };
}

export type GuestBillParty = Pick<
  PartyBill,
  "hasPayments" | "total" | "discounts" | "setMenus" | "revision"
>;

/** The guest's bill for an open Pay, or null where it does not show. The rows are the open bill's
 * lines; the discounts show only while the party bill was read at the lines' revision, and the total
 * only while Pay's balance was too. The total is Pay's balance, what Pay charges, not the party
 * bill's: that one sums each row's stored total, and a dish's bound portions with weighed extras can
 * round a cent apart. The time is taken when a Pay first shows the guest's bill, and the view is
 * kept while its inputs are. */
export function guestBills(
  now: () => string = () => new Date().toISOString(),
): (
  open: BillPaying,
  bill: GuestBillParty | undefined,
  facts: GuestBillFacts,
) => GuestBillView | null {
  let shown: { payId: number; at: string } | undefined;
  let last: { inputs: unknown[]; view: GuestBillView } | undefined;
  return (open, bill, facts) => {
    if (!showsGuestBill(open, bill)) return null;
    if (shown?.payId !== open.id) shown = { payId: open.id, at: now() };
    const inputs = [
      shown,
      open.billId,
      open.balance,
      bill,
      facts.read,
      facts.lines,
      facts.revision,
      facts.legalName,
      facts.table,
      facts.languages,
      facts.language,
    ];
    if (last?.inputs.every((input, at) => input === inputs[at])) return last.view;
    const read = facts.read?.billId === open.billId ? facts.read : null;
    const lines = read === null || read.failed === true ? [] : facts.lines;
    const paired = lines.length > 0 && bill !== undefined && bill.revision === facts.revision;
    const view = guestBillView({
      lines,
      discounts: paired ? bill.discounts : [],
      setMenus: bill?.setMenus,
      receiptTradingName: read?.receiptTradingName ?? null,
      legalName: facts.legalName,
      table: facts.table,
      shownAt: shown.at,
      languages: facts.languages,
      language: facts.language,
      total: paired && open.balance?.revision === facts.revision ? open.balance.total : null,
      failed: read?.failed === true,
    });
    last = { inputs, view };
    return view;
  };
}
