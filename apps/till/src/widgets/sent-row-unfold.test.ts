import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { decimal, type PendingDiscountView } from "@waitron/shared";
import type { CurrentOrders, TabLine } from "../api/kitchen-api.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import type { BillDiscountsView } from "./bill-discount-row.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  at,
  burgerDish,
  burgerLine,
  now,
  sentCurrent,
  sentDish,
  sentGroup,
} from "../../test/sent-row-fixtures.js";
import { toRow } from "../state/sent-sections.js";
import { sentPortions } from "../state/sent-portions.js";
import { expandSentDone } from "../../test/open-sent-row.js";
import "./sent-orders.js";

type Panel = LitElement & {
  scope: string;
  billId: string;
  snapshot: { scope: string; billId: string; current: CurrentOrders } | null;
  toggleSent?: (ids: string[]) => void;
  sentPicks?: ReadonlySet<string>;
  busy: boolean;
  now: number;
  lines: readonly TabLine[];
  coursePrices: ReadonlyMap<string, CoursePrice> | undefined;
  discounts: BillDiscountsView | null;
  unprintedLineIds: ReadonlySet<string>;
};
const burgers = [burgerLine("burger-1", 1), burgerLine("burger-2", 2), burgerLine("burger-3", 3)];

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
async function mount(data: CurrentOrders, over: Partial<Panel> = {}) {
  return (
    await mountWidget<Panel>("till-sent-orders", {
      scope: "visit-1",
      billId: "b1",
      snapshot: { scope: "visit-1", billId: "b1", current: data },
      now,
      busy: false,
      ...over,
    })
  ).el;
}
const root = (el: Panel) => el.shadowRoot!;
const find = (el: Panel, selector: string) => root(el).querySelector<HTMLElement>(selector);
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
const arrow = (line: string) => `li:not([data-sent-portion]) [data-sent-unfold="${line}"]`;
const rowButton = (el: Panel, line: string) =>
  find(el, `li:not([data-sent-portion]) [data-sent-row="${line}"]`)!;
const expanded = (el: Panel, line: string) =>
  find(el, arrow(line))?.getAttribute("aria-expanded") ?? "false";
const middleOf = (box: DOMRect) => box.top + box.height / 2;
const rowOf = (el: Panel, line: string) => find(el, arrow(line))!.closest("li")!;
const iconMiddle = (el: Panel, line: string) =>
  middleOf(find(el, `${arrow(line)} wt-icon`)!.getBoundingClientRect());
const priceMiddle = (el: Panel, line: string) =>
  middleOf(rowOf(el, line).querySelector(".row-price")!.getBoundingClientRect());
// The icon and the price centre on lines of different sizes: 1 px apart on a Mac, 1.5 px on CI's
// Linux fonts (run 46224991397).
const expectLevel = (el: Panel, line: string) =>
  expect(Math.abs(iconMiddle(el, line) - priceMiddle(el, line))).toBeLessThanOrEqual(2);
const portions = (el: Panel) => [
  ...root(el).querySelectorAll<HTMLElement>("li[data-sent-portion]"),
];
async function tap(el: Panel, target: string | HTMLElement) {
  const node = typeof target === "string" ? find(el, target)! : target;
  if (!node.closest("[data-sent-dish-sheet][data-open]") || node.hasAttribute("data-sent-row")) {
    root(el)
      .querySelector<HTMLElementTagNameMap["wt-row-actions"]>("[data-sent-dish-sheet][data-open]")
      ?.hide();
    await expect.poll(() => find(el, "[data-sent-dish-sheet][data-open]")).toBeNull();
  }
  await expandSentDone(node);
  await userEvent.click(page.elementLocator(node));
  await el.updateComplete;
  if (node.hasAttribute("data-sent-row"))
    await expect.poll(() => find(el, "[data-sent-dish-sheet][data-open]")).not.toBeNull();
}
const tapPortion = (el: Panel, index: number) =>
  tap(el, portions(el)[index]!.querySelector<HTMLElement>("[data-sent-row]")!);
function collect(el: Panel, name: string) {
  const calls: unknown[] = [];
  el.addEventListener(name, (event) => calls.push((event as CustomEvent).detail));
  return calls;
}
const opened = (el: Panel) =>
  [
    ...root(el).querySelectorAll<HTMLElement>(
      "li[data-open]:has([data-sent-dish-sheet][data-open])",
    ),
  ].map((li) => [
    li.hasAttribute("data-sent-portion"),
    li.querySelector(".row-more") && text(li.querySelector(".row-more")!),
    [...li.querySelectorAll("[data-sent-serve]")].map(text),
  ]);
/** Nothing is open once the last of a dish is served: no sheet, and no row to show it again. */
async function expectClosed(el: Panel) {
  await expect.poll(() => find(el, "[data-sent-dish-sheet][data-open]")).toBeNull();
  expect(find(el, "li[data-open]")).toBeNull();
}
/** Each unfolded portion's dish name, its state words and price. */
const portionTexts = (el: Panel) =>
  portions(el).map((li) => [
    text(li.querySelector(".row-name")!),
    li.querySelector(".row-more") && text(li.querySelector(".row-more")!),
    text(li.querySelector(".row-price")!),
  ]);

it("carries the arrow on rows of two or more identical portions only", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("bravas", { quantity: "3.000" }),
      burgerDish("burger-1", 1),
      burgerDish("burger-2", 2),
      sentDish("water", { lineNo: 4 }),
      sentDish("ham", { quantity: "2.000", unitPrecision: 3, lineNo: 5 }),
      sentDish("wine", { quantity: "2.000", countsWholePortions: false, lineNo: 6 }),
      sentDish("cider", { quantity: "2.500", lineNo: 7 }),
      sentDish("soup", { quantity: "2.000", cancelledQuantity: "2.000", lineNo: 8 }),
    ]),
    { lines: burgers.slice(0, 2) },
  );
  const arrows = [...root(el).querySelectorAll<HTMLElement>("[data-sent-unfold]")];
  expect(arrows.map((button) => button.dataset.sentUnfold)).toEqual(["bravas", "burger-1"]);
  for (const button of arrows) {
    expect(expanded(el, button.dataset.sentUnfold!)).toBe("false");
    await expect.element(button).toHaveAccessibleName(/Split quantity/);
    expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
  expect(portions(el)).toEqual([]);
});

it("unfolds the two unserved dishes of a split row, keeping the served dish and its price separate", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("bravas", {
        quantity: "3.000",
        servedQuantity: "1.000",
        servedAt: at(50),
        netAmount: "10.00",
      }),
    ]),
  );
  await tap(el, arrow("bravas"));
  expect(expanded(el, "bravas")).toBe("true");
  expect(text(find(el, "li:not([data-sent-portion]) .row-name")!)).toBe("bravas × 2");
  expect(text(find(el, "li:not([data-sent-portion]) .row-price")!)).toBe("€6.67");
  expect(portionTexts(el)).toEqual([
    ["bravas", null, "€3.33"],
    ["bravas", null, "€3.34"],
  ]);
  await tap(el, arrow("bravas"));
  expect(portions(el)).toEqual([]);
});

it("marks only the unprinted dishes and keeps Ready on a dish from that ticket", async () => {
  const affected = ["burger-1", "burger-2", "burger-4", "sauce"];
  const el = await mount(
    sentCurrent([
      ...burgers.map(({ id, lineNo }) => burgerDish(id, lineNo)),
      burgerDish("burger-4", 4, { readyAt: at(57) }),
      sentDish("steak", {
        lineNo: 5,
        extras: [
          {
            lineId: "sauce",
            name: "Sauce",
            quantity: "1",
            netAmount: "1.00",
            unitPriceGross: "1.00",
            priceQuantity: "1",
          },
        ],
      }),
    ]),
    { lines: [...burgers, burgerLine("burger-4", 4)], unprintedLineIds: new Set(affected) },
  );
  const status = (line: string) =>
    rowButton(el, line).querySelector(".row-more")?.textContent?.trim();
  expect(status("burger-1")).toBe("Not printed");
  expect(status("burger-3")).toBeUndefined();
  expect(status("burger-4")).toBe("Ready 3 min ago");
  expect(status("steak")).toBe("Sauce · Not printed");
  await tap(el, arrow("burger-1"));
  expect(portionTexts(el).map(([, words]) => words)).toEqual(["Not printed", "Not printed"]);
  el.unprintedLineIds = new Set();
  await el.updateComplete;
  expect(status("burger-1")).toBeUndefined();
});

it("shares each line's price between its dishes to the cent, rounded toward zero, the last taking what is left", () => {
  const slice = (id: string, quantity: string, amount: string, lineNo = 1) => ({
    row: sentDish(id, { quantity: `${quantity}.000`, netAmount: amount, lineNo }),
    kind: "fired" as const,
    quantity,
    amount,
  });
  const shares = (...slices: ReturnType<typeof slice>[]) =>
    sentPortions(toRow(slices)).map((portion) => portion.amount);
  expect(shares(slice("a", "4", "0.02"))).toEqual(["0.00", "0.00", "0.00", "0.02"]);
  expect(shares(slice("a", "3", "10.00"))).toEqual(["3.33", "3.33", "3.34"]);
  expect(shares(slice("a", "2", "0.01"))).toEqual(["0.00", "0.01"]);
  expect(shares(slice("a", "3", "0.00"))).toEqual(["0.00", "0.00", "0.00"]);
  expect(shares(slice("a", "2", "-0.03"))).toEqual(["-0.01", "-0.02"]);
  // Each line's own price, shared between that line's dishes only.
  expect(shares(slice("a", "2", "0.05"), slice("b", "3", "0.10", 2))).toEqual([
    "0.02",
    "0.03",
    "0.03",
    "0.03",
    "0.04",
  ]);
});

it("shares a dish's Courses price between its unfolded dishes, as the row's own price is shared", async () => {
  const el = await mount(
    sentCurrent([sentDish("bravas", { quantity: "3.000", netAmount: "30.00" })]),
    {
      coursePrices: new Map([["bravas", { amount: decimal("10.00"), covered: false }]]),
    },
  );
  await tap(el, arrow("bravas"));
  expect(text(find(el, "li:not([data-sent-portion]) .row-price")!)).toBe("€10.00");
  expect(portionTexts(el).map(([, , price]) => price)).toEqual(["€3.33", "€3.33", "€3.34"]);
  el.coursePrices = new Map([["bravas", { amount: decimal("3.00"), covered: true }]]);
  await el.updateComplete;
  expect(portionTexts(el).map(([, , price]) => price)).toEqual(["+€1.00", "+€1.00", "+€1.00"]);
  el.coursePrices = new Map([
    ["bravas", { amount: decimal("0.00"), covered: true, names: ["Daily menu"] }],
  ]);
  await el.updateComplete;
  expect(portionTexts(el).map(([, , price]) => price)).toEqual([
    "in Daily menu",
    "in Daily menu",
    "in Daily menu",
  ]);
});

it("gives the dishes of a row whose lines do not all have a Courses price the bill's price, as the row has", async () => {
  const el = await mount(sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2)]), {
    lines: burgers.slice(0, 2),
    coursePrices: new Map([["burger-1", { amount: decimal("0.00"), covered: true }]]),
  });
  await tap(el, arrow("burger-1"));
  expect(text(find(el, "li:not([data-sent-portion]) .row-price")!)).toBe("€19.00");
  expect(portionTexts(el).map(([, , price]) => price)).toEqual(["€9.50", "€9.50"]);
});

/** Holds `node` with the primary button past the long-press time, then lets go. */
async function longPress(el: Panel, node: HTMLElement) {
  const point = { pointerId: 1, pointerType: "mouse", clientX: 10, clientY: 10 };
  node.dispatchEvent(
    new PointerEvent("pointerdown", { ...point, bubbles: true, composed: true, button: 0 }),
  );
  await new Promise((resolve) => setTimeout(resolve, 750));
  window.dispatchEvent(new PointerEvent("pointerup", point));
  node.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }),
  );
  await el.updateComplete;
}

it("a long press on the dish opens its sheet without unfolding the row", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const serves = collect(el, "serve-lines");
  await longPress(el, rowButton(el, "bravas"));
  await expect.poll(() => opened(el)).toEqual([[false, null, ["Serve 1", "Serve 2"]]]);
  expect(expanded(el, "bravas")).toBe("false");
  expect(portions(el)).toEqual([]);
  expect(serves).toEqual([]);
});

it("holding the fold arrow does not open a dish sheet", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const serves = collect(el, "serve-lines");
  const icon = () => find(el, `${arrow("bravas")} wt-icon`)!;
  await longPress(el, icon());
  expect(opened(el)).toEqual([]);
  expect(portions(el)).toHaveLength(2);
  await longPress(el, icon());
  expect(portions(el)).toEqual([]);
  expect(serves).toEqual([]);
});

it("holding one unfolded burger ticks only it, then a tap ticks its neighbour without opening either", async () => {
  const ticks: string[][] = [];
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers, toggleSent: (ids) => ticks.push(ids) },
  );
  const opens = collect(el, "sent-row-opened");
  await tap(el, arrow("burger-1"));
  await longPress(el, portions(el)[1]!.querySelector<HTMLElement>("[data-sent-row]")!);
  expect(ticks).toEqual([["burger-2"]]);
  el.sentPicks = new Set(["burger-2"]);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-sent-unfold]")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain(t("table.family_unfolded"));
  expect(
    el.shadowRoot!.querySelector("[data-sent-select=burger-1]")?.getAttribute("aria-checked"),
  ).toBe("false");
  expect(portions(el)[1]!.hasAttribute("data-ticked")).toBe(true);
  const family = find(el, "[data-sent-select=burger-1]")!.closest(".sent-row")!;
  const middle = (selector: string) =>
    middleOf(family.querySelector(selector)!.getBoundingClientRect());
  expect(middle(".row-qty")).toBeCloseTo(middle(".product-name"), 0);
  for (const cell of [".row-text", ".row-price"]) {
    expect(Math.abs(middle(cell) - middle(".draft-select-box"))).toBeLessThan(2);
  }
  await userEvent.click(portions(el)[2]!.querySelector<HTMLElement>("[data-sent-row]")!);
  await el.updateComplete;
  expect(find(el, "[data-sent-dish-sheet][data-open]")).toBeNull();
  expect(ticks).toEqual([["burger-2"], ["burger-3"]]);
  expect(opens).toEqual([]);
  expect(portions(el)).toHaveLength(3);
});

it("takes a long press on an unfolded portion as a tap on it, its row staying unfolded", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const details = collect(el, "sent-line-info");
  const serves = collect(el, "serve-lines");
  await tap(el, arrow("bravas"));
  const opens = collect(el, "sent-row-opened");
  await longPress(el, portions(el)[1]!.querySelector<HTMLElement>("[data-sent-row]")!);
  await expect.poll(() => opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  expect(portions(el)[1]!.hasAttribute("data-open")).toBe(true);
  const appearance = (row: HTMLElement) => ({
    background: getComputedStyle(row).backgroundColor,
    start: row.querySelector("[data-sent-row]")!.getBoundingClientRect().left,
  });
  expect(appearance(portions(el)[1]!)).toEqual(appearance(portions(el)[0]!));
  expect(expanded(el, "bravas")).toBe("true");
  expect(portions(el)).toHaveLength(3);
  expect(opens).toHaveLength(1);
  expect(details).toHaveLength(1);
  expect(serves).toEqual([]);
});

it("opens each unfolded portion on its own, and Serve 1 sends that portion only", async () => {
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  const serves = collect(el, "serve-lines");
  await tap(el, arrow("burger-1"));
  await tapPortion(el, 2);
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  expect(portions(el)[2]!.hasAttribute("data-open")).toBe(true);
  expect(portions(el)[2]!.querySelector("[data-sent-dish-sheet][data-open]")).not.toBeNull();
  await tap(el, "li[data-open] [data-sent-serve=one]");
  expect(serves).toEqual([{ items: [{ lineId: "burger-3", quantity: "1" }] }]);
});

it("Serve 1 on a portion of one line sends one of it, not the whole line", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, arrow("bravas"));
  await tapPortion(el, 1);
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  expect(serves).toEqual([{ items: [{ lineId: "bravas", quantity: "1" }] }]);
});

it("keeps focus in the portion sheet across an age redraw", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  await tap(el, arrow("bravas"));
  await tapPortion(el, 1);
  const button = portions(el)[1]!.querySelector<HTMLElement>("[data-sent-serve=one]")!;
  button.focus();
  expect(root(el).activeElement).toBe(button);
  el.now += 1000;
  await el.updateComplete;
  expect(root(el).activeElement).toBe(button);
});

it("moves keyboard focus to the dish's row, and from the served row's opened sheet back to the portion after Undo", async () => {
  const dish = sentDish("bravas", { quantity: "3.000", netAmount: "12.00" });
  const el = await mount(sentCurrent([dish]));
  await tap(el, arrow("bravas"));
  await tapPortion(el, 2);
  find(el, "li[data-open] [data-sent-serve=one]")!.focus();
  await userEvent.keyboard("{Enter}");
  el.snapshot = { ...el.snapshot!, current: sentCurrent([{ ...dish, ...servedDish }]) };
  await el.updateComplete;
  await expectClosed(el);
  // One line's portions are told apart only by their place: its first row is the one with some left.
  await expect.poll(() => root(el).activeElement).toBe(rowButton(el, "bravas"));
  find(el, 'li[data-served-line="bravas"] [data-sent-row]')!.focus();
  await userEvent.keyboard("{Enter}");
  const more = find(el, 'li[data-served-line="bravas"][data-open] [data-sent-more]');
  expect(more).not.toBeNull();
  await expect.poll(() => root(el).activeElement).toBe(more);
  el.snapshot = { ...el.snapshot!, current: sentCurrent([dish]) };
  await el.updateComplete;
  await expect
    .poll(() => root(el).activeElement?.closest("li[data-open]")?.getAttribute("data-sent-portion"))
    .toBe("false:bravas#0");
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
});

it("serving one portion leaves the row unfolded, and a served portion offers no Serve", async () => {
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  await tap(el, arrow("burger-1"));
  await tapPortion(el, 1);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1),
      burgerDish("burger-2", 2, { servedQuantity: "1.000", servedAt: at(59) }),
      burgerDish("burger-3", 3),
    ]),
  };
  el.lines = [burgers[0]!, { ...burgers[1]!, servedAt: at(59) }, burgers[2]!];
  await el.updateComplete;
  expect(expanded(el, "burger-1")).toBe("true");
  expect(portionTexts(el).map(([, state]) => state)).toEqual([null, null]);
  await expectClosed(el);
  await tap(el, find(el, "li[data-served] [data-sent-row]")!);
  expect(opened(el)).toEqual([[false, null, []]]);
  expect(find(el, "li[data-served][data-open]")).not.toBeNull();
});

/** As the app draws a serve: the list busy, the bill's new `lines` drawn first, then the new
 * `current` orders; `between` runs on the draw of the lines alone. */
async function drawServe(el: Panel, lines: TabLine[], current: CurrentOrders, between: () => void) {
  el.busy = true;
  el.lines = lines;
  await el.updateComplete;
  between();
  el.snapshot = { ...el.snapshot!, current };
  el.busy = false;
  await el.updateComplete;
}
const servedLine = (line: TabLine) => ({ ...line, servedAt: at(59), movable: false });
const servedDish = { servedQuantity: "1.000", servedAt: at(59) };

it("keeps the row unfolded when serving its first portion moves that portion to another row", async () => {
  // A ready burger keeps its own row beside the dish just served.
  const lines = [
    burgerLine("burger-0", 1),
    ...burgers.map((line) => ({ ...line, lineNo: line.lineNo + 1 })),
  ];
  const ready = burgerDish("burger-0", 1, { readyAt: at(55) });
  const el = await mount(
    sentCurrent([
      ready,
      burgerDish("burger-1", 2),
      burgerDish("burger-2", 3),
      burgerDish("burger-3", 4),
    ]),
    { lines },
  );
  await tap(el, arrow("burger-1"));
  await tapPortion(el, 0);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  await drawServe(
    el,
    lines.map((line) => (line.id === "burger-1" ? servedLine(line) : line)),
    sentCurrent([
      ready,
      burgerDish("burger-1", 2, servedDish),
      burgerDish("burger-2", 3),
      burgerDish("burger-3", 4),
    ]),
    () => {
      expect(expanded(el, "burger-1")).toBe("true");
      expect(portions(el)).toHaveLength(3);
      expect(portions(el)[0]!.hasAttribute("data-open")).toBe(true);
    },
  );
  const readyRow = find(el, 'li:not([data-sent-portion]) [data-sent-row="burger-0"]')!;
  expect(text(readyRow.closest("li")!.querySelector(".row-name")!)).toBe("Burger");
  expect(expanded(el, "burger-2")).toBe("true");
  expect(portionTexts(el)).toEqual([
    ["Burger", null, "€9.50"],
    ["Burger", null, "€9.50"],
  ]);
  await expectClosed(el);
  // The other dish opens its sheet while the first row stays unfolded.
  await tap(el, rowButton(el, "burger-0"));
  expect(expanded(el, "burger-0")).toBe("false");
  expect(expanded(el, "burger-2")).toBe("true");
  expect(portions(el)).toHaveLength(2);
  expect(opened(el)).toEqual([[false, "Ready 5 min ago", ["Serve 1"]]]);
});

it("keeps a portion's box drawn through the draw of the bill's new lines, then closes it, its row staying unfolded", async () => {
  // Burger 1 opened of three waiting: with the served line apart, it would sort first, a row of its own.
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  await tap(el, arrow("burger-1"));
  await tapPortion(el, 0);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  await drawServe(
    el,
    [servedLine(burgers[0]!), ...burgers.slice(1)],
    sentCurrent([
      burgerDish("burger-1", 1, servedDish),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    () => {
      expect(expanded(el, "burger-1")).toBe("true");
      expect(portions(el)[0]!.hasAttribute("data-open")).toBe(true);
      expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
      const one = find(el, "li[data-open] [data-sent-serve=one]") as HTMLButtonElement;
      expect(one.disabled).toBe(true);
    },
  );
  expect(portionTexts(el).map(([, state]) => state)).toEqual([null, null]);
  await expectClosed(el);
  expect(find(el, 'li[data-served-line="burger-1"]')).not.toBeNull();
  expect(expanded(el, "burger-2")).toBe("true");
});

it("keeps a portion open while the bill's new lines are drawn before its new current orders, then closes it as Served", async () => {
  // Burger 3 opened, burger 2 left: for one draw the just-served line would stand apart, and the
  // line left sorts first, so the served one would be drawn as a row of its own.
  const served = { servedQuantity: "1.000", servedAt: at(50) };
  const el = await mount(
    sentCurrent([
      burgerDish("burger-1", 1, served),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    { lines: [{ ...burgers[0]!, servedAt: at(50), movable: false }, ...burgers.slice(1)] },
  );
  await tap(el, arrow("burger-2"));
  await tapPortion(el, 1);
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  await drawServe(
    el,
    [{ ...burgers[0]!, servedAt: at(50), movable: false }, burgers[1]!, servedLine(burgers[2]!)],
    sentCurrent([
      burgerDish("burger-1", 1, served),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3, servedDish),
    ]),
    () => {
      expect(portions(el)).toHaveLength(2);
      expect(portions(el)[1]!.hasAttribute("data-open")).toBe(true);
    },
  );
  await expectClosed(el);
  await tap(el, arrow("burger-1"));
  expect(portionTexts(el).map(([, state]) => state)).toEqual(["Served", "Served"]);
  await tapPortion(el, 1);
  expect(opened(el)).toEqual([[true, "Served", []]]);
  expect(find(el, "li[data-open] [data-sent-more]")).not.toBeNull();
});

it("moves keyboard focus from a portion's box to the served row through the draw of the bill's new lines", async () => {
  const served = { servedQuantity: "1.000", servedAt: at(50) };
  const el = await mount(
    sentCurrent([
      burgerDish("burger-1", 1, served),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    { lines: [{ ...burgers[0]!, servedAt: at(50), movable: false }, ...burgers.slice(1)] },
  );
  await tap(el, arrow("burger-2"));
  await tapPortion(el, 1);
  find(el, "li[data-open] [data-sent-serve=one]")!.focus();
  await userEvent.keyboard("{Enter}");
  el.lines = [
    { ...burgers[0]!, servedAt: at(50), movable: false },
    burgers[1]!,
    { ...burgers[2]!, servedAt: at(59), movable: false },
  ];
  await el.updateComplete;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, served),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3, { servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  };
  await el.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await expectClosed(el);
  const row = find(el, "li[data-served] [data-sent-row]")!;
  expect(root(el).activeElement).toBe(row);
  expect(row.matches(":focus")).toBe(true);
});

it("closes a box opened on one line of 3 once its Serve 1 has served that dish", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  await tap(el, arrow("bravas"));
  await tapPortion(el, 2);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  el.busy = true;
  await el.updateComplete;
  expect(portions(el)[2]!.hasAttribute("data-open")).toBe(true);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  };
  el.busy = false;
  await el.updateComplete;
  expect(portionTexts(el).map(([, state]) => state)).toEqual([null, null]);
  expect(expanded(el, "bravas")).toBe("true");
  await expectClosed(el);
  await tap(el, find(el, "li[data-served] [data-sent-row]")!);
  expect(opened(el)).toEqual([[false, null, []]]);
  await tapPortion(el, 1);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "2.000", servedAt: at(59) }),
    ]),
  };
  await el.updateComplete;
  await expectClosed(el);
  await tap(el, "li[data-served] [data-sent-unfold]");
  expect(portionTexts(el).map(([, state]) => state)).toEqual(["Served", "Served"]);
  await tapPortion(el, 1);
  expect(opened(el)).toEqual([[true, "Served", []]]);
});

it("closes an open portion once its row, still unfolded, no longer has it, or its line is gone", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  await tap(el, arrow("bravas"));
  await tapPortion(el, 2);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { quantity: "2.000" })]),
  };
  await el.updateComplete;
  expect(portions(el)).toHaveLength(2);
  expect(opened(el)).toEqual([]);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { quantity: "3.000" })]),
  };
  await el.updateComplete;
  expect(portions(el)).toHaveLength(3);
  expect(opened(el)).toEqual([]);
  const burgerRows = [burgerDish("burger-1", 1), burgerDish("burger-2", 2)];
  el.lines = burgers;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([...burgerRows, burgerDish("burger-3", 3)]),
  };
  await el.updateComplete;
  await tap(el, arrow("burger-1"));
  await tapPortion(el, 2);
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  el.lines = burgers.slice(0, 2);
  el.snapshot = { ...el.snapshot!, current: sentCurrent(burgerRows) };
  await el.updateComplete;
  el.lines = burgers;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([...burgerRows, burgerDish("burger-3", 3)]),
  };
  await el.updateComplete;
  expect(portions(el)).toHaveLength(3);
  expect(opened(el)).toEqual([]);
});

it("folding the row closes its open portion, which unfolding again does not reopen", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  await tap(el, arrow("bravas"));
  await tapPortion(el, 1);
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  await tap(el, arrow("bravas"));
  expect(opened(el)).toEqual([]);
  expect(portions(el)).toEqual([]);
  await tap(el, arrow("bravas"));
  expect(portions(el)).toHaveLength(2);
  expect(opened(el)).toEqual([]);
});

it("sends nothing from a portion that changed since it was drawn, or while the list is busy", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, arrow("bravas"));
  await tapPortion(el, 2);
  const one = find(el, "li[data-open] [data-sent-serve=one]")!;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  };
  one.click();
  expect(serves).toEqual([]);
  await el.updateComplete;
  await tapPortion(el, 1);
  el.busy = true;
  await el.updateComplete;
  const busy = find(el, "li[data-open] [data-sent-serve=one]") as HTMLButtonElement;
  expect(busy.disabled).toBe(true);
  busy.click();
  expect(serves).toEqual([]);
});

it("does not unfold a row nobody unfolded once the dishes of an unfolded row are all served into it", async () => {
  // A ready burger stays separate until the entire course is served.
  const lines = [burgerLine("burger-0", 1), burgerLine("burger-1", 2), burgerLine("burger-2", 3)];
  const el = await mount(
    sentCurrent([
      burgerDish("burger-0", 1, { readyAt: at(55) }),
      burgerDish("burger-1", 2),
      burgerDish("burger-2", 3),
    ]),
    { lines },
  );
  await tap(el, arrow("burger-1"));
  const serve = async (served: string[]) => {
    el.lines = lines.map((line) => (served.includes(line.id) ? servedLine(line) : line));
    el.snapshot = {
      ...el.snapshot!,
      current: sentCurrent(
        lines.map((line) =>
          burgerDish(
            line.id,
            line.lineNo,
            served.includes(line.id)
              ? servedDish
              : { readyAt: line.id === "burger-0" ? at(55) : null },
          ),
        ),
      ),
    };
    await el.updateComplete;
  };
  const arrows = () =>
    [...root(el).querySelectorAll<HTMLElement>("[data-sent-unfold]")].map((button) => [
      button.dataset.sentUnfold,
      button.getAttribute("aria-expanded"),
    ]);
  await serve(["burger-1"]);
  expect(arrows()).toEqual([]);
  await serve(["burger-1", "burger-2"]);
  expect(arrows()).toEqual([["burger-1", "true"]]);
  await serve(["burger-1", "burger-2", "burger-0"]);
  expect(arrows()).toEqual([["burger-0", "false"]]);
  expect(portions(el)).toEqual([]);
});

it("puts an identical served dish beside the waiting row and separates dishes with different notes", async () => {
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  const rows = () =>
    [...root(el).querySelectorAll<HTMLElement>("li:not([data-sent-portion])")].map((li) => [
      li.querySelector("[data-sent-row]")!.getAttribute("data-sent-row"),
      text(li.querySelector(".row-name")!),
    ]);
  el.lines = [servedLine(burgers[0]!), ...burgers.slice(1)];
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, servedDish),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
  };
  await el.updateComplete;
  expect(rows()).toEqual([
    ["burger-2", "Burger × 2"],
    ["burger-1", "Burger"],
  ]);
  // A note makes the served burger a different dish while its served row stays visible.
  el.lines = [{ ...servedLine(burgers[0]!), note: "no onion" }, ...burgers.slice(1)];
  await el.updateComplete;
  expect(rows()).toEqual([
    ["burger-2", "Burger × 2"],
    ["burger-1", "Burger"],
  ]);
  // So does a waiting burger the bill reads with a note, the current orders not yet read again.
  el.lines = [
    { ...servedLine(burgers[0]!), note: "no onion" },
    burgers[1]!,
    { ...burgers[2]!, note: "well done" },
  ];
  await el.updateComplete;
  expect(rows()).toEqual([
    ["burger-2", "Burger"],
    ["burger-3", "Burger"],
    ["burger-1", "Burger"],
  ]);
});

/** Each top row's first dish waiting (or first dish) and count, each arrow's line and state, and
 * how many unfolded portions are drawn. */
const shown = (el: Panel) => [
  [...root(el).querySelectorAll<HTMLElement>("li:not([data-sent-portion])")].map((li) => [
    li.querySelector("[data-sent-row]")!.getAttribute("data-sent-row"),
    text(li.querySelector(".row-name")!),
  ]),
  [...root(el).querySelectorAll<HTMLElement>("[data-sent-unfold]")].map((button) => [
    button.dataset.sentUnfold,
    button.getAttribute("aria-expanded"),
  ]),
  portions(el).length,
];

it("keeps a row unfolded through an Undo whose current orders arrive before the bill's lines", async () => {
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  await tap(el, arrow("burger-1"));
  el.lines = [servedLine(burgers[0]!), ...burgers.slice(1)];
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, servedDish),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
  };
  await el.updateComplete;
  // Another till's Undo: the current orders say burger 1 is waiting again, the lines not yet.
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
  };
  await el.updateComplete;
  expect(shown(el)).toEqual([[["burger-1", "Burger × 3"]], [["burger-1", "true"]], 3]);
  el.lines = burgers;
  await el.updateComplete;
  expect(shown(el)).toEqual([[["burger-1", "Burger × 3"]], [["burger-1", "true"]], 3]);
});

/** Three burgers unfolded, burger 2's portion opened and served, the serve drawn to its end, and
 * the served dish opened. */
async function servedPortionOpen() {
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  await tap(el, arrow("burger-1"));
  await tapPortion(el, 1);
  await tap(el, "li[data-open] [data-sent-serve=one]");
  await drawServe(
    el,
    [burgers[0]!, servedLine(burgers[1]!), burgers[2]!],
    sentCurrent([
      burgerDish("burger-1", 1),
      burgerDish("burger-2", 2, servedDish),
      burgerDish("burger-3", 3),
    ]),
    () => {},
  );
  await expectClosed(el);
  await tap(el, find(el, "li[data-served] [data-sent-row]")!);
  expect(opened(el)).toEqual([[false, null, []]]);
  expect(find(el, "li[data-served][data-open]")).not.toBeNull();
  return el;
}
const unservedAgain = () =>
  sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]);
/** Burger 2's portion still drawn second of three in its unfolded row, open and offering Serve 1. */
async function openOnBurger2(el: Panel) {
  await expect.poll(() => opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  expect(portions(el)[1]!.hasAttribute("data-open")).toBe(true);
  expect(shown(el)).toEqual([[["burger-1", "Burger × 3"]], [["burger-1", "true"]], 3]);
}

it("keeps a served dish's box open through an Undo whose current orders arrive before the bill's lines", async () => {
  const el = await servedPortionOpen();
  el.snapshot = { ...el.snapshot!, current: unservedAgain() };
  await el.updateComplete;
  await openOnBurger2(el);
  el.lines = burgers;
  await el.updateComplete;
  await openOnBurger2(el);
});

it("keeps a served dish's box open through an Undo whose bill's lines arrive before its current orders", async () => {
  const el = await servedPortionOpen();
  el.lines = burgers;
  await el.updateComplete;
  expect(portions(el)).toHaveLength(2);
  expect(find(el, 'li[data-served-line="burger-2"][data-open]')).not.toBeNull();
  el.snapshot = { ...el.snapshot!, current: unservedAgain() };
  await el.updateComplete;
  await openOnBurger2(el);
});

it("keeps a row unfolded through a failed read of the bill's lines", async () => {
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  await tap(el, arrow("burger-1"));
  // A failed read leaves no lines, so for that draw each burger is a row of its own.
  el.lines = [];
  await el.updateComplete;
  el.lines = burgers;
  await el.updateComplete;
  expect(shown(el)).toEqual([[["burger-1", "Burger × 3"]], [["burger-1", "true"]], 3]);
});

it("does not unfold a row nobody unfolded when the kitchen readies a dish of an unfolded row into it", async () => {
  const lines = [burgerLine("burger-0", 1), burgerLine("burger-1", 2), burgerLine("burger-2", 3)];
  const ready = { readyAt: at(55) };
  const el = await mount(
    sentCurrent([
      burgerDish("burger-0", 1, ready),
      burgerDish("burger-1", 2),
      burgerDish("burger-2", 3),
    ]),
    { lines },
  );
  await tap(el, arrow("burger-1"));
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-0", 1, ready),
      burgerDish("burger-1", 2, ready),
      burgerDish("burger-2", 3),
    ]),
  };
  await el.updateComplete;
  expect(shown(el)).toEqual([
    [
      ["burger-0", "Burger × 2"],
      ["burger-2", "Burger"],
    ],
    [["burger-0", "false"]],
    0,
  ]);
});

it("folds an unfolded row that a newly sent identical dish joins", async () => {
  const el = await mount(sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2)]), {
    lines: burgers.slice(0, 2),
  });
  await tap(el, arrow("burger-1"));
  el.lines = burgers;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
  };
  await el.updateComplete;
  expect(shown(el)).toEqual([[["burger-1", "Burger × 3"]], [["burger-1", "false"]], 0]);
  // Its arrow unfolds it again, the new dish included.
  await tap(el, arrow("burger-1"));
  expect(shown(el)).toEqual([[["burger-1", "Burger × 3"]], [["burger-1", "true"]], 3]);
});

it("keeps a row unfolded while the current orders are not to hand", async () => {
  const current = sentCurrent([sentDish("bravas", { quantity: "2.000" })]);
  const el = await mount(current);
  await tap(el, arrow("bravas"));
  el.snapshot = null;
  await el.updateComplete;
  el.snapshot = { scope: "visit-1", billId: "b1", current };
  await el.updateComplete;
  expect(expanded(el, "bravas")).toBe("true");
  expect(portions(el)).toHaveLength(2);
});

it("forgets unfolded rows when the bill changes", async () => {
  const current = sentCurrent([sentDish("bravas", { quantity: "2.000" })]);
  const el = await mount(current);
  await tap(el, arrow("bravas"));
  expect(portions(el)).toHaveLength(2);
  el.billId = "b2";
  el.snapshot = { scope: "visit-1", billId: "b2", current: sentCurrent([]) };
  await el.updateComplete;
  el.billId = "b1";
  el.snapshot = { scope: "visit-1", billId: "b1", current };
  await el.updateComplete;
  expect(expanded(el, "bravas")).toBe("false");
  expect(portions(el)).toEqual([]);
});

it("the arrow says what it does in Spanish and announces when it unfolds", async () => {
  setLocale("es");
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  await expect
    .element(find(el, arrow("bravas"))!)
    .toHaveAccessibleName(`${t("table.split_group_line")} · bravas`);
  expect(expanded(el, "bravas")).toBe("false");
  await tap(el, arrow("bravas"));
  expect(expanded(el, "bravas")).toBe("true");
});

it("draws the arrow muted, and turned up in the brand colour once unfolded, with its portions indented", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const icon = () => find(el, `${arrow("bravas")} wt-icon`)!;
  const token = (name: string) => getComputedStyle(el).getPropertyValue(name).trim();
  const probe = document.createElement("span");
  el.shadowRoot!.append(probe);
  const colour = (value: string) => {
    probe.style.color = value;
    return getComputedStyle(probe).color;
  };
  expect(getComputedStyle(icon()).color).toBe(colour(token("--wt-color-text-muted")));
  const row = find(el, "li:not([data-sent-portion]) .row-name")!.getBoundingClientRect();
  await tap(el, arrow("bravas"));
  expect(getComputedStyle(icon()).color).toBe(colour(token("--wt-color-primary")));
  expect(getComputedStyle(icon()).transform).not.toBe("none");
  const sub = portions(el)[0]!.querySelector(".row-name")!.getBoundingClientRect();
  expect(sub.left - row.left).toBeCloseTo(Number.parseFloat(token("--wt-space-5")), 0);
  probe.remove();
});

it("keeps the arrow available after dismissing a served dish sheet", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("done", { quantity: "2.000", servedQuantity: "2.000", servedAt: at(50) }),
    ]),
  );
  await tap(el, rowButton(el, "done"));
  await expect.poll(() => opened(el)).toEqual([[false, null, []]]);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => opened(el)).toEqual([]);
  await tap(el, arrow("done"));
  expect(portions(el)).toHaveLength(2);
});

it("draws the arrow level with the price on a row with a second line, and centred on a row of one line", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("bravas", {
        quantity: "3.000",
        readyAt: at(50),
      }),
      sentDish("water", {
        quantity: "2.000",
        servedQuantity: "2.000",
        servedAt: at(50),
        lineNo: 2,
      }),
      sentDish("beer", { quantity: "2.000", lineNo: 3 }),
    ]),
  );
  const li = (line: string) => rowOf(el, line);
  const icon = (line: string) => iconMiddle(el, line);
  const level = (line: string) => expectLevel(el, line);
  expect(li("bravas").querySelector(".row-more")).not.toBeNull();
  level("bravas");
  expect(find(el, arrow("bravas"))!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  for (const line of ["water", "beer"]) {
    const row = li(line);
    expect(row.querySelector(".row-more")).toBeNull();
    expect(icon(line)).toBeCloseTo(row.getBoundingClientRect().top + row.clientHeight / 2, 0);
    level(line);
    expect(find(el, arrow(line))!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
  await tap(el, `li:not([data-sent-portion]) [data-sent-row="bravas"]`);
  expect(find(el, "li[data-open] [data-sent-serve]")).not.toBeNull();
  level("bravas");
});

it("draws the arrow level with the price on a row whose name wraps, with or without a second line", async () => {
  const long = "Coca-Cola Zero Sugar with ice and lemon";
  const el = await mount(
    sentCurrent([
      sentDish("cola", { name: long, quantity: "3.000" }),
      sentDish("tonic", {
        name: long,
        quantity: "3.000",
        readyAt: at(50),
        lineNo: 2,
      }),
      sentDish("beer", { quantity: "2.000", lineNo: 3 }),
    ]),
  );
  el.style.display = "block";
  el.style.width = "320px";
  await el.updateComplete;
  const li = (line: string) => rowOf(el, line);
  const icon = (line: string) => iconMiddle(el, line);
  const lines = (line: string) => {
    const name = li(line).querySelector(".row-name")!;
    return new Set([...name.getClientRects()].map((rect) => rect.top)).size;
  };
  for (const line of ["cola", "tonic"]) {
    expect(lines(line)).toBeGreaterThan(1);
    expectLevel(el, line);
    const button = find(el, arrow(line))!.getBoundingClientRect();
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.top).toBeGreaterThanOrEqual(li(line).getBoundingClientRect().top);
  }
  expect(li("tonic").querySelector(".row-more")).not.toBeNull();
  expect(li("cola").querySelector(".row-more")).toBeNull();
  expect(lines("beer")).toBe(1);
  const beer = li("beer");
  expect(icon("beer")).toBeCloseTo(beer.getBoundingClientRect().top + beer.clientHeight / 2, 0);
  expectLevel(el, "beer");
});

it("the row and arrow open different things", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  await tap(el, arrow("bravas"));
  expect(expanded(el, "bravas")).toBe("true");
  expect(opened(el)).toEqual([]);
  expect(portions(el)).toHaveLength(3);
  await tapPortion(el, 1);
  expect(opened(el)).toEqual([[true, null, ["Serve 1"]]]);
  expect(portions(el)).toHaveLength(3);
  await tap(el, rowButton(el, "bravas"));
  expect(opened(el)).toEqual([[false, null, ["Serve 1", "Serve 3"]]]);
  expect(portions(el)).toHaveLength(3);
  await tap(el, arrow("bravas"));
  expect(opened(el)).toEqual([]);
  expect(portions(el)).toEqual([]);
});

it("uses the discount Remove control after closing a served dish sheet", async () => {
  const discount: PendingDiscountView = {
    id: "d-done",
    lines: [{ lineId: "done", takes: "1.00" }],
    target: { kind: "line", lineId: "done" },
    action: "discount_amount",
    percentBp: null,
    amount: "1.00",
    takes: "1.00",
    holds: "yes",
    origin: "given",
    reasonName: "Regular",
  };
  const el = await mount(
    sentCurrent([
      sentDish("done", {
        quantity: "2.000",
        servedQuantity: "2.000",
        servedAt: new Date(now - 1000).toISOString(),
      }),
    ]),
    {
      discounts: {
        discounts: [discount],
        nameOf: () => "Done",
        removing: null,
        counter: false,
      },
    },
  );
  const removes = collect(el, "remove-discount");
  await tap(el, rowButton(el, "done"));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => opened(el)).toEqual([]);
  const li = rowOf(el, "done");
  const row = li.querySelector("till-bill-discount-row")!;
  const remove = row.shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!;
  const box = remove.getBoundingClientRect();
  const hit = root(el).elementFromPoint(box.left + box.width / 2, middleOf(box))!;
  expect(hit.closest("[data-sent-row]")).toBeNull();
  expect(hit).toBe(row);
  await tap(el, remove);
  expect(removes).toEqual([expect.objectContaining({ discountId: "d-done" })]);
  expect(opened(el)).toEqual([]);
  expect(expanded(el, "done")).toBe("false");
});

it("reads each dish's own state on an opened held or served row of several dishes, Held included", async () => {
  const el = await mount(
    sentCurrent(
      [
        sentDish("done", {
          quantity: "2.000",
          servedQuantity: "2.000",
          servedAt: new Date(now - 1000).toISOString(),
        }),
      ],
      [
        sentGroup("g", [
          sentDish("held", { quantity: "2.000", released: false, firedAt: null, lineNo: 2 }),
        ]),
      ],
    ),
  );
  for (const [line, words] of [
    ["done", "Served"],
    ["held", "Held"],
  ] as const) {
    await tap(el, arrow(line));
    expect(portionTexts(el).map(([, state]) => state)).toEqual([words, words]);
    await tap(el, arrow(line));
  }
  // A folded row under a Held heading still leaves its state to the heading.
  expect(rowButton(el, "held").querySelector(".row-more")).toBeNull();
});

it.each([
  ["a", at(40)],
  ["z", at(40)],
  ["z", null],
] as const)(
  "keeps sent dishes in bill order with first ID %s and fire time %s",
  async (first, firedAt) => {
    const times = { requestedAt: at(40), firedAt };
    const el = await mount(
      sentCurrent([
        sentDish(first, { lineNo: 1, name: "Soup", ...times }),
        sentDish("m", { lineNo: 2, name: "Bread", ...times }),
      ]),
    );
    expect([...root(el).querySelectorAll("[data-sent-row] .row-name")].map(text)).toEqual([
      "Soup",
      "Bread",
    ]);
  },
);

it.each([
  ["21.50", "8.00", "€29.50", "€21.50", "+€8.00", "Special menu"],
  ["5.00", "8.00", "+€13.00", "+€5.00", "+€8.00", "Special menu"],
  [
    "0.00",
    "0.00",
    "in Daily menu and Special menu",
    "in Daily menu",
    "in Special menu",
    "Special menu",
  ],
  ["0.00", "0.00", "in Daily menu", "in Daily menu", "in Daily menu", "Daily menu"],
] as const)(
  "keeps the sent pair's price %s + %s as %s when opened and refolded",
  async (a, b, total, first, second, menu) => {
    const el = await mount(sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2)]), {
      lines: burgers.slice(0, 2),
      coursePrices: new Map<string, CoursePrice>([
        ["burger-1", { amount: decimal(a), covered: a !== "21.50", names: ["Daily menu"] }],
        ["burger-2", { amount: decimal(b), covered: true, names: [menu] }],
      ]),
    });
    const heading = () => text(find(el, "li:not([data-sent-portion]) .row-price")!);
    expect(heading()).toBe(total);
    await tap(el, arrow("burger-1"));
    expect(portionTexts(el).map(([, , price]) => price)).toEqual([first, second]);
    await tap(el, arrow("burger-1"));
    expect(portions(el)).toHaveLength(0);
    expect(heading()).toBe(total);
  },
);
