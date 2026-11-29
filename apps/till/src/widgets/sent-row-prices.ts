import { decimal, shareByWeight, subtractDecimal, sumDecimals } from "@waitron/shared";
import type { SentRow } from "../state/sent-sections.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { coursePriceText } from "./set-menu-presentation.js";
import { shareAmong } from "./sent-row-unfold.js";

type CoursePrices = ReadonlyMap<string, CoursePrice> | undefined;

const coursePriceView = (price: CoursePrice) => ({
  price: coursePriceText(price),
  inMenu: price.covered && Number(price.amount) === 0,
});

function coursePrice(
  row: Pick<SentRow, "slices" | "state">,
  coursePrices: CoursePrices,
): CoursePrice | undefined {
  const lines = new Map(row.slices.map(({ row: line }) => [line.lineId, line]));
  const prices = [...lines.values()].map((line) => {
    const price = coursePrices?.get(line.lineId);
    const cancelled = decimal(line.cancelledQuantity ?? "0");
    if (price === undefined || Number(cancelled) === 0) return price;
    const active = subtractDecimal(decimal(line.quantity), cancelled);
    const [cancelledAmount, activeAmount] = shareByWeight(price.amount, [cancelled, active]);
    return {
      ...price,
      amount: row.state === "cancelled_charged" ? cancelledAmount! : activeAmount!,
    };
  });
  if (prices.some((price) => price === undefined)) return undefined;
  const covered = prices.every((price) => price!.covered);
  return { amount: sumDecimals(prices.map((price) => price!.amount)), covered };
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

/** Each unfolded dish's Courses price, its line's shared between the line's dishes as
 * `sentPortions` shares the bill's; none when the line has no Courses price. */
export function sentPortionPrices(
  row: SentRow,
  portions: readonly SentRow[],
  coursePrices: CoursePrices,
): Map<string, { price: string; inMenu: boolean }> {
  const prices = new Map<string, { price: string; inMenu: boolean }>();
  const byLine = new Map<string, SentRow[]>();
  for (const portion of portions) {
    const lineId = portion.lead.row.lineId;
    byLine.set(lineId, [...(byLine.get(lineId) ?? []), portion]);
  }
  for (const [lineId, shown] of byLine) {
    const slices = row.slices.filter((slice) => slice.row.lineId === lineId);
    const course = coursePrice({ slices, state: row.state }, coursePrices);
    if (course === undefined) continue;
    shareAmong(course.amount, shown.length).forEach((amount, index) =>
      prices.set(shown[index]!.id, coursePriceView({ amount, covered: course.covered })),
    );
  }
  return prices;
}
