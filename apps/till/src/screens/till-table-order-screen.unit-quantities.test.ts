import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { expandSentCourse } from "../../test/open-sent-row.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { cleanupWidgets, linesOf } from "../widgets/test-helpers.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import { baskets, q } from "./till-table-order-screen.drag.test-helpers.js";
import { beer, flan, mount, resized, showView } from "./till-table-order-screen.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const drink = "Freshly squeezed orange and passion fruit juice";
const LONG = "millilitres of a prepared drink";
const DIGITS = "123456789";

function sentWith(unit: string | undefined): CurrentOrders {
  const orders = current();
  if (unit === undefined) return orders;
  const [first, ...rest] = orders.groups;
  const [dish, ...others] = first!.rows;
  return {
    ...orders,
    groups: [
      {
        ...first!,
        rows: [
          { ...dish!, name: drink, countsWholePortions: false, unitName: { en: unit } },
          ...others,
        ],
      },
      ...rest,
    ],
  };
}

const measured = (unit: string): TillProduct => ({
  ...flan,
  id: "juice",
  name: drink,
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

const rowOpen = (el: TillTableOrderScreen, index: number) =>
  [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")]
    .find((basket) => basket.lineIndexes?.includes(index))!
    .shadowRoot!.querySelector(`[data-draft-row="${index}"]`)!;

async function nameStarts(width: number, sentUnit?: string, newUnit?: string, quantity = "250") {
  await page.viewport(width, 1800);
  const draft = new DraftStore();
  const place = { kind: "new", slot: 1 } as const;
  draft.loadFrom("draft", [
    { product: flan, quantity: "1", place },
    ...(newUnit === undefined
      ? []
      : [{ product: measured(newUnit), quantity, place: { kind: "new", slot: 2 } as const }]),
  ]);
  const { el } = await mount({
    draftStore: draft,
    currentOrders: sentWith(sentUnit),
    groups,
    now,
  });
  el.style.width = `${width}px`;
  await resized(el);
  await baskets(el);
  if (width < 1280) await showView(el, "order");
  const sentRoot = q(el, "till-sent-orders").shadowRoot!;
  for (const heading of sentRoot.querySelectorAll("wt-course-heading"))
    await expandSentCourse(heading);
  const starts = (root: ShadowRoot) =>
    [...root.querySelectorAll(".row-text")].map(
      (name) =>
        name.getBoundingClientRect().left - name.parentElement!.getBoundingClientRect().left,
    );
  return {
    el,
    sent: starts(sentRoot),
    fresh: [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].flatMap((basket) =>
      starts(basket.shadowRoot!),
    ),
  };
}

it.each(["sent", "draft"])(
  "keeps the %s amount with the last word when the name wraps",
  async (kind) => {
    const { el } = await nameStarts(390, "ml", "ml");
    const row =
      kind === "sent"
        ? q(el, "till-sent-orders").shadowRoot!.querySelector('[data-fired-line="l-croq"]')!
        : rowOpen(el, 1);
    const name = row.querySelector(".row-name")!;
    const amount = kind === "sent" ? "2 ml" : "250 ml";
    expect(name.textContent!.replaceAll("\u00a0", " ").trim()).toBe(`${drink} ${amount}`);
    const range = document.createRange();
    range.selectNodeContents(name);
    expect(linesOf(range)).toBeGreaterThan(1);
    const words = document.createTreeWalker(name, NodeFilter.SHOW_TEXT).nextNode()!;
    range.setStart(words, drink.lastIndexOf("juice"));
    expect(linesOf(range)).toBe(1);
    expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
      row.querySelector(".row-price")!.getBoundingClientRect().left,
    );
  },
);

it.each([
  [390, "rac", undefined],
  [390, undefined, "ml"],
  [390, LONG, undefined],
  [390, undefined, LONG],
  [1280, "rac", undefined],
  [390, DIGITS, undefined],
  [390, undefined, DIGITS],
  [1280, undefined, "ml"],
  [1280, LONG, undefined],
] as const)(
  "at %i px starts every sent and new dish's name at one place, sent unit %s, new unit %s",
  async (width, sentUnit, newUnit) => {
    const { sent, fresh } = await nameStarts(width, sentUnit, newUnit);
    expect(sent.length).toBeGreaterThan(1);
    expect(fresh).toHaveLength(newUnit === undefined ? 1 : 2);
    const all = [...sent, ...fresh];
    expect(all[0]).toBeCloseTo(0, 1);
    for (const start of all) expect(start, all.join(" ")).toBeCloseTo(all[0]!, 1);
  },
);

it.each([
  [390, "ml"],
  [390, LONG],
  [1280, "ml"],
  [1280, LONG],
])(
  "at %i px starts a split dish's own row's name with the others, folded or selecting, unit %s",
  async (width, unit) => {
    const { el } = await nameStarts(width, undefined, unit);
    el.draftStore!.addProduct(beer, "3");
    await el.updateComplete;
    q(el, '[data-split-draft-line="2"]').click();
    await el.updateComplete;
    await baskets(el);
    const left = (within: Element) =>
      within.querySelector(".row-text")!.getBoundingClientRect().left;
    const plain = () => left(rowOpen(el, 0));
    const family = () => q(el, "[data-draft-family]");
    expect(left(family())).toBeCloseTo(plain(), 1);
    q(el, '[data-draft-select="0"]').click();
    await el.updateComplete;
    await baskets(el);
    expect(family().getAttribute("role")).toBe("checkbox");
    expect(left(family())).toBeCloseTo(plain(), 1);
  },
);

it("keeps the sent name in place when the measured draft dish goes", async () => {
  const { el } = await nameStarts(390, undefined, "ml");
  const start = () =>
    q(el, "till-sent-orders").shadowRoot!.querySelector(".row-text")!.getBoundingClientRect().left;
  const before = start();
  el.draftStore!.removeLine(1);
  await resized(el);
  await baskets(el);
  expect(start()).toBe(before);
});

it.each([390, 1280])(
  "at %i px starts names at the row edge in an order without a unit",
  async (width) => {
    const { sent, fresh } = await nameStarts(width);
    for (const start of [...sent, ...fresh]) expect(start).toBeCloseTo(0, 1);
  },
);

it("starts names at the row edge when a measured dish was saved with no word for its unit", async () => {
  const { el, sent, fresh } = await nameStarts(390, "");
  for (const start of [...sent, ...fresh]) expect(start).toBeCloseTo(0, 1);
  const button = q(el, "till-sent-orders").shadowRoot!.querySelector("[data-sent-row]")!;
  expect(button.querySelector(".row-name")!.textContent!.trim()).toBe("Beer");
});

it.each([
  [390, "1", "1.000"],
  [1280, "1", "1.000"],
  [390, "0.5", "0.500"],
  [1280, "0.5", "0.500"],
])(
  "at %i px a new dish of %s of a unit, saved and read back as %s, leaves every name in place",
  async (width, typed, stored) => {
    const entered = await nameStarts(width, undefined, "srv", typed);
    cleanupWidgets();
    const saved = await nameStarts(width, undefined, "srv", stored);
    expect(saved.sent.length).toBeGreaterThan(1);
    expect(saved.sent).toEqual(entered.sent);
    expect(saved.fresh).toHaveLength(2);
    expect(saved.fresh).toEqual(entered.fresh);
    const quantity = rowOpen(saved.el, 1).querySelector(".row-name")!;
    expect(quantity.textContent!.replaceAll("\u00a0", " ").trim()).toBe(`${drink} ${typed} srv`);
  },
);
