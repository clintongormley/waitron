import {
  decimal,
  shareByWeight,
  subtractDecimal,
  sumDecimals,
  type BillSetMenuState,
} from "@waitron/shared";
import { html, type TemplateResult } from "lit";
import type { TabLine } from "../api/kitchen-api.js";
import { shareAmong } from "../state/sent-portions.js";
import { type SentRow, push } from "../state/sent-sections.js";
import type { CoursePrice, TableSetMenuBill } from "../state/table-set-menu-bill.js";
import { coursePriceText } from "./set-menu-presentation.js";

type CoursePrices = ReadonlyMap<string, CoursePrice> | undefined;

const coursePriceView = (price: CoursePrice) => ({
  price: coursePriceText(price),
  inMenu: price.covered && Number(price.amount) === 0,
});

function together(prices: readonly (CoursePrice | undefined)[]): CoursePrice | undefined {
  if (prices.some((price) => price === undefined)) return undefined;
  const covered = prices.every((price) => price!.covered);
  return { amount: sumDecimals(prices.map((price) => price!.amount)), covered };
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
  return together(prices);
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
      prices.set(shown[index]!.id, coursePriceView({ amount, covered: course.covered })),
    );
  }
  return prices;
}

/** The read-only Sent list's rows. On a bill whose set menus are known, the set menus' own rows are
 * left to the Bill view and `price` is a dish's Courses price, which holds its extras'. */
export function sentFallbackRows<T extends { members: readonly TabLine[] }>(
  groups: readonly T[],
  display: Pick<TableSetMenuBill, "menus" | "sent"> | undefined,
  setMenus: BillSetMenuState | undefined,
): (T & { price?: TemplateResult; unsent: boolean })[] {
  const known = Boolean(display?.menus.length);
  const charges = new Set(known ? setMenus?.setMenus.map(({ lineId }) => lineId) : []);
  return groups
    .filter(({ members }) => !members.some(({ id }) => charges.has(id)))
    .map((group) => {
      const course = known ? together(group.members.map(({ id }) => display!.sent.get(id))) : null;
      const view = course && coursePriceView(course);
      return {
        ...group,
        ...(view && { price: html`<span ?data-in-menu=${view.inMenu}>${view.price}</span>` }),
        unsent: group.members.some(
          (line) => line.groupId === null && line.sentAt === null && line.state === null,
        ),
      };
    });
}
