import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { cellKey } from "../routing.js";
import type { CellAddress, RouteTarget, RoutingCell, RoutingPeriod } from "../routing.js";
import type { RetiredFallbackRoutingView as RoutingView } from "../../test/retired-routing-fixture-types.js";
import type { RoutingGrid } from "./routing-grid.js";
import "./routing-grid.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(async () => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
  await page.viewport(1280, 800);
});

const station = (stationId: string): RouteTarget => ({ kind: "station", stationId });
const NO_PREP: RouteTarget = { kind: "no_preparation" };

/**
 * Kitchen is the default. Old kitchen is disabled and falls back to Kitchen. Drinks go to the Bar
 * everywhere, Cocktails to the Terrace bar on the Terrace, Burger is set to Kitchen (equal to what
 * it would inherit), Food on the Inside goes to the disabled Old kitchen, and nothing on the
 * Terrace is prepared unless a row says otherwise.
 */
function routing(overrides: Partial<RoutingView> = {}): RoutingView {
  const cells: RoutingCell[] = [
    { row: { kind: "category", categoryId: "drinks" }, zoneId: null, target: station("bar") },
    {
      row: { kind: "category", categoryId: "cocktails" },
      zoneId: "terrace",
      target: station("tbar"),
    },
    { row: { kind: "product", productId: "burger" }, zoneId: null, target: station("kitchen") },
    { row: { kind: "category", categoryId: "food" }, zoneId: "inside", target: station("old") },
    { row: { kind: "all" }, zoneId: "terrace", target: NO_PREP },
  ];
  return {
    stationTimes: [
      {
        stationId: "old",
        status: { open: false, why: "switched_off" },

        fallbackStationId: "kitchen",
        today: null,
        closedSendsTo: "kitchen",
      },
    ],
    periods: [],
    todayEnds: null,
    clockReadable: true,
    zones: [
      { id: "terrace", name: "Terrace", departmentId: null },
      { id: "inside", name: "Inside", departmentId: null },
    ],
    categories: [
      { id: "drinks", name: "Drinks", parentId: null },
      { id: "cocktails", name: "Cocktails", parentId: "drinks" },
      { id: "food", name: "Food", parentId: null },
    ],
    products: [
      { id: "mojito", name: "Mojito", categoryId: "cocktails" },
      { id: "cola", name: "Cola", categoryId: "drinks" },
      { id: "burger", name: "Burger", categoryId: "food" },
      { id: "bread", name: "Bread", categoryId: null },
    ],
    cells,
    defaultStationId: "kitchen",
    stations: [
      { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
      { id: "bar", name: "Bar", active: true, colour: "blue" },
      { id: "tbar", name: "Terrace bar", active: true, colour: "teal" },
      { id: "old", name: "Old kitchen", active: false, colour: "brown" },
    ],
    canMakeDefault: true,
    ...overrides,
  };
}

interface Emitted {
  changes: { address: CellAddress; target: RouteTarget | null }[];
}

async function mount(
  model: RoutingView = routing(),
  props: Partial<RoutingGrid> = {},
): Promise<{ el: RoutingGrid; emitted: Emitted }> {
  const host = document.createElement("div");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = document.createElement("venue-routing-grid");
  Object.assign(el, { model, ...props });
  const emitted: Emitted = { changes: [] };
  el.addEventListener("routing-cell-change", (event) =>
    emitted.changes.push((event as CustomEvent<Emitted["changes"][number]>).detail),
  );

  host.append(el);
  await el.updateComplete;
  return { el, emitted };
}

const root = (el: RoutingGrid) => el.shadowRoot!;
const bodyRows = (el: RoutingGrid) => [...root(el).querySelectorAll("tbody tr")];
const rowLabels = (el: RoutingGrid) =>
  bodyRows(el).map((row) => {
    const name = row.querySelector("th .name")!.textContent!.replace(/\s+/g, " ").trim();
    const expanded = row.querySelector("th .toggle")?.getAttribute("aria-expanded");
    // The test prefixes let row lists assert visibility and expanded state together.
    return expanded === undefined ? name : `${expanded === "true" ? "▾" : "▸"} ${name}`;
  });
const cell = (el: RoutingGrid, row: string, zone: string) =>
  root(el).querySelector<HTMLElement>(`td[data-row="${row}"][data-zone="${zone}"]`)!;
type Combo = HTMLElementTagNameMap["wt-combobox"];
type Editor = HTMLElementTagNameMap["routing-cell-editor"];
/** The cell's link; `null` where the cell draws none. */
const combo = (el: RoutingGrid, row: string, zone: string) =>
  cell(el, row, zone).querySelector<HTMLAnchorElement>('a[data-test="routing-cell"]');
/** Test setup: opens each closed category toggle until none is closed. */
async function openAll(el: RoutingGrid): Promise<void> {
  for (;;) {
    const closed = root(el).querySelector<HTMLButtonElement>(
      'button.toggle[aria-expanded="false"]',
    );
    if (closed === null) return;
    closed.click();
    await el.updateComplete;
  }
}

it.each([390, 1280])("shows a small muted category chevron that turns at %i px", async (width) => {
  await page.viewport(width, 800);
  const { el } = await mount();
  const toggle = root(el).querySelector<HTMLElement>('[data-category="drinks"]')!;
  const icon = toggle.querySelector("wt-icon")!;
  await icon.updateComplete;
  expect(icon.name).toBe("chevron-down");
  expect(icon.shadowRoot!.querySelector("path")).not.toBeNull();
  if (width === 1280)
    expect(icon.parentElement!.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
  const style = getComputedStyle(icon);
  expect([style.width, style.color, style.rotate]).toEqual(["12px", "rgb(98, 99, 102)", "-90deg"]);
  await userEvent.click(toggle);
  await el.updateComplete;
  expect(style.rotate).toBe("0deg");
});

describe("the toolbar", () => {
  it("keeps the search-count status rendered before the first query", async () => {
    const { el } = await mount();
    const status = root(el).querySelector<HTMLElement>('[role="status"]')!;
    expect(status.textContent).toBe("");
    expect(getComputedStyle(status).display).not.toBe("none");
    const field = root(el).querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
    await field.updateComplete;
    await userEvent.fill(field.shadowRoot!.querySelector<HTMLInputElement>("input")!, "moj");
    await el.updateComplete;
    expect(root(el).querySelector('[role="status"]')).toBe(status);
    expect(status.textContent).toBe("1 match");
    expect(getComputedStyle(status).display).not.toBe("none");
  });

  it("holds the search and no button", async () => {
    const { el } = await mount();
    const toolbar = root(el).querySelector(".toolbar")!;
    expect(toolbar.querySelectorAll("wt-button, button")).toHaveLength(0);
    expect([...toolbar.children].map((child) => child.localName)).toEqual(["wt-input"]);
  });

  it("closing an open category of the search leaves the ordinary tree alone", async () => {
    const { el } = await mount();
    const input = root(el).querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
    await input.updateComplete;
    const native = input.shadowRoot!.querySelector<HTMLInputElement>("input")!;
    await userEvent.fill(native, "moj");
    await el.updateComplete;
    expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▾ Cocktails", "Mojito"]);
    await userEvent.click(root(el).querySelector<HTMLElement>('button[data-category="drinks"]')!);
    await el.updateComplete;
    expect(rowLabels(el)).toEqual(["All categories", "▸ Drinks"]);
    await userEvent.fill(native, "");
    await el.updateComplete;
    expect(rowLabels(el)[1]).toBe("▸ Drinks");
  });

  it.each([390, 1280])("gives the search the whole row at %i px", async (width) => {
    await page.viewport(width, 800);
    const { el } = await mount();
    const input = root(el).querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
    await input.updateComplete;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const search = input.getBoundingClientRect();
    const toolbar = root(el).querySelector(".toolbar")!.getBoundingClientRect();
    expect(search.width).toBeGreaterThan(0);
    expect(search.left).toBeCloseTo(toolbar.left, 0);
    expect(search.right).toBeCloseTo(toolbar.right, 0);
  });

  const withLunch = () =>
    routing({
      periods: [
        {
          id: "lunch",
          name: "Lunch",
          departmentId: "dining",
          departmentName: "Dining",
          colour: "blue",
          productIds: ["mojito"],
        },
      ],
    });

  it.each(["en", "es"] as const)(
    "puts Period on its own row below the search on a phone, in %s",
    async (locale) => {
      setLocale(locale);
      await page.viewport(390, 800);
      const { el } = await mount(withLunch());
      const field = root(el).querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
      await field.updateComplete;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(window.innerWidth).toBe(390);
      const search = field.getBoundingClientRect();
      const period = root(el).querySelector("[name=period]")!.getBoundingClientRect();
      const toolbar = root(el).querySelector(".toolbar")!.getBoundingClientRect();
      expect(search.left).toBeCloseTo(toolbar.left, 0);
      expect(search.right).toBeCloseTo(toolbar.right, 0);
      expect(period.top).toBeGreaterThanOrEqual(search.bottom);
      expect(period.left).toBeCloseTo(search.left, 0);
      expect(period.right).toBeCloseTo(search.right, 0);
    },
  );

  it("puts Period beside the search, at the row's end, on a wide screen", async () => {
    await page.viewport(1280, 800);
    const { el } = await mount(withLunch());
    const field = root(el).querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
    await field.updateComplete;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const search = field.getBoundingClientRect();
    const period = root(el).querySelector("[name=period]")!.getBoundingClientRect();
    const toolbar = root(el).querySelector(".toolbar")!.getBoundingClientRect();
    expect(search.left).toBeCloseTo(toolbar.left, 0);
    expect(period.left).toBeGreaterThan(search.right);
    expect(period.right).toBeCloseTo(toolbar.right, 0);
    expect(period.top).toBeLessThan(search.bottom);
  });
});
const trigger = (box: HTMLAnchorElement) => box;
/** The name a screen reader reads for `node`. */
const named = (node: Element) => expect.element(page.elementLocator(node));
const containing = (words: string) => new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
/** What `node` draws: its text less the words only a screen reader reads. */
const drawnText = (node: Element) => {
  const copy = node.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll(".visually-hidden")) hidden.remove();
  return copy.textContent!.replace(/\s+/g, " ").trim();
};
/** A whole name, word for word; a comma after a drawn block may read with a space before it. */
const spoken = (words: string) =>
  new RegExp(`^${containing(words).source.replaceAll(", ", " ?, ")}$`);
/** The station the cell's link draws, and whether it is drawn as inherited. */
const shown = (box: HTMLAnchorElement) => {
  const value = box.querySelector(".station")!;
  return { text: value.textContent!.trim(), muted: value.classList.contains("inherited") };
};
/** The look the cell is drawn in: `set`, `inherited`, `differs` or `blank`. */
const styleOf = (box: HTMLAnchorElement) => box.dataset.style;
const editorOf = (el: RoutingGrid) => root(el).querySelector<Editor>("routing-cell-editor");
/** The open cell editor's `wt-close`; take it before the key or click that closes the editor. */
function editorClosed(el: RoutingGrid) {
  const modal = editorOf(el)!.shadowRoot!.querySelector("wt-modal")!;
  return new Promise((resolve) => modal.addEventListener("wt-close", resolve, { once: true }));
}
const field = (editor: Editor, name: string) =>
  editor.shadowRoot!.querySelector<Combo>(`wt-combobox[name="${name}"]`)!;
const editorButton = (editor: Editor, test: string) =>
  editor.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);
/** The station choices offered by the editor the cell opens. */
const optionLabels = (box: Combo) => box.options.map((option) => option.label);

async function openEditor(el: RoutingGrid, box: HTMLAnchorElement): Promise<Editor> {
  box.click();
  await el.updateComplete;
  const editor = editorOf(el)!;
  await editor.updateComplete;
  return editor;
}

async function pick(editor: Editor, name: string, label: string): Promise<void> {
  const box = field(editor, name);
  const option = box.options.find((o) => o.label === label)!;
  box.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: option.value },
      bubbles: true,
      composed: true,
    }),
  );
  await editor.updateComplete;
}

/** The refusal drawn inside a cell's link. */
const errorOf = (el: RoutingGrid, row: string, zone: string) =>
  cell(el, row, zone).querySelector('[data-test="cell-error"]')?.textContent!.trim() ?? "";
const carryingErrors = (el: RoutingGrid) =>
  [...root(el).querySelectorAll<HTMLElement>('td:has([data-test="cell-error"])')].map(
    (td) => `${td.dataset.row}|${td.dataset.zone}`,
  );

/** Opens the cell's editor and saves `label` as its station, or presses Clear setting. */
async function choose(el: RoutingGrid, box: HTMLAnchorElement, label: string): Promise<void> {
  const editor = await openEditor(el, box);
  if (label === "Clear setting") {
    editorButton(editor, "clear-cell")!.click();
  } else {
    await pick(editor, "target", label);
    editorButton(editor, "save-cell")!.click();
  }
  await el.updateComplete;
}

/** Names as a real venue writes them: upper-case categories, one of them three levels down. */
function santet(): RoutingView {
  return routing({
    zones: [{ id: "front", name: "Front Bar", departmentId: null }],
    categories: [
      { id: "santet", name: "Santet Deli Co", parentId: null },
      { id: "agave", name: "AGAVE", parentId: "santet" },
      { id: "clandestina", name: "CLANDESTINA", parentId: "agave" },
      { id: "teas", name: "TEAS", parentId: "santet" },
    ],
    products: [
      { id: "reposado", name: "Clandestina Reposado", categoryId: "clandestina" },
      { id: "milk", name: "Tea with milk", categoryId: "teas" },
    ],
    cells: [
      { row: { kind: "category", categoryId: "santet" }, zoneId: "front", target: station("bar") },
      {
        row: { kind: "category", categoryId: "clandestina" },
        zoneId: null,
        target: station("kitchen"),
      },
    ],
  });
}

/** The row's header cell, found through its Every zone cell. */
const rowHeader = (el: RoutingGrid, row: string) =>
  cell(el, row, "every").closest("tr")!.querySelector("th")!;
/** The text nodes under `within` that draw letters, outside the expand arrow. */
function texts(within: Node): Text[] {
  const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent!.trim() !== "" && node.parentElement?.closest(".arrow") === null) {
      found.push(node as Text);
    }
  }
  return found;
}
/** The line boxes the characters `start`..`end` of `text` are drawn in. */
function boxes(text: Text, start = 0, end = text.length): DOMRect[] {
  const range = document.createRange();
  range.setStart(text, start);
  range.setEnd(text, end);
  return [...range.getClientRects()];
}
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe("venue-routing-grid", () => {
  it("a category's toggle opens and closes its rows, and focus stays on the toggle", async () => {
    const { el } = await mount();
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▸ Drinks",
      "▸ Cocktails",
      "▸ Food",
      "Burger",
      "No category",
      "Bread",
    ]);
    const drinks = root(el).querySelector<HTMLButtonElement>('button[data-category="drinks"]')!;
    expect(drinks.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(drinks);
    await el.updateComplete;
    expect(drinks.getAttribute("aria-expanded")).toBe("true");
    expect(root(el).activeElement).toBe(drinks);
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▾ Drinks",
      "▸ Cocktails",
      "Cola",
      "▸ Food",
      "Burger",
      "No category",
      "Bread",
    ]);

    const cocktails = root(el).querySelector<HTMLButtonElement>(
      'button[data-category="cocktails"]',
    )!;
    await userEvent.click(cocktails);
    await el.updateComplete;
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▾ Drinks",
      "▾ Cocktails",
      "Mojito",
      "Cola",
      "▸ Food",
      "Burger",
      "No category",
      "Bread",
    ]);
    expect(root(el).activeElement).toBe(cocktails);

    await userEvent.click(drinks);
    await el.updateComplete;
    expect(rowLabels(el)[1]).toBe("▸ Drinks");
    expect(root(el).activeElement).toBe(drinks);
  });

  it("orders columns Every zone then zones, and rows All then the tree then No category", async () => {
    await page.viewport(1280, 800);
    const { el } = await mount();
    const headers = [...root(el).querySelectorAll<HTMLTableCellElement>("thead th")].map((th) =>
      th.innerText.trim(),
    );
    expect(headers).toEqual(["Category or product", "Every zone", "Terrace", "Inside"]);
    for (const th of root(el).querySelectorAll("thead th"))
      expect(th.getAttribute("scope")).toBe("col");
    const table = root(el).querySelector("table")!;
    const scroller = table.parentElement!;
    expect(scroller.getAttribute("aria-label")).toBe("Route table scroll area");
    expect(scroller.getAttribute("aria-label")).not.toBe(table.getAttribute("aria-label"));
    const order = bodyRows(el).map((row) => row.querySelector("th")!.getAttribute("scope"));
    expect(order[0]).toBe("row");
    expect(rowLabels(el)[0]).toBe("All categories");
    expect(rowLabels(el).at(-2)).toBe("No category");
    expect(rowLabels(el).at(-1)).toBe("Bread");
    expect([...bodyRows(el)[0]!.querySelectorAll("td")].map((td) => td.dataset.zone)).toEqual([
      "every",
      "terrace",
      "inside",
    ]);
  });

  it("shows inherited results muted, blank where they repeat the row's Every zone, and explicit ones unmuted, including explicit-equal", async () => {
    const { el } = await mount(routing(), {});
    await openAll(el);
    await el.updateComplete;
    // Explicit.
    expect(shown(combo(el, "c:drinks", "every")!)).toEqual({ text: "Bar", muted: false });
    // Inherited from Drinks × Every zone, as Cola's own Every zone is: blank.
    expect(shown(combo(el, "p:cola", "terrace")!)).toEqual({ text: "", muted: true });
    // Inherited from Cocktails × Terrace.
    expect(shown(combo(el, "p:mojito", "terrace")!)).toEqual({ text: "Terrace bar", muted: true });
    // Explicit Kitchen, equal to the default it would otherwise inherit.
    expect(shown(combo(el, "p:burger", "every")!)).toEqual({ text: "Kitchen", muted: false });
    // Same-row Every zone counts as inherited for a zone cell, and is blank there.
    expect(shown(combo(el, "p:burger", "terrace")!)).toEqual({ text: "", muted: true });
    // Inherited No preparation from All × Terrace; never blank.
    expect(shown(combo(el, "p:bread", "terrace")!)).toEqual({
      text: "No preparation",
      muted: true,
    });
    expect(shown(combo(el, "p:bread", "every")!)).toEqual({ text: "Kitchen", muted: true });
    expect(shown(combo(el, "all", "terrace")!)).toEqual({ text: "No preparation", muted: false });
    // The accessible label names the row path, the zone, the value and whether it is set here.
    const mojito = trigger(combo(el, "p:mojito", "terrace")!);
    await named(mojito).toHaveAccessibleName(
      spoken("Drinks › Cocktails › Mojito, Terrace: Terrace bar, inherited."),
    );
    await named(trigger(combo(el, "c:drinks", "every")!)).toHaveAccessibleName(
      spoken("Drinks, Every zone: Bar, set here."),
    );
    expect(
      Object.fromEntries(
        [
          ["c:drinks", "every"],
          ["p:cola", "terrace"],
          ["p:mojito", "terrace"],
          ["p:burger", "terrace"],
          ["p:bread", "terrace"],
          ["p:bread", "every"],
          ["all", "terrace"],
        ].map(([row, zone]) => [`${row}|${zone}`, styleOf(combo(el, row!, zone!)!)]),
      ),
    ).toEqual({
      "c:drinks|every": "set",
      "p:cola|terrace": "blank",
      "p:mojito|terrace": "differs",
      "p:burger|terrace": "blank",
      "p:bread|terrace": "differs",
      "p:bread|every": "inherited",
      "all|terrace": "set",
    });
  });

  it("the editor offers active stations, then No preparation, and no Clear for an inherited cell; an inactive saved station is described, not offered", async () => {
    const { el } = await mount();
    await openAll(el);
    await el.updateComplete;
    const editor = await openEditor(el, combo(el, "p:cola", "every")!);
    const box = field(editor, "target");
    expect(editorButton(editor, "clear-cell")).toBeNull();
    expect(optionLabels(box)).toEqual(["Kitchen", "Bar", "Terrace bar", "No preparation"]);
    expect(optionLabels(box).join()).not.toContain("Old kitchen");
    const food = cell(el, "c:food", "inside");
    const old = combo(el, "c:food", "inside")!;
    // The disabled station is named, warned about and its fallback outcome given, beside the field.
    const warning = food.querySelector('[data-test="disabled-target"]')!;
    expect(warning.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "Old kitchen: Disabled. Its work goes to Kitchen.",
    );
    await named(trigger(old)).toHaveAccessibleName(
      spoken(
        "Food, Inside: Old kitchen (Disabled), set here. Old kitchen: Disabled. Its work goes to Kitchen.",
      ),
    );
  });

  it("a saved disabled station is drawn as the saved value, never muted, and cannot be chosen again", async () => {
    const { el, emitted } = await mount();
    const old = combo(el, "c:food", "inside")!;
    // Muted means no saved cell; this cell has one.
    expect(shown(old)).toEqual({ text: "Old kitchen (Disabled)", muted: false });
    expect(old.dataset.target).toBe("station:old");
    const editor = await openEditor(el, old);
    const box = field(editor, "target");
    expect(
      editor.shadowRoot!.querySelector('[data-test="route-explanation"]')!.textContent!.trim(),
    ).toContain("Disabled. Its work goes to Kitchen.");
    expect(box.value).toBe("station:old");
    expect(
      box.options.map((option) => [option.label, option.value === box.value, !!option.disabled]),
    ).toEqual([
      ["Kitchen", false, false],
      ["Bar", false, false],
      ["Terrace bar", false, false],
      ["No preparation", false, false],
      ["Old kitchen (Disabled)", true, true],
    ]);
    // Saving the disabled station again is not a change, so nothing is sent.
    editorButton(editor, "save-cell")!.click();
    await el.updateComplete;
    expect(emitted.changes).toEqual([]);
    expect(old.dataset.target).toBe("station:old");
    expect(shown(old)).toEqual({ text: "Old kitchen (Disabled)", muted: false });
  });

  it("names the replacement when clearing a cell would leave it following a disabled station", async () => {
    const { el } = await mount(
      routing({
        cells: [
          { row: { kind: "category", categoryId: "food" }, zoneId: null, target: station("old") },
          {
            row: { kind: "product", productId: "burger" },
            zoneId: "inside",
            target: station("bar"),
          },
        ],
      }),
    );
    const editor = await openEditor(el, combo(el, "p:burger", "inside")!);
    expect(
      editor.shadowRoot!.querySelector('[data-test="route-explanation"]')?.textContent,
    ).toContain("Without this choice they would go to Kitchen, because Old kitchen is disabled.");
    expect(editor.shadowRoot!.querySelector('[data-test="clear-cell"]')?.textContent?.trim()).toBe(
      "Go back to Kitchen",
    );
  });

  it("explains that clearing leaves the till to ask when there is no replacement", async () => {
    const { el } = await mount(
      routing({
        defaultStationId: null,
        cells: [
          { row: { kind: "category", categoryId: "food" }, zoneId: null, target: station("old") },
          {
            row: { kind: "product", productId: "burger" },
            zoneId: "inside",
            target: station("bar"),
          },
        ],
      }),
    );
    const editor = await openEditor(el, combo(el, "p:burger", "inside")!);
    expect(
      editor.shadowRoot!.querySelector('[data-test="route-explanation"]')?.textContent,
    ).toContain("Without this choice the till will ask where to send its dishes.");
    expect(editor.shadowRoot!.querySelector('[data-test="clear-cell"]')?.textContent?.trim()).toBe(
      "Clear this route",
    );
  });

  it("a saved disabled station is drawn with its Spanish disabled wording", async () => {
    setLocale("es");
    const { el } = await mount();
    const old = combo(el, "c:food", "inside")!;
    await el.updateComplete;
    expect(shown(old)).toEqual({ text: "Old kitchen (Deshabilitada)", muted: false });
  });

  it("a saved disabled station is repaired by Clear setting or by an active station", async () => {
    const address: CellAddress = {
      row: { kind: "category", categoryId: "food" },
      zoneId: "inside",
    };
    const { el, emitted } = await mount();
    await choose(el, combo(el, "c:food", "inside")!, "Clear setting");
    await choose(el, combo(el, "c:food", "inside")!, "Bar");
    expect(emitted.changes).toEqual([
      { address, target: null },
      { address, target: { kind: "station", stationId: "bar" } },
    ]);
  });

  it("the disabled station warning names the default, ignoring the former fallback", async () => {
    const model = routing({
      stationTimes: [
        {
          stationId: "old",
          status: { open: false, why: "switched_off" },

          fallbackStationId: "tbar",
          today: null,
          closedSendsTo: "bar",
        },
        {
          stationId: "tbar",
          status: { open: false, why: "closed_by_hand" },

          fallbackStationId: "bar",
          today: "closed",
          closedSendsTo: "bar",
        },
      ],
    });
    const { el } = await mount(model);
    const warning = cell(el, "c:food", "inside").querySelector('[data-test="disabled-target"]')!;
    expect(warning.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "Old kitchen: Disabled. Its work goes to Kitchen.",
    );
  });

  it("an inactive saved station with no replacement says the till asks", async () => {
    const model = routing({
      defaultStationId: null,
      stationTimes: [
        {
          stationId: "old",
          status: { open: false, why: "switched_off" },

          fallbackStationId: null,
          today: null,
          closedSendsTo: null,
        },
      ],
    });
    const { el } = await mount(model);
    const warning = cell(el, "c:food", "inside").querySelector('[data-test="disabled-target"]')!;
    expect(warning.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "Old kitchen: Disabled. No replacement: the till will ask where to send its dishes.",
    );
  });

  it("the disabled-station warning reads in Spanish", async () => {
    setLocale("es");
    const { el } = await mount();
    const warning = cell(el, "c:food", "inside").querySelector('[data-test="disabled-target"]')!;
    expect(warning.textContent).toContain("Deshabilitada");
    expect(rowLabels(el)).toContain(VENUE_SERVICE_STRINGS.es["routing.no_category"]);
    expect(rowLabels(el)[0]).toBe(VENUE_SERVICE_STRINGS.es["routing.all_categories"]);
  });

  it("blank emits target null; No preparation emits the no_preparation target", async () => {
    const { el, emitted } = await mount();
    // As the screen does: the choice it is previewing is shown until it settles.
    el.addEventListener("routing-cell-change", (event) => {
      el.pending = (event as CustomEvent<NonNullable<RoutingGrid["pending"]>>).detail;
    });
    const drinks = combo(el, "c:drinks", "every")!;
    await choose(el, drinks, "Clear setting");
    expect(emitted.changes).toEqual([
      { address: { row: { kind: "category", categoryId: "drinks" }, zoneId: null }, target: null },
    ]);
    // While the clear is pending, the field shows what the row would inherit once cleared.
    await el.updateComplete;
    expect(shown(drinks)).toEqual({ text: "Kitchen", muted: true });
    expect(drinks.dataset.target).toBe("");

    const bread = combo(el, "p:bread", "inside")!;
    await choose(el, bread, "No preparation");
    await el.updateComplete;
    expect(shown(bread)).toEqual({ text: "No preparation", muted: false });
    // One pending choice at a time: Drinks is back to its saved value.
    expect(shown(drinks)).toEqual({ text: "Bar", muted: false });
    // The editor waits while its choice is pending; the host settles it first.
    el.pending = null;
    await choose(el, bread, "Bar");
    expect(emitted.changes.slice(1)).toEqual([
      {
        address: { row: { kind: "product", productId: "bread" }, zoneId: "inside" },
        target: { kind: "no_preparation" },
      },
      {
        address: { row: { kind: "product", productId: "bread" }, zoneId: "inside" },
        target: { kind: "station", stationId: "bar" },
      },
    ]);
    await el.updateComplete;
    expect(shown(bread)).toEqual({ text: "Bar", muted: false });
    expect(bread.dataset.target).toBe("station:bar");
  });

  it("after a choice the field shows the saved value again unless the host sets it pending", async () => {
    const { el, emitted } = await mount();
    const model = el.model!;
    const drinks = combo(el, "c:drinks", "every")!;
    await choose(el, drinks, "Clear setting");
    expect(emitted.changes).toHaveLength(1);
    await el.updateComplete;
    expect(shown(drinks)).toEqual({ text: "Bar", muted: false });
    expect(drinks.dataset.target).toBe("station:bar");

    // A cancelled preview: the host clears pending and hands back the very same model.
    el.pending = { address: emitted.changes[0]!.address, target: null };
    await el.updateComplete;
    expect(shown(drinks)).toEqual({ text: "Kitchen", muted: true });
    el.pending = null;
    el.model = model;
    await el.updateComplete;
    expect(shown(drinks)).toEqual({ text: "Bar", muted: false });
    expect(drinks.dataset.target).toBe("station:bar");
  });

  it("a pending choice survives a refresh that replaces the model, and only at its own address", async () => {
    const address: CellAddress = { row: { kind: "product", productId: "bread" }, zoneId: "inside" };
    const { el } = await mount(routing(), {
      pending: { address, target: { kind: "station", stationId: "bar" } },
    });
    const bread = combo(el, "p:bread", "inside")!;
    expect(shown(bread)).toEqual({ text: "Bar", muted: false });
    el.model = structuredClone(el.model!);
    await el.updateComplete;
    expect(shown(bread)).toEqual({ text: "Bar", muted: false });
    await named(trigger(bread)).toHaveAccessibleName(spoken("Bread, Inside: Bar, set here."));
    expect(shown(combo(el, "p:bread", "terrace")!)).toEqual({
      text: "No preparation",
      muted: true,
    });
    el.pending = null;
    await el.updateComplete;
    expect(shown(bread)).toEqual({ text: "", muted: true });
  });

  it("removing a zone destroys its open editor instead of handing it to the neighbouring zone", async () => {
    await page.viewport(1280, 800);
    const { el, emitted } = await mount();
    const box = combo(el, "c:drinks", "terrace")!;
    const editor = await openEditor(el, box);
    await pick(editor, "target", "Kitchen");
    el.model = routing({ zones: [{ id: "inside", name: "Inside", departmentId: null }] });
    await el.updateComplete;
    expect(box.isConnected).toBe(false);
    expect(editor.isConnected).toBe(false);
    expect(editorOf(el)).toBeNull();
    expect(combo(el, "c:drinks", "inside")).not.toBe(box);
    expect(root(el).querySelector('td[data-zone="terrace"]')).toBeNull();
    const headers = [...root(el).querySelectorAll<HTMLTableCellElement>("thead th")].map((th) =>
      th.innerText.trim(),
    );
    expect(headers).toEqual(["Category or product", "Every zone", "Inside"]);
    // A save in the departed editor reaches nobody.
    editorButton(editor, "save-cell")!.click();
    await el.updateComplete;
    expect(emitted.changes).toEqual([]);
  });

  it("the grid's events reach an ancestor outside it, and the inner field's change event does not", async () => {
    const { el } = await mount();
    const outside = el.parentElement!;
    const heard: string[] = [];
    for (const name of [
      "routing-cell-change",
      "wt-change",
      "routing-cell-save",
      "routing-cell-clear",
      "routing-cell-close",
    ]) {
      outside.addEventListener(name, () => heard.push(name));
    }
    await choose(el, combo(el, "c:drinks", "every")!, "Kitchen");
    expect(heard).toEqual(["routing-cell-change"]);
  });

  it("choosing the value already saved emits nothing", async () => {
    const { el, emitted } = await mount();
    await choose(el, combo(el, "c:drinks", "every")!, "Bar");
    expect(emitted.changes).toEqual([]);
  });

  it("Enter/Space opens the editor, Escape cancels it and restores focus", async () => {
    const { el, emitted } = await mount();
    const button = combo(el, "c:drinks", "every")!;
    button.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(editorOf(el)?.open).toBe(true));
    await editorOf(el)!.updateComplete;
    let closed = editorClosed(el);
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(editorOf(el)).toBeNull());
    await vi.waitFor(() => expect(root(el).activeElement).toBe(button));
    await userEvent.keyboard(" ");
    await vi.waitFor(() => expect(editorOf(el)?.open).toBe(true));
    await editorOf(el)!.updateComplete;
    closed = editorClosed(el);
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(editorOf(el)).toBeNull());
    await vi.waitFor(() => expect(root(el).activeElement).toBe(button));
    expect(emitted.changes).toEqual([]);
    expect(shown(button)).toEqual({ text: "Bar", muted: false });
  });

  it("set, following and default cells link to their own address; Ctrl-click leaves them to the browser; a plain click opens the editor; the default stays text without permission", async () => {
    const { el } = await mount();
    for (const [row, zone, style, word] of [
      ["c:drinks", "every", "set", "c%3Adrinks%7Cevery"],
      ["c:food", "every", "inherited", "c%3Afood%7Cevery"],
      ["c:drinks", "terrace", "blank", "c%3Adrinks%7Cterrace"],
      ["all", "every", "set", "default"],
    ] as const) {
      const link = combo(el, row, zone)!;
      expect(styleOf(link), row).toBe(style);
      expect(link.getAttribute("href")).toBe(`/prep-stations/view/routing/cell/${word}`);
      expect(getComputedStyle(link).textDecorationLine).toBe("none");
      expect(getComputedStyle(link).color).toBe(getComputedStyle(link.parentElement!).color);
      let leftToBrowser = false;
      el.addEventListener(
        "click",
        (event) => {
          leftToBrowser = !event.defaultPrevented;
          event.preventDefault();
        },
        { once: true },
      );
      await userEvent.click(link, { modifiers: ["ControlOrMeta"] });
      await el.updateComplete;
      expect(leftToBrowser, row).toBe(true);
      expect(editorOf(el)).toBeNull();
      const editor = await openEditor(el, link);
      expect(cellKey(editor.cell!.address)).toBe(`${row}|${zone}`);
      const closed = editorClosed(el);
      await userEvent.keyboard("{Escape}");
      await closed;
      await vi.waitFor(() => expect(editorOf(el)).toBeNull());
    }
    const fixed = await mount(routing({ canMakeDefault: false }));
    expect(cell(fixed.el, "all", "every").querySelector("a")).toBeNull();
  });

  it("All × Every zone shows the default without an editing action in a read-only view", async () => {
    const { el } = await mount(routing({ canMakeDefault: false }));
    const fixed = cell(el, "all", "every");
    expect(fixed.textContent!.trim()).toBe("Kitchen");
    expect(fixed.querySelector("a, button")).toBeNull();
    const repair = await mount(routing({ defaultStationId: null, canMakeDefault: false }));
    expect(cell(repair.el, "all", "every").textContent!.trim()).toBe("No station");
    expect(cell(repair.el, "all", "every").querySelector("a, button")).toBeNull();
  });

  it("a server refusal shows beside the field and once in the bottom action message, and retry stays enabled", async () => {
    const message = "This station was disabled. Choose another.";
    const address: CellAddress = { row: { kind: "category", categoryId: "drinks" }, zoneId: null };
    const { el, emitted } = await mount(routing(), { refusal: { address, message } });
    const box = combo(el, "c:drinks", "every")!;
    expect(errorOf(el, "c:drinks", "every")).toBe(message);
    const actions = root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
    expect(actions.error).toBe(`Drinks, Every zone: ${message}`);
    // Nowhere else: only one cell and the bottom message carry it.
    expect(carryingErrors(el)).toEqual(["c:drinks|every"]);
    expect(trigger(box).getAttribute("aria-disabled")).toBeNull();
    await choose(el, box, "Kitchen");
    expect(emitted.changes).toEqual([
      { address, target: { kind: "station", stationId: "kitchen" } },
    ]);

    el.refusal = null;
    await el.updateComplete;
    expect(actions.error).toBe("");
    expect(errorOf(el, "c:drinks", "every")).toBe("");
  });

  it("the No category heading heads its own row group and nothing above it", async () => {
    const { el } = await mount();
    const heading = [...root(el).querySelectorAll("th")].find(
      (th) => th.textContent!.trim() === "No category",
    )!;
    expect(heading.getAttribute("scope")).toBe("rowgroup");
    const group = heading.closest("tbody")!;
    expect(
      [...group.querySelectorAll("tr")].map((row) => row.querySelector("th")!.textContent!.trim()),
    ).toEqual(["No category", "Bread"]);
    expect(root(el).querySelectorAll("tbody")).toHaveLength(2);
    expect(root(el).querySelector("tbody")!.textContent).not.toContain("No category");
  });

  it("the bottom refusal names a product cell by its path and zone, in Spanish too", async () => {
    setLocale("es");
    const address: CellAddress = {
      row: { kind: "product", productId: "mojito" },
      zoneId: "terrace",
    };
    const { el } = await mount(routing(), { refusal: { address, message: "Rechazado." } });
    const actions = root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
    // Mojito sits under a collapsed category, so its row is not even shown.
    expect(actions.error).toBe("Drinks › Cocktails › Mojito, Terrace: Rechazado.");
  });

  it("the No category row has an editor in every zone column, addressed to No category, never All categories", async () => {
    const model = routing({
      cells: [
        ...routing().cells,
        { row: { kind: "no_category" }, zoneId: "inside", target: station("bar") },
      ],
    });
    const { el, emitted } = await mount(model);
    const heading = bodyRows(el).find(
      (row) => row.querySelector("th")!.textContent!.trim() === "No category",
    )!;
    const tds = [...heading.querySelectorAll<HTMLElement>("td[data-row]")];
    expect(tds.map((td) => `${td.dataset.row}|${td.dataset.zone}`)).toEqual([
      "no_category|every",
      "no_category|terrace",
      "no_category|inside",
    ]);
    expect(shown(combo(el, "no_category", "inside")!)).toEqual({ text: "Bar", muted: false });
    // Inherited from All categories × Terrace.
    expect(shown(combo(el, "no_category", "terrace")!)).toEqual({
      text: "No preparation",
      muted: true,
    });
    // Inherited from the default station.
    expect(shown(combo(el, "no_category", "every")!)).toEqual({ text: "Kitchen", muted: true });
    // An uncategorised product inherits the No category cell.
    expect(shown(combo(el, "p:bread", "inside")!)).toEqual({ text: "Bar", muted: true });
    const every = combo(el, "no_category", "every")!;
    const editor = await openEditor(el, every);
    expect(editorButton(editor, "clear-cell")).toBeNull();
    expect(optionLabels(field(editor, "target"))).toEqual([
      "Kitchen",
      "Bar",
      "Terrace bar",
      "No preparation",
    ]);
    await choose(el, every, "No preparation");
    expect(emitted.changes).toEqual([
      {
        address: { row: { kind: "no_category" }, zoneId: null },
        target: { kind: "no_preparation" },
      },
    ]);
    expect(heading.querySelector("th button")).toBeNull();
    expect(heading.querySelector("th")!.textContent!.trim()).toBe("No category");
    // Every editor in the grid addresses a real row: All, No category, a category or a product.
    for (const td of root(el).querySelectorAll<HTMLElement>("td[data-row]")) {
      expect(td.dataset.row).toMatch(/^(all|no_category|c:.+|p:.+)$/);
    }
  });

  it("a saved No category cell keeps its row with no product under it, and its editor clears it", async () => {
    const filed = routing().products.filter((product) => product.categoryId !== null);
    const without = await mount(routing({ products: filed }));
    expect(rowLabels(without.el)).not.toContain("No category");
    expect(root(without.el).querySelector('td[data-row="no_category"]')).toBeNull();

    const { el, emitted } = await mount(
      routing({
        products: filed,
        cells: [
          ...routing().cells,
          { row: { kind: "no_category" }, zoneId: "inside", target: station("bar") },
        ],
      }),
    );
    expect(rowLabels(el).slice(-1)).toEqual(["No category"]);
    expect(shown(combo(el, "no_category", "inside")!)).toEqual({ text: "Bar", muted: false });
    await choose(el, combo(el, "no_category", "inside")!, "Clear setting");
    expect(emitted.changes).toEqual([
      { address: { row: { kind: "no_category" }, zoneId: "inside" }, target: null },
    ]);
  });

  it.each([
    ["en", "No category, Inside: Refused."],
    ["es", "Sin categoría, Inside: Refused."],
  ] as const)("the bottom refusal names a No category cell in %s", async (locale, text) => {
    setLocale(locale);
    const address: CellAddress = { row: { kind: "no_category" }, zoneId: "inside" };
    const { el } = await mount(routing(), { refusal: { address, message: "Refused." } });
    const actions = root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
    expect(actions.error).toBe(text);
    expect(errorOf(el, "no_category", "inside")).toBe("Refused.");
    expect(errorOf(el, "all", "inside")).toBe("");
    expect(carryingErrors(el)).toEqual(["no_category|inside"]);
  });

  /** No category × Every zone goes to the Bar; All categories × Terrace is No preparation. */
  const noCategoryAtBar = () =>
    routing({
      cells: [
        ...routing().cells,
        { row: { kind: "no_category" }, zoneId: null, target: station("bar") },
      ],
    });

  it("a No category cell inherits its own row's Every zone before All categories × its zone", async () => {
    const { el } = await mount(noCategoryAtBar());
    expect(shown(combo(el, "no_category", "every")!)).toEqual({ text: "Bar", muted: false });
    expect(shown(combo(el, "no_category", "terrace")!)).toEqual({ text: "", muted: true });
    expect(shown(combo(el, "p:bread", "terrace")!)).toEqual({ text: "", muted: true });
    expect(shown(combo(el, "all", "terrace")!)).toEqual({ text: "No preparation", muted: false });
  });

  it.each([
    ["en", "No category, Terrace: Bar, inherited.", "No category, Every zone: Bar, set here."],
    ["es", "Sin categoría, Terrace: Bar, heredado.", null],
  ] as const)(
    "a No category editor's label names No category in %s",
    async (locale, zone, every) => {
      setLocale(locale);
      const { el } = await mount(noCategoryAtBar());
      await named(trigger(combo(el, "no_category", "terrace")!)).toHaveAccessibleName(spoken(zone));
      if (every !== null) {
        await named(trigger(combo(el, "no_category", "every")!)).toHaveAccessibleName(
          spoken(every),
        );
      }
    },
  );

  describe("no note on how an extra is made", () => {
    const text = (el: RoutingGrid, row: string, zone: string) => drawnText(cell(el, row, zone));
    const name = (el: RoutingGrid, row: string, zone: string) =>
      named(trigger(combo(el, row, zone)!));

    it("an empty Every zone cell shows and names only the default station it falls through to", async () => {
      const { el } = await mount();
      expect(text(el, "p:bread", "every")).toBe("Kitchen");
      await name(el, "p:bread", "every").toHaveAccessibleName(
        spoken("Bread, Every zone: Kitchen, inherited."),
      );
    });

    it("a No preparation cell, its own or inherited, shows and names only No preparation", async () => {
      const { el } = await mount();
      expect(text(el, "all", "terrace")).toBe("No preparation");
      await name(el, "all", "terrace").toHaveAccessibleName(
        spoken("All categories, Terrace: No preparation, set here."),
      );
      expect(text(el, "p:bread", "terrace")).toBe("No preparation");
      await name(el, "p:bread", "terrace").toHaveAccessibleName(
        spoken("Bread, Terrace: No preparation, inherited."),
      );
    });

    it("a product row storing its own station shows and names only that station", async () => {
      const { el } = await mount();
      await openAll(el);
      await el.updateComplete;
      expect(text(el, "p:burger", "every")).toBe("Kitchen");
      await name(el, "p:burger", "every").toHaveAccessibleName(
        spoken("Food › Burger, Every zone: Kitchen, set here."),
      );
    });

    it("names the editable default cell and shows only the station", async () => {
      const { el } = await mount(routing({ canMakeDefault: true }));
      const initial = combo(el, "all", "every")!;
      expect(shown(initial)).toEqual({ text: "Kitchen", muted: false });
      await named(initial).toHaveAccessibleName(
        spoken("All categories, Every zone: Kitchen, the default station."),
      );
    });

    it("says none of it in Spanish either", async () => {
      setLocale("es");
      const { el } = await mount();
      expect(text(el, "p:bread", "terrace")).toBe(VENUE_SERVICE_STRINGS.es["prep.no_preparation"]);
      await name(el, "p:bread", "terrace").toHaveAccessibleName(
        spoken("Bread, Terrace: Sin preparación, heredado."),
      );
      await name(el, "p:bread", "every").toHaveAccessibleName(
        spoken("Bread, Todas las zonas: Kitchen, heredado."),
      );
    });
  });

  it("zone columns share the width evenly however long a cell's warning is", async () => {
    const { el } = await mount();
    const widths = ["every", "terrace", "inside"].map(
      (zone) => cell(el, "c:food", zone).getBoundingClientRect().width,
    );
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
    // The warning wraps inside its column.
    const warning = cell(el, "c:food", "inside").querySelector<HTMLElement>(
      '[data-test="disabled-target"]',
    )!;
    expect(warning.getBoundingClientRect().width).toBeLessThanOrEqual(widths[2]!);
  });

  it("at phone width the row label column is capped and the zones take most of the width", async () => {
    await page.viewport(390, 800);
    const { el } = await mount();
    const scroller = root(el).querySelector<HTMLElement>('[data-test="grid-scroll"]')!;
    const first = root(el).querySelector("thead th")!.getBoundingClientRect().width;
    expect(first).toBeLessThanOrEqual(128);
    expect(first).toBeLessThan(scroller.clientWidth / 2);
    // A long label wraps instead of widening the column.
    const long = await mount(
      routing({
        products: [
          ...routing().products,
          { id: "x", name: "A very long uncategorised product name", categoryId: null },
        ],
      }),
    );
    const label = [...root(long.el).querySelectorAll("tbody th")].find((th) =>
      th.textContent!.includes("A very long"),
    )!;
    expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(128);
  });

  it("at phone width the Every zone column and the first zone column fit without scrolling", async () => {
    await page.viewport(390, 800);
    const { el } = await mount();
    const scroller = root(el).querySelector<HTMLElement>('[data-test="grid-scroll"]')!;
    expect(scroller.scrollLeft).toBe(0);
    const visibleEnd =
      scroller.getBoundingClientRect().left + scroller.clientLeft + scroller.clientWidth;
    const [label, every, first] = [...root(el).querySelectorAll("thead th")];
    expect((label as HTMLElement).innerText.trim()).toBe("Category");
    expect(bodyRows(el)[0]!.querySelector("th")!.textContent).toContain("and dishes with no route");
    expect(every!.textContent).toContain("Every zone");
    expect(first!.textContent).toContain("Terrace");
    expect(every!.getBoundingClientRect().right).toBeLessThanOrEqual(visibleEnd);
    expect(first!.getBoundingClientRect().right).toBeLessThanOrEqual(visibleEnd);
    expect(cell(el, "c:drinks", "terrace").getBoundingClientRect().right).toBeLessThanOrEqual(
      visibleEnd,
    );
    const padding = () => getComputedStyle(cell(el, "c:drinks", "terrace")).paddingInlineStart;
    expect(padding()).toBe("4px");
    expect(getComputedStyle(label!).paddingInlineStart).toBe("4px");
    await page.viewport(1280, 800);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(padding()).toBe("8px");
  });

  it("scrolls sideways at phone width with the row labels kept in view", async () => {
    await page.viewport(390, 800);
    const { el } = await mount();
    const scroller = root(el).querySelector<HTMLElement>('[data-test="grid-scroll"]')!;
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    const label = bodyRows(el)[0]!.querySelector("th")!;
    expect(getComputedStyle(label).position).toBe("sticky");
    scroller.scrollLeft = 200;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(label.getBoundingClientRect().left).toBeCloseTo(
      scroller.getBoundingClientRect().left + scroller.clientLeft,
      0,
    );
  });

  it("fits Charcuterie and Lunch mains on one line at 390 px", async () => {
    await page.viewport(390, 800);
    const { el } = await mount(
      routing({
        categories: routing().categories.map((category) => ({
          ...category,
          name:
            category.id === "drinks"
              ? "Charcuterie"
              : category.id === "food"
                ? "Lunch mains"
                : category.name,
        })),
      }),
    );
    for (const row of ["c:drinks", "c:food"]) {
      const label = rowHeader(el, row).querySelector<HTMLElement>(".name")!;
      expect(label.scrollWidth, row).toBeLessThanOrEqual(label.clientWidth);
      expect(boxes(texts(label)[0]!), row).toHaveLength(1);
    }
  });

  it("fades the right edge while there are more zones to scroll to", async () => {
    await page.viewport(390, 800);
    const { el } = await mount(routing(), { model: null });
    el.model = routing();
    await el.updateComplete;
    const scroll = root(el).querySelector<HTMLElement>(".scroll")!;
    await vi.waitFor(() => expect(getComputedStyle(scroll).maskImage).toContain("linear-gradient"));
    scroll.focus();
    expect(scroll.matches(":focus-visible")).toBe(true);
    expect(parseFloat(getComputedStyle(scroll).outlineOffset)).toBeLessThan(0);
    scroll.scrollLeft = scroll.scrollWidth;
    await vi.waitFor(() => expect(getComputedStyle(scroll).maskImage).toBe("none"));
  });

  it("keeps long category names inside their own column on a phone", async () => {
    await page.viewport(390, 800);
    const { el } = await mount(
      routing({
        categories: routing().categories.map((category) =>
          category.id === "drinks"
            ? { ...category, name: "Extraordinarylongsinglewordcategory" }
            : category,
        ),
      }),
    );
    const button = root(el).querySelector<HTMLButtonElement>('button[data-category="drinks"]')!;
    const label = button.querySelector<HTMLElement>(".name")!;
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    expect(getComputedStyle(label).overflowX).toBe("hidden");
    await named(button).toHaveAccessibleName("Extraordinarylongsinglewordcategory");
  });

  it("keeps the zone headers in view when the table scrolls down", async () => {
    await page.viewport(390, 800);
    const { el } = await mount();
    const scroller = root(el).querySelector<HTMLElement>('[data-test="grid-scroll"]')!;
    scroller.style.maxBlockSize = "80px";
    const header = root(el).querySelectorAll("thead th")[1]!;
    scroller.scrollTop = 100;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(header.getBoundingClientRect().top).toBeCloseTo(
      scroller.getBoundingClientRect().top + scroller.clientTop,
      0,
    );
  });

  describe("how a cell is drawn", () => {
    /** The computed value a declared token gives `property` on a span beside the grid. */
    const tokenValue = (el: RoutingGrid, property: "color" | "fontWeight", value: string) => {
      const probe = document.createElement("span");
      probe.style[property] = value;
      el.parentElement!.append(probe);
      const computed = getComputedStyle(probe)[property];
      probe.remove();
      return computed;
    };

    it("draws no path in the row labels, even under a closed parent", async () => {
      const { el } = await mount();
      expect(root(el).querySelector("tbody th .path")).toBeNull();
      for (const label of rowLabels(el)) expect(label).not.toContain("›");
    });

    it("draws a station set here bold in the text colour, and a blank cell empty", async () => {
      const { el } = await mount();
      await openAll(el);
      await el.updateComplete;
      for (const [row, zone] of [
        ["c:drinks", "every"],
        ["all", "every"],
        ["all", "terrace"],
      ] as const) {
        const value = getComputedStyle(cell(el, row, zone).querySelector(".station")!);
        expect(value.fontWeight).toBe(tokenValue(el, "fontWeight", "var(--wt-font-weight-bold)"));
        expect(value.color).toBe(tokenValue(el, "color", "var(--wt-color-text)"));
      }
      const blank = combo(el, "p:cola", "terrace")!;
      expect(styleOf(blank)).toBe("blank");
      expect(blank.querySelector(".station")!.textContent).toBe("");
      expect(blank.querySelectorAll(".line")).toHaveLength(0);
    });

    it("keeps a hovered painted cell's fill and outlines it, and outlines a keyboard-focused one the same way", async () => {
      const { el } = await mount();
      const outside = document.createElement("button");
      outside.textContent = "Outside grid";
      el.after(outside);
      await userEvent.click(outside);
      const box = combo(el, "c:drinks", "terrace")!;
      const td = cell(el, "c:drinks", "terrace");
      expect(td.dataset.stationColour).toBe("blue");
      const atRest = getComputedStyle(box);
      const restBackground = atRest.backgroundColor;
      const restFill = getComputedStyle(td).backgroundColor;
      expect(atRest.outlineStyle).toBe("none");
      await userEvent.hover(box);
      expect(box.matches(":hover")).toBe(true);
      const hovered = getComputedStyle(box);
      expect(hovered.backgroundColor).toBe(restBackground);
      expect(restBackground).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(td).backgroundColor).toBe(restFill);
      expect(hovered.outlineStyle).toBe("solid");
      expect(hovered.cursor).toBe("pointer");
      const hoverOutline = [hovered.outlineStyle, hovered.outlineWidth, hovered.outlineColor];
      await userEvent.unhover(box);
      await userEvent.tab();
      box.focus({ focusVisible: true } as FocusOptions);
      expect(box.matches(":focus-visible")).toBe(true);
      const focused = getComputedStyle(box);
      expect([focused.outlineStyle, focused.outlineWidth, focused.outlineColor]).toEqual(
        hoverOutline,
      );
    });

    /** Food on the Inside warns of its disabled station and carries a refusal. */
    const warned = () =>
      mount(routing(), {
        refusal: {
          address: { row: { kind: "category", categoryId: "food" }, zoneId: "inside" },
          message: "This station was disabled. Choose another.",
        },
      });

    it("makes the whole cell the link, with a warning, a refusal or a repair note under the station", async () => {
      const { el } = await warned();
      for (const [grid, row, zone] of [
        [el, "c:drinks", "every"],
        [el, "c:drinks", "terrace"],
        [el, "p:bread", "terrace"],
        [el, "c:food", "inside"],
      ] as const) {
        const td = cell(grid, row, zone).getBoundingClientRect();
        const button = combo(grid, row, zone)!.getBoundingClientRect();
        for (const side of ["left", "top", "width", "height"] as const)
          expect(Math.abs(button[side] - td[side]), `${row}|${zone} ${side}`).toBeLessThan(1.5);
      }
    });

    it("keeps a cell's row, zone and state off the screen, beside its station, never inside it", async () => {
      const { el } = await warned();
      const hidden = [...root(el).querySelectorAll<HTMLElement>("a.cell .visually-hidden")];
      expect(hidden.length).toBeGreaterThan(0);
      for (const span of hidden) {
        expect(span.getBoundingClientRect().width).toBeLessThanOrEqual(1);
        expect(span.closest(".station")).toBeNull();
      }
    });

    it.each([
      ["the disabled-station warning", '[data-test="disabled-target"]'],
      ["the refusal", '[data-test="cell-error"]'],
    ])("a pointer click on %s under the station opens the cell's editor", async (_, selector) => {
      const { el } = await warned();
      const food = cell(el, "c:food", "inside");
      const note = food.querySelector<HTMLElement>(selector)!;
      const notes = combo(el, "c:food", "inside")!.querySelector(".notes");
      expect(notes?.contains(note)).toBe(true);
      await named(combo(el, "c:food", "inside")!).toHaveAccessibleName(
        containing(note.textContent!.replace(/\s+/g, " ").trim()),
      );
      expect(combo(el, "c:drinks", "every")!.querySelector(".notes")).toBeNull();
      await userEvent.click(note);
      await vi.waitFor(() => expect(editorOf(el)?.open).toBe(true));
    });

    it("a pointer click at the bottom of a warned cell opens the cell's editor", async () => {
      const { el } = await warned();
      const food = cell(el, "c:food", "inside");
      const { width, height } = food.getBoundingClientRect();
      await userEvent.click(food, { position: { x: width - 4, y: height - 3 } });
      await vi.waitFor(() => expect(editorOf(el)?.open).toBe(true));
    });

    it("draws a category's name medium and a product's normal", async () => {
      await page.viewport(1280, 800);
      const { el } = await mount(santet());
      await openAll(el);
      await el.updateComplete;
      const weight = (row: string) =>
        getComputedStyle(texts(rowHeader(el, row))[0]!.parentElement!).fontWeight;
      expect(weight("c:agave")).toBe(tokenValue(el, "fontWeight", "var(--wt-font-weight-medium)"));
      expect(weight("p:milk")).toBe(tokenValue(el, "fontWeight", "var(--wt-font-weight-normal)"));
    });

    it("lines a row's name up with the station beside it, in a row as tall as a tap target", async () => {
      await page.viewport(1280, 800);
      const { el } = await mount(santet());
      await openAll(el);
      await el.updateComplete;
      const tap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
      for (const row of ["c:agave", "p:milk", "all"]) {
        const name = boxes(texts(rowHeader(el, row))[0]!);
        expect(name, row).toHaveLength(1);
        const height = rowHeader(el, row).closest("tr")!.getBoundingClientRect().height;
        const noteHeight =
          rowHeader(el, row).querySelector(".all-note")?.getBoundingClientRect().height ?? 0;
        expect(height, row).toBeLessThanOrEqual(tap + noteHeight + 1.5);
        const station = boxes(texts(cell(el, row, "every").querySelector(".station")!)[0]!);
        expect(Math.abs(name[0]!.top - station[0]!.top), row).toBeLessThanOrEqual(2);
      }
      expect(
        root(el).querySelector('button[data-category="agave"]')!.getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(tap);
    });

    it("at phone width breaks a row's name between words, never inside a word that fits", async () => {
      await page.viewport(390, 800);
      const { el } = await mount(santet());
      await openAll(el);
      await el.updateComplete;
      for (const row of ["c:santet", "c:agave", "c:teas", "p:milk"]) {
        const [text] = texts(rowHeader(el, row));
        for (const word of text!.data.matchAll(/\S+/g)) {
          expect(boxes(text!, word.index, word.index + word[0].length), word[0]).toHaveLength(1);
        }
      }
    });
  });

  describe("the cell's link and its editor", () => {
    const dining = { departmentId: "dining", departmentName: "Dining", colour: "blue" as const };
    const lunch: RoutingPeriod = { id: "lunch", ...dining, name: "Lunch", productIds: ["mojito"] };
    const staff: RoutingPeriod = {
      id: "staff",
      ...dining,
      name: "Staff lunch",
      productIds: ["cola", "bread"],
    };
    const drinks: CellAddress = { row: { kind: "category", categoryId: "drinks" }, zoneId: null };
    /** Drinks go to the Kitchen during Lunch; the Terrace serves Dining, the Inside no one. */
    const timed = () =>
      routing({
        periods: [lunch, staff],
        zones: [
          { id: "terrace", name: "Terrace", departmentId: "dining" },
          { id: "inside", name: "Inside", departmentId: null },
        ],
        cells: routing().cells.map((stored) =>
          cellKey(stored) === cellKey(drinks)
            ? { ...stored, periods: [{ periodId: "lunch", target: station("kitchen") }] }
            : stored,
        ),
      });
    const lines = (el: RoutingGrid, row: string, zone: string) =>
      [...combo(el, row, zone)!.querySelectorAll(".line")].map((line) => line.textContent!.trim());

    it("draws the station and its period lines beneath, and names both", async () => {
      const model = {
        ...timed(),
        cells: [
          ...timed().cells,
          {
            row: { kind: "product", productId: "bread" },
            zoneId: "terrace",
            target: NO_PREP,
            periods: [{ periodId: "staff", target: station("bar") }],
          } as RoutingCell,
        ],
      };
      const { el } = await mount(model);
      const own = combo(el, "c:drinks", "every")!;
      expect(own.tagName).toBe("A");
      expect(shown(own)).toEqual({ text: "Bar", muted: false });
      expect(lines(el, "c:drinks", "every")).toEqual(["Lunch: Kitchen"]);
      await named(own).toHaveAccessibleName(
        spoken("Drinks, Every zone: Bar, set here. Lunch: Kitchen"),
      );
      const bread = combo(el, "p:bread", "terrace")!;
      expect(lines(el, "p:bread", "terrace")).toEqual(["Staff lunch: Bar"]);
      expect(drawnText(bread)).toBe("No preparation Staff lunch: Bar");
      await named(bread).toHaveAccessibleName(
        spoken("Bread, Terrace: No preparation, set here. Staff lunch: Bar"),
      );
      // Inherited in the Every zone column: muted, with the deciding cell's lines.
      await openAll(el);
      await el.updateComplete;
      const cola = combo(el, "p:cola", "every")!;
      expect(shown(cola)).toEqual({ text: "Bar", muted: true });
      expect(getComputedStyle(cola.querySelector(".station")!).fontStyle).toBe("normal");
      expect(getComputedStyle(own.querySelector(".station")!).fontStyle).toBe("normal");
      expect(lines(el, "p:cola", "every")).toEqual(["Lunch: Kitchen"]);
      await named(cola).toHaveAccessibleName(
        spoken("Drinks › Cola, Every zone: Bar, inherited. Lunch: Kitchen"),
      );
    });

    describe("a stored line whose period's menus no longer offer the row", () => {
      /** Drinks × Every zone stores Lunch and Staff lunch, each to its own station unless `shared`. */
      const flagged = (notOffered: string[], shared = false) => ({
        ...timed(),
        cells: timed().cells.map((stored) =>
          cellKey(stored) === cellKey(drinks)
            ? {
                ...stored,
                periods: [
                  { periodId: "lunch", target: station("kitchen") },
                  { periodId: "staff", target: station(shared ? "kitchen" : "bar") },
                ].map((line) =>
                  notOffered.includes(line.periodId)
                    ? { ...line, notOffered: true as const }
                    : line,
                ),
              }
            : stored,
        ),
      });
      /** The link's lines and marks, in the order drawn. */
      const drawn = (el: RoutingGrid, row: string, zone: string) =>
        [...combo(el, row, zone)!.querySelectorAll(".line, [data-test='period-flag']")].map(
          (node) => `${node.matches(".line") ? "line" : "flag"}: ${node.textContent!.trim()}`,
        );

      it("draws the mark under its own line in the warning colour, and names it after that line", async () => {
        const { el } = await mount(flagged(["lunch"]));
        expect(drawn(el, "c:drinks", "every")).toEqual([
          "line: Lunch: Kitchen",
          "flag: Not on Lunch menus",
          "line: Staff lunch: Bar",
        ]);
        const own = combo(el, "c:drinks", "every")!;
        await named(own).toHaveAccessibleName(
          spoken(
            "Drinks, Every zone: Bar, set here. Lunch: Kitchen Not on Lunch menus Staff lunch: Bar",
          ),
        );
        const probe = document.createElement("span");
        probe.style.color = "var(--wt-color-warning)";
        el.parentElement!.append(probe);
        const mark = own.querySelector("[data-test='period-flag']")!;
        expect(getComputedStyle(mark).color).toBe(getComputedStyle(probe).color);
        expect(getComputedStyle(mark).color).not.toBe(getComputedStyle(own).color);
        probe.remove();
      });

      it("names both flagged periods of one line in one mark", async () => {
        const { el } = await mount(flagged(["lunch", "staff"], true));
        expect(drawn(el, "c:drinks", "every")).toEqual([
          "line: Lunch, Staff lunch: Kitchen",
          "flag: Not on Lunch, Staff lunch menus",
        ]);
      });

      it("draws no mark where the menus still offer the line, nor under a line a child inherits", async () => {
        const { el } = await mount(flagged([]));
        expect(drawn(el, "c:drinks", "every")).toEqual([
          "line: Lunch: Kitchen",
          "line: Staff lunch: Bar",
        ]);
        el.model = flagged(["lunch"]);
        await openAll(el);
        await el.updateComplete;
        expect(drawn(el, "p:cola", "every")).toEqual([
          "line: Lunch: Kitchen",
          "line: Staff lunch: Bar",
        ]);
        await named(combo(el, "p:cola", "every")!).toHaveAccessibleName(
          spoken("Drinks › Cola, Every zone: Bar, inherited. Lunch: Kitchen Staff lunch: Bar"),
        );
      });

      it("hands the mark to the editor opened on that cell, which notes it under the line", async () => {
        const { el } = await mount(flagged(["lunch"]));
        const editor = await openEditor(el, combo(el, "c:drinks", "every")!);
        const notes = [...editor.shadowRoot!.querySelectorAll("[data-test=period-line]")].map(
          (line) => line.querySelector("[data-test=period-flag]")?.textContent?.trim() ?? null,
        );
        expect(notes).toEqual(["Not on Lunch menus", null]);
      });

      it("says the mark in Spanish", async () => {
        setLocale("es");
        const { el } = await mount(flagged(["lunch"]));
        expect(drawn(el, "c:drinks", "every")[1]).toBe("flag: No está en las cartas de Lunch");
        await named(combo(el, "c:drinks", "every")!).toHaveAccessibleName(
          containing("Lunch: Kitchen No está en las cartas de Lunch Staff lunch: Bar"),
        );
      });
    });

    it("opens the editor with the cell's place, choice, lines, products and zone department", async () => {
      const { el } = await mount(timed());
      await openAll(el);
      await el.updateComplete;
      const own = await openEditor(el, combo(el, "c:drinks", "every")!);
      expect(own.open).toBe(true);
      expect(own.cell).toEqual({
        address: drinks,
        label: "Drinks, Every zone",
        place: "Drinks in all zones",
        inherited: false,
        fallback: { station: "Kitchen", reason: "where dishes with no route go" },
        target: station("bar"),
        periods: [{ periodId: "lunch", target: station("kitchen") }],
      });
      expect([...own.rowProductIds].sort()).toEqual(["cola", "mojito"]);
      expect(own.zoneDepartmentId).toBeNull();
      expect(own.zoneWithoutDepartment).toBe(false);
      expect(own.periods).toEqual([lunch, staff]);
      expect(own.stations).toEqual(el.model!.stations);

      const cola = await openEditor(el, combo(el, "p:cola", "terrace")!);
      expect(cola.cell).toEqual({
        address: { row: { kind: "product", productId: "cola" }, zoneId: "terrace" },
        label: "Drinks › Cola, Terrace",
        target: station("bar"),
        periods: [{ periodId: "lunch", target: station("kitchen") }],
        inherited: true,
        place: "Orders for Cola on the Terrace",
        fallback: { station: "Bar", reason: "the station chosen for Drinks" },
      });
      expect(cola.rowProductIds).toEqual(["cola"]);
      expect(cola.zoneDepartmentId).toBe("dining");
      expect(cola.zoneWithoutDepartment).toBe(false);

      const burger = await openEditor(el, combo(el, "p:burger", "terrace")!);
      expect(burger.cell!.fallback).toEqual({
        station: "Kitchen",
        reason: "the station chosen for Burger in all zones",
      });
      const bread = await openEditor(el, combo(el, "p:bread", "every")!);
      expect(bread.cell!.fallback).toEqual({
        station: "Kitchen",
        reason: "where dishes with no route go",
      });
      expect(bread.cell!.periods).toEqual([]);
      const none = await openEditor(el, combo(el, "no_category", "inside")!);
      expect(none.rowProductIds).toEqual(["bread"]);
      const all = await openEditor(el, combo(el, "all", "inside")!);
      expect([...all.rowProductIds].sort()).toEqual(["bread", "burger", "cola", "mojito"]);
      expect(all.zoneDepartmentId).toBeNull();
      expect(all.zoneWithoutDepartment).toBe(true);
    });

    it("saves a period line with the cell's change, and sends no lines where it had and has none", async () => {
      const { el, emitted } = await mount(timed());
      const editor = await openEditor(el, combo(el, "c:drinks", "every")!);
      const periodsField = editor.shadowRoot!.querySelector<Combo>('[name="line-periods"]')!;
      periodsField.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { values: ["lunch"] },
          bubbles: true,
          composed: true,
        }),
      );
      await editor.updateComplete;
      await pick(editor, "line-target", "Terrace bar");
      editorButton(editor, "save-cell")!.click();
      await el.updateComplete;
      expect(emitted.changes).toEqual([
        {
          address: drinks,
          target: station("bar"),
          periods: [{ periodId: "lunch", target: station("tbar") }],
        },
      ]);
      // Removing the last line still sends the now empty list.
      el.pending = null;
      editorButton(editor, "remove-line")!.click();
      await editor.updateComplete;
      editorButton(editor, "save-cell")!.click();
      await el.updateComplete;
      expect(emitted.changes[1]).toEqual({ address: drinks, target: station("bar"), periods: [] });
    });

    it("hands a refusal at its cell to the open editor, which puts a period's under its line", async () => {
      const { el } = await mount(timed());
      const editor = await openEditor(el, combo(el, "c:drinks", "every")!);
      await pick(editor, "target", "Kitchen");
      el.refusal = {
        address: drinks,
        message: "Request unsuccessful, please try again.",
        code: "route.period_invalid",
        params: { periodId: "lunch", reason: "not_offered" },
      };
      await el.updateComplete;
      await editor.updateComplete;
      const periodsField = editor.shadowRoot!.querySelector<Combo>('[name="line-periods"]')!;
      expect(periodsField.error).toBe("Lunch offers none of these products.");
      // Another cell's refusal is not this editor's.
      el.refusal = {
        address: { row: { kind: "all" }, zoneId: "terrace" },
        message: "This station is disabled. Choose an active station.",
        code: "route.station_inactive",
      };
      await el.updateComplete;
      await editor.updateComplete;
      expect(editor.refusal).toBeUndefined();
    });

    it("waits while its choice is pending, and closes when the host says the choice was saved", async () => {
      const { el } = await mount(timed());
      const editor = await openEditor(el, combo(el, "c:drinks", "every")!);
      el.pending = { address: drinks, target: station("kitchen") };
      await el.updateComplete;
      expect(editor.busy).toBe(true);
      el.pending = null;
      await el.updateComplete;
      expect(editor.busy).toBe(false);
      el.closeEditor();
      await el.updateComplete;
      expect(editorOf(el)).toBeNull();
    });

    /** Timed, plus Cola × Every zone set to the Terrace bar, with Staff lunch at the Bar. */
    const colaEvery: CellAddress = { row: { kind: "product", productId: "cola" }, zoneId: null };
    const withCola = () => ({
      ...timed(),
      cells: [
        ...timed().cells,
        {
          ...colaEvery,
          target: station("tbar"),
          periods: [{ periodId: "staff", target: station("bar") }],
        } as RoutingCell,
      ],
    });
    const expanded = async (model: RoutingView) => {
      const mounted = await mount(model);
      await openAll(mounted.el);
      await mounted.el.updateComplete;
      return mounted;
    };
    const lineColors = (el: RoutingGrid, row: string, zone: string) =>
      [...combo(el, row, zone)!.querySelectorAll(".line")].map(
        (line) => getComputedStyle(line).color,
      );

    it("draws inherited lines muted, including where a zone cell differs", async () => {
      const { el } = await expanded(withCola());
      const mojito = combo(el, "p:mojito", "every")!.querySelector(".station")!;
      const muted = getComputedStyle(mojito).color;
      expect(lines(el, "p:mojito", "every")).toEqual(["Lunch: Kitchen"]);
      expect(lineColors(el, "p:mojito", "every")).toEqual([muted]);
      const own = lineColors(el, "p:cola", "every");
      expect(own).toHaveLength(1);
      expect(own[0]).not.toBe(muted);
      // Drinks × Terrace differs from Drinks × Every zone, so Cola × Terrace draws it in muted ink.
      el.model = {
        ...timed(),
        cells: [
          ...timed().cells,
          {
            row: { kind: "category", categoryId: "drinks" },
            zoneId: "terrace",
            target: station("kitchen"),
            periods: [{ periodId: "lunch", target: station("bar") }],
          } as RoutingCell,
        ],
      };
      await el.updateComplete;
      const differs = combo(el, "p:cola", "terrace")!;
      expect(styleOf(differs)).toBe("differs");
      expect(lines(el, "p:cola", "terrace")).toEqual(["Lunch: Bar"]);
      expect(lineColors(el, "p:cola", "terrace")).toEqual([muted]);
      expect(getComputedStyle(differs.querySelector(".station")!).color).toBe(muted);
    });

    it("draws a waiting choice's own lines with its station, not the saved lines", async () => {
      const { el } = await mount(timed());
      el.pending = {
        address: drinks,
        target: station("kitchen"),
        periods: [{ periodId: "staff", target: station("tbar") }],
      };
      await el.updateComplete;
      const own = combo(el, "c:drinks", "every")!;
      expect(shown(own)).toEqual({ text: "Kitchen", muted: false });
      expect(lines(el, "c:drinks", "every")).toEqual(["Staff lunch: Terrace bar"]);
      await named(own).toHaveAccessibleName(
        spoken("Drinks, Every zone: Kitchen, set here. Staff lunch: Terrace bar"),
      );
      // A waiting choice with no lines draws none.
      el.pending = { address: drinks, target: station("kitchen") };
      await el.updateComplete;
      expect(lines(el, "c:drinks", "every")).toEqual([]);
    });

    it("draws a waiting Clear with the station and lines it would inherit, as inherited", async () => {
      const { el } = await expanded(withCola());
      expect(lines(el, "p:cola", "every")).toEqual(["Staff lunch: Bar"]);
      el.pending = { address: colaEvery, target: null };
      await el.updateComplete;
      const cola = combo(el, "p:cola", "every")!;
      expect(shown(cola)).toEqual({ text: "Bar", muted: true });
      expect(lines(el, "p:cola", "every")).toEqual(["Lunch: Kitchen"]);
      expect(lineColors(el, "p:cola", "every")).toEqual([
        getComputedStyle(cola.querySelector(".station")!).color,
      ]);
      await named(cola).toHaveAccessibleName(
        spoken("Drinks › Cola, Every zone: Bar, inherited. Lunch: Kitchen"),
      );
    });

    it("says when a live update removes the open editor's zone or row with its changes unsaved", async () => {
      const lost: CellAddress[] = [];
      const { el } = await mount(timed());
      el.addEventListener("routing-draft-lost", (event) =>
        lost.push((event as CustomEvent<{ address: CellAddress }>).detail.address),
      );
      const terrace: CellAddress = { ...drinks, zoneId: "terrace" };
      const noTerrace = () =>
        routing({ zones: [{ id: "inside", name: "Inside", departmentId: null }] });
      // Unchanged: nothing is lost.
      await openEditor(el, combo(el, "c:drinks", "terrace")!);
      el.model = noTerrace();
      await el.updateComplete;
      expect(editorOf(el)).toBeNull();
      expect(lost).toEqual([]);
      // Changed: the change is lost, and said so.
      el.model = timed();
      await el.updateComplete;
      await pick(await openEditor(el, combo(el, "c:drinks", "terrace")!), "target", "Kitchen");
      el.model = noTerrace();
      await el.updateComplete;
      expect(editorOf(el)).toBeNull();
      expect(lost).toEqual([terrace]);
      // A row removed with the editor's changes in it.
      const { el: other } = await mount(timed());
      other.addEventListener("routing-draft-lost", (event) =>
        lost.push((event as CustomEvent<{ address: CellAddress }>).detail.address),
      );
      await pick(await openEditor(other, combo(other, "c:food", "every")!), "target", "Bar");
      other.model = {
        ...timed(),
        categories: timed().categories.filter(({ id }) => id !== "food"),
        products: timed().products.filter(({ id }) => id !== "burger"),
        cells: timed().cells.filter(
          ({ row }) => row.kind !== "category" || row.categoryId !== "food",
        ),
      };
      await other.updateComplete;
      expect(lost).toEqual([
        terrace,
        { row: { kind: "category", categoryId: "food" }, zoneId: null },
      ]);
    });

    it("leaves a waiting choice's lost row to its host, which says so itself", async () => {
      const lost: unknown[] = [];
      const { el } = await mount(timed());
      el.addEventListener("routing-draft-lost", (event) => lost.push(event));
      const terrace: CellAddress = { ...drinks, zoneId: "terrace" };
      await pick(await openEditor(el, combo(el, "c:drinks", "terrace")!), "target", "Kitchen");
      el.pending = { address: terrace, target: station("kitchen") };
      el.model = routing({ zones: [{ id: "inside", name: "Inside", departmentId: null }] });
      await el.updateComplete;
      expect(editorOf(el)).toBeNull();
      expect(lost).toEqual([]);
    });

    it("redraws a cell's lines when a live update brings them", async () => {
      const { el } = await mount(routing({ periods: [lunch, staff] }));
      expect(lines(el, "c:drinks", "every")).toEqual([]);
      el.model = timed();
      await el.updateComplete;
      expect(lines(el, "c:drinks", "every")).toEqual(["Lunch: Kitchen"]);
    });
  });

  describe("search", () => {
    const searchField = (el: RoutingGrid) =>
      root(el).querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="search"]')!;
    const searchInput = (el: RoutingGrid) =>
      searchField(el).shadowRoot!.querySelector<HTMLInputElement>("input")!;
    async function search(el: RoutingGrid, query: string) {
      await searchField(el).updateComplete;
      await userEvent.fill(searchInput(el), query);
      await el.updateComplete;
    }
    const status = (el: RoutingGrid) =>
      root(el).querySelector<HTMLElement>('[role="status"]')!.textContent!.trim();
    const parentOnly = (el: RoutingGrid) =>
      bodyRows(el).map((row) => row.querySelector(".label")!.classList.contains("parent"));
    const marks = (el: RoutingGrid, row: number) =>
      [...bodyRows(el)[row]!.querySelectorAll("th mark")].map((mark) => mark.textContent);
    const toggle = (el: RoutingGrid, id: string) =>
      root(el).querySelector<HTMLButtonElement>(`button[data-category="${id}"]`)!;

    it("is a wt-input named search, labelled, first in the toolbar", async () => {
      const { el } = await mount();
      const field = searchField(el);
      expect(field.type).toBe("search");
      expect(field.hideLabel).toBe(true);
      expect(field.autocomplete).toBe("off");
      expect(field.label).toBe("Search categories and products");
      expect(field.placeholder).toBe("Search categories and products");
      await field.updateComplete;
      expect(searchInput(el).getAttribute("aria-label")).toBe("Search categories and products");
      const toolbar = [...root(el).querySelector(".toolbar")!.children];
      expect(toolbar.indexOf(field)).toBe(0);
      expect(status(el)).toBe("");
    });

    it("keeps the search field's wt-change inside the grid", async () => {
      const { el } = await mount();
      const escaped: Event[] = [];
      el.addEventListener("wt-change", (event) => escaped.push(event));
      await search(el, "coc");
      expect(status(el)).not.toBe("");
      expect(escaped).toEqual([]);
    });

    it("shows a match with its parents muted, its text marked, and the count", async () => {
      const { el } = await mount();
      await search(el, "coc");
      expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▸ Cocktails"]);
      expect(parentOnly(el)).toEqual([true, true, false]);
      expect(marks(el, 2)).toEqual(["Coc"]);
      expect(marks(el, 1)).toEqual([]);
      expect(status(el)).toBe("1 match");
      await search(el, "co");
      expect(status(el)).toBe("2 matches");
      await search(el, "zzz");
      expect(status(el)).toBe("No matches");
    });

    it("counts in Spanish", async () => {
      setLocale("es");
      const { el } = await mount();
      await search(el, "coc");
      expect(status(el)).toBe("1 coincidencia");
      await search(el, "co");
      expect(status(el)).toBe("2 coincidencias");
      await search(el, "zzz");
      expect(status(el)).toBe("Sin coincidencias");
    });

    it("opens a matched category to show its children", async () => {
      const { el } = await mount();
      await search(el, "coc");
      await userEvent.click(toggle(el, "cocktails"));
      await el.updateComplete;
      expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▾ Cocktails", "Mojito"]);
    });

    it("a new query starts from its own default opening", async () => {
      const { el } = await mount();
      await search(el, "coc");
      await userEvent.click(toggle(el, "cocktails"));
      await el.updateComplete;
      await search(el, "cock");
      expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▸ Cocktails"]);
    });

    it("clearing the field restores the rows exactly as they were open before searching", async () => {
      const { el } = await mount();
      await userEvent.click(toggle(el, "food"));
      await el.updateComplete;
      const before = rowLabels(el);
      expect(before).toEqual([
        "All categories",
        "▸ Drinks",
        "▸ Cocktails",
        "▾ Food",
        "Burger",
        "No category",
        "Bread",
      ]);
      await search(el, "coc");
      await openAll(el);
      await el.updateComplete;
      expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▾ Cocktails", "Mojito"]);
      await userEvent.click(toggle(el, "drinks"));
      await el.updateComplete;
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click({ timeout: 1000 });
      await el.updateComplete;
      expect(rowLabels(el)).toEqual(before);
      expect(parentOnly(el).some(Boolean)).toBe(false);
      expect(status(el)).toBe("");
    });

    it("draws a marked name as one run of text, with no gap at the mark and the mark kept whole", async () => {
      await page.viewport(1280, 800);
      const { el } = await mount(santet());
      await search(el, "clan");
      const th = rowHeader(el, "c:clandestina");
      const mark = th.querySelector("mark")!;
      expect(mark.textContent).toBe("CLAN");
      const rest = texts(th).find((text) => text.data === "DESTINA")!;
      expect(boxes(rest)[0]!.left - mark.getBoundingClientRect().right).toBeCloseTo(0, 0);

      await page.viewport(390, 800);
      await frame();
      const probe = document.createElement("mark");
      probe.textContent = "CLAN";
      probe.style.font = getComputedStyle(mark).font;
      probe.style.position = "absolute";
      el.parentElement!.append(probe);
      const word = probe.getBoundingClientRect().width;
      probe.remove();
      expect(mark.getClientRects()).toHaveLength(1);
      expect(mark.getBoundingClientRect().width).toBeGreaterThanOrEqual(word - 0.5);
    });

    it("closing a category during search closes the arrows under it", async () => {
      const { el } = await mount();
      await search(el, "coc");
      await openAll(el);
      await el.updateComplete;
      expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▾ Cocktails", "Mojito"]);
      await userEvent.click(toggle(el, "drinks"));
      await el.updateComplete;
      expect(rowLabels(el)).toEqual(["All categories", "▸ Drinks"]);
      await userEvent.click(toggle(el, "drinks"));
      await el.updateComplete;
      expect(rowLabels(el)).toEqual(["All categories", "▾ Drinks", "▸ Cocktails"]);
    });
  });
});

describe("station colours", () => {
  /** The computed background a declared token gives a div beside the grid. */
  const fill = (el: RoutingGrid, token: string) => {
    const probe = document.createElement("div");
    probe.style.background = `var(${token})`;
    el.parentElement!.append(probe);
    const computed = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return computed;
  };
  const colourOf = (el: RoutingGrid, row: string, zone: string) =>
    cell(el, row, zone).dataset.stationColour;
  const expanded = async (el: RoutingGrid) => {
    await openAll(el);
    await el.updateComplete;
  };

  it("paints each cell with its station's colour, including a cell that follows its row's Every zone", async () => {
    const { el } = await mount(
      routing({
        cells: [
          { row: { kind: "category", categoryId: "drinks" }, zoneId: null, target: station("bar") },
          {
            row: { kind: "category", categoryId: "drinks" },
            zoneId: "terrace",
            target: station("kitchen"),
          },
        ],
      }),
    );
    await expanded(el);
    expect(styleOf(combo(el, "p:cola", "terrace")!)).toBe("differs");
    expect(styleOf(combo(el, "p:cola", "inside")!)).toBe("blank");
    expect(colourOf(el, "p:cola", "inside")).toBe("blue");
    expect(getComputedStyle(cell(el, "p:cola", "inside")).backgroundColor).toBe(
      fill(el, "--wt-color-station-blue-pale"),
    );
    expect(colourOf(el, "c:drinks", "terrace")).toBe("orange");
    expect(getComputedStyle(cell(el, "c:drinks", "terrace")).backgroundColor).toBe(
      fill(el, "--wt-color-station-orange"),
    );
    expect(colourOf(el, "c:drinks", "every")).toBe("blue");
    expect(getComputedStyle(cell(el, "p:cola", "terrace")).backgroundColor).toBe(
      fill(el, "--wt-color-station-orange-pale"),
    );
  });

  it("paints the default cell, read-only as well", async () => {
    for (const canMakeDefault of [true, false]) {
      const { el } = await mount(routing({ canMakeDefault }));
      expect(colourOf(el, "all", "every")).toBe("orange");
      expect(getComputedStyle(cell(el, "all", "every")).backgroundColor).toBe(
        fill(el, "--wt-color-station-orange"),
      );
    }
  });

  it("leaves a cell plain where it sends nowhere: No preparation, no station, or a disabled station", async () => {
    const { el } = await mount(
      routing({
        cells: [
          ...routing().cells,
          { row: { kind: "product", productId: "cola" }, zoneId: null, target: station("gone") },
        ],
      }),
    );
    await expanded(el);
    for (const [row, zone] of [
      ["all", "terrace"],
      ["c:food", "inside"],
      ["p:cola", "every"],
    ] as const) {
      expect(colourOf(el, row, zone), `${row} × ${zone}`).toBeUndefined();
      expect(getComputedStyle(cell(el, row, zone)).backgroundColor).toBe(
        fill(el, "--wt-color-surface"),
      );
    }
    const repair = await mount(routing({ defaultStationId: null }));
    expect(colourOf(repair.el, "all", "every")).toBeUndefined();
    const repairReadOnly = await mount(routing({ defaultStationId: null, canMakeDefault: false }));
    expect(colourOf(repairReadOnly.el, "all", "every")).toBeUndefined();
  });

  it("keeps a hovered orange cell orange and draws the focus outline inside it", async () => {
    const { el } = await mount();
    const td = cell(el, "c:food", "every");
    expect(colourOf(el, "c:food", "every")).toBe("orange");
    const orange = fill(el, "--wt-color-station-orange-pale");
    const box = combo(el, "c:food", "every")!;
    await userEvent.hover(box);
    expect(box.matches(":hover")).toBe(true);
    const hovered = getComputedStyle(box);
    expect(hovered.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(td).backgroundColor).toBe(orange);
    expect(hovered.outlineStyle).toBe("solid");
    expect(hovered.outlineColor).toBe(
      (() => {
        const probe = document.createElement("div");
        probe.style.color = "var(--wt-color-focus)";
        el.parentElement!.append(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      })(),
    );
    expect(parseFloat(hovered.outlineOffset)).toBeLessThan(0);
  });

  it("tints a hovered cell that sends nowhere, which has no fill to keep", async () => {
    const { el } = await mount();
    expect(colourOf(el, "all", "terrace")).toBeUndefined();
    const box = combo(el, "all", "terrace")!;
    expect(getComputedStyle(box).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.hover(box);
    expect(box.matches(":hover")).toBe(true);
    expect(getComputedStyle(box).backgroundColor).toBe(fill(el, "--wt-color-surface-lifted"));
  });

  it("parts neighbouring painted cells with a thin line in the surface colour", async () => {
    const { el } = await mount();
    const surface = (() => {
      const probe = document.createElement("div");
      probe.style.color = "var(--wt-color-surface)";
      el.parentElement!.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    })();
    const every = cell(el, "c:drinks", "every");
    const terrace = cell(el, "c:drinks", "terrace");
    expect(every.dataset.stationColour).toBe("blue");
    expect(terrace.dataset.stationColour).toBe("blue");
    expect(getComputedStyle(terrace).boxShadow).toBe(`${surface} 2px 0px 0px 0px inset`);
    expect(getComputedStyle(every).boxShadow).toBe("none");
  });

  it("paints a choice waiting to be saved as it will be saved", async () => {
    const drinks: CellAddress = { row: { kind: "category", categoryId: "drinks" }, zoneId: null };
    const { el } = await mount(routing(), {
      pending: { address: drinks, target: station("tbar") },
    });
    expect(colourOf(el, "c:drinks", "every")).toBe("teal");
    el.pending = { address: drinks, target: null };
    await el.updateComplete;
    expect(colourOf(el, "c:drinks", "every")).toBe("orange");
    el.pending = { address: drinks, target: NO_PREP };
    await el.updateComplete;
    expect(colourOf(el, "c:drinks", "every")).toBeUndefined();
  });

  it("starts each period line with a dot in its station's colour, and draws none before a No preparation line", async () => {
    const dining = { departmentId: "dining", departmentName: "Dining", colour: "blue" as const };
    const periods: RoutingPeriod[] = [
      { id: "lunch", ...dining, name: "Lunch", productIds: ["cola"] },
      { id: "staff", ...dining, name: "Staff lunch", productIds: ["cola"] },
      { id: "late", ...dining, name: "Late", productIds: ["cola"] },
    ];
    const { el } = await mount(
      routing({
        periods,
        cells: [
          {
            row: { kind: "category", categoryId: "drinks" },
            zoneId: null,
            target: station("bar"),
            periods: [
              { periodId: "lunch", target: station("kitchen") },
              { periodId: "staff", target: NO_PREP },
              { periodId: "late", target: station("old") },
            ],
          } as RoutingCell,
        ],
      }),
    );
    const own = combo(el, "c:drinks", "every")!;
    const lineNodes = [...own.querySelectorAll(".line")];
    expect(lineNodes.map((line) => line.textContent!.trim())).toEqual([
      "Lunch: Kitchen",
      "Staff lunch: No preparation",
      "Late: Old kitchen (Disabled)",
    ]);
    const dots = lineNodes.map((line) => line.querySelector<HTMLElement>(".dot"));
    expect(dots[0]!.dataset.stationColour).toBe("orange");
    expect(dots[0]!.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(dots[0]!).backgroundColor).toBe(
      fill(el, "--wt-color-station-orange-dot"),
    );
    expect(dots[0]!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(dots[1]).toBeNull();
    expect(dots[2]).toBeNull();
    await named(own).toHaveAccessibleName(
      spoken(
        "Drinks, Every zone: Bar, set here. Lunch: Kitchen Staff lunch: No preparation Late: Old kitchen (Disabled)",
      ),
    );
  });

  it("lists each station the grid sends to once in a key above the grid", async () => {
    const keyNames = (el: RoutingGrid) =>
      [...root(el).querySelectorAll(".key li")].map((item) => item.textContent!.trim());
    const { el } = await mount(
      routing({
        stations: [
          ...routing().stations,
          { id: "grill", name: "Grill", active: true, colour: "red" },
        ],
      }),
    );
    const key = root(el).querySelector<HTMLElement>("ul.key")!;
    expect(key.getAttribute("aria-label")).toBe("Station colours");
    expect(key.compareDocumentPosition(root(el).querySelector(".scroll")!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(key.nextElementSibling!.textContent).toContain("Paler: follows its row");
    expect(keyNames(el)).toEqual(["Kitchen", "Bar", "Terrace bar"]);
    const swatch = key.querySelector<HTMLElement>("li .swatch")!;
    expect(swatch.getAttribute("aria-hidden")).toBe("true");
    expect(swatch.dataset.stationColour).toBe("orange");
    expect(getComputedStyle(swatch).backgroundColor).toBe(
      fill(el, "--wt-color-station-orange-dot"),
    );
    const search = root(el).querySelector<HTMLElement>('wt-input[name="search"]')!;
    await userEvent.fill(search.shadowRoot!.querySelector("input")!, "bread");
    await el.updateComplete;
    expect(keyNames(el)).toEqual(["Kitchen", "Bar", "Terrace bar"]);
    const empty = await mount(routing({ defaultStationId: null, cells: [] }));
    expect(root(empty.el).querySelector(".key")).toBeNull();
  });

  /** Drinks go to the Bar, with a Lunch line on Food sending to the Bar too. */
  const withBarLine = (stations: RoutingView["stations"]) =>
    routing({
      stations,
      periods: [
        {
          id: "lunch",
          departmentId: "dining",
          departmentName: "Dining",
          colour: "blue",
          name: "Lunch",
          productIds: ["burger"],
        },
      ],
      cells: [
        { row: { kind: "category", categoryId: "drinks" }, zoneId: null, target: station("bar") },
        {
          row: { kind: "category", categoryId: "food" },
          zoneId: null,
          target: station("kitchen"),
          periods: [{ periodId: "lunch", target: station("bar") }],
        } as RoutingCell,
      ],
    });
  const barDot = (el: RoutingGrid) =>
    combo(el, "c:food", "every")!.querySelector<HTMLElement>(".line .dot");
  const keyColours = (el: RoutingGrid) =>
    [...root(el).querySelectorAll<HTMLElement>(".key li")].map(
      (item) =>
        `${item.textContent!.trim()}:${item.querySelector<HTMLElement>(".swatch")!.dataset.stationColour}`,
    );

  it("repaints the cell, the line's dot and the key when a refresh changes one station's colour", async () => {
    const { el } = await mount(withBarLine(routing().stations));
    expect(colourOf(el, "c:drinks", "every")).toBe("blue");
    expect(barDot(el)!.dataset.stationColour).toBe("blue");
    expect(keyColours(el)).toEqual(["Kitchen:orange", "Bar:blue"]);
    el.model = withBarLine(
      routing().stations.map((s) => (s.id === "bar" ? { ...s, colour: "pink" as const } : s)),
    );
    await el.updateComplete;
    expect(colourOf(el, "c:drinks", "every")).toBe("pink");
    expect(getComputedStyle(cell(el, "c:drinks", "every")).backgroundColor).toBe(
      fill(el, "--wt-color-station-pink"),
    );
    expect(barDot(el)!.dataset.stationColour).toBe("pink");
    expect(keyColours(el)).toEqual(["Kitchen:orange", "Bar:pink"]);
  });

  it("draws a station whose stored colour is not a station colour as unpainted, with no dot and no key entry", async () => {
    const { el } = await mount(
      withBarLine(
        routing().stations.map((s) =>
          s.id === "bar" ? { ...s, colour: "beige" as unknown as typeof s.colour } : s,
        ),
      ),
    );
    expect(shown(combo(el, "c:drinks", "every")!).text).toBe("Bar");
    expect(colourOf(el, "c:drinks", "every")).toBeUndefined();
    expect(getComputedStyle(cell(el, "c:drinks", "every")).backgroundColor).toBe(
      fill(el, "--wt-color-surface"),
    );
    expect(combo(el, "c:food", "every")!.querySelector(".line")!.textContent!.trim()).toBe(
      "Lunch: Bar",
    );
    expect(barDot(el)).toBeNull();
    expect(keyColours(el)).toEqual(["Kitchen:orange"]);
  });
});

describe("one period", () => {
  const restaurant = {
    departmentId: "restaurant",
    departmentName: "Restaurant",
    colour: "blue" as const,
  };
  const lunch: RoutingPeriod = { id: "lunch", ...restaurant, name: "Lunch", productIds: [] };
  const dinner: RoutingPeriod = { id: "dinner", ...restaurant, name: "Dinner", productIds: [] };
  const breakfast: RoutingPeriod = {
    id: "breakfast",
    departmentId: "bar",
    departmentName: "Bar",
    colour: "green",
    name: "Breakfast",
    productIds: [],
  };
  const brunch: RoutingPeriod = {
    id: "brunch",
    departmentId: "events",
    departmentName: "Events",
    colour: "red",
    name: "Brunch",
    productIds: [],
    departmentInactive: true,
  };
  /**
   * Restaurant runs Lunch and Dinner in the Terrace; Bar runs Breakfast at the Counter. PIZZAS go
   * to the Kitchen, and to the Pizza oven at Lunch and Dinner; SWEETS on the Terrace go to the
   * Kitchen, and to the Grill at Lunch; Margherita on the Terrace is set to the Kitchen.
   */
  const twoDepartments = (overrides: Partial<RoutingView> = {}) =>
    routing({
      stationTimes: [],
      periods: [lunch, dinner, breakfast, brunch],
      zones: [
        { id: "counter", name: "Counter", departmentId: "bar" },
        { id: "terrace", name: "Terrace", departmentId: "restaurant" },
      ],
      categories: [
        { id: "pizzas", name: "PIZZAS", parentId: null },
        { id: "sweets", name: "SWEETS", parentId: null },
      ],
      products: [
        { id: "margherita", name: "Margherita", categoryId: "pizzas" },
        { id: "flan", name: "Flan", categoryId: "sweets" },
      ],
      cells: [
        {
          row: { kind: "category", categoryId: "pizzas" },
          zoneId: null,
          target: station("kitchen"),
          periods: [
            { periodId: "lunch", target: station("oven") },
            { periodId: "dinner", target: station("oven") },
          ],
        },
        {
          row: { kind: "category", categoryId: "sweets" },
          zoneId: "terrace",
          target: station("kitchen"),
          periods: [{ periodId: "lunch", target: station("grill") }],
        },
        {
          row: { kind: "product", productId: "margherita" },
          zoneId: "terrace",
          target: station("kitchen"),
        },
      ] as RoutingCell[],
      stations: [
        { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
        { id: "oven", name: "Pizza oven", active: true, colour: "pink" },
        { id: "grill", name: "Grill", active: true, colour: "purple" },
      ],
      ...overrides,
    });
  const periodField = (el: RoutingGrid) =>
    root(el).querySelector<Combo>('wt-combobox[name="period"]');
  async function choosePeriod(el: RoutingGrid, value: string) {
    periodField(el)!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
  }
  async function mountExpanded(model = twoDepartments()) {
    const mounted = await mount(model);
    await openAll(mounted.el);
    await mounted.el.updateComplete;
    return mounted;
  }
  /** The station a cell draws, the look it is drawn in, and the colour it is painted. */
  const drawn = (el: RoutingGrid, row: string, zone: string) => {
    const box = combo(el, row, zone)!;
    return {
      text: shown(box).text,
      style: styleOf(box),
      colour: cell(el, row, zone).dataset.stationColour,
    };
  };
  const lineCount = (el: RoutingGrid) => root(el).querySelectorAll(".line").length;

  it("the Period field sits after the search, opens on All periods and offers each active department's periods, grouped by department", async () => {
    const { el } = await mount(twoDepartments());
    const box = periodField(el)!;
    expect(box.label).toBe("Period");
    expect(box.hideLabel).toBe(false);
    expect(box.search).toBe("auto");
    expect(box.value).toBe("");
    expect(box.showEmptyOption).toBe(true);
    expect(box.options).toEqual([
      { value: "", label: "All periods" },
      { value: "lunch", label: "Lunch", group: "Restaurant" },
      { value: "dinner", label: "Dinner", group: "Restaurant" },
      { value: "breakfast", label: "Breakfast", group: "Bar" },
    ]);
    const toolbar = [...root(el).querySelector(".toolbar")!.children];
    const search = root(el).querySelector('wt-input[name="search"]')!;
    expect(toolbar.indexOf(box)).toBe(toolbar.indexOf(search) + 1);
    const one = await mount(twoDepartments({ periods: [lunch, dinner, brunch] }));
    expect(periodField(one.el)!.options).toEqual([
      { value: "", label: "All periods" },
      { value: "lunch", label: "Lunch" },
      { value: "dinner", label: "Dinner" },
    ]);
    const none = await mount(twoDepartments({ periods: [brunch] }));
    expect(periodField(none.el)).toBeNull();
    const escaped: Event[] = [];
    el.addEventListener("wt-change", (event) => escaped.push(event));
    await choosePeriod(el, "lunch");
    expect(escaped).toEqual([]);
  });

  it("choosing a period shows each cell's station during it: the line's station where the cell has one, the plain station otherwise", async () => {
    const { el } = await mountExpanded();
    expect(lineCount(el)).toBeGreaterThan(0);
    await choosePeriod(el, "lunch");
    expect(drawn(el, "c:pizzas", "every")).toEqual({
      text: "Pizza oven",
      style: "set",
      colour: "pink",
    });
    expect(drawn(el, "p:margherita", "every")).toEqual({
      text: "Pizza oven",
      style: "inherited",
      colour: "pink",
    });
    expect(drawn(el, "c:sweets", "terrace")).toEqual({
      text: "Grill",
      style: "set",
      colour: "purple",
    });
    expect(drawn(el, "p:margherita", "terrace")).toEqual({
      text: "Kitchen",
      style: "set",
      colour: "orange",
    });
    expect(lineCount(el)).toBe(0);
    expect(root(el).querySelectorAll('[data-test="period-flag"]')).toHaveLength(0);
    await named(combo(el, "c:pizzas", "every")!).toHaveAccessibleName(
      spoken("PIZZAS, Every zone: Pizza oven, set here."),
    );
    await choosePeriod(el, "dinner");
    expect(drawn(el, "c:sweets", "terrace")).toEqual({
      text: "Kitchen",
      style: "set",
      colour: "orange",
    });
  });

  it("a zone of another department shows its plain station, and is named where its row's Every zone shows another", async () => {
    const { el } = await mountExpanded();
    expect(styleOf(combo(el, "c:pizzas", "counter")!)).toBe("blank");
    await choosePeriod(el, "lunch");
    expect(drawn(el, "c:pizzas", "counter")).toEqual({
      text: "Kitchen",
      style: "differs",
      colour: "orange",
    });
    expect(drawn(el, "c:pizzas", "every").text).toBe("Pizza oven");
    await choosePeriod(el, "breakfast");
    expect(drawn(el, "c:pizzas", "counter")).toEqual({
      text: "",
      style: "blank",
      colour: "orange",
    });
  });

  it("a choice waiting on a row's Every zone leaves that row's same-department blank cells blank in the period view", async () => {
    const { el } = await mountExpanded();
    await choosePeriod(el, "lunch");
    el.pending = {
      address: { row: { kind: "category", categoryId: "pizzas" }, zoneId: null },
      target: station("grill"),
    };
    await el.updateComplete;
    expect(drawn(el, "c:pizzas", "every")).toEqual({
      text: "Grill",
      style: "set",
      colour: "purple",
    });
    expect(drawn(el, "c:pizzas", "terrace")).toEqual({
      text: "",
      style: "blank",
      colour: "pink",
    });
    expect(drawn(el, "c:pizzas", "counter")).toEqual({
      text: "Kitchen",
      style: "differs",
      colour: "orange",
    });
  });

  it("a cell that follows its row's Every zone stays nameless in the period view, and takes its colour", async () => {
    const { el } = await mountExpanded();
    expect(drawn(el, "c:pizzas", "terrace")).toEqual({
      text: "",
      style: "blank",
      colour: "orange",
    });
    await choosePeriod(el, "lunch");
    expect(drawn(el, "c:pizzas", "terrace")).toEqual({
      text: "",
      style: "blank",
      colour: "pink",
    });
  });

  it("going back to All periods draws the lines and dots again", async () => {
    const { el } = await mountExpanded();
    const before = lineCount(el);
    const dots = root(el).querySelectorAll(".dot").length;
    await choosePeriod(el, "lunch");
    expect(lineCount(el)).toBe(0);
    await choosePeriod(el, "");
    expect(periodField(el)!.value).toBe("");
    expect(lineCount(el)).toBe(before);
    expect(root(el).querySelectorAll(".dot")).toHaveLength(dots);
    expect(drawn(el, "c:pizzas", "every")).toEqual({
      text: "Kitchen",
      style: "set",
      colour: "orange",
    });
  });

  it("a chosen period that a refresh removes goes back to All periods", async () => {
    const { el } = await mountExpanded();
    await choosePeriod(el, "lunch");
    el.model = twoDepartments({ periods: [dinner, breakfast] });
    await el.updateComplete;
    expect(periodField(el)!.value).toBe("");
    expect(lineCount(el)).toBeGreaterThan(0);
    await choosePeriod(el, "dinner");
    el.model = twoDepartments();
    await el.updateComplete;
    expect(periodField(el)!.value).toBe("dinner");
  });

  const searchInput = (el: RoutingGrid) =>
    root(el)
      .querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="search"]')!
      .shadowRoot!.querySelector<HTMLInputElement>("input")!;
  const status = (el: RoutingGrid) =>
    root(el).querySelector<HTMLElement>('[role="status"]')!.textContent!.trim();
  /** Opens the Period field and clicks the option labelled `label`, as a person does. */
  async function pickPeriod(el: RoutingGrid, label: string) {
    const box = periodField(el)!;
    await userEvent.click(box.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    const option = [...box.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (row) => row.textContent!.trim() === label,
    )!;
    await userEvent.click(option);
    await el.updateComplete;
  }

  it("keeps the Period field's option list while the search is typed into, and rebuilds it in a new language", async () => {
    const { el } = await mount(twoDepartments());
    const options = periodField(el)!.options;
    await userEvent.fill(searchInput(el), "marg");
    await el.updateComplete;
    expect(status(el)).toBe("1 match");
    expect(periodField(el)!.options).toBe(options);
    setLocale("es");
    await el.updateComplete;
    await root(el).querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="search"]')!
      .updateComplete;
    await userEvent.fill(searchInput(el), "margh");
    await el.updateComplete;
    expect(periodField(el)!.options[0]).toEqual({
      value: "",
      label: VENUE_SERVICE_STRINGS.es["routing.all_periods"],
    });
  });

  it("a search and a chosen period together show the matching rows with each cell's station during the period", async () => {
    const { el } = await mount(twoDepartments());
    await userEvent.fill(searchInput(el), "marg");
    await el.updateComplete;
    await pickPeriod(el, "Lunch");
    expect(periodField(el)!.value).toBe("lunch");
    expect(rowLabels(el)).toEqual(["All categories", "▾ PIZZAS", "Margherita"]);
    expect(drawn(el, "p:margherita", "every")).toEqual({
      text: "Pizza oven",
      style: "inherited",
      colour: "pink",
    });
    expect(drawn(el, "p:margherita", "terrace")).toEqual({
      text: "Kitchen",
      style: "set",
      colour: "orange",
    });
    expect(lineCount(el)).toBe(0);
  });

  it("the period view still draws a refusal, and a disabled station unpainted with its warning", async () => {
    const sweetsEvery: CellAddress = {
      row: { kind: "category", categoryId: "sweets" },
      zoneId: null,
    };
    const model = twoDepartments({
      stations: [
        { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
        { id: "oven", name: "Pizza oven", active: true, colour: "pink" },
        { id: "grill", name: "Grill", active: true, colour: "purple" },
        { id: "old", name: "Old kitchen", active: false, colour: "brown" },
      ],
    });
    model.cells = [
      ...model.cells,
      { ...sweetsEvery, target: station("old") },
      {
        row: { kind: "product", productId: "flan" },
        zoneId: null,
        target: station("kitchen"),
        periods: [{ periodId: "lunch", target: station("old") }],
      },
    ];
    const { el } = await mountExpanded(model);
    await choosePeriod(el, "lunch");
    el.refusal = { address: sweetsEvery, message: "Request unsuccessful, please try again." };
    await el.updateComplete;
    expect(errorOf(el, "c:sweets", "every")).toBe("Request unsuccessful, please try again.");
    expect(drawn(el, "c:sweets", "every")).toEqual({
      text: "Old kitchen (Disabled)",
      style: "set",
      colour: undefined,
    });
    expect(
      cell(el, "c:sweets", "every").querySelector('[data-test="disabled-target"]')!.textContent,
    ).toContain("Old kitchen: Disabled.");
    expect(drawn(el, "p:flan", "every")).toEqual({
      text: "Old kitchen (Disabled)",
      style: "set",
      colour: undefined,
    });
  });

  describe("the disabled-station warning follows the station shown for the period", () => {
    /**
     * Flan goes to the Kitchen, and to the disabled Old kitchen at Lunch; Margherita goes to the
     * Old kitchen, and to the Kitchen at Lunch; PIZZAS go to the Kitchen, and to the Old kitchen
     * at Dinner; Calzone has no cell of its own.
     */
    const withOldKitchen = () => {
      const model = twoDepartments({
        stations: [
          { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
          { id: "oven", name: "Pizza oven", active: true, colour: "pink" },
          { id: "grill", name: "Grill", active: true, colour: "purple" },
          { id: "old", name: "Old kitchen", active: false, colour: "brown" },
        ],
      });
      model.products = [
        ...model.products,
        { id: "calzone", name: "Calzone", categoryId: "pizzas" },
      ];
      model.cells = [
        {
          row: { kind: "category", categoryId: "pizzas" },
          zoneId: null,
          target: station("kitchen"),
          periods: [{ periodId: "dinner", target: station("old") }],
        },
        {
          row: { kind: "product", productId: "flan" },
          zoneId: null,
          target: station("kitchen"),
          periods: [{ periodId: "lunch", target: station("old") }],
        },
        {
          row: { kind: "product", productId: "margherita" },
          zoneId: null,
          target: station("old"),
          periods: [{ periodId: "lunch", target: station("kitchen") }],
        },
      ];
      return model;
    };
    const warningOf = (el: RoutingGrid, row: string, zone: string) =>
      cell(el, row, zone)
        .querySelector('[data-test="disabled-target"]')
        ?.textContent!.replace(/\s+/g, " ")
        .trim() ?? null;

    it("warns where the cell's own line sends the period to a disabled station", async () => {
      const { el } = await mountExpanded(withOldKitchen());
      await choosePeriod(el, "lunch");
      expect(drawn(el, "p:flan", "every").text).toBe("Old kitchen (Disabled)");
      expect(warningOf(el, "p:flan", "every")).toBe(
        "Old kitchen: Disabled. Its work goes to Kitchen.",
      );
    });

    it("does not warn where the cell's own line sends the period to an active station, though its plain station is disabled", async () => {
      const { el } = await mountExpanded(withOldKitchen());
      await choosePeriod(el, "lunch");
      expect(drawn(el, "p:margherita", "every").text).toBe("Kitchen");
      expect(warningOf(el, "p:margherita", "every")).toBeNull();
      await choosePeriod(el, "dinner");
      expect(drawn(el, "p:margherita", "every").text).toBe("Old kitchen (Disabled)");
      expect(warningOf(el, "p:margherita", "every")).toBe(
        "Old kitchen: Disabled. Its work goes to Kitchen.",
      );
    });

    it("does not warn on a cell that only inherits the disabled station for the period", async () => {
      const { el } = await mountExpanded(withOldKitchen());
      await choosePeriod(el, "dinner");
      expect(warningOf(el, "c:pizzas", "every")).toBe(
        "Old kitchen: Disabled. Its work goes to Kitchen.",
      );
      expect(drawn(el, "p:calzone", "every")).toMatchObject({
        text: "Old kitchen (Disabled)",
        style: "inherited",
      });
      expect(warningOf(el, "p:calzone", "every")).toBeNull();
    });

    it("All periods still warns only about the cell's plain station", async () => {
      const { el } = await mountExpanded(withOldKitchen());
      expect(drawn(el, "p:flan", "every").text).toBe("Kitchen");
      expect(warningOf(el, "p:flan", "every")).toBeNull();
      expect(
        [...cell(el, "p:flan", "every").querySelectorAll(".line")].map((line) =>
          line.textContent!.trim(),
        ),
      ).toEqual(["Lunch: Old kitchen (Disabled)"]);
      expect(warningOf(el, "p:margherita", "every")).toBe(
        "Old kitchen: Disabled. Its work goes to Kitchen.",
      );
    });
  });

  it("a cell opened from the period view edits the whole cell, its period lines included", async () => {
    const { el } = await mountExpanded();
    await choosePeriod(el, "lunch");
    const editor = await openEditor(el, combo(el, "c:pizzas", "every")!);
    expect(editor.cell).toEqual({
      address: { row: { kind: "category", categoryId: "pizzas" }, zoneId: null },
      label: "PIZZAS, Every zone",
      place: "PIZZAS in all zones",
      inherited: false,
      fallback: { station: "Kitchen", reason: "where dishes with no route go" },
      target: station("kitchen"),
      periods: [
        { periodId: "lunch", target: station("oven") },
        { periodId: "dinner", target: station("oven") },
      ],
    });
    expect(
      editor.shadowRoot!.querySelectorAll<Combo>('wt-combobox[name="line-periods"]'),
    ).toHaveLength(1);
    expect(
      editor.shadowRoot!.querySelector<Combo>('wt-combobox[name="line-periods"]')!.values,
    ).toEqual(["lunch", "dinner"]);
  });

  it("a new grid opens on All periods", async () => {
    const address = location.href;
    const first = await mount(twoDepartments());
    await choosePeriod(first.el, "dinner");
    expect(periodField(first.el)!.value).toBe("dinner");
    first.el.remove();
    const { el } = await mount(twoDepartments());
    expect(periodField(el)!.value).toBe("");
    expect(location.href).toBe(address);
  });

  it("reads in Spanish", async () => {
    setLocale("es");
    const { el } = await mount(twoDepartments());
    expect(periodField(el)!.label).toBe(VENUE_SERVICE_STRINGS.es["routing.period"]);
    expect(periodField(el)!.options[0]).toEqual({
      value: "",
      label: VENUE_SERVICE_STRINGS.es["routing.all_periods"],
    });
  });
});

describe("collapsing a category", () => {
  /** The owner's example: AGAVE's products inherit, except Clandestina and Corralejo Blue. */
  const agave = (overrides: Partial<RoutingView> = {}) =>
    routing({
      zones: [{ id: "front", name: "Front Bar", departmentId: null }],
      categories: [
        { id: "santet", name: "Santet Deli Co", parentId: null },
        { id: "agave", name: "AGAVE", parentId: "santet" },
        { id: "clandestina", name: "CLANDESTINA", parentId: "agave" },
        { id: "mezcal", name: "MEZCAL", parentId: "clandestina" },
      ],
      products: [
        { id: "clandestina-p", name: "Clandestina", categoryId: "agave" },
        { id: "corralejo", name: "Corralejo Blue", categoryId: "agave" },
        { id: "blanco", name: "Tequila Blanco", categoryId: "agave" },
        { id: "shot", name: "Shot", categoryId: "clandestina" },
        { id: "smoke", name: "Smoke", categoryId: "mezcal" },
      ],
      cells: [
        {
          row: { kind: "product", productId: "clandestina-p" },
          zoneId: null,
          target: station("bar"),
        },
        { row: { kind: "product", productId: "corralejo" }, zoneId: null, target: station("bar") },
      ],
      ...overrides,
    });
  const toggle = (el: RoutingGrid, id: string) =>
    root(el).querySelector<HTMLButtonElement>(`button[data-category="${id}"]`)!;
  const everything = [
    "All categories",
    "▾ Santet Deli Co",
    "▾ AGAVE",
    "▾ CLANDESTINA",
    "▾ MEZCAL",
    "Smoke",
    "Shot",
    "Clandestina",
    "Corralejo Blue",
    "Tequila Blanco",
  ];

  it("hides the inherited rows at every depth and keeps the own-route rows with their path", async () => {
    const { el } = await mount(agave());
    await openAll(el);
    expect(rowLabels(el)).toEqual(everything);
    await userEvent.click(toggle(el, "santet"));
    await el.updateComplete;
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▸ Santet Deli Co",
      "▸ AGAVE",
      "Clandestina",
      "Corralejo Blue",
    ]);
  });

  it("re-opening the parent shows its children's arrows closed", async () => {
    const { el } = await mount(agave());
    await openAll(el);
    await userEvent.click(toggle(el, "santet"));
    await el.updateComplete;
    await userEvent.click(toggle(el, "santet"));
    await el.updateComplete;
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▾ Santet Deli Co",
      "▸ AGAVE",
      "Clandestina",
      "Corralejo Blue",
    ]);
    expect(toggle(el, "agave").getAttribute("aria-expanded")).toBe("false");
  });

  it("opening a child under a closed parent shows its inherited rows", async () => {
    const { el } = await mount(agave());
    await userEvent.click(toggle(el, "agave"));
    await el.updateComplete;
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▸ Santet Deli Co",
      "▾ AGAVE",
      "▸ CLANDESTINA",
      "Clandestina",
      "Corralejo Blue",
      "Tequila Blanco",
    ]);
  });

  const moved = (parentId: string) =>
    agave({
      categories: [
        { id: "santet", name: "Santet Deli Co", parentId: null },
        { id: "food", name: "Food", parentId: null },
        { id: "agave", name: "AGAVE", parentId },
        { id: "clandestina", name: "CLANDESTINA", parentId: "agave" },
        { id: "mezcal", name: "MEZCAL", parentId: "clandestina" },
      ],
    });

  it("a refresh that moves an open category under a closed one closes it and the arrows inside", async () => {
    const { el } = await mount(moved("santet"));
    await userEvent.click(toggle(el, "agave"));
    await el.updateComplete;
    await userEvent.click(toggle(el, "clandestina"));
    await el.updateComplete;
    expect(rowLabels(el)).toContain("Tequila Blanco");
    el.model = moved("food");
    await el.updateComplete;
    expect(rowLabels(el)).toEqual([
      "All categories",
      "▸ Food",
      "▸ AGAVE",
      "Clandestina",
      "Corralejo Blue",
      "▸ Santet Deli Co",
    ]);
  });

  it("a refresh that moves an open category under an open one keeps it open", async () => {
    const { el } = await mount(moved("santet"));
    await userEvent.click(toggle(el, "agave"));
    await el.updateComplete;
    await userEvent.click(toggle(el, "food"));
    await el.updateComplete;
    el.model = moved("food");
    await el.updateComplete;
    expect(toggle(el, "agave").getAttribute("aria-expanded")).toBe("true");
    expect(rowLabels(el)).toContain("Tequila Blanco");
  });
});
