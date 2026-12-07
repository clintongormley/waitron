import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { chooseOption, chooseOptions, cleanup, mount, tableSearchInput } from "../test-helpers.js";
import type { WtCombobox } from "./wt-combobox.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";
import "./wt-data-table.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

type Person = { id: string; name: string; status: string };

const people: Person[] = [
  { id: "1", name: "Ada", status: "active" },
  { id: "2", name: "Bea", status: "off" },
  { id: "3", name: "Cy", status: "paused" },
];

const statusFilter = {
  label: "Filter by status",
  allLabel: "Any status",
  value: (person: Person) => person.status,
  options: [
    { value: "active", label: "Active" },
    { value: "off", label: "Inactive" },
    { value: "paused", label: "Paused" },
  ],
};

const name: DataTableColumn<Person> = {
  key: "name",
  label: "Name",
  cell: (person) => person.name,
  sortValue: (person) => person.name,
};

function statusColumn(filter: Partial<NonNullable<DataTableColumn<Person>["filter"]>>) {
  return {
    key: "status",
    label: "Status",
    cell: (person: Person) => person.status,
    filter: { ...statusFilter, ...filter },
  } satisfies DataTableColumn<Person>;
}

async function peopleTable(props: Partial<WtDataTable<Person>>): Promise<WtDataTable<Person>> {
  const el = (await mount(
    '<wt-data-table aria-label="People"></wt-data-table>',
  )) as WtDataTable<Person>;
  Object.assign(el, { rows: people, rowKey: (person: Person) => person.id, ...props });
  await el.updateComplete;
  return el;
}

function shownKeys(el: HTMLElement): (string | null)[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
    row.getAttribute("data-row-key"),
  );
}

test("hides the column chooser on phone rows and keeps saved wide columns and sort", async () => {
  const viewKey = "people.phone";
  localStorage.setItem(`${viewKey}:columns`, JSON.stringify({ city: false }));
  sessionStorage.setItem(
    viewKey,
    JSON.stringify({ sortKey: "status", sortDirection: "descending" }),
  );
  const phoneRow = (person: Person) => ({ title: person.name, detail: person.status });
  const el = await peopleTable({
    ...{ phoneRow },
    viewKey,
    columns: [
      name,
      {
        key: "status",
        label: "Status",
        cell: (p) => p.status,
        sortValue: (p) => p.status,
        choosable: "shown",
      },
      { key: "city", label: "City", cell: () => "Bath", choosable: "shown" },
    ],
  });
  const labels = () =>
    [...el.shadowRoot!.querySelectorAll("thead th")].map(
      (th) =>
        th.querySelector('[part^="column-heading-"]')?.textContent?.trim() ??
        th.textContent?.trim(),
    );
  el.style.width = "49rem";
  await expect.poll(labels).toEqual(["Name", "Status"]);
  const chooser = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger");
  chooser()!.click();
  await el.updateComplete;
  expect(chooser()!.getAttribute("aria-expanded")).toBe("true");
  el.style.width = "390px";
  await expect.poll(labels).toEqual(["Name"]);
  expect(shownKeys(el)).toEqual(["3", "2", "1"]);
  expect(chooser()).toBeNull();
  expect(localStorage.getItem(`${viewKey}:columns`)).toBe('{"city":false}');
  el.style.width = "49rem";
  await expect.poll(labels).toEqual(["Name", "Status"]);
  expect(shownKeys(el)).toEqual(["3", "2", "1"]);
  expect(chooser()!.getAttribute("aria-expanded")).toBe("false");
});

function filterChanges(el: WtDataTable<Person>): unknown[] {
  const changes: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) =>
    changes.push((event as CustomEvent<{ filters: unknown }>).detail.filters),
  );
  return changes;
}

async function clearAll(el: WtDataTable<Person>): Promise<void> {
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await el.updateComplete;
}

const statusSelect = (el: WtDataTable<Person>) =>
  el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;

test("Clear all over a filter with an initial choice reports the all choice once, and nothing when pressed again", async () => {
  const el = await peopleTable({ columns: [name, statusColumn({ initial: "active" })] });
  const changes = filterChanges(el);
  await chooseOption(statusSelect(el), "off");
  expect(shownKeys(el)).toEqual(["2"]);
  await clearAll(el);
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
  await clearAll(el);
  expect(changes).toEqual([{ status: "off" }, { status: "" }]);
});

test("Clear all over a multi-select filter with an initial choice reports the all choice once, and nothing when pressed again", async () => {
  const el = await peopleTable({
    columns: [name, statusColumn({ initial: "active", multiple: true })],
  });
  const changes = filterChanges(el);
  await chooseOptions(statusSelect(el), ["off", "paused"]);
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["2", "3"]);
  await clearAll(el);
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
  await clearAll(el);
  expect(changes).toEqual([{ status: ["off", "paused"] }, { status: [] }]);
});

test("restores the remembered rows on a table leaving a temporary filter", async () => {
  const el = await peopleTable({ viewKey: "people.temporary", columns: [name, statusColumn({})] });
  el.chooseFilter("status", ["off"]);
  el.chooseFilter("status", ["paused"], { remember: false });
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["3"]);

  el.restoreFilter("status");
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["2"]);
});

test("reopening a view reads its saved filter until a person picks the temporary value", async () => {
  const view = { viewKey: "people.temporary", columns: [name, statusColumn({})] };
  const el = await peopleTable(view);
  el.chooseFilter("status", ["off"]);
  el.chooseFilter("status", ["paused"], { remember: false });
  await el.updateComplete;
  expect(shownKeys(await peopleTable(view))).toEqual(["2"]);

  await chooseOption(statusSelect(el), "paused");
  el.restoreFilter("status");
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["3"]);
  expect(shownKeys(await peopleTable(view))).toEqual(["3"]);
});

test("changing the view key ends a temporary filter on the retained table", async () => {
  const el = await peopleTable({ viewKey: "people.first", columns: [name, statusColumn({})] });
  el.chooseFilter("status", ["paused"], { remember: false });
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["3"]);

  el.viewKey = "people.second";
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
});

test("keeps a remembered filter while only some choices have loaded", async () => {
  const viewKey = "people.partial";
  sessionStorage.setItem(viewKey, JSON.stringify({ filters: { status: "off" } }));
  const pending = { options: [statusFilter.options[0]!], optionsPending: true };
  const el = await peopleTable({ viewKey, columns: [name, statusColumn(pending)] });
  expect(shownKeys(el)).toEqual(["2"]);
  el.columns = [name, statusColumn({})];
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["2"]);
});

test("a stored multi-select choice holding a value that is not text is ignored whole", async () => {
  sessionStorage.setItem("people.mixed", JSON.stringify({ filters: { status: [1, "off"] } }));
  const el = await peopleTable({
    viewKey: "people.mixed",
    columns: [name, statusColumn({ multiple: true })],
  });
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
  expect(statusSelect(el).values).toEqual([]);
});

test("a stored ascending sort overrides a table that sorts descending by default", async () => {
  sessionStorage.setItem(
    "people.sorted",
    JSON.stringify({ sortKey: "name", sortDirection: "ascending" }),
  );
  const el = await peopleTable({
    viewKey: "people.sorted",
    columns: [name],
    sortKey: "name",
    sortDirection: "descending",
  });
  expect(el.sortDirection).toBe("ascending");
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
});

test("keeps a temporarily absent column's position when reordering the current columns", async () => {
  const status: DataTableColumn<Person> = { ...statusColumn({}), choosable: "shown" };
  const city: DataTableColumn<Person> = {
    key: "city",
    label: "City",
    choosable: "shown",
    cell: () => "Leeds",
  };
  const role: DataTableColumn<Person> = {
    key: "role",
    label: "Role",
    choosable: "shown",
    cell: () => "Operator",
  };
  const all = [name, status, city, role];
  localStorage.setItem("people.reorder:column-order", JSON.stringify(["role", "city", "status"]));
  const el = await peopleTable({ viewKey: "people.reorder", columns: all });
  const headings = () =>
    [...el.shadowRoot!.querySelectorAll("thead th")].map((cell) => cell.textContent!.trim());
  expect(headings()).toEqual(["Name", "Role", "City", "Status"]);
  el.columns = [name, city, role];
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".columns-trigger")!);
  el.shadowRoot!.querySelector<HTMLElement>('[data-reorder="city"]')!.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  expect(headings()).toEqual(["Name", "City", "Role"]);
  el.columns = all;
  await el.updateComplete;
  expect(headings()).toEqual(["Name", "City", "Role", "Status"]);
});

type Node = { id: string; parent: string | null; name: string };

const menu: Node[] = [
  { id: "food", parent: null, name: "Food" },
  { id: "eggs", parent: "food", name: "Eggs" },
  { id: "drinks", parent: null, name: "Drinks" },
  { id: "tea", parent: "drinks", name: "Tea" },
];

const nodeColumns: DataTableColumn<Node>[] = [
  {
    key: "name",
    label: "Name",
    cell: (node) => node.name,
    sortValue: (node) => node.name,
    searchValue: (node) => node.name,
  },
];

async function menuTable(props: Partial<WtDataTable<Node>>): Promise<WtDataTable<Node>> {
  const el = (await mount(
    '<wt-data-table aria-label="Menu"></wt-data-table>',
  )) as WtDataTable<Node>;
  Object.assign(el, {
    rows: menu,
    columns: nodeColumns,
    rowKey: (node: Node) => node.id,
    rowParent: (node: Node) => node.parent,
    sortKey: "name",
    ...props,
  });
  await el.updateComplete;
  return el;
}

async function clickToggle(el: WtDataTable<Node>, key: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    `tr[data-row-key="${key}"] .tree-toggle`,
  )!.click();
  await el.updateComplete;
}

test("turning rememberExpanded on opens a remembered branch that arrives afterwards", async () => {
  localStorage.setItem("menu.later:expanded", JSON.stringify(["drinks"]));
  const el = await menuTable({
    viewKey: "menu.later",
    initiallyCollapsed: true,
    rows: menu.filter((node) => node.id !== "tea"),
  });
  expect(shownKeys(el)).toEqual(["drinks", "food"]);
  el.rememberExpanded = true;
  el.rows = menu;
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["drinks", "tea", "food"]);
});

test("while a flat search shows matches, a match the person opened stays open when the rows are handed over again", async () => {
  const el = await menuTable({
    initiallyCollapsed: true,
    flatTreeSearch: true,
    searchTerm: "food",
  });
  expect(shownKeys(el)).toEqual(["food"]);
  await clickToggle(el, "food");
  expect(shownKeys(el)).toEqual(["food", "eggs"]);
  el.rows = [...menu];
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["food", "eggs"]);
});

test("a stored multi-select choice drops a value its column no longer offers and keeps the rest", async () => {
  sessionStorage.setItem("people.gone", JSON.stringify({ filters: { status: ["off", "gone"] } }));
  const el = await peopleTable({
    viewKey: "people.gone",
    columns: [name, statusColumn({ multiple: true })],
  });
  expect(shownKeys(el)).toEqual(["2"]);
  expect(statusSelect(el).values).toEqual(["off"]);
  expect(JSON.parse(sessionStorage.getItem("people.gone")!).filters).toEqual({ status: ["off"] });
});

test("a chosen filter still applies when new columns arrive, and the new column is drawn", async () => {
  const el = await peopleTable({ columns: [name, statusColumn({})] });
  await chooseOption(statusSelect(el), "off");
  expect(shownKeys(el)).toEqual(["2"]);
  el.columns = [
    name,
    statusColumn({}),
    { key: "id", label: "Number", cell: (person) => person.id },
  ];
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["2"]);
  expect(
    [...el.shadowRoot!.querySelectorAll("thead th")].map((th) => th.textContent!.trim()),
  ).toEqual(["Name", "Status", "Number"]);
});

test("Clear all clears a choice in one column while another column's multi-select still shows its initial choice", async () => {
  const el = await peopleTable({
    columns: [
      {
        ...name,
        filter: {
          label: "Filter by name",
          allLabel: "Anyone",
          value: (person) => person.name,
          options: people.map((person) => ({ value: person.name, label: person.name })),
        },
      },
      statusColumn({ initial: "off", multiple: true }),
    ],
  });
  const changes = filterChanges(el);
  expect(shownKeys(el)).toEqual(["2"]);
  await chooseOption(
    el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="name"]')!,
    "Bea",
  );
  expect(shownKeys(el)).toEqual(["2"]);
  await clearAll(el);
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
  expect(changes).toEqual([{ name: "Bea" }, { status: [] }]);
});

test("resetColumnView saves the view without that column's filter and sort, and keeps the rest", async () => {
  const sortedStatus = { ...statusColumn({}), sortValue: (person: Person) => person.status };
  const team = {
    key: "team",
    label: "Team",
    cell: (person: Person) => person.id,
    filter: {
      label: "Filter by team",
      allLabel: "Any team",
      value: (person: Person) => (person.id === "3" ? "back" : "front"),
      options: [
        { value: "front", label: "Front" },
        { value: "back", label: "Back" },
      ],
    },
  } satisfies DataTableColumn<Person>;
  const props = {
    viewKey: "people.reset",
    columns: [name, sortedStatus, team],
    sortKey: "status",
    sortDirection: "descending",
  } satisfies Partial<WtDataTable<Person>>;
  const el = await peopleTable(props);
  el.chooseFilter("status", ["active"]);
  el.chooseFilter("team", ["front"]);
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["1"]);
  el.resetColumnView("status", "name");
  expect(el.sortKey).toBe("name");
  expect(el.sortDirection).toBe("ascending");
  expect(el.filterValues("status")).toEqual([]);
  expect(el.filterValues("team")).toEqual(["front"]);
  cleanup();
  const reopened = await peopleTable(props);
  expect(reopened.sortKey).toBe("name");
  expect(reopened.sortDirection).toBe("ascending");
  expect(reopened.filterValues("status")).toEqual([]);
  expect(reopened.filterValues("team")).toEqual(["front"]);
  expect(shownKeys(reopened)).toEqual(["1", "2"]);
  reopened.sortKey = "status";
  reopened.sortDirection = "descending";
  reopened.resetColumnView("team", "name");
  expect(reopened.sortKey).toBe("status");
  expect(reopened.sortDirection).toBe("descending");
  expect(reopened.filterValues("team")).toEqual([]);
});

test("a filter choice its column stops offering is kept until the columns change, then dropped", async () => {
  const status = statusColumn({});
  const el = await peopleTable({ viewKey: "people.judged", columns: [name, status] });
  const tag = () =>
    el.shadowRoot!.querySelector(".filter-tag wt-icon-button")?.getAttribute("label");
  el.chooseFilter("status", ["paused"]);
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["3"]);
  expect(tag()).toBe("Remove Filter by status: Paused");
  status.filter.options = statusFilter.options.filter((option) => option.value !== "paused");
  el.sortDirection = "descending";
  await el.updateComplete;
  expect(el.filterValues("status")).toEqual(["paused"]);
  expect(tag()).toBe("Remove Filter by status: paused");
  expect(shownKeys(el)).toEqual(["3"]);
  el.columns = [name, status];
  await el.updateComplete;
  expect(el.filterValues("status")).toEqual([]);
  expect(tag()).toBeUndefined();
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
});

test("a table whose view key goes shows its default columns, and its search and filters stop narrowing it", async () => {
  const cities: Record<string, string> = { "1": "Bath", "2": "Leeds", "3": "York" };
  const city: DataTableColumn<Person> = {
    key: "city",
    label: "City",
    choosable: "shown",
    cell: (person) => cities[person.id]!,
  };
  const status: DataTableColumn<Person> = {
    ...statusColumn({ multiple: true }),
    choosable: "shown",
    searchValue: (person) => person.status,
  };
  localStorage.setItem("people.tools:column-order", JSON.stringify(["city", "status"]));
  localStorage.setItem("people.tools:columns", JSON.stringify({ status: false }));
  const el = await peopleTable({
    viewKey: "people.tools",
    searchable: true,
    columns: [{ ...name, searchValue: (person) => person.name }, status, city],
  });
  const headings = () =>
    [...el.shadowRoot!.querySelectorAll("thead th")].map((th) => th.textContent!.trim());
  expect(headings()).toEqual(["Name", "City"]);
  el.chooseFilter("status", ["off", "paused"]);
  const search = tableSearchInput(el.shadowRoot!);
  search.value = "c";
  search.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(shownKeys(el)).toEqual(["3"]);
  const kept = el.shadowRoot!.querySelector('tbody tr[data-row-key="3"]');

  el.viewKey = undefined;
  el.searchable = false;
  await el.updateComplete;
  expect(headings()).toEqual(["Name", "Status", "City"]);
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);
  expect(el.shadowRoot!.querySelector('tbody tr[data-row-key="3"]')).toBe(kept);
  expect(JSON.parse(sessionStorage.getItem("people.tools")!).filters).toEqual({
    status: ["off", "paused"],
  });

  el.searchable = true;
  await el.updateComplete;
  expect(tableSearchInput(el.shadowRoot!).value).toBe("");
  expect(shownKeys(el)).toEqual(["1", "2", "3"]);

  el.viewKey = "people.tools";
  await el.updateComplete;
  expect(headings()).toEqual(["Name", "City"]);
  expect(shownKeys(el)).toEqual(["2", "3"]);
});
