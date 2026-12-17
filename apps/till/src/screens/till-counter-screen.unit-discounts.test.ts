import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import "./till-counter-screen.js";

beforeEach(() => {
  setLocale("en");
  // The page's padding reads the tokens from the document, as the till's own page does.
  applyTokens(document.documentElement);
  onTestFinished(() => document.documentElement.removeAttribute("data-wt-theme-root"));
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

const LONG = "millilitres of a prepared drink";

const burger: TillProduct = {
  id: "burger",
  productId: "burger",
  name: "Burger",
  unitPrice: "9.50",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
const juice = (unit: string): TillProduct => ({
  ...burger,
  id: "juice",
  name: "Juice",
  unit: {
    id: "juice-unit",
    staffName: unit,
    staffAbbreviation: unit,
    name: { en: unit },
    abbreviation: { en: unit },
    precision: 0,
    hardwareUnit: null,
    measure: true,
  },
});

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

/** A saved Counter order of a Juice in `unit`, or counted, and two rows of Burgers, each with a
 * discount, the last one's marked: not sent yet, or a round already sent. */
async function discounted(width: number, round: boolean, unit?: string) {
  await pageAt(width, 844);
  const ids = ["l-juice", "l-one", "l-two"];
  const store = new WorkingOrderStore();
  store.loadFrom(
    "wo-9",
    [
      unit === undefined
        ? { workingOrderLineId: "l-juice", product: burger, quantity: "1" }
        : { workingOrderLineId: "l-juice", product: juice(unit), quantity: "1" },
      { workingOrderLineId: "l-one", product: burger, quantity: "1" },
      { workingOrderLineId: "l-two", product: burger, quantity: "2" },
    ],
    undefined,
    4,
  );
  const lines = ids.map((id, at) => {
    const line = burgerLine(id, at + 1);
    return round ? line : { ...line, sentAt: null, firedAt: null };
  });
  const stored = { orderId: "wo-9", revision: 4, lines };
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    products: [burger],
    storedLines: stored,
    nutritionLines: stored,
    ...(round ? { roundNumber: 3 } : {}),
    discounts: {
      discounts: [off("l-juice", "yes"), off("l-one", "yes"), off("l-two", "cut_down")],
      nameOf: () => "Burger",
      removing: null,
      counter: true,
    },
  });
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  const settled = async () => {
    await el.updateComplete;
    await basket.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  await settled();
  const rows = () => [...basket.shadowRoot!.querySelectorAll<HTMLElement>(".draft-row")];
  const edge = basket.shadowRoot!.querySelector(".order-lines")!.getBoundingClientRect().left;
  /** Where each row's name and its discount's words start, from the order's edge. */
  const starts = () =>
    rows().map((row) => ({
      name: row.querySelector(".row-text")!.getBoundingClientRect().left - edge,
      discount:
        row
          .querySelector("till-bill-discount-row")!
          .shadowRoot!.querySelector("[data-discount-label]")!
          .getBoundingClientRect().left - edge,
    }));
  const open = async (index: number) => {
    rows()[index]!.querySelector<HTMLElement>("[data-draft-row]")!.click();
    await settled();
    expect(rows()[index]!.querySelector("[data-draft-dish-sheet]")!.hasAttribute("data-open")).toBe(
      true,
    );
  };
  return { starts, open };
}

const UNITS = [
  [390, "g"],
  [390, "ml"],
  [390, LONG],
  [700, "ml"],
  [700, LONG],
  [1280, "ml"],
  [1280, LONG],
] as const;

it.each(UNITS)(
  "at %i px starts a Counter dish's discount where its name does, closed or open, in an order with the unit %s",
  async (width, unit) => {
    const { starts, open } = await discounted(width, false, unit);
    expect(starts()).toHaveLength(3);
    for (const { name, discount } of starts()) expect.soft(discount).toBeCloseTo(name, 1);
    for (const index of [0, 1, 2]) {
      await open(index);
      const { name, discount } = starts()[index]!;
      expect.soft(discount, `row ${index} open`).toBeCloseTo(name, 1);
    }
  },
);

it.each(UNITS)(
  "at %i px starts a sent Counter dish's discount where its name does in an order with the unit %s",
  async (width, unit) => {
    const { starts } = await discounted(width, true, unit);
    expect(starts()).toHaveLength(3);
    for (const { name, discount } of starts()) expect.soft(discount).toBeCloseTo(name, 1);
  },
);

it.each([
  [390, false],
  [390, true],
  [1280, false],
  [1280, true],
])(
  "at %i px keeps a Counter dish's discount under its name in an order without a unit, sent: %s",
  async (width, round) => {
    const { starts } = await discounted(width, round);
    expect(starts()).toHaveLength(3);
    for (const { name, discount } of starts()) expect(discount).toBeCloseTo(name, 1);
  },
);
