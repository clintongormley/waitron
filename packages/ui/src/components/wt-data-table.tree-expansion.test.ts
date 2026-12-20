import { userEvent } from "vitest/browser";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";
import "./wt-data-table.js";
import { tableDefaultWords } from "../i18n/table-strings.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

type Row = { id: string; parent: string | null; name: string; kind: string };

const row = (id: string, parent: string | null, name: string, kind = "food"): Row => ({
  id,
  parent,
  name,
  kind,
});

// "Coffee" matches a search for coffee and holds a branch of its own, "Latte", that holds "Oat
// milk"; "Coffee cake" matches and holds nothing.
const menuRows: Row[] = [
  row("menu", null, "Menu"),
  row("coffee", "menu", "Coffee"),
  row("latte", "coffee", "Latte"),
  row("oat", "latte", "Oat milk"),
  row("tea", "menu", "Tea"),
  row("desserts", null, "Desserts"),
  row("cake", "desserts", "Coffee cake"),
];

const kindFilter: NonNullable<DataTableColumn<Row>["filter"]> = {
  label: "Filter by kind",
  allLabel: "Any kind",
  value: (r) => r.kind,
  options: [
    { value: "food", label: "Food" },
    { value: "drink", label: "Drink" },
  ],
};

const columns: DataTableColumn<Row>[] = [
  {
    key: "name",
    label: "Name",
    cell: (r) => r.name,
    sortValue: (r) => r.name,
    searchValue: (r) => r.name,
  },
  { key: "kind", label: "Kind", cell: (r) => r.kind, filter: kindFilter },
];

async function tree(props: Partial<WtDataTable<Row>> = {}): Promise<WtDataTable<Row>> {
  const el = (await mount('<wt-data-table aria-label="Menu"></wt-data-table>')) as WtDataTable<Row>;
  Object.assign(el, {
    rows: menuRows,
    columns,
    sortKey: "name",
    rowKey: (r: Row) => r.id,
    // Reads its row, as a consumer's would, so it fails if handed something that is not one.
    rowParent: (r: Row) => r.parent,
    ...props,
  });
  await el.updateComplete;
  return el;
}

function keys(el: WtDataTable<Row>): (string | null)[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")].map((tr) =>
    tr.getAttribute("data-row-key"),
  );
}

function shownRow(el: WtDataTable<Row>, key: string): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"]`)!;
}

function expandAll(el: WtDataTable<Row>): HTMLButtonElement {
  return el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!;
}

async function flatSearch(props: Partial<WtDataTable<Row>> = {}): Promise<WtDataTable<Row>> {
  return tree({
    flatTreeSearch: true,
    searchTerm: "coffee",
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    ...props,
  });
}

test("a flat search offers a disclosure only on a match that holds rows, and reports what it draws", async () => {
  const el = await flatSearch();
  expect(keys(el)).toEqual(["coffee", "cake"]);
  expect(el.shownKeys()).toEqual(["coffee", "cake"]);
  expect(shownRow(el, "coffee").getAttribute("aria-expanded")).toBe("false");
  expect(el.isExpanded("coffee")).toBe(false);
  expect(shownRow(el, "cake").hasAttribute("aria-expanded")).toBe(false);
  expect(shownRow(el, "cake").querySelector(".tree-toggle")).toBeNull();
  shownRow(el, "coffee").querySelector<HTMLButtonElement>(".tree-toggle")!.click();
  await el.updateComplete;
  expect(el.isExpanded("coffee")).toBe(true);
  expect(el.shownKeys()).toEqual(["coffee", "latte", "cake"]);
});

test.each([false, true])(
  "a non-collapsible flat match reports its drawn expansion with collapseDescendants %s",
  async (collapseDescendants) => {
    const el = await flatSearch({ collapseDescendants, rowCollapsible: (r) => r.id !== "coffee" });
    expect(keys(el)).toEqual(["coffee", "latte", "cake"]);
    expect(shownRow(el, "coffee").getAttribute("aria-expanded")).toBe("true");
    expect(el.isExpanded("coffee")).toBe(true);
    expect(el.isExpanded("missing")).toBe(false);
    el.searchTerm = "";
    await el.updateComplete;
    expect(el.isExpanded("coffee")).toBe(true);
  },
);

test("a flat search over rows that name each other as parents draws each once below the other", async () => {
  const el = await flatSearch({
    rows: [row("one", "two", "Coffee one"), row("two", "one", "Coffee two")],
    rowCollapsible: () => false,
  });
  expect(keys(el)).toEqual(["one", "two", "two", "one"]);
});

test("Expand all in a flat search opens the branches inside a closed match too", async () => {
  const el = await flatSearch();
  expect(expandAll(el).textContent!.trim()).toBe("Expand all");
  expandAll(el).click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["coffee", "latte", "oat", "cake"]);
  expect(expandAll(el).textContent!.trim()).toBe("Collapse all");
});

test("Expand all in a flat search leaves alone a branch expandAllIncludes leaves out", async () => {
  const el = await flatSearch({ expandAllIncludes: (r) => r.id !== "coffee" });
  expandAll(el).click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["coffee", "cake"]);
});

test("in a flat search a branch that cannot close does not keep Expand all from reading Collapse all", async () => {
  const el = await flatSearch({ rowCollapsible: (r) => r.id !== "coffee" });
  expect(keys(el)).toEqual(["coffee", "latte", "cake"]);
  el.setExpanded("latte", true);
  await el.updateComplete;
  expect(keys(el)).toEqual(["coffee", "latte", "oat", "cake"]);
  expect(expandAll(el).textContent!.trim()).toBe("Collapse all");
});

test("closing a branch inside a flat search leaves it open in the tree once the search is cleared", async () => {
  const el = await flatSearch();
  const toggle = () => shownRow(el, "coffee").querySelector<HTMLButtonElement>(".tree-toggle")!;
  toggle().click();
  await el.updateComplete;
  toggle().click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["coffee", "cake"]);
  el.searchTerm = "";
  await el.updateComplete;
  expect(shownRow(el, "coffee").getAttribute("aria-expanded")).toBe("true");
  expect(el.isExpanded("coffee")).toBe(true);
  expect(keys(el)).toContain("oat");
});

test("Expand all counts every branch, and opens one whose rows a filter hides for when it is cleared", async () => {
  const el = await tree({
    rows: [
      row("a", null, "A"),
      row("a1", "a", "A one", "drink"),
      row("b", null, "B"),
      row("b1", "b", "B one"),
    ],
    initiallyCollapsed: true,
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    rowCollapsible: (r) => r.kind !== "none",
  });
  el.setExpanded("a", true);
  await el.updateComplete;
  expect(expandAll(el).textContent!.trim()).toBe("Expand all");
  el.setExpanded("a", false);
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["a", "b"]);
  expandAll(el).click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["a", "b", "b1"]);
  el.chooseFilter("kind", []);
  await el.updateComplete;
  expect(keys(el)).toEqual(["a", "a1", "b", "b1"]);
});

test("opt-in filtered branches open temporarily even when remembered closed", async () => {
  const props = {
    initiallyCollapsed: true,
    collapseDescendants: true,
    rememberExpanded: true,
    viewKey: "filtered-tree",
    filterOpensBranch: (r: Row) => r.id !== "latte",
  };
  const el = await tree(props);
  el.setExpanded("menu", true);
  el.setExpanded("coffee", false);
  await el.updateComplete;
  const remembered = localStorage.getItem("filtered-tree:collapsed");
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(shownRow(el, "coffee").getAttribute("aria-expanded")).toBe("true");
  await userEvent.click(shownRow(el, "coffee").querySelector<HTMLButtonElement>(".tree-toggle")!);
  expect(keys(el)).not.toContain("latte");
  await userEvent.click(shownRow(el, "coffee").querySelector<HTMLButtonElement>(".tree-toggle")!);
  expect(keys(el)).toContain("latte");
  expect(localStorage.getItem("filtered-tree:collapsed")).toBe(remembered);
  el.chooseFilter("kind", []);
  await el.updateComplete;
  expect(keys(el)).not.toContain("latte");
  expect(keys(await tree(props))).not.toContain("latte");
});

test("flat search can report reachable rows under closed matches", async () => {
  const el = await flatSearch();
  expect(el.shownKeys()).toEqual(["coffee", "cake"]);
  expect(el.shownKeys({ includeCollapsedSearchMatches: true })).toEqual([
    "coffee",
    "latte",
    "oat",
    "cake",
  ]);
});

test("changing an active filter opens a branch closed under the previous filter", async () => {
  const el = await tree({
    rows: [
      row("menu", null, "Menu"),
      row("tea", "menu", "Tea"),
      row("water", "menu", "Water", "drink"),
    ],
    collapseDescendants: true,
    filterOpensBranch: () => true,
  });
  const shownMenu = () => shownRow(el, "menu");
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  shownMenu().querySelector<HTMLButtonElement>(".tree-toggle")!.click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["menu"]);
  el.chooseFilter("kind", ["drink"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["menu", "water"]);
});

test("empty search and filter results offer their action while an empty table offers its own", async () => {
  const el = await flatSearch({ searchTerm: "missing" });
  const action = document.createElement("button");
  action.slot = "no-matches-action";
  el.append(action);
  expect(action.assignedSlot?.name).toBe("no-matches-action");
  el.chooseFilter("kind", ["drink"]);
  await el.updateComplete;
  expect(action.assignedSlot?.name).toBe("no-matches-action");
  el.searchTerm = "";
  await el.updateComplete;
  expect(keys(el)).toEqual([]);
  expect(action.assignedSlot?.name).toBe("no-matches-action");
  el.clearFilters();
  await el.updateComplete;
  expect(action.assignedSlot).toBeNull();
  el.rows = [];
  await el.updateComplete;
  expect(action.assignedSlot).toBeNull();
  expect(el.shadowRoot!.querySelector('slot[name="empty-action"]')).not.toBeNull();
});

test("isExpanded reports a branch the person closed as closed while a search draws it open", async () => {
  const el = await tree();
  el.setExpanded("coffee", false);
  await el.updateComplete;
  el.searchTerm = "oat";
  await el.updateComplete;
  expect(keys(el)).toEqual(["menu", "coffee", "latte", "oat"]);
  expect(el.isExpanded("coffee")).toBe(false);
  el.searchTerm = "";
  await el.updateComplete;
  expect(keys(el)).not.toContain("latte");
});

test("sortedSiblings keeps the rows' own order under a parent that keeps it, and sorts the rest", async () => {
  const rows = [
    row("parent", null, "Parent"),
    row("zed", "parent", "Zed"),
    row("alpha", "parent", "Alpha"),
    row("other", null, "Other"),
  ];
  const el = await tree({ rows, rowKeepsChildOrder: (r) => r.id === "parent" });
  expect(el.sortedSiblings([rows[1]!, rows[2]!])).toEqual([rows[1], rows[2]]);
  expect(el.sortedSiblings([rows[2]!, rows[1]!])).toEqual([rows[1], rows[2]]);
  expect(el.sortedSiblings([rows[3]!, rows[0]!])).toEqual([rows[3], rows[0]]);
  expect(el.sortedSiblings([])).toEqual([]);
});

test("revealRow remembers only the branches it had to open", async () => {
  const el = await tree({ rememberExpanded: true, viewKey: "reveal" });
  await el.revealRow("oat");
  expect(localStorage.getItem("reveal:expanded")).toBeNull();
  el.setExpanded("latte", false);
  await el.updateComplete;
  expect(JSON.parse(localStorage.getItem("reveal:expanded")!)).toEqual([]);
  await el.revealRow("oat");
  expect(keys(el)).toContain("oat");
  expect(JSON.parse(localStorage.getItem("reveal:expanded")!)).toEqual(["latte"]);
});

test("closing a branch with collapseDescendants closes the branches below it, not its leaves", async () => {
  const el = await tree({ collapseDescendants: true });
  el.setExpanded("menu", false);
  el.setExpanded("menu", true);
  el.setExpanded("coffee", true);
  el.setExpanded("latte", true);
  await el.updateComplete;
  el.rows = [...menuRows, row("foam", "tea", "Foam")];
  await el.updateComplete;
  expect(keys(el)).toContain("foam");
});

test("in a flat search of rows keyed by position, shownKeys reports the keys the rows are drawn with", async () => {
  const el = await flatSearch({
    rows: [
      row("menu", null, "Menu"),
      row("coffee", "0", "Coffee"),
      row("cake", "0", "Coffee cake"),
    ],
    rowKey: (_r: Row, index: number) => String(index),
  });
  expect(keys(el)).toEqual(["1", "2"]);
  expect(el.shownKeys()).toEqual(["1", "2"]);
});

test("asked about a key no row has, the expansion methods answer closed and change nothing", async () => {
  const el = await flatSearch({
    collapseDescendants: true,
    rowCollapsible: (r) => r.kind !== "none",
  });
  expect(el.isExpanded("ghost")).toBe(false);
  el.setExpanded("ghost", false);
  el.setExpanded("ghost", true);
  await el.updateComplete;
  expect(keys(el)).toEqual(["coffee", "cake"]);
  expect(el.filterValues("ghost")).toEqual([]);
});

test.each(["click", "toggle"] as const)(
  "tree %s activation uses the first column that allows it",
  async (mode) => {
    const opened: string[] = [];
    const el = await tree({
      initiallyCollapsed: true,
      columns: [{ ...columns[0]!, activatesRow: false }, columns[1]!],
      rowActivation: () => mode,
      rowClick: (r) => opened.push(r.id),
    });
    const cells = shownRow(el, "menu").querySelectorAll("td");
    expect(cells[0]!.querySelector(".row-activate")).toBeNull();
    const activate = cells[1]!.querySelector<HTMLButtonElement>(".row-activate")!;
    expect(activate).not.toBeNull();
    await userEvent.click(cells[0]!, { position: { x: 2, y: 2 } });
    expect(opened).toEqual([]);
    expect(el.isExpanded("menu")).toBe(false);
    activate.click();
    await el.updateComplete;
    if (mode === "click") expect(opened).toEqual(["menu"]);
    else expect(el.isExpanded("menu")).toBe(true);
    el.columns = el.columns.map((c) => ({ ...c, activatesRow: false }));
    await el.updateComplete;
    expect(shownRow(el, "menu").querySelector(".row-activate")).toBeNull();
  },
);

function toggle(el: WtDataTable<Row>, key: string): Promise<void> {
  return userEvent.click(shownRow(el, key).querySelector<HTMLButtonElement>(".tree-toggle")!);
}

async function clearFilter(el: WtDataTable<Row>): Promise<void> {
  el.chooseFilter("kind", []);
  await el.updateComplete;
}

const filteredTree = (
  filterOpensBranch: (r: Row) => boolean,
  props: Partial<WtDataTable<Row>> = {},
) => tree({ collapseDescendants: true, filterOpensBranch, ...props });

test("while filtering, opening a branch the filter does not open is remembered, and closing one it opens is not", async () => {
  const remembered = { rememberExpanded: true, viewKey: "filtered-toggle" };
  const el = await filteredTree((r) => r.id !== "desserts", {
    initiallyCollapsed: true,
    ...remembered,
  });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "menu", "coffee", "latte", "oat", "tea"]);
  expect(el.isExpanded("desserts")).toBe(false);
  await toggle(el, "menu");
  expect(keys(el)).toEqual(["desserts", "menu"]);
  await toggle(el, "desserts");
  expect(keys(el)).toEqual(["desserts", "cake", "menu"]);
  await clearFilter(el);
  expect(keys(el)).toEqual(["desserts", "cake", "menu"]);
  cleanup();
  const openByDefault = await tree({ collapseDescendants: true, ...remembered });
  expect(keys(openByDefault)).toEqual([
    "desserts",
    "cake",
    "menu",
    "coffee",
    "latte",
    "oat",
    "tea",
  ]);
  const closedByDefault = await tree({
    collapseDescendants: true,
    initiallyCollapsed: true,
    ...remembered,
  });
  expect(keys(closedByDefault)).toEqual(["desserts", "cake", "menu"]);
});

test("while filtering, a branch the filter opens but no match sits under is reported closed", async () => {
  const el = await filteredTree(() => true, {
    initiallyCollapsed: true,
    rows: [
      ...menuRows.slice(0, 5),
      row("desserts", null, "Desserts"),
      row("cake", "desserts", "Cake", "drink"),
    ],
  });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toContain("oat");
  expect(el.isExpanded("desserts")).toBe(false);
});

test("while filtering, a branch the filter opens stays open below a branch closed and opened again", async () => {
  const el = await filteredTree((r) => r.id === "coffee");
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  await toggle(el, "menu");
  expect(keys(el)).toEqual(["desserts", "cake", "menu"]);
  await toggle(el, "menu");
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "latte", "tea"]);
});

test("while filtering, setExpanded closes a branch the filter holds open", async () => {
  const el = await filteredTree((r) => r.id === "coffee");
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toContain("latte");
  el.setExpanded("coffee", false);
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "tea"]);
});

test("while filtering, a branch closed by setExpanded opens again from its toggle", async () => {
  const el = await filteredTree((r) => r.id === "coffee");
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  el.setExpanded("menu", false);
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "cake", "menu"]);
  await toggle(el, "menu");
  expect(keys(el)).toContain("tea");
});

test("while filtering, the expand event says so, and stops saying so once collapseDescendants is off", async () => {
  const events: unknown[] = [];
  const el = await filteredTree(() => true);
  el.addEventListener("wt-expand-change", (event) => events.push((event as CustomEvent).detail));
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  await toggle(el, "desserts");
  el.collapseDescendants = false;
  await el.updateComplete;
  await toggle(el, "menu");
  expect(events).toEqual([
    { key: "desserts", expanded: false, filtering: true },
    { key: "menu", expanded: false },
  ]);
});

test.each(["toggle", "setExpanded"] as const)(
  "while filtering a flat search, %s on a match remembers it only when it is setExpanded",
  async (how) => {
    const el = await filteredTree(() => true, {
      initiallyCollapsed: true,
      flatTreeSearch: true,
      searchTerm: "coffee",
    });
    el.chooseFilter("kind", ["food"]);
    await el.updateComplete;
    if (how === "toggle") await toggle(el, "coffee");
    else el.setExpanded("coffee", true);
    await el.updateComplete;
    expect(keys(el)).toEqual(["coffee", "latte", "cake"]);
    el.searchTerm = "";
    await clearFilter(el);
    expect(keys(el)).toEqual(
      how === "toggle" ? ["desserts", "menu"] : ["desserts", "menu", "coffee", "latte", "tea"],
    );
  },
);

test("Expand all while filtering leaves the branches the filter opens closed once it is cleared", async () => {
  const el = await filteredTree((r) => r.id === "coffee", {
    initiallyCollapsed: true,
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
  });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expandAll(el).click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "latte", "oat", "tea"]);
  await clearFilter(el);
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "tea"]);
});

test("revealRow while filtering keeps open a branch the filter was holding open", async () => {
  const el = await filteredTree((r) => r.id === "coffee", { initiallyCollapsed: true });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  await el.revealRow("oat");
  expect(keys(el)).toContain("oat");
  await clearFilter(el);
  expect(keys(el)).toContain("oat");
});

test("revealRow during a search leaves closed the branches the search holds open", async () => {
  const el = await tree({ collapseDescendants: true, initiallyCollapsed: true, searchTerm: "oat" });
  expect(keys(el)).toEqual(["menu", "coffee", "latte", "oat"]);
  expect(el.isExpanded("coffee")).toBe(true);
  await el.revealRow("oat");
  el.searchTerm = "";
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "menu"]);
});

test("a branch remembered closed starts collapsed even when it would open by default, and stays so without collapseDescendants", async () => {
  localStorage.setItem("seeded-closed:collapsed", JSON.stringify(["coffee"]));
  const el = await tree({
    initiallyCollapsed: true,
    collapseDescendants: true,
    rememberExpanded: true,
    viewKey: "seeded-closed",
    rowInitiallyExpanded: () => true,
  });
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "tea"]);
  el.collapseDescendants = false;
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "tea"]);
});

test("while filtering, a toggle pressed after its row was replaced away, before the redraw, throws nothing and leaves the new rows drawn", async () => {
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.message);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  onTestFinished(() => window.removeEventListener("error", onError));
  const el = await filteredTree((r) => r.id === "coffee");
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  const stale = shownRow(el, "desserts").querySelector<HTMLButtonElement>(".tree-toggle")!;
  el.rows = menuRows.slice(0, 5);
  stale.click();
  await el.updateComplete;
  expect(errors).toEqual([]);
  expect(keys(el)).toEqual(["menu", "coffee", "latte", "oat", "tea"]);
});

test("while filtering, a parent no row has, named by a matched row, reads as open", async () => {
  const el = await filteredTree((r) => r.id === "coffee", {
    rows: [...menuRows, row("stray", "gone", "Stray")],
  });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toContain("stray");
  expect(el.isExpanded("gone")).toBe(true);
});

test("while filtering, of two rows sharing a key, the path above a match climbs through the first", async () => {
  const el = await tree({
    rows: [
      row("x-top", null, "X top", "drink"),
      row("child", "x", "Child"),
      row("x-low", "p", "X low", "drink"),
      row("p", null, "P", "drink"),
    ],
    rowKey: (r: Row) => (r.id.startsWith("x-") ? "x" : r.id),
  });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["x", "child", "x", "child"]);
});

test("while filtering, a filter holds open a matched ancestor it opens and a parent no row has, without asking about that parent, and leaves closed a matched ancestor it does not open", async () => {
  const el = await filteredTree((r) => r.id === "open", {
    initiallyCollapsed: true,
    rows: [row("open", "ghost", "Open"), row("shut", "open", "Shut"), row("leaf", "shut", "Leaf")],
  });
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["open", "shut"]);
  expect(el.isExpanded("open")).toBe(true);
  expect(el.isExpanded("shut")).toBe(false);
  expect(el.isExpanded("ghost")).toBe(true);
});

test("while filtering, closing a branch the filter opens closes the branches it opens below, and they stay closed when it opens again", async () => {
  const el = await filteredTree(() => true);
  el.chooseFilter("kind", ["food"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "latte", "oat", "tea"]);
  await toggle(el, "menu");
  expect(keys(el)).toEqual(["desserts", "cake", "menu"]);
  await toggle(el, "menu");
  expect(keys(el)).toEqual(["desserts", "cake", "menu", "coffee", "tea"]);
});

test.each(["ca-ES", "es-ES", "ca-ES-valencia"])(
  "a table under a %s page draws its default words in that language",
  async (language) => {
    const previous = document.documentElement.lang;
    onTestFinished(() => {
      document.documentElement.lang = previous;
    });
    document.documentElement.lang = language;
    const words = tableDefaultWords(language);
    expect(words).not.toEqual(tableDefaultWords("en"));
    const el = await tree({ selectable: true });
    const toggle = () => shownRow(el, "coffee").querySelector<HTMLButtonElement>(".tree-toggle")!;
    expect(toggle().getAttribute("aria-label")).toBe(words.collapse);
    toggle().click();
    await el.updateComplete;
    expect(toggle().getAttribute("aria-label")).toBe(words.expand);
    const label = (test: string) =>
      el.shadowRoot!.querySelector(`[data-test=${test}]`)!.getAttribute("aria-label");
    expect([label("select-all"), label("select-tea")]).toEqual([words.selectAll, words.selectRow]);
    el.loading = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain(words.loading);
  },
);

test("a drawn table's default words follow the page language when it changes", async () => {
  const previous = document.documentElement.lang;
  onTestFinished(() => {
    document.documentElement.lang = previous;
  });
  document.documentElement.lang = "en";
  const english = tableDefaultWords("en");
  const catalan = tableDefaultWords("ca-ES");
  expect(catalan).not.toEqual(english);
  const el = await tree({ selectable: true });
  const labels = () => [
    shownRow(el, "coffee").querySelector(".tree-toggle")!.getAttribute("aria-label"),
    el.shadowRoot!.querySelector("[data-test=select-all]")!.getAttribute("aria-label"),
  ];
  expect(labels()).toEqual([english.collapse, english.selectAll]);
  document.documentElement.lang = "ca-ES";
  await expect.poll(labels).toEqual([catalan.collapse, catalan.selectAll]);
  el.loading = true;
  await el.updateComplete;
  const status = () => el.shadowRoot!.querySelector('[role="status"]')!.textContent;
  expect(status()).toContain(catalan.loading);
  document.documentElement.lang = "en";
  await Promise.resolve();
  await el.updateComplete;
  expect(status()).toContain(english.loading);
  expect(status()).not.toContain(catalan.loading);
});

test("a caller's own table words win under a Catalan page", async () => {
  const previous = document.documentElement.lang;
  onTestFinished(() => {
    document.documentElement.lang = previous;
  });
  document.documentElement.lang = "ca-ES";
  const el = (await mount(
    '<wt-data-table aria-label="Menu" selectalllabel="Pick every item"></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, {
    rows: menuRows,
    columns,
    rowKey: (r: Row) => r.id,
    rowParent: (r: Row) => r.parent,
    selectable: true,
    collapseLabel: "Fold",
    expandLabel: "Unfold",
    selectionLabel: (r: Row) => `Pick ${r.name}`,
  });
  await el.updateComplete;
  const toggle = () => shownRow(el, "coffee").querySelector<HTMLButtonElement>(".tree-toggle")!;
  expect(toggle().getAttribute("aria-label")).toBe("Fold");
  toggle().click();
  await el.updateComplete;
  expect(toggle().getAttribute("aria-label")).toBe("Unfold");
  const label = (test: string) =>
    el.shadowRoot!.querySelector(`[data-test=${test}]`)!.getAttribute("aria-label");
  expect([label("select-all"), label("select-tea")]).toEqual(["Pick every item", "Pick Tea"]);
  Object.assign(el, { loading: true, loadingMessage: "Fetching items" });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain("Fetching items");
});
