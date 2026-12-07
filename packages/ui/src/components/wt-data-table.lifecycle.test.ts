import { html } from "lit";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { chooseOption, cleanup, host, mount, tableSearchInput } from "../test-helpers.js";
import type { WtCombobox } from "./wt-combobox.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";
import "./wt-data-table.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

type Item = { id: string; parent: string | null; name: string; status: string };

const items: Item[] = [
  { id: "food", parent: null, name: "Food", status: "on" },
  { id: "eggs", parent: "food", name: "Eggs", status: "off" },
  { id: "drinks", parent: null, name: "Drinks", status: "on" },
];

const nameColumn: DataTableColumn<Item> = {
  key: "name",
  label: "Name",
  cell: (item) => item.name,
  sortValue: (item) => item.name,
  searchValue: (item) => item.name,
};

const moreColumn: DataTableColumn<Item> = {
  key: "more",
  label: "More",
  cell: (item) => item.name,
  choosable: "shown",
};

const statusColumn: DataTableColumn<Item> = {
  key: "status",
  label: "Status",
  cell: (item) => item.status,
  choosable: "shown",
  filter: {
    label: "Filter by status",
    allLabel: "Any status",
    value: (item) => item.status,
    options: [
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ],
  },
};

async function itemTable(props: Partial<WtDataTable<Item>> = {}): Promise<WtDataTable<Item>> {
  const el = (await mount(
    '<wt-data-table aria-label="Items"></wt-data-table>',
  )) as WtDataTable<Item>;
  Object.assign(el, {
    rows: items,
    columns: [nameColumn, statusColumn, moreColumn],
    rowKey: (item: Item) => item.id,
    ...props,
  });
  await el.updateComplete;
  return el;
}

/** A resize is reported after layout and before the next paint, and the table acts on it a frame
 * later, so by the third frame it has. */
async function frames(): Promise<void> {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
}

const part = (el: WtDataTable<Item>, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;

test("keeps active search and filter controls when the full toolbar becomes unavailable", async () => {
  const el = await itemTable({ searchable: true, viewKey: "items" });
  el.chooseFilter("status", ["on"]);
  const input = tableSearchInput(el.shadowRoot!);
  await userEvent.fill(input, "drink");
  expect(el.shownKeys()).toEqual(["drinks"]);

  el.setAttribute("active-tools-only", "");
  await el.updateComplete;
  expect(tableSearchInput(el.shadowRoot!)).toBe(input);
  expect(part(el, ".filters-trigger")).toBeNull();
  expect(part(el, ".columns-trigger")).toBeNull();
  const tag = part(el, ".filter-tag");
  expect(getComputedStyle(tag).fontSize).toBe(getComputedStyle(el).fontSize);
  expect(getComputedStyle(tag).fontWeight).toBe("400");
  await userEvent.click(tag.querySelector("wt-icon-button")!);
  expect(el.shownKeys()).toEqual(["drinks"]);
  await userEvent.fill(input, "");
  expect(el.shownKeys()).toEqual(["food", "eggs", "drinks"]);
  expect(part(el, ".table-search")).toBeNull();

  el.removeAttribute("active-tools-only");
  await el.updateComplete;
  expect(part(el, ".filter-tag")).toBeNull();
});

test("focuses the table when an empty focused search disappears", async () => {
  const el = await itemTable({ searchable: true });
  tableSearchInput(el.shadowRoot!).focus();
  expect(el.shadowRoot!.activeElement).toBe(part(el, ".table-search"));
  el.setAttribute("active-tools-only", "");
  await el.updateComplete;
  expect(part(el, ".table-search")).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(part(el, ".scroll"));
});

test("restores a saved filter beneath a linked filter when an initially short table grows", async () => {
  sessionStorage.setItem("items", JSON.stringify({ filters: { status: "off" } }));
  const el = await itemTable({ viewKey: "items", activeToolsOnly: true });
  el.chooseFilter("status", ["on"], { remember: false });
  el.activeToolsOnly = false;
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["food", "drinks"]);
  el.restoreFilter("status");
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["eggs"]);
});

test("remembers removal of a short linked filter before the saved view is read", async () => {
  sessionStorage.setItem(
    "items",
    JSON.stringify({ sortKey: "name", sortDirection: "descending", filters: { status: "off" } }),
  );
  const el = await itemTable({ viewKey: "items", activeToolsOnly: true });
  el.chooseFilter("status", ["on"], { remember: false });
  await el.updateComplete;
  await userEvent.click(part(el, ".filter-tag wt-icon-button"));
  expect(el.shownKeys()).toEqual(["food", "eggs", "drinks"]);
  el.remove();

  const reopened = await itemTable({ viewKey: "items" });
  expect(reopened.shownKeys()).toEqual(["food", "eggs", "drinks"]);
  expect(part(reopened, 'th[part="column-name"]').getAttribute("aria-sort")).toBe("descending");
});

test("fits Filters and Search side by side in a phone-width table without a chooser", async () => {
  const el = await itemTable({ searchable: true, columns: [nameColumn, statusColumn] });
  el.style.width = "390px";
  await frames();
  const filters = part(el, ".filters-trigger").getBoundingClientRect();
  const search = part(el, ".table-search").getBoundingClientRect();
  expect(filters.right).toBeLessThan(search.left);
  expect(search.top).toBeLessThan(filters.bottom);
  expect(search.width).toBeGreaterThan(filters.width);
});

/** Takes the table out of the page and puts it back where it was, as a framework moving it does. */
async function reattach(el: WtDataTable<Item>, before?: () => void): Promise<void> {
  el.remove();
  before?.();
  host.append(el);
  await frames();
}

test("a fresh table with filters and choosable columns starts with Filters and Customise closed, rows unboxed and nothing announced", async () => {
  const el = await itemTable();
  expect(part(el, ".filters-trigger").getAttribute("aria-expanded")).toBe("false");
  expect(part(el, ".columns-trigger").getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(part(el, ".columns-trigger"));
  await el.updateComplete;
  expect(part(el, ".column-move-status").textContent!.trim()).toBe("");
});

test("the row-controls heading and a column's move handle have default accessible names", async () => {
  const el = await itemTable({ rowControls: (item) => html`<button>Drag ${item.name}</button>` });
  expect(part(el, "thead th.select").getAttribute("aria-label")).toBe("Row controls");
  await userEvent.click(part(el, ".columns-trigger"));
  await el.updateComplete;
  expect(part(el, '[data-reorder="status"]').getAttribute("aria-label")).toBe("Move Status");
});

test("an error closes an open Filters panel, which stays closed once the error clears", async () => {
  const el = await itemTable();
  await userEvent.click(part(el, ".filters-trigger"));
  await el.updateComplete;
  expect(part(el, ".filters-trigger").getAttribute("aria-expanded")).toBe("true");
  el.errorMessage = "Could not load";
  await el.updateComplete;
  el.errorMessage = "";
  await el.updateComplete;
  expect(part(el, ".filters-trigger").getAttribute("aria-expanded")).toBe("false");
});

test("a phone-width tree keeps its narrow layout when its rows are handed over again", async () => {
  const el = await itemTable({ rowParent: (item) => item.parent, columns: [nameColumn] });
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
  el.rows = [...items];
  await el.updateComplete;
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
});

test("a wide table's open side Filters panel stays open when the table is moved in the page", async () => {
  const el = await itemTable();
  el.style.width = "1280px";
  await frames();
  await userEvent.click(part(el, ".filters-trigger"));
  await el.updateComplete;
  expect(part(el, ".filters-trigger").getAttribute("aria-expanded")).toBe("true");
  await reattach(el);
  await el.updateComplete;
  expect(part(el, ".filters-trigger").getAttribute("aria-expanded")).toBe("true");
});

test("a searchable table moved into a phone-width place stacks its search", async () => {
  const el = await itemTable({ searchable: true, columns: [nameColumn] });
  el.style.width = "1280px";
  await frames();
  expect(el.hasAttribute("stacked-search")).toBe(false);
  await reattach(el, () => {
    el.style.width = "390px";
  });
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
});

test("removing the table mid column drag gives the page its cursor back", async () => {
  const originalCursor = document.body.style.cursor;
  onTestFinished(() => {
    document.body.style.cursor = originalCursor;
  });
  const el = await itemTable();
  await userEvent.click(part(el, ".columns-trigger"));
  await el.updateComplete;
  const source = part(el, '[data-reorder="more"]');
  const target = part(el, '[data-column-row="status"]');
  const startY = source.getBoundingClientRect().top + 1;
  const targetY = target.getBoundingClientRect().top + 1;
  document.body.style.cursor = "crosshair";
  source.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 21, button: 0, clientY: startY }),
  );
  document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 21, clientY: targetY }));
  expect(document.body.style.cursor).toBe("grabbing");
  el.remove();
  expect(document.body.style.cursor).toBe("crosshair");
});

async function stickyTable(): Promise<{ el: WtDataTable<Item>; scroll: HTMLElement }> {
  const el = await itemTable({ columns: [nameColumn] });
  el.style.setProperty("--wt-table-max", "400px");
  await frames();
  return { el, scroll: part(el, ".scroll") };
}

const headHeight = (el: WtDataTable<Item>) =>
  `${part(el, "thead").getBoundingClientRect().height}px`;

test("a sticky table's scroll padding follows its headings as they grow", async () => {
  const { el, scroll } = await stickyTable();
  const before = headHeight(el);
  expect(scroll.style.scrollPaddingBlockStart).toBe(before);
  el.style.setProperty("--wt-tap-min", "80px");
  await frames();
  expect(headHeight(el)).not.toBe(before);
  expect(scroll.style.scrollPaddingBlockStart).toBe(headHeight(el));
});

test("a sticky table moved in the page still follows its headings as they grow", async () => {
  const { el, scroll } = await stickyTable();
  const before = headHeight(el);
  await reattach(el);
  el.style.setProperty("--wt-tap-min", "80px");
  await frames();
  expect(headHeight(el)).not.toBe(before);
  expect(scroll.style.scrollPaddingBlockStart).toBe(headHeight(el));
});

test("a loading replacement keeps following its new headings without revealing a row", async () => {
  const { el } = await stickyTable();
  const before = part(el, "thead");
  el.loading = true;
  await el.updateComplete;
  el.loading = false;
  await el.updateComplete;
  expect(part(el, "thead")).not.toBe(before);
  await frames();
  const beforeResize = headHeight(el);
  el.style.setProperty("--wt-tap-min", "80px");
  await frames();
  expect(headHeight(el)).not.toBe(beforeResize);
  expect(part(el, ".scroll").style.scrollPaddingBlockStart).toBe(headHeight(el));
});

class ForwardingSearch extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML =
      '<wt-data-table aria-label="Forwarded"><slot name="search" slot="toolbar-search"></slot></wt-data-table>';
  }
}
customElements.define("forwarding-search-a539", ForwardingSearch);

test("a toolbar-search slot forwarded from a wrapper stacks only when the wrapper is given a search", async () => {
  const wrapper = (await mount(
    "<forwarding-search-a539></forwarding-search-a539>",
  )) as ForwardingSearch;
  const el = wrapper.shadowRoot!.querySelector("wt-data-table") as WtDataTable<Item>;
  Object.assign(el, {
    rows: items,
    columns: [nameColumn, statusColumn],
    rowKey: (item: Item) => item.id,
  });
  el.style.width = "390px";
  await el.updateComplete;
  await frames();
  expect(el.hasAttribute("stacked-search")).toBe(false);
  const search = document.createElement("input");
  search.slot = "search";
  search.setAttribute("aria-label", "Search items");
  wrapper.append(search);
  el.style.width = "391px";
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
});

const longNames: Item[] = [
  { id: "1", parent: null, name: "A name long enough to widen its column", status: "on" },
  { id: "2", parent: null, name: "Bo", status: "off" },
];

/** Chooses Off, leaving only the short name, and returns the Name column's width from before. */
async function holdWidths(el: WtDataTable<Item>): Promise<number> {
  const nameWidth = () => part(el, "thead th").getBoundingClientRect().width;
  const before = nameWidth();
  await chooseOption(
    el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!,
    "off",
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(nameWidth()).toBeCloseTo(before, 0);
  return before;
}

test("columns held at their widths by a filter fit the rows again once new rows arrive", async () => {
  const el = await itemTable({ rows: longNames, columns: [nameColumn, statusColumn] });
  el.style.width = "900px";
  await frames();
  const held = await holdWidths(el);
  el.rows = [...longNames];
  await el.updateComplete;
  expect(part(el, "thead th").getBoundingClientRect().width).not.toBeCloseTo(held, 0);
});

test("columns held at their widths by a filter fit the rows again once selection is switched on and off", async () => {
  const el = await itemTable({ rows: longNames, columns: [nameColumn, statusColumn] });
  el.style.width = "900px";
  await frames();
  const held = await holdWidths(el);
  el.selectable = true;
  await el.updateComplete;
  el.selectable = false;
  await el.updateComplete;
  expect(part(el, "thead th").getBoundingClientRect().width).not.toBeCloseTo(held, 0);
});

test.each([
  ["a 640 px", "640px", true],
  ["a wide", "1280px", false],
])(
  "switching search on in %s table draws the toolbar in its final layout from the first frame",
  async (_, width, stacked) => {
    const el = await itemTable();
    el.style.width = width;
    await frames();
    expect(el.hasAttribute("stacked-search")).toBe(false);
    el.searchable = true;
    await el.updateComplete;
    expect(el.hasAttribute("stacked-search")).toBe(stacked);
    await frames();
    expect(el.hasAttribute("stacked-search")).toBe(stacked);
  },
);

test.each([
  ["a 390 px", "width: 390px", true],
  ["a wide", "width: 1280px", false],
  ["an 800 px, scaled to 600 px on screen,", "width: 800px; transform: scale(0.75)", false],
])(
  "a searchable table first put in %s place draws the toolbar in its final layout from the first frame",
  async (_, style, stacked) => {
    const place = await mount(`<div style="${style}"></div>`);
    const el = document.createElement("wt-data-table") as WtDataTable<Item>;
    Object.assign(el, {
      rows: items,
      columns: [nameColumn],
      rowKey: (item: Item) => item.id,
      searchable: true,
    });
    el.setAttribute("aria-label", "Items");
    place.append(el);
    await el.updateComplete;
    expect(el.hasAttribute("stacked-search")).toBe(stacked);
    await frames();
    expect(el.hasAttribute("stacked-search")).toBe(stacked);
  },
);

test.each(
  [
    ["a 390 px", "width: 390px", true],
    ["a 442 px", "width: 442px", true],
    ["a 443 px", "width: 443px", false],
    ["a wide", "width: 1280px", false],
    ["an 800 px, scaled to 400 px on screen,", "width: 800px; transform: scale(0.5)", false],
  ].flatMap(([place, style, narrow]) => [
    ["tree", place, style, narrow, { rowParent: (item: Item) => item.parent }],
    ["dense-row", place, style, narrow, { denseRows: true }],
  ]) as [string, string, string, boolean, Partial<WtDataTable<Item>>][],
)(
  "a %s table first put in %s place draws its phone layout or not from the first frame",
  async (_, __, style, narrow, props) => {
    const place = await mount(`<div style="${style}"></div>`);
    const el = document.createElement("wt-data-table") as WtDataTable<Item>;
    Object.assign(
      el,
      { rows: items, columns: [nameColumn], rowKey: (item: Item) => item.id },
      props,
    );
    el.setAttribute("aria-label", "Items");
    place.append(el);
    await el.updateComplete;
    expect(el.hasAttribute("narrow")).toBe(narrow);
    await frames();
    expect(el.hasAttribute("narrow")).toBe(narrow);
  },
);

test.each(
  ["442.25", "442.5", "442.75"].flatMap((width) => [
    ["tree", width, { rowParent: (item: Item) => item.parent }],
    ["dense-row", width, { denseRows: true }],
  ]) as [string, string, Partial<WtDataTable<Item>>][],
)(
  "a %s table first put in a %s px place keeps the phone layout or not it drew on its first frame",
  async (_, width, props) => {
    const place = await mount(`<div style="width: ${width}px"></div>`);
    const el = document.createElement("wt-data-table") as WtDataTable<Item>;
    Object.assign(
      el,
      { rows: items, columns: [nameColumn], rowKey: (item: Item) => item.id },
      props,
    );
    el.setAttribute("aria-label", "Items");
    place.append(el);
    await el.updateComplete;
    const first = el.hasAttribute("narrow");
    await frames();
    expect(el.hasAttribute("narrow")).toBe(first);
  },
);

test.each([
  ["tree", 390, true, { rowParent: (item: Item) => item.parent }],
  ["tree", 1280, false, { rowParent: (item: Item) => item.parent }],
  ["dense-row", 390, true, { denseRows: true }],
  ["dense-row", 1280, false, { denseRows: true }],
])(
  "a %s table drawn hidden and measured when shown %i px wide has its phone layout or not from its first visible frame, and follows later resizes",
  async (_kind, width, narrow, props) => {
    const place = await mount(`<div hidden style="width: ${width}px"></div>`);
    const el = document.createElement("wt-data-table") as WtDataTable<Item>;
    Object.assign(
      el,
      { rows: items, columns: [nameColumn], rowKey: (item: Item) => item.id },
      props,
    );
    el.setAttribute("aria-label", "Items");
    place.append(el);
    const errors: string[] = [];
    const record = (event: ErrorEvent) => errors.push(event.message);
    addEventListener("error", record);
    onTestFinished(() => removeEventListener("error", record));
    await el.updateComplete;
    await frames();
    expect(el.hasAttribute("narrow")).toBe(false);
    // Made after the table's own watcher, so it hears the first visible width after the table does,
    // in the same rendering step.
    const shown = new Promise<boolean>((resolve) => {
      const probe = new ResizeObserver(([entry]) => {
        if (entry!.contentRect.width === 0) return;
        probe.disconnect();
        resolve(el.hasAttribute("narrow"));
      });
      probe.observe(part(el, ".scroll"));
    });
    place.hidden = false;
    el.measureWidth();
    expect(await shown).toBe(narrow);
    await frames();
    expect(el.hasAttribute("narrow")).toBe(narrow);
    place.style.width = narrow ? "1280px" : "390px";
    await frames();
    expect(el.hasAttribute("narrow")).toBe(!narrow);
    expect(errors).toEqual([]);
  },
);

test("the toolbar's buttons and the Customise dialog's grips and eyes each draw a picture", async () => {
  const el = await itemTable();
  await userEvent.click(part(el, ".columns-trigger"));
  await el.updateComplete;
  const hidden = el.shadowRoot!.querySelector<HTMLInputElement>(
    '[data-column-row="more"] input[type=checkbox]',
  )!;
  hidden.click();
  await el.updateComplete;
  const icons = [...el.shadowRoot!.querySelectorAll("wt-icon")];
  expect(new Set(icons.map((icon) => icon.getAttribute("name")))).toEqual(
    new Set(["table-filter", "table-customise", "column-grip", "eye-open", "eye-closed"]),
  );
  for (const icon of icons) {
    await (icon as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    expect(icon.shadowRoot!.querySelector("svg path"), icon.getAttribute("name")!).not.toBeNull();
  }
});
