import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { PendingDiscountView } from "@waitron/shared";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, partyBillOf, resetPage } from "../widgets/test-helpers.js";
import {
  current,
  currentGroup,
  now,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { mount, resized, showView } from "./till-table-order-screen.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

const LONG = "millilitres of a prepared drink";

const off = (lineId: string, holds: PendingDiscountView["holds"]): PendingDiscountView => ({
  id: `d-${lineId}`,
  lines: [{ lineId, takes: "1.00" }],
  target: { kind: "line", lineId },
  action: "discount_amount",
  percentBp: null,
  amount: "1.00",
  takes: "1.00",
  holds,
  origin: "given",
  reasonName: "Regular",
});

/** A sent dish in `unit`, or counted, and two counted ones, each with a discount, the last one's
 * marked. */
async function discounted(width: number, unit?: string) {
  await page.viewport(width, 1800);
  const { el } = await mount({
    bills: [
      partyBillOf("v1", "wo-4", 1, {
        discounts: [off("l-juice", "yes"), off("l-burger", "yes"), off("l-flan", "cut_down")],
      }),
    ],
    groups: [orderGroup("g1", 1, "fired")],
    currentOrders: current({
      groups: [
        currentGroup("g1", 1, "fired", [
          unit === undefined
            ? row("l-juice", "Juice", "1.000")
            : row("l-juice", "Juice", "250.000", {
                countsWholePortions: false,
                unitName: { en: unit },
              }),
          row("l-burger", "Burger", "1.000", { lineNo: 2 }),
          row("l-flan", "Flan", "1.000", { lineNo: 3 }),
        ]),
      ],
      ungrouped: [],
      reminder: null,
    }),
    now,
  });
  el.style.width = `${width}px`;
  await resized(el);
  if (width < 1280) await showView(el, "order");
  const sent = el.shadowRoot!.querySelector("till-sent-orders")!;
  const item = (lineId: string) =>
    sent.shadowRoot!.querySelector<HTMLElement>(`li[data-fired-line="${lineId}"]`)!;
  /** Where the row's name and its discount's words start, from inside the row's border. */
  const starts = (lineId: string) => {
    const li = item(lineId);
    const inside = li.getBoundingClientRect().left + li.clientLeft;
    const words = li
      .querySelector("till-bill-discount-row")!
      .shadowRoot!.querySelector("[data-discount-label]")!;
    return {
      name: li.querySelector(".row-text")!.getBoundingClientRect().left - inside,
      discount: words.getBoundingClientRect().left - inside,
    };
  };
  const open = async (lineId: string) => {
    item(lineId).querySelector<HTMLElement>("[data-sent-row]")!.click();
    await sent.updateComplete;
    expect(item(lineId).hasAttribute("data-open")).toBe(true);
  };
  return { starts, open };
}

const DISHES = ["l-juice", "l-burger", "l-flan"];

it.each([
  [390, "ml"],
  [390, "g"],
  [390, LONG],
  [1280, "ml"],
  [1280, LONG],
])(
  "at %i px starts a sent dish's discount where its name does, closed or open, in an order with the unit %s",
  async (width, unit) => {
    const { starts, open } = await discounted(width, unit);
    const closed = DISHES.map(starts);
    expect(closed[0]!.name).toBe(36);
    for (const { name, discount } of closed) {
      expect.soft(name).toBeCloseTo(closed[0]!.name, 1);
      expect.soft(discount).toBeCloseTo(name, 1);
    }
    for (const dish of DISHES) {
      await open(dish);
      const { name, discount } = starts(dish);
      expect.soft(discount, `${dish} open`).toBeCloseTo(name, 1);
    }
  },
);

it.each([390, 1280])(
  "at %i px keeps a sent dish's discount under its name, closed or open, in an order without a unit",
  async (width) => {
    const { starts, open } = await discounted(width);
    for (const dish of DISHES) expect(starts(dish)).toEqual({ name: 36, discount: 36 });
    for (const dish of DISHES) {
      await open(dish);
      expect(starts(dish), `${dish} open`).toEqual({ name: 36, discount: 36 });
    }
  },
);
