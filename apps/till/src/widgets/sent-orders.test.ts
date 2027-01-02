import { expectButtonEdges } from "./button-row.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { LitElement } from "lit";
import { decimal, type BillSetMenuState } from "@waitron/shared";
import type { CurrentOrderRow, CurrentOrders, TabLine } from "../api/kitchen-api.js";
import { currentContentLanguages, setContentLanguages } from "@waitron/ui";
import { setLocale, t } from "../i18n/t.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { en, es } from "../i18n/strings.js";
import { cleanupWidgets, mountWidget, touchContextMenu } from "./test-helpers.js";
import "./sent-orders.js";
import {
  at,
  burgerDish as burger,
  burgerLine as billLine,
  now,
  sentCurrent as current,
  sentDish as row,
  sentGroup as group,
} from "../../test/sent-row-fixtures.js";

type Panel = LitElement & {
  tablePayFirst: boolean;
  scope: string;
  billId: string;
  snapshot: { scope: string; billId: string; current: CurrentOrders } | null;
  toggleSent?: (ids: string[]) => void;
  sentPicks?: ReadonlySet<string>;
  busy: boolean;
  hasDraft: boolean;
  heldNames: ReadonlyMap<string, string>;
  now: number;
  billLabels: ReadonlyMap<string, string>;
  lines: readonly TabLine[];
  setMenus: BillSetMenuState | null;
  coursePrices: ReadonlyMap<string, CoursePrice> | undefined;
};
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
      billLabels: new Map([["b2", "Patio guests"]]),
      ...over,
    })
  ).el;
}
const root = (el: Panel) => el.shadowRoot!;
const find = (el: Panel, selector: string) => root(el).querySelector<HTMLElement>(selector)!;
const every = (el: Panel, selector: string) => [
  ...root(el).querySelectorAll<HTMLElement>(selector),
];
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
async function click(el: Panel, selector: string) {
  await userEvent.click(page.elementLocator(find(el, selector)));
  await el.updateComplete;
}
/** Opens the dish sheet for the row that `li` names. */
async function openRow(el: Panel, li: string) {
  const button = find(el, `${li} [data-sent-row]`);
  const sheet = button.closest("wt-row-actions")!;
  const previous = root(el).querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    "[data-sent-more][data-open]",
  );
  if (previous && previous !== sheet) await closeDetails(el, "li[data-open]");
  if (!sheet.hasAttribute("data-open")) await click(el, `${li} [data-sent-row]`);
  await slidIn(actionSheetPart(sheet.shadowRoot!));
}
/** Opens the row and presses its last Serve, which serves everything left of it. */
async function serveLeft(el: Panel, li: string) {
  await openRow(el, li);
  const serves = every(el, `${li} [data-sent-serve]`);
  expect(serves.length).toBeGreaterThan(0);
  await userEvent.click(page.elementLocator(serves.at(-1)!));
  await el.updateComplete;
}
/** Closes the open dish sheet, as a tap on the veiled page does. */
async function closeDetails(el: Panel, li: string) {
  const sheet = find(el, `${li} [data-sent-more]`) as HTMLElementTagNameMap["wt-row-actions"];
  sheet.hide();
  await expect.poll(() => sheet.hasAttribute("data-open")).toBe(false);
  await el.updateComplete;
}
function collect(el: Panel, name: string) {
  const calls: unknown[] = [];
  el.addEventListener(name, (event) => calls.push((event as CustomEvent).detail));
  return calls;
}
/** Each section's title, the mark its heading draws ("" for none) and the actions in it. */
const headings = (el: Panel) =>
  every(el, "wt-course-heading").map((heading) => [
    text(heading.querySelector("[data-section-title]")!),
    heading.shadowRoot!.querySelector('[part="mark"]')?.textContent!.trim() ?? "",
    [...heading.querySelectorAll("[slot=end] wt-button, wt-button[slot=end]")].map((button) =>
      button.getAttribute("data-serve-all") !== null ? "serve all" : "fire",
    ),
  ]);
/** A row's second line, or "" when it has none. */
const second = (el: Panel, selector: string) => {
  const line = find(el, selector).querySelector(".row-more");
  return line === null ? "" : text(line);
};
/** A row's name with amount and price. */
const shownLines = (el: Panel, attribute: string) =>
  every(el, `[${attribute}]`).map((node) => [
    node.getAttribute(attribute),
    text(node.querySelector(".row-name")!),
    text(node.querySelector(".row-price")!),
  ]);

it("stays absent until this bill has sent food in the current visit's snapshot", async () => {
  const el = await mount(current([row("other", { workingOrderId: "b2" })]));
  expect(root(el).querySelector("[data-sent-panel]")).toBeNull();
  el.snapshot = { scope: "old-visit", billId: "b1", current: current([row("stale")]) };
  await el.updateComplete;
  expect(root(el).querySelector("[data-sent-panel]")).toBeNull();
  el.snapshot = { scope: "visit-1", billId: "b1", current: current([row("Bravas")]) };
  await el.updateComplete;
  expect(find(el, "[data-sent-panel]")).toBeTruthy();
  expect(find(el, "[data-fired-line=Bravas]").checkVisibility()).toBe(true);
});

it("keeps a fully served course visible for ten seconds before moving it into collapsed Done", async () => {
  const servedAt = at(59);
  const steady = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => {
    steady.mockRestore();
  });
  const drinks = row("Beer", { quantity: "3.000" });
  const el = await mount(current([], [group("drinks", [drinks], { state: "fired" })]), {
    now: Date.parse(servedAt) + 9999,
  });
  el.snapshot = {
    ...el.snapshot!,
    current: current(
      [],
      [group("drinks", [{ ...drinks, servedQuantity: "3.000", servedAt }], { state: "fired" })],
    ),
  };
  await el.updateComplete;
  steady.mockReturnValue(9999);
  const section = "[data-sent-section=drinks]";
  expect(find(el, `${section} [data-served-line=Beer]`).checkVisibility()).toBe(true);
  expect(root(el).querySelector("wt-disclosure[data-done]")).toBeNull();
  await openRow(el, `${section} [data-served-line=Beer]`);
  const rowButton = find(el, `${section} [data-sent-row=Beer]`);
  expect(root(el).activeElement).toBe(rowButton.closest("wt-row-actions"));
  steady.mockReturnValue(10000);
  el.now += 1;
  await el.updateComplete;
  const done = root(el).querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
    "wt-disclosure[data-done]",
  )!;
  expect(done).not.toBeNull();
  await done.updateComplete;
  expect(done.open).toBe(false);
  expect(root(el).querySelector("li[data-open]")).toBeNull();
  await expect.poll(() => root(el).activeElement).toBe(done);
  expect(text(done.querySelector('[slot="heading"]')!)).toBe("Done 3 dishes");
  expect(done.querySelector(`${section} [data-served-line=Beer]`)?.checkVisibility()).toBe(false);
  await userEvent.click(page.elementLocator(done.shadowRoot!.querySelector("button")!));
  await expect
    .poll(() => done.querySelector(`${section} [data-served-line=Beer]`)?.checkVisibility())
    .toBe(true);
  expect(text(done.querySelector(`${section} [data-section-title]`)!)).toMatch(
    /Served \d{1,2}:\d{2}/,
  );
});

it("moves focus from a closed row to Done with its course, another course's row staying unfolded", async () => {
  const servedAt = at(59);
  const steady = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => {
    steady.mockRestore();
  });
  const beer = row("Beer");
  const mains = group("mains", [row("Bravas", { quantity: "2.000" })], { state: "fired" });
  const orders = (drink: CurrentOrderRow) =>
    current([], [group("drinks", [drink], { state: "fired" }), mains]);
  const el = await mount(orders(beer));
  await click(el, "[data-sent-unfold]");
  expect(every(el, "[data-sent-portion]")).toHaveLength(2);
  el.snapshot = {
    ...el.snapshot!,
    current: orders({ ...beer, servedQuantity: beer.quantity, servedAt }),
  };
  await el.updateComplete;
  find(el, "[data-sent-row=Beer]").focus();
  steady.mockReturnValue(10000);
  el.now += 1;
  await el.updateComplete;
  expect(find(el, "[data-done] [data-sent-row=Beer]").checkVisibility()).toBe(false);
  await expect.poll(() => root(el).activeElement).toBe(find(el, "[data-done]"));
  expect(every(el, "[data-sent-portion]")).toHaveLength(2);
});

it("folds earlier courses when the first dish is drafted and opens them again after Send", async () => {
  const el = await mount(current([row("Beer")]));
  const beer = find(el, "[data-fired-line=Beer]");
  expect(beer.checkVisibility()).toBe(true);
  await openRow(el, "[data-fired-line=Beer]");
  expect(root(el).activeElement).toBe(beer.querySelector("[data-sent-dish-sheet]"));
  el.hasDraft = true;
  await el.updateComplete;
  const heading = root(el).querySelector("wt-course-heading")!;
  await heading.updateComplete;
  const toggle = heading.shadowRoot!.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  expect(beer.checkVisibility()).toBe(false);
  expect(root(el).querySelector("li[data-open]")).toBeNull();
  await expect.poll(() => heading.shadowRoot!.activeElement).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(text(heading.querySelector('[slot="end"]')!)).toBe("1 to serve");
  await userEvent.click(page.elementLocator(toggle));
  await el.updateComplete;
  expect(beer.checkVisibility()).toBe(true);
  await openRow(el, "[data-fired-line=Beer]");
  toggle.click();
  await el.updateComplete;
  expect(root(el).querySelector("li[data-open]")).toBeNull();
  el.hasDraft = false;
  await el.updateComplete;
  expect(beer.checkVisibility()).toBe(true);
});

it("keeps the dish count on a folded course during the ten seconds before Done", async () => {
  const servedAt = at(59);
  const beer = row("Beer", { quantity: "3.000" });
  const el = await mount(current([beer]), { hasDraft: true, now: Date.parse(servedAt) });
  el.snapshot = {
    ...el.snapshot!,
    current: current([{ ...beer, servedQuantity: "3.000", servedAt }]),
  };
  await el.updateComplete;
  expect(text(find(el, "wt-course-heading [slot=end]"))).toBe("3 dishes");
});

it.each([
  ["en", "2 to serve", "2 dishes"],
  ["es", `2 ${es["floor.to_serve"]}`, es["table.move_dishes_count"].replace("{n}", "2")],
] as const)(
  "names the serving count separately from held dishes in %s",
  async (locale, serve, held) => {
    setLocale(locale);
    const el = await mount(
      current(
        [],
        [
          group(
            "drinks",
            [row("Beer", { quantity: "5.000", servedQuantity: "3.000", servedAt: at(59) })],
            { state: "fired" },
          ),
          group("desserts", [row("Flan", { quantity: "2.000", released: false })]),
        ],
      ),
      { hasDraft: true },
    );
    expect(text(find(el, '[data-sent-section="drinks"] [slot="end"]'))).toBe(serve);
    expect(text(find(el, '[data-sent-section="desserts"] [slot="end"]'))).toBe(held);
  },
);

it("draws every row with a hidden level-2 Sent heading and level-3 section headings", async () => {
  const el = await mount(
    current(
      [row("ready", { readyAt: at(59) }), row("served", { servedQuantity: "1.000" })],
      [group("g", [row("held", { released: false, lineNo: 2 })])],
    ),
  );
  const title = find(el, "h2");
  expect(title.textContent).toBe("Sent");
  expect(title.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  expect(every(el, "wt-course-heading").map((heading) => heading.getAttribute("level"))).toEqual([
    "3",
    "3",
  ]);
  expect(find(el, "[data-served-line=served]").checkVisibility()).toBe(true);
  expect(find(el, "[data-held-line=held]").checkVisibility()).toBe(true);
  expect(find(el, "[data-sent-panel]").getAnimations()).toEqual([]);
  const rows = every(el, "li:not([data-companion])");
  expect(rows.length).toBe(3);
  for (const li of rows) {
    const button = li.querySelector<HTMLElement>("[data-sent-row]")!;
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const sheet = button.closest("wt-row-actions")!;
    expect(sheet.getAttribute("sheet-label")).toBeTruthy();
    await userEvent.click(page.elementLocator(button));
    await el.updateComplete;
    await slidIn(actionSheetPart(sheet.shadowRoot!));
    expect(sheet.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    await closeDetails(el, "li[data-open]");
  }
});

it("heads each fire group in firing order with its courses and no mark, then the ungrouped rows", async () => {
  const data = current(
    [row("bread", { courseId: "starter", firedAt: at(40), lineNo: 5 })],
    [
      group("mains", [row("steak", { courseId: "main", released: false, firedAt: null })], {
        position: 2,
        displayNumber: 9,
      }),
      group(
        "drinks",
        [
          row("beer", { courseId: "drink", lineNo: 2 }),
          row("wine", { courseId: "drink", lineNo: 3 }),
          row("olives", { courseId: "starter", lineNo: 4 }),
        ],
        { position: 1, state: "fired", firedAt: at(48) },
      ),
    ],
  );
  data.retainedCourses = [
    { id: "main", name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
    { id: "starter", name: "Starters", displayOrder: 1, fireNowZoneIds: [] },
    { id: "drink", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] },
  ];
  const el = await mount(data);
  expect(every(el, "[data-sent-section]").map((node) => node.dataset.sentSection)).toEqual([
    "drinks",
    "mains",
    "",
  ]);
  expect(headings(el)).toEqual([
    ["Drinks, Starters · Fired 12 min ago", "", ["serve all"]],
    ["Mains · Held", "", ["fire"]],
    ["Starters · Fired 20 min ago", "", ["serve all"]],
  ]);
  expect(find(el, "[data-group-fire=mains]").getAttribute("aria-label")).toBe("Fire · Mains");
  expect(find(el, "wt-course-heading").hasAttribute("mark-label")).toBe(false);
});

it("says Fired on a released dish under a Held heading, which the heading does not say", async () => {
  const data = current(
    [],
    [
      group("g", [
        row("held", { released: false, firedAt: null, courseId: "gone" }),
        row("early", { lineNo: 2, firedAt: at(40) }),
        row("unknown", { lineNo: 3, firedAt: null }),
      ]),
    ],
  );
  const el = await mount(data);
  expect(headings(el)).toEqual([["No course · Held", "", ["fire", "serve all"]]]);
  expect(second(el, "[data-fired-line=early]")).toBe("Fired 20 min ago");
  expect(second(el, "[data-fired-line=unknown]")).toBe("Fired");
  expect(second(el, "[data-held-line=held]")).toBe("");
  const calls = collect(el, "serve-lines");
  await serveLeft(el, "[data-fired-line=early]");
  expect(calls).toEqual([{ items: [{ lineId: "early", quantity: "1" }] }]);
});

it("Serve all sends only its own section's released, unserved portions, once", async () => {
  const data = current(
    [row("bread", { lineNo: 9 })],
    [
      group(
        "drinks",
        [
          row("beer", { quantity: "3.000", servedQuantity: "1.000" }),
          row("late", { released: false, firedAt: null, lineNo: 2 }),
          row("done", { servedQuantity: "1.000", servedAt: at(50), lineNo: 3 }),
        ],
        { state: "fired", firedAt: at(48) },
      ),
    ],
  );
  const el = await mount(data);
  const calls = collect(el, "serve-lines");
  await click(el, "[data-sent-section=drinks] [data-serve-all]");
  expect(calls).toEqual([{ items: [{ lineId: "beer", quantity: "2" }] }]);
  await click(el, '[data-sent-section=""] [data-serve-all]');
  expect(calls).toEqual([
    { items: [{ lineId: "beer", quantity: "2" }] },
    { items: [{ lineId: "bread", quantity: "1" }] },
  ]);
});

it("Serve all sends nothing while busy or after a row of its section changed", async () => {
  const data = current(
    [],
    [group("drinks", [row("beer", { quantity: "3.000" })], { state: "fired", firedAt: at(48) })],
  );
  const el = await mount(data);
  const calls = collect(el, "serve-lines");
  const old = find(el, "[data-serve-all]");
  el.busy = true;
  old.click();
  await el.updateComplete;
  expect(old.hasAttribute("disabled")).toBe(true);
  expect(old.getAttribute("variant")).toBe("ghost");
  el.busy = false;
  el.snapshot = {
    ...el.snapshot!,
    current: current(
      [],
      [group("drinks", [row("beer", { quantity: "4.000" })], { state: "fired", firedAt: at(48) })],
    ),
  };
  old.click();
  expect(calls).toEqual([]);
  await el.updateComplete;
  await click(el, "[data-serve-all]");
  expect(calls).toEqual([{ items: [{ lineId: "beer", quantity: "4" }] }]);
});

it("a held group with released dishes offers Serve all beside Fire, which serves only those", async () => {
  const el = await mount(
    current(
      [],
      [
        group("g", [
          row("flan", { readyAt: at(59) }),
          row("water", { lineNo: 2 }),
          row("soup", { lineNo: 3, released: false, firedAt: null }),
          row("other", { lineNo: 4, workingOrderId: "b2", released: false, firedAt: null }),
        ]),
      ],
    ),
  );
  expect(headings(el)).toEqual([["Held", "", ["fire", "serve all"]]]);
  const calls = collect(el, "serve-lines");
  await click(el, "[data-sent-section=g] [data-serve-all]");
  expect(calls).toEqual([
    {
      items: [
        { lineId: "flan", quantity: "1" },
        { lineId: "water", quantity: "1" },
      ],
    },
  ]);
});

it("a held group with nothing released offers Fire alone", async () => {
  const el = await mount(
    current([], [group("g", [row("soup", { released: false, firedAt: null })])]),
  );
  expect(headings(el)).toEqual([["Held", "", ["fire"]]]);
});

it("Serve all sends nothing once a dish it showed has moved under another heading", async () => {
  const beer = row("beer");
  const wine = row("wine", { lineNo: 2 });
  const water = row("water", { lineNo: 3 });
  const fired = { state: "fired", firedAt: at(48) } as const;
  const el = await mount(
    current(
      [],
      [group("drinks", [beer, wine], fired), group("later", [water], { ...fired, position: 2 })],
    ),
  );
  const old = find(el, "[data-sent-section=drinks] [data-serve-all]");
  const calls = collect(el, "serve-lines");
  el.snapshot = {
    ...el.snapshot!,
    current: current(
      [],
      [group("drinks", [beer], fired), group("later", [water, wine], { ...fired, position: 2 })],
    ),
  };
  old.click();
  expect(calls).toEqual([]);
  await el.updateComplete;
  await click(el, "[data-sent-section=drinks] [data-serve-all]");
  expect(calls).toEqual([{ items: [{ lineId: "beer", quantity: "1" }] }]);
});

it("keeps a focused Serve all on its own group when an earlier group leaves the list", async () => {
  const fired = (id: string, dish: string, position: number) =>
    group(id, [row(dish)], { state: "fired", position, firedAt: at(40) });
  const el = await mount(
    current([], [fired("first", "soup", 1), fired("next", "steak", 2), fired("last", "pie", 3)]),
  );
  const button = find(el, "[data-sent-section=next] [data-serve-all]") as LitElement;
  await button.updateComplete;
  button.shadowRoot!.querySelector("button")!.focus();
  expect(root(el).activeElement).toBe(button);
  el.snapshot = {
    ...el.snapshot!,
    current: current([], [fired("next", "steak", 2), fired("last", "pie", 3)]),
  };
  await el.updateComplete;
  expect(
    root(el).activeElement?.closest("[data-sent-section]")?.getAttribute("data-sent-section"),
  ).toBe("next");
});

it("serves the active remainder from the opened row, one row per dish, with the charged cancellation apart", async () => {
  const el = await mount(
    current([
      row("Bravas", {
        quantity: "4.000",
        servedQuantity: "1.000",
        cancelledQuantity: "1.000",
        readyAt: at(57),
        netAmount: "12.00",
      }),
    ]),
  );
  expect(shownLines(el, "data-fired-line")).toEqual([["Bravas", "Bravas × 2", "€6.00"]]);
  expect(second(el, "[data-fired-line=Bravas]")).toBe("Ready 3 min ago");
  expect(shownLines(el, "data-served-line")).toEqual([
    ["Bravas", "Bravas", "€3.00"],
    ["Bravas", "Bravas", "€3.00"],
  ]);
  expect(second(el, "[data-charged-cancellation]")).toBe("Cancelled, charged");
  const calls = collect(el, "serve-lines");
  await serveLeft(el, "[data-fired-line=Bravas]");
  expect(calls).toEqual([{ items: [{ lineId: "Bravas", quantity: "2" }] }]);
  expect(root(el).querySelector("[data-serve-dialog]")).toBeNull();
  expect(root(el).querySelector("input[type=checkbox]")).toBeNull();
});

it("keeps the served and charged-cancelled amounts out of the Courses price still to serve", async () => {
  const el = await mount(
    current([
      row("Bravas", {
        quantity: "4.000",
        servedQuantity: "1.000",
        cancelledQuantity: "1.000",
        netAmount: "12.00",
      }),
    ]),
    { coursePrices: new Map([["Bravas", { amount: decimal("8.03"), covered: false }]]) },
  );
  expect(shownLines(el, "data-fired-line")).toEqual([["Bravas", "Bravas × 2", "€4.01"]]);
  expect(shownLines(el, "data-served-line")).toEqual([
    ["Bravas", "Bravas", "€2.01"],
    ["Bravas", "Bravas", "€2.01"],
  ]);
});

it("keeps the recorded option under its sent dish when Courses pricing is removed", async () => {
  const line = {
    ...billLine("burger", 2),
    optionSnapshots: [
      {
        listName: { en: "Side" },
        listCustomerName: null,
        listKitchenName: null,
        labelName: { en: "Chips" },
        labelCustomerName: null,
        labelKitchenName: null,
      },
    ],
  };
  const el = await mount(current([burger("burger", 2), row("Bravas")]), {
    lines: [line],
    coursePrices: new Map([[line.id, { amount: decimal("0.00"), covered: true }]]),
  });
  expect(second(el, "[data-fired-line=burger]")).toBe("Chips");
  expect(second(el, "[data-fired-line=Bravas]")).toBe("");
  expect(getComputedStyle(find(el, "[data-fired-line=burger] .row-name")).fontSize).toBe("16px");
  expect(getComputedStyle(find(el, "[data-fired-line=burger] .row-price")).fontSize).toBe("14px");
  el.coursePrices = undefined;
  await el.updateComplete;
  expect(second(el, "[data-fired-line=burger]")).toBe("Chips");
});

it("shows Ready just now in the first minute", async () => {
  const readyAt = new Date(now - 30000).toISOString();
  const el = await mount(current([row("ready", { readyAt }), row("cooking")]));
  expect(second(el, "[data-fired-line=ready]")).toBe("Ready just now");
});

it("draws Ready N min bold in the warning colour", async () => {
  const el = await mount(current([row("ready", { readyAt: at(57) }), row("cooking")]));
  const ready = find(el, "[data-fired-line=ready] .row-ready");
  expect(text(ready)).toBe("Ready 3 min ago");
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-warning)";
  probe.style.fontWeight = "var(--wt-font-weight-bold)";
  root(el).append(probe);
  try {
    expect(getComputedStyle(probe).color).not.toBe(getComputedStyle(find(el, "h2")).color);
    expect(getComputedStyle(ready).color).toBe(getComputedStyle(probe).color);
    expect(getComputedStyle(ready).fontWeight).toBe(getComputedStyle(probe).fontWeight);
    const quiet = find(el, "[data-fired-line=ready] .row-more");
    expect(getComputedStyle(quiet).color).not.toBe(getComputedStyle(probe).color);
  } finally {
    probe.remove();
  }
  expect(second(el, "[data-fired-line=cooking]")).toBe("");
});

it("All served sends every displayed active fired remainder of the section in one command, including paid/no-station work", async () => {
  const el = await mount(
    current(
      [
        row("Bravas", { quantity: "3.000", servedQuantity: "1.000", readyAt: at(59) }),
        row("Water", { billStatus: "settled", quantity: "0.750", unitPrecision: 3 }),
        row("Cancelled", { cancelledQuantity: "1.000" }),
        row("Other bill", { workingOrderId: "b2" }),
      ],
      [group("g", [row("Held", { released: false })])],
    ),
  );
  const calls = collect(el, "serve-lines");
  await click(el, "[data-serve-all]");
  expect(calls).toEqual([
    {
      items: [
        { lineId: "Bravas", quantity: "2" },
        { lineId: "Water", quantity: "0.75" },
      ],
    },
  ]);
});

it("opens line information without serving and refuses detached, busy or superseded row commands", async () => {
  const el = await mount(current([row("Bravas", { readyAt: at(59) })]));
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  await openRow(el, "[data-fired-line=Bravas]");
  expect(serves).toEqual([]);
  expect(details).toEqual([{ lineId: "Bravas", workingOrderId: "b1", kind: "fired" }]);
  const old = find(el, "[data-fired-line=Bravas] [data-sent-serve]");
  el.busy = true;
  old.click();
  expect(serves).toEqual([]);
  el.busy = false;
  el.snapshot = { scope: "old", billId: "b1", current: current([row("Bravas")]) };
  old.click();
  expect(serves).toEqual([]);
  el.remove();
  old.click();
  expect(serves).toEqual([]);
});

it("a part-served dish's information names its served part as well as what is left", async () => {
  const el = await mount(
    current([row("Bravas", { quantity: "3.000", servedQuantity: "1.000", readyAt: at(59) })]),
  );
  const details = collect(el, "sent-line-info");
  await openRow(el, "[data-fired-line=Bravas]");
  expect(details).toEqual([
    { lineId: "Bravas", workingOrderId: "b1", kind: "fired", servedLineIds: ["Bravas"] },
  ]);
});

it("labels companions by bill without a price or line action, and fires the whole held group", async () => {
  const data = current(
    [],
    [
      group("g", [
        row("own", { released: false, billStatus: "settled", netAmount: "9.50" }),
        row("guest", {
          workingOrderId: "b2",
          released: false,
          netAmount: "888.88",
          quantity: "2.000",
          extras: [
            {
              lineId: "guest-lime",
              name: "Lime",
              quantity: "4.000",
              perDish: 2,
              netAmount: "2.00",
              unitPriceGross: "0.50",
              priceQuantity: "1.000",
            },
          ],
        }),
      ]),
    ],
  );
  const el = await mount(data);
  const companion = find(el, "[data-held-group=g] [data-companion=guest]");
  expect(companion.textContent).toContain("Lime\u00a0×\u00a02");
  expect(companion.textContent).toContain("Patio guests");
  expect(companion.textContent).not.toContain("888.88");
  expect(companion.querySelector("wt-button")).toBeNull();
  const calls = collect(el, "fire-group");
  await click(el, "[data-group-fire=g]");
  expect(calls).toEqual([{ groupId: "g" }]);
});

it("keeps Fire and the other bill's held dish under a held group whose dish on this bill was released", async () => {
  const el = await mount(
    current(
      [],
      [
        group("g", [
          row("own", { name: "Bravas" }),
          row("guest", { workingOrderId: "b2", released: false }),
        ]),
      ],
    ),
  );
  expect(headings(el)).toEqual([["Held", "", ["fire", "serve all"]]]);
  expect(every(el, "[data-companion=guest]")).toHaveLength(1);
  const calls = collect(el, "fire-group");
  await click(el, "[data-group-fire=g]");
  expect(calls).toEqual([{ groupId: "g" }]);
});

it("draws another bill's dish as an ordinary muted sent row whose second line is the bill's name", async () => {
  const el = await mount(
    current(
      [],
      [
        group("g", [
          row("own", { released: false }),
          row("guest", { workingOrderId: "b2", released: false }),
        ]),
      ],
    ),
  );
  el.style.setProperty("--wt-color-track", "rgb(1, 2, 3)");
  el.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  el.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  const companion = find(el, "[data-companion=guest]");
  const own = find(el, "[data-held-line=own]");
  expect(getComputedStyle(companion).backgroundColor).toBe(getComputedStyle(own).backgroundColor);
  expect(getComputedStyle(companion).backgroundColor).not.toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(companion).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(companion.querySelector(".row-more")!).color).toBe("rgb(7, 8, 9)");
  expect(second(el, "[data-companion=guest]")).toBe("Patio guests");
  expect(companion.querySelector(".row-price")).toBeNull();
});

/** A fired heading and a held one with nothing released, laid out at `width`. */
async function twoHeadings(width = 600) {
  const el = await mount(
    current(
      [],
      [
        group("held", [row("steak", { released: false })], { position: 2 }),
        group("fired", [row("beer")], { position: 1, state: "fired", firedAt: at(48) }),
      ],
    ),
  );
  el.style.width = `${width}px`;
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  return el;
}
const edge = (heading: Element) =>
  heading.getBoundingClientRect().right - parseFloat(getComputedStyle(heading).paddingRight);

it("draws Serve all as a teal word on the heading's line, with a full tap area inside a compact heading", async () => {
  const el = await twoHeadings();
  el.style.setProperty("--wt-color-primary-text", "rgb(1, 2, 3)");
  el.style.setProperty("--wt-font-size-md", "15px");
  const heading = find(el, "[data-sent-section=fired] wt-course-heading");
  const serve = find(el, "[data-sent-section=fired] [data-serve-all]");
  expect(serve.getAttribute("variant")).toBe("ghost");
  const inner = getComputedStyle(serve.shadowRoot!.querySelector("button")!);
  expect(inner.color).toBe("rgb(1, 2, 3)");
  expect(inner.fontSize).toBe("15px");
  expect(inner.fontWeight).toBe("600");
  expect(inner.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(inner.borderTopColor).toBe("rgba(0, 0, 0, 0)");
  const button = serve.getBoundingClientRect();
  const box = heading.getBoundingClientRect();
  const title = find(el, "[data-sent-section=fired] [data-section-title]").getBoundingClientRect();
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(button.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeLessThanOrEqual(45);
  expect(button.top).toBeGreaterThanOrEqual(box.top - 0.5);
  expect(button.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
  expect(button.top).toBeLessThan(title.bottom);
  expect(button.right).toBeCloseTo(edge(heading), 0);
});

it.each(["en", "es"] as const)(
  "draws a %s fired heading with no Sent mark: its title, then Serve all alone at the right",
  async (locale) => {
    setLocale(locale);
    const el = await twoHeadings();
    const heading = find(el, "[data-sent-section=fired] wt-course-heading");
    const sent = { en, es }[locale]["table.sent_title"];
    expect(heading.shadowRoot!.querySelector('[part="mark"]')).toBeNull();
    expect(heading.shadowRoot!.textContent).not.toContain(sent);
    expect(heading.textContent).not.toContain(sent);
    expect(heading.hasAttribute("mark")).toBe(false);
    expect(heading.hasAttribute("mark-label")).toBe(false);
    const end = [...heading.querySelectorAll('[slot="end"]')];
    expect(end).toEqual([find(el, "[data-sent-section=fired] [data-serve-all]")]);
    const drawn = heading.shadowRoot!.querySelector(".end")!.getBoundingClientRect();
    expect(drawn.left).toBeCloseTo(end[0]!.getBoundingClientRect().left, 0);
  },
);

/** The boxes of the heading title's first line of text. */
function firstTitleLine(heading: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(heading.querySelector("[data-section-title]")!);
  const boxes = [...range.getClientRects()].filter((box) => box.width > 0);
  const top = Math.min(...boxes.map((box) => box.top));
  const line = boxes.filter((box) => Math.abs(box.top - top) < 2);
  const right = Math.max(...line.map((box) => box.right));
  const bottom = Math.max(...line.map((box) => box.bottom));
  const left = Math.min(...line.map((box) => box.left));
  return new DOMRect(left, top, right - left, bottom - top);
}

/** Where the heading title's letters are drawn, and on how many lines. */
function titleInk(heading: Element): { box: DOMRect; lines: number } {
  const range = document.createRange();
  range.selectNodeContents(heading.querySelector("[data-section-title]")!);
  const boxes = [...range.getClientRects()].filter((box) => box.width > 0);
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  const lines = new Set(boxes.map((box) => Math.round(box.top / 2))).size;
  return { box: new DOMRect(left, top, right - left, bottom - top), lines };
}

/** The vertical middle of the text inside `node`, wherever it is drawn. */
function textMiddle(node: Node): number {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let at = walker.nextNode(); at !== null; at = walker.nextNode()) {
    if (at.textContent!.trim() === "") continue;
    range.selectNodeContents(at);
    const box = range.getBoundingClientRect();
    return (box.top + box.bottom) / 2;
  }
  throw new Error("no text");
}

/** Lays the panel out at `width` in `locale`, holding `data` whose courses are named. */
async function laidOut(data: CurrentOrders, width: number, locale: "en" | "es") {
  setLocale(locale);
  data.retainedCourses = [
    { id: "share", name: "Sharing plates", displayOrder: 0, fireNowZoneIds: [] },
    { id: "drink", name: "Drinks", displayOrder: 1, fireNowZoneIds: [] },
  ];
  const el = await mount(data);
  el.style.width = `${width}px`;
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  return el;
}

/** Whether the heading's actions are drawn on a line of their own, under its title. */
const wrapped = (heading: Element) =>
  heading.shadowRoot!.querySelector(".end")!.getBoundingClientRect().top >=
  heading.shadowRoot!.querySelector('[role="heading"]')!.getBoundingClientRect().bottom;

it.each([
  [600, false, 44],
  [200, true, 71],
] as const)(
  "centres Serve all's word on the title's line, or on its own line under it, at %ipx (wrapped: %s), %ipx tall",
  async (width, stacked, height) => {
    const el = await twoHeadings(width);
    const heading = find(el, "[data-sent-section=fired] wt-course-heading");
    expect(wrapped(heading)).toBe(stacked);
    const serve = find(el, "[data-sent-section=fired] [data-serve-all]");
    if (!stacked)
      expect(
        Math.abs(
          textMiddle(serve) -
            textMiddle(find(el, "[data-sent-section=fired] [data-section-title]")),
        ),
      ).toBeLessThanOrEqual(2.5);
    // Within a pixel or so: CI's fonts draw these lines a pixel shorter than a Mac's.
    expect(Math.abs(heading.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1.5);
    expect(serve.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(serve.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    const title = find(
      el,
      "[data-sent-section=fired] [data-section-title]",
    ).getBoundingClientRect();
    if (stacked)
      expect(serve.getBoundingClientRect().top).toBeGreaterThanOrEqual(title.bottom - 0.5);
  },
);

it.each([
  [600, false],
  [200, true],
] as const)(
  "centres Serve all's word on Fire's line on a held heading with a released dish at %ipx (wrapped: %s)",
  async (width, stacked) => {
    const el = await mount(
      current([], [group("g", [row("own", { released: false }), row("drink", { lineNo: 2 })])]),
    );
    el.style.width = `${width}px`;
    for (let frame = 0; frame < 2; frame++)
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const heading = find(el, "[data-sent-section=g] wt-course-heading");
    expect(wrapped(heading)).toBe(stacked);
    const fire = find(el, "[data-group-fire=g]");
    const serve = find(el, "[data-sent-section=g] [data-serve-all]");
    expect(Math.abs(textMiddle(serve) - textMiddle(fire))).toBeLessThanOrEqual(1);
  },
);

/** A fired heading's two courses, fired 95 minutes ago: Serve all at its end. */
const longFired = () =>
  current(
    [],
    [
      group(
        "fired",
        [row("beer", { courseId: "share" }), row("wine", { courseId: "drink", lineNo: 2 })],
        { state: "fired", firedAt: "2026-10-18T10:25:00Z" },
      ),
    ],
  );
const moreName = (el: Panel, id: string) =>
  find(el, `[data-group-more=${id}]`)
    .shadowRoot!.querySelector('[part="trigger"]')!
    .getAttribute("aria-label");

it("names More after the courses in the held heading", async () => {
  const el = await laidOut(longHeld(), 390, "en");
  expect(text(find(el, "[data-group-drag=g]"))).toBe("Sharing plates, Drinks · Held");
  expect(moreName(el, "g")).toBe("More · Sharing plates, Drinks");
});

it("keeps duplicate course numbers on More and falls back to the group for an empty name", async () => {
  const el = await mount(longHeld(), {
    heldNames: new Map([
      ["g", "Mains · 1"],
      ["h", "Mains · 2"],
    ]),
  });
  expect([moreName(el, "g"), moreName(el, "h")]).toEqual(["More · Mains · 1", "More · Mains · 2"]);
  el.heldNames = new Map([["g", ""]]);
  await el.updateComplete;
  expect(moreName(el, "g")).toBe("More · Group 7");
});

it.each([
  [0, "Fired just now"],
  [30000, "Fired just now"],
  [59999, "Fired just now"],
  [60000, "Fired 1 min ago"],
] as const)(
  "shows the fired age on headings and released dishes at %i ms",
  async (age, expected) => {
    const firedAt = new Date(now - age).toISOString();
    const fired = group("g", [row("beer", { firedAt })], { state: "fired", firedAt });
    const held = row("held", { released: false, firedAt: null });
    const early = row("early", { lineNo: 2, firedAt });
    const el = await mount(current([], [fired, group("h", [held, early], { position: 2 })]));
    expect(text(find(el, "[data-sent-section=g] [data-section-title]"))).toBe(expected);
    expect(second(el, "[data-fired-line=early]")).toBe(expected);
  },
);

it("uses first minute wording for Counter and Spanish Fired", async () => {
  const firedAt = new Date(now - 30000).toISOString();
  const clock = (sent: boolean) =>
    mountWidget<HTMLElementTagNameMap["till-fired-ago"]>("till-fired-ago", { now, firedAt, sent });
  expect(text((await clock(true)).el)).toBe("Sent just now");
  setLocale("es");
  expect((await clock(false)).el.textContent).toBe(
    es["table.group_fired_ago"].replace("{ago}", es["station.just_now"]),
  );
});

/** Two held headings of two courses, each with a released dish: More, Fire and Serve all. */
const longHeld = () => {
  const held = (id: string, position: number) =>
    group(
      id,
      [
        row(`${id}-own`, { released: false, courseId: "share" }),
        row(`${id}-drink`, { courseId: "drink", lineNo: position * 2 }),
      ],
      { position },
    );
  return current([], [held("g", 1), held("h", 2)]);
};

/** Where a heading's actions sit: on its title's first line, at the right with the title left of
 * them, or on a line of their own under the title, at the right. Neither overlaps the title. */
function headingLayout(heading: Element, actions: HTMLElement[]) {
  const first = firstTitleLine(heading);
  const ink = titleInk(heading);
  const gap = Number.parseFloat(getComputedStyle(heading).getPropertyValue("--wt-space-2"));
  const boxes = actions.map((each) => each.getBoundingClientRect());
  const start = Math.min(...boxes.map((box) => box.left));
  const besideFirst = boxes.every((box) => box.top < first.bottom && box.bottom > first.top);
  const box = heading.getBoundingClientRect();
  const style = getComputedStyle(heading);
  const inner = {
    left: box.left + parseFloat(style.paddingLeft),
    right: box.right - parseFloat(style.paddingRight),
  };
  expect(ink.box.left).toBeGreaterThanOrEqual(inner.left - 0.5);
  expect(ink.box.right).toBeLessThanOrEqual(inner.right + 0.5);
  expect(boxes.at(-1)!.right).toBeCloseTo(edge(heading), 0);
  for (let at = 1; at < boxes.length; at++)
    expect(boxes[at - 1]!.right).toBeLessThanOrEqual(boxes[at]!.left + 0.5);
  if (besideFirst) expect(ink.box.right).toBeLessThanOrEqual(start - gap + 0.5);
  else
    for (const each of boxes)
      expect((each.top + each.bottom) / 2).toBeGreaterThanOrEqual(ink.box.bottom);
  return { besideFirst, lines: ink.lines };
}

// The sent panel's width on an upright 800x1280 till, a sideways 844x390 phone, a 390 phone
// screen's whole width and a 1280x800 till, as the table screen lays it out.
describe.each(["en", "es"] as const)("a long %s heading", (locale) => {
  it.each([309, 326, 390, 501])(
    "keeps a fired heading's Serve all on its title's first line, clear of the title, at %ipx",
    async (width) => {
      const el = await laidOut(longFired(), width, locale);
      const heading = find(el, "[data-sent-section=fired] wt-course-heading");
      const serve = find(el, "[data-sent-section=fired] [data-serve-all]");
      expect(heading.shadowRoot!.querySelector('[part="mark"]')).toBeNull();
      const { besideFirst } = headingLayout(heading, [serve]);
      expect(besideFirst).toBe(true);
      expect(serve.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(serve.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
      const first = firstTitleLine(heading);
      expect(Math.abs(textMiddle(serve) - (first.top + first.bottom) / 2)).toBeLessThanOrEqual(2.5);
    },
  );

  it("keeps a fired heading's Serve all on its title's first line at 390px, the title wrapping left of it", async () => {
    const el = await laidOut(longFired(), 390, locale);
    const heading = find(el, "[data-sent-section=fired] wt-course-heading");
    const serve = find(el, "[data-sent-section=fired] [data-serve-all]");
    const { besideFirst, lines } = headingLayout(heading, [serve]);
    expect(besideFirst).toBe(true);
    expect(lines).toBeGreaterThanOrEqual(2);
  });

  it.each([309, 326, 390, 501, 600])(
    "keeps a held heading's three actions together beside a one-line title or below it at %ipx",
    async (width) => {
      const el = await laidOut(longHeld(), width, locale);
      const heading = find(el, "[data-sent-section=g] wt-course-heading");
      const fire = find(el, "[data-group-fire=g]");
      const serve = find(el, "[data-sent-section=g] [data-serve-all]");
      const more = find(el, "[data-group-more=g]");
      const { besideFirst, lines } = headingLayout(heading, [more, fire, serve]);
      if (besideFirst) expect(lines).toBe(1);
      if (width === 600) expect(besideFirst).toBe(true);
      expect(Math.abs(textMiddle(serve) - textMiddle(fire))).toBeLessThanOrEqual(1);
    },
  );

  it.each([390, 420])(
    "flows the held course name and state as one title at %ipx",
    async (width) => {
      const el = await laidOut(longHeld(), width, locale);
      const title = find(el, "[data-sent-section=g] [data-section-title]");
      const words = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
      const name = words.nextNode()!;
      const dot = words.nextNode()!;
      const state = words.nextNode()!;
      const range = document.createRange();
      range.selectNodeContents(name);
      const lastName = [...range.getClientRects()].at(-1)!;
      range.setStart(dot, dot.textContent!.indexOf("·"));
      range.setEnd(dot, dot.textContent!.indexOf("·") + 1);
      const separator = range.getBoundingClientRect();
      expect(separator.top).toBeCloseTo(lastName.top, 0);
      expect(separator.left - lastName.right).toBeGreaterThan(0);
      expect(separator.left - lastName.right).toBeLessThan(8);
      range.selectNodeContents(state);
      const status = range.getClientRects()[0]!;
      if (status.top > separator.top)
        expect(status.left).toBeCloseTo(
          firstTitleLine(title.closest("wt-course-heading")!).left,
          0,
        );
      else expect(status.left - separator.right).toBeLessThan(8);
    },
  );

  it("drops a held heading's More, Fire and Serve all under its title at 309px, the title in at most three lines", async () => {
    const el = await laidOut(longHeld(), 309, locale);
    const heading = find(el, "[data-sent-section=g] wt-course-heading");
    const actions = [
      find(el, "[data-group-more=g]"),
      find(el, "[data-group-fire=g]"),
      find(el, "[data-sent-section=g] [data-serve-all]"),
    ];
    const { besideFirst, lines } = headingLayout(heading, actions);
    expect(besideFirst).toBe(false);
    expect(lines).toBeLessThanOrEqual(3);
  });
});

it("keeps a 44px press area in a 48px folded held course", async () => {
  const el = await mount(longHeld(), { hasDraft: true });
  const heading = find(el, "[data-sent-section=g] wt-course-heading");
  const title = find(el, "[data-group-drag=g]");
  const row = heading.getBoundingClientRect();
  const words = title.getBoundingClientRect();
  expect(row.height).toBeCloseTo(48, 0);
  for (const offset of [-21, 21])
    expect(
      root(el).elementFromPoint(words.x + words.width / 2, row.y + row.height / 2 + offset),
    ).toBe(title);
});

it.each(["en", "es"] as const)(
  "names each %s group's Serve all after its group, as Fire is named",
  async (locale) => {
    setLocale(locale);
    const el = await mount(
      current(
        [row("loose")],
        [
          group("g7", [row("beer")], { state: "fired", firedAt: at(48) }),
          group("g8", [row("wine", { lineNo: 2 })], {
            position: 2,
            displayNumber: 8,
            state: "fired",
            firedAt: at(48),
          }),
        ],
      ),
    );
    const strings = { en, es }[locale];
    const named = (n: number) =>
      `${strings["table.serve_group"]} · ${strings["table.group_n"].replace("{n}", String(n))}`;
    expect(
      every(el, "[data-serve-all]").map((button) => button.getAttribute("aria-label")),
    ).toEqual([named(7), named(8), null]);
  },
);

it("draws a disabled Serve all quiet, not teal", async () => {
  const beer = row("beer");
  const order = (dish: CurrentOrderRow) =>
    current(
      [],
      [
        group("served", [dish], { state: "fired", firedAt: at(48) }),
        group("fired", [row("wine")], { position: 2, state: "fired", firedAt: at(48) }),
      ],
    );
  const el = await mount(order(beer));
  el.snapshot = {
    ...el.snapshot!,
    current: order({ ...beer, servedQuantity: "1.000", servedAt: at(59) }),
  };
  await el.updateComplete;
  el.style.setProperty("--wt-color-primary-text", "rgb(1, 2, 3)");
  const colour = (id: string) =>
    getComputedStyle(
      find(el, `[data-sent-section=${id}] [data-serve-all]`).shadowRoot!.querySelector("button")!,
    ).color;
  expect(colour("fired")).toBe("rgb(1, 2, 3)");
  expect(colour("served")).not.toBe("rgb(1, 2, 3)");
  el.busy = true;
  await el.updateComplete;
  expect(colour("fired")).not.toBe("rgb(1, 2, 3)");
});

it("draws a held heading's Fire as an outlined button at the right of its line", async () => {
  const el = await twoHeadings();
  const heading = find(el, "[data-sent-section=held] wt-course-heading");
  const fire = find(el, "[data-group-fire=held]");
  expect(fire.getAttribute("variant")).toBe("secondary");
  const button = fire.getBoundingClientRect();
  const title = find(el, "[data-sent-section=held] [data-section-title]").getBoundingClientRect();
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(button.right).toBeCloseTo(edge(heading), 0);
  expect(button.top).toBeLessThan(title.bottom);
  el.busy = true;
  await el.updateComplete;
  expect(fire.getAttribute("variant")).toBe("secondary");
});

it.each(["en", "es"] as const)(
  "keeps a %s fired heading's dot with its intact time phrase",
  async (locale) => {
    setLocale(locale);
    const data = current(
      [],
      [group("fired", [row("beer", { courseId: "drink" })], { state: "fired", firedAt: at(48) })],
    );
    data.retainedCourses = [{ id: "drink", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] }];
    const el = await mount(data);
    const words = find(el, "[data-section-title]").textContent!.trim();
    expect(words).toBe(
      `Drinks ·\u00a0${locale === "en" ? "Fired\u00a012\u00a0min\u00a0ago" : "Marchado\u00a0hace\u00a012\u00a0min"}`,
    );
    expect(words.split(" ")).toHaveLength(2);
    data.courseLateness = [
      {
        workingOrderId: "b2",
        groupId: "fired",
        courseId: "drink",
        band: "overdue",
        waitingSince: at(48),
      },
    ];
    el.snapshot = { ...el.snapshot!, current: { ...data } };
    await el.updateComplete;
    expect(find(el, "[data-section-title]").textContent!.trim()).toBe(words);
  },
);

it("uses only the supplied reminder to show due/snooze/fire above the affected course", async () => {
  const data = current(
    [],
    [
      group("starters", [row("bread")], { state: "fired", firedAt: at(40), position: 1 }),
      group("g", [row("held", { released: false })], { position: 2 }),
    ],
  );
  data.reminder = { groupId: "g", dueAt: new Date(now).toISOString() };
  const el = await mount(data);
  const reminder = find(el, "[data-group-reminder]");
  expect(reminder.previousElementSibling).toBe(find(el, '[data-sent-section="starters"]'));
  expect(getComputedStyle(reminder).fontSize).toBe("14px");
  expect(reminder.nextElementSibling).toBe(find(el, '[data-sent-section="g"]'));
  expect(root(el).querySelector('[data-group-fire="g"]')).toBeNull();
  const heading = find(
    el,
    '[data-sent-section="g"] wt-course-heading',
  ) as HTMLElementTagNameMap["wt-course-heading"];
  await heading.updateComplete;
  expect(heading.shadowRoot!.querySelector('[part="mark"]')!.textContent?.trim()).toBe(
    "Held · fire later",
  );
  const snoozes = collect(el, "snooze-group");
  const fires = collect(el, "fire-group");
  await click(el, "[data-reminder-snooze]");
  expect(snoozes).toEqual([{ groupId: "g", minutes: 5 }]);
  await click(el, "[data-reminder-fire]");
  expect(fires).toEqual([{ groupId: "g" }]);
  data.reminder = null;
  el.snapshot = { scope: "visit-1", billId: "b1", current: { ...data } };
  await el.updateComplete;
  expect(root(el).querySelector("[data-reminder-fire]")).toBeNull();
  expect(root(el).querySelector('[data-group-fire="g"]')).not.toBeNull();
});

it("keeps ready updates from moving a pressed row and then restores ready-first ordering", async () => {
  const el = await mount(current([row("first", { readyAt: at(59) }), row("second")]));
  const pressed = find(el, "[data-sent-row=first]");
  pressed.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 1 }),
  );
  el.snapshot = {
    scope: "visit-1",
    billId: "b1",
    current: current([row("first"), row("second", { readyAt: at(58) })]),
  };
  await el.updateComplete;
  expect(every(el, "[data-fired-line]").map((node) => node.dataset.firedLine)).toEqual([
    "first",
    "second",
  ]);
  expect(find(el, "[data-sent-row=first]")).toBe(pressed);
  pressed.dispatchEvent(
    new PointerEvent("pointercancel", { bubbles: true, composed: true, pointerId: 1 }),
  );
  await el.updateComplete;
  expect(every(el, "[data-fired-line]").map((node) => node.dataset.firedLine)).toEqual([
    "second",
    "first",
  ]);
});

it.each(["busy", "unreleased"] as const)(
  "a native press on a %s row offers no Serve and does not freeze the next accepted snapshot",
  async (reason) => {
    const el = await mount(
      current([
        row("first", { readyAt: at(59), released: reason !== "unreleased" }),
        row("second"),
      ]),
      { busy: reason === "busy" },
    );
    const calls = collect(el, "serve-lines");
    const button = find(el, '[data-sent-row="first"]');
    await userEvent.click(button);
    await el.updateComplete;
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const serves = every(el, '[data-fired-line="first"] [data-sent-serve]') as HTMLButtonElement[];
    expect(serves.map((serve) => serve.disabled)).toEqual(reason === "busy" ? [true] : []);
    for (const serve of serves) serve.click();
    expect(calls).toEqual([]);
    el.busy = false;
    el.snapshot = {
      ...el.snapshot!,
      current: current([row("first", { quantity: "2.000" }), row("second", { readyAt: at(58) })]),
    };
    await el.updateComplete;
    expect(every(el, "[data-fired-line]").map((line) => line.dataset.firedLine)).toEqual([
      "second",
      "first",
    ]);
    expect(shownLines(el, "data-fired-line")[1]).toEqual(["first", "first × 2", "€3.00"]);
    await serveLeft(el, '[data-fired-line="first"]');
    expect(calls).toEqual([{ items: [{ lineId: "first", quantity: "2" }] }]);
  },
);

it("refuses an old row or All served control after the displayed quantities change", async () => {
  const el = await mount(current([row("Bravas", { readyAt: at(59) })]));
  await openRow(el, "[data-fired-line=Bravas]");
  const oldRow = find(el, "[data-fired-line=Bravas] [data-sent-serve]");
  const oldAll = find(el, "[data-serve-all]");
  const calls = collect(el, "serve-lines");
  el.snapshot = {
    scope: "visit-1",
    billId: "b1",
    current: current([row("Bravas", { quantity: "2.000", readyAt: at(59) })]),
  };
  oldRow.click();
  oldAll.click();
  expect(calls).toEqual([]);
  await el.updateComplete;
  await closeDetails(el, "li[data-open]");
  await click(el, "[data-serve-all]");
  expect(calls).toEqual([{ items: [{ lineId: "Bravas", quantity: "2" }] }]);
});

it("names the heading and Fire in course order regardless of the group position", async () => {
  const data = current(
    [],
    [
      group(
        "g",
        [
          row("flan", { courseId: "dessert", released: false, quantity: "2.000" }),
          row("steak", { courseId: "main", released: false, quantity: "3.000" }),
        ],
        { position: 5, displayNumber: 7 },
      ),
    ],
  );
  data.retainedCourses = [
    { id: "dessert", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
    { id: "main", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
  ];
  const el = await mount(data);
  expect(headings(el)).toEqual([["Mains, Desserts · Held", "", ["fire"]]]);
  expect(find(el, "[data-group-fire=g]").getAttribute("aria-label")).toBe("Fire · Mains, Desserts");
});

it("shows Spanish ready age, information and charged cancellations without a missing translation", async () => {
  setLocale("es");
  const el = await mount(
    current([row("Bravas", { readyAt: at(59) }), row("Cancelado", { cancelledQuantity: "1.000" })]),
  );
  expect(find(el, "h2").textContent).toBe("Enviado");
  expect(second(el, "[data-fired-line=Bravas]")).toBe("Listo hace 1 min");
  await openRow(el, "[data-fired-line=Bravas]");
  expect(second(el, "[data-served-line=Cancelado]")).toBe("Cancelado, cobrado");
  expect(text(find(el, "[data-serve-all]"))).toBe(es["table.serve_group"]);
});

it.each([
  ["en", "0.125", "0.25", "0.5", "0.375", "0.625"],
  ["es", "0,125", "0,25", "0,5", "0,375", "0,625"],
] as const)(
  "formats fractional sent dishes and extras in %s without changing service quantities",
  async (locale, ready, firing, served, held, companion) => {
    setLocale(locale);
    const el = await mount(
      current(
        [
          row("ready", {
            name: "Queso 1.5, × maduro",
            quantity: "0.125",
            unitPrecision: 3,
            readyAt: at(59),
          }),
          row("firing", { quantity: "0.250", unitPrecision: 3 }),
          row("with-extra", {
            quantity: "2.000",
            unitPrecision: 0,
            extras: [
              {
                lineId: "extra",
                name: "Salsa 0.5, × suave",
                quantity: "0.500",
                amount: "0.250",
                unitName: { en: "kg", es: "kg" },
                netAmount: "0.50",
                unitPriceGross: "1.00",
                priceQuantity: "1.000",
              },
            ],
          }),
          row("served", { quantity: "0.500", unitPrecision: 3, servedQuantity: "0.500" }),
          row("charged", { quantity: "0.125", unitPrecision: 3, cancelledQuantity: "0.125" }),
        ],
        [
          group("g", [
            row("held", { quantity: "0.375", unitPrecision: 3, released: false }),
            row("companion", {
              quantity: "0.625",
              unitPrecision: 3,
              released: false,
              workingOrderId: "b2",
            }),
          ]),
        ],
      ),
    );
    const label = (selector: string) => text(find(el, `${selector} .row-name`));
    expect(text(find(el, "[data-fired-line=ready] .row-name"))).toBe(
      `Queso 1.5, × maduro × ${ready}`,
    );
    expect(second(el, "[data-fired-line=with-extra]")).toContain(`Salsa 0.5, × suave ${firing} kg`);
    expect(label("[data-fired-line=firing]")).toBe(`firing × ${firing}`);
    expect(label("[data-served-line=served]")).toBe(`served × ${served}`);
    expect(label("[data-served-line=charged]")).toBe(`charged × ${ready}`);
    expect(label("[data-held-line=held]")).toBe(`held × ${held}`);
    expect(label("[data-companion=companion]")).toBe(`companion × ${companion}`);
    const calls = collect(el, "serve-lines");
    await serveLeft(el, "[data-fired-line=ready]");
    expect(calls).toEqual([{ items: [{ lineId: "ready", quantity: "0.125" }] }]);
  },
);

it("keeps a future snooze quiet and offers Clear snooze", async () => {
  const data = current(
    [],
    [
      group("g", [row("held", { released: false })], {
        remindAt: new Date(now + 300_000).toISOString(),
      }),
    ],
  );
  data.reminder = { groupId: "g", dueAt: new Date(now + 300_000).toISOString() };
  const el = await mount(data);
  expect(root(el).querySelector("[data-reminder-fire]")).toBeNull();
  const calls = collect(el, "unsnooze-group");
  await click(el, "[data-reminder-unsnooze]");
  expect(calls).toEqual([{ groupId: "g" }]);
  el.now = now + 300_000;
  await el.updateComplete;
  expect(root(el).querySelector("[data-reminder-fire]")).toBeTruthy();
});

it("refreshes translated labels in place", async () => {
  const el = await mount(current([row("Bravas", { readyAt: at(59) })]));
  setLocale("es");
  await el.updateComplete;
  expect(find(el, "h2").textContent).toBe("Enviado");
  expect(second(el, "[data-fired-line=Bravas]")).toBe("Listo hace 1 min");
});

it("keeps the browser menu off a fired dish during a touch hold", async () => {
  const el = await mount(current([row("Bravas", { readyAt: at(59) })]));
  expect(touchContextMenu(find(el, "[data-sent-row=Bravas]"))).toBe(true);
});

it("does not open or serve after pointer cancellation or a scrolling movement", async () => {
  const el = await mount(current([row("Bravas", { readyAt: at(59) })]));
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  const dish = find(el, "[data-sent-row=Bravas]");
  for (const end of ["pointercancel", "pointermove"] as const) {
    dish.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        composed: true,
        pointerId: 1,
        pointerType: "touch",
        button: 0,
        clientX: 10,
        clientY: 10,
      }),
    );
    window.dispatchEvent(new PointerEvent(end, { pointerId: 1, clientX: 10, clientY: 50 }));
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 10, clientY: 50 }));
    dish.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }),
    );
    await el.updateComplete;
  }
  expect(serves).toEqual([]);
  expect(details).toEqual([]);
  expect(dish.getAttribute("aria-expanded")).toBe("false");
  dish.click();
  await el.updateComplete;
  expect(dish.getAttribute("aria-expanded")).toBe("true");
  find(el, "[data-fired-line=Bravas] [data-sent-serve]").click();
  expect(serves).toEqual([{ items: [{ lineId: "Bravas", quantity: "1" }] }]);
});

it("opens served and held details, preserving notes, extras and no-kitchen status", async () => {
  const el = await mount(
    current(
      [
        row("served", { servedQuantity: "1.000", servedAt: at(59), note: "No salt" }),
        row("water", {
          firedAt: null,
          readyAt: at(59),
          extras: [
            {
              lineId: "ice",
              name: "Ice",
              quantity: "1.000",
              netAmount: "0.25",
              unitPriceGross: "0.25",
              priceQuantity: "1.000",
            },
          ],
        }),
      ],
      [group("g", [row("held", { released: false })])],
    ),
  );
  const details = collect(el, "sent-line-info");
  expect(second(el, "[data-served-line=served]")).toBe("");
  await expect
    .element(find(el, "[data-served-line=served] [data-sent-row]"))
    .toHaveAccessibleName(/Served/);
  expect(text(find(el, "[data-served-line=served] .row-note"))).toBe(
    `${t("line.note.kitchen")}: No salt`,
  );
  expect(second(el, "[data-fired-line=water]")).toBe("Ice · Ready 1 min ago");
  await openRow(el, "[data-held-line=held]");
  await closeDetails(el, "[data-held-line=held]");
  await openRow(el, "[data-served-line=served]");
  expect(details).toEqual([
    { lineId: "held", workingOrderId: "b1", kind: "held" },
    { lineId: "served", workingOrderId: "b1", kind: "served" },
  ]);
  const old = find(el, "[data-served-line=served] [data-sent-row]");
  el.busy = true;
  old.click();
  el.busy = false;
  el.snapshot = null;
  old.click();
  el.remove();
  old.click();
  expect(details).toHaveLength(2);
});

it("rejects stale group/reminder commands and suppresses disabled service actions", async () => {
  const data = current([], [group("g", [row("held", { released: false })])]);
  data.reminder = { groupId: "g", dueAt: new Date(now).toISOString() };
  const el = await mount(data);
  const fire = find(el, "[data-reminder-fire]");
  const snooze = find(el, "[data-reminder-snooze]");
  expectButtonEdges(fire);
  const fires = collect(el, "fire-group"),
    snoozes = collect(el, "snooze-group");
  el.busy = true;
  fire.click();
  snooze.click();
  await el.updateComplete;
  expect((fire as HTMLElementTagNameMap["wt-button"]).variant).toBe("secondary");
  el.busy = false;
  el.snapshot = { scope: "visit-1", billId: "b1", current: { ...data, reminder: null } };
  snooze.click();
  el.snapshot = null;
  fire.click();
  el.remove();
  fire.click();
  expect(fires).toEqual([]);
  expect(snoozes).toEqual([]);
});

it("does not revive stale information controls for food that changed its service state", async () => {
  const el = await mount(current([row("Bravas", { readyAt: at(59) })]));
  const details = collect(el, "sent-line-info");
  await openRow(el, "[data-fired-line=Bravas]");
  const old = find(el, "[data-fired-line=Bravas] [data-sent-row]");
  el.snapshot = {
    scope: "visit-1",
    billId: "b1",
    current: current([row("Bravas", { servedAt: at(59), servedQuantity: "1.000" })]),
  };
  old.click();
  expect(details).toEqual([{ lineId: "Bravas", workingOrderId: "b1", kind: "fired" }]);
});

it("does not turn a held-row hold followed by movement into opening, serving, information or a drag", async () => {
  const el = await mount(
    current([row("ready", { readyAt: at(59) })], [group("g", [row("held", { released: false })])]),
  );
  const details = collect(el, "sent-line-info"),
    serves = collect(el, "serve-lines");
  const dish = find(el, "[data-held-line=held] .sent-row-open");
  dish.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      composed: true,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      clientX: 10,
      clientY: 10,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 550));
  window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 10, clientY: 50 }));
  window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 10, clientY: 50 }));
  await el.updateComplete;
  expect(dish.getAttribute("aria-expanded")).toBe("false");
  expect(details).toEqual([]);
  expect(serves).toEqual([]);
});

it("reads the live clock when none is injected and releases a pointer order after leaving the list", async () => {
  const data = current([
    row("ready", { readyAt: new Date(Date.now() - 60_000).toISOString() }),
    row("unknown", { firedAt: null }),
  ]);
  const el = await mount(data, { now: undefined });
  expect(second(el, "[data-fired-line=ready]")).toBe("Ready 1 min ago");
  expect(text(find(el, "[data-section-title]"))).toContain("Fired");
  const list = find(el, "[data-sent-row=ready]").parentElement!.parentElement!;
  list.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  list.dispatchEvent(new PointerEvent("pointerleave"));
  await el.updateComplete;
  expect(find(el, "[data-sent-row=ready]")).toBeTruthy();
});

it("labels an unknown companion as another bill without exposing its internal id", async () => {
  const el = await mount(
    current(
      [],
      [
        group("g", [
          row("own", { released: false }),
          row("other", { released: false, workingOrderId: "internal-bill-id" }),
        ]),
      ],
    ),
  );
  expect(find(el, "[data-companion=other]").textContent).toContain("Another bill");
  expect(find(el, "[data-companion=other]").textContent).not.toContain("internal-bill-id");
});

it("marks a sent row's and a companion's dish name in the venue's content language", async () => {
  const previous = currentContentLanguages();
  setContentLanguages({ defaultLanguage: "ca", languages: ["ca"] });
  try {
    const el = await mount(
      current(
        [row("fired")],
        [
          group("g", [
            row("own", { released: false }),
            row("other", { released: false, workingOrderId: "bill-2" }),
          ]),
        ],
      ),
    );
    for (const selector of [
      "[data-fired-line=fired]",
      "[data-held-line=own]",
      "[data-companion=other]",
    ])
      expect(find(el, `${selector} .product-name`).getAttribute("lang"), selector).toBe("ca");
  } finally {
    setContentLanguages(previous);
  }
});

it("defers a newly due banner until the pressed row is released", async () => {
  const data = current(
    [row("Bravas", { readyAt: at(59) })],
    [group("g", [row("held", { released: false })])],
  );
  const el = await mount(data);
  const dish = find(el, "[data-sent-row=Bravas]");
  const before = dish.getBoundingClientRect().toJSON();
  dish.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerId: 1 }),
  );
  el.snapshot = {
    scope: "visit-1",
    billId: "b1",
    current: { ...data, reminder: { groupId: "g", dueAt: new Date(now).toISOString() } },
  };
  await el.updateComplete;
  expect(dish.getBoundingClientRect().toJSON()).toEqual(before);
  expect(root(el).querySelector("[data-reminder-fire]")).toBeNull();
  dish.dispatchEvent(
    new PointerEvent("pointercancel", { bubbles: true, composed: true, pointerId: 1 }),
  );
  await el.updateComplete;
  expect(root(el).querySelector("[data-reminder-fire]")).toBeTruthy();
});

it("shows the due course once and counts from its due time", async () => {
  const data = current([], [group("g", [row("held", { released: false, courseId: "main" })])]);
  data.retainedCourses = [{ id: "main", name: "Mains", displayOrder: 1, fireNowZoneIds: [] }];
  data.reminder = { groupId: "g", dueAt: "2026-10-18T12:00:00", courseName: "Mains" };
  const el = await mount(data, { now: Date.parse("2026-10-18T12:00:00") });
  expect(find(el, "[data-reminder-fire]").getAttribute("aria-label")).toBe("Fire · Mains");
  expect(find(el, "[data-group-reminder=due] span").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "Fire the mains · 0 min ago",
  );
});

it("marks a reminder due at its own deadline without waiting for another server read or age tick", async () => {
  const data = current([], [group("g", [row("held", { released: false })])]);
  data.reminder = { groupId: "g", dueAt: new Date(Date.now() + 400).toISOString() };
  const el = await mount(data, { now: undefined });
  expect(root(el).querySelector("[data-reminder-fire]")).toBeNull();
  await vi.waitFor(() => expect(root(el).querySelector("[data-reminder-fire]")).toBeTruthy(), {
    timeout: 1500,
  });
});

it("refreshes Ready N min every 20 seconds while a fired row shows, and runs no timer unread, held-only or removed", async () => {
  vi.useFakeTimers({
    toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"],
  });
  try {
    vi.setSystemTime(now);
    const el = await mount(current([row("ready", { readyAt: at(59) })]), {
      snapshot: null,
      now: undefined,
    });
    expect(vi.getTimerCount()).toBe(0);
    el.snapshot = {
      scope: "visit-1",
      billId: "b1",
      current: current([row("ready", { readyAt: at(59) })]),
    };
    await el.updateComplete;
    expect(second(el, "[data-fired-line=ready]")).toBe("Ready 1 min ago");
    await vi.advanceTimersByTimeAsync(20_000);
    await el.updateComplete;
    expect(second(el, "[data-fired-line=ready]")).toBe("Ready 1 min ago");
    await vi.advanceTimersByTimeAsync(40_000);
    await el.updateComplete;
    expect(second(el, "[data-fired-line=ready]")).toBe("Ready 2 min ago");
    el.snapshot = {
      scope: "visit-1",
      billId: "b1",
      current: current([], [group("g", [row("held", { released: false })])]),
    };
    await el.updateComplete;
    expect(vi.getTimerCount()).toBe(0);
    el.snapshot = {
      scope: "visit-1",
      billId: "b1",
      current: current([row("ready", { readyAt: at(59) })]),
    };
    await el.updateComplete;
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it.each([-30_000, 30_000])(
  "moves a course into Done after ten seconds with the till clock offset by %i ms",
  async (offset) => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date", "performance"],
    });
    try {
      const servedAt = at(50);
      vi.setSystemTime(Date.parse(servedAt) + offset);
      const beer = row("Beer");
      const orders = (dish: CurrentOrderRow) =>
        current([], [group("g", [dish], { state: "fired", firedAt: at(48) })]);
      const el = await mount(orders(beer), { now: undefined });
      el.snapshot = {
        ...el.snapshot!,
        current: orders({ ...beer, servedQuantity: "1.000", servedAt }),
      };
      await el.updateComplete;
      const active = "[data-sent-panel] > [data-sent-section=g]";
      expect(find(el, active)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(9999);
      expect(find(el, active)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      expect(find(el, active)).toBeNull();
      expect(find(el, "[data-done] [data-sent-section=g]")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  },
);

it("puts a course already served when the bill opens straight into Done", async () => {
  const servedAt = at(50);
  const el = await mount(current([row("Beer", { servedQuantity: "1.000", servedAt })]), {
    now: Date.parse(servedAt) - 30_000,
  });
  expect(find(el, "[data-done] [data-served-line=Beer]")).not.toBeNull();
  const heading = getComputedStyle(find(el, ".done-heading"));
  expect(heading.textTransform).toBe("uppercase");
  expect(getComputedStyle(find(el, ".done-heading .course-count")).textTransform).toBe("none");
  el.sentPicks = new Set(["Beer"]);
  await el.updateComplete;
  expect(find(el, "[data-done] [data-served-line=Beer]")).not.toBeNull();
});

it("moves fired ages on their own clocks, redrawing the list only while a Ready age shows", async () => {
  vi.useFakeTimers({
    toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"],
  });
  try {
    vi.setSystemTime(now);
    const el = await mount(
      current(
        [],
        [
          group("g", [row("soup", { firedAt: at(50) })], { state: "fired", firedAt: at(48) }),
          group(
            "h",
            [
              row("early", { lineNo: 2, firedAt: at(40) }),
              row("later", { lineNo: 3, released: false, firedAt: null }),
            ],
            { position: 2 },
          ),
        ],
      ),
      { now: undefined },
    );
    const render = vi.spyOn(el as unknown as { render(): unknown }, "render");
    await vi.advanceTimersByTimeAsync(60_000);
    await el.updateComplete;
    expect(text(find(el, "[data-sent-section=g] [data-section-title]"))).toBe("Fired 13 min ago");
    expect(second(el, "[data-fired-line=early]")).toBe("Fired 21 min ago");
    expect(render).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("keeps unreleased fired food visible but serves only released remainders", async () => {
  const el = await mount(
    current([
      row("held-extra", { released: false, firedAt: null }),
      row("served", { servedQuantity: "1.000", servedAt: at(59), lineNo: 2 }),
    ]),
  );
  const all = find(el, "[data-serve-all]") as HTMLElement & { disabled: boolean };
  expect(all.disabled).toBe(true);
  expect(all.getAttribute("variant")).toBe("ghost");
  await openRow(el, '[data-fired-line="held-extra"]');
  expect(every(el, '[data-fired-line="held-extra"] [data-sent-serve]')).toEqual([]);
  expect(find(el, '[data-fired-line="held-extra"]').textContent).toContain("3.00");
  const calls = collect(el, "serve-lines");
  all.click();
  expect(calls).toEqual([]);
  el.snapshot = { ...el.snapshot!, current: current([row("held-extra")]) };
  await el.updateComplete;
  expect(all.disabled).toBe(false);
  expect(all.getAttribute("variant")).toBe("ghost");
  await closeDetails(el, "li[data-open]");
  await click(el, "[data-serve-all]");
  expect(calls).toEqual([{ items: [{ lineId: "held-extra", quantity: "1" }] }]);
});

it("refuses a retained serve control when the latest row has an unreleased component", async () => {
  const el = await mount(current([row("Bravas")]));
  await openRow(el, '[data-fired-line="Bravas"]');
  const dish = find(el, '[data-fired-line="Bravas"] [data-sent-serve]');
  const all = find(el, "[data-serve-all]");
  const calls = collect(el, "serve-lines");
  el.snapshot = { ...el.snapshot!, current: current([row("Bravas", { released: false })]) };
  dish.click();
  all.click();
  expect(calls).toEqual([]);
  await el.updateComplete;
  expect(find(el, '[data-fired-line="Bravas"] [data-sent-row]').getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(every(el, '[data-fired-line="Bravas"] [data-sent-serve]')).toEqual([]);
});

const burgers = [billLine("burger-1", 1), billLine("burger-2", 2), billLine("burger-3", 3)];

it("A803 portion grouping: two identical sent portions show one row of 2, and its Serve 2 serves both", async () => {
  const el = await mount(
    current([
      burger("burger-2", 2),
      burger("burger-1", 1),
      burger("burger-3", 3, { readyAt: at(50) }),
    ]),
    { lines: burgers },
  );
  expect(shownLines(el, "data-fired-line")).toEqual([
    ["burger-3", "Burger", "€9.50"],
    ["burger-1", "Burger × 2", "€19.00"],
  ]);
  const calls = collect(el, "serve-lines");
  await serveLeft(el, "[data-fired-line=burger-1]");
  expect(calls).toEqual([
    {
      items: [
        { lineId: "burger-1", quantity: "1" },
        { lineId: "burger-2", quantity: "1" },
      ],
    },
  ]);
});

it("shows identical portions in separate served and active rows, and serves only what is left", async () => {
  const el = await mount(
    current([
      burger("burger-1", 1, { servedQuantity: "1.000", servedAt: at(55) }),
      burger("burger-2", 2),
      burger("burger-3", 3),
    ]),
    { lines: [{ ...burgers[0]!, servedAt: at(55) }, burgers[1]!, burgers[2]!] },
  );
  expect(shownLines(el, "data-fired-line")).toEqual([["burger-2", "Burger × 2", "€19.00"]]);
  expect(shownLines(el, "data-served-line")).toEqual([["burger-1", "Burger", "€9.50"]]);
  const served = find(el, "[data-served-line] [data-sent-row]");
  expect(served.querySelector(".row-more")).toBeNull();
  expect(find(el, '[data-served-line=burger-1] > wt-icon[name="check"]').checkVisibility()).toBe(
    true,
  );
  await expect.element(page.elementLocator(served)).toHaveAccessibleName(/Served/);
  expect(getComputedStyle(find(el, "[data-fired-line] .row-name")).color).not.toBe(
    getComputedStyle(find(el, "[data-served-line] .row-name")).color,
  );
  const calls = collect(el, "serve-lines");
  await serveLeft(el, "[data-fired-line=burger-2]");
  expect(calls).toEqual([
    {
      items: [
        { lineId: "burger-2", quantity: "1" },
        { lineId: "burger-3", quantity: "1" },
      ],
    },
  ]);
});

it("A803 portion grouping: identical held portions show one row in their group", async () => {
  const held = { released: false, firedAt: null };
  const el = await mount(
    current([], [group("g", [burger("burger-1", 1, held), burger("burger-2", 2, held)])]),
    { lines: burgers.map((line) => ({ ...line, firedAt: null, groupId: "g" })) },
  );
  expect(shownLines(el, "data-held-line")).toEqual([["burger-1", "Burger × 2", "€19.00"]]);
  expect(second(el, "[data-held-line=burger-1]")).toBe("");
});

it("A803 portion grouping: a portion ticked for a guest's allergy stands apart from its twin", async () => {
  const el = await mount(
    current([burger("burger-1", 1), burger("burger-2", 2), burger("burger-3", 3)]),
    {
      lines: burgers,
      allergy: {
        answer: "allergies",
        guests: [
          { id: "guest", position: 0, who: "Blue shirt", allergens: { milk: {} }, note: null },
        ],
        ticks: [{ guestId: "guest", draftLineId: null, workingLineId: "burger-3" }],
        changedBy: null,
        changedAt: null,
        revision: 1,
      },
    } as Partial<Panel>,
  );
  expect(shownLines(el, "data-fired-line")).toEqual([
    ["burger-1", "Burger × 2", "€19.00"],
    ["burger-3", "BurgerBlue shirt", "€9.50"],
  ]);
});

it("A803 portion grouping: a grouped row's information names every member by line number", async () => {
  const held = { released: false, firedAt: null };
  const el = await mount(
    current([], [group("g", [burger("burger-2", 2, held), burger("burger-1", 1, held)])]),
    { lines: burgers.map((line) => ({ ...line, firedAt: null, groupId: "g" })) },
  );
  const details = collect(el, "sent-line-info");
  await openRow(el, "[data-held-line=burger-1]");
  expect(details).toEqual([
    { lineId: "burger-1", workingOrderId: "b1", kind: "held", lineIds: ["burger-1", "burger-2"] },
  ]);
});

it("A803 portion grouping: holding a group ticks every member once and tapping opens its sheet", async () => {
  const el = await mount(current([burger("burger-2", 2), burger("burger-1", 1)]), {
    lines: burgers,
  });
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  const ticks: string[][] = [];
  el.toggleSent = (ids) => ticks.push(ids);
  await el.updateComplete;
  await userEvent.click(find(el, "[data-sent-row=burger-1]"), { delay: 600 });
  await new Promise(requestAnimationFrame);
  expect(ticks).toEqual([["burger-1", "burger-2"]]);
  expect(details).toEqual([]);
  await click(el, "[data-sent-row=burger-1]");
  await el.updateComplete;
  expect(find(el, "[data-sent-row=burger-1]").getAttribute("aria-expanded")).toBe("true");
  expect(details).toEqual([
    { lineId: "burger-1", workingOrderId: "b1", kind: "fired", lineIds: ["burger-1", "burger-2"] },
  ]);
  expect(serves).toEqual([]);
});

it("A803 portion grouping: holding a part-served row ticks what is left and tapping shows both parts", async () => {
  const el = await mount(
    current([
      burger("burger-3", 3),
      burger("burger-1", 1, { servedQuantity: "1.000", servedAt: at(50) }),
      burger("burger-2", 2),
    ]),
    { lines: burgers },
  );
  const serves = collect(el, "serve-lines");
  const details = collect(el, "sent-line-info");
  const ticks: string[][] = [];
  el.toggleSent = (ids) => ticks.push(ids);
  await el.updateComplete;
  await userEvent.click(find(el, "[data-sent-row=burger-2]"), { delay: 600 });
  await new Promise(requestAnimationFrame);
  expect(ticks).toEqual([["burger-2", "burger-3"]]);
  expect(details).toEqual([]);
  await click(el, "[data-sent-row=burger-2]");
  await el.updateComplete;
  expect(find(el, "[data-sent-row=burger-2]").getAttribute("aria-expanded")).toBe("true");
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

describe("A773 at the pass", () => {
  const atPass = (id: string, over: Partial<CurrentOrderRow> = {}) =>
    row(id, {
      firedAt: null,
      kitchen: {
        state: "queued",
        firedAt: null,
        stationId: "grill",
        movable: false,
        phase: "requested",
        requestedAt: at(45),
      },
      ...over,
    });

  it("says a released dish the kitchen asked for is at the pass under a Fired heading", async () => {
    setLocale("es");
    const el = await mount(
      current(
        [
          atPass("burger"),
          row("unknown", { firedAt: null, lineNo: 2 }),
          row("queued", {
            lineNo: 3,
            firedAt: at(50),
            kitchen: {
              state: "queued",
              firedAt: at(50),
              stationId: "grill",
              movable: false,
              phase: "waiting",
              requestedAt: at(50),
            },
          }),
        ],
        [group("g", [row("held", { released: false, firedAt: null })])],
      ),
    );
    expect(headings(el)).toEqual([
      [es["table.group_held"], "", ["fire"]],
      ["Marchado hace 10 min", "", ["serve all"]],
    ]);
    expect(second(el, "[data-fired-line=burger]")).toBe(es["table.at_the_pass"]);
    expect(second(el, "[data-fired-line=unknown]")).toBe("");
    expect(second(el, "[data-fired-line=queued]")).toBe("");
    expect(second(el, "[data-held-line=held]")).toBe("");
  });

  it("writes At the pass capitalised, as the other states read, in English and Spanish", async () => {
    const title = async () =>
      text(find(await mount(current([atPass("burger")])), "[data-section-title]"));
    expect(await title()).toBe("At the pass");
    setLocale("es");
    expect(await title()).toBe(es["table.at_the_pass"]);
  });

  it("heads a section whose every waiting dish is at the pass At the pass, never Fired, in Spanish", async () => {
    setLocale("es");
    const el = await mount(
      current([
        atPass("burger"),
        atPass("chips", { lineNo: 2 }),
        row("done", { lineNo: 3, servedQuantity: "1.000", servedAt: at(55) }),
      ]),
    );
    const title = text(find(el, "[data-section-title]"));
    expect(title).toBe(es["table.at_the_pass"]);
    expect(title).not.toContain(es["table.group_fired"]);
    expect(find(el, "wt-course-heading").shadowRoot!.querySelector('[part="mark"]')).toBeNull();
    expect(find(el, "[data-serve-all]")).toBeTruthy();
    expect(second(el, "[data-fired-line=burger]")).toBe("");
    expect(second(el, "[data-served-line=done]")).toBe("");
    await expect
      .element(find(el, "[data-served-line=done] [data-sent-row]"))
      .toHaveAccessibleName(new RegExp(es["table.row_served"]));
  });

  it("says a dish is at the pass while one of its kitchen items waits there, though its own has fired", async () => {
    const el = await mount(
      current([
        row("burger", {
          firedAt: null,
          requestedAt: at(44),
          kitchen: {
            state: "queued",
            firedAt: at(45),
            stationId: "grill",
            movable: false,
            phase: "waiting",
            requestedAt: at(45),
          },
        }),
      ]),
    );
    expect(text(find(el, "[data-section-title]"))).toBe("At the pass");
  });

  it("does not say a dish is at the pass until the waiter has released it", async () => {
    const el = await mount(current([atPass("burger", { released: false })]));
    expect(text(find(el, "[data-section-title]"))).toBe("Fired");
  });
});

it("combines covered soups of the same type but separates a surcharge and another menu type", async () => {
  const types = [
    ["daily-one", "daily"],
    ["daily-two", "daily"],
    ["special-one", "special"],
    ["daily-three", "daily-older"],
    ["daily-four", "daily-later"],
  ] as const;
  const copies = [
    ["daily-copy", "daily"],
    ["special-copy", "special"],
    ["daily-older-copy", "daily"],
    ["daily-later-copy", "daily"],
  ] as const;
  const setMenus: BillSetMenuState = {
    copies: copies.map(([id, setMenuId]) => ({
      id,
      setMenuId,
      versionId: id,
      name: setMenuId,
      priceCents: 1400,
      lines: [],
      dishes: [],
    })),
    recorded: {},
    exact: true,
    setMenus: types.map(([id, type], index) => ({
      lineId: id,
      copyId: `${type}-copy`,
      lineNo: 10 + index,
    })),
    dishes: (
      [
        ["soup-one", "daily-one", 0],
        ["soup-two", "daily-two", 0],
        ["soup-three", "daily-four", 0],
        ["soup-surcharge", "daily-three", 500],
        ["soup-special", "special-one", 0],
      ] as const
    ).map(([lineId, setMenuLineId, priceCents]) => ({
      lineId,
      setMenuLineId,
      priceCents,
      productId: "soup",
      variantId: null,
      place: 0,
      countsAsCourseId: "starter",
      movable: true,
    })),
  };
  const lines = setMenus.dishes.map(({ lineId, priceCents }, index) => ({
    ...billLine(lineId, index + 1),
    name: "Soup",
    productId: "soup",
    unitPriceGross: priceCents === 500 ? "5.00" : "0.00",
  }));
  const data = current(
    lines.map((line) =>
      row(line.id, {
        lineNo: line.lineNo,
        name: line.name,
        netAmount: line.unitPriceGross,
        readyAt: at(50),
      }),
    ),
  );
  const el = await mount(data, { lines, setMenus });
  expect(shownLines(el, "data-fired-line")).toEqual([
    ["soup-one", "Soup × 3 menu", "€0.00"],
    ["soup-surcharge", "Soup +€5.00", "€5.00"],
    ["soup-special", "Soup menu", "€0.00"],
  ]);
});

it("offers keyboard selection for a sent dish and a mixed course", async () => {
  const ticks: string[][] = [];
  const el = await mount(
    current([], [group("drinks", [row("Beer"), row("Water", { lineNo: 2 })], { state: "fired" })]),
    {
      toggleSent: (ids) => ticks.push(ids),
    },
  );
  const beer = find(el, '[data-sent-select="Beer"]');
  expect(beer.getAttribute("aria-label")).toBe("Select · Beer");
  beer.focus();
  await userEvent.keyboard(" ");
  expect(ticks).toEqual([["Beer"]]);
  el.sentPicks = new Set(["Beer"]);
  await el.updateComplete;
  expect(beer.getAttribute("aria-checked")).toBe("true");
  expect(find(el, '[data-sent-select="Water"]').getAttribute("aria-checked")).toBe("false");
  const course = find(el, 'input[name="select-course"]') as HTMLInputElement;
  expect(course.indeterminate).toBe(true);
  course.focus();
  await userEvent.keyboard(" ");
  expect(ticks[1]).toEqual(["Beer", "Water"]);
  el.sentPicks = new Set(ticks[1]);
  await el.updateComplete;
  expect(course.checked).toBe(true);
  expect(course.indeterminate).toBe(false);
  el.hasDraft = true;
  await el.updateComplete;
  expect(beer.checkVisibility()).toBe(true);
});

it("moves a fully served course to Done after the undo window even with a stale tick", async () => {
  const steady = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => {
    steady.mockRestore();
  });
  const beer = row("Beer", { quantity: "1.000" });
  const el = await mount(current([], [group("drinks", [beer], { state: "fired" })]), {
    sentPicks: new Set(["Beer"]),
  });
  el.snapshot = {
    ...el.snapshot!,
    current: current(
      [],
      [
        group("drinks", [{ ...beer, servedQuantity: "1.000", servedAt: at(59) }], {
          state: "fired",
        }),
      ],
    ),
  };
  await el.updateComplete;
  expect(find(el, "[data-done]")).toBeNull();
  steady.mockReturnValue(10001);
  el.now++;
  await el.updateComplete;
  expect(find(el, "[data-done] [data-served-line=Beer]")).not.toBeNull();
});

it.each([true, false])("keeps capitals and end ticks (selecting %s)", async (selecting) => {
  const el = await mount(
    current(
      [],
      [
        group(
          "drinks",
          [
            row("Beer"),
            row("Water", {
              lineNo: 2,
              quantity: "1.000",
              servedQuantity: "1.000",
              servedAt: at(59),
            }),
          ],
          { state: "fired" },
        ),
      ],
    ),
    { sentPicks: new Set(selecting ? ["Beer"] : []), toggleSent: () => {} },
  );
  expect(getComputedStyle(find(el, ".section-title")).textTransform).toBe("uppercase");
  const tick = find(el, "[data-served-line=Water] > .served-mark");
  expect(tick).not.toBeNull();
  const prices = every(el, ".row-price").map((node) => node.getBoundingClientRect().right);
  expect(prices).toHaveLength(2);
  expect(prices[0]).toBeCloseTo(prices[1]!);
  expect(tick.getBoundingClientRect().left).toBeGreaterThan(prices[0]!);
});

it("ignores both a tap and a hold on a busy sent list", async () => {
  const ticks: string[][] = [];
  const el = await mount(current([burger("burger-1", 1)]), {
    busy: true,
    sentPicks: new Set(["burger-1"]),
    toggleSent: (ids) => ticks.push(ids),
  });
  const button = find(el, "[data-sent-row]");
  await userEvent.click(button);
  await userEvent.click(button, { delay: 600 });
  await new Promise(requestAnimationFrame);
  expect(ticks).toEqual([]);
});

it("shows Late then Forgotten on the folded course and clears it with the wait", async () => {
  const data = current([row("tea")]);
  const wait = { workingOrderId: "b1", groupId: null, courseId: null, waitingSince: at(48) };
  const el = await mount(
    { ...data, courseLateness: [{ ...wait, band: "overdue" }] },
    { hasDraft: true },
  );
  const title = () => text(find(el, "[data-section-title]"));
  expect(title()).toBe("Late 12 min");
  const heading = find(el, "[data-section-title]").closest("wt-course-heading")!;
  expect(getComputedStyle(heading.querySelector("[data-course-alert]")!).textTransform).toBe(
    "uppercase",
  );
  expect(heading.querySelector('wt-icon[name="floor-timer"]')).toBeTruthy();
  el.style.setProperty("--sent-row-bleed", "32px");
  expect(heading.getBoundingClientRect().width).toBe(el.getBoundingClientRect().width + 64);
  const timerColour = () => getComputedStyle(heading.querySelector("wt-icon")!).color;
  const waitColour = () => getComputedStyle(heading.querySelector("[data-course-alert]")!).color;
  expect(timerColour()).toBe(waitColour());
  const lateTint = getComputedStyle(heading).backgroundColor;
  expect(find(el, ".course-count")).toBeTruthy();
  el.now = now + 11 * 60_000;
  el.snapshot = {
    ...el.snapshot!,
    current: { ...data, courseLateness: [{ ...wait, band: "forgotten" }] },
  };
  await el.updateComplete;
  expect(title()).toBe("Forgotten 23 min");
  expect(getComputedStyle(heading).backgroundColor).not.toBe(lateTint);
  expect(timerColour()).toBe(waitColour());
  el.snapshot = { ...el.snapshot!, current: data };
  await el.updateComplete;
  expect(title()).not.toMatch(/Forgotten|Late/);
  expect(find(el, "wt-course-heading").getBoundingClientRect().width).toBe(
    el.getBoundingClientRect().width + 64,
  );
});

it("keeps Forgotten beside Waiting for payment on a mixed pay-first round", async () => {
  const data = current([row("tea"), row("coffee", { lineNo: 2, released: false, firedAt: null })]);
  data.courseLateness = [
    {
      workingOrderId: "b1",
      groupId: null,
      courseId: null,
      band: "forgotten",
      waitingSince: at(37),
    },
  ];
  const el = await mount(data, { tablePayFirst: true });
  const title = text(find(el, "[data-section-title]"));
  expect(title).toContain("Waiting for payment");
  expect(title).toContain("Forgotten 23 min");
});
