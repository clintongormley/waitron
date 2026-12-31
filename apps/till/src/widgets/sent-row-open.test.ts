import { actionSheetPart, endSlideOf, slidIn, slideOf } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { type LitElement, nothing } from "lit";
import type { CurrentOrderRow, CurrentOrders, TabLine } from "../api/kitchen-api.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import {
  PHONE_FONT,
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  placeGlyphsFractionally,
  textRects,
} from "./test-helpers.js";
import {
  at,
  burgerDish,
  burgerLine,
  now,
  sentCurrent,
  sentDish,
  sentGroup,
} from "../../test/sent-row-fixtures.js";
import { sentDishSheet } from "./sent-dish-sheet.js";
import { expandSentDone } from "../../test/open-sent-row.js";
import type { TillSentOrders } from "./sent-orders.js";
import "./sent-orders.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    mouseDownOn: (selector: string) => Promise<void>;
    mouseUp: () => Promise<void>;
  }
}

type Panel = LitElement & {
  scope: string;
  billId: string;
  snapshot: { scope: string; billId: string; current: CurrentOrders } | null;
  busy: boolean;
  now: number;
  lines: readonly TabLine[];
  sheetFor?: TillSentOrders["sheetFor"];
};
const burgers = [burgerLine("burger-1", 1), burgerLine("burger-2", 2), burgerLine("burger-3", 3)];

const viewport = [innerWidth, innerHeight] as const;
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(...viewport);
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
const toggle = (line: string) => `[data-sent-row="${line}"]`;
const openMenu = (el: Panel) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "li[data-open] [data-sent-dish-sheet][data-open]",
  );
async function closeSheet(el: Panel) {
  openMenu(el)?.hide();
  await expect.poll(() => openMenu(el)).toBeNull();
}
const serveN = (n: string) => es["table.row_serve_n"].replace("{n}", n);
async function tap(el: Panel, selector: string) {
  if (selector.startsWith("[data-sent-row") && openMenu(el) !== null) await closeSheet(el);
  const target = find(el, selector)!;
  await expandSentDone(target);
  await userEvent.click(page.elementLocator(target));
  await el.updateComplete;
  if (selector.startsWith("[data-sent-row")) await expect.poll(() => openMenu(el)).not.toBeNull();
}
function collect(el: Panel, name: string) {
  const calls: unknown[] = [];
  el.addEventListener(name, (event) => calls.push((event as CustomEvent).detail));
  return calls;
}
/** The open row's line id, its second line (where the count is) and its Serve buttons' words. */
const opened = (el: Panel) =>
  [
    ...root(el).querySelectorAll<HTMLElement>(
      "li[data-open]:has([data-sent-dish-sheet][data-open])",
    ),
  ].map((li) => [
    li.querySelector("[data-sent-row]")!.getAttribute("data-sent-row"),
    li.querySelector(".row-more") && text(li.querySelector(".row-more")!),
    [...li.querySelectorAll("[data-sent-serve]")].map(text),
  ]);
/** Nothing is open once the last of a dish is served: no sheet, and no row to show it again. */
async function expectClosed(el: Panel) {
  await expect.poll(() => find(el, "[data-sent-dish-sheet][data-open]")).toBeNull();
  expect(find(el, "li[data-open]")).toBeNull();
}

it("a tap opens one dish sheet and the next dish can open after dismissal", async () => {
  const el = await mount(sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]));
  expect(find(el, toggle("bravas"))!.getAttribute("aria-expanded")).toBe("false");
  await tap(el, toggle("bravas"));
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
  expect(find(el, toggle("bravas"))!.getAttribute("aria-expanded")).toBe("true");
  await tap(el, toggle("water"));
  expect(opened(el)).toEqual([["water", null, ["Serve 1"]]]);
  expect(find(el, toggle("bravas"))!.getAttribute("aria-expanded")).toBe("false");
  await closeSheet(el);
  expect(opened(el)).toEqual([]);
});

it("a tap serves nothing on its own", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  await closeSheet(el);
  expect(serves).toEqual([]);
});

it("keeps a served dish's row open when an Undo puts the dish back to serve", async () => {
  const dish = sentDish("bravas");
  const el = await mount(sentCurrent([{ ...dish, servedQuantity: "1.000", servedAt: at(59) }]));
  await tap(el, toggle("bravas"));
  expect(find(el, "[data-served-line=bravas][data-open]")).not.toBeNull();
  el.snapshot = { ...el.snapshot!, current: sentCurrent([dish]) };
  await el.updateComplete;
  expect(find(el, "[data-fired-line=bravas][data-open]")).not.toBeNull();
  await expect.poll(() => opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
});

it("offers Serve 1 and Serve 2 on two identical portions and serves the first by line number, or both, once each", async () => {
  const el = await mount(sentCurrent([burgerDish("burger-2", 2), burgerDish("burger-1", 1)]), {
    lines: burgers,
  });
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("burger-1"));
  expect(opened(el)).toEqual([["burger-1", null, ["Serve 1", "Serve 2"]]]);
  await tap(el, "[data-sent-serve=one]");
  expect(serves).toEqual([{ items: [{ lineId: "burger-1", quantity: "1" }] }]);
  await tap(el, "[data-sent-serve=rest]");
  expect(serves).toEqual([
    { items: [{ lineId: "burger-1", quantity: "1" }] },
    {
      items: [
        { lineId: "burger-1", quantity: "1" },
        { lineId: "burger-2", quantity: "1" },
      ],
    },
  ]);
});

it("keeps the served dish apart from the two left on one line or three identical lines", async () => {
  const line = await mount(
    sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
  );
  await tap(line, toggle("bravas"));
  expect(opened(line)).toEqual([["bravas", null, ["Serve 1", "Serve 2"]]]);
  expect(text(find(line, "[data-served-line=bravas] .row-name")!)).toBe("bravas");
  cleanupWidgets();
  const portions = await mount(
    sentCurrent([
      burgerDish("burger-1", 1, { servedQuantity: "1.000", servedAt: at(55) }),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    { lines: [{ ...burgers[0]!, servedAt: at(55) }, burgers[1]!, burgers[2]!] },
  );
  await tap(portions, toggle("burger-2"));
  expect(opened(portions)).toEqual([["burger-2", null, ["Serve 1", "Serve 2"]]]);
  expect(text(find(portions, "[data-served-line=burger-1] .row-name")!)).toBe("Burger");
  const serves = collect(portions, "serve-lines");
  await tap(portions, "[data-sent-serve=one]");
  expect(serves).toEqual([{ items: [{ lineId: "burger-2", quantity: "1" }] }]);
});

it.each(["en", "es"] as const)(
  "reads a part-served measured dish's count with its unit (%s)",
  async (locale) => {
    setLocale(locale);
    const el = await mount(
      sentCurrent([
        sentDish("juice", {
          quantity: "250.000",
          servedQuantity: "100.000",
          countsWholePortions: false,
          unitName: { en: "ml", es: "ml" },
        }),
      ]),
    );
    expect(text(find(el, "[data-fired-line=juice] .row-qty")!)).toBe("150 ml");
    expect(text(find(el, "[data-served-line=juice] .row-qty")!)).toBe("100 ml");
  },
);

it("Serve 1 on one line showing 3 sends 1, and Serve 3 sends all of it", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1", "Serve 3"]]]);
  await tap(el, "[data-sent-serve=one]");
  await tap(el, "[data-sent-serve=rest]");
  expect(serves).toEqual([
    { items: [{ lineId: "bravas", quantity: "1" }] },
    { items: [{ lineId: "bravas", quantity: "3" }] },
  ]);
});

it("a weighed dish, or one not counted in whole portions, offers one Serve for the whole of it", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("ham", { quantity: "0.350", unitPrecision: 3 }),
      sentDish("wine", { quantity: "2.000", countsWholePortions: false, lineNo: 2 }),
    ]),
  );
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("ham"));
  expect(opened(el)).toEqual([["ham", null, ["Serve"]]]);
  await tap(el, "[data-sent-serve=whole]");
  await tap(el, toggle("wine"));
  expect(opened(el)).toEqual([["wine", null, ["Serve"]]]);
  await tap(el, "[data-sent-serve=whole]");
  expect(serves).toEqual([
    { items: [{ lineId: "ham", quantity: "0.35" }] },
    { items: [{ lineId: "wine", quantity: "2" }] },
  ]);
});

it("draws a measured dish's unit after its quantity, and starts every dish's name at one place, before its amount", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("juice", {
        quantity: "250.000",
        countsWholePortions: false,
        unitName: { en: "ml" },
      }),
      sentDish("ham", {
        quantity: "0.350",
        unitPrecision: 3,
        countsWholePortions: false,
        unitName: { en: "kg" },
        lineNo: 2,
      }),
      sentDish("croquettes", { quantity: "2.000", lineNo: 3 }),
      sentDish("bravas", { quantity: "12.000", lineNo: 4 }),
    ]),
  );
  const li = (line: string) => find(el, toggle(line))!.closest("li")!;
  const qty = (line: string) => text(li(line).querySelector(".row-qty")!);
  expect([qty("juice"), qty("ham"), qty("croquettes")]).toEqual(["250 ml", "0.35 kg", "× 2"]);
  const nameStarts = () =>
    ["juice", "ham", "croquettes", "bravas"].map(
      (line) => li(line).querySelector(".product-name")!.getBoundingClientRect().left,
    );
  const names = nameStarts();
  expect(names).toEqual(names.map(() => names[0]));
  for (const line of ["juice", "ham"]) {
    expect(rectOf(li(line), ".row-qty").left).toBeGreaterThanOrEqual(
      rectOf(li(line), ".product-name").right,
    );
  }
  await tap(el, toggle("juice"));
  expect(nameStarts()).toEqual(names);
  expect(find(el, "li[data-open] [data-sent-more]")!.getAttribute("sheet-label")).toBe(
    "juice\u00a0250\u00a0ml",
  );
});

it("keeps names at the row edge as a dish with a unit comes and goes", async () => {
  const counted = [
    sentDish("croquettes", { quantity: "2.000" }),
    sentDish("bravas", { quantity: "12.000", lineNo: 2 }),
  ];
  const el = await mount(sentCurrent(counted));
  const indents = () =>
    ["croquettes", "bravas"].map((line) => {
      const open = find(el, toggle(line))!;
      return (
        open.querySelector(".product-name")!.getBoundingClientRect().left -
        open.getBoundingClientRect().left
      );
    });
  const show = async (dishes: typeof counted) => {
    el.snapshot = { ...el.snapshot!, current: sentCurrent(dishes) };
    await el.updateComplete;
  };
  for (const indent of indents()) expect(indent).toBeCloseTo(0, 1);
  await show([
    ...counted,
    sentDish("salad", { countsWholePortions: false, unitName: { en: "rac" }, lineNo: 3 }),
  ]);
  for (const indent of indents()) expect(indent).toBeCloseTo(0, 1);
  await show(counted);
  for (const indent of indents()) expect(indent).toBeCloseTo(0, 1);
});

it.each([390, 1280])(
  "at %i wide a served unit is announced and Serve is available in the dish sheet",
  async (width) => {
    await page.viewport(width, 800);
    for (const unit of ["rac", "millilitres of a prepared drink"]) {
      const el = await mount(
        sentCurrent([
          sentDish("salad", {
            countsWholePortions: false,
            unitName: { en: unit },
            servedAt: at(50),
            servedQuantity: "1.000",
          }),
          sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", lineNo: 2 }),
        ]),
      );
      const salad = find(el, toggle("salad"))!;
      expect(salad.querySelector(".row-more")).toBeNull();
      await expect
        .element(salad)
        .toHaveAccessibleName(new RegExp(`^salad\u00a01\u00a0${unit}.*Served`, "u"));
      await tap(el, toggle("bravas"));
      expect(openMenu(el)?.querySelector("[data-sent-serve=one]")).toBeVisible();
      el.remove();
    }
  },
);

it("at 390 wide a long unit wraps its quantity and leaves the dish's name room", async () => {
  await page.viewport(390, 800);
  const el = await mount(
    sentCurrent([
      sentDish("juice", {
        quantity: "250.000",
        countsWholePortions: false,
        unitName: { en: "millilitres of a prepared drink" },
      }),
    ]),
  );
  const li = find(el, toggle("juice"))!.closest("li")!;
  const open = li.querySelector(".sent-row-open")!.getBoundingClientRect();
  const qty = li.querySelector(".row-qty")!;
  const range = document.createRange();
  range.selectNodeContents(qty);
  const name = li.querySelector(".row-text")!.getBoundingClientRect();
  const textArea = li.querySelector(".row-price")!.getBoundingClientRect().left - open.left;
  expect(name.width).toBeGreaterThanOrEqual(textArea / 2);
  expect(range.getClientRects().length).toBeGreaterThan(1);
  expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(name.right);
});

it("after Serve 1 the same row stays open and reads the new count", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  await tap(el, toggle("bravas"));
  await tap(el, "[data-sent-serve=one]");
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  };
  await el.updateComplete;
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1", "Serve 2"]]]);
  expect(text(find(el, "[data-served-line=bravas] .row-name")!)).toBe("bravas");
});

const focused = (el: Panel) => root(el).activeElement as HTMLElement | null;
async function keyboardServe(el: Panel, kind: "one" | "rest" = "one") {
  const button = find(el, `[data-sent-serve=${kind}]`)!;
  button.focus();
  await userEvent.keyboard("{Enter}");
  el.busy = true;
  await el.updateComplete;
  // Chromium drops focus from a disabled button some time after it is drawn disabled.
  await new Promise((resolve) => setTimeout(resolve, 300));
  // The request runs with the box's buttons disabled: focus waits on the row itself.
  expect(focused(el)).not.toBeNull();
  expect(find(el, "li[data-open]")!.contains(focused(el))).toBe(true);
  expect((focused(el) as HTMLButtonElement).disabled).toBe(false);
}
async function served(el: Panel, current: CurrentOrders, lines?: TabLine[]) {
  el.snapshot = { ...el.snapshot!, current };
  if (lines !== undefined) el.lines = lines;
  el.busy = false;
  await el.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

it("keeps keyboard focus on Serve 1 while a portion is sent and after it lands", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  find(el, toggle("bravas"))!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await expect.poll(() => find(el, "[data-sent-serve=one]")).not.toBeNull();
  await keyboardServe(el);
  await served(
    el,
    sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  );
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1", "Serve 2"]]]);
  expect(focused(el)).toBe(find(el, "li[data-open] [data-sent-serve=one]"));
  await userEvent.keyboard("{Enter}");
  expect(serves).toEqual([
    { items: [{ lineId: "bravas", quantity: "1" }] },
    { items: [{ lineId: "bravas", quantity: "1" }] },
  ]);
});

it("follows the open row with keyboard focus while it has dishes left, then focuses the served row", async () => {
  const ready = { readyAt: at(55) };
  const el = await mount(
    sentCurrent([
      burgerDish("burger-1", 1, ready),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    { lines: burgers },
  );
  const serves = collect(el, "serve-lines");
  find(el, toggle("burger-2"))!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await expect.poll(() => find(el, "[data-sent-serve=one]")).not.toBeNull();
  await keyboardServe(el);
  const done = { servedQuantity: "1.000", servedAt: at(59) };
  await served(
    el,
    sentCurrent([
      burgerDish("burger-1", 1, ready),
      burgerDish("burger-2", 2, done),
      burgerDish("burger-3", 3),
    ]),
    [burgers[0]!, { ...burgers[1]!, servedAt: at(59) }, burgers[2]!],
  );
  expect(opened(el)).toEqual([["burger-3", null, ["Serve 1"]]]);
  expect(focused(el)).toBe(find(el, "li[data-open] [data-sent-serve=one]"));
  await keyboardServe(el);
  await served(
    el,
    sentCurrent([
      burgerDish("burger-1", 1, ready),
      burgerDish("burger-2", 2, done),
      burgerDish("burger-3", 3, done),
    ]),
    [burgers[0]!, ...burgers.slice(1).map((line) => ({ ...line, servedAt: at(59) }))],
  );
  await expectClosed(el);
  expect(focused(el)).toBe(find(el, '[data-served-line="burger-2"] [data-sent-row]'));
  expect(
    find(el, '[data-fired-line="burger-1"] [data-sent-row]')?.getAttribute("aria-expanded"),
  ).toBe("false");
  expect(serves).toEqual([
    { items: [{ lineId: "burger-2", quantity: "1" }] },
    { items: [{ lineId: "burger-3", quantity: "1" }] },
  ]);
});

/** Where the open dish's sheet and its veil are drawn now. */
const drawnSheet = (el: Panel) => {
  const { layer, sheet } = slideOf(openMenu(el)!);
  return {
    top: sheet.getBoundingClientRect().top,
    veil: Number(getComputedStyle(layer, "::before").opacity),
  };
};
/** Checks that the open dish's sheet is sliding up, ends the slide and returns where it stops. */
async function slidesUp(el: Panel) {
  const start = drawnSheet(el);
  await endSlideOf(openMenu(el)!);
  const end = drawnSheet(el);
  expect(start.top).toBeGreaterThan(end.top + 20);
  expect(start.veil).toBeLessThan(1);
  expect(end.veil).toBe(1);
  return end;
}

it("at 390 wide the sheet stays where it is after Serve 1 on two separate lines, and slides up when opened from the list", async () => {
  await page.viewport(390, 844);
  const el = await mount(sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2)]), {
    lines: burgers.slice(0, 2),
  });
  el.style.setProperty("--wt-duration-move", "9s");
  await tap(el, toggle("burger-1"));
  const before = await slidesUp(el);
  const old = openMenu(el);
  await tap(el, "[data-sent-serve=one]");
  await served(
    el,
    sentCurrent([
      burgerDish("burger-1", 1, { servedQuantity: "1.000", servedAt: at(59) }),
      burgerDish("burger-2", 2),
    ]),
    [{ ...burgers[0]!, servedAt: at(59) }, burgers[1]!],
  );
  expect(opened(el)).toEqual([["burger-2", null, ["Serve 1"]]]);
  expect(openMenu(el)).not.toBe(old);
  expect(drawnSheet(el)).toEqual(before);

  const next = openMenu(el)!;
  next.hide();
  await endSlideOf(next);
  await expect.poll(() => openMenu(el)).toBeNull();
  await tap(el, toggle("burger-2"));
  await slidesUp(el);
});

it("the sheet stays where it is when a second redraw replaces it before it has opened again", async () => {
  await page.viewport(390, 844);
  const el = await mount(
    sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2), burgerDish("burger-3", 3)]),
    { lines: burgers },
  );
  el.style.setProperty("--wt-duration-move", "9s");
  await tap(el, toggle("burger-1"));
  const before = await slidesUp(el);
  const shown: unknown[] = [];
  root(el).addEventListener("wt-row-actions-toggle", (event) => {
    const { open } = (event as CustomEvent<{ open: boolean }>).detail;
    const row = (event.target as Element).querySelector<HTMLElement>("[data-sent-row]");
    if (open) shown.push(row?.dataset.sentRow);
  });
  const done = { servedQuantity: "1.000", servedAt: at(59) };
  const serve = (count: number) => {
    el.snapshot = {
      ...el.snapshot!,
      current: sentCurrent(
        burgers.map(({ id }, index) => burgerDish(id, index + 1, index < count ? done : {})),
      ),
    };
    el.lines = burgers.map((line, index) => (index < count ? { ...line, servedAt: at(59) } : line));
  };
  const followed: unknown[] = [];
  el.addController({
    hostUpdated: () => {
      followed.push(find(el, "li[data-open] [data-sent-row]")?.dataset.sentRow);
      if (followed.length === 1) serve(2);
    },
  });
  serve(1);
  await expect.poll(() => openMenu(el)).not.toBeNull();
  const after = drawnSheet(el);
  expect(followed.slice(0, 2)).toEqual(["burger-2", "burger-3"]);
  expect(shown).toEqual(["burger-3"]);
  expect(after).toEqual(before);

  const last = openMenu(el)!;
  last.hide();
  await endSlideOf(last);
  await expect.poll(() => openMenu(el)).toBeNull();
  await tap(el, toggle("burger-3"));
  await slidesUp(el);
});

it("slides a dish's sheet up when a hold chooses it while another dish's sheet is open", async () => {
  const el = await mount(sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]));
  el.style.setProperty("--wt-duration-move", "9s");
  await tap(el, toggle("bravas"));
  await slidesUp(el);
  pointer(find(el, toggle("water"))!, "pointerdown", 1);
  await new Promise((resolve) => setTimeout(resolve, 600));
  pointer(window, "pointerup", 1);
  await expect.poll(() => opened(el)[0]?.[0]).toBe("water");
  await slidesUp(el);
});

it("slides a dish's sheet up when a hold opens it while busy", async () => {
  const el = await mount(sentCurrent([sentDish("bravas")]), { busy: true });
  el.style.setProperty("--wt-duration-move", "9s");
  pointer(find(el, toggle("bravas"))!, "pointerdown", 1);
  await new Promise((resolve) => setTimeout(resolve, 600));
  pointer(window, "pointerup", 1);
  await expect.poll(() => openMenu(el)).not.toBeNull();
  const top = () => slideOf(openMenu(el)!).sheet.getBoundingClientRect().top;
  const start = top();
  await endSlideOf(openMenu(el)!);
  expect(start).toBeGreaterThan(top() + 20);
});

it("moves keyboard focus to the dish's row once nothing is left to serve", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  find(el, toggle("bravas"))!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await expect.poll(() => find(el, "[data-sent-serve=rest]")).not.toBeNull();
  await keyboardServe(el, "rest");
  await served(
    el,
    sentCurrent([
      sentDish("bravas", { quantity: "2.000", servedQuantity: "2.000", servedAt: at(59) }),
    ]),
  );
  await expectClosed(el);
  await expect.poll(() => find(el, "[data-sent-serve]")).toBeNull();
  const row = find(el, '[data-served-line="bravas"] [data-sent-row]')!;
  expect(focused(el)).toBe(row);
  expect(row.matches(":focus")).toBe(true);
});

it("leaves keyboard focus where the person moves it after a serve that did not land", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  find(el, toggle("bravas"))!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await expect.poll(() => find(el, "[data-sent-serve=one]")).not.toBeNull();
  await keyboardServe(el);
  await served(el, el.snapshot!.current);
  expect(focused(el)).toBe(find(el, "li[data-open] [data-sent-serve=one]"));
  await userEvent.tab({ shift: true });
  expect(focused(el)).toBe(find(el, toggle("bravas")));
  el.requestUpdate();
  await el.updateComplete;
  expect(focused(el)).toBe(find(el, toggle("bravas")));
});

it("leaves focus where the browser puts it after a pointer press on Serve, while sent and after it lands", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  await tap(el, toggle("bravas"));
  await tap(el, "[data-sent-serve=one]");
  el.busy = true;
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(focused(el)).not.toBe(find(el, toggle("bravas")));
  const where = focused(el);
  await served(
    el,
    sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  );
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1", "Serve 2"]]]);
  expect(focused(el)).toBe(where);
});

/** A plain block outside the panel, pressed with the pointer: focus falls to the page. */
function outside() {
  const block = document.createElement("div");
  block.textContent = "elsewhere";
  block.style.blockSize = "40px";
  document.body.append(block);
  return block;
}

it("does not take keyboard focus back after a pointer dismisses the sheet", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const block = outside();
  try {
    find(el, toggle("bravas"))!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    await expect.poll(() => find(el, "[data-sent-serve=one]")).not.toBeNull();
    await keyboardServe(el);
    const popup = openMenu(el)!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await userEvent.click(popup, { position: { x: 4, y: 4 } });
    await expect.poll(() => openMenu(el)).toBeNull();
    await userEvent.click(page.elementLocator(block));
    expect(document.activeElement).toBe(document.body);
    el.requestUpdate();
    await el.updateComplete;
    expect(document.activeElement).toBe(document.body);
    await served(el, el.snapshot!.current);
    expect(document.activeElement).toBe(document.body);
  } finally {
    block.remove();
  }
});

it("lets go of keyboard focus once it moves out of the panel", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const elsewhere = document.createElement("button");
  elsewhere.textContent = "elsewhere";
  document.body.append(elsewhere);
  try {
    find(el, toggle("bravas"))!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    await expect.poll(() => find(el, "[data-sent-serve=one]")).not.toBeNull();
    await keyboardServe(el);
    elsewhere.focus();
    elsewhere.remove();
    expect(document.activeElement).toBe(document.body);
    el.requestUpdate();
    await el.updateComplete;
    expect(document.activeElement).toBe(document.body);
  } finally {
    elsewhere.remove();
  }
});

it("wholly served, held and unreleased dishes open their sheets without Serve", async () => {
  const el = await mount(
    sentCurrent(
      [
        sentDish("done", { servedQuantity: "1.000", servedAt: at(50) }),
        sentDish("waiting", { released: false, firedAt: null, lineNo: 2 }),
      ],
      [sentGroup("g", [sentDish("held", { released: false, firedAt: null, lineNo: 3 })])],
    ),
  );
  await tap(el, toggle("done"));
  expect(find(el, "li[data-open] .row-more")).toBeNull();
  await expect.element(find(el, "li[data-open] [data-sent-row]")!).toHaveAccessibleName(/Served/);
  expect(find(el, "li[data-open] [data-sent-serve]")).toBeNull();
  for (const line of ["done", "waiting", "held"]) {
    if (line !== "done") await tap(el, toggle(line));
    expect(opened(el).map(([id, , serves]) => [id, serves])).toEqual([[line, []]]);
    const li = find(el, "li[data-open]")!;
    expect(
      li
        .querySelector("wt-row-actions")
        ?.shadowRoot?.querySelector("[popover]")
        ?.matches(":popover-open"),
    ).toBe(true);
  }
});

it("sends nothing when any portion of the row changed since it was drawn", async () => {
  const el = await mount(sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2)]), {
    lines: burgers,
  });
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("burger-1"));
  const one = find(el, "[data-sent-serve=one]")!;
  const rest = find(el, "[data-sent-serve=rest]")!;
  // The portion Serve 1 would not send was served elsewhere.
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1),
      burgerDish("burger-2", 2, { servedQuantity: "1.000", servedAt: at(59) }),
    ]),
  };
  one.click();
  rest.click();
  expect(serves).toEqual([]);
  await el.updateComplete;
  expect(opened(el)).toEqual([["burger-1", null, ["Serve 1"]]]);
});

it("sends nothing on one line whose quantity changed since it was drawn", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  const one = find(el, "[data-sent-serve=one]")!;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { quantity: "4.000" })]),
  };
  one.click();
  expect(serves).toEqual([]);
});

it.each(["4.000", "2.000"])(
  "a mouse press that went down on Serve 3 sends nothing when let go after the row redraws with %s, and a new press serves the new count",
  async (quantity) => {
    const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
    const serves = collect(el, "serve-lines");
    await tap(el, toggle("bravas"));
    await slidIn(actionSheetPart(openMenu(el)!.shadowRoot!));
    const rest = find(el, "[data-sent-serve=rest]")!;
    expect(text(rest)).toBe("Serve 3");
    let clicks = 0;
    rest.addEventListener("click", () => clicks++);
    await commands.mouseDownOn('till-sent-orders [data-sent-serve="rest"]');
    try {
      el.snapshot = {
        ...el.snapshot!,
        current: sentCurrent([sentDish("bravas", { quantity })]),
      };
      await el.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(find(el, "[data-sent-serve=rest]")).toBe(rest);
      expect(text(rest)).toBe(`Serve ${Number.parseInt(quantity)}`);
    } finally {
      await commands.mouseUp();
    }
    await el.updateComplete;
    expect(clicks).toBe(1);
    expect(serves).toEqual([]);
    await tap(el, "[data-sent-serve=rest]");
    expect(serves).toEqual([
      { items: [{ lineId: "bravas", quantity: String(Number.parseInt(quantity)) }] },
    ]);
  },
);

it("serves on a click no pointer press went down for, and refuses it once the row changed", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  const rest = find(el, "[data-sent-serve=rest]")!;
  const click = () =>
    rest.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
  click();
  expect(serves).toEqual([{ items: [{ lineId: "bravas", quantity: "3" }] }]);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { quantity: "4.000" })]),
  };
  click();
  expect(serves).toHaveLength(1);
});

const pointer = (
  target: EventTarget,
  type: string,
  pointerId: number,
  over: PointerEventInit = {},
) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId,
      pointerType: "touch",
      button: 0,
      clientX: 10,
      clientY: 10,
      ...over,
    }),
  );
const click = (target: EventTarget) =>
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
/** Opens bravas, three of it, and returns its Serve 3 with the serves it sends. */
async function openRest() {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  return { el, serves, rest: find(el, "[data-sent-serve=rest]")! };
}
async function redraw(el: Panel, rest: HTMLElement, quantity: string) {
  el.snapshot = { ...el.snapshot!, current: sentCurrent([sentDish("bravas", { quantity })]) };
  await el.updateComplete;
  expect(find(el, "[data-sent-serve=rest]")).toBe(rest);
}
const bravas = (quantity: string) => ({ items: [{ lineId: "bravas", quantity }] });

it.each<[string, (from: HTMLElement) => void]>([
  ["cancelled", (from) => pointer(from, "pointercancel", 1)],
  ["released off it", () => pointer(document.body, "pointerup", 1, { pointerType: "mouse" })],
])(
  "a press on Serve %s leaves nothing that refuses a later click with no press, on it after a redraw or on another Serve",
  async (how, end) => {
    const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
    const serves = collect(el, "serve-lines");
    await tap(el, toggle("bravas"));
    const one = find(el, "[data-sent-serve=one]")!;
    const rest = find(el, "[data-sent-serve=rest]")!;
    pointer(one, "pointerdown", 1, { pointerType: how === "cancelled" ? "touch" : "mouse" });
    end(one);
    click(rest);
    expect(serves).toEqual([{ items: [{ lineId: "bravas", quantity: "3" }] }]);
    pointer(rest, "pointerdown", 1, { pointerType: how === "cancelled" ? "touch" : "mouse" });
    end(rest);
    el.snapshot = {
      ...el.snapshot!,
      current: sentCurrent([sentDish("bravas", { quantity: "4.000" })]),
    };
    await el.updateComplete;
    expect(find(el, "[data-sent-serve=rest]")).toBe(rest);
    click(rest);
    expect(serves).toEqual([
      { items: [{ lineId: "bravas", quantity: "3" }] },
      { items: [{ lineId: "bravas", quantity: "4" }] },
    ]);
  },
);

it("a second finger going down elsewhere in the list keeps the first finger's press on Serve, which a redraw then refuses", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  const rest = find(el, "[data-sent-serve=rest]")!;
  pointer(rest, "pointerdown", 1);
  pointer(find(el, "[data-sent-more]")!, "pointerdown", 2);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { quantity: "4.000" })]),
  };
  await el.updateComplete;
  expect(find(el, "[data-sent-serve=rest]")).toBe(rest);
  pointer(rest, "pointerup", 1);
  click(rest);
  expect(serves).toEqual([]);
});

it("a press let go on Serve with no click is replaced by the next press there, so each later tap is judged against its own press", async () => {
  const { el, serves, rest } = await openRest();
  pointer(rest, "pointerdown", 1);
  pointer(rest, "pointerup", 1);
  pointer(rest, "pointerdown", 2);
  pointer(rest, "pointerup", 2);
  click(rest);
  expect(serves).toEqual([bravas("3")]);
  await redraw(el, rest, "2.000");
  pointer(rest, "pointerdown", 3);
  pointer(rest, "pointerup", 3);
  click(rest);
  expect(serves).toEqual([bravas("3"), bravas("2")]);
});

it("a press on Serve that opens a context menu leaves nothing that refuses a later click", async () => {
  const { el, serves, rest } = await openRest();
  pointer(rest, "pointerdown", 1);
  rest.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true }));
  pointer(rest, "pointerup", 1);
  await redraw(el, rest, "4.000");
  click(rest);
  expect(serves).toEqual([bravas("4")]);
});

it.each([
  ["middle", 1],
  ["right", 2],
])(
  "a %s-button press on Serve records nothing that refuses a later click",
  async (_name, button) => {
    const { el, serves, rest } = await openRest();
    pointer(rest, "pointerdown", 1, { pointerType: "mouse", button });
    pointer(rest, "pointerup", 1, { pointerType: "mouse", button });
    await redraw(el, rest, "4.000");
    click(rest);
    expect(serves).toEqual([bravas("4")]);
  },
);

const bravasLine: TabLine = {
  ...burgerLine("bravas", 1),
  name: "Bravas",
  productId: "bravas",
  menuItemId: "offer-bravas",
  quantity: "3.000",
  portion: false,
};

it.each<[string, Partial<CurrentOrderRow>, TabLine[]?]>([
  ["the dish drawn on the line", { name: "Croquetas" }],
  ["the bill line's dish", {}, [{ ...bravasLine, productId: "croquetas" }]],
  [
    "the line's extras",
    {
      extras: [
        {
          lineId: "aioli",
          name: "Aioli",
          quantity: "1.000",
          netAmount: "0.50",
          unitPriceGross: "0.50",
          priceQuantity: "1.000",
        },
      ],
    },
  ],
  ["the line's note", { note: "no salt" }],
  ["the serving unit's decimals", { unitPrecision: 3 }],
  ["whether it counts whole portions", { countsWholePortions: false }],
  [
    "the total and served amounts, leaving the same left",
    { quantity: "4.000", servedQuantity: "1.000" },
  ],
  [
    "the total and cancelled amounts, leaving the same left",
    { quantity: "4.000", cancelledQuantity: "1.000" },
  ],
])("sends nothing when %s changed since the row was drawn", async (_change, over, lines) => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]), {
    lines: [bravasLine],
  });
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  const one = find(el, "[data-sent-serve=one]")!;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { quantity: "3.000", ...over })]),
  };
  if (lines !== undefined) el.lines = lines;
  one.click();
  expect(serves).toEqual([]);
});

it.each<[string, (el: Panel) => Promise<void> | void]>([
  ["after the row closed", closeSheet],
  [
    "after the row closed and opened again",
    async (el) => {
      await closeSheet(el);
      await tap(el, toggle("bravas"));
    },
  ],
  ["after another row opened", (el) => tap(el, toggle("water"))],
  [
    "after another row opened, before the list drew again",
    (el) => find(el, toggle("water"))!.click(),
  ],
  [
    "once the party changed, before the list drew again",
    (el) => {
      el.scope = "visit-2";
      el.snapshot = { ...el.snapshot!, scope: "visit-2" };
    },
  ],
  [
    "once its line moved to the bill now shown, before the list drew again",
    (el) => {
      el.billId = "b2";
      el.snapshot = {
        scope: "visit-1",
        billId: "b2",
        current: sentCurrent([
          sentDish("bravas", { quantity: "3.000", workingOrderId: "b2" }),
          sentDish("water", { lineNo: 2, workingOrderId: "b2" }),
        ]),
      };
    },
  ],
])("a retained Serve button sends nothing %s", async (_when, change) => {
  const el = await mount(
    sentCurrent([sentDish("bravas", { quantity: "3.000" }), sentDish("water", { lineNo: 2 })]),
  );
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  await expect.poll(() => find(el, "[data-sent-serve=one]")).not.toBeNull();
  const one = find(el, "[data-sent-serve=one]")!;
  const drawn = change(el);
  if (drawn !== undefined) await drawn;
  one.click();
  expect(serves).toEqual([]);
});

it("follows the open row when Serve 1 splits the portion and closes it once the last is served", async () => {
  const ready = { readyAt: at(55) };
  const el = await mount(
    sentCurrent([
      burgerDish("burger-1", 1, ready),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    { lines: burgers },
  );
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("burger-2"));
  expect(opened(el)).toEqual([["burger-2", null, ["Serve 1", "Serve 2"]]]);
  await tap(el, "[data-sent-serve=one]");
  const served = { servedQuantity: "1.000", servedAt: at(59) };
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, ready),
      burgerDish("burger-2", 2, served),
      burgerDish("burger-3", 3),
    ]),
  };
  el.lines = [burgers[0]!, { ...burgers[1]!, servedAt: at(59) }, burgers[2]!];
  await el.updateComplete;
  await expect.poll(() => opened(el)).toEqual([["burger-3", null, ["Serve 1"]]]);
  await tap(el, "[data-sent-serve=one]");
  expect(serves).toEqual([
    { items: [{ lineId: "burger-2", quantity: "1" }] },
    { items: [{ lineId: "burger-3", quantity: "1" }] },
  ]);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, ready),
      burgerDish("burger-2", 2, served),
      burgerDish("burger-3", 3, served),
    ]),
  };
  el.lines = [burgers[0]!, ...burgers.slice(1).map((line) => ({ ...line, servedAt: at(59) }))];
  await el.updateComplete;
  await expectClosed(el);
  await expect.poll(() => find(el, "[data-sent-serve]")).toBeNull();
});

it("follows what the row held when it was served from, not when it was opened", async () => {
  const el = await mount(sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2)]), {
    lines: burgers.slice(0, 2),
  });
  await tap(el, toggle("burger-1"));
  expect(opened(el)).toEqual([["burger-1", null, ["Serve 1", "Serve 2"]]]);
  const ready = { readyAt: at(55) };
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([burgerDish("burger-1", 1), burgerDish("burger-2", 2, ready)]),
  };
  await el.updateComplete;
  expect(opened(el)).toEqual([["burger-1", null, ["Serve 1"]]]);
  await tap(el, "[data-sent-serve=one]");
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, { servedQuantity: "1.000", servedAt: at(59) }),
      burgerDish("burger-2", 2, ready),
    ]),
  };
  el.lines = [{ ...burgers[0]!, servedAt: at(59) }, burgers[1]!];
  await el.updateComplete;
  await expectClosed(el);
  expect(find(el, "[data-fired-line=burger-2][data-open]")).toBeNull();
});

it("keeps the row open when the bill's new lines are drawn before its new current orders", async () => {
  const el = await mount(
    sentCurrent([
      burgerDish("burger-1", 1, { servedQuantity: "1.000", servedAt: at(50) }),
      burgerDish("burger-2", 2),
      burgerDish("burger-3", 3),
    ]),
    { lines: [{ ...burgers[0]!, servedAt: at(50), movable: false }, ...burgers.slice(1)] },
  );
  await tap(el, toggle("burger-2"));
  expect(opened(el)).toEqual([["burger-2", null, ["Serve 1", "Serve 2"]]]);
  await tap(el, "[data-sent-serve=one]");
  el.lines = [
    { ...burgers[0]!, servedAt: at(50), movable: false },
    { ...burgers[1]!, servedAt: at(59), movable: false },
    burgers[2]!,
  ];
  await el.updateComplete;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([
      burgerDish("burger-1", 1, { servedQuantity: "1.000", servedAt: at(50) }),
      burgerDish("burger-2", 2, { servedQuantity: "1.000", servedAt: at(59) }),
      burgerDish("burger-3", 3),
    ]),
  };
  await el.updateComplete;
  await expect.poll(() => opened(el)).toEqual([["burger-3", null, ["Serve 1"]]]);
});

it("Serve 1 until nothing is left closes the sheet, and the served dish's own has no Serve", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  await tap(el, toggle("bravas"));
  await tap(el, "[data-sent-serve=one]");
  const servedOf = (quantity: string) =>
    sentCurrent([
      sentDish("bravas", { quantity: "2.000", servedQuantity: quantity, servedAt: at(59) }),
    ]);
  el.snapshot = { ...el.snapshot!, current: servedOf("1.000") };
  await el.updateComplete;
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
  await tap(el, "[data-sent-serve=one]");
  el.snapshot = { ...el.snapshot!, current: servedOf("2.000") };
  await el.updateComplete;
  await expectClosed(el);
  await tap(el, toggle("bravas"));
  expect(find(el, `li[data-open] ${toggle("bravas")}`)).not.toBeNull();
  // A row of several dishes says Served on its box's line, beside More.
  expect(find(el, "li[data-open] .row-more")).toBeNull();
  await expect.element(find(el, "li[data-open] [data-sent-row]")!).toHaveAccessibleName(/Served/);
  expect(find(el, "li[data-open] [data-sent-serve]")).toBeNull();
  expect(find(el, "li[data-open] [data-sent-more]")).not.toBeNull();
});

it("keeps the box open with its buttons disabled while busy, and sends nothing", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  await tap(el, toggle("bravas"));
  details.length = 0;
  el.busy = true;
  // Before the list draws again, the buttons are not yet disabled.
  find(el, "[data-sent-serve=one]")!.click();
  await el.updateComplete;
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1", "Serve 2"]]]);
  const buttons = [
    ...root(el).querySelectorAll<
      HTMLElement & { disabled: boolean; updateComplete?: Promise<unknown> }
    >("li[data-open] [data-sent-serve]"),
  ];
  expect(buttons.map((button) => [button.localName, button.disabled])).toEqual([
    ["wt-button", true],
    ["wt-button", true],
  ]);
  for (const control of buttons) {
    await control.updateComplete;
    expect(control.shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  }
  for (const button of buttons) button.click();
  expect(serves).toEqual([]);
  expect(details).toEqual([]);
});

it("refuses a press from a button drawn before the row stopped being released", async () => {
  const el = await mount(sentCurrent([sentDish("bravas")]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  const one = find(el, "[data-sent-serve=one]")!;
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas", { released: false, firedAt: null })]),
  };
  one.click();
  expect(serves).toEqual([]);
});

const fired = (id: string, displayNumber: number, rows: CurrentOrderRow[]) =>
  sentGroup(id, rows, { state: "fired", firedAt: at(40), position: displayNumber, displayNumber });
it.each<[string, CurrentOrders, CurrentOrders]>([
  [
    "one fired group to another",
    sentCurrent(
      [],
      [fired("a", 1, [sentDish("bravas")]), fired("b", 2, [sentDish("water", { lineNo: 2 })])],
    ),
    sentCurrent(
      [],
      [fired("a", 1, []), fired("b", 2, [sentDish("water", { lineNo: 2 }), sentDish("bravas")])],
    ),
  ],
  [
    "the ungrouped dishes into a fired group",
    sentCurrent([sentDish("bravas")], [fired("b", 2, [sentDish("water", { lineNo: 2 })])]),
    sentCurrent([], [fired("b", 2, [sentDish("water", { lineNo: 2 }), sentDish("bravas")])]),
  ],
])(
  "refuses a press from a button drawn before its row moved from %s, and serves from the row where it is now drawn",
  async (_move, before, after) => {
    const el = await mount(before);
    const serves = collect(el, "serve-lines");
    await tap(el, toggle("bravas"));
    const one = find(el, "[data-sent-serve=one]")!;
    el.snapshot = { ...el.snapshot!, current: after };
    one.click();
    expect(serves).toEqual([]);
    await el.updateComplete;
    await expect.poll(() => opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
    expect(
      find(el, "li[data-open]")!.closest("[data-sent-section]")!.getAttribute("data-sent-section"),
    ).toBe("b");
    await tap(el, "[data-sent-serve=one]");
    expect(serves).toEqual([{ items: [{ lineId: "bravas", quantity: "1" }] }]);
  },
);

it("closes when the bill changes or no row holds its line any more", async () => {
  const el = await mount(sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]));
  await tap(el, toggle("bravas"));
  el.snapshot = { ...el.snapshot!, current: sentCurrent([sentDish("water", { lineNo: 2 })]) };
  await el.updateComplete;
  expect(opened(el)).toEqual([]);
  el.snapshot = {
    ...el.snapshot!,
    current: sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]),
  };
  await el.updateComplete;
  expect(opened(el)).toEqual([]);
  await tap(el, toggle("water"));
  el.billId = "b2";
  el.snapshot = { scope: "visit-1", billId: "b2", current: sentCurrent([]) };
  await el.updateComplete;
  el.billId = "b1";
  el.snapshot = {
    scope: "visit-1",
    billId: "b1",
    current: sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]),
  };
  await el.updateComplete;
  expect(opened(el)).toEqual([]);
});

it.each<[string, CurrentOrders]>([
  ["a ready dish", sentCurrent([sentDish("bravas", { readyAt: at(59) })])],
  [
    "a dish not yet released",
    sentCurrent([sentDish("bravas", { released: false, firedAt: null })]),
  ],
  [
    "a held dish",
    sentCurrent([], [sentGroup("g", [sentDish("bravas", { released: false, firedAt: null })])]),
  ],
  [
    "a served dish",
    sentCurrent([sentDish("bravas", { servedQuantity: "1.000", servedAt: at(59) })]),
  ],
])("holding %s opens its sheet once, and pressing the veil closes it", async (_row, data) => {
  const el = await mount(data);
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  const opens = collect(el, "sent-row-opened");
  const dish = find(el, toggle("bravas"))!;
  await expandSentDone(dish);
  let presses = 0;
  el.parentElement!.addEventListener("pointerdown", () => presses++);
  await userEvent.click(dish, { delay: 600 });
  await el.updateComplete;
  await expect.poll(() => opened(el).map(([line]) => line)).toEqual(["bravas"]);
  expect(opens).toHaveLength(1);
  expect(presses).toBe(1);
  const popup = openMenu(el)!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await userEvent.click(popup, { position: { x: 4, y: 4 } });
  await el.updateComplete;
  await expect.poll(() => opened(el)).toEqual([]);
  expect(opens).toHaveLength(1);
  expect(details).toMatchObject([{ lineId: "bravas" }]);
  expect(serves).toEqual([]);
});

it("holding a dish while busy opens its row, and serves nothing", async () => {
  const el = await mount(sentCurrent([sentDish("bravas")]), { busy: true });
  const serves = collect(el, "serve-lines");
  const opens = collect(el, "sent-row-opened");
  // A touch hold's release, which need not bring a click.
  pointer(find(el, toggle("bravas"))!, "pointerdown", 1);
  await new Promise((resolve) => setTimeout(resolve, 600));
  pointer(window, "pointerup", 1);
  await el.updateComplete;
  await expect.poll(() => opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
  expect(opens).toHaveLength(1);
  expect(serves).toEqual([]);
});

it("reads the count and Serve words in Spanish", async () => {
  setLocale("es");
  const el = await mount(
    sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
  );
  await tap(el, toggle("bravas"));
  expect(opened(el)).toEqual([["bravas", null, [serveN("1"), serveN("2")]]]);
  await expect
    .element(find(el, '[data-served-line="bravas"] [data-sent-row]')!)
    .toHaveAccessibleName(new RegExp(es["table.row_served"]));
});

const rectOf = (li: Element, selector: string) =>
  li.querySelector(selector)!.getBoundingClientRect();

it.each([390, 844, 1280])(
  "at %i wide opening the sheet leaves the row quantity and name in place",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([
        sentDish("bravas", { name: "water", quantity: "2.000" }),
        sentDish("water", { quantity: "2.000", lineNo: 2, note: "cold" }),
      ]),
    );
    await tap(el, toggle("water"));
    const closed = find(el, "[data-fired-line=bravas]")!;
    const open = find(el, "li[data-open]")!;
    for (const cell of [".row-qty", ".row-name"]) {
      const moved = rectOf(open, cell).left - rectOf(closed, cell).left;
      expect(Math.abs(moved), cell).toBeLessThanOrEqual(0.5);
    }
  },
);

it.each([390, 844, 1280])(
  "at %i wide an opened row's price ends where a closed row's does",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]));
    await tap(el, toggle("water"));
    const closed = rectOf(find(el, "[data-fired-line=bravas]")!, ".row-price");
    const open = rectOf(find(el, "li[data-open]")!, ".row-price");
    expect(Math.abs(open.right - closed.right)).toBeLessThanOrEqual(0.5);
  },
);

it.each([390, 844, 1280])(
  "at %i wide the price sits on the name's first line, closed or open, its foot level with the name's",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([
        sentDish("croquettes", { quantity: "3.000", servedQuantity: "1.000", note: "no salt" }),
        sentDish("water", {
          lineNo: 2,
          quantity: "2.000",
          servedQuantity: "2.000",
          servedAt: at(50),
        }),
        sentDish("sirloin", { lineNo: 3, quantity: "2.000" }),
      ]),
    );
    const onNameLine = (line: string) => {
      const li = find(el, toggle(line))!.closest("li")!;
      const name = rectOf(li, ".row-name");
      const price = rectOf(li, ".row-price");
      expect(price.top, line).toBeGreaterThanOrEqual(name.top - 0.5);
      expect(Math.abs(price.bottom - name.bottom), line).toBeLessThanOrEqual(1.5);
    };
    for (const line of ["croquettes", "water", "sirloin"]) onNameLine(line);
    for (const line of ["croquettes", "water", "sirloin"]) {
      await tap(el, toggle(line));
      expect(find(el, toggle(line))!.closest("li")!.hasAttribute("data-open")).toBe(true);
      onNameLine(line);
    }
  },
);

/** A list as wide as an upright 800 px till's, in the phone font, its rows' boxes 257.6 wide. */
async function inUprightTill(el: Panel) {
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  el.parentElement!.style.width = "273.6px";
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  placeGlyphsFractionally(el.shadowRoot!);
  await el.updateComplete;
}
const nameLines = (li: Element) => textRects(li.querySelector(".product-name")!);

it.each([
  ["en", "Slow-roasted Iberian pork cheeks with potato puree"],
  ["es", "Slow-roasted Iberian pork cheeks on a bed of mashed potato"],
  ["es", "Homemadeacornfedhamcroquettes"],
] as const)(
  "in %s, in an upright 800 px till's box, a long name (%s) wraps a --wt-space-2 short of the price, closed or open",
  async (locale, dish) => {
    setLocale(locale);
    const el = await mount(
      sentCurrent([sentDish("long", { name: dish, quantity: "3.000", servedQuantity: "1.000" })]),
    );
    await inUprightTill(el);
    const li = find(el, toggle("long"))!.closest("li")!;
    const space2 = Number.parseFloat(getComputedStyle(li).getPropertyValue("--wt-space-2"));
    expect(space2).toBeGreaterThan(0);
    const gap = () => {
      const words = nameLines(li);
      expect(words.length).toBeGreaterThan(1);
      return rectOf(li, ".row-price").left - Math.max(...words.map((rect) => rect.right));
    };
    expect(gap()).toBeGreaterThanOrEqual(space2 - 0.5);
    await tap(el, toggle("long"));
    expect(li.hasAttribute("data-open")).toBe(true);
    expect(li.getBoundingClientRect().width).toBeCloseTo(273.6, 1);
    expect(gap()).toBeGreaterThanOrEqual(space2 - 0.5);
  },
);

it.each([
  ["en", "€15.60", "€5.50"],
  ["es", "15,60 €", "5,50 €"],
] as const)(
  "in %s, in an upright 800 px till's box, opened Croquettes and closed Almond cake keep their names on one line",
  async (locale, croquettes, cake) => {
    setLocale(locale);
    const el = await mount(
      sentCurrent([
        sentDish("croquettes", {
          name: "Croquettes",
          quantity: "3.000",
          servedQuantity: "1.000",
          netAmount: "23.40",
        }),
        sentDish("cake", { name: "Almond cake", lineNo: 2, netAmount: "5.50" }),
      ]),
    );
    await inUprightTill(el);
    await tap(el, toggle("croquettes"));
    const open = find(el, "li[data-open]")!;
    const closed = find(el, toggle("cake"))!.closest("li")!;
    expect(open.getBoundingClientRect().width).toBeCloseTo(273.6, 1);
    expect(text(open.querySelector(".row-price")!)).toBe(croquettes);
    expect(text(closed.querySelector(".row-price")!)).toBe(cake);
    expect(nameLines(open)).toHaveLength(1);
    expect(nameLines(closed)).toHaveLength(1);
  },
);

it("opening a split row keeps its own count and its kitchen note in place", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", note: "no salt" }),
    ]),
  );
  const li = find(el, "[data-fired-line=bravas]")!;
  const quantity = () => text(li.querySelector(".row-qty")!);
  const under = () => {
    const name = rectOf(li, ".row-name");
    const second = rectOf(li, ".row-more");
    return [second.left - name.left, second.top - name.bottom];
  };
  expect(quantity()).toBe("× 2");
  expect(text(find(el, "[data-served-line=bravas] .row-name")!)).toBe("bravas");
  const closed = under();
  expect(text(li.querySelector(".row-more")!)).toBe("no salt");
  await tap(el, toggle("bravas"));
  expect(li.hasAttribute("data-open")).toBe(true);
  expect(quantity()).toBe("× 2");
  expect(text(li.querySelector(".row-more")!)).toBe("no salt");
  expect(li.querySelector(".row-note")).toBeNull();
  expect(li.querySelector("[data-sent-open-count], .sent-open-count")).toBeNull();
  const open = under();
  expect(Math.abs(open[0]! - closed[0]!)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(open[1]! - closed[1]!)).toBeLessThanOrEqual(0.5);
});

it.each([390, 1280])(
  "at %i wide Serve 1 and Serve all are equal buttons in the dish sheet",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
    );
    await tap(el, toggle("bravas"));
    const li = find(el, "li[data-open]")!;
    const space2 = Number.parseFloat(getComputedStyle(li).getPropertyValue("--wt-space-2"));
    expect(space2).toBeGreaterThan(0);
    const serves = [...li.querySelectorAll<HTMLElement>("[data-sent-serve]")];
    expect(serves.map(text)).toEqual(["Serve 1", "Serve 2"]);
    expect(serves.map((serve) => serve.getAttribute("variant"))).toEqual(["primary", "secondary"]);
    for (const serve of serves) {
      const button = serve.shadowRoot!.querySelector("button")!;
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    const [one, rest] = serves.map((serve) => serve.getBoundingClientRect());
    expect(Math.abs(one!.width - rest!.width)).toBeLessThanOrEqual(0.5);
    expect(rest!.left - one!.right).toBeCloseTo(space2, 1);
  },
);

it("tapping the dish opens the sheet and asks for details without serving", async () => {
  const el = await mount(
    sentCurrent([
      burgerDish("burger-3", 3),
      burgerDish("burger-1", 1, { servedQuantity: "1.000", servedAt: at(50) }),
      burgerDish("burger-2", 2),
    ]),
    { lines: burgers },
  );
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  await tap(el, toggle("burger-2"));
  const more = find(el, "li[data-open] [data-sent-more]") as HTMLElement & {
    bottomSheet: boolean;
    icon: string;
    updateComplete: Promise<unknown>;
  };
  expect(more.bottomSheet).toBe(true);
  expect(more.getAttribute("sheet-label")).toBe("Burger\u00a0×\u00a02");
  expect(more.querySelector("[slot=opener]")?.getAttribute("aria-haspopup")).toBe("dialog");
  const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  expect(details).toEqual([
    {
      lineId: "burger-2",
      workingOrderId: "b1",
      kind: "fired",
      lineIds: ["burger-2", "burger-3"],
      servedLineIds: ["burger-1"],
    },
  ]);
  expect(serves).toEqual([]);
});

it.each(["en", "es"] as const)(
  "in %s at 390 wide, a sheet action keeps the row inset and the gap beside its icon",
  async (locale) => {
    setLocale(locale);
    await page.viewport(390, 844);
    const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]), {
      sheetFor: (row) =>
        sentDishSheet({
          row: row.lead.row,
          line: undefined,
          extraLine: () => undefined,
          group: undefined,
          station: undefined,
          quantity: row.lead.row.quantity,
          price: "",
          state: nothing,
          served: undefined,
          allergy: undefined,
          disabled: false,
          choices: [{ action: "change", act: () => {} }],
        }),
    });
    await tap(el, toggle("bravas"));
    const more = find(el, "li[data-open] [data-sent-more]") as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    await more.updateComplete;
    const sheet = actionSheetPart(more.shadowRoot!);
    const style = getComputedStyle(sheet);
    const edge = sheet.getBoundingClientRect().left + sheet.clientLeft;
    const start = Number.parseFloat(style.getPropertyValue("--wt-menu-row-padding-start"));
    const space3 = Number.parseFloat(style.getPropertyValue("--wt-space-3"));
    expect(start).toBeGreaterThan(0);
    expect(space3).toBeGreaterThan(0);
    const choice = more.querySelector<HTMLElement>("[data-sent-line-change]")!;
    const icon = choice.querySelector("wt-icon")!.getBoundingClientRect();
    expect(icon.left - edge).toBeCloseTo(start, 1);
    const words = choice
      .querySelector("wt-menu-row")!
      .shadowRoot!.querySelector(".label")!
      .getBoundingClientRect();
    expect(words.left - icon.right).toBeCloseTo(space3, 1);
  },
);

it("names the dish's sheet in Spanish", async () => {
  setLocale("es");
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  await tap(el, toggle("bravas"));
  expect(openMenu(el)?.getAttribute("sheet-label")).toBe("bravas\u00a0×\u00a02");
});

it.each([390, 844, 1280])(
  "at %i wide the quantity sits on the name's first line, closed or open, so opening a row does not move it",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([
        sentDish("croquettes", { quantity: "3.000", servedQuantity: "1.000" }),
        sentDish("water", {
          lineNo: 2,
          quantity: "2.000",
          servedQuantity: "2.000",
          servedAt: at(50),
        }),
        sentDish("sirloin", { lineNo: 3, quantity: "2.000" }),
      ]),
    );
    const top = (li: Element, cell: string) => rectOf(li, cell).top;
    for (const line of ["croquettes", "water", "sirloin"]) {
      const li = find(el, toggle(line))!.closest("li")!;
      expect(Math.abs(top(li, ".row-qty") - top(li, ".row-name")), line).toBeLessThanOrEqual(0.5);
    }
    const croquettes = find(el, toggle("croquettes"))!.closest("li")!;
    const closed = top(croquettes, ".row-qty") - top(croquettes, ".row-text");
    await tap(el, toggle("croquettes"));
    expect(croquettes.hasAttribute("data-open")).toBe(true);
    expect(
      Math.abs(top(croquettes, ".row-qty") - top(croquettes, ".row-name")),
    ).toBeLessThanOrEqual(0.5);
    const open = top(croquettes, ".row-qty") - top(croquettes, ".row-text");
    expect(Math.abs(open - closed)).toBeLessThanOrEqual(0.5);
  },
);

it.each([
  { width: 800, screen: "an upright till" },
  { width: 844, screen: "a sideways phone" },
  { width: 390, screen: "an upright phone" },
])("in Spanish, at $width px ($screen), the Serve choices fit in the sheet", async ({ width }) => {
  setLocale("es");
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  const el = await mount(sentCurrent([sentDish("croquetas", { quantity: "12.000" })]));
  await page.viewport(width, 800);
  el.parentElement!.style.width = `${width}px`;
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  await tap(el, toggle("croquetas"));
  const li = find(el, "li[data-open]")!;
  expect(getComputedStyle(li).fontFamily).toBe(PHONE_FONT);
  const serves = [...li.querySelectorAll<HTMLElement>("[data-sent-serve]")];
  expect(serves.map(text)).toEqual([serveN("1"), serveN("12")]);
  for (const serve of serves) {
    const button = serve.shadowRoot!.querySelector("button")!;
    expect(button.getBoundingClientRect().height).toBe(44);
    expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
  }
});
