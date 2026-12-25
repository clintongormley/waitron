import type { BillSetMenuState, Decimal } from "@waitron/shared";
import { decimal, shareByWeight, subtractDecimal } from "@waitron/shared";
import { html, type TemplateResult } from "lit";
import type { TabLine } from "../api/kitchen-api.js";
import { cancelledFree } from "../state/sent-panel.js";
import { shareAmong } from "../state/sent-portions.js";
import { type SentRow, push } from "../state/sent-sections.js";
import { together, type CoursePrice, type TableSetMenuBill } from "../state/table-set-menu-bill.js";
import { coursePriceText } from "./set-menu-presentation.js";

type CoursePrices = ReadonlyMap<string, CoursePrice> | undefined;

const coursePriceView = (price: CoursePrice) => ({
  price: coursePriceText(price),
  inMenu: price.covered && Number(price.amount) === 0,
});

function knownPrices(prices: readonly (CoursePrice | undefined)[]): CoursePrice | undefined {
  return prices.every((price) => price !== undefined) ? together(prices) : undefined;
}

function coursePrice(
  row: Pick<SentRow, "slices" | "state">,
  coursePrices: CoursePrices,
): CoursePrice | undefined {
  const lines = new Map(row.slices.map(({ row: line }) => [line.lineId, line]));
  const prices = [...lines.values()].map((line) => {
    const price = coursePrices?.get(line.lineId);
    if (price === undefined) return undefined;
    const cancelled = decimal(line.cancelledQuantity ?? "0");
    const active = subtractDecimal(decimal(line.quantity), cancelled);
    const [cancelledAmount, activeAmount] =
      Number(cancelled) === 0
        ? [decimal("0"), price.amount]
        : shareByWeight(price.amount, [cancelled, active]);
    if (row.state === "cancelled_charged") return { ...price, amount: cancelledAmount! };
    const served = decimal(line.servedQuantity);
    const left = subtractDecimal(active, served);
    if (Number(served) <= 0 || Number(left) <= 0) return { ...price, amount: activeAmount! };
    const [servedAmount, leftAmount] = shareByWeight(activeAmount!, [served, left]);
    return { ...price, amount: row.state === "served" ? servedAmount! : leftAmount! };
  });
  return knownPrices(prices);
}

/** A sent row's price: its Courses price where every line it holds has one, else the bill's. */
export function sentRowPrice(
  row: SentRow,
  coursePrices: CoursePrices,
  money: (value: string) => string,
): { price: string; inMenu: boolean } {
  const course = coursePrice(row, coursePrices);
  return course === undefined
    ? { price: money(row.amount), inMenu: false }
    : coursePriceView(course);
}

/** Each unfolded dish's price: where its row has a Courses price, its line's shared between the
 * line's dishes as `sentPortions` shares the bill's; otherwise the bill's share `sentPortions`
 * gave it, as the row shows the bill's. */
export function sentPortionPrices(
  row: SentRow,
  portions: readonly SentRow[],
  coursePrices: CoursePrices,
  money: (value: string) => string,
): Map<string, { price: string; inMenu: boolean }> {
  const prices = new Map<string, { price: string; inMenu: boolean }>();
  if (coursePrice(row, coursePrices) === undefined) {
    for (const portion of portions)
      prices.set(portion.id, { price: money(portion.amount), inMenu: false });
    return prices;
  }
  const byLine = new Map<string, SentRow[]>();
  for (const portion of portions) push(byLine, portion.lead.row.lineId, portion);
  for (const [lineId, shown] of byLine) {
    const slices = row.slices.filter((slice) => slice.row.lineId === lineId);
    const course = coursePrice({ slices, state: row.state }, coursePrices)!;
    shareAmong(course.amount, shown.length).forEach((amount, index) =>
      prices.set(shown[index]!.id, coursePriceView({ ...course, amount })),
    );
  }
  return prices;
}

export function sentFallbackRows<T extends { members: readonly TabLine[]; each: Decimal }>(
  groups: readonly T[],
  display: Pick<TableSetMenuBill, "menus" | "sent"> | undefined,
  setMenus: BillSetMenuState | undefined,
): (T & { left: Decimal; price?: TemplateResult; unsent: boolean })[] {
  const known = Boolean(display?.menus.length);
  const charges = new Set(known ? setMenus?.setMenus.map(({ lineId }) => lineId) : []);
  const inSetMenu = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
  const leftOf = ({ id, quantity, cancelledQuantity = "0" }: TabLine, charge: Decimal) =>
    cancelledFree(id, charge, inSetMenu)
      ? subtractDecimal(decimal(quantity), decimal(cancelledQuantity))
      : decimal(quantity);
  return groups
    .filter(({ members }) => !members.some(({ id }) => charges.has(id)))
    .map((group) => ({
      ...group,
      // A set menu's dish can share its group with an identical one outside the menu.
      members: group.members.filter((dish) => Number(leftOf(dish, group.each)) > 0),
    }))
    .filter(({ members }) => members.length > 0)
    .map((group) => {
      const course = known
        ? knownPrices(group.members.map(({ id }) => display!.sent.get(id)))
        : null;
      const view = course && coursePriceView(course);
      return {
        ...group,
        left: leftOf(group.members[0]!, group.each),
        ...(view && { price: html`<span ?data-in-menu=${view.inMenu}>${view.price}</span>` }),
        unsent: group.members.some(
          (line) => line.groupId === null && line.sentAt === null && line.state === null,
        ),
      };
    });
}
