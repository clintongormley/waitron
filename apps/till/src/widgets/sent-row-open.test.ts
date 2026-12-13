import { actionSheetPart } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { type LitElement, nothing } from "lit";
import type { CurrentOrderRow, CurrentOrders, TabLine } from "../api/kitchen-api.js";
import { es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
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
/** The open row's More trigger, which opens the dish's ⋮ sheet. */
async function moreTrigger(el: Panel): Promise<HTMLButtonElement> {
  const more = find(el, "li[data-open] [data-sent-more]") as LitElement;
  await more.updateComplete;
  return more.shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!;
}
const serveN = (n: string) => es["table.row_serve_n"].replace("{n}", n);
async function tap(el: Panel, selector: string) {
  const target = find(el, selector)!;
  await expandSentDone(target);
  await userEvent.click(page.elementLocator(target));
  await el.updateComplete;
}
function collect(el: Panel, name: string) {
  const calls: unknown[] = [];
  el.addEventListener(name, (event) => calls.push((event as CustomEvent).detail));
  return calls;
}
/** The open row's line id, its second line (where the count is) and its Serve buttons' words. */
const opened = (el: Panel) =>
  [...root(el).querySelectorAll<HTMLElement>("li[data-open]")].map((li) => [
    li.querySelector("[data-sent-row]")!.getAttribute("data-sent-row"),
    li.querySelector(".row-more") && text(li.querySelector(".row-more")!),
    [...li.querySelectorAll("[data-sent-serve]")].map(text),
  ]);

it("a tap opens one row, a second tap closes it, and a tap on another row moves the box", async () => {
  const el = await mount(sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]));
  expect(find(el, toggle("bravas"))!.getAttribute("aria-expanded")).toBe("false");
  await tap(el, toggle("bravas"));
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
  expect(find(el, toggle("bravas"))!.getAttribute("aria-expanded")).toBe("true");
  await tap(el, toggle("water"));
  expect(opened(el)).toEqual([["water", null, ["Serve 1"]]]);
  expect(find(el, toggle("bravas"))!.getAttribute("aria-expanded")).toBe("false");
  await tap(el, toggle("water"));
  expect(opened(el)).toEqual([]);
});

it("a tap serves nothing on its own", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const serves = collect(el, "serve-lines");
  await tap(el, toggle("bravas"));
  await tap(el, toggle("bravas"));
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
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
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
  expect(text(find(line, "[data-served-line=bravas] .row-qty")!)).toBe("1");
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
  expect(text(find(portions, "[data-served-line=burger-1] .row-qty")!)).toBe("1");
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

it("draws a measured dish's unit after its quantity, and starts every dish's name at one place, a gap after the longest quantity", async () => {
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
  expect([qty("juice"), qty("ham"), qty("croquettes")]).toEqual(["250 ml", "0.35 kg", "2"]);
  const nameStarts = () =>
    ["juice", "ham", "croquettes", "bravas"].map(
      (line) => li(line).querySelector(".product-name")!.getBoundingClientRect().left,
    );
  const names = nameStarts();
  expect(names).toEqual(names.map(() => names[0]));
  // The column leaves room for an open dish's bold quantity, so the gap is measured in bold: how
  // much wider bold is depends on the machine's font.
  const ends = ["juice", "ham"].map((line) => {
    const cell = li(line).querySelector<HTMLElement>(".row-qty")!;
    cell.style.fontWeight = "var(--wt-font-weight-bold)";
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.setEndBefore(cell.querySelector(".row-sizer")!);
    return range.getBoundingClientRect().right;
  });
  expect(nameStarts()).toEqual(names);
  expect(names[0]! - Math.max(...ends)).toBeCloseTo(4, 0);
  await tap(el, toggle("juice"));
  expect(find(el, "li[data-open] [data-sent-more]")!.getAttribute("sheet-label")).toBe(
    "250 ml juice",
  );
});

it("starts a name 28 px into the row in an order without a unit, also once its dish with one has gone", async () => {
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
  for (const indent of indents()) expect(indent).toBeCloseTo(28, 1);
  await show([
    ...counted,
    sentDish("salad", { countsWholePortions: false, unitName: { en: "rac" }, lineNo: 3 }),
  ]);
  for (const indent of indents()) expect(indent).toBeGreaterThan(34);
  await show(counted);
  for (const indent of indents()) expect(indent).toBeCloseTo(28, 1);
});

it.each([390, 1280])(
  "at %i wide a served unit is announced and the Serve buttons start under the name",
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
        .toHaveAccessibleName(new RegExp(`^1 ${unit} ?salad.*Served`, "u"));
      const left = (within: Element, selector: string) =>
        within.querySelector(selector)!.getBoundingClientRect().left;
      await tap(el, toggle("bravas"));
      const box = find(el, "li[data-open]")!;
      expect(left(box, "[data-sent-serve=one]"), unit).toBeCloseTo(left(box, ".product-name"), 0);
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
  expect(name.left - range.getBoundingClientRect().right).toBeGreaterThanOrEqual(4);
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
  expect(text(find(el, "[data-served-line=bravas] .row-qty")!)).toBe("1");
});

const focused = (el: Panel) => root(el).activeElement as HTMLElement | null;
async function keyboardServe(el: Panel) {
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
  await userEvent.tab();
  expect(focused(el)?.dataset.sentServe).toBe("one");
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

it("follows the open row with keyboard focus while it has dishes left, then focuses More on the served row", async () => {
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
  await userEvent.tab();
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
  expect(opened(el)).toEqual([["burger-2", null, []]]);
  expect(focused(el)).toBe(find(el, '[data-served-line="burger-2"] [data-sent-more]'));
  expect(
    find(el, '[data-fired-line="burger-1"] [data-sent-row]')?.getAttribute("aria-expanded"),
  ).toBe("false");
  expect(serves).toEqual([
    { items: [{ lineId: "burger-2", quantity: "1" }] },
    { items: [{ lineId: "burger-3", quantity: "1" }] },
  ]);
});

it("moves keyboard focus to the More button once nothing is left to serve", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  find(el, toggle("bravas"))!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await userEvent.tab();
  await userEvent.tab();
  expect(focused(el)?.dataset.sentServe).toBe("rest");
  await keyboardServe(el);
  await served(
    el,
    sentCurrent([
      sentDish("bravas", { quantity: "2.000", servedQuantity: "2.000", servedAt: at(59) }),
    ]),
  );
  expect(find(el, "li[data-open] [data-sent-serve]")).toBeNull();
  const more = find(el, "li[data-open] [data-sent-more]")!;
  expect(focused(el)).toBe(more);
  expect(more.shadowRoot!.activeElement).toBe(
    more.shadowRoot!.querySelector("button[part=trigger]"),
  );
});

it("leaves keyboard focus where the person moves it after a serve that did not land", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  find(el, toggle("bravas"))!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await userEvent.tab();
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

it("lets go of keyboard focus once the pointer presses elsewhere on the page", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "3.000" })]));
  const block = outside();
  try {
    find(el, toggle("bravas"))!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    await userEvent.tab();
    await keyboardServe(el);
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
    await userEvent.tab();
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

it("a wholly served row, a held row and a row not yet released open with no Serve, More on the dish's line after its price, the box that line alone", async () => {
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
    const controls = [...li.querySelector("[data-sent-open]")!.children];
    expect(controls).toEqual([li.querySelector("[data-sent-more]")]);
    const more = controls[0]!.getBoundingClientRect();
    const row = rectOf(li, "[data-sent-row]");
    const name = rectOf(li, ".row-name");
    expect(Math.abs(more.top + more.bottom - name.top - name.bottom) / 2, line).toBeLessThanOrEqual(
      1.5,
    );
    expect(more.left, line).toBeGreaterThanOrEqual(rectOf(li, ".row-price").right - 0.5);
    const style = getComputedStyle(li);
    const box = li.getBoundingClientRect();
    expect(more.top, line).toBeGreaterThanOrEqual(
      box.top + Number.parseFloat(style.borderTopWidth),
    );
    expect(more.bottom, line).toBeLessThanOrEqual(
      box.bottom - Number.parseFloat(style.borderBottomWidth),
    );
    const borders =
      Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
    // No line of its own: raised to the name's line, More can push the box past the dish line by
    // a few pixels, never by a line.
    expect(box.height - borders, line).toBeGreaterThanOrEqual(row.height - 0.5);
    expect(box.height - borders, line).toBeLessThan(row.height + more.height / 2);
  }
});

/** The span, across and down through its middle, where a point hits More's trigger or what it
 * draws, probed a pixel at a time out to `reach` past its drawn box. */
function tapArea(more: Element, trigger: HTMLElement, reach: number): DOMRect {
  const visible = trigger.getBoundingClientRect();
  const hits = (x: number, y: number) => {
    const hit = more.shadowRoot!.elementFromPoint(x, y);
    return hit !== null && trigger.contains(hit);
  };
  const middleY = (visible.top + visible.bottom) / 2;
  const middleX = (visible.left + visible.right) / 2;
  let left = middleX;
  while (left > visible.left - reach && hits(left - 1, middleY)) left -= 1;
  let right = middleX;
  while (right < visible.right + reach && hits(right + 1, middleY)) right += 1;
  let top = middleY;
  while (top > visible.top - reach && hits(middleX, top - 1)) top -= 1;
  let bottom = middleY;
  while (bottom < visible.bottom + reach && hits(middleX, bottom + 1)) bottom += 1;
  return new DOMRect(left, top, right - left, bottom - top);
}

it.each([
  [390, 800],
  [844, 390],
  [800, 1280],
  [1280, 800],
])(
  "at %ix%i an opened held or served row's price ends where a closed row's does, More's dots and ring inside the box and its tap area clear of the price and every other control",
  async (width, height) => {
    await page.viewport(width, height);
    const el = await mount(
      sentCurrent(
        [
          sentDish("bravas"),
          sentDish("done", { servedQuantity: "1.000", servedAt: at(50), lineNo: 2 }),
        ],
        [sentGroup("g", [sentDish("held", { released: false, firedAt: null, lineNo: 3 })])],
      ),
    );
    const closed = rectOf(find(el, "[data-fired-line=bravas]")!, ".row-price");
    for (const line of ["done", "held"]) {
      await tap(el, toggle(line));
      const li = find(el, "li[data-open]")!;
      const price = rectOf(li, ".row-price");
      expect(Math.abs(price.right - closed.right), line).toBeLessThanOrEqual(1);
      const more = li.querySelector("[data-sent-more]")!;
      const trigger = more.shadowRoot!.querySelector<HTMLElement>("button[part=trigger]")!;
      const area = tapArea(more, trigger, 60);
      expect(area.width, line).toBeGreaterThanOrEqual(43);
      expect(area.height, line).toBeGreaterThanOrEqual(43);
      expect(area.right, line).toBeLessThanOrEqual(innerWidth);
      for (const each of textRects(li.querySelector(".row-price")!))
        expect(each.right, line).toBeLessThanOrEqual(area.left + 0.5);
      const others = [
        ...root(el).querySelectorAll<HTMLElement>("button, wt-button, wt-row-actions"),
      ].filter((each) => each !== more);
      for (const other of others) {
        const box = other.getBoundingClientRect();
        if (box.width === 0) continue;
        const apart =
          box.right <= area.left + 0.5 ||
          box.left >= area.right - 0.5 ||
          box.bottom <= area.top + 0.5 ||
          box.top >= area.bottom - 0.5;
        expect(apart, `${line}: ${other.outerHTML.slice(0, 60)}`).toBe(true);
      }
      const style = getComputedStyle(li);
      const box = li.getBoundingClientRect();
      const inner = {
        left: box.left + Number.parseFloat(style.borderLeftWidth),
        right: box.right - Number.parseFloat(style.borderRightWidth),
        top: box.top + Number.parseFloat(style.borderTopWidth),
        bottom: box.bottom - Number.parseFloat(style.borderBottomWidth),
      };
      const drawn = trigger.querySelector("wt-icon")!.getBoundingClientRect();
      expect(drawn.left, line).toBeGreaterThanOrEqual(price.right - 0.5);
      expect(drawn.right, line).toBeLessThanOrEqual(inner.right + 0.5);
      trigger.focus();
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
      expect(trigger.matches(":focus-visible"), line).toBe(true);
      const ring = getComputedStyle(trigger);
      const reach = Number.parseFloat(ring.outlineOffset) + Number.parseFloat(ring.outlineWidth);
      const visible = trigger.getBoundingClientRect();
      const space1 = Number.parseFloat(style.getPropertyValue("--wt-space-1"));
      expect(visible.right + reach, line).toBeLessThanOrEqual(inner.right - space1 + 0.5);
      expect(visible.left - reach, line).toBeGreaterThanOrEqual(price.right - 0.5);
      expect(visible.top - reach, line).toBeGreaterThanOrEqual(inner.top - 0.5);
      expect(visible.bottom + reach, line).toBeLessThanOrEqual(inner.bottom + 0.5);
    }
  },
);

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
  ["after the row closed", (el) => tap(el, toggle("bravas"))],
  [
    "after the row closed and opened again",
    async (el) => {
      await tap(el, toggle("bravas"));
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
  const details = collect(el, "sent-line-info");
  await tap(el, toggle("bravas"));
  const one = find(el, "[data-sent-serve=one]")!;
  const info = await moreTrigger(el);
  const drawn = change(el);
  if (drawn !== undefined) await drawn;
  one.click();
  info.click();
  expect(serves).toEqual([]);
  expect(details).toEqual([]);
});

it("follows the open row when Serve 1 splits the portion and keeps the served row open at the end", async () => {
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
  expect(opened(el)).toEqual([["burger-3", null, ["Serve 1"]]]);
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
  expect(opened(el)).toEqual([["burger-2", null, []]]);
  expect(find(el, "[data-sent-serve]")).toBeNull();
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
  expect(opened(el)).toEqual([["burger-1", null, []]]);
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
  expect(opened(el)).toEqual([["burger-3", null, ["Serve 1"]]]);
});

it("Serve 1 until nothing is left keeps the same row open, with no Serve", async () => {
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
  expect(find(el, `li[data-open] ${toggle("bravas")}`)).not.toBeNull();
  // A row of several dishes says Served on its box's line, beside More.
  expect(find(el, "li[data-open] .row-more")).toBeNull();
  expect(text(find(el, "li[data-open] [data-sent-open-state]")!)).toBe("Served");
  expect(find(el, "li[data-open] [data-sent-serve]")).toBeNull();
  expect(find(el, "li[data-open] [data-sent-more]")).not.toBeNull();
});

it("keeps the box open with its buttons disabled while busy, and sends nothing", async () => {
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  await tap(el, toggle("bravas"));
  const info = await moreTrigger(el);
  el.busy = true;
  // Before the list draws again, the buttons are not yet disabled.
  find(el, "[data-sent-serve=one]")!.click();
  info.click();
  await el.updateComplete;
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1", "Serve 2"]]]);
  const buttons = [
    ...root(el).querySelectorAll<
      HTMLElement & { disabled: boolean; updateComplete?: Promise<unknown> }
    >("li[data-open] :is([data-sent-serve], [data-sent-more])"),
  ];
  expect(buttons.map((button) => [button.localName, button.disabled])).toEqual([
    ["wt-button", true],
    ["wt-button", true],
    ["wt-row-actions", true],
  ]);
  for (const control of buttons.slice(0, 3)) {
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
    expect(opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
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
])("holding %s opens its row once, and holding it again closes it", async (_row, data) => {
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
  expect(opened(el).map(([line]) => line)).toEqual(["bravas"]);
  expect(opens).toHaveLength(1);
  expect(presses).toBe(1);
  await userEvent.click(dish, { delay: 600 });
  await el.updateComplete;
  expect(opened(el)).toEqual([]);
  expect(opens).toHaveLength(1);
  expect(details).toEqual([]);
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
  expect(opened(el)).toEqual([["bravas", null, ["Serve 1"]]]);
  expect(opens).toHaveLength(1);
  expect(serves).toEqual([]);
});

it("draws the opened row as the new rows' box, its text in full colour and weight", async () => {
  const el = await mount(
    sentCurrent([
      sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000", readyAt: at(59) }),
    ]),
  );
  const li = find(el, "[data-fired-line=bravas]")!;
  const closedQty = getComputedStyle(li.querySelector(".row-qty")!).fontWeight;
  await tap(el, toggle("bravas"));
  const style = getComputedStyle(li);
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-primary)";
  probe.style.backgroundColor = "var(--wt-color-surface)";
  probe.style.borderRadius = "var(--wt-radius-md)";
  probe.style.marginTop = "var(--wt-space-1)";
  probe.style.marginLeft = "var(--wt-space-2)";
  probe.style.fontWeight = "var(--wt-font-weight-bold)";
  probe.style.outlineColor = "var(--wt-color-text)";
  root(el).append(probe);
  const want = getComputedStyle(probe);
  expect(style.borderTopWidth).toBe("2px");
  expect(style.borderTopColor).toBe(want.color);
  expect(style.borderBottomColor).toBe(want.color);
  expect(style.borderTopLeftRadius).toBe(want.borderRadius);
  expect(style.backgroundColor).toBe(want.backgroundColor);
  expect(style.marginTop).toBe(want.marginTop);
  expect(style.marginLeft).toBe(want.marginLeft);
  expect(style.color).toBe(want.outlineColor);
  const qty = getComputedStyle(li.querySelector(".row-qty")!).fontWeight;
  expect(qty).toBe(want.fontWeight);
  expect(qty).not.toBe(closedQty);
  const serves = [...li.querySelectorAll<HTMLElement>("[data-sent-serve]")];
  expect(serves).toHaveLength(2);
  for (const serve of serves) {
    const button = serve.shadowRoot!.querySelector("button")!;
    expect(button.getBoundingClientRect().height).toBe(44);
    expect(getComputedStyle(button).fontWeight).toBe(want.fontWeight);
  }
  const trigger = li
    .querySelector("[data-sent-more]")!
    .shadowRoot!.querySelector("button[part=trigger]")!
    .getBoundingClientRect();
  expect([trigger.width, trigger.height]).toEqual([44, 44]);
  const count = getComputedStyle(li.querySelector(".row-more")!);
  expect(count.color).not.toBe(want.outlineColor);
  probe.remove();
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

it.each([390, 844, 1280])(
  "at %i wide More ends at the box's border, the price keeps the closed rows' end, and Serve 1 starts under the name",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
    );
    await tap(el, toggle("bravas"));
    const li = find(el, "li[data-open]")!;
    const gap = Number.parseFloat(getComputedStyle(li).getPropertyValue("--wt-space-2"));
    expect(gap).toBeGreaterThan(0);
    const box = li.getBoundingClientRect();
    const inner = box.right - Number.parseFloat(getComputedStyle(li).borderRightWidth);
    const more = li.querySelector("[data-sent-more]")!.getBoundingClientRect();
    expect(Math.abs(inner - more.right)).toBeLessThanOrEqual(0.5);
    // The price keeps the closed rows' end column: a tap's width in from the row's edge.
    const tapMin = Number.parseFloat(getComputedStyle(li).getPropertyValue("--wt-tap-min"));
    const border = Number.parseFloat(getComputedStyle(li).borderRightWidth);
    const price = li.querySelector(".row-price")!.getBoundingClientRect();
    expect(inner - price.right).toBeGreaterThanOrEqual(tapMin - gap - border - 0.5);
    expect(inner - price.right).toBeLessThanOrEqual(tapMin - gap - border + 0.5);
    const name = li.querySelector(".row-name")!.getBoundingClientRect();
    const one = li.querySelector("[data-sent-serve=one]")!.getBoundingClientRect();
    expect(Math.abs(one.left - name.left)).toBeLessThanOrEqual(0.5);
  },
);

const rectOf = (li: Element, selector: string) =>
  li.querySelector(selector)!.getBoundingClientRect();

it.each([390, 844, 1280])(
  "at %i wide an opened row's quantity and name stay where a closed row's are, moved by the border alone",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(sentCurrent([sentDish("bravas"), sentDish("water", { lineNo: 2 })]));
    await tap(el, toggle("water"));
    const closed = find(el, "[data-fired-line=bravas]")!;
    const open = find(el, "li[data-open]")!;
    const border = Number.parseFloat(getComputedStyle(open).borderLeftWidth);
    expect(border).toBeGreaterThan(0);
    for (const cell of [".row-qty", ".row-name"]) {
      const moved = rectOf(open, cell).left - rectOf(closed, cell).left;
      expect(moved, cell).toBeGreaterThanOrEqual(border - 0.5);
      expect(moved, cell).toBeLessThanOrEqual(border + 0.5);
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

it("draws the Serve buttons straight under the dish's line, with --wt-space-2 under them", async () => {
  await page.viewport(390, 800);
  const el = await mount(
    sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
  );
  await tap(el, toggle("bravas"));
  const li = find(el, "li[data-open]")!;
  const token = (name: string) => {
    const value = Number.parseFloat(getComputedStyle(li).getPropertyValue(name));
    expect(value, name).toBeGreaterThan(0);
    return value;
  };
  const space2 = token("--wt-space-2");
  const line = rectOf(li, "[data-sent-row]");
  const inner =
    li.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(li).borderBottomWidth);
  for (const selector of ["[data-sent-serve=one]", "[data-sent-serve=rest]", "[data-sent-more]"]) {
    const control = rectOf(li, selector);
    expect(control.top - line.bottom, selector).toBeCloseTo(0, 1);
    expect(inner - control.bottom, selector).toBeCloseTo(space2, 1);
  }
});

it.each([390, 800, 1280])(
  "at %i wide an opened part-served row's dish line is a tap and --wt-space-2 tall, its text centred in it, so the box is 108 tall",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
    );
    await tap(el, toggle("bravas"));
    const li = find(el, "li[data-open]")!;
    const style = getComputedStyle(li);
    const token = (name: string) => {
      const value = Number.parseFloat(style.getPropertyValue(name));
      expect(value, name).toBeGreaterThan(0);
      return value;
    };
    const line = rectOf(li, "[data-sent-row]");
    expect(line.height).toBeCloseTo(token("--wt-tap-min") + token("--wt-space-2"), 1);
    const text = rectOf(li, "[data-sent-row] .row-text");
    expect(Math.abs(text.top - line.top - (line.bottom - text.bottom))).toBeLessThanOrEqual(1.5);
    const borders =
      Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
    expect(li.getBoundingClientRect().height).toBeCloseTo(
      borders + line.height + rectOf(li, "[data-sent-serve=one]").height + token("--wt-space-2"),
      1,
    );
  },
);

it.each([390, 844, 1280])(
  "at %i wide the price sits on the name's first line, closed or open, its foot level with the name's",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([
        sentDish("croquettes", { quantity: "3.000", servedQuantity: "1.000", note: "no salt" }),
        sentDish("water", { lineNo: 2, servedQuantity: "1.000", servedAt: at(50) }),
        sentDish("sirloin", { lineNo: 3 }),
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
    expect(li.getBoundingClientRect().width).toBeCloseTo(257.6, 1);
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
    expect(open.getBoundingClientRect().width).toBeCloseTo(257.6, 1);
    expect(text(open.querySelector(".row-price")!)).toBe(croquettes);
    expect(text(closed.querySelector(".row-price")!)).toBe(cake);
    expect(nameLines(open)).toHaveLength(1);
    expect(nameLines(closed)).toHaveLength(1);
  },
);

it.each(["part-served", "served"] as const)(
  "a %s row's More draws its keyboard focus ring inside the box, a --wt-space-1 clear of its border",
  async (kind) => {
    await page.viewport(390, 800);
    const el = await mount(
      sentCurrent([
        sentDish(
          "bravas",
          kind === "served"
            ? { quantity: "2.000", servedQuantity: "2.000", servedAt: at(50) }
            : { quantity: "3.000", servedQuantity: "1.000" },
        ),
      ]),
    );
    await tap(el, toggle("bravas"));
    const li = find(el, "li[data-open]")!;
    const trigger = li
      .querySelector("[data-sent-more]")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!;
    trigger.focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
    expect(trigger.matches(":focus-visible")).toBe(true);
    const ring = getComputedStyle(trigger);
    const width = Number.parseFloat(ring.outlineWidth);
    expect(ring.outlineStyle).not.toBe("none");
    expect(width).toBeGreaterThan(0);
    const space1 = Number.parseFloat(getComputedStyle(li).getPropertyValue("--wt-space-1"));
    expect(space1).toBeGreaterThanOrEqual(2);
    const reach = Number.parseFloat(ring.outlineOffset) + width;
    const box = li.getBoundingClientRect();
    const inner = box.right - Number.parseFloat(getComputedStyle(li).borderRightWidth);
    const gap = inner - (trigger.getBoundingClientRect().right + reach);
    expect(gap).toBeGreaterThanOrEqual(space1 - 0.5);
    expect(gap).toBeLessThanOrEqual(space1 + 0.5);
  },
);

/** A colour or length as the page computes `value`, read from a probe in the panel. */
function computed(el: Panel, property: "color" | "marginTop", value: string): string {
  const probe = document.createElement("span");
  probe.style[property] = value;
  root(el).append(probe);
  const want = getComputedStyle(probe)[property];
  probe.remove();
  return want;
}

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
    const second = rectOf(li, ".row-note");
    return [second.left - name.left, second.top - name.bottom];
  };
  expect(quantity()).toBe("2");
  expect(text(find(el, "[data-served-line=bravas] .row-qty")!)).toBe("1");
  const closed = under();
  expect(text(li.querySelector(".row-note")!)).toBe(`${t("line.note.kitchen")}: no salt`);
  await tap(el, toggle("bravas"));
  expect(li.hasAttribute("data-open")).toBe(true);
  expect(quantity()).toBe("2");
  expect(li.querySelector(".row-more")).toBeNull();
  expect(text(li.querySelector(".row-note")!)).toBe(`${t("line.note.kitchen")}: no salt`);
  expect(li.querySelector("[data-sent-open-count], .sent-open-count")).toBeNull();
  const open = under();
  expect(Math.abs(open[0]! - closed[0]!)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(open[1]! - closed[1]!)).toBeLessThanOrEqual(0.5);
});

it.each([390, 1280])(
  "at %i wide Serve 1 and Serve N are equal outlined buttons with teal words, starting under the name, the More button at the end",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([sentDish("bravas", { quantity: "3.000", servedQuantity: "1.000" })]),
    );
    await tap(el, toggle("bravas"));
    const li = find(el, "li[data-open]")!;
    const space2 = Number.parseFloat(getComputedStyle(li).getPropertyValue("--wt-space-2"));
    expect(space2).toBeGreaterThan(0);
    const teal = computed(el, "color", "var(--wt-color-primary-text)");
    expect(teal).not.toBe(computed(el, "color", "var(--wt-color-text)"));
    const serves = [...li.querySelectorAll<HTMLElement>("[data-sent-serve]")];
    expect(serves.map(text)).toEqual(["Serve 1", "Serve 2"]);
    for (const serve of serves) {
      expect(serve.localName).toBe("wt-button");
      expect(serve.getAttribute("variant")).toBe("secondary");
      expect(serve.getAttribute("part")).toBe("opened-serve");
      const inner = serve.shadowRoot!.querySelector("button")!;
      expect(getComputedStyle(inner).color).toBe(teal);
      expect(inner.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(getComputedStyle(serve).flexGrow).toBe("1");
      expect(getComputedStyle(serve).flexBasis).toBe("0px");
    }
    const [one, rest] = serves.map((serve) => serve.getBoundingClientRect());
    expect(Math.abs(one!.width - rest!.width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(one!.left - rectOf(li, ".row-name").left)).toBeLessThanOrEqual(0.5);
    expect(rest!.left - one!.right).toBeCloseTo(space2, 1);
    const more = li.querySelector<HTMLElement>("[data-sent-more]")!;
    expect(more.localName).toBe("wt-row-actions");
    const trigger = more.getBoundingClientRect();
    expect(trigger.left - rest!.right).toBeCloseTo(space2, 1);
    expect(Math.abs(trigger.top - one!.top)).toBeLessThanOrEqual(0.5);
    const inner =
      li.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(li).borderRightWidth);
    expect(Math.abs(inner - trigger.right)).toBeLessThanOrEqual(0.5);
    expect([...li.querySelector("[data-sent-open]")!.children]).toEqual([...serves, more]);
  },
);

it("More opens the menu sheet and asks for the dish's details, without serving", async () => {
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
  expect(more.icon).toBe("kebab");
  expect(more.getAttribute("sheet-label")).toBe("2 Burger");
  const trigger = more.shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!;
  expect(trigger.getAttribute("aria-label")).toBe("More for Burger");
  expect(details).toEqual([]);
  await userEvent.click(trigger);
  await more.updateComplete;
  await el.updateComplete;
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
    await userEvent.click(
      more.shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!,
    );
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

it("names the More button for its dish in Spanish", async () => {
  setLocale("es");
  const el = await mount(sentCurrent([sentDish("bravas", { quantity: "2.000" })]));
  await tap(el, toggle("bravas"));
  const more = find(el, "li[data-open] [data-sent-more]")!;
  expect(more.shadowRoot!.querySelector("button[part=trigger]")!.getAttribute("aria-label")).toBe(
    es["table.sent_more"].replace("{name}", "bravas"),
  );
  expect(es["table.sent_more"]).toContain("{name}");
});

it("a held row and a wholly served row show the More button on its own, at the box's end", async () => {
  const el = await mount(
    sentCurrent(
      [sentDish("done", { servedQuantity: "1.000", servedAt: at(50) })],
      [sentGroup("g", [sentDish("held", { released: false, firedAt: null, lineNo: 3 })])],
    ),
  );
  for (const line of ["done", "held"]) {
    await tap(el, toggle(line));
    const li = find(el, "li[data-open]")!;
    const controls = [...li.querySelector("[data-sent-open]")!.children];
    expect(
      controls.map((each) => each.localName),
      line,
    ).toEqual(["wt-row-actions"]);
    expect(controls[0]!.hasAttribute("data-sent-more")).toBe(true);
    const inner =
      li.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(li).borderRightWidth);
    expect(Math.abs(inner - controls[0]!.getBoundingClientRect().right), line).toBeLessThanOrEqual(
      0.5,
    );
  }
});

it.each([390, 844, 1280])(
  "at %i wide the quantity sits on the name's first line, closed or open, so opening a row does not move it",
  async (width) => {
    await page.viewport(width, 800);
    const el = await mount(
      sentCurrent([
        sentDish("croquettes", { quantity: "3.000", servedQuantity: "1.000" }),
        sentDish("water", { lineNo: 2, servedQuantity: "1.000", servedAt: at(50) }),
        sentDish("sirloin", { lineNo: 3 }),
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
  [273.6, "an upright 800 px till's, its box 257.6 wide", ".row-qty", 257.6],
  [291.2, "a sideways phone's, its box 275.2 wide", ".row-qty", 275.2],
  [390, "an upright phone's", ".row-name", null],
] as const)(
  "in Spanish, in a list %s px wide (%s), Serve 1 starts under %s and Serve 12 keeps to one line",
  async (width, _screen, start, box) => {
    setLocale("es");
    const face = await loadPhoneFont();
    onTestFinished(() => void document.fonts.delete(face));
    const el = await mount(sentCurrent([sentDish("croquetas", { quantity: "12.000" })]));
    el.parentElement!.style.width = `${width}px`;
    el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
    await tap(el, toggle("croquetas"));
    const li = find(el, "li[data-open]")!;
    expect(getComputedStyle(li).fontFamily).toBe(PHONE_FONT);
    if (box !== null) expect(li.getBoundingClientRect().width).toBeCloseTo(box, 1);
    const serves = [...li.querySelectorAll<HTMLElement>("[data-sent-serve]")];
    expect(serves.map(text)).toEqual([serveN("1"), serveN("12")]);
    const one = serves[0]!.getBoundingClientRect();
    expect(Math.abs(one.left - rectOf(li, start).left)).toBeLessThanOrEqual(0.5);
    for (const serve of serves) {
      const button = serve.shadowRoot!.querySelector("button")!;
      expect(button.getBoundingClientRect().height).toBe(44);
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    }
  },
);
