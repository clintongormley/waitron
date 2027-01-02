import { html, nothing, render } from "lit";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import {
  chooseOption,
  chooseOptions,
  cleanup,
  expectRowMenusOnScreen,
  host,
  mount,
  mountInShadowRoot,
  tableSearchInput,
} from "../test-helpers.js";
// For its `parkPointer` command type only.
import type {} from "../a11y-helpers.js";
import { searchListWords } from "../i18n/search.js";
import type { WtCombobox } from "./wt-combobox.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reducedMotion: "reduce" | "no-preference" | null) => Promise<void>;
  }
}
import "./wt-banner.js";
import "./wt-button.js";
import "./wt-data-table.js";
import { phoneRowJoined, phoneRowLabelled } from "./wt-data-table-phone-row.js";
import { registerIcons } from "./wt-icon.js";
import "./wt-row-actions.js";
import "./wt-switch.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

type Row = { id: string; name: string; count: number };

const rows: Row[] = [
  { id: "b", name: "Bea", count: 2 },
  { id: "a", name: "Ada", count: 10 },
];

const columns: DataTableColumn<Row>[] = [
  { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
  { key: "count", label: "Count", cell: (row) => row.count, sortValue: (row) => row.count },
  {
    key: "action",
    label: "Actions",
    cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
  },
];

function rowText(table: WtDataTable<Row>): string[] {
  return [...table.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
    row.textContent!.replace(/\s+/g, ""),
  );
}

async function table(props: Partial<WtDataTable<Row>> = {}): Promise<WtDataTable<Row>> {
  const el = (await mount(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id, ...props });
  await el.updateComplete;
  return el;
}

test.each(["Customise columns", "Personalizar columnas"])(
  "Columns tooltip appears on hover/focus and fits at 390px: %s",
  async (label) => {
    onTestFinished(() => commands.parkPointer());
    await inWindow(390, 844, async () => {
      const el = await table({
        columns: [columns[0], { ...columns[1], choosable: "shown" }, columns[2]],
        customiseColumnsLabel: label,
      });
      const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!;
      const tooltip = trigger.querySelector<HTMLElement>(".icon-tooltip");
      expect(tooltip).not.toBeNull();
      await userEvent.hover(trigger);
      expect(tooltip!.textContent).toBe(label);
      expect(tooltip!.getAttribute("aria-hidden")).toBe("true");
      expect(getComputedStyle(tooltip!).display).toBe("block");
      expect(tooltip!.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
      expect(tooltip!.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
      await userEvent.click(tooltip!);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      await userEvent.keyboard("{Escape}");
      expect(getComputedStyle(tooltip!).display).toBe("none");
      trigger.blur();
      await commands.parkPointer();
      await userEvent.keyboard("{Tab}");
      trigger.focus();
      expect(getComputedStyle(tooltip!).display).toBe("block");
      await userEvent.click(trigger.querySelector("wt-icon")!);
      await el.updateComplete;
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
    });
  },
);

test("groups adjacent visible columns above their individual headings", async () => {
  const el = await table({
    columns: [
      columns[0],
      { ...columns[1], group: "Totals", choosable: "shown" },
      { ...columns[2], group: "Totals", choosable: "shown" },
    ],
    viewKey: "grouped-test",
  });
  const headings = () => [...el.shadowRoot!.querySelectorAll("thead tr")];
  expect(headings()).toHaveLength(2);
  expect(headings()[0].textContent).toContain("Totals");
  expect(headings()[0].querySelector('th[scope="colgroup"]')!.getAttribute("colspan")).toBe("2");
  expect([...headings()[1].querySelectorAll("th")].map((th) => th.textContent?.trim())).toEqual([
    "Name",
    "Count",
    "Actions",
  ]);

  el.shadowRoot!.querySelector<HTMLInputElement>('input[data-column="count"]')!.click();
  await el.updateComplete;
  expect(headings()[0].querySelector('th[scope="colgroup"]')!.getAttribute("colspan")).toBe("1");
  expect([...headings()[1].querySelectorAll("th")].map((th) => th.textContent?.trim())).toEqual([
    "Name",
    "Actions",
  ]);
});

test("an unselectable row has no checkbox, and select-all counts only selectable rows", async () => {
  const el = await table({ selectable: true, rowSelectable: (row) => row.id !== "b" });
  expect(el.shadowRoot!.querySelector("[data-test=select-a]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=select-b]")).toBeNull();
  expect(el.shadowRoot!.querySelector('tr[data-row-key="b"] td.select')).not.toBeNull();
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(seen).toEqual([["a"]]);
  el.selected = ["a"];
  await el.updateComplete;
  const header = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  expect(header.checked).toBe(true);
  expect(header.indeterminate).toBe(false);
  header.click();
  expect(seen.at(-1)).toEqual([]);
});

test("an unselectable row leaves the other rows’ position keys unchanged", async () => {
  const el = await table({
    selectable: true,
    rowKey: (_row, index) => String(index),
    rowSelectable: (row) => row.id !== "b",
  });
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(seen.at(-1)).toEqual(["1"]);
  expect(el.shadowRoot!.querySelector("[data-test=select-0]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=select-1]")).not.toBeNull();
});

test("unselectable tree rows keep their empty grid cell and never enter select-all", async () => {
  const el = await treeTable({ selectable: true, rowSelectable: (row) => row.id !== "food" });
  const cell = el.shadowRoot!.querySelector('tr[data-row-key="food"] td.select')!;
  expect(cell.getAttribute("role")).toBe("gridcell");
  expect(cell.querySelector("input")).toBeNull();
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(seen.at(-1)).not.toContain("food");
  expect(seen.at(-1)!.length).toBeGreaterThan(0);
  el.selected = seen.at(-1)!;
  await el.updateComplete;
  el.rowSelectable = () => false;
  await el.updateComplete;
  const header = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  expect(header.checked).toBe(false);
  expect(header.indeterminate).toBe(false);
});

test("a row that becomes unselectable leaves the next individual selection", async () => {
  const el = await table({ selectable: true, selected: ["b"] });
  el.rowSelectable = (row) => row.id !== "b";
  await el.updateComplete;
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-a]")!.click();
  expect(seen).toEqual([["a"]]);
});

test("clearing select-all drops a row that became unselectable", async () => {
  const el = await table({ selectable: true, selected: ["a", "b"] });
  el.rowSelectable = (row) => row.id !== "b";
  await el.updateComplete;
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(seen).toEqual([[]]);
});

test("a hidden unselectable row leaves selection while a hidden selectable row stays", async () => {
  const el = await tableS({
    selectable: true,
    selected: ["1", "2"],
    rows: [...rowsS, { id: "3", name: "Cy", status: "off" }],
    columns: withStatus,
    rowSelectable: (row) => row.id !== "2",
  });
  await chooseOption(statusSelect(el), "active");
  await el.updateComplete;
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(seen).toEqual([[]]);
  el.selected = ["1", "2", "3"];
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-1]")!.click();
  expect(seen.at(-1)).toEqual(["3"]);
});

test("pruning selection uses the sorted row’s position key", async () => {
  const el = await table({
    selectable: true,
    selected: ["1"],
    sortKey: "name",
    rowKey: (_row, index) => String(index),
    rowSelectable: (row) => row.id !== "b",
  });
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-0]")!.click();
  expect(seen).toEqual([["0"]]);
});

test("reports a user filter change once across the shadow boundary and not on restore", async () => {
  sessionStorage.setItem("test.filter-event", JSON.stringify({ filters: { status: "off" } }));
  const seen: CustomEvent[] = [];
  const native = vi.fn();
  const listen = (event: Event) => seen.push(event as CustomEvent);
  document.addEventListener("wt-filter-change", listen);
  document.addEventListener("change", native);
  onTestFinished(() => {
    document.removeEventListener("wt-filter-change", listen);
    document.removeEventListener("change", native);
  });
  const el = (await mountInShadowRoot(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<RowS>;
  Object.assign(el, {
    rows: rowsS,
    columns: withStatus,
    rowKey: (row: RowS) => row.id,
    viewKey: "test.filter-event",
  });
  await el.updateComplete;
  expect(seen).toEqual([]);
  const select = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  expect(select.value).toBe("off");
  await chooseOption(select, "active");
  expect(seen).toHaveLength(1);
  expect(seen[0]!.detail).toEqual({ filters: { status: "active" } });
  expect(seen[0]!.bubbles).toBe(true);
  expect(seen[0]!.composed).toBe(true);
  expect(native).not.toHaveBeenCalled();
  await chooseOption(select, "");
  expect(seen[1]!.detail).toEqual({ filters: {} });
  expect(seen[0]!.detail).toEqual({ filters: { status: "active" } });
});

test("renders native table semantics and consumer-provided cells", async () => {
  const el = await table();
  const native = el.shadowRoot!.querySelector("table")!;
  expect(el.shadowRoot!.querySelector("[role=region]")!.getAttribute("aria-label")).toBe("Users");
  expect([...native.querySelectorAll("th")].map((cell) => cell.textContent?.trim())).toEqual([
    "Name",
    "Count",
    "Actions",
  ]);
  expect(rowText(el)).toEqual(["Bea2Edit", "Ada10Edit"]);
  expect(native.querySelector('button[aria-label="Edit Bea"]')).not.toBeNull();
});

test("updates its accessible name when the host label changes", async () => {
  const el = await table();
  el.setAttribute("aria-label", "Devices");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[role=region]")!.getAttribute("aria-label")).toBe("Devices");
});

test("sorts without mutating the consumer's rows and toggles the direction", async () => {
  const input = [...rows];
  const el = await table({ rows: input });
  const name = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="name"]')!;
  name.click();
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
  expect(name.closest("th")!.getAttribute("aria-sort")).toBe("ascending");
  name.click();
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Bea2Edit", "Ada10Edit"]);
  expect(name.closest("th")!.getAttribute("aria-sort")).toBe("descending");
  expect(input).toEqual(rows);
});

test("sorts numbers numerically", async () => {
  const el = await table();
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="count"]')!.click();
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Bea2Edit", "Ada10Edit"]);
});

test("sorts ascending when the consumer names a sort key but no direction", async () => {
  const el = await table({ sortKey: "name" });
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
  expect(
    el.shadowRoot!.querySelector('[data-sort="name"]')!.closest("th")!.getAttribute("aria-sort"),
  ).toBe("ascending");
});

test("a third header click returns the table to ascending", async () => {
  const el = await table();
  const name = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="name"]')!;
  name.click();
  await el.updateComplete;
  name.click();
  await el.updateComplete;
  name.click();
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
  expect(name.closest("th")!.getAttribute("aria-sort")).toBe("ascending");
});

test("wt-sort-change bubbles and crosses shadow boundaries, so an ancestor outside a wrapping shadow root receives it", async () => {
  const el = (await mountInShadowRoot(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id });
  await el.updateComplete;
  let received: { sortKey: string | null; sortDirection: string } | undefined;
  document.addEventListener(
    "wt-sort-change",
    (event) => {
      received = (event as CustomEvent<{ sortKey: string | null; sortDirection: string }>).detail;
    },
    { once: true },
  );
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="name"]')!.click();
  expect(received).toEqual({ sortKey: "name", sortDirection: "ascending" });
});

type SortRow = { id: string; value: string | number | null };

async function sortTable(sortRows: SortRow[]): Promise<WtDataTable<SortRow>> {
  const el = (await mount(
    '<wt-data-table aria-label="Values"></wt-data-table>',
  )) as WtDataTable<SortRow>;
  Object.assign(el, {
    rows: sortRows,
    rowKey: (row: SortRow) => row.id,
    sortKey: "value",
    columns: [
      {
        key: "value",
        label: "Value",
        cell: (row: SortRow) => String(row.value ?? ""),
        sortValue: (row: SortRow) => row.value,
      },
    ],
  });
  await el.updateComplete;
  return el;
}

function sortedKeys(el: WtDataTable<SortRow>): (string | null)[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
    row.getAttribute("data-row-key"),
  );
}

test("rows with no value sort last in both directions and keep their own order", async () => {
  const el = await sortTable([
    { id: "zoe", value: "Zoe" },
    { id: "first-blank", value: null },
    { id: "wim", value: "Wim" },
    { id: "second-blank", value: null },
  ]);
  expect(sortedKeys(el)).toEqual(["wim", "zoe", "first-blank", "second-blank"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="value"]')!.click();
  await el.updateComplete;
  expect(sortedKeys(el)).toEqual(["zoe", "wim", "first-blank", "second-blank"]);
});

test("text names compare decimal runs in both directions like the dashboard pickers", async () => {
  const el = await sortTable([
    { id: "half", value: "0,5 kg" },
    { id: "quarter", value: "0,25 kg" },
    { id: "ten", value: "10" },
    { id: "two-eighty", value: "2.80" },
    { id: "one-two", value: "1.2 Sopas" },
    { id: "one-ten", value: "1.10 Postres" },
  ]);
  expect(sortedKeys(el)).toEqual(["quarter", "half", "one-ten", "one-two", "two-eighty", "ten"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="value"]')!.click();
  await el.updateComplete;
  expect(sortedKeys(el)).toEqual(["ten", "two-eighty", "one-two", "one-ten", "half", "quarter"]);
});

test("text sorting parses each distinct name once during each sort", async () => {
  const names = ["Pack 10,5 kg", "Pack 2.25 kg", "Pack 0,5 kg", "Pack 0.25 kg", "Pack 2.25 kg"];
  const parsed: string[] = [];
  const match = String.prototype.match;
  vi.spyOn(String.prototype, "match").mockImplementation(function (this: string, pattern) {
    if (names.includes(String(this))) parsed.push(String(this));
    return match.call(this, pattern);
  });
  const el = await sortTable(names.map((value, index) => ({ id: String(index), value })));
  expect(sortedKeys(el)).toEqual(["3", "2", "1", "4", "0"]);
  expect(parsed.sort()).toEqual([...new Set(names)].sort());
  parsed.length = 0;
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="value"]')!.click();
  await el.updateComplete;
  expect(sortedKeys(el)).toEqual(["0", "1", "4", "2", "3"]);
  expect(parsed.sort()).toEqual([...new Set(names)].sort());
});

test("text decimal ties keep incoming order even across separators and zeros", async () => {
  const el = await sortTable([
    { id: "first", value: "Pack 00,50" },
    { id: "second", value: "Pack 0.5" },
    { id: "third", value: "Pack 0.500" },
  ]);
  expect(sortedKeys(el)).toEqual(["first", "second", "third"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="value"]')!.click();
  await el.updateComplete;
  expect(sortedKeys(el)).toEqual(["first", "second", "third"]);
});

test("ISO timestamp sort values keep chronological order in both directions", async () => {
  const el = await sortTable([
    { id: "month", value: "2026-10-01T00:00:00.000Z" },
    { id: "fraction", value: "2026-09-30T23:59:59.025Z" },
    { id: "year", value: "2027-01-01T00:00:00.000Z" },
    { id: "second", value: "2026-09-30T23:59:59.005Z" },
    { id: "missing", value: null },
  ]);
  expect(sortedKeys(el)).toEqual(["second", "fraction", "month", "year", "missing"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="value"]')!.click();
  await el.updateComplete;
  expect(sortedKeys(el)).toEqual(["year", "month", "fraction", "second", "missing"]);
});

test("negative numeric values retain numeric order rather than text name order", async () => {
  const el = await sortTable([
    { id: "five", value: -5 },
    { id: "ten", value: -10 },
    { id: "positive", value: 3 },
  ]);
  expect(sortedKeys(el)).toEqual(["ten", "five", "positive"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="value"]')!.click();
  await el.updateComplete;
  expect(sortedKeys(el)).toEqual(["positive", "five", "ten"]);
});

test("a column of decimals sorts by size, not as text", async () => {
  const el = await sortTable([
    { id: "larger", value: 1.5 },
    { id: "smaller", value: 1.25 },
  ]);
  expect(sortedKeys(el)).toEqual(["smaller", "larger"]);
});

test("a column that mixes numbers and text still orders its rows", async () => {
  const el = await sortTable([
    { id: "text", value: "n/a" },
    { id: "number", value: 10 },
  ]);
  expect(sortedKeys(el)).toEqual(["number", "text"]);
});

test("text ending in a number sorts 9 before 10", async () => {
  const el = await sortTable([
    { id: "ten", value: "Table 10" },
    { id: "nine", value: "Table 9" },
  ]);
  expect(sortedKeys(el)).toEqual(["nine", "ten"]);
});

test("applies the sortKey and sortDirection defaults on first render", async () => {
  const el = await table({ sortKey: "name", sortDirection: "ascending" });
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]); // Ada before Bea
});

test("emits wt-sort-change when a header is clicked", async () => {
  const el = await table();
  const events: { sortKey: string | null; sortDirection: string }[] = [];
  el.addEventListener("wt-sort-change", (e) => events.push((e as CustomEvent).detail));
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(events).toEqual([{ sortKey: "name", sortDirection: "ascending" }]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(events).toEqual([
    { sortKey: "name", sortDirection: "ascending" },
    { sortKey: "name", sortDirection: "descending" },
  ]);
});

test("a header click is stopped at the table, so only wt-sort-change reaches the host", async () => {
  const el = await table();
  const clicks = vi.fn();
  const sorts = vi.fn();
  el.addEventListener("click", clicks);
  el.addEventListener("wt-sort-change", sorts);
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="name"]')!.click();
  expect(sorts).toHaveBeenCalledOnce();
  expect(clicks).not.toHaveBeenCalled();
});

test("descending default sorts the other way", async () => {
  const el = await table({ sortKey: "count", sortDirection: "descending" });
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]); // 10 before 2
});

const alignedColumns: DataTableColumn<Row>[] = [
  { key: "name", label: "Name", cell: (row) => row.name },
  { key: "count", label: "Count", cell: (row) => row.count, align: "end" },
];

test("a column asking for end alignment aligns its header and its cells to the end", async () => {
  const el = await table({ columns: alignedColumns });
  const [nameHead, countHead] = [...el.shadowRoot!.querySelectorAll<HTMLElement>("th")];
  const [nameCell, countCell] = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr:first-child td"),
  ];
  expect(nameHead!.getAttribute("data-align")).toBe("start");
  expect(countHead!.getAttribute("data-align")).toBe("end");
  expect(nameCell!.getAttribute("data-align")).toBe("start");
  expect(countCell!.getAttribute("data-align")).toBe("end");
  expect(getComputedStyle(nameHead!).textAlign).toBe("start");
  expect(getComputedStyle(countHead!).textAlign).toBe("end");
  expect(getComputedStyle(nameCell!).textAlign).toBe("start");
  expect(getComputedStyle(countCell!).textAlign).toBe("end");
});

test("a visually hidden heading label still names the column and its sort button", async () => {
  const el = await table({
    columns: [columns[0], { ...columns[1], hideHeadingLabel: true }],
  });
  const heading = page.getByRole("columnheader", { name: "Count" });
  const button = heading.getByRole("button", { name: "Count" });
  const label = heading.element().querySelector("span.visually-hidden");
  expect(label?.textContent).toBe("Count");
  expect(el.shadowRoot!.querySelector('[data-sort="name"] .visually-hidden')).toBeNull();
  await button.click();
  expect(heading.element().getAttribute("aria-sort")).toBe("ascending");
});

test.each([true, false])(
  "an end-pinned actions heading hides its label and only shows the menu icon when requested (%s)",
  async (hideHeadingLabel) => {
    await table({
      columns: [
        columns[0],
        {
          key: "actions",
          label: "Actions",
          pinned: "end",
          hideHeadingLabel,
          cell: () => "",
        },
      ],
    });
    const heading = page.getByRole("columnheader", { name: "Actions" }).element();
    expect(heading.querySelector(".visually-hidden")?.textContent).toBe("Actions");
    expect(Boolean(heading.querySelector('wt-icon[name="kebab"]'))).toBe(!hideHeadingLabel);
  },
);

test("only a sortable column offers a sort button, and one not sorted by carries no aria-sort", async () => {
  const el = await table({ sortKey: "name" });
  const [name, count, actions] = [...el.shadowRoot!.querySelectorAll("th")];
  expect(name!.getAttribute("aria-sort")).toBe("ascending");
  expect(count!.hasAttribute("aria-sort")).toBe(false);
  expect(count!.querySelector("button.sort")).not.toBeNull();
  expect(actions!.hasAttribute("aria-sort")).toBe(false);
  expect(name!.querySelector("button.sort")).not.toBeNull();
  expect(actions!.querySelector("button")).toBeNull();
  expect(actions!.textContent!.trim()).toBe("Actions");
});

test("the column being sorted shows an arrow for its direction and the others show none", async () => {
  const el = await table({ sortKey: "name" });
  const indicator = (key: string) =>
    el.shadowRoot!.querySelector(`[data-sort="${key}"] .indicator`)!.textContent!.trim();
  expect(indicator("name")).toBe("▲");
  expect(indicator("count")).toBe("");
  el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(indicator("name")).toBe("▼");
  expect(indicator("count")).toBe("");
});

test("renders loading, error and empty states supplied by the consumer", async () => {
  const loading = await table({ loading: true, loadingMessage: "Loading users" });
  expect(loading.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain(
    "Loading users",
  );
  expect(loading.shadowRoot!.querySelector("table")).toBeNull();

  const failed = await table({ errorMessage: "Could not load users" });
  expect(failed.shadowRoot!.querySelector('[role="alert"]')!.textContent).toContain(
    "Could not load users",
  );
  expect(failed.shadowRoot!.querySelector("table")).toBeNull();

  const empty = await table({ rows: [], emptyMessage: "No users" });
  expect(empty.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain("No users");
  expect(empty.shadowRoot!.querySelector("table")).toBeNull();
});

test("shows 'Loading' while loading when the consumer supplies no message", async () => {
  const el = await table({ loading: true });
  expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain("Loading");
});

test("shows loading shapes and a waiting notice until the read settles", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const el = await table({ loading: true });
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-placeholder")).toBeNull();

  await vi.advanceTimersByTimeAsync(300);
  expect(root.querySelector('div[aria-hidden="true"] wt-placeholder')).not.toBeNull();
  await vi.advanceTimersByTimeAsync(4_700);
  expect(root.querySelector('[data-stage="waiting"] [role="status"]')?.textContent?.trim()).toBe(
    "Still waiting for the box…",
  );

  el.loading = false;
  await el.updateComplete;
  expect(root.querySelector('wt-placeholder, [data-stage="waiting"]')).toBeNull();
  expect(rowText(el)).toEqual(["Bea2Edit", "Ada10Edit"]);
  el.loading = true;
  await el.updateComplete;
  expect(root.querySelector("wt-placeholder")).toBeNull();
  el.remove();
  host.append(el);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(root.textContent).toContain("Still waiting for the box…");
});

test("the waiting notice clears the floating refusal after five seconds", async () => {
  await inWindow(390, 844, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const el = await table({ loading: true });
    el.insertAdjacentHTML(
      "beforeend",
      `<div slot="row-refusal"><wt-banner variant="floating-dismissible" tone="error"
      close-label="Close" message="This printer is no longer available."></wt-banner></div>`,
    );
    const banner = el.querySelector("wt-banner")!;
    await banner.updateComplete;
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    const waiting = el.shadowRoot!.querySelector('[data-stage="waiting"]')!.getBoundingClientRect();
    expect(banner.getBoundingClientRect().height).toBeGreaterThan(40);
    expect(waiting.top).toBeGreaterThan(banner.getBoundingClientRect().bottom);
    expect(waiting.bottom).toBeLessThanOrEqual(el.getBoundingClientRect().bottom);
  });
});

test("returns keyboard focus to Try again after a second read failure", async () => {
  const el = await table({ rows: [], searchable: true });
  const retry = () => {
    el.loading = true;
  };
  el.readError = { message: "Users could not be loaded.", retry };
  await el.updateComplete;
  const root = el.shadowRoot!;
  const button = () => root.querySelector<HTMLElement>("[data-first-read-retry]");
  expect(root.querySelector(".table-search")).not.toBeNull();
  button()!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(button()).toBeNull();

  el.loading = false;
  await el.updateComplete;
  await vi.waitFor(
    () => expect(root.activeElement?.hasAttribute("data-first-read-retry")).toBe(true),
    { timeout: 500 },
  );
});

test.each([
  ["Try again when the read fails again", false],
  ["the page heading when the read loads", true],
])(
  "after a promised retry hides the panel while loading, keyboard focus goes to %s",
  async (_case, loads) => {
    const el = await table({ rows: [] });
    const heading = host.insertBefore(document.createElement("h1"), el);
    const retry = async () => {
      el.loading = true;
      await el.updateComplete;
      el.loading = false;
      if (loads) el.readError = undefined;
    };
    el.readError = { message: "Users could not be loaded.", retry };
    await el.updateComplete;
    const root = el.shadowRoot!;
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    if (loads) await vi.waitFor(() => expect(document.activeElement).toBe(heading));
    else
      await vi.waitFor(() =>
        expect(root.activeElement?.hasAttribute("data-first-read-retry")).toBe(true),
      );
  },
);

test("shows the read failure in place of a no-matches message", async () => {
  const el = await table({
    columns: [
      { key: "name", label: "Name", cell: (row) => row.name, searchValue: (row) => row.name },
    ],
    searchTerm: "missing",
  });
  const root = el.shadowRoot!;
  expect(root.textContent).toContain("Nothing matches your search or filters.");
  el.readError = { message: "Users could not be loaded.", retry: vi.fn() };
  await el.updateComplete;
  expect(root.textContent).toContain("Users could not be loaded.");
  expect(root.textContent).not.toContain("Nothing matches your search or filters.");
});

test.each([1, 12])(
  "an unpaged table's failed-read panel over %i kept rows starts under the headings inside the frame",
  async (count) => {
    const kept = Array.from({ length: count }, (_, i) => ({
      id: `r${i}`,
      name: `Row ${i}`,
      count: i,
    }));
    const el = await table({ rows: kept });
    el.style.width = "390px";
    const root = el.shadowRoot!;
    const message = "Users from the last three business days could not be loaded from the box.";
    el.readError = { message, retry: vi.fn() };
    await el.updateComplete;
    const panel = root.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
    const frame = root.querySelector(".scroll")!.getBoundingClientRect();
    const headings = root.querySelector("thead")!.getBoundingClientRect();
    expect(panel.top).toBeCloseTo(headings.bottom, 0);
    expect(panel.bottom).toBeLessThanOrEqual(frame.bottom);
  },
);

test.each([
  { kept: 0, width: 1280 },
  { kept: 1, width: 1280 },
  { kept: 12, width: 1280 },
  { kept: 1, width: 390 },
  { kept: 12, width: 390 },
])(
  "keeps a row refusal and a floating read panel apart, with $kept rows kept at $width px",
  async ({ kept, width }) => {
    const el = await table({
      rows: Array.from({ length: kept }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, count: i })),
    });
    el.style.width = `${width}px`;
    el.insertAdjacentHTML(
      "beforeend",
      `<div slot="row-refusal"><wt-banner variant="floating-dismissible" tone="error"
        close-label="Close" message="This printer is no longer available."></wt-banner></div>`,
    );
    const root = el.shadowRoot!;
    const banner = el.querySelector("wt-banner")!;
    await banner.updateComplete;
    await vi.waitFor(() =>
      expect(root.querySelector(".table-rows")!.hasAttribute("data-refusal")).toBe(true),
    );
    const refusalBox = () =>
      banner
        .shadowRoot!.querySelector("[data-danger-title]")!
        .parentElement!.getBoundingClientRect();
    const alone = refusalBox();
    el.readError = { message: "Printer information could not be loaded.", retry: vi.fn() };
    await el.updateComplete;
    const refusal = refusalBox();
    const panel = root.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
    expect(refusal.height).toBeGreaterThan(0);
    if (kept === 0) {
      expect(refusal.top - panel.bottom).toBeCloseTo(8, 0);
      return;
    }
    expect(panel.top - refusal.bottom).toBeCloseTo(8, 0);
    expect(refusal.top).toBeCloseTo(alone.top, 0);
    const rowsTop = root.querySelector("tbody")!.getBoundingClientRect().top;
    expect(refusal.top).toBeGreaterThanOrEqual(rowsTop - 1);
    const frame = root.querySelector(".scroll")!.getBoundingClientRect();
    expect(panel.bottom).toBeLessThanOrEqual(frame.bottom);
  },
);

test.each(
  [
    { width: 390, side: false },
    { width: 1280, side: false },
    { width: 1280, side: true },
  ].flatMap(({ width, side }) =>
    ["no rows", "no search matches", "loading", "plain error", "failed read"].map((shown) => ({
      width,
      side,
      shown,
    })),
  ),
)(
  "floats a row refusal on a table with $shown at $width px and moves nothing (side filters $side)",
  async ({ shown, width, side }) => {
    await inWindow(width, 844, async () => {
      const retry = vi.fn();
      const el = await table(
        shown === "no search matches"
          ? {
              columns: [{ ...columns[0]!, searchValue: (row) => row.name }, columns[1]!],
              searchTerm: "missing",
            }
          : {
              rows: [],
              loading: shown === "loading",
              errorMessage: shown === "plain error" ? "The list could not load" : "",
              readError:
                shown === "failed read"
                  ? { message: "Users could not be loaded.", retry }
                  : undefined,
            },
      );
      if (side) {
        el.insertAdjacentHTML(
          "beforeend",
          '<div slot="filters-start" style="height:400px">Filters</div>',
        );
        el.requestUpdate();
        await el.updateComplete;
        await userEvent.click(el.shadowRoot!.querySelector(".filters-trigger")!);
        await el.updateComplete;
      }
      el.insertAdjacentHTML(
        "afterend",
        '<div style="position:relative;height:100px">What follows</div>',
      );
      await document.fonts.ready;
      const root = el.shadowRoot!;
      if (shown === "loading")
        await vi.waitFor(() => expect(root.querySelector(".read-list-shapes")).not.toBeNull());
      const parts = [
        el,
        root.querySelector(".empty, .table-loading, .message.error, [data-first-read-failed]")!,
        el.nextElementSibling!,
      ];
      const places = () => parts.map((part) => JSON.stringify(part.getBoundingClientRect()));
      const before = places();
      const content = parts[1]!.getBoundingClientRect();
      el.insertAdjacentHTML(
        "beforeend",
        `<div slot="row-refusal"><wt-banner variant="floating-dismissible" tone="error"
          close-label="Close"></wt-banner></div>`,
      );
      const banner = el.querySelector("wt-banner")!;
      banner.message = "This printer is no longer available. ".repeat(width === 390 ? 8 : 1).trim();
      await vi.waitFor(() =>
        expect(root.querySelector(".table-rows")!.hasAttribute("data-refusal")).toBe(true),
      );
      // The box draws its message a frame after its Close button.
      await vi.waitFor(() =>
        expect(banner.shadowRoot!.querySelector('slot[name="message"]')).not.toBeNull(),
      );
      const close = banner.shadowRoot!.querySelector("wt-icon-button")!;
      expect(places()).toEqual(before);
      if (side)
        expect(
          root.querySelector(".table-body")!.getBoundingClientRect().height,
        ).toBeGreaterThanOrEqual(400);
      if (side && (shown === "plain error" || shown === "failed read"))
        expect(content.height).toBeLessThan(100);
      const box = banner.getBoundingClientRect();
      expect([box.left, box.right, box.top]).toEqual([
        content.left,
        content.right,
        shown === "failed read" || shown === "plain error" ? content.bottom + 8 : content.top,
      ]);
      expect(box.height).toBeGreaterThan(
        width === 390 && shown.startsWith("no ") ? content.height : 40,
      );
      const at = [box.left + box.width / 2, box.bottom - 4] as const;
      expect(document.elementFromPoint(...at)).toBe(banner);
      if (shown === "failed read") {
        await userEvent.click(root.querySelector("[data-first-read-retry]")!);
        expect(retry).toHaveBeenCalledOnce();
      }
      banner.addEventListener("wt-close", () => banner.parentElement!.remove());
      await userEvent.click(close);
      await vi.waitFor(() =>
        expect(root.querySelector(".table-rows")!.hasAttribute("data-refusal")).toBe(false),
      );
      expect(places()).toEqual(before);
    });
  },
);

test("a table given no rows at all shows the default empty message", async () => {
  const el = (await mount("<wt-data-table></wt-data-table>")) as WtDataTable<Row>;
  el.columns = columns;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).toContain("No results");
  expect(el.shadowRoot!.querySelector("table")).toBeNull();
});

test("keys each row by its position when the consumer supplies no row key", async () => {
  const el = (await mount("<wt-data-table></wt-data-table>")) as WtDataTable<Row>;
  Object.assign(el, { rows, columns });
  await el.updateComplete;
  expect(
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("data-row-key")),
  ).toEqual(["0", "1"]);
});

test("leaves the scrollable region unnamed when the host carries no label", async () => {
  const el = (await mount("<wt-data-table></wt-data-table>")) as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[role=region]")!.hasAttribute("aria-label")).toBe(false);
});

test("keeps the table in a horizontally scrollable region", async () => {
  const el = await table();
  const region = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  expect(getComputedStyle(region).overflowX).toBe("auto");
  expect(region.tabIndex).toBe(0);
});

test("shows no selection checkboxes unless selectable", async () => {
  const el = await table();
  expect(el.shadowRoot!.querySelector("[data-test=select-all]")).toBeNull();
  expect(el.shadowRoot!.querySelector("input[type=checkbox]")).toBeNull();
});

test("renders a checkbox per row and a select-all header when selectable", async () => {
  const el = await table({ selectable: true });
  expect(el.shadowRoot!.querySelector("[data-test=select-all]")).toBeTruthy();
  expect(el.shadowRoot!.querySelectorAll("tbody input[type=checkbox]").length).toBe(2);
});

test("reflects the selected keys and adds a row on toggle", async () => {
  const el = await table({ selectable: true, selected: ["a"] });
  expect(el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-a]")!.checked).toBe(
    true,
  );
  expect(el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-b]")!.checked).toBe(
    false,
  );
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-b]")!.click();
  expect(seen.at(-1)).toEqual(["a", "b"]);
});

test("removes a row from the selection on toggle", async () => {
  const el = await table({ selectable: true, selected: ["a", "b"] });
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-a]")!.click();
  expect(seen.at(-1)).toEqual(["b"]);
});

test("select-all selects every visible row, then clears them", async () => {
  const el = await table({ selectable: true, selected: [] });
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  const all = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  all.click();
  expect([...seen.at(-1)!].sort()).toEqual(["a", "b"]);
  el.selected = ["a", "b"];
  await el.updateComplete;
  all.click();
  expect(seen.at(-1)).toEqual([]);
});

test("select-all is indeterminate when only some rows are selected", async () => {
  const el = await table({ selectable: true, selected: ["a"] });
  const all = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  expect(all.indeterminate).toBe(true);
  expect(all.checked).toBe(false);
});

test("labels the checkboxes generically when the consumer names none", async () => {
  const el = await table({ selectable: true });
  expect(el.shadowRoot!.querySelector("[data-test=select-all]")!.getAttribute("aria-label")).toBe(
    "Select all",
  );
  expect(el.shadowRoot!.querySelector("[data-test=select-b]")!.getAttribute("aria-label")).toBe(
    "Select row",
  );
});

test("starts with an empty selection, so the first box ticked reports only that row", async () => {
  const el = await table({ selectable: true });
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-b]")!.click();
  expect(seen.at(-1)).toEqual(["b"]);
});

test("select-all adds the rows not selected yet and keeps the ones already selected", async () => {
  const el = await table({ selectable: true, selected: ["a"] });
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(seen.at(-1)).toEqual(["a", "b"]);
});

test("wt-selection-change bubbles and crosses shadow boundaries, so an ancestor outside a wrapping shadow root receives it", async () => {
  const el = (await mountInShadowRoot(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id, selectable: true });
  await el.updateComplete;
  let received: string[] | undefined;
  document.addEventListener(
    "wt-selection-change",
    (event) => {
      received = (event as CustomEvent<{ selected: string[] }>).detail.selected;
    },
    { once: true },
  );
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-b]")!.click();
  expect(received).toEqual(["b"]);
});

test("the select-all box is ticked only when every visible row is selected", async () => {
  const el = await table({ selectable: true, selected: [] });
  const all = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  expect(all.checked).toBe(false);
  expect(all.indeterminate).toBe(false);
  el.selected = ["a", "b"];
  await el.updateComplete;
  expect(all.checked).toBe(true);
  expect(all.indeterminate).toBe(false);
});

test("ticking a box reports the selection and stops the raw change event at the table", async () => {
  const el = await table({ selectable: true });
  const changes = vi.fn();
  const selections = vi.fn();
  el.shadowRoot!.addEventListener("change", changes);
  el.addEventListener("wt-selection-change", selections);
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-b]")!.click();
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect(selections).toHaveBeenCalledTimes(2);
  expect(changes).not.toHaveBeenCalled();
});

type TreeRow = { id: string; parent: string | null; name: string };
const treeRows: TreeRow[] = [
  { id: "food", parent: null, name: "Food" },
  { id: "break", parent: "food", name: "Breakfast" },
  { id: "eggs", parent: "break", name: "Eggs" },
  { id: "drinks", parent: null, name: "Drinks" },
];
const treeColumns: DataTableColumn<TreeRow>[] = [
  {
    key: "name",
    label: "Name",
    cell: (r) => r.name,
    sortValue: (r) => r.name,
    searchValue: (r) => r.name,
  },
];
function treeKeys(el: WtDataTable<TreeRow>): (string | null)[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
    row.getAttribute("data-row-key"),
  );
}

async function treeTable(props: Partial<WtDataTable<TreeRow>> = {}): Promise<WtDataTable<TreeRow>> {
  const el = (await mount(
    '<wt-data-table aria-label="Categories"></wt-data-table>',
  )) as WtDataTable<TreeRow>;
  Object.assign(el, {
    rows: treeRows,
    columns: treeColumns,
    rowKey: (r: TreeRow) => r.id,
    rowParent: (r: TreeRow) => r.parent,
    ...props,
  });
  await el.updateComplete;
  return el;
}

test.each(["list", "tree"])("washes each ticked %s row through its pinned cell", async (mode) => {
  const el = mode === "tree" ? await treeTable() : await table();
  el.columns = [
    { key: "name", label: "Name", cell: (row: { name: string }) => row.name },
    { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
  ];
  el.selectable = true;
  const key = mode === "tree" ? "food" : "a";
  el.selected = [key];
  await el.updateComplete;
  const root = el.shadowRoot!;
  const tick = root.querySelector<HTMLInputElement>(`[data-test="select-${key}"]`)!;
  const selected = tick.closest("tr")!;
  const other = root.querySelector("tbody tr:not(:has(input:checked))")!;
  const paint = (row: Element) =>
    [...row.querySelectorAll("td")].map((cell) => getComputedStyle(cell).backgroundColor);
  const painted = paint(selected);
  expect(new Set(painted).size).toBe(1);
  expect(painted[0]).not.toBe(paint(other).at(-1));
  expect(painted[0]).not.toBe("rgba(0, 0, 0, 0)");

  el.selected = [];
  await el.updateComplete;
  expect(paint(selected)).toEqual(paint(other));
});

test("a ticked row that opens still paints hover and focus across its pinned cell", async () => {
  const el = await table({
    selectable: true,
    selected: ["a"],
    rowClick: () => undefined,
    columns: [columns[0]!, { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" }],
  });
  el.style.setProperty("--wt-color-surface-lifted", "rgb(11, 33, 55)");
  const tick = el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-a"]')!;
  const row = tick.closest("tr")!;
  const pinned = row.querySelector('td[data-pinned="end"]')!;
  const resting = getComputedStyle(pinned).backgroundColor;
  onTestFinished(() => commands.parkPointer());
  await userEvent.hover(row);
  expect(getComputedStyle(pinned).backgroundColor).toBe("rgb(11, 33, 55)");
  await commands.parkPointer();
  expect(getComputedStyle(pinned).backgroundColor).toBe(resting);
  await userEvent.keyboard("{Shift}");
  row.querySelector<HTMLButtonElement>(".row-activate")!.focus();
  await vi.waitFor(() => expect(getComputedStyle(pinned).backgroundColor).toBe("rgb(11, 33, 55)"));
  expect(tick.checked).toBe(true);
});

test("tree mode nests children under parents in order", async () => {
  const el = await treeTable();
  const keys = [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) =>
    r.getAttribute("data-row-key"),
  );
  expect(keys).toEqual(["food", "break", "eggs", "drinks"]);
});

test("tree mode exposes the tree column's heading as the tree-heading part, which a flat table lacks", async () => {
  const style = document.createElement("style");
  style.textContent = "wt-data-table::part(tree-heading) { margin-inline-start: 30px; }";
  document.head.append(style);
  onTestFinished(() => style.remove());
  const tree = await treeTable({
    columns: [...treeColumns, { key: "n", label: "N", cell: () => "" }],
  });
  const parts = [...tree.shadowRoot!.querySelectorAll('thead [part~="tree-heading"]')];
  expect(parts).toHaveLength(1);
  expect(parts[0]!.querySelector('button[data-sort="name"]')).not.toBeNull();
  expect(getComputedStyle(parts[0]!).marginInlineStart).toBe("30px");
  const flat = await table();
  expect(flat.shadowRoot!.querySelector('[part~="tree-heading"]')).toBeNull();
});

test("tree branches paint the small muted chevron inside the existing touch target", async () => {
  const el = await treeTable();
  const toggle = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="food"] .tree-toggle')!;
  const arrow = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="food"] .tree-arrow');
  const icon = getComputedStyle(toggle.querySelector("wt-icon")!);
  expect(icon.width).toBe("12px");
  expect(icon.color).toBe("rgb(98, 99, 102)");
  expect(toggle.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  expect(arrow).toBeNull();
});

test("tree mode can start every branch collapsed and still lets each one expand", async () => {
  const el = await treeTable({ initiallyCollapsed: true });
  const keys = () =>
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("data-row-key"));
  expect(keys()).toEqual(["food", "drinks"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tbody tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(keys()).toEqual(["food", "break", "drinks"]);
});

test("tree mode sets treegrid semantics and aria-level", async () => {
  const el = await treeTable();
  expect(el.shadowRoot!.querySelector("table")!.getAttribute("role")).toBe("treegrid");
  const rowFor = (key: string) => el.shadowRoot!.querySelector(`tbody tr[data-row-key="${key}"]`)!;
  expect(rowFor("food").getAttribute("aria-level")).toBe("1");
  expect(rowFor("eggs").getAttribute("aria-level")).toBe("3");
  expect(rowFor("food").getAttribute("aria-expanded")).toBe("true");
  expect(rowFor("eggs").hasAttribute("aria-expanded")).toBe(false); // leaf
});

test("collapsing a branch hides its descendants and flips aria-expanded", async () => {
  const el = await treeTable();
  const toggle = el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tbody tr[data-row-key="break"] button.tree-toggle',
  )!;
  toggle.click();
  await el.updateComplete;
  const keys = [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) =>
    r.getAttribute("data-row-key"),
  );
  expect(keys).toEqual(["food", "break", "drinks"]); // eggs hidden
  expect(
    el.shadowRoot!.querySelector('tbody tr[data-row-key="break"]')!.getAttribute("aria-expanded"),
  ).toBe("false");
});

test("collapsing a node with grandchildren hides all descendants recursively", async () => {
  const el = await treeTable();
  const toggle = el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tbody tr[data-row-key="food"] button.tree-toggle',
  )!;
  toggle.click();
  await el.updateComplete;
  const keys = [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) =>
    r.getAttribute("data-row-key"),
  );
  expect(keys).toEqual(["food", "drinks"]); // break AND its child eggs both hidden
  expect(
    el.shadowRoot!.querySelector('tbody tr[data-row-key="food"]')!.getAttribute("aria-expanded"),
  ).toBe("false");
});

test("sorting orders siblings within their parent, not the whole list, in both directions", async () => {
  const rows: TreeRow[] = [
    { id: "food", parent: null, name: "Food" },
    { id: "z", parent: "food", name: "Zebra" },
    { id: "a", parent: "food", name: "Apple" },
    { id: "drinks", parent: null, name: "Drinks" },
  ];
  const el = await treeTable({ rows });
  const sortButton = el.shadowRoot!.querySelector<HTMLButtonElement>("th button.sort")!;
  const keys = () =>
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) => r.getAttribute("data-row-key"));

  sortButton.click();
  await el.updateComplete;
  expect(keys()).toEqual(["drinks", "food", "a", "z"]); // top level sorted; a,z sorted under food

  sortButton.click();
  await el.updateComplete;
  expect(keys()).toEqual(["food", "z", "a", "drinks"]); // top level reversed; z,a reversed under food
});

test("a row whose parent is absent renders at the top level", async () => {
  const el = await treeTable({ rows: [{ id: "eggs", parent: "missing", name: "Eggs" }] });
  const row = el.shadowRoot!.querySelector('tbody tr[data-row-key="eggs"]')!;
  expect(row.getAttribute("aria-level")).toBe("1");
});

test("tree mode and selection work together, and collapsing takes rows out of select-all", async () => {
  const el = await treeTable({ selectable: true, selected: [] });
  const boxKeys = () =>
    [...el.shadowRoot!.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")].map(
      (box) => box.dataset.test!.replace("select-", ""),
    );
  expect(boxKeys()).toEqual(["food", "break", "eggs", "drinks"]);

  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  // "eggs" is two levels down; its checkbox must report its own key, not its ancestor's.
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-eggs]")!.click();
  expect(seen.at(-1)).toEqual(["eggs"]);

  el.selected = [];
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tbody tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(boxKeys()).toEqual(["food", "drinks"]); // break and eggs are hidden, so are their boxes
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  expect([...seen.at(-1)!].sort()).toEqual(["drinks", "food"]);
});

test("labels the tree toggle Collapse when the branch is open and Expand when it is closed", async () => {
  const el = await treeTable();
  const toggle = () =>
    el.shadowRoot!.querySelector<HTMLButtonElement>(
      'tbody tr[data-row-key="food"] button.tree-toggle',
    )!;
  expect(toggle().getAttribute("aria-label")).toBe("Collapse");
  toggle().click();
  await el.updateComplete;
  expect(toggle().getAttribute("aria-label")).toBe("Expand");
});

test("names each tree toggle after its own row when a toggle label is given", async () => {
  const el = await treeTable({
    rowToggleLabel: (row: TreeRow, expanded: boolean) =>
      `${expanded ? "Hide" : "Show"} inside ${row.name}`,
  });
  const toggle = (key: string) =>
    el.shadowRoot!.querySelector<HTMLButtonElement>(
      `tbody tr[data-row-key="${key}"] button.tree-toggle`,
    )!;
  expect(toggle("food").getAttribute("aria-label")).toBe("Hide inside Food");
  expect(toggle("break").getAttribute("aria-label")).toBe("Hide inside Breakfast");
  toggle("break").click();
  await el.updateComplete;
  expect(toggle("break").getAttribute("aria-label")).toBe("Show inside Breakfast");
  expect(toggle("food").getAttribute("aria-label")).toBe("Hide inside Food");
});

test("seeds branches collapsed when the rows arrive after the flag", async () => {
  const el = await treeTable({ rows: [], initiallyCollapsed: true });
  el.rows = treeRows;
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("seeds branches collapsed when the parent lookup arrives after the rows", async () => {
  const el = await treeTable({ initiallyCollapsed: true, rowParent: undefined });
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  el.rowParent = (row: TreeRow) => row.parent;
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("seeds branches collapsed when the flag is turned on after the rows", async () => {
  const el = await treeTable();
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  el.initiallyCollapsed = true;
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("a branch the person expanded stays open when the rows are refreshed", async () => {
  const el = await treeTable({ initiallyCollapsed: true });
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tbody tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  el.rows = [...treeRows];
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
});

test("a smaller group sorts above a larger one among siblings, in both directions", async () => {
  const groupOf = new Map([
    ["zest", 0],
    ["apple", 1],
    ["bread", 1],
  ]);
  const rows: TreeRow[] = [
    { id: "food", parent: null, name: "Food" },
    { id: "apple", parent: "food", name: "Apple" },
    { id: "zest", parent: "food", name: "Zest" },
    { id: "bread", parent: "food", name: "Bread" },
  ];
  const el = await treeTable({ rows, rowGroup: (row: TreeRow) => groupOf.get(row.id) ?? 0 });
  const sort = el.shadowRoot!.querySelector<HTMLButtonElement>("th button.sort")!;
  sort.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "zest", "apple", "bread"]);
  sort.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "zest", "bread", "apple"]);
});

test("a row that keeps its children's order draws them as the rows list them under any sort, while other siblings sort", async () => {
  const rows: TreeRow[] = [
    { id: "food", parent: null, name: "Food" },
    { id: "zest", parent: "food", name: "Zest" },
    { id: "apple", parent: "food", name: "Apple" },
    { id: "drinks", parent: null, name: "Drinks" },
    { id: "tea", parent: "drinks", name: "Tea" },
    { id: "cola", parent: "drinks", name: "Cola" },
    { id: "rind", parent: "zest", name: "Rind" },
    { id: "peel", parent: "zest", name: "Peel" },
  ];
  const el = await treeTable({
    rows,
    sortKey: "name",
    rowKeepsChildOrder: (row: TreeRow) => row.id === "food",
  });
  expect(treeKeys(el)).toEqual(["drinks", "cola", "tea", "food", "zest", "peel", "rind", "apple"]);
  const [zest, apple, tea, cola] = [rows[1]!, rows[2]!, rows[4]!, rows[5]!];
  expect(el.sortedSiblings([apple, zest]).map(({ id }) => id)).toEqual(["zest", "apple"]);
  expect(el.sortedSiblings([tea, cola]).map(({ id }) => id)).toEqual(["cola", "tea"]);
  el.sortDirection = "descending";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "zest", "rind", "peel", "apple", "drinks", "tea", "cola"]);
});

test("a row that keeps its children's order ignores their groups, while other siblings still group", async () => {
  const groupOf = new Map([
    ["zest", 1],
    ["apple", 0],
    ["cola", 1],
    ["tea", 0],
  ]);
  const rows: TreeRow[] = [
    { id: "food", parent: null, name: "Food" },
    { id: "zest", parent: "food", name: "Zest" },
    { id: "apple", parent: "food", name: "Apple" },
    { id: "drinks", parent: null, name: "Drinks" },
    { id: "cola", parent: "drinks", name: "Cola" },
    { id: "tea", parent: "drinks", name: "Tea" },
  ];
  const el = await treeTable({
    rows,
    sortKey: "name",
    rowGroup: (row: TreeRow) => groupOf.get(row.id) ?? 0,
    rowKeepsChildOrder: (row: TreeRow) => row.id === "food",
  });
  expect(treeKeys(el)).toEqual(["drinks", "tea", "cola", "food", "zest", "apple"]);
  const [zest, apple, cola, tea] = [rows[1]!, rows[2]!, rows[4]!, rows[5]!];
  expect(el.sortedSiblings([apple, zest]).map(({ id }) => id)).toEqual(["zest", "apple"]);
  expect(el.sortedSiblings([cola, tea]).map(({ id }) => id)).toEqual(["tea", "cola"]);
});

test("groups order a flat table's rows even with no sort column", async () => {
  const el = await table({ rowGroup: (row: Row) => (row.id === "a" ? 0 : 1) });
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
});

test("an always-open branch draws no toggle, starts open under initiallyCollapsed, and cannot be closed", async () => {
  const el = await treeTable({
    initiallyCollapsed: true,
    rowCollapsible: (row: TreeRow) => row.id !== "food",
  });
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  const food = el.shadowRoot!.querySelector('tr[data-row-key="food"]')!;
  expect(food.querySelector("button.tree-toggle")).toBeNull();
  expect(food.querySelector(".tree-spacer")).not.toBeNull();
  expect(food.getAttribute("aria-expanded")).toBe("true");
  expect(el.isExpanded("food")).toBe(true);
  el.setExpanded("food", false);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  expect(el.isExpanded("food")).toBe(true);
});

test("a branch closed before it became always-open is drawn open, with no toggle", async () => {
  const el = await treeTable({ initiallyCollapsed: true });
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  el.rowCollapsible = (row: TreeRow) => row.id !== "food";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  const food = el.shadowRoot!.querySelector('tr[data-row-key="food"]')!;
  expect(food.querySelector("button.tree-toggle")).toBeNull();
  expect(food.getAttribute("aria-expanded")).toBe("true");
});

test("setExpanded opens and closes a branch, isExpanded says which, and neither reports a person's change", async () => {
  const el = await treeTable({ initiallyCollapsed: true });
  const changes = vi.fn();
  el.addEventListener("wt-expand-change", changes);
  expect(el.isExpanded("food")).toBe(false);
  el.setExpanded("food", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  expect(el.isExpanded("food")).toBe(true);
  el.setExpanded("food", false);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  expect(el.isExpanded("food")).toBe(false);
  expect(changes).not.toHaveBeenCalled();
});

test("a person's toggle reports the branch and whether it is now open, across shadow boundaries, and stops its click", async () => {
  const el = (await mountInShadowRoot(
    '<wt-data-table aria-label="Categories"></wt-data-table>',
  )) as WtDataTable<TreeRow>;
  Object.assign(el, {
    rows: treeRows,
    columns: treeColumns,
    rowKey: (row: TreeRow) => row.id,
    rowParent: (row: TreeRow) => row.parent,
  });
  await el.updateComplete;
  const seen: unknown[] = [];
  const record = (event: Event) => seen.push((event as CustomEvent).detail);
  const clicks = vi.fn();
  document.addEventListener("wt-expand-change", record);
  document.addEventListener("click", clicks);
  onTestFinished(() => {
    document.removeEventListener("wt-expand-change", record);
    document.removeEventListener("click", clicks);
  });
  const toggle = () =>
    el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="food"] button.tree-toggle')!;
  toggle().click();
  await el.updateComplete;
  toggle().click();
  await el.updateComplete;
  expect(seen).toEqual([
    { key: "food", expanded: false },
    { key: "food", expanded: true },
  ]);
  expect(clicks).not.toHaveBeenCalled();
});

test("sortedSiblings orders rows as the table draws siblings: by group, then by the sorted column", async () => {
  const el = await treeTable({
    sortKey: "name",
    sortDirection: "descending",
    rowGroup: (row: TreeRow) => (row.id === "drinks" ? 0 : 1),
  });
  const food = treeRows[0]!;
  const drinks = treeRows[3]!;
  expect(el.sortedSiblings([food, drinks]).map(({ id }) => id)).toEqual(["drinks", "food"]);
  el.rowGroup = undefined;
  expect(el.sortedSiblings([drinks, food]).map(({ id }) => id)).toEqual(["food", "drinks"]);
});

test("revealRow opens every closed branch above a row and scrolls the row into view", async () => {
  const el = await treeTable({ initiallyCollapsed: true });
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  await el.revealRow("eggs");
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
  expect(scrolled.mock.contexts[0]).toBe(el.shadowRoot!.querySelector('tr[data-row-key="eggs"]'));
});

test("revealRow of a key with no row opens nothing and scrolls nothing", async () => {
  const el = await treeTable({ initiallyCollapsed: true });
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  await el.revealRow("missing");
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  expect(scrolled).not.toHaveBeenCalled();
});

test("revealRow on a flat table opens nothing and scrolls the row into view", async () => {
  const el = await table();
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  await el.revealRow("a");
  expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
  expect(scrolled.mock.contexts[0]).toBe(el.shadowRoot!.querySelector('tr[data-row-key="a"]'));
});

test("revealRow of a row whose parent is not in the table scrolls it into view", async () => {
  const el = await treeTable({
    rows: [...treeRows, { id: "stray", parent: "gone", name: "Stray" }],
    initiallyCollapsed: true,
  });
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  await el.revealRow("stray");
  expect(treeKeys(el)).toEqual(["food", "drinks", "stray"]);
  expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
  expect(scrolled.mock.contexts[0]).toBe(el.shadowRoot!.querySelector('tr[data-row-key="stray"]'));
});

test("revealRow stops at parents that point at each other", async () => {
  const el = await treeTable({ rows: loopingRows });
  await expect(el.revealRow("x")).resolves.toBeUndefined();
});

test("a tree row with rowClick opens from its stretched activator, and its arrow still only toggles", async () => {
  const opened: string[] = [];
  const el = await treeTable({
    rowClick: (row: TreeRow) => opened.push(row.id),
    rowClickLabel: (row: TreeRow) => `Open ${row.name}`,
  });
  const activator = el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="eggs"] .row-activate',
  )!;
  expect(activator.getAttribute("aria-label")).toBe("Open Eggs");
  expect(activator.closest("tr")!.classList.contains("clickable")).toBe(true);
  activator.click();
  expect(opened).toEqual(["eggs"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(opened).toEqual(["eggs"]);
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("a toggling branch opens and closes from its row, says which it will do, and draws its arrow as a picture", async () => {
  const opened: string[] = [];
  const el = await treeTable({
    rowActivation: (row: TreeRow) => (row.id === "eggs" ? "click" : "toggle"),
    rowClick: (row: TreeRow) => opened.push(row.id),
    rowToggleLabel: (row: TreeRow, expanded: boolean) =>
      `${expanded ? "Close" : "Open"} ${row.name}`,
  });
  const activator = () =>
    el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="break"] .row-activate')!;
  const arrow = () => el.shadowRoot!.querySelector('tr[data-row-key="break"] .tree-arrow')!;
  expect(activator().getAttribute("aria-label")).toBe("Close Breakfast");
  expect(activator().getAttribute("aria-expanded")).toBe("true");
  expect(el.shadowRoot!.querySelector('tr[data-row-key="break"] button.tree-toggle')).toBeNull();
  expect(arrow().getAttribute("aria-hidden")).toBe("true");
  const icon = arrow().querySelector("wt-icon");
  expect(icon?.name).toBe("chevron-down");
  await icon!.updateComplete;
  expect(icon!.shadowRoot!.querySelector("path")).not.toBeNull();
  expect(getComputedStyle(icon!).rotate).toBe("0deg");
  activator().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  expect(activator().getAttribute("aria-label")).toBe("Open Breakfast");
  expect(activator().getAttribute("aria-expanded")).toBe("false");
  expect(getComputedStyle(icon!).rotate).toBe("-90deg");
  expect(opened).toEqual([]);
  // A toggling row with nothing under it has nothing to do, so it is not clickable.
  const drinks = el.shadowRoot!.querySelector('tr[data-row-key="drinks"]')!;
  expect(drinks.querySelector(".row-activate")).toBeNull();
  expect(drinks.classList.contains("clickable")).toBe(false);
});

test("a row whose activation is none draws no activator, even with rowClick set", async () => {
  const el = await treeTable({
    rowActivation: (row: TreeRow) => (row.id === "food" ? "none" : "click"),
    rowClick: (row: TreeRow) => row.id,
  });
  expect(el.shadowRoot!.querySelector('tr[data-row-key="food"] .row-activate')).toBeNull();
  expect(el.shadowRoot!.querySelector('tr[data-row-key="food"] button.tree-toggle')).not.toBeNull();
  expect(el.shadowRoot!.querySelector('tr[data-row-key="drinks"] .row-activate')).not.toBeNull();
});

test("Enter on a toggling row opens and closes it, and reports each change once", async () => {
  const el = await treeTable({ rowActivation: () => "toggle" });
  const seen: unknown[] = [];
  el.addEventListener("wt-expand-change", (event) => seen.push((event as CustomEvent).detail));
  const activator = () =>
    el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="food"] .row-activate')!;
  activator().focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  activator().focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  expect(seen).toEqual([
    { key: "food", expanded: false },
    { key: "food", expanded: true },
  ]);
});

test("a real click on a control inside a toggling row does not toggle it", async () => {
  const el = await treeTable({
    rowActivation: () => "toggle",
    columns: [
      ...treeColumns,
      {
        key: "action",
        label: "Actions",
        cell: (row: TreeRow) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ],
  });
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>('button[aria-label="Edit Food"]')!,
  );
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
});

test("a real click on a pinned cell's empty space toggles a toggling tree row once", async () => {
  const el = await treeTable({
    rowActivation: () => "toggle",
    columns: [
      ...treeColumns,
      {
        key: "action",
        label: "Actions",
        pinned: "end",
        cell: (row: TreeRow) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ],
  });
  const cell = el.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="food"] td[data-pinned="end"]',
  )!;
  const box = cell.getBoundingClientRect();
  await userEvent.click(cell, { position: { x: box.width - 2, y: 2 } });
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("a tree row passes its own activator as the opener, from the activator and from a pinned cell's empty space", async () => {
  const opened: [string, HTMLElement][] = [];
  const el = await treeTable({
    rowClick: (row: TreeRow, opener: HTMLElement) => opened.push([row.id, opener]),
    columns: [
      ...treeColumns,
      {
        key: "action",
        label: "Actions",
        pinned: "end",
        cell: (row: TreeRow) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ],
  });
  const activator = el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="eggs"] .row-activate',
  )!;
  const first = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="eggs"] td')!;
  const firstBox = first.getBoundingClientRect();
  const at = { x: firstBox.width - 2, y: 2 };
  expect(el.shadowRoot!.elementFromPoint(firstBox.x + at.x, firstBox.y + at.y)).toBe(activator);
  await userEvent.click(first, { position: at });
  const pinned = el.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="eggs"] td[data-pinned="end"]',
  )!;
  const box = pinned.getBoundingClientRect();
  expect(el.shadowRoot!.elementFromPoint(box.right - 2, box.y + 2)).toBe(pinned);
  await userEvent.click(pinned, { position: { x: box.width - 2, y: 2 } });
  expect(opened.map(([id, opener]) => [id, opener === activator])).toEqual([
    ["eggs", true],
    ["eggs", true],
  ]);
});

test("a spanning tree row that draws no activator passes its pinned cell as the opener, not markup of the activator's class nested in a cell", async () => {
  const opened: [string, HTMLElement][] = [];
  const el = await treeTable({
    rowClick: (row: TreeRow, opener: HTMLElement) => opened.push([row.id, opener]),
    rowSpansUnpinnedColumns: (row: TreeRow) => row.id === "eggs",
    columns: [
      {
        ...treeColumns[0]!,
        activatesRow: false,
        cell: (row: TreeRow) => html`${row.name}<span class="row-activate"></span>`,
      },
      { key: "note", label: "Note", cell: () => "" },
      { key: "action", label: "Actions", pinned: "end", cell: () => "" },
    ],
  });
  const row = el.shadowRoot!.querySelector('tr[data-row-key="eggs"]')!;
  expect(row.querySelector("button.row-activate")).toBeNull();
  expect(row.querySelector("span.row-activate")).not.toBeNull();
  const pinned = row.querySelector<HTMLElement>('td[data-pinned="end"]')!;
  await userEvent.click(pinned, { position: { x: 2, y: 2 } });
  expect(opened.map(([id, opener]) => [id, opener === pinned])).toEqual([["eggs", true]]);
});

/** A resize is reported after layout and before the next paint, and the table sets `narrow` a frame
 * after that, so it has taken a new width by the third frame. */
async function frames(): Promise<void> {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
}

test("a phone-width tree indents each level half as far, and no deeper than four levels", async () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const deep: TreeRow[] = ids.map((id, index) => ({
    id,
    parent: index === 0 ? null : ids[index - 1]!,
    name: id.toUpperCase(),
  }));
  const el = await treeTable({ rows: deep });
  host.style.setProperty("--wt-space-2", "8px");
  host.style.setProperty("--wt-space-4", "16px");
  const indent = (key: string) =>
    getComputedStyle(
      el.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .tree-cell`)!,
    ).paddingInlineStart;
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
  expect(["a", "b", "e", "f"].map(indent)).toEqual(["0px", "8px", "32px", "32px"]);
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  expect(["a", "b", "e", "f"].map(indent)).toEqual(["0px", "16px", "64px", "80px"]);
});

test("a phone-width tree's arrow slot is a cell padding narrower, and a toggle button keeps a whole tap target inside its own cell", async () => {
  const rows: TreeRow[] = [
    { id: "food", parent: null, name: "Food" },
    { id: "eggs", parent: "food", name: "Eggs" },
    { id: "yolk", parent: "eggs", name: "Yolk" },
    { id: "drinks", parent: null, name: "Drinks" },
    { id: "wine", parent: "drinks", name: "Wine" },
    { id: "tea", parent: null, name: "Tea" },
  ];
  // Food and Eggs draw a toggle button, Drinks only the arrow picture (its whole row toggles), Tea
  // a blank.
  const el = await treeTable({
    rows,
    rowActivation: (row) => (row.id === "drinks" ? "toggle" : "click"),
  });
  host.style.setProperty("--wt-tap-min", "52px");
  host.style.setProperty("--wt-space-2", "8px");
  host.style.setProperty("--wt-space-3", "12px");
  const slot = (key: string) => {
    const row = el.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!;
    return {
      cell: row.querySelector("td")!.getBoundingClientRect(),
      box: row.querySelector(".tree-toggle, .tree-arrow, .tree-spacer")!.getBoundingClientRect(),
    };
  };
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
  const [button, arrow, blank] = ["food", "drinks", "tea"].map(slot);
  expect(arrow!.box.width).toBe(40);
  expect(blank!.box.width).toBe(40);
  expect(button!.box.width).toBe(52);
  expect(button!.box.height).toBeGreaterThanOrEqual(52);
  expect(button!.box.left).toBeGreaterThanOrEqual(button!.cell.left);
  // Every row's name starts after the same 40 px slot, the button's included.
  expect(button!.box.right).toBe(blank!.box.right);
  expect(arrow!.box.right).toBe(blank!.box.right);
  // A level down, the button reaches back into its indent and stays inside its own cell.
  const nested = slot("eggs");
  expect(nested.box.width).toBe(52);
  expect(nested.box.height).toBeGreaterThanOrEqual(52);
  expect(nested.box.left).toBeGreaterThanOrEqual(nested.cell.left);
  expect(nested.box.right - button!.box.right).toBe(8);
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  const [wideButton, wideArrow, wideBlank] = ["food", "drinks", "tea"].map(slot);
  expect([wideButton!.box.width, wideArrow!.box.width, wideBlank!.box.width]).toEqual([52, 52, 52]);
  expect(wideButton!.box.left).toBe(wideBlank!.box.left);
});

test.each(["ltr", "rtl"])(
  "a phone-width tree draws a top-level toggle's keyboard focus ring inside the scrolling box (%s)",
  async (dir) => {
    const el = await treeTable();
    host.dir = dir;
    el.style.width = "360px";
    await frames();
    expect(el.hasAttribute("narrow")).toBe(true);
    const root = el.shadowRoot!;
    const toggle = root.querySelector<HTMLButtonElement>('tr[data-row-key="food"] .tree-toggle')!;
    toggle.focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(root.activeElement).not.toBe(toggle);
    await userEvent.keyboard("{Tab}");
    expect(root.activeElement).toBe(toggle);
    expect(toggle.matches(":focus-visible")).toBe(true);
    const style = getComputedStyle(toggle);
    expect(style.outlineStyle).toBe("solid");
    // An outline is drawn its offset away from the border box, and is its width thick.
    const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const box = toggle.getBoundingClientRect();
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const clip = scroll.getBoundingClientRect();
    const clipLeft = clip.left + scroll.clientLeft;
    const clipRight = clipLeft + scroll.clientWidth;
    // The precondition: the toggle touches the scrolling box's edge.
    expect(dir === "ltr" ? box.left : box.right).toBeCloseTo(
      dir === "ltr" ? clipLeft : clipRight,
      0,
    );
    expect(box.left - reach).toBeGreaterThanOrEqual(clipLeft);
    expect(box.right + reach).toBeLessThanOrEqual(clipRight);
  },
);

test("a row that joins its parent is indented as its parent is, at either width, and is still a level down", async () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const deep: TreeRow[] = ids.map((id, index) => ({
    id,
    parent: index === 0 ? null : ids[index - 1]!,
    name: id.toUpperCase(),
  }));
  const el = await treeTable({ rows: deep, rowJoinsParent: (row) => row.id === "f" });
  host.style.setProperty("--wt-space-2", "8px");
  host.style.setProperty("--wt-space-4", "16px");
  const indent = (key: string) =>
    getComputedStyle(
      el.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .tree-cell`)!,
    ).paddingInlineStart;
  el.style.width = "360px";
  await frames();
  expect(["d", "e", "f"].map(indent)).toEqual(["24px", "32px", "32px"]);
  el.style.width = "600px";
  await frames();
  expect(["d", "e", "f"].map(indent)).toEqual(["48px", "64px", "64px"]);
  const level = (key: string) =>
    el.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!.getAttribute("aria-level");
  expect([level("e"), level("f")]).toEqual(["5", "6"]);
});

test("a row that joins its parent sits on the band colour, pinned cell too, and still shows hover", async () => {
  type Joined = TreeRow & { joins?: boolean };
  const el = (await mount(
    '<wt-data-table aria-label="Products"></wt-data-table>',
  )) as WtDataTable<Joined>;
  Object.assign(el, {
    rows: [
      { id: "bun", parent: null, name: "Bun" },
      { id: "small", parent: "bun", name: "Small", joins: true },
    ] satisfies Joined[],
    columns: [
      { key: "name", label: "Name", cell: (row: Joined) => row.name },
      { key: "actions", label: "Actions", pinned: "end", cell: () => "⋮" },
    ] satisfies DataTableColumn<Joined>[],
    rowKey: (row: Joined) => row.id,
    rowParent: (row: Joined) => row.parent,
    rowJoinsParent: (row: Joined) => row.joins === true,
    rowClick: () => {},
  });
  await el.updateComplete;
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-surface-raised", "rgb(30, 40, 50)");
  host.style.setProperty("--wt-color-surface-lifted", "rgb(60, 70, 80)");
  const cells = (key: string) => [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(`tr[data-row-key="${key}"] td`),
  ];
  for (const cell of cells("small"))
    expect(getComputedStyle(cell).backgroundColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(cells("bun")[0]!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(cells("bun")[1]!).backgroundColor).toBe("rgb(7, 8, 9)");
  await userEvent.hover(cells("small")[0]!);
  onTestFinished(() => commands.parkPointer());
  for (const cell of cells("small"))
    expect(getComputedStyle(cell).backgroundColor).toBe("rgb(60, 70, 80)");
  el.rowClick = undefined;
  await el.updateComplete;
  await commands.parkPointer();
  await userEvent.hover(cells("small")[0]!);
  expect(el.shadowRoot!.querySelector('tr[data-row-key="small"]')!.matches(".clickable")).toBe(
    false,
  );
  for (const cell of cells("small"))
    expect(getComputedStyle(cell).backgroundColor).toBe("rgb(30, 40, 50)");
});

test("a branch's toggle button is exposed as a part, so a screen can style it", async () => {
  const el = await treeTable();
  const toggle = el.shadowRoot!.querySelector('tr[data-row-key="food"] button.tree-toggle')!;
  expect(toggle.part.contains("tree-toggle")).toBe(true);
});

test("a row's toggle carries the extra part names rowToggleParts gives it, after tree-toggle", async () => {
  const toggleParts = (el: WtDataTable<TreeRow>) =>
    ["food", "break"].map((key) =>
      el
        .shadowRoot!.querySelector(`tr[data-row-key="${key}"] button.tree-toggle`)!
        .getAttribute("part"),
    );
  expect(toggleParts(await treeTable())).toEqual(["tree-toggle", "tree-toggle"]);
  const named = await treeTable({
    rowToggleParts: (row) => (row.id === "food" ? "variant-toggle" : ""),
  });
  expect(toggleParts(named)).toEqual(["tree-toggle variant-toggle", "tree-toggle"]);
  expect(named.shadowRoot!.querySelector('tr[data-row-key="food"] .tree-toggle')!.tagName).toBe(
    "BUTTON",
  );
});

test("every cell of a row carries the part names rowCellParts gives that row, in a tree and a flat table", async () => {
  const cellParts = (el: WtDataTable<TreeRow> | WtDataTable<Row>, key: string) =>
    [...el.shadowRoot!.querySelectorAll(`tr[data-row-key="${key}"] td`)].map((cell) =>
      cell.getAttribute("part"),
    );
  const tree = await treeTable({
    rowCellParts: (row) => (row.parent === null ? "group-cell" : ""),
  });
  expect(cellParts(tree, "food").length).toBeGreaterThan(0);
  expect(new Set(cellParts(tree, "food"))).toEqual(new Set(["group-cell"]));
  expect(new Set(cellParts(tree, "break"))).toEqual(new Set([null]));
  cleanup();
  const flat = await table({
    rowKey: (row) => row.id,
    rowCellParts: (row) => (row.id === "a" ? "first second" : ""),
  });
  expect(new Set(cellParts(flat, "a"))).toEqual(new Set(["first second"]));
  expect(new Set(cellParts(flat, "b"))).toEqual(new Set([null]));
});

test("a selectable row's checkbox cell carries the part names rowCellParts gives that row", async () => {
  const selectCellPart = (el: WtDataTable<TreeRow> | WtDataTable<Row>, key: string) =>
    el.shadowRoot!.querySelector(`tr[data-row-key="${key}"] td.select`)!.getAttribute("part");
  const tree = await treeTable({
    selectable: true,
    rowCellParts: (row) => (row.parent === null ? "group-cell" : ""),
  });
  expect(selectCellPart(tree, "food")).toBe("group-cell");
  expect(selectCellPart(tree, "break")).toBeNull();
  cleanup();
  const flat = await table({
    selectable: true,
    rowKey: (row) => row.id,
    rowCellParts: (row) => (row.id === "a" ? "first second" : ""),
  });
  expect(selectCellPart(flat, "a")).toBe("first second");
  expect(selectCellPart(flat, "b")).toBeNull();
});

// The width compared is the scroll box's inside its border, which is what clientWidth reports here.
test("the phone indent starts at a 440px box, not at 441px, and a flat table never takes it", async () => {
  const el = await treeTable();
  host.style.setProperty("--wt-space-2", "8px");
  host.style.setProperty("--wt-space-4", "16px");
  const indent = () =>
    getComputedStyle(
      el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="break"] .tree-cell')!,
    ).paddingInlineStart;
  const box = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  el.style.width = "443px";
  await frames();
  expect(box.clientWidth).toBe(441);
  expect(indent()).toBe("16px");
  el.style.width = "442px";
  await frames();
  expect(box.clientWidth).toBe(440);
  expect(indent()).toBe("8px");
  cleanup();
  const flat = await table();
  flat.style.width = "360px";
  await frames();
  expect(flat.hasAttribute("narrow")).toBe(false);
});

test("a tree that becomes a flat table drops its phone indent", async () => {
  const el = await treeTable();
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
  el.rowParent = undefined;
  await el.updateComplete;
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
});

test("a tree stops watching its width while it is out of the page, and watches again when it returns", async () => {
  const el = await treeTable();
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  el.remove();
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  el.style.width = "360px";
  host.append(el);
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
});

test("a wide tree whose rows change while it is out of the page does not take the phone width", async () => {
  const el = await treeTable();
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  el.remove();
  el.rows = [...treeRows];
  await el.updateComplete;
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  host.append(el);
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
});

test("a narrow tree that becomes flat while out of the page drops `narrow` on return", async () => {
  const el = await treeTable();
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
  el.remove();
  el.rowParent = undefined;
  await el.updateComplete;
  host.append(el);
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
});

test("crossing the phone width into rows its layout makes taller reports no ResizeObserver loop, and the phone layout still applies", async () => {
  const style = document.createElement("style");
  style.textContent = "wt-data-table[narrow]::part(tall) { display: block; block-size: 200px; }";
  document.head.append(style);
  onTestFinished(() => style.remove());
  const el = await treeTable({
    columns: [
      { key: "name", label: "Name", cell: (r) => html`<span part="tall">${r.name}</span>` },
    ],
  });
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  addEventListener("error", record);
  onTestFinished(() => removeEventListener("error", record));
  el.style.width = "360px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(true);
  expect(errors).toEqual([]);
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  expect(errors).toEqual([]);
});

test("lines a toggling branch's name up with the text beside it", async () => {
  const el = await treeTable({
    rowActivation: () => "toggle",
    columns: [...treeColumns, { key: "id", label: "Key", cell: (r: TreeRow) => r.id }],
  });
  for (const row of el.shadowRoot!.querySelectorAll("tbody tr")) {
    const [name, key] = row.querySelectorAll("td");
    expect(
      Math.abs(textBox(name!.querySelector(".tree-cell")!).bottom - textBox(key!).bottom),
      row.getAttribute("data-row-key")!,
    ).toBeLessThanOrEqual(1);
  }
});

test("a tree without rowClick draws no activator on a row left to click", async () => {
  const el = await treeTable();
  expect(el.shadowRoot!.querySelector(".row-activate")).toBeNull();
  expect(el.shadowRoot!.querySelector("tr.clickable")).toBeNull();
});

test("a toggling row's activator stops its click once it has toggled", async () => {
  const el = await treeTable({ rowActivation: () => "toggle" });
  const clicks = vi.fn();
  el.addEventListener("click", clicks);
  el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="food"] .row-activate')!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  expect(clicks).not.toHaveBeenCalled();
});

test("a real click on a control inside a toggling tree row's pinned cell does not toggle it", async () => {
  const el = await treeTable({
    rowActivation: () => "toggle",
    columns: [
      ...treeColumns,
      {
        key: "action",
        label: "Actions",
        pinned: "end",
        cell: (row: TreeRow) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ],
  });
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>('button[aria-label="Edit Food"]')!,
  );
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
});

test.each([
  { position: "unpinned", pinned: undefined },
  { position: "pinned", pinned: "end" as const },
])(
  "a $position tree column can keep its blank space outside row activation",
  async ({ pinned }) => {
    const el = await treeTable({
      rowActivation: () => "toggle",
      columns: [
        ...treeColumns,
        {
          key: "action",
          label: "Actions",
          pinned,
          activatesRow: false,
          cell: (row: TreeRow) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
        },
      ],
    });
    const cell = el.shadowRoot!.querySelector<HTMLElement>(
      'tr[data-row-key="food"] td:last-child',
    )!;
    const box = cell.getBoundingClientRect();
    expect(el.shadowRoot!.elementFromPoint(box.x + 2, box.y + 2)).toBe(cell);
    await userEvent.click(cell, { position: { x: 2, y: 2 } });
    await el.updateComplete;
    expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  },
);

test("a filtered tree keeps a match's ancestor chain and marks it ancestor-only", async () => {
  const treeRows: TreeRow[] = [
    { id: "food", parent: null, name: "Food" },
    { id: "break", parent: "food", name: "Breakfast" },
    { id: "eggs", parent: "break", name: "Eggs" },
  ];
  const seen: Record<string, boolean> = {};
  const el = (await mount(
    '<wt-data-table aria-label="Cats"></wt-data-table>',
  )) as WtDataTable<TreeRow>;
  Object.assign(el, {
    rows: treeRows,
    rowKey: (r: TreeRow) => r.id,
    rowParent: (r: TreeRow) => r.parent,
    initiallyCollapsed: true,
    searchable: true,
    columns: [
      {
        key: "name",
        label: "Name",
        searchValue: (r: TreeRow) => r.name,
        cell: (r: TreeRow, ctx: { ancestorOnly: boolean }) => {
          seen[r.id] = ctx.ancestorOnly;
          return r.name;
        },
      },
    ],
  });
  await el.updateComplete;
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "eggs";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  // Eggs matches; Food and Breakfast are kept only to hold Eggs' place.
  expect(Object.keys(seen).sort()).toEqual(["break", "eggs", "food"]);
  expect(seen.eggs).toBe(false);
  expect(seen.food).toBe(true);
  expect(seen.break).toBe(true);
  // Search controls visibility while these otherwise-collapsed ancestors hold a match's place. Do
  // not offer a collapse button whose clicks cannot hide the required matching descendant.
  expect(el.shadowRoot!.querySelector('tr[data-row-key="food"] button.tree-toggle')).toBeNull();
  expect(el.shadowRoot!.querySelector('tr[data-row-key="break"] button.tree-toggle')).toBeNull();
});

test("a search in a tree keeps a match's ancestors and drops everything else", async () => {
  const el = await treeTable({
    rows: [...treeRows, { id: "cola", parent: "drinks", name: "Cola" }],
    searchable: true,
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "eggs";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs"]);
});

type MenuNode = { id: string; parent: string | null; name: string };
const nodes: MenuNode[] = [
  { id: "drinks", parent: null, name: "Drinks" },
  { id: "virgin", parent: "drinks", name: "Virgin Mary" },
  { id: "gin", parent: "drinks", name: "Gin" },
  { id: "food", parent: null, name: "Food" },
  { id: "ginger-cake", parent: "food", name: "Ginger Cake" },
  { id: "spirits", parent: null, name: "Spirits" },
  { id: "gin-and-tonic", parent: "spirits", name: "Gin & Tonic" },
];
async function menuTree(props: Partial<WtDataTable<MenuNode>> = {}) {
  const el = (await mount(
    '<wt-data-table aria-label="Menu"></wt-data-table>',
  )) as WtDataTable<MenuNode>;
  Object.assign(el, {
    rows: nodes,
    rowKey: (r: MenuNode) => r.id,
    rowParent: (r: MenuNode) => r.parent,
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (r: MenuNode) => r.name,
        searchValue: (r: MenuNode) => r.name,
        sortValue: (r: MenuNode) => r.name,
      },
    ],
    sortKey: "name",
    sortDirection: "ascending",
    searchTerm: "gin",
    ...props,
  });
  await el.updateComplete;
  return el;
}
const menuKeys = (el: WtDataTable<MenuNode>) =>
  [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("data-row-key"));

test("in a tree, the closest matches come first under each parent", async () => {
  const el = await menuTree();
  // Drinks holds a whole-word Gin; Spirits a whole-word Gin at position 0 of a longer name; Food
  // only a word that starts with gin. Under Drinks, Gin comes before Virgin Mary.
  expect(menuKeys(el)).toEqual([
    "drinks",
    "gin",
    "virgin",
    "spirits",
    "gin-and-tonic",
    "food",
    "ginger-cake",
  ]);
  el.sortDirection = "descending";
  await el.updateComplete;
  expect(menuKeys(el)).toEqual([
    "drinks",
    "gin",
    "virgin",
    "spirits",
    "gin-and-tonic",
    "food",
    "ginger-cake",
  ]);
});

test("in a tree, a parent that keeps its children's order keeps it during a search", async () => {
  const el = await menuTree({ rowKeepsChildOrder: (r: MenuNode) => r.id === "drinks" });
  expect(menuKeys(el)).toEqual([
    "drinks",
    "virgin",
    "gin",
    "spirits",
    "gin-and-tonic",
    "food",
    "ginger-cake",
  ]);
});

test("in a tree, a parent that matches sorts by its own closeness, not its children's", async () => {
  const el = await menuTree({
    rows: [
      { id: "virgin", parent: null, name: "Virgin" },
      { id: "gin", parent: "virgin", name: "Gin" },
      { id: "ginger", parent: null, name: "Ginger" },
    ],
  });
  expect(menuKeys(el)).toEqual(["ginger", "virgin", "gin"]);
});

test("in a tree, a parent that does not match takes its closest child's place, whichever comes first", async () => {
  const el = await menuTree({
    rows: [
      { id: "mixers", parent: null, name: "Mixers" },
      { id: "gin", parent: "mixers", name: "Gin" },
      { id: "virgin", parent: "mixers", name: "Virgin" },
      { id: "juices", parent: null, name: "Juices" },
      { id: "ginger", parent: "juices", name: "Ginger beer" },
    ],
  });
  expect(menuKeys(el)).toEqual(["mixers", "gin", "virgin", "juices", "ginger"]);
});

test("a tree search stops at a parent that is missing or that points back down", async () => {
  const el = await menuTree({
    rows: [
      { id: "eggs", parent: "gone", name: "Gin eggs" },
      { id: "x", parent: "y", name: "Gin" },
      { id: "y", parent: "x", name: "Why" },
    ],
  });
  expect(menuKeys(el)).toEqual(["eggs"]);
});

test("sortedSiblings gives the order a tree draws siblings in, during a search and without one", async () => {
  const spirits: MenuNode[] = [
    { id: "s", parent: null, name: "Spirits" },
    { id: "vg", parent: "s", name: "Virgin" },
    { id: "gin", parent: "s", name: "Gin" },
  ];
  const el = await menuTree({ rows: spirits, sortDirection: "descending" });
  const children = (order: MenuNode[]) => order.map(({ id }) => id);
  expect(menuKeys(el)).toEqual(["s", "gin", "vg"]);
  expect(children(el.sortedSiblings([spirits[1]!, spirits[2]!]))).toEqual(["gin", "vg"]);
  el.searchTerm = "";
  await el.updateComplete;
  expect(menuKeys(el)).toEqual(["s", "vg", "gin"]);
  expect(children(el.sortedSiblings([spirits[2]!, spirits[1]!]))).toEqual(["vg", "gin"]);
});

test("a search of only punctuation empties a tree", async () => {
  const el = await menuTree({ searchTerm: "&" });
  expect(menuKeys(el)).toEqual([]);
});

// Each of these two rows names the other as its parent, so walking up the chain from either one
// never reaches a top-level row.
const loopingRows: TreeRow[] = [
  { id: "x", parent: "y", name: "Ex" },
  { id: "y", parent: "x", name: "Why" },
];

test("rows whose parents point at each other leave the table empty instead of circling", async () => {
  const el = await treeTable({ rows: loopingRows });
  expect(el.shadowRoot!.querySelector("table")).not.toBeNull();
  expect(treeKeys(el)).toEqual([]);
});

test("the select-all box is not ticked when nothing is on screen to select", async () => {
  const el = await treeTable({ rows: loopingRows, selectable: true });
  const all = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  expect(all.checked).toBe(false);
  expect(all.indeterminate).toBe(false);
});

test("a tree keys its rows by position when the consumer supplies no row key", async () => {
  const el = (await mount(
    '<wt-data-table aria-label="Categories"></wt-data-table>',
  )) as WtDataTable<TreeRow>;
  Object.assign(el, {
    rows: [
      { id: "ignored-top", parent: null, name: "Food" },
      { id: "ignored-child", parent: "0", name: "Breakfast" },
    ],
    columns: treeColumns,
    rowParent: (row: TreeRow) => row.parent,
  });
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["0", "1"]);
  expect(el.shadowRoot!.querySelector('tr[data-row-key="1"]')!.getAttribute("aria-level")).toBe(
    "2",
  );
});

const twoColumnTree: DataTableColumn<TreeRow>[] = [
  { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
  { key: "code", label: "Code", cell: (row) => row.id, align: "end" },
];

test("only a tree row's first cell carries the indentation and the toggle", async () => {
  const el = await treeTable({ columns: twoColumnTree });
  const [first, second] = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="food"] td'),
  ];
  expect(first!.querySelector(".tree-cell")).not.toBeNull();
  expect(first!.querySelector("button.tree-toggle")).not.toBeNull();
  expect(second!.querySelector(".tree-cell")).toBeNull();
  expect(second!.textContent!.trim()).toBe("food");
});

test("a tree aligns an end-aligned column to the end and the rest to the start", async () => {
  const el = await treeTable({ columns: twoColumnTree });
  const [first, second] = [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="food"] td'),
  ];
  expect(first!.getAttribute("data-align")).toBe("start");
  expect(second!.getAttribute("data-align")).toBe("end");
  expect(getComputedStyle(first!).textAlign).toBe("start");
  expect(getComputedStyle(second!).textAlign).toBe("end");
});

test("each level of a tree is indented one step further than the level above it", async () => {
  const el = await treeTable();
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  host.style.setProperty("--wt-space-4", "16px");
  const indent = (key: string) =>
    getComputedStyle(
      el.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .tree-cell`)!,
    ).paddingInlineStart;
  expect(indent("food")).toBe("0px");
  expect(indent("break")).toBe("16px");
  expect(indent("eggs")).toBe("32px");
});

test("the tree toggle points down while a branch is open and right once it is closed", async () => {
  const el = await treeTable();
  const toggle = () =>
    el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="food"] button.tree-toggle')!;
  const icon = toggle().querySelector("wt-icon");
  expect(icon?.name).toBe("chevron-down");
  expect(getComputedStyle(icon!).rotate).toBe("0deg");
  toggle().click();
  await el.updateComplete;
  expect(getComputedStyle(icon!).rotate).toBe("-90deg");
});

test("an always-open tree can draw its hierarchy without empty arrow spaces", async () => {
  const el = await treeTable({ rowCollapsible: () => false, initiallyCollapsed: true });
  el.setAttribute("hide-tree-spacer", "");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  expect(el.shadowRoot!.querySelectorAll(".tree-spacer, .tree-toggle")).toHaveLength(0);
  const nameInset = (key: string) => {
    const cell = el.shadowRoot!.querySelector(`[data-row-key="${key}"] .tree-cell`)!;
    return parseFloat(getComputedStyle(cell).paddingInlineStart);
  };
  expect(nameInset("food")).toBe(0);
  expect(nameInset("break")).toBeGreaterThan(0);
  expect(nameInset("eggs")).toBe(2 * nameInset("break"));
});

test("a row with no children keeps a spacer as wide as a toggle, so the labels line up", async () => {
  const el = await treeTable();
  el.style.width = "600px";
  await frames();
  expect(el.hasAttribute("narrow")).toBe(false);
  host.style.setProperty("--wt-tap-min", "44px");
  const spacer = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="eggs"] .tree-spacer');
  expect(spacer).not.toBeNull();
  expect(spacer!.getBoundingClientRect().width).toBe(44);
});

test("a tree names its scrollable region from the host label", async () => {
  const el = await treeTable();
  expect(el.shadowRoot!.querySelector("[role=region]")!.getAttribute("aria-label")).toBe(
    "Categories",
  );
});

test("the selection cell is a grid cell in a tree and carries no role in a plain table", async () => {
  const flat = await table({ selectable: true });
  expect(flat.shadowRoot!.querySelector("td.select")!.hasAttribute("role")).toBe(false);
  const tree = await treeTable({ selectable: true });
  expect(tree.shadowRoot!.querySelector("td.select")!.getAttribute("role")).toBe("gridcell");
});

type Drink = { id: string; name: string; category: string };
const drinks: Drink[] = [
  { id: "virgin", name: "Virgin Mary", category: "Mocktails" },
  { id: "ginger", name: "Ginger Ale", category: "Mixers" },
  { id: "tonic-gin", name: "Tonic Gin", category: "Cocktails" },
  { id: "gt", name: "Gin & Tónic", category: "Cocktails" },
  { id: "gin", name: "Gin", category: "Spirits" },
];
async function drinksTable(props: Partial<WtDataTable<Drink>> = {}) {
  const el = (await mount(
    '<wt-data-table aria-label="Drinks"></wt-data-table>',
  )) as WtDataTable<Drink>;
  Object.assign(el, {
    rows: drinks,
    rowKey: (r: Drink) => r.id,
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (r: Drink) => r.name,
        sortValue: (r: Drink) => r.name,
        searchValue: (r: Drink) => r.name,
      },
      {
        key: "category",
        label: "Category",
        cell: (r: Drink) => r.category,
        searchValue: (r: Drink) => r.category,
      },
    ],
    sortKey: "name",
    sortDirection: "ascending",
    ...props,
  });
  await el.updateComplete;
  return el;
}
const keys = (el: WtDataTable<Drink>) =>
  [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("data-row-key"));

test("a search lists the closest matches first, ahead of the column sort", async () => {
  const el = await drinksTable({ searchTerm: "gin" });
  expect(keys(el)).toEqual(["gin", "gt", "tonic-gin", "ginger", "virgin"]);
  el.searchTerm = "";
  await el.updateComplete;
  expect(keys(el)).toEqual(["gin", "gt", "ginger", "tonic-gin", "virgin"]);
});

test("a search ranks a table with no sort column", async () => {
  const el = await drinksTable({ searchTerm: "gin", sortKey: "" });
  expect(keys(el)).toEqual(["gin", "gt", "tonic-gin", "ginger", "virgin"]);
});

test("a row group still comes before the closest match", async () => {
  const el = await drinksTable({
    searchTerm: "gin",
    rowGroup: (r: Drink) => (r.id === "virgin" ? 0 : 1),
  });
  expect(keys(el)).toEqual(["virgin", "gin", "gt", "tonic-gin", "ginger"]);
});

test("a search finds every word in any order, across columns, ignoring accents", async () => {
  // Both are Cocktails; "cocktails" is whole in each one's second part, so the shorter row wins.
  const el = await drinksTable({ searchTerm: "tonic cocktails" });
  expect(keys(el)).toEqual(["tonic-gin", "gt"]);
  el.searchTerm = "tonic mixers";
  await el.updateComplete;
  expect(keys(el)).toEqual([]);
  el.searchTerm = "COCKTAILS tonic gin";
  await el.updateComplete;
  expect(keys(el)).toEqual(["gt", "tonic-gin"]);
});

test("a word followed by a space must be a whole word", async () => {
  const el = await drinksTable({ searchTerm: "gin " });
  expect(keys(el)).toEqual(["gin", "gt", "tonic-gin"]);
});

test("a column with only a sort value is not searched", async () => {
  const el = await drinksTable({
    searchTerm: "spirits",
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (r: Drink) => r.name,
        sortValue: (r: Drink) => r.name,
        searchValue: (r: Drink) => r.name,
      },
      {
        key: "category",
        label: "Category",
        cell: (r: Drink) => r.category,
        sortValue: (r: Drink) => r.category,
      },
    ],
  });
  expect(keys(el)).toEqual([]);
});

test("a search reads the columns given now, not the ones it was first given", async () => {
  const el = await drinksTable({ searchTerm: "spirits" });
  expect(keys(el)).toEqual(["gin"]);
  el.columns = el.columns.slice(0, 1);
  await el.updateComplete;
  expect(keys(el)).toEqual([]);
});

test("a search reads a row again when the rows are given again", async () => {
  const rum = { id: "rum", name: "Gin", category: "Spirits" };
  const el = await drinksTable({ rows: [rum], searchTerm: "rum" });
  expect(keys(el)).toEqual([]);
  rum.name = "Rum";
  el.rows = [rum];
  await el.updateComplete;
  expect(keys(el)).toEqual(["rum"]);
});

test("a search of only punctuation shows no rows", async () => {
  const el = await drinksTable({ searchTerm: "&" });
  expect(keys(el)).toEqual([]);
});

test("the search box ranks too, and keeps a trailing space", async () => {
  const el = await drinksTable({ searchable: true });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "gin ";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(keys(el)).toEqual(["gin", "gt", "tonic-gin"]);
});

test("a heading clicked during a search applies once the search is cleared", async () => {
  const el = await drinksTable({ searchTerm: "gin" });
  el.shadowRoot!.querySelector<HTMLButtonElement>('button.sort[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(el.sortDirection).toBe("descending");
  expect(keys(el)).toEqual(["gin", "gt", "tonic-gin", "ginger", "virgin"]);
  el.searchTerm = "";
  await el.updateComplete;
  expect(keys(el)).toEqual(["virgin", "tonic-gin", "ginger", "gt", "gin"]);
});

test("during a search, rows whose closeness ties follow the column sort, and a heading click flips them", async () => {
  const el = await drinksTable({
    rows: [
      ...drinks,
      { id: "sour", name: "Gin Sour", category: "Cocktails" },
      { id: "fizz", name: "Gin Fizz", category: "Cocktails" },
    ],
    searchTerm: "gin",
  });
  expect(keys(el)).toEqual(["gin", "fizz", "sour", "gt", "tonic-gin", "ginger", "virgin"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('button.sort[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(keys(el)).toEqual(["gin", "sour", "fizz", "gt", "tonic-gin", "ginger", "virgin"]);
});

test("sortedSiblings gives a flat table's drawn order during a search", async () => {
  const el = await drinksTable({ searchTerm: "gin" });
  expect(el.sortedSiblings(drinks).map(({ id }) => id)).toEqual(keys(el));
  expect(keys(el)).toEqual(["gin", "gt", "tonic-gin", "ginger", "virgin"]);
});

function filteredDrinkColumns(value: (row: Drink) => string): DataTableColumn<Drink>[] {
  return [
    {
      key: "name",
      label: "Name",
      cell: (r) => r.name,
      sortValue: (r) => r.name,
      searchValue: (r) => r.name,
    },
    {
      key: "category",
      label: "Category",
      cell: (r) => r.category,
      searchValue: (r) => r.category,
      filter: {
        label: "Category",
        allLabel: "Any category",
        multiple: true,
        value,
        options: ["Cocktails", "Mixers", "Mocktails", "Spirits"].map((name) => ({
          value: name,
          label: name,
        })),
      },
    },
  ];
}

test("sortedSiblings does not repeat the search while nothing it reads has changed", async () => {
  const value = vi.fn((r: Drink) => r.category);
  const el = await drinksTable({ searchTerm: "gin", columns: filteredDrinkColumns(value) });
  el.chooseFilter("category", ["Cocktails", "Mixers", "Mocktails", "Spirits"]);
  await el.updateComplete;
  value.mockClear();
  const order = ["gin", "gt", "tonic-gin", "ginger", "virgin"];
  expect(el.sortedSiblings(drinks).map(({ id }) => id)).toEqual(order);
  expect(el.sortedSiblings(drinks).map(({ id }) => id)).toEqual(order);
  expect(value).not.toHaveBeenCalled();
});

test("sortedSiblings reads a new search, rows, columns or filter at once, before the table redraws", async () => {
  const el = await drinksTable({
    searchTerm: "gin",
    columns: filteredDrinkColumns((r) => r.category),
  });
  const order = (rows: readonly Drink[]) => el.sortedSiblings(rows).map(({ id }) => id);
  expect(order(drinks)).toEqual(["gin", "gt", "tonic-gin", "ginger", "virgin"]);
  el.searchTerm = "tonic";
  expect(order(drinks)).toEqual(["tonic-gin", "gt", "gin", "ginger", "virgin"]);
  const tonic = { id: "tonic", name: "Tonic", category: "Mixers" };
  el.rows = [...drinks, tonic];
  expect(order([...drinks, tonic])).toEqual([
    "tonic",
    "tonic-gin",
    "gt",
    "gin",
    "ginger",
    "virgin",
  ]);
  el.searchTerm = "mixers";
  expect(order(drinks)).toEqual(["ginger", "gin", "gt", "tonic-gin", "virgin"]);
  el.columns = el.columns.slice(0, 1);
  expect(order(drinks)).toEqual(["gin", "gt", "ginger", "tonic-gin", "virgin"]);
  el.columns = filteredDrinkColumns((r) => r.category);
  el.searchTerm = "gin";
  expect(order(drinks)).toEqual(["gin", "gt", "tonic-gin", "ginger", "virgin"]);
  el.chooseFilter("category", ["Cocktails"]);
  expect(order(drinks)).toEqual(["gt", "tonic-gin", "gin", "ginger", "virgin"]);
});

test("in a tree, sortedSiblings does not walk the tree again while nothing has changed", async () => {
  const parentOf = vi.fn((r: MenuNode) => r.parent);
  const el = await menuTree({ rowParent: parentOf });
  const children = [nodes[1]!, nodes[2]!];
  parentOf.mockClear();
  expect(el.sortedSiblings(children).map(({ id }) => id)).toEqual(["gin", "virgin"]);
  expect(el.sortedSiblings(children).map(({ id }) => id)).toEqual(["gin", "virgin"]);
  // Once per call, to find the siblings' parent.
  expect(parentOf).toHaveBeenCalledTimes(2);
  el.searchTerm = "virgin";
  expect(el.sortedSiblings(children).map(({ id }) => id)).toEqual(["virgin", "gin"]);
});

test("in a tree, sortedSiblings and shownKeys read a new parent lookup or row key at once", async () => {
  const el = await menuTree();
  const food = nodes[3]!;
  const spirits = nodes[5]!;
  const order = () => el.sortedSiblings([food, spirits]).map(({ id }) => id);
  expect(order()).toEqual(["spirits", "food"]);
  el.rowKey = (r: MenuNode) => `${r.id}!`;
  expect(order()).toEqual(["food", "spirits"]);
  el.rowKey = (r: MenuNode) => r.id;
  expect(order()).toEqual(["spirits", "food"]);
  el.rowParent = () => null;
  expect(order()).toEqual(["food", "spirits"]);
  el.rows = [
    { id: "bar", parent: null, name: "Bar" },
    { id: "gin", parent: "bar", name: "Gin" },
  ];
  expect(el.shownKeys()).toEqual(["gin"]);
  el.rowParent = (r: MenuNode) => r.parent;
  expect(el.shownKeys()).toEqual(["bar", "gin"]);
});

test("a filter that reads something outside the table is asked again when the table redraws", async () => {
  const moved = new Set<string>();
  const el = await drinksTable({
    searchTerm: "gin",
    columns: filteredDrinkColumns((r) => (moved.has(r.id) ? "Mixers" : r.category)),
  });
  el.chooseFilter("category", ["Spirits"]);
  await el.updateComplete;
  expect(keys(el)).toEqual(["gin"]);
  moved.add("gin");
  el.requestUpdate();
  await el.updateComplete;
  expect(keys(el)).toEqual([]);
});

test("searchable renders a search box that narrows rows", async () => {
  const el = await table({
    searchable: true,
    searchLabel: "Search users",
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (r: Row) => r.name,
        sortValue: (r: Row) => r.name,
        searchValue: (r: Row) => r.name,
      },
      { key: "count", label: "Count", cell: (r: Row) => r.count },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  expect(input.getAttribute("aria-label")).toBe("Search users");
  input.value = "ad";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10"]);
  expect(el.shadowRoot!.querySelector(".table-filters")).toBeNull();
});

test("the search box shows its label as the placeholder unless a placeholder is given", async () => {
  const el = await table({ searchable: true, searchLabel: "Search products" });
  const input = tableSearchInput(el.shadowRoot!);
  expect(input.placeholder).toBe("Search products");
  el.searchPlaceholder = "Name or code";
  await el.updateComplete;
  expect(input.placeholder).toBe("Name or code");
});

test("no toolbar is rendered when there is neither a search box nor a filter", async () => {
  const el = await table();
  expect(el.shadowRoot!.querySelector(".table-toolbar")).toBeNull();
});

test("noMatchesMessage shows when a search excludes every row", async () => {
  const el = await table({
    searchable: true,
    noMatchesMessage: "Nothing matches",
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "zzz";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".message")!.textContent).toBe("Nothing matches");
  // The toolbar must survive the no-match branch, or the search box vanishes the moment a term
  // clears every row and the person cannot edit or clear it.
  expect(el.shadowRoot!.querySelector(".table-toolbar")).not.toBeNull();
});

test("search does not match a column that exposes only a sortValue", async () => {
  const el = await table({
    searchable: true,
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
      { key: "count", label: "Count", cell: (r: Row) => r.count, sortValue: (r: Row) => r.count },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "10";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual([]);
  input.value = "ada";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10"]);
});

test("labels the search box 'Search' when the consumer names none", async () => {
  const el = await table({ searchable: true });
  const input = tableSearchInput(el.shadowRoot!);
  expect(input.getAttribute("aria-label")).toBe("Search");
  expect(input.placeholder).toBe("Search");
});

test("says 'Nothing matches your search or filters.' when a search clears the table and the consumer named no message", async () => {
  const el = await table({
    searchable: true,
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "zzz";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".message")!.textContent).toContain(
    "Nothing matches your search or filters.",
  );
});

test("a search term matches with its surrounding spaces trimmed and its case ignored", async () => {
  const el = await table({
    searchable: true,
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "  ADA  ";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada"]);
});

// A row's search text is its columns' text joined by single spaces. A column that supplies none
// contributes an empty slot, so its neighbours' text ends up two spaces apart — which is what the
// term below matches, and what an invented placeholder in that slot would break.
test("a column with no text of its own adds nothing to a row's search text", async () => {
  const el = await table({
    searchable: true,
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
      { key: "note", label: "Note", cell: () => "" },
      {
        key: "count",
        label: "Count",
        cell: (r: Row) => r.count,
        searchValue: (r: Row) => String(r.count),
      },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "ada  10";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10"]);
});

test("a column whose sortable value is missing adds nothing to a row's search text", async () => {
  const el = await table({
    searchable: true,
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
      { key: "note", label: "Note", cell: () => "", sortValue: () => null },
      {
        key: "count",
        label: "Count",
        cell: (r: Row) => r.count,
        searchValue: (r: Row) => String(r.count),
      },
    ],
  });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "ada  10";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10"]);
});

type RowS = { id: string; name: string; status: string };
// Active rows carry "Active" in their name so a narrowed set can be asserted on visible text while
// the filter still matches the lowercase status value the dropdown option carries.
const rowsS: RowS[] = [
  { id: "1", name: "Ada Active", status: "active" },
  { id: "2", name: "Bea Inactive", status: "off" },
];
const withStatus: DataTableColumn<RowS>[] = [
  { key: "name", label: "Name", cell: (r: RowS) => r.name, searchValue: (r: RowS) => r.name },
  {
    key: "status",
    label: "Status",
    cell: (r: RowS) => r.status,
    filter: {
      label: "Filter by status",
      allLabel: "Any status",
      value: (r: RowS) => r.status,
      options: [
        { value: "active", label: "Active" },
        { value: "off", label: "Inactive" },
      ],
    },
  },
];
function rowKeysS(el: WtDataTable<RowS>): (string | null)[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) =>
    r.getAttribute("data-row-key"),
  );
}
function rowTextS(el: WtDataTable<RowS>): string[] {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) => r.textContent!.trim());
}
async function tableS(props: Partial<WtDataTable<RowS>> = {}): Promise<WtDataTable<RowS>> {
  const el = (await mount(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<RowS>;
  Object.assign(el, { rows: rowsS, rowKey: (r: RowS) => r.id, ...props });
  await el.updateComplete;
  return el;
}

test("with a filter column, typing a search that matches nothing, and then one that matches, keeps focus in the search box", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  const root = el.shadowRoot!;
  const input = tableSearchInput(root);
  input.focus();
  await userEvent.keyboard("zzz");
  await el.updateComplete;
  expect(root.querySelector(".empty")).not.toBeNull();
  expect(root.activeElement?.shadowRoot?.activeElement).toBe(input);
  await userEvent.keyboard("{Backspace}{Backspace}{Backspace}ada");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(root.activeElement?.shadowRoot?.activeElement).toBe(input);
});

test("an empty source table keeps Search and its initial filter above the empty message", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    rows: [],
    searchable: true,
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
    emptyMessage: "No users yet",
  });
  expect(el.shadowRoot!.querySelector(".table-toolbar .table-search")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".filters-trigger")?.getAttribute("aria-label")).toBe(
    "Filters 1",
  );
  expect(el.shadowRoot!.querySelector(".empty")!.textContent).toContain("No users yet");
});

test("a table keeps its open Filters panel after its last row leaves", async () => {
  const el = await tableS({ columns: withStatus });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  trigger.click();
  await el.updateComplete;
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  el.rows = [];
  await el.updateComplete;
  expect(root.querySelector(".filters-trigger")).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(root.querySelector(".filters-panel")?.matches(":popover-open")).toBe(true);
  trigger.click();
  await el.updateComplete;
  el.rows = rowsS;
  await el.updateComplete;
  expect(root.querySelector(".filters-panel")?.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

test("a filter on its initial choice counts in the panel badge and can be cleared", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
  });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  expect(trigger.querySelector("wt-count-badge")?.shadowRoot?.textContent).toBe("1");
  expect(rowKeysS(el)).toEqual(["1"]);
  trigger.click();
  await el.updateComplete;
  expect(root.querySelector(".filters-panel")!.matches(":popover-open")).toBe(true);
  expect(root.querySelector(".filters-panel h2")!.textContent).toBe("Filters");
  await clickFilterRow(root.querySelector<WtCombobox>('[data-filter="status"]')!, "Any status");
  await el.updateComplete;
  expect(trigger.querySelector("wt-count-badge")).toBeNull();
  expect(rowKeysS(el)).toEqual(["1", "2"]);
});

test("opens a standalone slotted filter when no rows are shown", async () => {
  const el = await tableS({ rows: [] });
  const control = document.createElement("button");
  control.slot = "filters-start";
  control.textContent = "Show archived";
  el.append(control);
  el.requestUpdate();
  await el.updateComplete;
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger");
  expect(trigger).not.toBeNull();
  trigger!.click();
  await el.updateComplete;
  expect(control.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(document.activeElement).toBe(control);
});

test("a control slotted into filters-start shows in the open panel, above the first filter", async () => {
  const el = await tableS({ columns: withStatus });
  const control = document.createElement("button");
  control.slot = "filters-start";
  control.textContent = "Show archived";
  el.append(control);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const slot = root.querySelector<HTMLSlotElement>('.filters-panel slot[name="filters-start"]')!;
  expect(slot.assignedElements()).toEqual([control]);
  const section = root.querySelector<HTMLElement>('.filters-panel [data-section="status"]')!;
  expect(slot.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(control.getBoundingClientRect().height).toBe(0);
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  const shown = control.getBoundingClientRect();
  expect(shown.height).toBeGreaterThan(0);
  expect(shown.bottom).toBeLessThanOrEqual(section.getBoundingClientRect().top);
});

test("Filters shows plain named sections with choices always available and no per-filter Clear", async () => {
  const el = await tableS({ columns: withStatus });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  const panel = root.querySelector<HTMLElement>(".filters-panel")!;
  const section = panel.querySelector<HTMLElement>('[data-section="status"]')!;
  expect(section.querySelector("h3")?.textContent?.trim()).toBe("Filter by status");
  expect(section.querySelector("details, summary, .filter-clear")).toBeNull();
  expect(section.textContent).not.toContain("(2)");
  const filter = section.querySelector<WtCombobox>("wt-combobox")!;
  await clickFilterRow(filter, "Active");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  await clickFilterRow(filter, "Any status");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
});

test("wraps Tab from the last column filter on a narrow local table with a slotted control", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger, panel } = await filteredTable<RowS>(500, {
      rows: rowsS,
      columns: withStatus,
    });
    const control = document.createElement("button");
    control.slot = "filters-start";
    el.append(control);
    await userEvent.click(trigger);
    await el.updateComplete;
    const filter = firstChoice(panel);
    const last = filter.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
    last.focus();
    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
      bubbles: true,
      composed: true,
    });
    last.dispatchEvent(tab);
    expect(root.activeElement).toBe(panel.querySelector(".filters-clear-all"));
  });
});

test("a hidden column's filter remains in the panel and clear all restores every row", async () => {
  const el = await tableS({
    columns: [withStatus[0]!, { ...withStatus[1]!, choosable: "hidden" }],
    viewKey: "test.hidden-filter",
  });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  const filter = root.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  expect(filter).not.toBeNull();
  await chooseOption(filter, "active");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(root.querySelector("wt-count-badge")?.shadowRoot?.textContent).toBe("1");
  root.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(root.querySelector("wt-count-badge")).toBeNull();
});

test("a filtered heading identifies its active column without another control", async () => {
  const el = await tableS({
    columns: [withStatus[0]!, { ...withStatus[1]!, key: "other-status" }, withStatus[1]!],
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("th[data-filtered]")).toBeNull();
  await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "off");
  await el.updateComplete;
  const heading = [...root.querySelectorAll("thead th")].find((cell) =>
    cell.hasAttribute("data-filtered"),
  )!;
  expect(heading.textContent!.trim()).toBe("Status");
  expect(heading.getAttribute("aria-label")).toBe("Status: Filtered");
  expect(root.querySelectorAll("th[data-filtered]")).toHaveLength(1);
  expect(heading.querySelector("button")).toBeNull();
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  expect(root.querySelector(".filters-panel")!.matches(":popover-open")).toBe(true);
});

test.each([390, 1280])("only the filter tag row shifts the header at %i px", async (width) => {
  const previousWidth = window.innerWidth;
  const previousHeight = window.innerHeight;
  try {
    await page.viewport(width, 800);
    const el = await tableS({
      rows: [
        { id: "1", name: "Ada", status: "active" },
        { id: "2", name: "A much longer product name", status: "closed" },
      ],
      columns: [
        { key: "name", label: "Name", cell: (row) => row.name },
        {
          key: "status",
          label: "Status",
          cell: () => "Ready",
          filter: {
            label: "Filter by status",
            allLabel: "Any status",
            value: (row) => row.status,
            options: [
              { value: "active", label: "Active" },
              { value: "closed", label: "Closed" },
            ],
          },
        },
        { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
      ],
    });
    const root = el.shadowRoot!;
    await openFilters(el);
    await settle();
    const geometry = () => ({
      headers: [...root.querySelectorAll("thead th")].map((cell) => {
        const { x, y, width, height } = cell.getBoundingClientRect();
        return { x, y, width, height };
      }),
      scrollWidth: root.querySelector<HTMLElement>(".scroll")!.scrollWidth,
    });
    const initial = geometry();
    expect(root.querySelector(".filter-tags")).toBeNull();
    const filter = root.querySelector<WtCombobox>('[data-filter="status"]')!;
    await chooseOption(filter, "active");
    await el.updateComplete;
    const tags = root.querySelector<HTMLElement>(".filter-tags")!;
    expect(tags).toBeInstanceOf(HTMLElement);
    const tagRowSpace =
      tags.getBoundingClientRect().height +
      Number.parseFloat(getComputedStyle(tags).marginBlockEnd);
    expect(tagRowSpace).toBeGreaterThan(0);
    const withTags = {
      ...initial,
      headers: initial.headers.map((cell) => ({ ...cell, y: cell.y + tagRowSpace })),
    };
    expect(geometry()).toEqual(withTags);
    await frames();
    expect(geometry()).toEqual(withTags);
    await chooseOption(filter, "closed");
    await el.updateComplete;
    expect(rowKeysS(el)).toEqual(["2"]);
    expect(geometry()).toEqual(withTags);
    await frames();
    expect(geometry()).toEqual(withTags);
    await clickFilterRow(filter, "Any status");
    await el.updateComplete;
    expect(root.querySelector(".filter-tags")).toBeNull();
    expect(geometry()).toEqual(initial);
    await frames();
    expect(geometry()).toEqual(initial);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test.each([390, 1280])("filtering out a wide row keeps column widths at %i px", async (width) => {
  const previousWidth = window.innerWidth;
  const previousHeight = window.innerHeight;
  try {
    await page.viewport(width, 800);
    const el = await tableS({
      rows: [
        { id: "1", name: "Ada", status: "active" },
        { id: "2", name: "A much longer product name", status: "closed" },
      ],
      columns: withStatus,
    });
    const root = el.shadowRoot!;
    const widths = () =>
      [...root.querySelectorAll("thead th")].map((cell) => cell.getBoundingClientRect().width);
    const cells = [...root.querySelectorAll<HTMLElement>("tbody td")];
    expect(cells.every((cell) => cell.scrollWidth <= cell.clientWidth + 1)).toBe(true);
    const initial = widths();
    await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
    await el.updateComplete;
    expect(widths()).toEqual(initial);
    await frames();
    expect(widths()).toEqual(initial);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("a changed column set is sized anew while a filter remains selected", async () => {
  const el = await tableS({ columns: withStatus });
  const root = el.shadowRoot!;
  await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
  el.columns = [
    withStatus[0]!,
    { ...withStatus[1]!, label: "VeryLongColumnHeadingThatCannotWrap" },
  ];
  await el.updateComplete;
  const heading = root.querySelector<HTMLElement>("thead th:nth-child(2)")!;
  expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
});

test.each([390, 1280])(
  "clearing an initial filter keeps header geometry at %i px",
  async (width) => {
    const previousWidth = window.innerWidth;
    const previousHeight = window.innerHeight;
    try {
      await page.viewport(width, 800);
      const status = withStatus[1]!;
      const el = await tableS({
        rows: [
          { id: "1", name: "Ada", status: "active" },
          { id: "2", name: "A much longer product name", status: "off" },
        ],
        columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
      });
      const root = el.shadowRoot!;
      await openFilters(el);
      await settle();
      const geometry = () => ({
        widths: [...root.querySelectorAll("thead th")].map(
          (cell) => cell.getBoundingClientRect().width,
        ),
        scrollWidth: root.querySelector<HTMLElement>(".scroll")!.scrollWidth,
      });
      const initial = geometry();
      await clickFilterRow(root.querySelector<WtCombobox>('[data-filter="status"]')!, "Any status");
      await el.updateComplete;
      expect(geometry()).toEqual(initial);
    } finally {
      await page.viewport(previousWidth, previousHeight);
    }
  },
);

test("a filtered table follows its container when the viewport narrows", async () => {
  const previousWidth = window.innerWidth;
  const previousHeight = window.innerHeight;
  try {
    await page.viewport(1280, 800);
    const el = await tableS({ columns: withStatus });
    const root = el.shadowRoot!;
    await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
    await el.updateComplete;
    await page.viewport(390, 800);
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    await vi.waitFor(() =>
      expect(scroll.querySelector("table")!.clientWidth).toBeLessThanOrEqual(
        scroll.clientWidth + 1,
      ),
    );
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("a filtered table sizes a replacement Customise column from its own heading", async () => {
  const status = { ...withStatus[1]!, choosable: "shown" as const };
  const el = await tableS({
    columns: [
      withStatus[0]!,
      status,
      {
        key: "note",
        label: "VeryLongColumnHeadingThatCannotWrap",
        cell: () => "note",
        choosable: "hidden",
      },
    ],
  });
  await chooseOption(el.shadowRoot!.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
  await choose(el, "note");
  await choose(el, "status");
  const heading = [...el.shadowRoot!.querySelectorAll<HTMLElement>("thead th")].find((cell) =>
    cell.textContent!.includes("VeryLongColumnHeadingThatCannotWrap"),
  )!;
  expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
});

test("a filtered table sizes a reordered Customise column from its own heading", async () => {
  const el = await tableS({
    columns: [
      withStatus[0]!,
      { ...withStatus[1]!, choosable: "shown" },
      {
        key: "note",
        label: "VeryLongColumnHeadingThatCannotWrap",
        cell: () => "note",
        choosable: "shown",
      },
    ],
  });
  await chooseOption(el.shadowRoot!.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
  await userEvent.click(trigger(el));
  panel(el).querySelector<HTMLButtonElement>('[data-reorder="note"]')!.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  const heading = el.shadowRoot!.querySelector<HTMLElement>("thead th:nth-child(2)")!;
  expect(heading.textContent).toContain("VeryLongColumnHeadingThatCannotWrap");
  expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
});

test("a returning unbreakable value stays inside its locked cell", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    rows: [
      { id: "1", name: "Ada", status: "active" },
      { id: "2", name: "averylongunbrokenskucode000001", status: "off" },
    ],
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
  });
  await clickFilterRow(
    el.shadowRoot!.querySelector<WtCombobox>('[data-filter="status"]')!,
    "Any status",
  );
  await el.updateComplete;
  const cell = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="2"] td')!;
  expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth);
});

test("the Filters panel closes from its own button and returns focus to its trigger", async () => {
  const el = await tableS({ columns: withStatus });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  trigger.click();
  await el.updateComplete;
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  root.querySelector<HTMLButtonElement>(".filters-close")!.click();
  await el.updateComplete;
  expect(root.querySelector(".filters-panel")!.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(root.activeElement).toBe(trigger);
});

test("the Filters trigger closes its open panel", async () => {
  const el = await tableS({ columns: withStatus });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  trigger.click();
  await el.updateComplete;
  trigger.click();
  await el.updateComplete;
  expect(root.querySelector(".filters-panel")!.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

test("a pointer click on the open Filters trigger closes the side panel", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(1280, 900);
  try {
    const el = await tableS({ columns: withStatus });
    const root = el.shadowRoot!;
    const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
    const panel = root.querySelector<HTMLElement>(".filters-panel")!;
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(panel.hasAttribute("data-side")).toBe(true);
    expect(getComputedStyle(panel).display).not.toBe("none");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(getComputedStyle(panel).display).toBe("none");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("restoring source rows preserves the closed Filters panel after closing it on empty rows", async () => {
  const el = await tableS({ columns: withStatus });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  el.rows = [];
  await el.updateComplete;
  root.querySelector<HTMLButtonElement>(".filters-close")!.click();
  el.rows = rowsS;
  await el.updateComplete;
  expect(root.querySelector(".filters-panel")!.matches(":popover-open")).toBe(false);
  expect(root.querySelector(".filters-trigger")!.getAttribute("aria-expanded")).toBe("false");
});

test("a press on the rows beside the side Filters panel leaves it open and its trigger expanded", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(1280, 900);
  try {
    const el = await tableS({ columns: withStatus });
    const root = el.shadowRoot!;
    const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
    const panel = root.querySelector<HTMLElement>(".filters-panel")!;
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(panel.hasAttribute("data-side")).toBe(true);
    await userEvent.click(root.querySelector("table")!);
    await el.updateComplete;
    await settle();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(getComputedStyle(panel).display).not.toBe("none");
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("opening Filters moves focus inside; Escape closes it without reaching a surrounding dialog", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
  });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  const parent = document.createElement("div");
  let escaped = 0;
  parent.addEventListener("keydown", (event) => {
    if (event.key === "Escape") escaped++;
  });
  parent.append(el);
  host.append(parent);
  await userEvent.click(trigger);
  const filter = root.querySelector<WtCombobox>(".filter-section .table-filter")!;
  expect(filter.shadowRoot!.activeElement).toBe(filter.shadowRoot!.querySelector(".trigger"));
  expect(rowKeysS(el)).toEqual(["1"]);
  await userEvent.keyboard("{Escape}");
  expect(root.querySelector(".filters-panel")!.matches(":popover-open")).toBe(false);
  expect(root.activeElement).toBe(trigger);
  expect(escaped).toBe(0);
});

test("a restored filter appears in the badge and clear all updates stored choices", async () => {
  sessionStorage.setItem("test.filters-panel", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({ columns: withStatus, viewKey: "test.filters-panel" });
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-count-badge")?.shadowRoot?.textContent).toBe("1");
  expect(rowKeysS(el)).toEqual(["2"]);
  root.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(JSON.parse(sessionStorage.getItem("test.filters-panel")!).filters).toEqual({});
});

test("Clear all reports a change once, even when pressed again", async () => {
  const el = await tableS({ columns: withStatus });
  const changes: Record<string, string>[] = [];
  el.addEventListener("wt-filter-change", (event) =>
    changes.push((event as CustomEvent<{ filters: Record<string, string> }>).detail.filters),
  );
  await chooseOption(el.shadowRoot!.querySelector<WtCombobox>('[data-filter="status"]')!, "off");
  const clear = el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!;
  clear.click();
  await el.updateComplete;
  clear.click();
  await el.updateComplete;
  expect(changes).toEqual([{ status: "off" }, {}]);
});

test("the Filters badge counts separate active columns", async () => {
  const el = await tableS({ rows: twoFilterRows, columns: twoFilterColumns });
  const root = el.shadowRoot!;
  await chooseOption(root.querySelector<WtCombobox>('[data-filter="name"]')!, "Ada");
  await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
  expect(root.querySelector("wt-count-badge")?.shadowRoot?.textContent).toBe("2");
  expect(rowKeysS(el)).toEqual(["1"]);
});

test("clear all removes a saved choice while its options are waiting", async () => {
  sessionStorage.setItem("test.filters-waiting", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({
    columns: statusOffering([]),
    viewKey: "test.filters-waiting",
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-count-badge")).toBeNull();
  root.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await el.updateComplete;
  expect(JSON.parse(sessionStorage.getItem("test.filters-waiting")!).filters).toEqual({});
  el.columns = withStatus;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
});

test("a column's Any choice removes its saved choice while options are waiting", async () => {
  sessionStorage.setItem("test.filter-waiting", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({ columns: statusOffering([]), viewKey: "test.filter-waiting" });
  await clickFilterRow(
    el.shadowRoot!.querySelector<WtCombobox>('[data-filter="status"]')!,
    "Any status",
  );
  await el.updateComplete;
  expect(JSON.parse(sessionStorage.getItem("test.filter-waiting")!).filters).toEqual({});
  el.columns = withStatus;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
});

test("a filter that hides every source row keeps the Filters button available", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    rows: [rowsS[1]!],
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
    noMatchesMessage: "No matching users",
  });
  expect(rowKeysS(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector(".filters-trigger")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".message")!.textContent).toContain("No matching users");
});

test.each([390, 1280])("the Filters panel fits its %i px viewport", async (width) => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(width, 900);
  try {
    const el = await tableS({ columns: withStatus });
    await openFilters(el);
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    const box = panel.getBoundingClientRect();
    if (width === 390) {
      expect(box.left).toBeCloseTo(0, 0);
      expect(box.width).toBeCloseTo(390, 0);
      expect(box.height).toBeCloseTo(900, 0);
    } else {
      const table = el.getBoundingClientRect();
      expect(box.width).toBeLessThan(390);
      expect(box.left).toBeCloseTo(table.left, 0);
      expect(box.right).toBeLessThanOrEqual(table.right);
    }
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("a table narrower than 768 px in a desktop window opens Filters over the whole screen", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(1280, 900);
  try {
    const el = await tableS({ columns: withStatus });
    el.style.width = "300px";
    el.style.marginInlineStart = "50px";
    el.style.marginBlockStart = "40px";
    await el.updateComplete;
    await openFilters(el);
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    expect(panel.matches(":popover-open")).toBe(true);
    const box = panel.getBoundingClientRect();
    expect(box.left).toBeCloseTo(0, 0);
    expect(box.top).toBeCloseTo(0, 0);
    expect(box.width).toBeCloseTo(1280, 0);
    expect(box.height).toBeCloseTo(900, 0);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("the Filters panel fills a phone after it was opened beside a desktop table", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(1280, 900);
  try {
    const el = await tableS({ columns: withStatus });
    const root = el.shadowRoot!;
    const panel = root.querySelector<HTMLElement>(".filters-panel")!;
    await openFilters(el);
    expect(panel.hasAttribute("data-side")).toBe(true);
    root.querySelector<HTMLButtonElement>(".filters-close")!.click();
    await el.updateComplete;
    await page.viewport(390, 900);
    await settle();
    await openFilters(el);
    expect(panel.matches(":popover-open")).toBe(true);
    expect(panel.getBoundingClientRect().left).toBeCloseTo(0, 0);
    expect(panel.getBoundingClientRect().width).toBeCloseTo(390, 0);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("an open Filters panel remains reachable when the viewport becomes a phone", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(1280, 900);
  try {
    const el = await tableS({ columns: withStatus });
    const root = el.shadowRoot!;
    await openFilters(el);
    const panel = root.querySelector<HTMLElement>(".filters-panel")!;
    expect(panel.hasAttribute("data-side")).toBe(true);
    await page.viewport(390, 900);
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(panel.getBoundingClientRect().left).toBeCloseTo(0, 0);
    expect(panel.getBoundingClientRect().width).toBeCloseTo(390, 0);
    expect(
      root.querySelector<HTMLButtonElement>(".filters-close")!.getBoundingClientRect().right,
    ).toBeLessThanOrEqual(390);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("Tab stays inside the full-screen Filters panel on a phone", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(390, 900);
  try {
    const el = await tableS({
      columns: [...withStatus, { ...withStatus[1]!, key: "other-status" }],
    });
    const root = el.shadowRoot!;
    await openFilters(el);
    const panel = root.querySelector<HTMLElement>(".filters-panel")!;
    const first = panel.querySelector<WtCombobox>(".filter-section .table-filter")!;
    await vi.waitFor(() =>
      expect(first.shadowRoot!.activeElement).toBe(first.shadowRoot!.querySelector(".trigger")),
    );
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(root.activeElement).toBe(panel.querySelector(".filters-close"));
    const combobox = panel.querySelectorAll<WtCombobox>("wt-combobox")[1]!;
    const last = combobox.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
    last.focus();
    await userEvent.keyboard("{Tab}");
    expect(panel.contains(root.activeElement)).toBe(true);
    expect(root.activeElement).toBe(panel.querySelector(".filters-clear-all"));
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(root.activeElement).toBe(combobox);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("the Filters panel and filtered heading underline paint from theme tokens", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
  });
  host.style.setProperty("--wt-color-surface", "rgb(12, 23, 34)");
  host.style.setProperty("--wt-color-border", "rgb(45, 56, 67)");
  host.style.setProperty("--wt-color-primary", "rgb(78, 89, 100)");
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  const root = el.shadowRoot!;
  const panel = root.querySelector<HTMLElement>(".filters-panel")!;
  const heading = root.querySelector<HTMLElement>("th[data-filtered] .heading-label")!;
  const badge = root.querySelector("wt-count-badge")!.shadowRoot!.querySelector("span")!;
  expect(getComputedStyle(panel).backgroundColor).toBe("rgb(12, 23, 34)");
  expect(getComputedStyle(panel).borderTopColor).toBe("rgb(45, 56, 67)");
  expect(getComputedStyle(heading).textDecorationColor).toBe("rgb(78, 89, 100)");
  expect(getComputedStyle(badge).backgroundColor).toBe("rgb(78, 89, 100)");
});

test("renders one dropdown per filtered column and narrows on selection", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  const select = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  expect(select.options.map((o) => o.label)).toEqual(["Any status", "Active", "Inactive"]);
  await chooseOption(select, "active");
  await el.updateComplete;
  expect(rowTextS(el).every((t) => t.includes("Active"))).toBe(true);
});

test("each filter is a compact dropdown named by its label, showing its all option until one is chosen", async () => {
  const el = await tableS({ columns: withStatus });
  const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  expect(filter.label).toBe("Filter by status");
  expect(filter.hideLabel).toBe(true);
  expect(filter.search).toBe("auto");
  expect(filter.options).toEqual([
    { value: "", label: "Any status" },
    { value: "active", label: "Active" },
    { value: "off", label: "Inactive" },
  ]);
  expect(filter.value).toBe("");
  await filter.updateComplete;
  const shown = () => filter.shadowRoot!.querySelector(".trigger .value")!.textContent!.trim();
  expect(shown()).toBe("Any status");
  await chooseOption(filter, "off");
  expect(shown()).toBe("Inactive");
});

test("a table filter keeps the width of its longest choice as the selection changes", async () => {
  const status = withStatus[1]!;
  const el = await tableS({
    columns: [
      withStatus[0]!,
      {
        ...status,
        filter: {
          ...status.filter!,
          options: [status.filter!.options[0]!, { value: "off", label: "Awaiting review" }],
        },
      },
    ],
  });
  const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  await filter.updateComplete;
  const width = filter.getBoundingClientRect().width;
  await chooseOption(filter, "active");
  await el.updateComplete;
  await filter.updateComplete;
  expect(filter.getBoundingClientRect().width).toBeCloseTo(width, 0);
  await chooseOption(filter, "off");
  await el.updateComplete;
  await filter.updateComplete;
  expect(filter.getBoundingClientRect().width).toBeCloseTo(width, 0);
  expect(
    filter.shadowRoot!.querySelector<HTMLElement>(".trigger .value")!.scrollWidth,
  ).toBeLessThanOrEqual(
    filter.shadowRoot!.querySelector<HTMLElement>(".trigger .value")!.clientWidth,
  );
});

test("the all filter option is painted as a chosen value", async () => {
  const el = await tableS({ columns: withStatus });
  const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  await filter.updateComplete;
  const shown = filter.shadowRoot!.querySelector<HTMLElement>(".trigger .value")!;
  expect(shown.textContent).toBe("Any status");
  expect(shown.classList.contains("placeholder")).toBe(false);
  expect(getComputedStyle(shown).fontStyle).toBe("normal");
});

test("picking a row in a filter's open list narrows the rows and reports the choice", async () => {
  const el = await tableS({ columns: withStatus });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await filter.updateComplete;
  const row = [...filter.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent!.trim() === "Inactive",
  )!;
  await userEvent.click(row);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
  expect(seen).toEqual([{ filters: { status: "off" } }]);
});

test("a filter dropdown's own change stays inside the table", async () => {
  const escaped = vi.fn();
  document.addEventListener("wt-change", escaped);
  onTestFinished(() => document.removeEventListener("wt-change", escaped));
  const el = (await mountInShadowRoot(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<RowS>;
  Object.assign(el, { rows: rowsS, columns: withStatus, rowKey: (row: RowS) => row.id });
  await el.updateComplete;
  await chooseOption(
    el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!,
    "off",
  );
  expect(escaped).not.toHaveBeenCalled();
});

test("noMatchesMessage shows when a filter, with nothing searched, hides every row", async () => {
  const el = await tableS({
    columns: withStatus,
    rows: [rowsS[1]!],
    noMatchesMessage: "Hidden by a filter",
  });
  const clear = document.createElement("button");
  clear.slot = "no-matches-action";
  clear.textContent = "Clear filters";
  clear.addEventListener("click", () => el.clearFilters());
  el.append(clear);
  expect(el.shadowRoot!.querySelector(".table-search")).toBeNull();
  await chooseOption(
    el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!,
    "active",
  );
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector(".message")!.textContent).toBe("Hidden by a filter");
  expect(el.shadowRoot!.querySelector(".table-toolbar")).not.toBeNull();
  expect(clear.getBoundingClientRect().width).toBeGreaterThan(0);
  await userEvent.click(clear);
  expect(rowKeysS(el)).toEqual(["2"]);
});

test("filter dropdowns render and narrow rows without a search box", async () => {
  const el = await tableS({ columns: withStatus });
  expect(el.shadowRoot!.querySelector(".table-search")).toBeNull();
  const select = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  await chooseOption(select, "off");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
});

test("typed search text stops narrowing once the search box is turned off", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "ada";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  el.searchable = false;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
});

test("the search box and each filter dropdown carry a semantic name", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  expect(tableSearchInput(el.shadowRoot!).name).toBe("search");
  expect(el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!.name).toBe(
    "status-filter",
  );
});

test("a filter dropdown draws the 2px primary line when focused", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  host.style.setProperty("--wt-color-primary", "rgb(7, 8, 9)");
  await openFilters(el);
  const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!.focus();
  expect(getComputedStyle(filter.shadowRoot!.querySelector(".field")!).boxShadow).toBe(
    "rgb(7, 8, 9) 0px -2px 0px 0px inset",
  );
});

test("the search box and filter dropdown paint from the theme tokens", async () => {
  const el = await tableS({ searchable: true, columns: withStatusAndChooser });
  await openFilters(el);
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-close")!.focus();
  host.style.setProperty("--wt-tap-min", "52px");
  host.style.setProperty("--wt-space-3", "17px");
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-line", "rgb(21, 22, 23)");
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-field-fill", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-color-field-underline", "rgb(16, 17, 18)");
  host.style.setProperty("--wt-color-field-value", "rgb(19, 20, 21)");
  const search = tableSearchInput(el.shadowRoot!);
  const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  const box = filter.shadowRoot!.querySelector(".field")!;
  expect(getComputedStyle(el.shadowRoot!.querySelector(".table-search-end")!).gap).toBe("17px");
  const searchBox = search.getRootNode() as ShadowRoot;
  const searchFrame = searchBox.querySelector('[part="field"]')!;
  expect(getComputedStyle(searchFrame).borderColor).toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(searchFrame).backgroundColor).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(search).color).toBe("rgb(10, 11, 12)");
  expect(search.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  expect(getComputedStyle(box).backgroundColor).toBe("rgb(13, 14, 15)");
  expect(getComputedStyle(box).boxShadow).toBe("rgb(16, 17, 18) 0px -1px 0px 0px inset");
  expect(getComputedStyle(filter.shadowRoot!.querySelector(".trigger")!).color).toBe(
    "rgb(19, 20, 21)",
  );
  expect(filter.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
});

test("the search box rounds its corners to the medium radius, not into a pill", async () => {
  const el = await tableS({ searchable: true });
  host.style.setProperty("--wt-radius-md", "7px");
  host.style.setProperty("--wt-radius-full", "9999px");
  const frame = el
    .shadowRoot!.querySelector(".table-search")!
    .shadowRoot!.querySelector('[part="field"]')!;
  const style = getComputedStyle(frame);
  expect([
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ]).toEqual(["7px", "7px", "7px", "7px"]);
});

const withStatusAndChooser: DataTableColumn<RowS>[] = [
  withStatus[0]!,
  { ...withStatus[1]!, choosable: "shown" },
  { key: "id", label: "ID", cell: (r: RowS) => r.id },
];

function toolbarBoxes(el: WtDataTable<RowS>) {
  const box = (selector: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
  return {
    toolbar: box(".table-toolbar"),
    filters: box(".filters-trigger"),
    search: box(".table-search"),
    chooser: box(".columns-trigger"),
  };
}

test("in a 220 px table, Filters takes the first line and Search and Customise share the line below", async () => {
  const el = await tableS({ searchable: true, columns: withStatusAndChooser });
  el.style.width = "220px";
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
  const { toolbar, filters, search, chooser } = toolbarBoxes(el);
  expect(search.top).toBeGreaterThanOrEqual(filters.bottom);
  expect(chooser.top).toBeCloseTo(search.top, 0);
  expect(search.right).toBeLessThan(chooser.left);
  expect(filters.left).toBeCloseTo(toolbar.left, 0);
  expect(search.left).toBeCloseTo(toolbar.left, 0);
  expect(chooser.right).toBeCloseTo(toolbar.right, 0);
});

test.each([358, 390, 640, 641, 1280])(
  "in a table %i px wide, Filters, search and Customise share one line in that order",
  async (width) => {
    const el = await tableS({ searchable: true, columns: withStatusAndChooser });
    el.style.width = `${width}px`;
    await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(width <= 640));
    await vi.waitFor(() => {
      const { toolbar, filters, search, chooser } = toolbarBoxes(el);
      expect(search.top).toBeLessThan(filters.bottom);
      expect(chooser.top).toBeLessThan(search.bottom);
      expect(filters.left).toBeCloseTo(toolbar.left, 0);
      expect(filters.right).toBeLessThan(search.left);
      expect(search.right).toBeLessThan(chooser.left);
      expect(chooser.right).toBeCloseTo(toolbar.right, 0);
      // The search grows into the room the buttons leave; they keep their natural width.
      expect(filters.width).toBeLessThan(search.width / 2);
    });
  },
);

test.each([
  ["with", withStatus],
  ["without", [withStatus[0]!]],
])(
  "a 390 px table %s a filter stacks its search only while it is searchable",
  async (_, columns) => {
    const el = await tableS({ columns });
    el.style.width = "390px";
    await settle();
    await settle();
    expect(el.hasAttribute("stacked-search")).toBe(false);
    el.searchable = true;
    await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
    el.searchable = false;
    await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(false));
  },
);

test("a table hidden after it stacked its search shows Filters, the search and the chooser on one line as soon as it is shown wide", async () => {
  const el = await tableS({ searchable: true, columns: withStatusAndChooser });
  el.style.width = "390px";
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
  el.style.display = "none";
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(false));
  el.style.display = "";
  el.style.width = "1280px";
  const { filters, search, chooser } = toolbarBoxes(el);
  expect(search.top).toBeLessThan(filters.bottom);
  expect(chooser.top).toBeLessThan(search.bottom);
  expect(filters.right).toBeLessThan(search.left);
});

test("search and filter combine with AND", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  const input = tableSearchInput(el.shadowRoot!);
  const select = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
  input.value = "ada";
  input.dispatchEvent(new Event("input"));
  await chooseOption(select, "off");
  await el.updateComplete;
  // Ada is Active, so name=ada AND status=off yields nothing.
  expect(el.shadowRoot!.querySelector(".message")).not.toBeNull();
});

test("a filter whose value is one string keeps only the rows equal to the chosen option", async () => {
  type Stated = { id: string; state: string };
  const el = (await mount(
    '<wt-data-table aria-label="Stated"></wt-data-table>',
  )) as WtDataTable<Stated>;
  Object.assign(el, {
    rows: [
      { id: "1", state: "active" },
      { id: "2", state: "inactive" },
    ],
    rowKey: (r: Stated) => r.id,
    columns: [
      {
        key: "state",
        label: "State",
        cell: (r: Stated) => r.state,
        filter: {
          label: "State",
          allLabel: "Any state",
          value: (r: Stated) => r.state,
          options: [
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ],
        },
      },
    ],
  });
  await el.updateComplete;
  const select = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="state"]')!;
  await chooseOption(select, "active");
  await el.updateComplete;
  expect(
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) => r.getAttribute("data-row-key")),
  ).toEqual(["1"]);
});

test("a filter whose value is a list keeps a row when the list holds the chosen option", async () => {
  type Tagged = { id: string; name: string; tags: string[] };
  const el = (await mount(
    '<wt-data-table aria-label="Tagged"></wt-data-table>',
  )) as WtDataTable<Tagged>;
  Object.assign(el, {
    rows: [
      { id: "1", name: "Both", tags: ["a", "b"] },
      { id: "2", name: "Only b", tags: ["b"] },
      { id: "3", name: "None", tags: [] },
    ],
    rowKey: (r: Tagged) => r.id,
    columns: [
      {
        key: "tags",
        label: "Tags",
        cell: (r: Tagged) => r.name,
        filter: {
          label: "Tag",
          allLabel: "Any tag",
          value: (r: Tagged) => r.tags,
          options: [
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ],
        },
      },
    ],
  });
  await el.updateComplete;
  const select = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="tags"]')!;
  const keys = () =>
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) => r.getAttribute("data-row-key"));
  await chooseOption(select, "a");
  await el.updateComplete;
  expect(keys()).toEqual(["1"]);
  await chooseOption(select, "b");
  await el.updateComplete;
  expect(keys()).toEqual(["1", "2"]);
});

test("a column with no filter contributes no dropdown", async () => {
  const el = await tableS({ searchable: true, columns: withStatus });
  expect(el.shadowRoot!.querySelectorAll("wt-combobox[data-filter]").length).toBe(1);
});

test("restores a stored sort and filter from session storage under viewKey", async () => {
  sessionStorage.setItem(
    "test.table",
    JSON.stringify({ sortKey: "name", sortDirection: "descending", filters: { status: "off" } }),
  );
  const el = await tableS({
    viewKey: "test.table",
    searchable: true,
    columns: [{ ...withStatus[0]!, sortValue: (r: RowS) => r.name }, withStatus[1]!],
  });
  expect(el.sortKey).toBe("name");
  expect(el.sortDirection).toBe("descending");
  expect(rowKeysS(el)).toEqual(["2"]);
});

test("a restored filter's dropdown shows the restored choice", async () => {
  sessionStorage.setItem("test.shown", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({ viewKey: "test.shown", searchable: true, columns: withStatus });
  expect(rowKeysS(el)).toEqual(["2"]);
  expect(el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!.value).toBe(
    "off",
  );
});

test("drops a stored filter value the column no longer offers, or that is not a string", async () => {
  sessionStorage.setItem("test.stale", JSON.stringify({ filters: { status: "deleted" } }));
  const stale = await tableS({
    viewKey: "test.stale",
    searchable: true,
    columns: [{ ...withStatus[0]!, sortValue: (r: RowS) => r.name }, withStatus[1]!],
  });
  expect(rowKeysS(stale)).toEqual(["1", "2"]);
  stale.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await stale.updateComplete;
  expect(JSON.parse(sessionStorage.getItem("test.stale")!).filters).toEqual({});
  cleanup();
  sessionStorage.setItem("test.numeric", JSON.stringify({ filters: { status: 1 } }));
  const numeric = await tableS({ viewKey: "test.numeric", searchable: true, columns: withStatus });
  expect(rowKeysS(numeric)).toEqual(["1", "2"]);
});

test("restores the view once columns arrive after the viewKey", async () => {
  sessionStorage.setItem(
    "test.delayed",
    JSON.stringify({ sortKey: "name", sortDirection: "ascending" }),
  );
  const el = (await mount(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<Row>;
  el.viewKey = "test.delayed";
  await el.updateComplete;
  Object.assign(el, { rows, columns, rowKey: (r: Row) => r.id });
  await el.updateComplete;
  expect(el.sortKey).toBe("name");
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
});

// A consumer may build filter options from data it has not loaded yet, so a stored value waits
// until its column offers any options and is judged against that first non-empty list.
test("a stored filter waits for its column's options to load before it is kept or dropped", async () => {
  sessionStorage.setItem("test.loading", JSON.stringify({ filters: { status: "off" } }));
  const unloaded: DataTableColumn<RowS>[] = [
    withStatus[0]!,
    { ...withStatus[1]!, filter: { ...withStatus[1]!.filter!, options: [] } },
  ];
  const el = await tableS({
    viewKey: "test.loading",
    searchable: true,
    columns: unloaded,
    rows: [],
  });
  el.columns = withStatus;
  el.rows = rowsS;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
});

const sortableName: DataTableColumn<RowS> = { ...withStatus[0]!, sortValue: (r: RowS) => r.name };
const statusFilter = withStatus[1]!.filter!;
function statusOffering(options: { value: string; label: string }[]): DataTableColumn<RowS>[] {
  return [sortableName, { ...withStatus[1]!, filter: { ...statusFilter, options } }];
}
function statusSelect(el: WtDataTable<RowS>): WtCombobox {
  return el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
}
function storedFilters(key: string): unknown {
  return JSON.parse(sessionStorage.getItem(key)!).filters;
}

// A consumer may leave a column out in one layout (a tree that shows the parent by nesting) and
// put it back in another, so a stored value outlives the column's absence.
test("a stored filter for a column that is not rendered waits for the column, and is not overwritten meanwhile", async () => {
  sessionStorage.setItem("test.absent", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({ viewKey: "test.absent", searchable: true, columns: [sortableName] });
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(storedFilters("test.absent")).toEqual({ status: "off" });
  el.columns = [sortableName, withStatus[1]!];
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
  expect(statusSelect(el).value).toBe("off");
});

test("a stored filter is still dropped when its column appears with options that exclude it", async () => {
  sessionStorage.setItem("test.absent-stale", JSON.stringify({ filters: { status: "deleted" } }));
  const el = await tableS({
    viewKey: "test.absent-stale",
    searchable: true,
    columns: [sortableName],
  });
  el.columns = [sortableName, withStatus[1]!];
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(storedFilters("test.absent-stale")).toEqual({});
});

test("a chosen filter is cleared when its column's options stop offering it", async () => {
  const el = await tableS({ viewKey: "test.shrink", searchable: true, columns: withStatus });
  await chooseOption(statusSelect(el), "off");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
  el.columns = statusOffering([{ value: "active", label: "Active" }]);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(statusSelect(el).value).toBe("");
  expect(storedFilters("test.shrink")).toEqual({});
});

// An empty option list reads as "not loaded yet", the same rule a restored value follows.
test("a chosen filter waits, unapplied, while its column offers no options at all", async () => {
  const el = await tableS({ viewKey: "test.emptied", searchable: true, columns: withStatus });
  await chooseOption(statusSelect(el), "off");
  await el.updateComplete;
  el.columns = statusOffering([]);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(statusSelect(el).value).toBe("");
  expect(storedFilters("test.emptied")).toEqual({ status: "off" });
  el.columns = withStatus;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
  expect(statusSelect(el).value).toBe("off");
});

const twoFilterRows: RowS[] = [
  { id: "1", name: "Ada", status: "active" },
  { id: "2", name: "Bea", status: "active" },
  { id: "3", name: "Ada", status: "off" },
];
const twoFilterColumns: DataTableColumn<RowS>[] = [
  {
    key: "name",
    label: "Name",
    cell: (row) => row.name,
    filter: {
      label: "Filter by name",
      allLabel: "Anyone",
      value: (row) => row.name,
      options: [
        { value: "Ada", label: "Ada" },
        { value: "Bea", label: "Bea" },
      ],
    },
  },
  withStatus[1]!,
];

test("choosing a filter in one column keeps the choice already made in another", async () => {
  const el = await tableS({ rows: twoFilterRows, columns: twoFilterColumns });
  const nameFilter = () =>
    el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="name"]')!;
  await chooseOption(nameFilter(), "Ada");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "3"]);
  await chooseOption(statusSelect(el), "active");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(nameFilter().value).toBe("Ada");
});

test("choosing the all option again removes the stored filter choice", async () => {
  const el = await tableS({ viewKey: "test.cleared", columns: withStatus });
  await chooseOption(statusSelect(el), "active");
  await el.updateComplete;
  expect(storedFilters("test.cleared")).toEqual({ status: "active" });
  await chooseOption(statusSelect(el), "");
  await el.updateComplete;
  expect(storedFilters("test.cleared")).toEqual({});
  expect(rowKeysS(el)).toEqual(["1", "2"]);
});

/** The status filter starting on "active" before anyone chooses. */
const initiallyActive = statusOffering(statusFilter.options).map((column) =>
  column.filter ? { ...column, filter: { ...column.filter, initial: "active" } } : column,
);

test("a filter with an initial choice starts on it, and its dropdown shows it", async () => {
  const el = await tableS({ viewKey: "test.initial", columns: initiallyActive });
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(statusSelect(el).value).toBe("active");
});

test("filterValues reads what a filter narrows by: its initial choice, a restored one, or all chosen", async () => {
  const el = await tableS({ viewKey: "test.values-initial", columns: initiallyActive });
  expect(el.filterValues("status")).toEqual(["active"]);
  expect(el.filterValues("name")).toEqual([]);
  await chooseOption(statusSelect(el), "");
  await el.updateComplete;
  expect(el.filterValues("status")).toEqual([]);
  sessionStorage.setItem("test.values-restored", JSON.stringify({ filters: { status: "off" } }));
  const restored = await tableS({ viewKey: "test.values-restored", columns: initiallyActive });
  expect(restored.filterValues("status")).toEqual(["off"]);
});

test("filterValues answers none while a column's choice waits for its options", async () => {
  sessionStorage.setItem("test.values-waiting", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({ viewKey: "test.values-waiting", columns: statusOffering([]) });
  expect(storedFilters("test.values-waiting")).toEqual({ status: "off" });
  expect(el.filterValues("status")).toEqual([]);
});

test("chooseFilter chooses as the person would: rows narrow, the dropdown shows it, it is reported and remembered", async () => {
  const el = await tableS({ viewKey: "test.choose", columns: initiallyActive });
  await chooseOption(statusSelect(el), "");
  await el.updateComplete;
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  el.chooseFilter("status", ["off"]);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
  expect(statusSelect(el).value).toBe("off");
  expect(el.filterValues("status")).toEqual(["off"]);
  expect(seen).toEqual([{ filters: { status: "off" } }]);
  expect(storedFilters("test.choose")).toEqual({ status: "off" });
  el.chooseFilter("missing", ["off"]);
  el.chooseFilter("missing", []);
  el.chooseFilter("name", ["off"]);
  el.chooseFilter("name", []);
  await el.updateComplete;
  expect(seen).toHaveLength(1);
  expect(rowKeysS(el)).toEqual(["2"]);
  el.chooseFilter("status", []);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(seen).toEqual([{ filters: { status: "off" } }, { filters: { status: "" } }]);
});

test("chooseFilter given only values the filter does not offer leaves it alone: nothing narrows, is reported or remembered", async () => {
  const el = await tableS({ viewKey: "test.choose-unoffered", columns: initiallyActive });
  const stored = sessionStorage.getItem("test.choose-unoffered");
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  el.chooseFilter("status", ["not-offered"]);
  await el.updateComplete;
  expect(el.filterValues("status")).toEqual(["active"]);
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(statusSelect(el).value).toBe("active");
  expect(seen).toEqual([]);
  expect(sessionStorage.getItem("test.choose-unoffered")).toBe(stored);
});

test("chooseFilter given no values on a column without a filter leaves its waiting choice alone", async () => {
  sessionStorage.setItem("test.choose-unfiltered", JSON.stringify({ filters: { name: "x" } }));
  const el = await tableS({ viewKey: "test.choose-unfiltered", columns: withStatus });
  const stored = sessionStorage.getItem("test.choose-unfiltered");
  expect(storedFilters("test.choose-unfiltered")).toEqual({ name: "x" });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  el.chooseFilter("name", []);
  await el.updateComplete;
  expect(seen).toEqual([]);
  expect(sessionStorage.getItem("test.choose-unfiltered")).toBe(stored);
});

test("chooseFilter keeps only the offered values of a mix, and one on a single-choice filter", async () => {
  const multi = await multiTable({ viewKey: "test.choose-mixed" });
  const seen: unknown[] = [];
  multi.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  multi.chooseFilter("status", ["gone", "off", "paused"]);
  await multi.updateComplete;
  expect(multi.filterValues("status")).toEqual(["off", "paused"]);
  expect(rowKeysS(multi)).toEqual(["2", "3", "4"]);
  expect(seen).toEqual([{ filters: { status: ["off", "paused"] } }]);
  expect(storedFilters("test.choose-mixed")).toEqual({ status: ["off", "paused"] });
  cleanup();
  const single = await tableS({ viewKey: "test.choose-single", columns: initiallyActive });
  const heard: unknown[] = [];
  single.addEventListener("wt-filter-change", (event) => heard.push((event as CustomEvent).detail));
  single.chooseFilter("status", ["gone", "off", "active"]);
  single.chooseFilter("status", ["gone", "off", "active"]);
  await single.updateComplete;
  expect(single.filterValues("status")).toEqual(["off"]);
  expect(rowKeysS(single)).toEqual(["2"]);
  expect(heard).toEqual([{ filters: { status: "off" } }]);
});

test("chooseFilter chooses nothing on a filter that offers no options yet, so nothing waits for them", async () => {
  const loading: DataTableColumn<RowS>[] = [
    withStatus[0]!,
    { ...withStatus[1]!, filter: { ...withStatus[1]!.filter!, options: [] } },
  ];
  const el = await tableS({ viewKey: "test.choose-loading", columns: loading });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  el.chooseFilter("status", ["off"]);
  await el.updateComplete;
  expect(seen).toEqual([]);
  el.columns = withStatus;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(el.filterValues("status")).toEqual([]);
});

/** Eight statuses and the all row: more than a filter's list shows without a search box. */
const manyStatuses = statusOffering(
  Array.from({ length: 8 }, (_, index) => ({ value: `s${index}`, label: `Status ${index}` })),
);

/** Opens the filter's list, reads its search box's placeholder, then searches for text no row has
 * and reads the list's empty text. */
async function filterSearchWording(filter: WtCombobox): Promise<[string, string]> {
  const root = filter.getRootNode() as ShadowRoot;
  if (!root.querySelector(".filters-panel")!.matches(":popover-open"))
    root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await filter.updateComplete;
  const search = filter.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  const placeholder = search.placeholder;
  await userEvent.type(search, "zzz");
  await filter.updateComplete;
  return [placeholder, filter.shadowRoot!.querySelector(".empty")!.textContent!.trim()];
}

test("a long filter's search box and empty list read the table's filter wording", async () => {
  const el = await tableS({
    columns: manyStatuses,
    filterSearchPlaceholder: "Buscar",
    filterNoResultsLabel: "Sin resultados",
  });
  expect(await filterSearchWording(statusSelect(el))).toEqual(["Buscar", "Sin resultados"]);
});

test("a long filter's search box and empty list read English wording on an English page", async () => {
  const pageLanguage = document.documentElement.lang;
  onTestFinished(() => {
    document.documentElement.lang = pageLanguage;
  });
  document.documentElement.lang = "en";
  const el = await tableS({ columns: manyStatuses });
  expect(await filterSearchWording(statusSelect(el))).toEqual(["Search", "No results"]);
});

test("a long filter's search box and empty list follow the page language by default", async () => {
  const pageLanguage = document.documentElement.lang;
  onTestFinished(() => {
    document.documentElement.lang = pageLanguage;
  });
  const words = searchListWords("es-ES");
  expect(words).not.toEqual(searchListWords("en"));
  document.documentElement.lang = "es-ES";
  const el = await tableS({ columns: manyStatuses });
  expect(await filterSearchWording(statusSelect(el))).toEqual([words.search, words.noResults]);
});

/** Presses Filters and waits until the panel is open, beside the rows or over the screen. */
async function openFilters(el: WtDataTable<RowS>): Promise<void> {
  const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
  trigger.click();
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  await el.updateComplete;
}

/** Opens the filter's list and clicks the row labelled `label`, as a person would. */
async function clickFilterRow(filter: WtCombobox, label: string): Promise<void> {
  const root = filter.getRootNode() as ShadowRoot;
  if (root.querySelector(".filters-trigger")!.getAttribute("aria-expanded") !== "true")
    await openFilters(root.host as WtDataTable<RowS>);
  await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await filter.updateComplete;
  const row = [...filter.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent!.trim() === label,
  )!;
  await userEvent.click(row);
  await filter.updateComplete;
}

test("clicking the all row while nothing is chosen reports nothing and remembers nothing", async () => {
  const el = await tableS({ viewKey: "test.reclick-all", columns: withStatus });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  await clickFilterRow(statusSelect(el), "Any status");
  await el.updateComplete;
  expect(seen).toEqual([]);
  expect(sessionStorage.getItem("test.reclick-all")).toBeNull();
});

test("clicking the row of a filter's initial choice reports nothing and remembers nothing", async () => {
  const el = await tableS({ viewKey: "test.reclick-initial", columns: initiallyActive });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  await clickFilterRow(statusSelect(el), "Active");
  await el.updateComplete;
  expect(seen).toEqual([]);
  expect(sessionStorage.getItem("test.reclick-initial")).toBeNull();
  expect(rowKeysS(el)).toEqual(["1"]);
});

test("clicking the row of a restored filter choice reports nothing and leaves the stored view alone", async () => {
  sessionStorage.setItem("test.reclick-restored", JSON.stringify({ filters: { status: "off" } }));
  const el = await tableS({ viewKey: "test.reclick-restored", columns: withStatus });
  const stored = sessionStorage.getItem("test.reclick-restored");
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) => seen.push((event as CustomEvent).detail));
  await clickFilterRow(statusSelect(el), "Inactive");
  await el.updateComplete;
  expect(seen).toEqual([]);
  expect(sessionStorage.getItem("test.reclick-restored")).toBe(stored);
  expect(rowKeysS(el)).toEqual(["2"]);
});

test("choosing the all option over an initial choice shows every row, and is remembered", async () => {
  const el = await tableS({ viewKey: "test.initial-all", columns: initiallyActive });
  await chooseOption(statusSelect(el), "");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(storedFilters("test.initial-all")).toEqual({ status: "" });
  cleanup();
  const again = await tableS({ viewKey: "test.initial-all", columns: initiallyActive });
  expect(rowKeysS(again)).toEqual(["1", "2"]);
  expect(statusSelect(again).value).toBe("");
});

test("an initial choice the column does not offer narrows nothing", async () => {
  const el = await tableS({
    columns: initiallyActive.map((column) =>
      column.filter ? { ...column, filter: { ...column.filter, initial: "retired" } } : column,
    ),
  });
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  expect(statusSelect(el).value).toBe("");
});

test("a stored all choice is dropped for a column that has no initial choice", async () => {
  sessionStorage.setItem("test.plain-all", JSON.stringify({ filters: { status: "" } }));
  const el = await tableS({
    viewKey: "test.plain-all",
    columns: statusOffering(statusFilter.options),
  });
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(storedFilters("test.plain-all")).toEqual({});
});

test("a stored all choice does not wait for a column that is not rendered", async () => {
  sessionStorage.setItem("test.absent-all", JSON.stringify({ filters: { status: "" } }));
  await tableS({ viewKey: "test.absent-all", columns: [sortableName] });
  expect(storedFilters("test.absent-all")).toEqual({});
  cleanup();
  const again = await tableS({ viewKey: "test.absent-all", columns: initiallyActive });
  expect(rowKeysS(again)).toEqual(["1"]);
  expect(statusSelect(again).value).toBe("active");
});

// The stored choice here is the FIRST of the two options: a dropdown that marked every option as
// chosen would still show the last one, and pass a test written around the last option.
test("a restored filter's dropdown shows the choice even when it is not the last option", async () => {
  sessionStorage.setItem("test.first", JSON.stringify({ filters: { status: "active" } }));
  const el = await tableS({ viewKey: "test.first", columns: withStatus });
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(statusSelect(el).value).toBe("active");
});

test("writes sort changes back to session storage", async () => {
  const el = await table({ viewKey: "test.table2", searchable: true });
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(JSON.parse(sessionStorage.getItem("test.table2")!).sortKey).toBe("name");
});

test("ignores a stored sort column that no longer exists", async () => {
  sessionStorage.setItem(
    "test.table3",
    JSON.stringify({ sortKey: "gone", sortDirection: "descending", filters: {} }),
  );
  const el = await table({ viewKey: "test.table3", sortKey: "name", sortDirection: "ascending" });
  expect(el.sortKey).toBe("name"); // fell back to the default, not "gone"
  // The direction belonged to the rejected column, so it is not applied to the default one.
  expect(el.sortDirection).toBe("ascending");
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
});

test("never stores search text, even alongside a real write", async () => {
  const el = await table({ viewKey: "test.table4", searchable: true });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "ada";
  input.dispatchEvent(new Event("input"));
  // A sort persists the view; the typed search term must not ride along.
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  const stored = JSON.parse(sessionStorage.getItem("test.table4")!);
  expect(stored.sortKey).toBe("name");
  expect(stored.search).toBeUndefined();
});

test("a throwing getItem does not break the table", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const el = await table({ viewKey: "test.table5" });
  expect(el.shadowRoot!.querySelector("table")).not.toBeNull();
});

test("a throwing setItem does not break the table", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const el = await table({ viewKey: "test.table6", searchable: true });
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(el.sortKey).toBe("name");
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
});

test("clearing select-all leaves selected rows that a filter has hidden", async () => {
  const el = await tableS({ selectable: true, selected: ["1", "2"], columns: withStatus });
  await chooseOption(statusSelect(el), "off");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
  const seen: string[][] = [];
  el.addEventListener("wt-selection-change", (event) =>
    seen.push((event as CustomEvent<{ selected: string[] }>).detail.selected),
  );
  const all = el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!;
  expect(all.checked).toBe(true);
  all.click();
  expect(seen.at(-1)).toEqual(["1"]);
});

test("restores the view stored under a new viewKey when the key changes", async () => {
  sessionStorage.setItem("test.first", JSON.stringify({ filters: { status: "off" } }));
  sessionStorage.setItem("test.second", JSON.stringify({ filters: { status: "active" } }));
  const el = await tableS({ viewKey: "test.first", searchable: true, columns: withStatus });
  expect(rowKeysS(el)).toEqual(["2"]);
  el.viewKey = "test.second";
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
});

test("reads the stored view once, so a later write does not pull back the person's choice", async () => {
  const stored = JSON.stringify({ filters: { status: "off" } });
  sessionStorage.setItem("test.once", stored);
  const el = await tableS({ viewKey: "test.once", searchable: true, columns: withStatus });
  expect(rowKeysS(el)).toEqual(["2"]);
  await chooseOption(statusSelect(el), "active");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  sessionStorage.setItem("test.once", stored);
  el.columns = [...withStatus];
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(statusSelect(el).value).toBe("active");
});

test("ignores a stored sort key naming a column the table cannot sort by", async () => {
  sessionStorage.setItem(
    "test.unsortable",
    JSON.stringify({ sortKey: "action", sortDirection: "descending" }),
  );
  const el = await table({ viewKey: "test.unsortable" });
  expect(el.sortKey).toBeNull();
  expect(el.sortDirection).toBe("ascending");
});

test("ignores a stored sort direction that is neither ascending nor descending", async () => {
  for (const sortDirection of ["sideways", ""]) {
    sessionStorage.setItem("test.direction", JSON.stringify({ sortKey: "name", sortDirection }));
    const el = await table({ viewKey: "test.direction" });
    expect(el.sortDirection).toBe("ascending");
    expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
    cleanup();
  }
});

test("ignores a stored filters value that is not an object", async () => {
  sessionStorage.setItem("test.notobject", JSON.stringify({ filters: "off" }));
  const el = await tableS({
    viewKey: "test.notobject",
    searchable: true,
    columns: [sortableName, withStatus[1]!],
  });
  expect(rowKeysS(el)).toEqual(["1", "2"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(storedFilters("test.notobject")).toEqual({});
});

test("drops stored filter values that are not text, even with no column to judge them", async () => {
  sessionStorage.setItem(
    "test.types",
    JSON.stringify({ filters: { ghost: 1, phantom: "", status: "off" } }),
  );
  const el = await tableS({
    viewKey: "test.types",
    searchable: true,
    columns: [sortableName, withStatus[1]!],
  });
  expect(rowKeysS(el)).toEqual(["2"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(storedFilters("test.types")).toEqual({ status: "off" });
});

test("writes nothing to session storage when no viewKey is set", async () => {
  const el = await table();
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await el.updateComplete;
  expect(sessionStorage.length).toBe(0);
});

test("no clickable rows and no stretched activator unless rowClick is set", async () => {
  const el = await table();
  expect(el.shadowRoot!.querySelector(".row-activate")).toBeNull();
  expect(el.shadowRoot!.querySelector("tr.clickable")).toBeNull();
});

test("activates a row on click when rowClick is set", async () => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    rowClickLabel: (row: Row) => `Open ${row.name}`,
  });
  // The rows are unsorted, so the first rendered row is Bea (id "b").
  const activate = el.shadowRoot!.querySelector<HTMLButtonElement>(".row-activate")!;
  expect(activate.getAttribute("aria-label")).toBe("Open Bea");
  expect(activate.closest("tr")!.classList.contains("clickable")).toBe(true);
  activate.click();
  expect(clicked).toEqual(["b"]);
});

test("a flat row whose rowActivation is 'none' has no activator and is not clickable, while the others are", async () => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    rowActivation: (row: Row) => (row.id === "b" ? "none" : "click"),
  });
  const refused = el.shadowRoot!.querySelector('tr[data-row-key="b"]')!;
  const allowed = el.shadowRoot!.querySelector('tr[data-row-key="a"]')!;
  expect(refused.querySelector(".row-activate")).toBeNull();
  expect(refused.classList.contains("clickable")).toBe(false);
  expect(allowed.querySelectorAll(".row-activate")).toHaveLength(1);
  expect(allowed.classList.contains("clickable")).toBe(true);
  allowed.querySelector<HTMLButtonElement>(".row-activate")!.click();
  expect(clicked).toEqual(["a"]);
});

test("a flat row whose rowActivation is 'toggle' has no activator and is not clickable", async () => {
  const el = await table({
    rowClick: (row: Row) => row.id,
    rowActivation: (row: Row) => (row.id === "b" ? "toggle" : "click"),
  });
  const toggling = el.shadowRoot!.querySelector('tr[data-row-key="b"]')!;
  expect(toggling.querySelector(".row-activate")).toBeNull();
  expect(toggling.classList.contains("clickable")).toBe(false);
  expect(el.shadowRoot!.querySelectorAll('tr[data-row-key="a"] .row-activate')).toHaveLength(1);
});

test("labels a row's activator 'Open row' when the consumer names none", async () => {
  const el = await table({ rowClick: (row: Row) => row.id });
  expect(el.shadowRoot!.querySelector(".row-activate")!.getAttribute("aria-label")).toBe(
    "Open row",
  );
});

test("an in-cell control's click is not also wired to the row activator", async () => {
  // A synthetic click proves wiring only; the next test's real click proves the layering.
  const clicked: string[] = [];
  const el = await table({ rowClick: (row: Row) => clicked.push(row.id) });
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[aria-label="Edit Bea"]')!.click();
  expect(clicked).toEqual([]);
});

test("paints the keyboard-focused clickable row from a token", async () => {
  const el = await table({ rowClick: (row: Row) => row.id });
  host.style.setProperty("--wt-color-surface-lifted", "rgb(30, 40, 50)");
  const activate = el.shadowRoot!.querySelector<HTMLButtonElement>(".row-activate")!;
  const cell = activate.closest("td")!;
  // Before focus, the cell paints no lifted background of its own.
  expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(30, 40, 50)");
  await userEvent.keyboard("{Tab}");
  activate.focus();
  expect(getComputedStyle(cell).backgroundColor).toBe("rgb(30, 40, 50)");
});

test("keeps a clickable row lifted when Tab reaches a shared button inside it", async () => {
  onTestFinished(() => commands.parkPointer());
  const el = await table({
    rowClick: (row: Row) => row.id,
    columns: [
      columns[0],
      {
        key: "actions",
        label: "Actions",
        pinned: "end",
        cell: () => html`<wt-button>Edit</wt-button>`,
      },
    ],
  });
  host.style.setProperty("--wt-color-surface-lifted", "rgb(30, 40, 50)");
  await commands.parkPointer();
  await userEvent.keyboard("{Tab}");
  el.shadowRoot!.querySelector<HTMLButtonElement>(".row-activate")!.focus();
  await userEvent.keyboard("{Tab}");
  const button = el.shadowRoot!.querySelector("tbody wt-button")!;
  expect(button.shadowRoot!.activeElement?.matches(":focus-visible")).toBe(true);
  for (const cell of button.closest("tr")!.querySelectorAll("td"))
    expect(getComputedStyle(cell).backgroundColor).toBe("rgb(30, 40, 50)");
  await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>(".row-activate")!);
  await userEvent.click(button);
  await commands.parkPointer();
  expect(button.shadowRoot!.activeElement?.matches(":focus-visible")).toBe(false);
  expect(getComputedStyle(button.closest("td")!).backgroundColor).not.toBe("rgb(30, 40, 50)");
  await userEvent.keyboard("{ArrowDown}");
  expect(button.shadowRoot!.activeElement?.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(button.closest("td")!).backgroundColor).toBe("rgb(30, 40, 50)");
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelectorAll(".row-activate")[1]);
  for (const cell of button.closest("tr")!.querySelectorAll("td"))
    expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(30, 40, 50)");
});

test("a real pointer click on an in-cell control does not fall through to the row activator", async () => {
  // The stretched activator overlays the whole row, so only a real pointer click, which hit-tests
  // on-screen position, shows whether the Edit button is lifted above it.
  const clicked: string[] = [];
  const el = await table({ rowClick: (row: Row) => clicked.push(row.id) });
  const edit = el.shadowRoot!.querySelector<HTMLButtonElement>('button[aria-label="Edit Bea"]')!;
  await userEvent.click(edit);
  expect(clicked).toEqual([]); // the click reached Edit, not the activator beneath it
});

test("a clickable row gets exactly one activator, and it sits in the row's first cell when that column does not opt out", async () => {
  const el = await table({ rowClick: (row: Row) => row.id });
  const firstRow = el.shadowRoot!.querySelector("tbody tr")!;
  expect(firstRow.querySelectorAll(".row-activate").length).toBe(1);
  expect(firstRow.querySelector("td")!.querySelector(".row-activate")).not.toBeNull();
});

test("a plain table tells every cell its row is a match, not an ancestor standing in for one", async () => {
  const seen: { key: string; context: { ancestorOnly: boolean } }[] = [];
  const recording = (key: string): DataTableColumn<Row> => ({
    key,
    label: key,
    cell: (row, context) => {
      seen.push({ key, context });
      return row.name;
    },
  });
  await table({
    rowClick: (row: Row) => row.id,
    columns: [recording("first"), recording("second")],
  });
  expect([...new Set(seen.map((entry) => entry.key))].sort()).toEqual(["first", "second"]);
  for (const entry of seen) expect(entry.context).toEqual({ ancestorOnly: false });
});

const choosable: DataTableColumn<Row>[] = [
  { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
  {
    key: "count",
    label: "Count",
    cell: (row) => row.count,
    sortValue: (row) => row.count,
    choosable: "shown",
  },
  {
    key: "extra",
    label: "Extra",
    cell: (row) => `x${row.id}`,
    searchValue: (row) => `extra-${row.id}`,
    choosable: "hidden",
  },
];

/** What the chooser helpers read, from a table of any row type. */
type AnyTable = Pick<WtDataTable, "shadowRoot" | "updateComplete">;

function headers(el: AnyTable): string[] {
  return [...el.shadowRoot!.querySelectorAll("thead th")].map((cell) => cell.textContent!.trim());
}

function chooserBoxes(el: AnyTable): HTMLInputElement[] {
  return [
    ...el.shadowRoot!.querySelectorAll<HTMLInputElement>(".columns-panel input[type=checkbox]"),
  ];
}

function chooserBox(el: AnyTable, key: string): HTMLInputElement {
  return el.shadowRoot!.querySelector<HTMLInputElement>(
    `.columns-panel input[data-column="${key}"]`,
  )!;
}

function trigger(el: AnyTable): HTMLButtonElement {
  return el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!;
}

function panel(el: AnyTable): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>(".columns-panel")!;
}

function chooserOpen(el: AnyTable): boolean {
  return (panel(el) as HTMLElement & { open: boolean }).open;
}

test("customise lists every column and fixes the first and pinned columns in place", async () => {
  const columns: DataTableColumn<Row>[] = [
    choosable[0]!,
    choosable[1]!,
    choosable[2]!,
    { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
  ];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const rows = [...panel(el).querySelectorAll<HTMLElement>("[data-column-row]")];
  expect(rows.map((row) => row.dataset.columnRow)).toEqual(["name", "count", "extra", "actions"]);
  expect(rows[0]!.querySelector("[data-reorder]")).toBeNull();
  expect(rows[1]!.querySelector("[data-reorder]")).not.toBeNull();
  expect(rows[3]!.querySelector("[data-reorder]")).toBeNull();
  expect(chooserBox(el, "name")).toBeNull();
  expect(chooserBox(el, "actions")).toBeNull();
});

test("a movable column without a visibility choice has a muted label", async () => {
  const columns: DataTableColumn<Row>[] = [
    choosable[0]!,
    choosable[1]!,
    { key: "id", label: "ID", cell: (row) => row.id },
  ];
  const el = await table({ columns });
  el.style.setProperty("--wt-color-text-muted", "rgb(71, 83, 97)");
  await el.updateComplete;
  const row = panel(el).querySelector<HTMLElement>('[data-column-row="id"]')!;
  expect(row.querySelector("[data-reorder]")).not.toBeNull();
  expect(chooserBox(el, "id")).toBeNull();
  expect(getComputedStyle(row.querySelector(".column-name")!).color).toBe("rgb(71, 83, 97)");
});

test("the eye icon reflects column visibility and its toggle names the action", async () => {
  const el = await table({ columns: choosable });
  await userEvent.click(trigger(el));
  const eye = () => chooserBox(el, "extra").closest("label")!.querySelector("wt-icon")!;
  expect(eye().getAttribute("name")).toBe("eye-closed");
  expect(chooserBox(el, "extra").getAttribute("aria-label")).toBe("Show Extra");
  await choose(el, "extra");
  expect(eye().getAttribute("name")).toBe("eye-open");
  expect(chooserBox(el, "extra").getAttribute("aria-label")).toBe("Hide Extra");
});

test("Customise actions use the shared buttons", async () => {
  const el = await table({ columns: choosable });
  const actions = [...panel(el).querySelectorAll("[slot=footer]")];
  expect(actions.map((action) => action.tagName)).toEqual(["WT-BUTTON", "WT-BUTTON"]);
  expect(actions.map((action) => action.textContent!.trim())).toEqual(["Restore defaults", "Done"]);
});

test("keyboard reordering changes the table and keeps the row menu last", async () => {
  const columns: DataTableColumn<Row>[] = [
    choosable[0]!,
    choosable[1]!,
    { ...choosable[2]!, choosable: "shown" },
    { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
  ];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const handle = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  handle.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Extra", "Count", "Actions"]);
  expect(panel(el).querySelector('[data-reorder="extra"]')).toBe(el.shadowRoot!.activeElement);
  expect(panel(el).querySelector('[role="status"]')?.textContent).toContain("2");
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count", "Extra", "Actions"]);
});

test("repeated ArrowDown moves keep focus on the moved column's handle", async () => {
  const columns: DataTableColumn<Row>[] = [
    choosable[0]!,
    choosable[1]!,
    { ...choosable[2]!, choosable: "shown" },
    { key: "id", label: "ID", cell: (row) => row.id, choosable: "shown" },
    { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
  ];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const handle = panel(el).querySelector<HTMLButtonElement>('[data-reorder="count"]')!;
  handle.focus();
  await userEvent.keyboard("{ArrowDown}");
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Extra", "Count", "ID", "Actions"]);
  expect(el.shadowRoot!.activeElement).toBe(handle);
  await userEvent.keyboard("{ArrowDown}");
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Extra", "ID", "Count", "Actions"]);
  expect(el.shadowRoot!.activeElement).toBe(handle);
});

test("the position announcement is available to assistive technology without adding a visible row", async () => {
  const el = await table({ columns: choosable });
  await userEvent.click(trigger(el));
  const status = panel(el).querySelector<HTMLElement>('[role="status"]')!;
  expect(status.getAttribute("aria-live")).toBe("polite");
  expect(status.getBoundingClientRect().width).toBeLessThanOrEqual(1);
});

test("Restore defaults resets the declared order and column visibility", async () => {
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns, viewKey: "test.restore-defaults" });
  await userEvent.click(trigger(el));
  panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  await choose(el, "count");
  expect(headers(el)).toEqual(["Name", "Extra"]);
  panel(el).querySelector<HTMLButtonElement>("[data-restore-columns]")!.click();
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  expect(chooserBox(el, "count").checked).toBe(true);
  expect(localStorage.getItem("test.restore-defaults:column-order")).toBeNull();
  expect(localStorage.getItem("test.restore-defaults:columns")).toBeNull();
  const again = await table({ columns, viewKey: "test.restore-defaults" });
  expect(headers(again)).toEqual(["Name", "Count", "Extra"]);
});

test("a moved column's order is stored and restored on the next table", async () => {
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns, viewKey: "test.moved-order" });
  await userEvent.click(trigger(el));
  panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!.focus();
  await userEvent.keyboard("{ArrowUp}");
  expect(localStorage.getItem("test.moved-order:column-order")).toBe('["extra","count"]');
  const again = await table({ columns, viewKey: "test.moved-order" });
  expect(headers(again)).toEqual(["Name", "Extra", "Count"]);
});

test("a stored order ignores removed columns and inserts new ones in their declared place", async () => {
  localStorage.setItem("test.order:column-order", JSON.stringify(["extra", "removed", "count"]));
  const columns = [
    choosable[0]!,
    choosable[1]!,
    { key: "new", label: "New", cell: (row: Row) => row.name, choosable: "shown" as const },
    { ...choosable[2]!, choosable: "shown" as const },
  ];
  const el = await table({ columns, viewKey: "test.order" });
  expect(headers(el)).toEqual(["Name", "Extra", "Count", "New"]);
});

test("a new column declared before stored columns keeps its declared place", async () => {
  localStorage.setItem("test.new-before:column-order", '["extra","count"]');
  const columns = [
    choosable[0]!,
    { key: "new", label: "New", cell: (row: Row) => row.id },
    choosable[1]!,
    { ...choosable[2]!, choosable: "shown" as const },
  ];
  const el = await table({ columns, viewKey: "test.new-before" });
  expect(headers(el)).toEqual(["Name", "New", "Extra", "Count"]);
});

test("dragging a column handle moves it to the pointed movable row", async () => {
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const source = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  const destination = panel(el).querySelector<HTMLElement>('[data-column-row="count"]')!;
  const start = source.getBoundingClientRect();
  const end = destination.getBoundingClientRect();
  source.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      bubbles: true,
      composed: true,
      clientX: start.x + start.width / 2,
      clientY: start.y + start.height / 2,
    }),
  );
  document.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      bubbles: true,
      clientX: end.x + end.width / 2,
      clientY: end.y + end.height / 2,
    }),
  );
  document.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      bubbles: true,
      clientX: end.x + end.width / 2,
      clientY: end.y + end.height / 2,
    }),
  );
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Extra", "Count"]);
});

const dragColumns: DataTableColumn<Row>[] = [
  choosable[0]!,
  ...["m1", "m2", "m3", "m4"].map((key) => ({
    key,
    label: key.toUpperCase(),
    cell: () => key,
    choosable: "shown" as const,
  })),
  { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
];

function columnRow(el: AnyTable, key: string): HTMLElement {
  return panel(el).querySelector<HTMLElement>(`[data-column-row="${key}"]`)!;
}

function columnRests(el: AnyTable): Record<string, DOMRect> {
  return Object.fromEntries(
    [...panel(el).querySelectorAll<HTMLElement>("[data-column-row]")].map((row) => [
      row.dataset.columnRow!,
      row.getBoundingClientRect(),
    ]),
  );
}

/** Grabs `key`'s handle at its centre and returns the pointer's starting point. */
function grabColumn(el: AnyTable, key: string, pointerId: number): { x: number; y: number } {
  const handle = panel(el).querySelector<HTMLElement>(`[data-reorder="${key}"]`)!;
  const box = handle.getBoundingClientRect();
  const point = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  handle.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId,
      button: 0,
      bubbles: true,
      composed: true,
      clientX: point.x,
      clientY: point.y,
    }),
  );
  return point;
}

function sendColumnPointer(type: string, pointerId: number, x: number, y: number): void {
  document.dispatchEvent(new PointerEvent(type, { pointerId, clientX: x, clientY: y }));
}

test("rows passed by a dragged column slide out of the landing gap and return on cancel", async () => {
  const el = await table({ columns: dragColumns });
  await userEvent.click(trigger(el));
  const rest = columnRests(el);
  const height = rest.m1!.height;
  const start = grabColumn(el, "m1", 11);
  const y = rest.m3!.top + rest.m3!.height / 2;
  sendColumnPointer("pointermove", 11, start.x, y);
  await el.updateComplete;
  const copy = panel(el).querySelector<HTMLElement>(".drag-copy")!;
  const before = copy.getBoundingClientRect();
  for (const key of ["m2", "m3"]) {
    expect(getComputedStyle(columnRow(el, key)).transitionDuration).not.toBe("0s");
  }
  await vi.waitFor(() => {
    expect(columnRow(el, "m2").getBoundingClientRect().top).toBeCloseTo(rest.m2!.top - height, 0);
    expect(columnRow(el, "m3").getBoundingClientRect().top).toBeCloseTo(rest.m3!.top - height, 0);
  });
  for (const key of ["name", "m4", "actions"]) {
    expect(columnRow(el, key).getBoundingClientRect().top).toBeCloseTo(rest[key]!.top, 0);
    expect(columnRow(el, key).hasAttribute("data-dragging")).toBe(false);
  }
  sendColumnPointer("pointermove", 11, start.x + 12, y + 8);
  const after = copy.getBoundingClientRect();
  expect(after.top - before.top).toBeCloseTo(8, 0);
  expect(after.left).toBeCloseTo(before.left, 0);
  document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 11 }));
  await el.updateComplete;
  expect(copy.isConnected).toBe(false);
  for (const key of Object.keys(rest)) {
    const row = columnRow(el, key);
    expect(row.hasAttribute("data-dragging")).toBe(false);
    expect(row.style.transform).toBe("");
  }
  await vi.waitFor(() => {
    for (const key of Object.keys(rest)) {
      expect(columnRow(el, key).getBoundingClientRect().top).toBeCloseTo(rest[key]!.top, 0);
    }
  });
  expect(headers(el)).toEqual(["Name", "M1", "M2", "M3", "M4", "Actions"]);
});

test("releasing a lifted column row moves the column once and lands every row in the new order", async () => {
  const el = await table({ columns: dragColumns, viewKey: "test.lifted-drop" });
  onTestFinished(() => localStorage.removeItem("test.lifted-drop:column-order"));
  const changes: string[][] = [];
  el.addEventListener("wt-columns-change", (event) =>
    changes.push((event as CustomEvent<{ shown: string[] }>).detail.shown),
  );
  await userEvent.click(trigger(el));
  const rest = columnRests(el);
  const start = grabColumn(el, "m1", 13);
  const y = rest.m3!.top + rest.m3!.height / 2;
  sendColumnPointer("pointermove", 13, start.x, y);
  sendColumnPointer("pointerup", 13, start.x, y);
  await el.updateComplete;
  expect(changes).toEqual([["name", "m2", "m3", "m1", "m4", "actions"]]);
  expect(localStorage.getItem("test.lifted-drop:column-order")).toBe('["m2","m3","m1","m4"]');
  expect(headers(el)).toEqual(["Name", "M2", "M3", "M1", "M4", "Actions"]);
  for (const key of Object.keys(rest)) {
    const row = columnRow(el, key);
    expect(row.hasAttribute("data-dragging")).toBe(false);
    expect(row.style.transform).toBe("");
  }
  await vi.waitFor(() => {
    expect(columnRow(el, "m2").getBoundingClientRect().top).toBeCloseTo(rest.m1!.top, 0);
    expect(columnRow(el, "m3").getBoundingClientRect().top).toBeCloseTo(rest.m2!.top, 0);
    expect(columnRow(el, "m1").getBoundingClientRect().top).toBeCloseTo(rest.m3!.top, 0);
    expect(columnRow(el, "m4").getBoundingClientRect().top).toBeCloseTo(rest.m4!.top, 0);
  });
});

test("a dragged column's copy stays within the movable rows and its gap returns outside the list", async () => {
  const el = await table({ columns: dragColumns });
  await userEvent.click(trigger(el));
  const rest = columnRests(el);
  const start = grabColumn(el, "m2", 14);
  const dragged = columnRow(el, "m2");
  sendColumnPointer("pointermove", 14, start.x, 1);
  await el.updateComplete;
  expect(dragged.hasAttribute("data-dragging")).toBe(true);
  const copy = panel(el).querySelector<HTMLElement>(".drag-copy")!;
  expect(Number.parseFloat(copy.style.top)).toBeCloseTo(rest.m1!.top, 0);
  expect(dragged.getBoundingClientRect().top).toBeCloseTo(rest.m2!.top, 0);
  expect(columnRow(el, "m1").style.transform).toBe("");
  sendColumnPointer("pointermove", 14, start.x, innerHeight - 1);
  expect(Number.parseFloat(copy.style.top) + copy.offsetHeight).toBeCloseTo(rest.m4!.bottom, 0);
  expect(dragged.getBoundingClientRect().top).toBeCloseTo(rest.m2!.top, 0);
  expect(columnRow(el, "m4").style.transform).toBe("");
  sendColumnPointer("pointerup", 14, start.x, innerHeight - 1);
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "M1", "M2", "M3", "M4", "Actions"]);
});

test("under reduced motion the passed column rows move at once while the copy still follows the pointer", async () => {
  await commands.emulateReducedMotion("reduce");
  try {
    const el = await table({ columns: dragColumns });
    await userEvent.click(trigger(el));
    const rest = columnRests(el);
    const height = rest.m1!.height;
    const start = grabColumn(el, "m1", 15);
    const y = rest.m3!.top + rest.m3!.height / 2;
    sendColumnPointer("pointermove", 15, start.x, y);
    for (const key of ["m2", "m3"]) {
      const row = columnRow(el, key);
      expect(getComputedStyle(row).transitionDuration).toBe("0s");
      expect(row.getBoundingClientRect().top).toBeCloseTo(rest[key]!.top - height, 0);
    }
    const copy = panel(el).querySelector(".drag-copy")!.getBoundingClientRect();
    expect(copy.top + copy.height / 2).toBeCloseTo(y, 0);
    document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 15 }));
  } finally {
    await commands.emulateReducedMotion(null);
  }
});

test("a secondary pointer cannot start a column drag", async () => {
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const source = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  const target = panel(el).querySelector<HTMLElement>('[data-column-row="count"]')!;
  const y = target.getBoundingClientRect().top + 1;
  source.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 3, button: 2, bubbles: true }));
  document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 3, clientY: y }));
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 3, clientY: y }));
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  expect(document.body.style.cursor).not.toBe("grabbing");
});

test("a short pointer movement and another pointer cannot reorder a column", async () => {
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const source = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  const target = panel(el).querySelector<HTMLElement>('[data-column-row="count"]')!;
  const startY = source.getBoundingClientRect().top + 1;
  const targetY = target.getBoundingClientRect().top + 1;
  source.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 4, button: 0, clientY: startY }),
  );
  document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 4, clientY: startY + 1 }));
  expect(document.body.style.cursor).not.toBe("grabbing");
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 4, clientY: targetY }));
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  source.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 5, button: 0, clientY: startY }),
  );
  document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 6, clientY: targetY }));
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 6, clientY: targetY }));
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 5, clientY: targetY }));
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  expect(document.body.style.cursor).not.toBe("grabbing");
});

test("canceling a column drag restores the page cursor and permits a later drag", async () => {
  const originalCursor = document.body.style.cursor;
  onTestFinished(() => {
    document.body.style.cursor = originalCursor;
  });
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const source = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  const target = panel(el).querySelector<HTMLElement>('[data-column-row="count"]')!;
  const startY = source.getBoundingClientRect().top + 1;
  const targetBox = target.getBoundingClientRect();
  const targetY = targetBox.top + 1;
  const targetX = targetBox.left + targetBox.width / 2;
  document.body.style.cursor = "crosshair";
  source.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 7, button: 0, clientY: startY }),
  );
  document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, clientY: targetY }));
  expect(document.body.style.cursor).toBe("grabbing");
  document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 7 }));
  expect(document.body.style.cursor).toBe("crosshair");
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  source.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 8, button: 0, clientY: startY }),
  );
  document.dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 8, clientX: targetX, clientY: targetY }),
  );
  document.dispatchEvent(
    new PointerEvent("pointerup", { pointerId: 8, clientX: targetX, clientY: targetY }),
  );
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Extra", "Count"]);
  expect(document.body.style.cursor).toBe("crosshair");
});

test("dropping outside the Customise dialog leaves column order unchanged", async () => {
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const source = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  const target = panel(el).querySelector<HTMLElement>('[data-column-row="count"]')!;
  const start = source.getBoundingClientRect();
  const end = target.getBoundingClientRect();
  source.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 9,
      button: 0,
      clientX: start.left + start.width / 2,
      clientY: start.top + start.height / 2,
    }),
  );
  document.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 9,
      clientX: end.left + end.width / 2,
      clientY: end.top + end.height / 2,
    }),
  );
  document.dispatchEvent(
    new PointerEvent("pointerup", {
      pointerId: 9,
      clientX: 1,
      clientY: end.top + end.height / 2,
    }),
  );
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
});

test("Escape during a column drag restores the page cursor", async () => {
  const originalCursor = document.body.style.cursor;
  onTestFinished(() => {
    document.body.style.cursor = originalCursor;
  });
  const columns = [choosable[0]!, choosable[1]!, { ...choosable[2]!, choosable: "shown" as const }];
  const el = await table({ columns });
  await userEvent.click(trigger(el));
  const source = panel(el).querySelector<HTMLButtonElement>('[data-reorder="extra"]')!;
  const start = source.getBoundingClientRect();
  source.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 10,
      button: 0,
      clientY: start.top + start.height / 2,
    }),
  );
  document.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 10,
      clientY: start.top + start.height / 2 + 6,
    }),
  );
  expect(document.body.style.cursor).toBe("grabbing");
  await userEvent.keyboard("{Escape}");
  expect(chooserOpen(el)).toBe(false);
  expect(document.body.style.cursor).toBe(originalCursor);
});

/** Collects uncaught errors for the rest of the test instead of letting them fail the run. */
function collectErrors(): string[] {
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.message);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  onTestFinished(() => window.removeEventListener("error", onError));
  return errors;
}

function expectNoDisplacedColumnRow(el: AnyTable): void {
  for (const row of el.shadowRoot!.querySelectorAll<HTMLElement>("[data-column-row]")) {
    expect(row.hasAttribute("data-dragging")).toBe(false);
    expect(row.hasAttribute("data-sliding")).toBe(false);
    expect(row.style.transform).toBe("");
  }
}

test.each([
  ["removes", false],
  ["removes", true],
  ["fixes", false],
  ["fixes", true],
  ["withdraws the chooser from", true],
] as const)(
  "a columns update that %s the dragged column cancels the drag cleanly (lifted: %s)",
  async (change, lifted) => {
    const originalCursor = document.body.style.cursor;
    const el = await table({ columns: dragColumns });
    await userEvent.click(trigger(el));
    const errors = collectErrors();
    const rest = columnRests(el);
    const start = grabColumn(el, "m1", 16);
    const y = rest.m3!.top + rest.m3!.height / 2;
    if (lifted) {
      sendColumnPointer("pointermove", 16, start.x, y);
      expect(columnRow(el, "m1").hasAttribute("data-dragging")).toBe(true);
      expect(document.body.style.cursor).toBe("grabbing");
    }
    el.columns = dragColumns.flatMap((column) =>
      change === "withdraws the chooser from"
        ? [{ ...column, choosable: undefined }]
        : column.key !== "m1"
          ? [column]
          : change === "removes"
            ? []
            : [{ ...column, pinned: "end" as const }],
    );
    await el.updateComplete;
    expect(document.body.style.cursor).toBe(originalCursor);
    expectNoDisplacedColumnRow(el);
    const order = headers(el);
    sendColumnPointer("pointermove", 16, start.x, y + 8);
    expect(errors).toEqual([]);
    expect(document.body.style.cursor).toBe(originalCursor);
    expectNoDisplacedColumnRow(el);
    sendColumnPointer("pointerup", 16, start.x, y + 8);
    await el.updateComplete;
    expect(errors).toEqual([]);
    expect(headers(el)).toEqual(order);
  },
);

test("a columns update that keeps the movable rows leaves a column drag running", async () => {
  const el = await table({ columns: dragColumns });
  await userEvent.click(trigger(el));
  const rest = columnRests(el);
  const start = grabColumn(el, "m1", 17);
  const y = rest.m3!.top + rest.m3!.height / 2;
  sendColumnPointer("pointermove", 17, start.x, y);
  el.columns = dragColumns.map((column) => ({ ...column }));
  await el.updateComplete;
  sendColumnPointer("pointermove", 17, start.x, y + 2);
  expect(columnRow(el, "m1").hasAttribute("data-dragging")).toBe(true);
  expect(document.body.style.cursor).toBe("grabbing");
  sendColumnPointer("pointerup", 17, start.x, y + 2);
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "M2", "M3", "M1", "M4", "Actions"]);
});

test("a column drag whose row has left the dialog ends instead of throwing", async () => {
  const originalCursor = document.body.style.cursor;
  const el = await table({ columns: dragColumns });
  await userEvent.click(trigger(el));
  const errors = collectErrors();
  const rest = columnRests(el);
  const start = grabColumn(el, "m1", 18);
  const y = rest.m3!.top + rest.m3!.height / 2;
  sendColumnPointer("pointermove", 18, start.x, y);
  columnRow(el, "m1").remove();
  sendColumnPointer("pointermove", 18, start.x, y + 8);
  expect(errors).toEqual([]);
  expect(document.body.style.cursor).toBe(originalCursor);
  expectNoDisplacedColumnRow(el);
});

async function choose(el: AnyTable, key: string): Promise<void> {
  chooserBox(el, key).click();
  await el.updateComplete;
}

test("no column chooser is drawn when no column is choosable", async () => {
  const el = await table({ searchable: true });
  expect(el.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
  expect(el.shadowRoot!.querySelector(".columns-panel")).toBeNull();
});

test("a choosable column starts shown or hidden as it asks, and an unchoosable one is listed but fixed", async () => {
  const cols: DataTableColumn<Row>[] = [
    ...choosable,
    { key: "id", label: "ID", cell: (row) => row.id, choosable: "shown" },
  ];
  const el = await table({ columns: cols });
  expect(headers(el)).toEqual(["Name", "Count", "ID"]);
  expect(rowText(el)).toEqual(["Bea2b", "Ada10a"]);
  expect(
    chooserBoxes(el).map((box) =>
      box.closest(".column-choice")!.querySelector(".column-name")!.textContent!.trim(),
    ),
  ).toEqual(["Count", "Extra", "ID"]);
  expect(chooserBox(el, "name")).toBeNull();
  expect(chooserBoxes(el).map((box) => box.checked)).toEqual([true, false, true]);
  expect(chooserBoxes(el).map((box) => box.name)).toEqual([
    "count-column",
    "extra-column",
    "id-column",
  ]);
  expect(chooserBoxes(el).map((box) => box.disabled)).toEqual([false, false, false]);
});

test("the chooser sits at the toolbar's trailing end, after the filters", async () => {
  const cols: DataTableColumn<RowS>[] = [
    withStatus[0]!,
    { ...withStatus[1]!, choosable: "shown" },
    { key: "id", label: "ID", cell: (r: RowS) => r.id },
  ];
  const el = await tableS({ columns: cols });
  el.style.width = "600px";
  await el.updateComplete;
  const toolbar = el.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
  const filter = el.shadowRoot!.querySelector(".table-filter")!.getBoundingClientRect();
  const button = trigger(el).getBoundingClientRect();
  expect(button.right).toBeGreaterThanOrEqual(toolbar.right - 8);
  expect(filter.right).toBeLessThan(button.left - 100);
});

test("the chooser draws in the toolbar even with no search box or filter", async () => {
  const el = await table({ columns: choosable });
  const toolbar = el.shadowRoot!.querySelector(".table-toolbar")!;
  expect(toolbar.querySelector(".columns-trigger")).not.toBeNull();
  expect(toolbar.querySelector(".table-search")).toBeNull();
  expect(toolbar.querySelector(".table-filters")).toBeNull();
});

test("the chooser's icon button and dialog read their accessible names", async () => {
  const el = await table({ columns: choosable });
  expect(trigger(el).getAttribute("aria-label")).toBe("Customise columns");
  expect(trigger(el).querySelector("wt-icon")).not.toBeNull();
  expect(panel(el).getAttribute("heading")).toBe("Customise");
  el.customiseColumnsLabel = "Personalizar columnas";
  el.customiseLabel = "Personalizar";
  await el.updateComplete;
  expect(trigger(el).getAttribute("aria-label")).toBe("Personalizar columnas");
  expect(panel(el).getAttribute("heading")).toBe("Personalizar");
});

test("ticking a hidden column shows its header and cells, and unticking hides them again", async () => {
  const el = await table({ columns: choosable });
  await choose(el, "extra");
  expect(chooserBox(el, "extra").checked).toBe(true);
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  expect(rowText(el)).toEqual(["Bea2xb", "Ada10xa"]);
  await choose(el, "count");
  expect(chooserBox(el, "count").checked).toBe(false);
  expect(headers(el)).toEqual(["Name", "Extra"]);
  expect(rowText(el)).toEqual(["Beaxb", "Adaxa"]);
});

test("a selectable table keeps its selection column while columns are hidden", async () => {
  const el = await table({ columns: choosable, selectable: true, selected: [] });
  await choose(el, "extra");
  await choose(el, "count");
  expect(headers(el)).toEqual(["", "Name", "Extra"]);
  expect(el.shadowRoot!.querySelector("thead th.select [data-test=select-all]")).not.toBeNull();
  const firstRow = el.shadowRoot!.querySelector('tbody tr[data-row-key="b"]')!;
  expect([...firstRow.querySelectorAll("td")].map((cell) => cell.textContent!.trim())).toEqual([
    "",
    "Bea",
    "xb",
  ]);
});

test("a clickable table keeps its first column and its row activator", async () => {
  localStorage.setItem("test.clickable-first:columns", JSON.stringify({ count: false }));
  const cols: DataTableColumn<Row>[] = [
    { ...choosable[1]! },
    { key: "name", label: "Name", cell: (row) => row.name },
  ];
  const el = await table({
    columns: cols,
    rowClick: (row: Row) => row.id,
    viewKey: "test.clickable-first",
  });
  const cells = el.shadowRoot!.querySelectorAll('tbody tr[data-row-key="b"] td');
  expect(cells.length).toBe(2);
  expect(cells[0]!.querySelector(".row-activate")).not.toBeNull();
});

const choosableTree: DataTableColumn<TreeRow>[] = [
  { ...treeColumns[0]!, choosable: "shown" },
  { key: "code", label: "Code", cell: (row) => row.id, choosable: "hidden" },
];

test("a tree keeps its first column and toggle while other columns are chosen", async () => {
  const cols: DataTableColumn<TreeRow>[] = [
    ...choosableTree,
    { key: "other", label: "Other", cell: (row) => row.id, choosable: "shown" },
  ];
  const el = await treeTable({ columns: cols, selectable: true, selected: [] });
  expect(headers(el)).toEqual(["", "Name", "Other"]);
  await choose(el, "code");
  expect(headers(el)).toEqual(["", "Name", "Code", "Other"]);
  expect(chooserBox(el, "name")).toBeNull();
  expect(headers(el)).toEqual(["", "Name", "Code", "Other"]);
  const cells = [...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="food"] td')];
  expect(cells.length).toBe(4);
  expect(cells[0]!.classList.contains("select")).toBe(true);
  expect(cells[1]!.querySelector("button.tree-toggle")).not.toBeNull();
  expect(cells[1]!.textContent!.trim()).toContain("Food");
  expect(cells[1]!.getAttribute("role")).toBe("gridcell");
});

test("a tree without selection hides a chosen column's header and cells", async () => {
  const el = await treeTable({
    columns: [...choosableTree, { key: "other", label: "Other", cell: (row) => row.id }],
  });
  await choose(el, "code");
  expect(headers(el)).toEqual(["Name", "Code", "Other"]);
  expect(
    [...el.shadowRoot!.querySelectorAll('tr[data-row-key="eggs"] td')].map((cell) =>
      cell.textContent!.trim(),
    ),
  ).toEqual(["Eggs", "eggs", "eggs"]);
});

test("temporarily hidden columns keep the person's sort active", async () => {
  const el = await table({
    sortKey: "count",
    sortDirection: "descending",
    layoutHiddenColumns: ["count"],
  });
  expect(headers(el)).toEqual(["Name", "Actions"]);
  expect(el.isColumnShown("count")).toBe(false);
  expect(rowText(el)).toEqual(["AdaEdit", "BeaEdit"]);

  el.layoutHiddenColumns = undefined;
  await el.updateComplete;
  expect(el.isColumnShown("count")).toBe(true);
  expect(rowText(el)).toEqual(["Ada10Edit", "Bea2Edit"]);
});

const phoneList = {
  columns: [
    columns[0]!,
    columns[1]!,
    {
      key: "actions",
      label: "Actions",
      pinned: "end" as const,
      cell: (row: Row) =>
        html`<wt-row-actions label=${`Actions for ${row.name}`}
          ><button>Edit</button></wt-row-actions
        >`,
    },
  ],
  phoneRow: (row: Row) => ({ title: row.name, end: `${row.count} in stock`, detail: "Kitchen" }),
};

test("draws compact rows on the first frame and keeps their actions and sort heading in reach", async () => {
  await inWindow(390, 844, async () => {
    const el = await table(phoneList);
    const root = el.shadowRoot!;
    const head = root.querySelector("thead")!;
    const row = root.querySelector('tbody tr[data-row-key="b"]')!;
    expect(rowText(el)).toEqual(["Bea2instockKitchenEdit", "Ada10instockKitchenEdit"]);
    expect(headers(el)).toEqual(["Name", "Actions"]);
    expect(head.getBoundingClientRect().height).toBeLessThanOrEqual(1);
    expect(getComputedStyle(head).display).not.toBe("none");
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const sort = head.querySelector("button")!;
    scroll.focus();
    await userEvent.tab();
    expect(head.getBoundingClientRect().height).toBeGreaterThan(1);
    expect(root.activeElement).toBe(sort);
    const menu = row.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!;
    expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(390);
    expect(menu.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(row.getBoundingClientRect().height).toBeLessThanOrEqual(64);
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    const title = row.querySelector<HTMLElement>('[part="phone-row-title"]')!;
    const end = row.querySelector<HTMLElement>('[part="phone-row-end"]')!;
    const detail = row.querySelector<HTMLElement>('[part="phone-row-detail"]')!;
    expect(getComputedStyle(title).fontWeight).toBe("600");
    expect(end.getBoundingClientRect().left).toBeGreaterThan(title.getBoundingClientRect().right);
    expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      title.getBoundingClientRect().bottom,
    );
    expect(parseFloat(getComputedStyle(detail).fontSize)).toBeLessThan(
      parseFloat(getComputedStyle(title).fontSize),
    );
  });
});

const handleColumn = {
  key: "handle",
  label: "Actions",
  pinned: "end" as const,
  cell: () => html`<wt-button>Mark handled</wt-button>`,
};
const withHandle = (column: DataTableColumn<Row>) => ({
  ...phoneList,
  columns: [columns[0]!, columns[1]!, column],
});
const pinnedCells = (el: WtDataTable<Row>) =>
  el.shadowRoot!.querySelectorAll('tbody tr[data-row-key="b"] td[data-pinned="end"]');

test("leaves a pinned column marked for it out of a phone row, and pins it at the end of the wide table", async () => {
  await inWindow(390, 844, async () => {
    const el = await table(withHandle({ ...handleColumn, hiddenOnPhone: true }));
    expect(el.hasAttribute("phone-rows")).toBe(true);
    expect(headers(el)).toEqual(["Name"]);
    expect(el.shadowRoot!.querySelector("tbody wt-button")).toBeNull();
    expect(pinnedCells(el)).toHaveLength(0);

    await page.viewport(1000, 844);
    await expect.poll(() => el.hasAttribute("phone-rows")).toBe(false);
    await el.updateComplete;
    expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
    expect(pinnedCells(el)).toHaveLength(1);
    expect(pinnedCells(el)[0]!.querySelector("wt-button")).not.toBeNull();
  });
});

test("keeps a pinned column without the mark beside a phone row's details", async () => {
  await inWindow(390, 844, async () => {
    const el = await table(withHandle(handleColumn));
    expect(headers(el)).toEqual(["Name", "Actions"]);
    expect(pinnedCells(el)).toHaveLength(1);
  });
});

test("a phone branch opens from its detail control while the row keeps its own action", async () => {
  await inWindow(390, 844, async () => {
    const rowClick = vi.fn();
    const el = await table({
      ...phoneList,
      rowParent: (row) => (row.id === "a" ? "b" : null),
      initiallyCollapsed: true,
      rowClick,
      phoneRow: (row) => ({
        title: row.name,
        disclosure:
          row.id === "b"
            ? { label: "1 member", detail: "On duty", description: row.name }
            : undefined,
      }),
    });
    const root = el.shadowRoot!;
    const parent = root.querySelector('tr[data-row-key="b"]')!;
    const toggle = parent.querySelector<HTMLElement>('[part="phone-row-toggle"]')!;
    expect(toggle).not.toBeNull();
    const button = toggle.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(toggle.querySelector("wt-icon")!).color).toBe(
      getComputedStyle(button).color,
    );
    expect(button).toHaveAccessibleDescription("Bea");
    const child = () => root.querySelector('tr[data-row-key="a"]');
    expect(child()).toBeNull();
    const rawClick = vi.fn();
    el.addEventListener("click", rawClick);
    await userEvent.click(button);
    await el.updateComplete;
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(child()?.textContent).toContain("Ada");
    expect(rowClick).not.toHaveBeenCalled();
    expect(rawClick).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowLeft}");
    await el.updateComplete;
    expect(child()).toBeNull();

    el.rowActivation = () => "toggle";
    await el.updateComplete;
    expect(parent.querySelector('[part="phone-row-toggle"]')).toBeNull();
    expect(parent.querySelector('.row-activate[aria-expanded="false"]')).not.toBeNull();
    el.rows = rows.filter(({ id }) => id === "b");
    await el.updateComplete;
    expect(parent.querySelector('[part="phone-row-toggle"]')).toBeNull();
    expect(parent.textContent).toContain("1 member");
    expect(parent.textContent).toContain("On duty");
  });
});

test("phone summaries receive the tree cell context after filtering and searching", async () => {
  await inWindow(390, 844, async () => {
    const el = await a461Table({
      columns: [
        {
          ...treeColumns[0]!,
          filter: {
            label: "Item",
            allLabel: "All",
            value: (row) => row.id,
            options: [{ value: "iced", label: "Iced coffee" }],
          },
        },
      ],
      searchTerm: "",
      filterCandidates: (rows) => rows,
      rowJoinsParent: (row) => row.id === "iced",
      phoneRow: (row, context) => ({
        title: row.name,
        detail: context.searchRoot ? "Search result" : undefined,
        end: context.ancestorOnly
          ? context.filterMatches?.map(({ id }) => id).join(", ")
          : undefined,
      }),
    });
    const row = (key: string) => el.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!;
    el.chooseFilter("name", ["iced"]);
    await el.updateComplete;
    expect(row("coffee")?.querySelector('[part="phone-row-end"]')?.textContent).toBe("iced");
    el.searchTerm = "coffee";
    await el.updateComplete;
    expect(row("iced")?.querySelector('[part="phone-row-detail"]')?.textContent).toBe(
      "Search result",
    );
  });
});

test("keeps wrapped phone disclosure details clear of the tap target and row divider", async () => {
  await inWindow(320, 844, async () => {
    const el = await table({
      ...phoneList,
      rowParent: (row) => (row.id === "a" ? "b" : null),
      initiallyCollapsed: true,
      phoneRow: (row) => ({
        title: row.name,
        disclosure:
          row.id === "b"
            ? { label: "24 variantes", detail: html`<span data-status>· 12 no disponibles</span>` }
            : undefined,
      }),
    });
    el.style.setProperty("--wt-font-size-sm", "1.5rem");
    const row = el.shadowRoot!.querySelector('tr[data-row-key="b"]')!;
    const toggle = row.querySelector('[part="phone-row-toggle"]')!;
    const button = toggle.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    const status = row.querySelector("[data-status]")!.getBoundingClientRect();
    expect(status.top).toBeGreaterThanOrEqual(button.bottom);
    const padding = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
    expect(row.getBoundingClientRect().bottom - status.bottom).toBeGreaterThanOrEqual(padding);
  });
});

test("keeping a single filtered result leaves compact rows at the table's width", async () => {
  await inWindow(390, 844, async () => {
    const name = {
      ...phoneList.columns[0]!,
      filter: {
        label: "Name",
        allLabel: "Any name",
        value: (row: Row) => row.id,
        options: [{ value: "b", label: "Bea" }],
      },
    };
    const el = await table({ ...phoneList, columns: [name, ...phoneList.columns.slice(1)] });
    const root = el.shadowRoot!;
    const summaryWidth = () =>
      root.querySelector('[part="phone-row-top"]')!.getBoundingClientRect().width;
    const before = summaryWidth();
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    await chooseOption(root.querySelector("wt-combobox")!, "b");
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-close")!);
    await el.updateComplete;
    expect(rowText(el)).toEqual(["Bea2instockKitchenEdit"]);
    expect(summaryWidth()).toBeCloseTo(before, 0);
  });
});

test("wraps unbroken summary text without covering the row menus", async () => {
  await inWindow(390, 844, async () => {
    const longName = "LemonMintHibiscus".repeat(10);
    const phoneRow = (row: Row) => ({ title: row.name, end: "Ready", detail: row.name });
    const el = await table({
      ...phoneList,
      phoneRow,
      rows: [{ id: "long", name: longName, count: 15 }],
    });
    const scroll = el.shadowRoot!.querySelector(".scroll")!;
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    expectRowMenusOnScreen(el, 1, "wt-row-actions", false);
  });
});

test("keeps a detail's label whole and beside the first word of its value", async () => {
  await inWindow(390, 844, async () => {
    const lengths = Array.from({ length: 24 }, (_, index) => index + 1);
    const el = await table({
      ...phoneList,
      rows: lengths.map((count) => ({ id: `r${count}`, name: "Ana", count })),
      phoneRow: (row: Row) => ({
        title: row.name,
        detail: html`${"Bar ".repeat(row.count)}<b
            >${phoneRowLabelled("Held at pass", html`<i>Yes</i> ${"Bar ".repeat(24)}`)}</b
          >`,
      }),
    });
    const tops = lengths.map((count) => {
      const labelled = el.shadowRoot!.querySelector(`tr[data-row-key="r${count}"] b`)!;
      const range = document.createRange();
      range.setStart(labelled, 0);
      range.setEndAfter(labelled.querySelector("i")!);
      return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
    });
    expect(tops).toEqual(lengths.map(() => 1));
    expect(
      el.shadowRoot!.querySelector('tr[data-row-key="r24"] b')!.getClientRects().length,
    ).toBeGreaterThan(1);
  });
});

test("puts the separator only between the items that are there", async () => {
  await mount("<div></div>");
  const joined = (...items: Parameters<typeof phoneRowJoined>[0]) => {
    render(html`<p>${phoneRowJoined(items, " · ")}</p>`, host);
    return host.querySelector("p")!.textContent;
  };
  expect(joined("Bar", html`<a href="/grill">Grill</a>`, "Pass")).toBe(
    "Bar\u00a0· Grill\u00a0· Pass",
  );
  expect(host.querySelector("p > a")!.textContent).toBe("Grill");
  expect(joined(nothing, "Bar", "", nothing, "Grill", nothing)).toBe("Bar\u00a0· Grill");
  expect(joined("Bar")).toBe("Bar");
  expect(phoneRowJoined([], ", ")).toBe(nothing);
  expect(phoneRowJoined(["", nothing], ", ")).toBe(nothing);
});

test("ends a line after the separator, never before it, at any width", async () => {
  await inWindow(390, 844, async () => {
    const words = "Bread, butter and pickled vegetables from the market garden, cut thickly";
    const link = html`<a href="/lunch">Weekday lunch and early evening</a>`;
    const items: Record<string, Parameters<typeof phoneRowJoined>[0]> = {
      words: [words, "Used by three products", words],
      links: [link, link, "Not used"],
      labelled: [
        phoneRowLabelled("Printed on", html`<span>Grill printer, Pass printer</span>`),
        phoneRowLabelled("Shown on", html`<span>${phoneRowJoined(["Grill", "Pass"], ", ")}</span>`),
        "Waits for pass",
      ],
    };
    const el = await table({
      ...phoneList,
      rows: Object.keys(items).map((id, count) => ({ id, name: id, count })),
      phoneRow: (row: Row) => ({
        title: row.name,
        detail: html`<span data-joined>${phoneRowJoined(items[row.id]!, " · ")}</span>`,
      }),
    });
    const charTop = (text: Text, at: number) => {
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      const box = [...range.getClientRects()].at(-1)!;
      return box.top + box.height / 2;
    };
    const split: string[] = [];
    let wrappedAtSeparator = 0;
    for (let width = 180; width <= 389; width += 1) {
      el.style.width = `${width}px`;
      for (const id of Object.keys(items)) {
        const walker = document.createTreeWalker(
          el.shadowRoot!.querySelector(`tr[data-row-key="${id}"] [data-joined]`)!,
          NodeFilter.SHOW_TEXT,
        );
        // The last thing drawn before each dot, and the first drawn after it.
        let before: number | undefined;
        let dot: number | undefined;
        while (walker.nextNode()) {
          const text = walker.currentNode as Text;
          for (const [at, char] of [...text.data].entries()) {
            if (!char.trim()) continue;
            const top = charTop(text, at);
            if (char === "·") {
              if (Math.abs(top - before!) > 6) split.push(`${id} at ${width} px`);
              dot = top;
            } else if (dot !== undefined) {
              if (Math.abs(top - dot) > 6) wrappedAtSeparator += 1;
              dot = undefined;
            }
            before = top;
          }
        }
      }
    }
    expect(split).toEqual([]);
    // The sweep reaches widths where the line ends at a separator.
    expect(wrappedAtSeparator).toBeGreaterThan(20);
  });
});

test("draws a phone row menu's keyboard outline whole, inside the card and its own row", async () => {
  await inWindow(390, 844, async () => {
    const el = await table({ ...phoneList, rowClick: () => {} });
    const card = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    const edge = card.getBoundingClientRect();
    const right = edge.left + card.clientLeft + card.clientWidth;
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")];
    expect(rows).toHaveLength(2);
    await userEvent.keyboard("{Tab}");
    for (const row of rows) {
      const menu = row.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!;
      menu.focus();
      expect(menu.matches(":focus-visible")).toBe(true);
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(menu);
      expect(outlineStyle).toBe("solid");
      const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      const box = menu.getBoundingClientRect();
      const line = row.getBoundingClientRect();
      expect(box.right + reach).toBeLessThanOrEqual(right);
      expect(box.top - reach).toBeGreaterThanOrEqual(line.top);
      expect(box.bottom + reach).toBeLessThanOrEqual(line.bottom);
    }
  });
});

test("switches at 48 rem of the table's width and keeps the last layout while hidden", async () => {
  await inWindow(1280, 900, async () => {
    const el = await table(phoneList);
    expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
    el.style.display = "none";
    el.style.width = "48rem";
    for (let frame = 0; frame < 4; frame += 1)
      await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
    el.style.display = "";
    await expect.poll(() => headers(el)).toEqual(["Name", "Actions"]);
    el.remove();
    el.style.width = "49rem";
    host.append(el);
    await el.updateComplete;
    expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
  });
});

test("uses the root text size to decide when the table fits its columns", async () => {
  await inWindow(1280, 900, async () => {
    const root = document.documentElement;
    const before = root.style.fontSize;
    onTestFinished(() => {
      root.style.fontSize = before;
    });
    root.style.fontSize = "16px";
    const el = await table(phoneList);
    el.style.width = "800px";
    expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
    root.style.fontSize = "20px";
    await expect.poll(() => headers(el)).toEqual(["Name", "Actions"]);
  });
});

test("keeps the first heading for the summary when a screen hides that wide column", async () => {
  await inWindow(390, 844, async () => {
    const el = await table({ ...phoneList, layoutHiddenColumns: ["name"] });
    expect(headers(el)).toEqual(["Name", "Actions"]);
    el.style.width = "49rem";
    await expect.poll(() => headers(el)).toEqual(["Count", "Actions"]);
  });
});

test("updating phone row content at the same width needs no synchronous width read", async () => {
  await inWindow(390, 844, async () => {
    const el = await table(phoneList);
    const measure = vi.spyOn(el, "getBoundingClientRect");
    el.rows = [{ id: "b", name: "Bea", count: 7 }];
    el.phoneRow = (row) => ({ title: row.name, detail: `${row.count} boxes` });
    await el.updateComplete;
    expect(rowText(el)).toEqual(["Bea7boxesEdit"]);
    expect(measure).not.toHaveBeenCalled();
  });
});

test("keeps report columns on a narrow table with a phone summary configured", async () => {
  await inWindow(390, 844, async () => {
    const el = await table({ ...phoneList, report: true });
    expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
    expect(rowText(el)).toEqual(["Bea2Edit", "Ada10Edit"]);
  });
});

test("the fixed first column cannot be hidden while other choices remain available", async () => {
  const all: DataTableColumn<Row>[] = [
    { key: "name", label: "Name", cell: (row) => row.name, choosable: "shown" },
    { ...choosable[1]! },
    { ...choosable[2]! },
  ];
  const el = await table({ columns: all });
  expect(chooserBox(el, "name")).toBeNull();
  expect(chooserBoxes(el).map((box) => box.disabled)).toEqual([true, false]);
  await choose(el, "extra");
  expect(chooserBoxes(el).map((box) => box.disabled)).toEqual([false, false]);
});

test("the last visible movable column cannot be hidden beside the fixed first column", async () => {
  const el = await table({ columns: choosable });
  expect(chooserBox(el, "count").disabled).toBe(true);
  await choose(el, "count");
  expect(headers(el)).toEqual(["Name", "Count"]);
  expect(chooserBox(el, "count").disabled).toBe(true);
});

test("when every column starts hidden, the first and one movable column are shown", async () => {
  const hidden: DataTableColumn<Row>[] = [
    { key: "name", label: "Name", cell: (row) => row.name, choosable: "hidden" },
    { key: "count", label: "Count", cell: (row) => row.count, choosable: "hidden" },
    { key: "extra", label: "Extra", cell: (row) => row.id, choosable: "hidden" },
  ];
  const el = await table({ columns: hidden });
  expect(headers(el)).toEqual(["Name", "Count"]);
  expect(chooserBox(el, "name")).toBeNull();
  expect(chooserBoxes(el).map((box) => [box.checked, box.disabled])).toEqual([
    [true, true],
    [false, false],
  ]);
});

test("a stored choice hiding every column still leaves the first and one movable shown", async () => {
  localStorage.setItem(
    "test.none:columns",
    JSON.stringify({ name: false, count: false, extra: false }),
  );
  const cols: DataTableColumn<Row>[] = [
    { key: "name", label: "Name", cell: (row) => row.name, choosable: "shown" },
    { ...choosable[1]! },
    { ...choosable[2]! },
  ];
  const el = await table({ columns: cols, viewKey: "test.none" });
  expect(headers(el)).toEqual(["Name", "Count"]);
  expect(chooserBox(el, "name")).toBeNull();
  expect(chooserBox(el, "count").disabled).toBe(true);
});

test("a stored choice cannot hide the last movable column", async () => {
  localStorage.setItem("test.last-movable:columns", JSON.stringify({ count: false }));
  const cols: DataTableColumn<Row>[] = [
    choosable[0]!,
    choosable[1]!,
    choosable[2]!,
    { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
  ];
  const el = await table({ columns: cols, viewKey: "test.last-movable" });
  expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
  expect(chooserBox(el, "count").checked).toBe(true);
  expect(chooserBox(el, "count").disabled).toBe(true);
});

test("a hidden column's filter dropdown stays drawn and keeps filtering", async () => {
  const cols: DataTableColumn<RowS>[] = [
    withStatus[0]!,
    { ...withStatus[1]!, choosable: "shown" },
    { key: "id", label: "ID", cell: (row) => row.id, choosable: "shown" },
  ];
  const el = await tableS({ columns: cols });
  await choose(el, "status");
  expect(headers(el)).toEqual(["Name", "ID"]);
  const select = statusSelect(el);
  await chooseOption(select, "off");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2"]);
});

test("a hidden column stops sorting the rows, and showing it again restores its sort", async () => {
  const el = await table({ columns: choosable, sortKey: "count", sortDirection: "descending" });
  expect(rowText(el)).toEqual(["Ada10", "Bea2"]);
  await choose(el, "extra");
  await choose(el, "count");
  expect(rowText(el)).toEqual(["Beaxb", "Adaxa"]);
  expect(el.sortKey).toBe("count");
  expect(el.sortDirection).toBe("descending");
  expect(el.shadowRoot!.querySelector('th:not([aria-sort]) [data-sort="name"]')).not.toBeNull();
  await choose(el, "count");
  expect(rowText(el)).toEqual(["Ada10xa", "Bea2xb"]);
});

test("hiding and showing columns in the Customise dialog keeps the sort column and direction", async () => {
  const el = await table({ columns: choosable, sortKey: "count", sortDirection: "descending" });
  const eyeToggle = (key: string) => chooserBox(el, key).closest("label")!;
  const sortedHeader = () => el.shadowRoot!.querySelector('th[aria-sort="descending"] [data-sort]');
  await userEvent.click(trigger(el));

  await userEvent.click(eyeToggle("extra"));
  expect(headers(el)).toEqual(["Name", "Count▼", "Extra"]);
  expect(rowText(el)).toEqual(["Ada10xa", "Bea2xb"]);
  await userEvent.click(eyeToggle("extra"));
  expect(headers(el)).toEqual(["Name", "Count▼"]);
  expect(rowText(el)).toEqual(["Ada10", "Bea2"]);
  expect(el.sortKey).toBe("count");
  expect(el.sortDirection).toBe("descending");
  expect(sortedHeader()?.getAttribute("data-sort")).toBe("count");

  await userEvent.click(eyeToggle("extra"));
  await userEvent.click(eyeToggle("count"));
  expect(headers(el)).toEqual(["Name", "Extra"]);
  expect(rowText(el)).toEqual(["Beaxb", "Adaxa"]);
  expect(el.sortKey).toBe("count");
  expect(el.sortDirection).toBe("descending");
  await userEvent.click(eyeToggle("count"));
  expect(headers(el)).toEqual(["Name", "Count▼", "Extra"]);
  expect(rowText(el)).toEqual(["Ada10xa", "Bea2xb"]);
  expect(sortedHeader()?.getAttribute("data-sort")).toBe("count");
});

test("the fixed first column keeps sorting a tree's siblings", async () => {
  const cols: DataTableColumn<TreeRow>[] = [
    choosableTree[0]!,
    { key: "code", label: "Code", cell: (row) => row.id },
  ];
  localStorage.setItem("test.tree-first:columns", JSON.stringify({ name: false }));
  const el = await treeTable({
    columns: cols,
    sortKey: "name",
    sortDirection: "descending",
    viewKey: "test.tree-first",
  });
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  el.sortDirection = "ascending";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["drinks", "food", "break", "eggs"]);
});

test("search still reads a hidden column", async () => {
  const el = await table({ columns: choosable, searchable: true });
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "extra-a ";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(rowText(el)).toEqual(["Ada10"]);
});

test("a search ranks a match in an earlier-displayed column first, after the person reorders the columns, and with that column hidden", async () => {
  type Contact = { id: string; name: string; email: string; telephone: string };
  const el = (await mount(
    '<wt-data-table aria-label="Contacts"></wt-data-table>',
  )) as WtDataTable<Contact>;
  Object.assign(el, {
    rows: [
      { id: "email", name: "Bo", email: "123@bar.es", telephone: "700" },
      { id: "phone", name: "Ana", email: "ana@bar.es", telephone: "600 123" },
    ],
    rowKey: (row: Contact) => row.id,
    columns: (["name", "email", "telephone"] as const).map((key) => ({
      key,
      label: key,
      cell: (row: Contact) => row[key],
      searchValue: (row: Contact) => row[key],
      ...(key === "name" ? {} : { choosable: "shown" as const }),
    })),
    searchTerm: "123",
  });
  await el.updateComplete;
  const shown = () =>
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("data-row-key"));
  expect(shown()).toEqual(["email", "phone"]);
  await userEvent.click(trigger(el));
  panel(el).querySelector<HTMLButtonElement>('[data-reorder="telephone"]')!.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  expect(headers(el)).toEqual(["name", "telephone", "email"]);
  expect(shown()).toEqual(["phone", "email"]);
  await choose(el, "telephone");
  expect(headers(el)).toEqual(["name", "email"]);
  expect(shown()).toEqual(["phone", "email"]);
});

test("a chooser change reports every shown column's key, in column order, across shadow boundaries", async () => {
  const el = (await mountInShadowRoot(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns: choosable, rowKey: (row: Row) => row.id });
  await el.updateComplete;
  const seen: string[][] = [];
  document.addEventListener("wt-columns-change", (event) =>
    seen.push((event as CustomEvent<{ shown: string[] }>).detail.shown),
  );
  const rawChange = vi.fn();
  el.shadowRoot!.addEventListener("change", rawChange);
  await choose(el, "extra");
  await choose(el, "count");
  expect(seen).toEqual([
    ["name", "count", "extra"],
    ["name", "extra"],
  ]);
  expect(rawChange).not.toHaveBeenCalled();
});

test("remembers the chosen columns in local storage under the view key", async () => {
  const el = await table({ columns: choosable, viewKey: "test.cols" });
  await choose(el, "extra");
  expect(JSON.parse(localStorage.getItem("test.cols:columns")!)).toEqual({ extra: true });
  await choose(el, "count");
  expect(JSON.parse(localStorage.getItem("test.cols:columns")!)).toEqual({
    extra: true,
    count: false,
  });
  expect(sessionStorage.getItem("test.cols:columns")).toBeNull();
});

test("writes nothing to local storage when no viewKey is set", async () => {
  const el = await table({ columns: choosable });
  await choose(el, "extra");
  expect(localStorage.length).toBe(0);
});

test("restores the chosen columns from local storage under the view key", async () => {
  localStorage.setItem("test.restore:columns", JSON.stringify({ count: false, extra: true }));
  const el = await table({ columns: choosable, viewKey: "test.restore" });
  expect(headers(el)).toEqual(["Name", "Extra"]);
  expect(chooserBoxes(el).map((box) => box.checked)).toEqual([false, true]);
});

test("restores the chosen columns once columns arrive after the viewKey", async () => {
  localStorage.setItem("test.late:columns", JSON.stringify({ extra: true }));
  const el = (await mount(
    '<wt-data-table aria-label="Users"></wt-data-table>',
  )) as WtDataTable<Row>;
  el.viewKey = "test.late";
  await el.updateComplete;
  Object.assign(el, { rows, columns: choosable, rowKey: (r: Row) => r.id });
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
});

test("restores the chosen columns when session storage is blocked", async () => {
  localStorage.setItem("test.nosession:columns", JSON.stringify({ count: false, extra: true }));
  const realGetItem = Storage.prototype.getItem;
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
    if (this === sessionStorage) throw new Error("blocked");
    return realGetItem.call(this, key);
  });
  const el = await table({ columns: choosable, viewKey: "test.nosession" });
  expect(headers(el)).toEqual(["Name", "Extra"]);
});

test("a stored entry for a column that is not choosable is ignored", async () => {
  localStorage.setItem("test.fixed:columns", JSON.stringify({ name: false }));
  const el = await table({ columns: choosable, viewKey: "test.fixed" });
  expect(headers(el)).toEqual(["Name", "Count"]);
});

test("a stored entry that is not true or false is ignored", async () => {
  // Each value reads the opposite of its column's default if taken for its truthiness.
  localStorage.setItem("test.odd:columns", JSON.stringify({ count: 0, extra: "yes" }));
  const el = await table({ columns: choosable, viewKey: "test.odd" });
  expect(headers(el)).toEqual(["Name", "Count"]);
});

test("a stored entry that is not true or false does not stop the others applying", async () => {
  localStorage.setItem("test.mixed:columns", JSON.stringify({ count: "no", extra: true }));
  const el = await table({ columns: choosable, viewKey: "test.mixed" });
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
});

for (const [label, stored] of [
  ["malformed JSON", "{"],
  ["null", "null"],
  ["a number", "7"],
  ["a list", "[false, false]"],
  ["text", '"yes"'],
] as const) {
  test(`a stored column choice that is ${label} is ignored like a first visit`, async () => {
    localStorage.setItem("test.bad:columns", stored);
    const el = await table({ columns: choosable, viewKey: "test.bad" });
    expect(headers(el)).toEqual(["Name", "Count"]);
    await choose(el, "extra");
    expect(JSON.parse(localStorage.getItem("test.bad:columns")!)).toEqual({ extra: true });
  });
}

test("blocked local storage leaves the default columns, and choosing still works", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const el = await table({ columns: choosable, viewKey: "test.blocked" });
  expect(headers(el)).toEqual(["Name", "Count"]);
  const changes = vi.fn();
  el.addEventListener("wt-columns-change", changes);
  await choose(el, "extra");
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  expect(changes).toHaveBeenCalledOnce();
});

test("restores the chosen columns stored under a new viewKey when the key changes", async () => {
  localStorage.setItem("test.second:columns", JSON.stringify({ extra: true }));
  const el = await table({ columns: choosable, viewKey: "test.first" });
  expect(headers(el)).toEqual(["Name", "Count"]);
  el.viewKey = "test.second";
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
});

test("a new viewKey with no stored columns starts from the default columns", async () => {
  const el = await table({ columns: choosable, viewKey: "test.before" });
  await choose(el, "extra");
  el.viewKey = "test.nothing";
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count"]);
});

test("the column choice and the sort and filter memory are stored apart", async () => {
  const el = await table({ columns: choosable, viewKey: "test.apart" });
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[data-sort="name"]')!.click();
  await choose(el, "extra");
  expect(JSON.parse(sessionStorage.getItem("test.apart")!).sortKey).toBe("name");
  expect(JSON.parse(sessionStorage.getItem("test.apart")!).columns).toBeUndefined();
  expect(localStorage.getItem("test.apart")).toBeNull();
});

test("the chooser button opens its dialog and Done closes it", async () => {
  const el = await table({ columns: choosable });
  expect(chooserOpen(el)).toBe(false);
  expect(trigger(el).getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(trigger(el));
  expect(chooserOpen(el)).toBe(true);
  await vi.waitFor(() => expect(trigger(el).getAttribute("aria-expanded")).toBe("true"));
  await userEvent.click(
    panel(el).querySelector<HTMLElement>('wt-button[slot="footer"]:last-child')!,
  );
  expect(chooserOpen(el)).toBe(false);
  await vi.waitFor(() => expect(trigger(el).getAttribute("aria-expanded")).toBe("false"));
});

test("Escape closes the chooser and returns focus to its button, and goes no further", async () => {
  const el = await table({ columns: choosable });
  await userEvent.click(trigger(el));
  chooserBox(el, "count").focus();
  const outer = vi.fn();
  host.addEventListener("keydown", outer);
  await userEvent.keyboard("{Escape}");
  expect(chooserOpen(el)).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(trigger(el));
  expect(outer).not.toHaveBeenCalled();
});

test("an Escape that closes the chooser is marked handled, so a dialog around it stays open", async () => {
  const el = await table({ columns: choosable });
  await userEvent.click(trigger(el));
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  panel(el).dispatchEvent(escape);
  await el.updateComplete;
  expect(chooserOpen(el)).toBe(false);
  expect(escape.defaultPrevented).toBe(true);
});

test("Escape on the chooser button closes the open panel and goes no further", async () => {
  const el = await table({ columns: choosable });
  await userEvent.click(trigger(el));
  trigger(el).focus();
  const outer = vi.fn();
  host.addEventListener("keydown", outer);
  await userEvent.keyboard("{Escape}");
  expect(chooserOpen(el)).toBe(false);
  expect(outer).not.toHaveBeenCalled();
});

test("an Escape already handled, or pressed while closed, is left alone", async () => {
  const el = await table({ columns: choosable });
  const closed = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  trigger(el).dispatchEvent(closed);
  expect(closed.defaultPrevented).toBe(false);
  await userEvent.click(trigger(el));
  const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  handled.preventDefault();
  panel(el).dispatchEvent(handled);
  expect(chooserOpen(el)).toBe(true);
  const other = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  panel(el).dispatchEvent(other);
  expect(other.defaultPrevented).toBe(false);
  expect(chooserOpen(el)).toBe(true);
});

test("an inside choice keeps the dialog open, and a native close updates its state", async () => {
  const el = await table({ columns: choosable });
  await userEvent.click(trigger(el));
  await userEvent.click(chooserBox(el, "extra").closest("label")!);
  expect(chooserOpen(el)).toBe(true);
  expect(headers(el)).toEqual(["Name", "Count", "Extra"]);
  panel(el).shadowRoot!.querySelector("dialog")!.close();
  await vi.waitFor(() => expect(chooserOpen(el)).toBe(false));
});

test("the Customise dialog overlays the table without moving it", async () => {
  const el = await table({ columns: choosable, searchable: true });
  const tableTop = el.shadowRoot!.querySelector("table")!.getBoundingClientRect().top;
  await userEvent.click(trigger(el));
  const dialog = panel(el).shadowRoot!.querySelector("dialog")!;
  const bounds = dialog.getBoundingClientRect();
  expect(dialog.open).toBe(true);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(innerWidth);
  expect(el.shadowRoot!.querySelector("table")!.getBoundingClientRect().top).toBe(tableTop);
});

function manyChoosable(count: number): DataTableColumn<Row>[] {
  return [
    choosable[0]!,
    ...Array.from({ length: count }, (_, index) => ({
      key: `extra${index}`,
      label: `Extra ${index}`,
      cell: (row: Row) => `${row.id}${index}`,
      choosable: "shown" as const,
    })),
  ];
}

test("a long Customise list scrolls within the screen and reaches its last choice", async () => {
  const el = await table({ columns: manyChoosable(40) });
  await userEvent.click(trigger(el));
  const popup = panel(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
  const bounds = popup.getBoundingClientRect();
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.bottom).toBeLessThanOrEqual(innerHeight);
  expect(popup.scrollHeight).toBeGreaterThan(popup.clientHeight);
  popup.scrollTop = popup.scrollHeight;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const last = chooserBox(el, "extra39");
  const lastBounds = last.getBoundingClientRect();
  expect(lastBounds.top).toBeGreaterThanOrEqual(bounds.top);
  expect(lastBounds.bottom).toBeLessThanOrEqual(bounds.bottom);
});

test("the chooser's button and panel paint from the theme tokens", async () => {
  const el = await table({ columns: choosable });
  host.style.setProperty("--wt-tap-min", "52px");
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-surface-raised", "rgb(8, 9, 10)");
  host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-primary", "rgb(13, 14, 15)");
  const button = trigger(el);
  expect(getComputedStyle(button).borderColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(button).color).toBe("rgb(10, 11, 12)");
  expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(52);
  await userEvent.click(button);
  const popup = panel(el).shadowRoot!.querySelector("dialog")!;
  expect(getComputedStyle(popup).borderColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(popup).backgroundColor).toBe("rgb(8, 9, 10)");
  expect(getComputedStyle(popup).color).toBe("rgb(10, 11, 12)");
  const box = chooserBox(el, "extra");
  expect(getComputedStyle(box.nextElementSibling!).color).toBe("rgb(13, 14, 15)");
  expect(box.closest(".column-choice")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
});

test("the chooser's button and boxes draw the focus ring when focused", async () => {
  const el = await table({ columns: choosable });
  host.style.setProperty("--wt-focus-ring", "3px solid rgb(4, 5, 6)");
  trigger(el).focus();
  await userEvent.keyboard("{Enter}");
  const control = chooserBox(el, "extra");
  control.focus();
  expect(control.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(control.nextElementSibling!).outlineColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(control.nextElementSibling!).outlineStyle).toBe("solid");
  panel(el).querySelector<HTMLElement>('wt-button[slot="footer"]:last-child')!.click();
  await el.updateComplete;
  trigger(el).focus();
  expect(trigger(el).matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(trigger(el)).outlineColor).toBe("rgb(4, 5, 6)");
});

test("a keyboard-focused table search shows its primary border", async () => {
  const el = await table({ searchable: true, searchLabel: "Search users" });
  host.style.setProperty("--wt-color-field-line", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-primary", "rgb(4, 5, 6)");
  const search = tableSearchInput(el.shadowRoot!);
  const searchBox = search.getRootNode() as ShadowRoot;
  const searchFrame = searchBox.querySelector('[part="field"]')!;
  expect(getComputedStyle(searchFrame).borderColor).toBe("rgb(1, 2, 3)");
  search.focus();
  expect(search.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(searchFrame).borderColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(searchBox.host).outlineStyle).toBe("none");
});

const wide = "A long cell that keeps its table wider than the box around it";
const pinnedColumns = (pinned?: "end"): DataTableColumn<Row>[] => [
  { key: "name", label: "Name", cell: (row) => `${row.name}: ${wide}` },
  { key: "count", label: "Count", cell: (row) => `${row.count}: ${wide}` },
  {
    key: "action",
    label: "Actions",
    pinned,
    cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
  },
];

test.each([
  { label: "Actions", buttonText: "⋮" },
  { label: "Acciones", buttonText: "⋮" },
  { label: "Actions", buttonText: "Longer action" },
])(
  "the pinned $label heading names its icon-only column, sized to the icon or $buttonText button",
  async ({ label, buttonText }) => {
    const el = await table({
      rows: [rows[0]!],
      columns: [
        { key: "name", label: "Name", cell: (row) => row.name },
        {
          key: "actions",
          label,
          pinned: "end",
          cell: () => html`<button aria-label="More actions">${buttonText}</button>`,
        },
      ],
    });
    el.style.width = "1000px";
    await el.updateComplete;

    const heading = el.shadowRoot!.querySelector<HTMLTableCellElement>("th[data-pinned=end]")!;
    const cell = el.shadowRoot!.querySelector<HTMLTableCellElement>("td[data-pinned=end]")!;
    const button = cell.querySelector("button")!;
    await expect.element(page.elementLocator(heading)).toHaveAccessibleName(label);
    const icon = heading.querySelector("wt-icon");
    expect(icon?.shadowRoot?.querySelector("svg[aria-hidden=true]")).toBeTruthy();
    expect(heading.querySelector("button")).toBeNull();
    const iconBox = icon!.getBoundingClientRect();
    const buttonBox = button.getBoundingClientRect();
    expect(iconBox.x + iconBox.width / 2).toBeCloseTo(buttonBox.x + buttonBox.width / 2, 0);
    const contentWidth = Math.max(iconBox.width, buttonBox.width);
    const style = getComputedStyle(heading);
    const neededWidth =
      contentWidth + parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd);

    expect(heading.getBoundingClientRect().width).toBeLessThanOrEqual(neededWidth + 2);
    expect(cell.getBoundingClientRect().width).toBeCloseTo(
      heading.getBoundingClientRect().width,
      0,
    );
    expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth);
    expect(el.shadowRoot!.querySelector("th")!.getBoundingClientRect().width).toBeGreaterThan(
      heading.getBoundingClientRect().width * 2,
    );
  },
);

test.each([
  { label: "Open", width: 1000 },
  { label: "Abrir", width: 390 },
])("a pinned $label link keeps its content width at $width px", async ({ label, width }) => {
  const previousWidth = window.innerWidth;
  const previousHeight = window.innerHeight;
  await page.viewport(width === 1000 ? 1280 : 390, 900);
  try {
    const el = await table({
      rows: [rows[0]!],
      columns: [
        { key: "name", label: "Name", cell: (row) => row.name },
        {
          key: "open",
          label,
          pinned: "end",
          cell: () => html`<a href="#open">${label}</a>`,
        },
      ],
    });
    el.style.width = `${width}px`;
    await el.updateComplete;

    const heading = el.shadowRoot!.querySelector<HTMLTableCellElement>("th[data-pinned=end]")!;
    const cell = el.shadowRoot!.querySelector<HTMLTableCellElement>("td[data-pinned=end]")!;
    const link = cell.querySelector("a")!;
    const style = getComputedStyle(heading);
    const neededWidth =
      link.getBoundingClientRect().width +
      parseFloat(style.paddingInlineStart) +
      parseFloat(style.paddingInlineEnd);

    expect(heading.getBoundingClientRect().width).toBeLessThanOrEqual(neededWidth + 2);
    expect(cell.getBoundingClientRect().width).toBeCloseTo(
      heading.getBoundingClientRect().width,
      0,
    );
    expect(el.shadowRoot!.querySelector("th")!.getBoundingClientRect().width).toBeGreaterThan(
      heading.getBoundingClientRect().width * 2,
    );
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("a pinned Actions column keeps its content width when another column follows it", async () => {
  const el = await table({
    rows: [rows[0]!],
    columns: [
      { key: "name", label: "Name", cell: (row) => row.name },
      {
        key: "actions",
        label: "Actions",
        pinned: "end",
        cell: () => html`<button aria-label="More actions">⋮</button>`,
      },
      { key: "note", label: "Note", cell: () => "Ready" },
    ],
  });
  el.style.width = "1000px";
  await el.updateComplete;

  const heading = el.shadowRoot!.querySelector<HTMLTableCellElement>("th[data-pinned=end]")!;
  const cell = el.shadowRoot!.querySelector<HTMLTableCellElement>("td[data-pinned=end]")!;
  const button = cell.querySelector("button")!;
  const labelRange = document.createRange();
  labelRange.selectNodeContents(heading);
  const style = getComputedStyle(heading);
  const neededWidth =
    Math.max(labelRange.getBoundingClientRect().width, button.getBoundingClientRect().width) +
    parseFloat(style.paddingInlineStart) +
    parseFloat(style.paddingInlineEnd);

  expect(heading.getBoundingClientRect().width).toBeLessThanOrEqual(neededWidth + 2);
});

test("a tree table gives a pinned Open column only the width of its links", async () => {
  const el = await treeTable({
    columns: [
      { key: "name", label: "Name", cell: (row) => row.name },
      { key: "open", label: "Open", pinned: "end", cell: () => html`<a href="#open">Open</a>` },
    ],
  });
  el.style.width = "1000px";
  await el.updateComplete;

  const heading = el.shadowRoot!.querySelector<HTMLTableCellElement>("th[data-pinned=end]")!;
  const cell = el.shadowRoot!.querySelector<HTMLTableCellElement>("td[data-pinned=end]")!;
  const link = cell.querySelector("a")!;
  const style = getComputedStyle(heading);
  const neededWidth =
    link.getBoundingClientRect().width +
    parseFloat(style.paddingInlineStart) +
    parseFloat(style.paddingInlineEnd);

  expect(heading.getBoundingClientRect().width).toBeLessThanOrEqual(neededWidth + 2);
  expect(cell.getBoundingClientRect().width).toBeCloseTo(heading.getBoundingClientRect().width, 0);
});

test("a multi-word Actions heading wraps instead of taking half a phone-width table", async () => {
  const el = await table({
    rows: [rows[0]!],
    columns: [
      { key: "name", label: "Name", cell: (row) => row.name },
      { key: "actions", label: "Actions for this row", pinned: "end", cell: () => "⋮" },
    ],
  });
  el.style.width = "390px";
  await el.updateComplete;
  const heading = el.shadowRoot!.querySelector("th[data-pinned=end]")!;
  expect(heading.getBoundingClientRect().width).toBeLessThan(el.getBoundingClientRect().width / 3);
});

async function narrowTable(pinned?: "end", props: Partial<WtDataTable<Row>> = {}) {
  const el = await table({ columns: pinnedColumns(pinned), ...props });
  el.style.width = "240px";
  await el.updateComplete;
  const scroll = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
  return { el, scroll };
}

async function scrollTo(scroll: HTMLElement, left: number): Promise<void> {
  scroll.scrollLeft = left;
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

test("a pinned last column stays inside the box, uncovered, at both ends of a sideways scroll", async () => {
  const { el, scroll } = await narrowTable("end");
  for (const left of [0, scroll.scrollWidth]) {
    await scrollTo(scroll, left);
    const box = scroll.getBoundingClientRect();
    for (const name of ["Bea", "Ada"]) {
      const edit = el.shadowRoot!.querySelector(`button[aria-label="Edit ${name}"]`)!;
      const cell = edit.closest("td")!.getBoundingClientRect();
      expect(cell.right, `${name} at scrollLeft ${left}`).toBeLessThanOrEqual(box.right);
      expect(cell.left, `${name} at scrollLeft ${left}`).toBeGreaterThanOrEqual(box.left);
      const at = edit.getBoundingClientRect();
      expect(el.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)).toBe(edit);
    }
  }
  // Unscrolled, the column before it runs on under the pinned one, so the hit test above is the
  // pinned cell winning, not an empty space.
  await scrollTo(scroll, 0);
  const count = el.shadowRoot!.querySelector("tbody td:nth-child(2)")!.getBoundingClientRect();
  const pinned = el.shadowRoot!.querySelector("tbody td:nth-child(3)")!.getBoundingClientRect();
  expect(count.right).toBeGreaterThan(pinned.left);
});

test("an unpinned last column is off the box until the table is scrolled", async () => {
  const { el, scroll } = await narrowTable();
  const edit = el.shadowRoot!.querySelector('button[aria-label="Edit Bea"]')!;
  expect(edit.closest("td")!.getBoundingClientRect().left).toBeGreaterThan(
    scroll.getBoundingClientRect().right,
  );
});

test("a table with no pinned column marks no cell", async () => {
  const el = await table();
  expect(el.shadowRoot!.querySelectorAll("th, td")).not.toHaveLength(0);
  expect(el.shadowRoot!.querySelectorAll("[data-pinned]")).toHaveLength(0);
});

test("a tree table keeps its pinned column inside the box", async () => {
  const el = await treeTable({
    columns: [
      { key: "name", label: "Name", cell: (r) => `${r.name}: ${wide}` },
      {
        key: "action",
        label: "Actions",
        pinned: "end",
        cell: (r) => html`<button aria-label=${`Edit ${r.name}`}>Edit</button>`,
      },
    ],
  });
  el.style.width = "240px";
  await el.updateComplete;
  const scroll = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
  expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
  const box = scroll.getBoundingClientRect();
  for (const cell of el.shadowRoot!.querySelectorAll("th:last-child, td:last-child"))
    expect(cell.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
});

test("a pinned column paints the row's background at rest and on hover, and draws its edge from tokens", async () => {
  const { el } = await narrowTable("end");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-surface-raised", "rgb(30, 40, 50)");
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  const header = el.shadowRoot!.querySelector("th:last-child")!;
  const row = el.shadowRoot!.querySelector("tbody tr")!;
  const cell = row.querySelector("td:last-child")!;
  for (const pinned of [header, cell]) {
    expect(getComputedStyle(pinned).backgroundColor).toBe("rgb(7, 8, 9)");
    expect(getComputedStyle(pinned, "::before").borderInlineStartColor).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(pinned, "::before").borderInlineStartStyle).toBe("solid");
  }
  await userEvent.hover(row.querySelector("td")!);
  onTestFinished(() => commands.parkPointer());
  expect(getComputedStyle(row).backgroundColor).toBe("rgb(30, 40, 50)");
  expect(getComputedStyle(cell).backgroundColor).toBe("rgb(30, 40, 50)");
});

test("a pinned column in a clickable row paints the row's hover and keyboard focus background", async () => {
  const { el } = await narrowTable("end", { rowClick: (row: Row) => row.id });
  host.style.setProperty("--wt-color-surface-lifted", "rgb(30, 40, 50)");
  const cell = el.shadowRoot!.querySelector("tbody tr td:last-child")!;
  await userEvent.hover(el.shadowRoot!.querySelector("tbody td")!);
  onTestFinished(() => commands.parkPointer());
  expect(getComputedStyle(cell).backgroundColor).toBe("rgb(30, 40, 50)");
  await commands.parkPointer();
  expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(30, 40, 50)");
  await userEvent.keyboard("{Tab}");
  el.shadowRoot!.querySelector<HTMLButtonElement>(".row-activate")!.focus();
  expect(getComputedStyle(cell).backgroundColor).toBe("rgb(30, 40, 50)");
});

test.each(["light", "dark"] as const)(
  "a pinned column paints its theme's row background, at rest and on hover (%s theme)",
  async (theme) => {
    const { el } = await narrowTable("end");
    host.setAttribute("data-theme", theme);
    host.style.background = "var(--wt-color-bg)";
    host.style.color = "var(--wt-color-text)";
    const table = el.shadowRoot!.querySelector("table")!;
    const row = el.shadowRoot!.querySelector("tbody tr")!;
    const cell = row.querySelector("td:last-child")!;
    const surface = getComputedStyle(table).backgroundColor;
    expect(getComputedStyle(el.shadowRoot!.querySelector("th:last-child")!).backgroundColor).toBe(
      surface,
    );
    expect(getComputedStyle(cell).backgroundColor).toBe(surface);
    await userEvent.hover(row.querySelector("td")!);
    onTestFinished(() => commands.parkPointer());
    expect(getComputedStyle(cell).backgroundColor).toBe(getComputedStyle(row).backgroundColor);
  },
);

test("a clickable row's lifted controls pass under a pinned column, not over it", async () => {
  const el = await table({
    rowClick: (row: Row) => row.id,
    columns: [
      { key: "name", label: "Name", cell: (row) => row.name },
      { key: "count", label: "Count", cell: (row) => html`<button>${row.count}: ${wide}</button>` },
      pinnedColumns("end")[2]!,
    ],
  });
  el.style.width = "240px";
  await el.updateComplete;
  const edit = el.shadowRoot!.querySelector('button[aria-label="Edit Bea"]')!;
  const passing = edit.closest("tr")!.querySelector("td:nth-child(2) button")!;
  const at = edit.getBoundingClientRect();
  expect(passing.getBoundingClientRect().right).toBeGreaterThan(at.right);
  expect(el.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)).toBe(edit);
});

test("a clickable row lifts every kind of control above its activator, in a row-header cell too", async () => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    columns: [
      {
        key: "name",
        label: "Name",
        rowHeader: true,
        cell: (row) => html`<a href="#" @click=${(e: Event) => e.preventDefault()}>${row.name}</a>`,
      },
      {
        key: "on",
        label: "On",
        cell: (row) => html`<wt-switch hide-label label=${`On ${row.name}`}></wt-switch>`,
      },
      { key: "note", label: "Note", cell: () => html`<textarea aria-label="Note"></textarea>` },
    ],
  });
  const row = el.shadowRoot!.querySelector('tr[data-row-key="b"]')!;
  for (const control of row.querySelectorAll<HTMLElement>("a, wt-switch, textarea")) {
    await (control as HTMLElement & { updateComplete?: Promise<unknown> }).updateComplete;
    const at = control.getBoundingClientRect();
    expect(
      el.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2),
      control.localName,
    ).toBe(control);
  }
  const toggle = page.getByRole("switch", { name: "On Bea" });
  await toggle.click();
  await expect.element(toggle).toBeChecked();
  expect(clicked).toEqual([]);
});

// A point inside the cell's padding, clear of its button, where a real pointer lands on the cell.
async function clickPinnedPadding(el: WtDataTable<Row>): Promise<void> {
  const cell = el.shadowRoot!.querySelector<HTMLElement>("tbody tr td:last-child")!;
  const box = cell.getBoundingClientRect();
  const at = { x: 2, y: 2 };
  expect(el.shadowRoot!.elementFromPoint(box.x + at.x, box.y + at.y)).toBe(cell);
  await userEvent.click(cell, { position: at });
}

test("a real click on a pinned cell's empty space opens its clickable row once", async () => {
  const clicked: string[] = [];
  const { el } = await narrowTable("end", { rowClick: (row: Row) => clicked.push(row.id) });
  await clickPinnedPadding(el);
  expect(clicked).toEqual(["b"]);
});

test("a flat row passes its own activator as the opener, from the activator and from a pinned cell's empty space", async () => {
  const opened: [string, HTMLElement][] = [];
  const { el } = await narrowTable("end", {
    rowClick: (row: Row, opener: HTMLElement) => opened.push([row.id, opener]),
  });
  const activator = el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="b"] .row-activate',
  )!;
  const cell = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="b"] td')!;
  const box = cell.getBoundingClientRect();
  expect(el.shadowRoot!.elementFromPoint(box.x + 2, box.y + 2)).toBe(activator);
  await userEvent.click(cell, { position: { x: 2, y: 2 } });
  await clickPinnedPadding(el);
  expect(opened.map(([id, opener]) => [id, opener === activator])).toEqual([
    ["b", true],
    ["b", true],
  ]);
});

test("a flat row passes its own activator from a row-heading cell, not markup of the activator's class nested in an earlier cell", async () => {
  const opened: [string, HTMLElement][] = [];
  const el = await table({
    rowClick: (row: Row, opener: HTMLElement) => opened.push([row.id, opener]),
    columns: [
      {
        key: "note",
        label: "Note",
        activatesRow: false,
        cell: () => html`<span><span class="row-activate"></span></span>`,
      },
      { key: "name", label: "Name", rowHeader: true, cell: (row) => row.name },
      { key: "action", label: "Actions", pinned: "end", cell: () => "" },
    ],
  });
  const row = el.shadowRoot!.querySelector('tr[data-row-key="b"]')!;
  const activator = row.querySelector<HTMLElement>('th[scope="row"] > button.row-activate')!;
  expect(activator).not.toBeNull();
  row.querySelector<HTMLElement>('td[data-pinned="end"]')!.click();
  expect(opened.map(([id, opener]) => [id, opener === activator])).toEqual([["b", true]]);
});

test("a real click on a pinned cell's empty space opens nothing in a row whose rowActivation is 'none'", async () => {
  const clicked: string[] = [];
  const { el } = await narrowTable("end", {
    rowClick: (row: Row) => clicked.push(row.id),
    rowActivation: () => "none",
  });
  await clickPinnedPadding(el);
  expect(clicked).toEqual([]);
});

test.each([
  { position: "unpinned", pinned: undefined },
  { position: "pinned", pinned: "end" as const },
])("a $position column can keep its blank space outside row activation", async ({ pinned }) => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    columns: [
      { key: "name", label: "Name", cell: (row) => row.name },
      {
        key: "action",
        label: "Action",
        pinned,
        activatesRow: false,
        cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ],
  });
  const cell = el.shadowRoot!.querySelector<HTMLElement>("tbody tr td:last-child")!;
  const box = cell.getBoundingClientRect();
  expect(el.shadowRoot!.elementFromPoint(box.x + 2, box.y + 2)).toBe(cell);
  await userEvent.click(cell, { position: { x: 2, y: 2 } });
  expect(clicked).toEqual([]);
});

test("a first column that keeps its blank space outside row activation leaves the activator to the next", async () => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    columns: [{ ...columns[0]!, activatesRow: false }, columns[1]!, columns[2]!],
  });
  const cells = [...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="b"] td')];
  expect(cells.map((cell) => cell.querySelectorAll(".row-activate").length)).toEqual([0, 1, 0]);
  const activator = cells[1]!.querySelector<HTMLButtonElement>(".row-activate")!;
  const corner = (cell: HTMLElement) => {
    const box = cell.getBoundingClientRect();
    return el.shadowRoot!.elementFromPoint(box.x + 2, box.y + 2);
  };
  expect(corner(cells[0]!)).toBe(cells[0]);
  await userEvent.click(cells[0]!, { position: { x: 2, y: 2 } });
  expect(clicked).toEqual([]);
  expect(corner(cells[1]!)).toBe(activator);
  await userEvent.click(cells[1]!, { position: { x: 2, y: 2 } });
  expect(clicked).toEqual(["b"]);
  activator.focus();
  await userEvent.keyboard("{Enter}");
  expect(clicked).toEqual(["b", "b"]);
});

test("when only a pinned column leaves its blank space to the row, the activator sits in that pinned cell", async () => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    columns: [
      { ...columns[0]!, activatesRow: false },
      { ...columns[1]!, activatesRow: false },
      { ...columns[2]!, pinned: "end" },
    ],
  });
  const cells = [...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="b"] td')];
  expect(cells.map((cell) => cell.querySelectorAll(".row-activate").length)).toEqual([0, 0, 1]);
  const activator = cells[2]!.querySelector<HTMLButtonElement>(".row-activate")!;
  const corner = (cell: HTMLElement) => {
    const box = cell.getBoundingClientRect();
    return el.shadowRoot!.elementFromPoint(box.x + 2, box.y + 2);
  };
  expect(corner(cells[0]!)).toBe(cells[0]);
  expect(corner(cells[1]!)).toBe(cells[1]);
  await userEvent.click(cells[0]!, { position: { x: 2, y: 2 } });
  expect(clicked).toEqual([]);
  expect(corner(cells[2]!)).toBe(activator);
  const box = activator.getBoundingClientRect();
  const pinned = cells[2]!.getBoundingClientRect();
  expect([box.left, box.right]).toEqual([pinned.left, pinned.right]);
  await userEvent.click(cells[2]!, { position: { x: 2, y: 2 } });
  expect(clicked).toEqual(["b"]);
  activator.focus();
  await userEvent.keyboard("{Enter}");
  expect(clicked).toEqual(["b", "b"]);
});

test.each([
  {
    change: "its column stops activating the row",
    next: [{ ...columns[0]!, activatesRow: false as const }, columns[1]!, columns[2]!],
  },
  {
    change: "a new first column that keeps its blank space arrives",
    next: [
      { key: "note", label: "Note", cell: () => "", activatesRow: false as const },
      ...columns,
    ],
  },
])(
  "a focused row activator keeps the row's focus when $change and moves it to another cell",
  async ({ next }) => {
    const clicked: string[] = [];
    const el = await table({ rowClick: (row: Row) => clicked.push(row.id) });
    const activatorIn = (key: string) =>
      el.shadowRoot!.querySelector<HTMLButtonElement>(`tr[data-row-key="${key}"] .row-activate`)!;
    const before = activatorIn("b");
    const beforeCell = before.closest("td")!.cellIndex;
    before.focus();
    el.columns = next;
    await el.updateComplete;
    const after = activatorIn("b");
    expect(after).not.toBe(before);
    expect(after.closest("td")!.cellIndex).not.toBe(beforeCell);
    expect(el.shadowRoot!.activeElement).toBe(after);
    await userEvent.keyboard("{Enter}");
    expect(clicked).toEqual(["b"]);
  },
);

test("a moved row activator leaves focus that is elsewhere where it is", async () => {
  const el = await table({ rowClick: () => undefined });
  const outside = document.createElement("button");
  host.append(outside);
  outside.focus();
  el.columns = [{ ...columns[0]!, activatesRow: false }, columns[1]!, columns[2]!];
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="b"] td:nth-child(2) .row-activate'),
  ).not.toBeNull();
  expect(document.activeElement).toBe(outside);
  expect(el.shadowRoot!.activeElement).toBeNull();
});

test("a focused row activator whose row leaves the table takes the focus nowhere", async () => {
  const el = await table({ rowClick: () => undefined });
  el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="b"] .row-activate')!.focus();
  el.rows = rows.filter((row) => row.id !== "b");
  el.columns = [{ ...columns[0]!, activatesRow: false }, columns[1]!, columns[2]!];
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="a"] td:nth-child(2) .row-activate'),
  ).not.toBeNull();
  expect(el.shadowRoot!.activeElement).toBeNull();
});

test.each([
  { box: "the table's own capped box", sticky: true },
  { box: "a fixed-height container around the table", sticky: false },
])(
  "a focused row activator scrolled out of view inside $box stays out of view when a render keeps it in place",
  async ({ sticky }) => {
    const many: Row[] = Array.from({ length: 40 }, (_, i) => ({
      id: `r${i}`,
      name: `Row ${i}`,
      count: i,
    }));
    const el = await table({ rows: many, rowClick: () => undefined });
    let box = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    if (sticky) {
      el.style.setProperty("--wt-table-max", "300px");
    } else {
      const outer = document.createElement("div");
      outer.style.cssText = "height: 300px; overflow-y: auto";
      el.before(outer);
      outer.append(el);
      box = outer;
    }
    await settle();
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight + 600);
    const activator = el.shadowRoot!.querySelector<HTMLButtonElement>(
      'tr[data-row-key="r0"] .row-activate',
    )!;
    activator.focus();
    box.scrollTop = box.scrollHeight;
    await settle();
    const scrolled = box.scrollTop;
    expect(scrolled).toBeGreaterThan(600);
    expect(activator.getBoundingClientRect().bottom).toBeLessThan(box.getBoundingClientRect().top);
    el.rows = [...many];
    await el.updateComplete;
    await settle();
    expect(box.scrollTop).toBe(scrolled);
    expect(el.shadowRoot!.querySelector('tr[data-row-key="r0"] .row-activate')).toBe(activator);
    expect(el.shadowRoot!.activeElement).toBe(activator);
  },
);

test("a row whose every column keeps its blank space outside row activation draws no activator", async () => {
  const clicked: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    columns: columns.map((column) => ({ ...column, activatesRow: false as const })),
  });
  expect(el.shadowRoot!.querySelectorAll(".row-activate")).toHaveLength(0);
  const cell = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="b"] td')!;
  await userEvent.click(cell, { position: { x: 2, y: 2 } });
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLButtonElement>('button[aria-label="Edit Bea"]')!,
  );
  expect(clicked).toEqual([]);
});

test("a real click on a control inside a pinned cell does not open its clickable row", async () => {
  const clicked: string[] = [];
  const { el } = await narrowTable("end", { rowClick: (row: Row) => clicked.push(row.id) });
  await userEvent.click(el.shadowRoot!.querySelector('button[aria-label="Edit Bea"]')!);
  expect(clicked).toEqual([]);
});

test("a real click on an unpinned cell of a clickable row with a pinned column opens it once", async () => {
  const clicked: string[] = [];
  const { el } = await narrowTable("end", { rowClick: (row: Row) => clicked.push(row.id) });
  const cell = el.shadowRoot!.querySelector<HTMLElement>("tbody tr td")!;
  const box = cell.getBoundingClientRect();
  expect(el.shadowRoot!.elementFromPoint(box.x + 2, box.y + 2)).toBe(
    cell.querySelector(".row-activate"),
  );
  await userEvent.click(cell, { position: { x: 2, y: 2 } });
  expect(clicked).toEqual(["b"]);
});

test("a real click on a shared button inside a pinned cell does not also open its clickable row", async () => {
  const clicked: string[] = [];
  const pressed: string[] = [];
  const el = await table({
    rowClick: (row: Row) => clicked.push(row.id),
    columns: [
      ...pinnedColumns().slice(0, 2),
      {
        key: "action",
        label: "Actions",
        pinned: "end",
        cell: (row) => html`<wt-button @click=${() => pressed.push(row.id)}>Edit</wt-button>`,
      },
    ],
  });
  el.style.width = "240px";
  await el.updateComplete;
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  expect(pressed).toEqual(["b"]);
  expect(clicked).toEqual([]);
});

test("a click on a pinned cell's empty space raises no error in a table without rowClick", async () => {
  const { el } = await narrowTable("end");
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  addEventListener("error", record);
  onTestFinished(() => removeEventListener("error", record));
  await clickPinnedPadding(el);
  expect(errors).toEqual([]);
});

/** The glyph box of a text node; two runs in the same font share a baseline when these bottoms match. */
function textBox(parent: Element): DOMRect {
  const text = [...parent.childNodes].find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
  )!;
  const range = document.createRange();
  range.selectNodeContents(text);
  return range.getBoundingClientRect();
}

test("lines a multi-line cell's first line up with the buttons beside it, at the row's top", async () => {
  registerIcons({ "baseline-kebab": "M7 2h2v2H7zM7 7h2v2H7zM7 12h2v2H7z" });
  const el = await table({
    rows: [{ id: "a", name: "Kitchen printer", count: 1 }],
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (row) =>
          html`<strong data-test="first-line">${row.name}</strong>
            <div>Network</div>
            <div>192.168.1.50:9100</div>
            <div>Seen on Kitchen tablet</div>`,
      },
      { key: "add", label: "Add", cell: () => html`<wt-button variant="primary">Add</wt-button>` },
      {
        key: "actions",
        label: "Actions",
        pinned: "end",
        cell: () =>
          html`<wt-row-actions label="More" icon="baseline-kebab" align="end"
            ><wt-button>Edit</wt-button></wt-row-actions
          >`,
      },
    ],
  });
  const root = el.shadowRoot!;
  const row = root.querySelector("tbody tr")!.getBoundingClientRect();
  const firstLine = textBox(root.querySelector('[data-test="first-line"]')!);
  const add = root.querySelector<HTMLElement>("tbody td > wt-button")!;
  const addText = textBox(add);
  const addBox = add.getBoundingClientRect();
  const padding = parseFloat(getComputedStyle(add.closest("td")!).paddingTop);
  const icon = root.querySelector("wt-row-actions")!.shadowRoot!.querySelector("wt-icon")!;
  const iconBox = icon.getBoundingClientRect();
  const iconMiddle = iconBox.top + iconBox.height / 2;

  expect(Math.abs(addText.bottom - firstLine.bottom), "the two baselines").toBeLessThanOrEqual(2);
  expect(addBox.top - row.top, "the button's distance from the row's top").toBeLessThanOrEqual(
    padding + 2,
  );
  expect(iconMiddle, "the menu icon against the first line").toBeGreaterThanOrEqual(firstLine.top);
  expect(iconMiddle, "the menu icon against the first line").toBeLessThanOrEqual(firstLine.bottom);
});

test("lines each tree row's name up with the text beside it, with a toggle or without", async () => {
  const el = await treeTable({
    columns: [...treeColumns, { key: "id", label: "Key", cell: (r: TreeRow) => r.id }],
  });
  for (const row of el.shadowRoot!.querySelectorAll("tbody tr")) {
    const [name, key] = row.querySelectorAll("td");
    const beside = textBox(key!).bottom;
    expect(
      Math.abs(textBox(name!.querySelector(".tree-cell")!).bottom - beside),
      row.getAttribute("data-row-key")!,
    ).toBeLessThanOrEqual(1);
  }
});

test("starts every body cell's content at its top with `topAligned`, the pinned cell included, and on the baseline without it", async () => {
  const tallColumns: DataTableColumn<Row>[] = [
    { key: "name", label: "Name", cell: (row) => html`<span data-test="short">${row.name}</span>` },
    {
      key: "count",
      label: "Count",
      cell: () =>
        html`<span data-test="tall" style="display: inline-block; padding-top: 60px">Low</span>`,
    },
    {
      key: "actions",
      label: "Actions",
      pinned: "end",
      cell: () => html`<span data-test="pinned">Edit</span>`,
    },
  ];
  const offsets = (el: WtDataTable<Row>) => {
    const row = el.shadowRoot!.querySelector('tbody tr[data-row-key="a"]')!;
    const top = row.getBoundingClientRect().top;
    return ["short", "pinned"].map(
      (test) => row.querySelector(`[data-test="${test}"]`)!.getBoundingClientRect().top - top,
    );
  };
  const plain = await table({ columns: tallColumns });
  const padding = parseFloat(getComputedStyle(plain.shadowRoot!.querySelector("td")!).paddingTop);
  expect(plain.hasAttribute("top-aligned")).toBe(false);
  for (const offset of offsets(plain)) expect(offset).toBeGreaterThan(padding + 40);
  cleanup();

  const top = await table({ columns: tallColumns, topAligned: true });
  expect(top.hasAttribute("top-aligned")).toBe(true);
  for (const cell of top.shadowRoot!.querySelectorAll("tbody td"))
    expect(getComputedStyle(cell).verticalAlign).toBe("top");
  for (const offset of offsets(top)) expect(offset).toBeLessThanOrEqual(padding + 2);
});

async function emptyTable(props: Partial<WtDataTable<Row>> = {}): Promise<WtDataTable<Row>> {
  const el = (await mount(
    `<wt-data-table aria-label="Users"
      ><wt-button slot="empty-action" data-test="add">Add user</wt-button></wt-data-table
    >`,
  )) as WtDataTable<Row>;
  Object.assign(el, {
    rows: [],
    columns,
    rowKey: (row: Row) => row.id,
    emptyMessage: "No users yet.",
    ...props,
  });
  await el.updateComplete;
  return el;
}

test("a table with no rows draws its sentence in a padded box with the table's border and corners", async () => {
  const el = await emptyTable();
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-radius-md", "7px");
  host.style.setProperty("--wt-space-6", "31px");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  const box = el.shadowRoot!.querySelector(".empty")!;
  expect(box.querySelector('[role="status"]')!.textContent).toContain("No users yet.");
  const style = getComputedStyle(box);
  expect(style.borderTopColor).toBe("rgb(1, 2, 3)");
  expect(style.borderTopStyle).toBe("solid");
  expect(style.borderTopWidth).toBe("1px");
  expect(style.borderBottomLeftRadius).toBe("7px");
  expect(style.paddingTop).toBe("31px");
  expect(style.paddingLeft).toBe("31px");
  expect(style.backgroundColor).toBe("rgb(7, 8, 9)");
  const sentence = box.querySelector(".message")!.getBoundingClientRect();
  const frame = box.getBoundingClientRect();
  expect(sentence.left - frame.left).toBeCloseTo(frame.right - sentence.right, 0);
});

test("an empty table shows the button its screen puts in the empty-action slot, centred under the sentence", async () => {
  const el = await emptyTable();
  const button = el.querySelector<HTMLElement>("[data-test=add]")!;
  expect(button.assignedSlot).not.toBeNull();
  const clicked = vi.fn();
  button.addEventListener("click", clicked);
  await userEvent.click(button);
  expect(clicked).toHaveBeenCalledOnce();
  const box = el.shadowRoot!.querySelector(".empty")!.getBoundingClientRect();
  const sentence = el.shadowRoot!.querySelector(".empty .message")!.getBoundingClientRect();
  const action = button.getBoundingClientRect();
  expect(action.width).toBeGreaterThan(0);
  expect(action.top).toBeGreaterThanOrEqual(sentence.bottom);
  expect(action.bottom).toBeLessThanOrEqual(box.bottom);
  expect(action.left - box.left).toBeCloseTo(box.right - action.right, 0);
});

test("a table with rows does not show the empty-action button", async () => {
  const el = await emptyTable({ rows });
  const button = el.querySelector<HTMLElement>("[data-test=add]")!;
  expect(button.assignedSlot).toBeNull();
  expect(button.getBoundingClientRect().width).toBe(0);
  expect(el.shadowRoot!.querySelector(".empty")).toBeNull();
});

test("when nothing matches, the same box holds the sentence and no empty-action button", async () => {
  const el = await emptyTable({
    rows,
    searchable: true,
    noMatchesMessage: "Nothing matches",
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
    ],
  });
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  const input = tableSearchInput(el.shadowRoot!);
  input.value = "zzz";
  input.dispatchEvent(new Event("input"));
  await el.updateComplete;
  const box = el.shadowRoot!.querySelector(".empty")!;
  expect(box.querySelector('[role="status"]')!.textContent).toBe("Nothing matches");
  expect(getComputedStyle(box).borderTopColor).toBe("rgb(1, 2, 3)");
  const button = el.querySelector<HTMLElement>("[data-test=add]")!;
  expect(button.assignedSlot).toBeNull();
  expect(button.getBoundingClientRect().width).toBe(0);
});

test("an empty table whose screen puts nothing in the empty-action slot draws a box the same height as the no-matches box", async () => {
  const sentence = "Nothing to show.";
  const empty = await table({ rows: [], emptyMessage: sentence });
  const searched = await emptyTable({
    rows,
    searchable: true,
    noMatchesMessage: sentence,
    columns: [
      { key: "name", label: "Name", cell: (r: Row) => r.name, searchValue: (r: Row) => r.name },
    ],
  });
  const input = tableSearchInput(searched.shadowRoot!);
  input.value = "zzz";
  input.dispatchEvent(new Event("input"));
  await searched.updateComplete;
  const box = (el: Element) => el.shadowRoot!.querySelector(".empty")!.getBoundingClientRect();
  expect(box(empty).width).toBeCloseTo(box(searched).width, 1);
  expect(box(empty).height).toBeGreaterThan(0);
  expect(box(empty).height).toBeCloseTo(box(searched).height, 1);
});

test("a tree's Expand all opens every branch, then reads Collapse all, which closes them", async () => {
  const el = await treeTable({
    initiallyCollapsed: true,
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
  });
  const button = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".table-end .expand-all")!;
  expect(button().textContent!.trim()).toBe("Expand all");
  button().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  expect(button().textContent!.trim()).toBe("Collapse all");
  button().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  expect(button().textContent!.trim()).toBe("Expand all");
});

test("Expand all reads Expand all again once one branch is closed, and Collapse all leaves an always-open branch open", async () => {
  const el = await treeTable({
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    rowCollapsible: (row: TreeRow) => row.id !== "food",
  });
  const button = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!;
  expect(button().textContent!.trim()).toBe("Collapse all");
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="break"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(button().textContent!.trim()).toBe("Expand all");
  button().click();
  await el.updateComplete;
  button().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
});

test("draws no Expand all on a flat table, or on a tree given no label", async () => {
  expect(
    (await table({ expandAllLabel: "Expand all" })).shadowRoot!.querySelector(".expand-all"),
  ).toBeNull();
  cleanup();
  expect((await treeTable()).shadowRoot!.querySelector(".expand-all")).toBeNull();
});

test("puts what its consumer slots at the toolbar's start, before the search box, and at its end, before the chooser", async () => {
  const el = (await mount(
    `<wt-data-table aria-label="Users"
      ><button slot="toolbar-start" data-test="start">Find</button
      ><button slot="toolbar-end" data-test="end">Select</button></wt-data-table
    >`,
  )) as WtDataTable<Row>;
  el.style.width = "1000px";
  Object.assign(el, { rows, columns: choosable, rowKey: (row: Row) => row.id, searchable: true });
  await el.updateComplete;
  const start = el.querySelector<HTMLElement>('[data-test="start"]')!;
  const end = el.querySelector<HTMLElement>('[data-test="end"]')!;
  expect(start.assignedSlot!.closest(".table-toolbar")).not.toBeNull();
  expect(end.assignedSlot!.closest(".table-end")).not.toBeNull();
  const search = el.shadowRoot!.querySelector(".table-search")!.getBoundingClientRect();
  expect(start.getBoundingClientRect().right).toBeLessThanOrEqual(search.left);
  expect(end.getBoundingClientRect().right).toBeLessThanOrEqual(
    trigger(el).getBoundingClientRect().left,
  );
});

test("draws the toolbar for slotted controls alone", async () => {
  const el = (await mount(
    '<wt-data-table aria-label="Users"><button slot="toolbar-end">Select</button></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id });
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector(".table-toolbar .table-end slot[name=toolbar-end]"),
  ).not.toBeNull();
});

test("searchTerm narrows a table whose search box is off, keeping a tree match's ancestors", async () => {
  const el = await treeTable({
    rows: [...treeRows, { id: "cola", parent: "drinks", name: "Cola" }],
    searchTerm: " EGGS ",
  });
  expect(treeKeys(el)).toEqual(["food", "break", "eggs"]);
  el.searchTerm = "";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks", "cola"]);
});

test("searchTerm is ignored while the table draws its own search box", async () => {
  const el = await table({ searchable: true, searchTerm: "ada" });
  expect(rowText(el)).toEqual(["Bea2Edit", "Ada10Edit"]);
});

const pathRows: TreeRow[] = [
  { id: "food", parent: null, name: "Food" },
  { id: "break", parent: "food", name: "Food at breakfast" },
  { id: "eggs", parent: "break", name: "Eggs" },
  { id: "drinks", parent: null, name: "Drinks" },
];

test("a tree search leaves a matching branch as it was, and keeps no unmatched row under a match", async () => {
  const el = await treeTable({ initiallyCollapsed: true, rows: pathRows, searchTerm: "food" });
  expect(treeKeys(el)).toEqual(["food"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break"]);
  expect(el.shadowRoot!.querySelector('tr[data-row-key="break"] button.tree-toggle')).toBeNull();
});

test("a filter alone holds open only a branch kept to place a match, not one that passes it", async () => {
  const columns: DataTableColumn<TreeRow>[] = [
    {
      key: "name",
      label: "Name",
      cell: (row) => row.name,
      sortValue: (row) => row.name,
      filter: {
        label: "Kind",
        allLabel: "Any kind",
        value: (row) => (row.id === "food" || row.id === "eggs" ? "keep" : "drop"),
        options: [
          { value: "keep", label: "Keep" },
          { value: "drop", label: "Drop" },
        ],
        initial: "keep",
      },
    },
  ];
  const el = await treeTable({ columns, initiallyCollapsed: true });
  expect(treeKeys(el)).toEqual(["food"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs"]);
});

test("shownKeys lists the rows the search and filters leave, including those a closed branch hides", async () => {
  const el = await treeTable({
    initiallyCollapsed: true,
    rows: [...treeRows, { id: "cola", parent: "drinks", name: "Cola" }],
  });
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  expect(el.shownKeys()).toEqual(["food", "break", "eggs", "drinks", "cola"]);
  el.searchTerm = "eggs";
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["food", "break", "eggs"]);
  el.searchTerm = "breakfast";
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["food", "break"]);
  el.searchTerm = "";
  el.columns = [
    {
      ...treeColumns[0]!,
      filter: {
        label: "Kind",
        allLabel: "Any kind",
        value: (row) => (row.id === "cola" ? "keep" : "drop"),
        options: [
          { value: "keep", label: "Keep" },
          { value: "drop", label: "Drop" },
        ],
      },
    },
  ];
  await el.updateComplete;
  el.chooseFilter("name", ["keep"]);
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["drinks", "cola"]);
});

test("shownKeys lists a flat table's rows the search leaves, in the order they are drawn", async () => {
  const el = await table({
    rows: [...rows, { id: "c", name: "Adam", count: 1 }],
    columns: [{ ...columns[0]!, searchValue: (row: Row) => row.name }, ...columns.slice(1)],
  });
  expect(el.shownKeys()).toEqual(["b", "a", "c"]);
  el.sortKey = "name";
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["a", "c", "b"]);
  el.searchTerm = "ad";
  await el.updateComplete;
  expect(el.shownKeys()).toEqual(["a", "c"]);
});

test("remembers the branches a person opens under the view key, and opens them on the next visit", async () => {
  const props = { initiallyCollapsed: true, viewKey: "test.tree", rememberExpanded: true };
  const first = await treeTable(props);
  first
    .shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="food"] button.tree-toggle')!
    .click();
  await first.updateComplete;
  expect(JSON.parse(localStorage.getItem("test.tree:expanded")!)).toEqual(["food"]);
  cleanup();
  const second = await treeTable(props);
  expect(treeKeys(second)).toEqual(["food", "break", "drinks"]);
  second
    .shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="food"] button.tree-toggle')!
    .click();
  await second.updateComplete;
  expect(JSON.parse(localStorage.getItem("test.tree:expanded")!)).toEqual([]);
});

test("Expand all and Collapse all are remembered too", async () => {
  const el = await treeTable({
    initiallyCollapsed: true,
    viewKey: "test.tree",
    rememberExpanded: true,
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
  });
  el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!.click();
  await el.updateComplete;
  expect(JSON.parse(localStorage.getItem("test.tree:expanded")!).sort()).toEqual(["break", "food"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!.click();
  await el.updateComplete;
  expect(JSON.parse(localStorage.getItem("test.tree:expanded")!)).toEqual([]);
});

test("remembers nothing without rememberExpanded", async () => {
  const el = await treeTable({ initiallyCollapsed: true, viewKey: "test.tree" });
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(localStorage.getItem("test.tree:expanded")).toBeNull();
});

test.each([
  ["not JSON", "{"],
  ["a number", "5"],
  ["an object", '{"food":true}'],
  ["a key with no row", '["gone"]'],
])("a stored open list that is %s opens nothing", async (_label, stored) => {
  localStorage.setItem("test.tree:expanded", stored);
  const el = await treeTable({
    initiallyCollapsed: true,
    viewKey: "test.tree",
    rememberExpanded: true,
  });
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("a stored open list keeps its keys and drops anything that is not one", async () => {
  localStorage.setItem("test.tree:expanded", '[5, "food"]');
  const el = await treeTable({
    initiallyCollapsed: true,
    viewKey: "test.tree",
    rememberExpanded: true,
  });
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
});

test("blocked local storage leaves every branch closed, and opening one still works", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const el = await treeTable({
    initiallyCollapsed: true,
    viewKey: "test.tree",
    rememberExpanded: true,
  });
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
});

test("the Expand all button paints from the theme tokens and draws the focus ring", async () => {
  const el = await treeTable({ expandAllLabel: "Expand all", collapseAllLabel: "Collapse all" });
  host.style.setProperty("--wt-tap-min", "52px");
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-text", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-focus-ring", "3px solid rgb(4, 5, 6)");
  const button = el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!;
  expect(getComputedStyle(button).borderColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(button).backgroundColor).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(button).color).toBe("rgb(10, 11, 12)");
  expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  button.focus();
  await userEvent.keyboard("{Tab}");
  button.focus();
  expect(button.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(button).outlineColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(button).outlineStyle).toBe("solid");
});

test("expandAllIncludes limits Expand all, Collapse all and the button's label to the branches it names", async () => {
  const el = await treeTable({
    initiallyCollapsed: true,
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    expandAllIncludes: (row: TreeRow) => row.id === "food",
  });
  const button = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!;
  expect(button().textContent!.trim()).toBe("Expand all");
  button().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  expect(button().textContent!.trim()).toBe("Collapse all");
  el.setExpanded("break", true);
  await el.updateComplete;
  button().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  expect(button().textContent!.trim()).toBe("Expand all");
  el.setExpanded("food", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
});

test("Collapse all never counts an always-open branch as closed", async () => {
  const el = await treeTable({
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    rowCollapsible: (row: TreeRow) => row.id !== "food",
  });
  el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!.click();
  await el.updateComplete;
  expect(el.isExpanded("food")).toBe(true);
  expect(el.isExpanded("break")).toBe(false);
});

test("Expand all passes over a row whose parent is not in the table", async () => {
  const el = await treeTable({
    rows: [...treeRows, { id: "stray", parent: "gone", name: "Stray" }],
    initiallyCollapsed: true,
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    rowCollapsible: (row: TreeRow) => row.id !== "drinks",
  });
  const button = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!;
  button().click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks", "stray"]);
  expect(button().textContent!.trim()).toBe("Collapse all");
});

test("Expand all reads Expand all on a tree with no branch to open", async () => {
  const el = await treeTable({
    rows: [{ id: "food", parent: null, name: "Food" }],
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
  });
  expect(el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!.textContent!.trim()).toBe(
    "Expand all",
  );
});

test("draws the toolbar for a control slotted at its start alone", async () => {
  const el = (await mount(
    '<wt-data-table aria-label="Users"><button slot="toolbar-start">Find</button></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".table-toolbar slot[name=toolbar-start]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".table-end")).toBeNull();
});

test("rememberExpanded without a view key neither reads nor writes the browser's storage", async () => {
  const read = vi.spyOn(Storage.prototype, "getItem");
  const write = vi.spyOn(Storage.prototype, "setItem");
  const el = await treeTable({ initiallyCollapsed: true, rememberExpanded: true });
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="food"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "drinks"]);
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

test("a stored open list is not read without rememberExpanded", async () => {
  localStorage.setItem("test.tree:expanded", '["food"]');
  const el = await treeTable({ initiallyCollapsed: true, viewKey: "test.tree" });
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
});

test("a view key given after the first draw opens the branches remembered under it", async () => {
  const el = await treeTable({ initiallyCollapsed: true, rememberExpanded: true });
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  localStorage.setItem("test.tree:expanded", '["drinks"]');
  el.viewKey = "test.tree";
  el.rows = [...treeRows, { id: "cola", parent: "drinks", name: "Cola" }];
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks", "cola"]);
});

test("writing the open list back drops what was stored that is not a key", async () => {
  localStorage.setItem("test.tree:expanded", '[5, "food"]');
  const el = await treeTable({
    initiallyCollapsed: true,
    viewKey: "test.tree",
    rememberExpanded: true,
  });
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    'tr[data-row-key="break"] button.tree-toggle',
  )!.click();
  await el.updateComplete;
  expect(JSON.parse(localStorage.getItem("test.tree:expanded")!)).toEqual(["food", "break"]);
});

test("a clickable row, pinned cell included, takes the lifted surface while hovered or keyboard-focused", async () => {
  const { el } = await narrowTable("end", { rowClick: (row: Row) => row.id });
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-surface-raised", "rgb(30, 40, 50)");
  host.style.setProperty("--wt-color-surface-lifted", "rgb(60, 70, 80)");
  const cells = [...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="b"] td')];
  expect(cells.at(-1)!.dataset.pinned).toBe("end");
  for (const cell of cells)
    expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(60, 70, 80)");
  await userEvent.hover(cells[0]!);
  onTestFinished(() => commands.parkPointer());
  for (const cell of cells) expect(getComputedStyle(cell).backgroundColor).toBe("rgb(60, 70, 80)");
  await commands.parkPointer();
  for (const cell of cells)
    expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(60, 70, 80)");
  await userEvent.keyboard("{Tab}");
  el.shadowRoot!.querySelector<HTMLButtonElement>('tr[data-row-key="b"] .row-activate')!.focus();
  for (const cell of cells) expect(getComputedStyle(cell).backgroundColor).toBe("rgb(60, 70, 80)");
  el.shadowRoot!.querySelector<HTMLButtonElement>('button[aria-label="Edit Bea"]')!.focus();
  for (const cell of cells) expect(getComputedStyle(cell).backgroundColor).toBe("rgb(60, 70, 80)");
  const otherCells = [...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="a"] td')];
  for (const cell of otherCells)
    expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(60, 70, 80)");
});

test("a row that is not clickable does not take the lifted surface on hover", async () => {
  const { el } = await narrowTable("end");
  host.style.setProperty("--wt-color-surface-lifted", "rgb(60, 70, 80)");
  const cells = [...el.shadowRoot!.querySelectorAll<HTMLElement>('tr[data-row-key="b"] td')];
  await userEvent.hover(cells[0]!);
  onTestFinished(() => commands.parkPointer());
  for (const cell of cells)
    expect(getComputedStyle(cell).backgroundColor).not.toBe("rgb(60, 70, 80)");
});

test("in both themes a hovered clickable row looks different from a resting one", async () => {
  for (const theme of ["light", "dark"]) {
    const { el } = await narrowTable("end", { rowClick: (row: Row) => row.id });
    host.setAttribute("data-theme", theme);
    host.style.background = "var(--wt-color-bg)";
    host.style.color = "var(--wt-color-text)";
    const cell = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="b"] td')!;
    const pinned = el.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="b"] td:last-child')!;
    const resting = getComputedStyle(pinned).backgroundColor;
    await userEvent.hover(cell);
    expect(getComputedStyle(cell).backgroundColor, theme).not.toBe(resting);
    expect(getComputedStyle(pinned).backgroundColor, theme).toBe(
      getComputedStyle(cell).backgroundColor,
    );
    await commands.parkPointer();
    cleanup();
  }
});

test("a real pointer click on a wt-button in a clickable row's first cell reaches that button alone", async () => {
  const opened: string[] = [];
  const pressed: string[] = [];
  const el = await table({
    rowClick: (row: Row) => opened.push(row.id),
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (row) =>
          html`<wt-button
            variant="ghost"
            data-test=${`open-${row.id}`}
            @click=${() => pressed.push(row.id)}
            >${row.name}</wt-button
          >`,
      },
      columns[1]!,
    ],
  });
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-test="open-b"]')!);
  expect(pressed).toEqual(["b"]);
  expect(opened).toEqual([]);
});

/** A table whose only movable column cannot be hidden by the last-visible rule. */
const oneMovable: DataTableColumn<Row>[] = [
  { key: "name", label: "Name", cell: (row) => row.name },
  { key: "count", label: "Count", cell: (row) => row.count, choosable: "shown" },
  { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
];

test("no Customise columns control when the only movable column can be neither hidden nor moved", async () => {
  const el = await table({ columns: oneMovable });
  expect(el.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
  expect(el.shadowRoot!.querySelector(".columns-panel")).toBeNull();
  expect(el.shadowRoot!.querySelector(".table-toolbar")).toBeNull();
  const narrow = await table({ columns: [oneMovable[0]!, oneMovable[2]!] });
  expect(narrow.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
});

test("a stored hidden choice for the only movable column leaves it shown and draws no control", async () => {
  localStorage.setItem("test.one-movable:columns", JSON.stringify({ count: false }));
  const el = await table({ columns: oneMovable, viewKey: "test.one-movable" });
  expect(headers(el)).toEqual(["Name", "Count", "Actions"]);
  expect(el.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
  expect(localStorage.getItem("test.one-movable:columns")).toBe('{"count":false}');
});

test("a second movable column brings the control back, and a stored choice applies again", async () => {
  localStorage.setItem("test.two-movable:columns", JSON.stringify({ count: false }));
  const el = await table({ columns: oneMovable, viewKey: "test.two-movable" });
  el.columns = [
    oneMovable[0]!,
    oneMovable[1]!,
    { key: "id", label: "ID", cell: (row) => row.id, choosable: "shown" },
    oneMovable[2]!,
  ];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".columns-trigger")).not.toBeNull();
  expect(headers(el)).toEqual(["Name", "ID", "Actions"]);
});

test("two movable columns that cannot be hidden still offer the control, to reorder them", async () => {
  const el = await table({
    columns: [
      { ...oneMovable[0]!, choosable: "shown" },
      { key: "count", label: "Count", cell: (row) => row.count },
      { key: "id", label: "ID", cell: (row) => row.id },
    ],
  });
  expect(el.shadowRoot!.querySelector(".columns-trigger")).not.toBeNull();
});

test("an open Customise dialog closes when the columns stop offering a choice", async () => {
  const two: DataTableColumn<Row>[] = [
    oneMovable[0]!,
    oneMovable[1]!,
    { key: "id", label: "ID", cell: (row) => row.id, choosable: "shown" },
  ];
  const el = await table({ columns: two });
  await userEvent.click(trigger(el));
  expect(chooserOpen(el)).toBe(true);
  el.columns = oneMovable;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".columns-panel")).toBeNull();
  el.columns = two;
  await el.updateComplete;
  expect(chooserOpen(el)).toBe(false);
});

/** Two fixed columns, an always-shown movable one, and two the person can hide. */
const mixed: DataTableColumn<Row>[] = [
  { key: "name", label: "Name", cell: (row) => row.name },
  { key: "count", label: "Count", cell: (row) => row.count, choosable: "shown" },
  { key: "id", label: "ID", cell: (row) => row.id },
  { key: "extra", label: "Extra", cell: (row) => `x${row.id}`, choosable: "hidden" },
  { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
];

function chooserRow(el: AnyTable, key: string): HTMLElement {
  return panel(el).querySelector<HTMLElement>(`[data-column-row="${key}"]`)!;
}

test("every column name in Customise starts at the same place, a fixed row keeping the handle's room", async () => {
  const el = await table({ columns: mixed });
  await userEvent.click(trigger(el));
  const lefts = ["name", "count", "id", "extra", "actions"].map(
    (key) => chooserRow(el, key).querySelector(".column-name")!.getBoundingClientRect().left,
  );
  for (const left of lefts) expect(left).toBeCloseTo(lefts[1]!, 0);
  for (const key of ["name", "actions"]) {
    const spacer = chooserRow(el, key).querySelector<HTMLElement>(".handle-spacer")!;
    expect(spacer.getAttribute("aria-hidden")).toBe("true");
    expect(chooserRow(el, key).querySelector("button")).toBeNull();
  }
});

test("a column that cannot be hidden says it is always shown, with no eye control", async () => {
  const el = await table({ columns: mixed });
  await userEvent.click(trigger(el));
  for (const key of ["name", "id", "actions"]) {
    const row = chooserRow(el, key);
    expect(row.querySelector("input"), key).toBeNull();
    expect(row.querySelector('wt-icon[name^="eye"]'), key).toBeNull();
    const state = row.querySelector<HTMLElement>(".column-state")!;
    expect(state.textContent!.trim()).toBe("Always shown");
    expect(state.checkVisibility()).toBe(true);
  }
  for (const key of ["count", "extra"]) {
    expect(chooserBox(el, key).disabled, key).toBe(false);
    expect(chooserRow(el, key).querySelector(".column-state"), key).toBeNull();
  }
  el.alwaysShownColumnLabel = "Siempre visible";
  await el.updateComplete;
  expect(chooserRow(el, "name").querySelector(".column-state")!.textContent!.trim()).toBe(
    "Siempre visible",
  );
});

test("the last shown column's eye is refused with a visible reason tied to it", async () => {
  const el = await table({
    columns: [mixed[0]!, mixed[1]!, mixed[3]!, mixed[4]!],
  });
  await userEvent.click(trigger(el));
  const count = chooserBox(el, "count");
  expect(count.disabled).toBe(true);
  const reason = panel(el).querySelector<HTMLElement>(
    `#${count.getAttribute("aria-describedby")}`,
  )!;
  expect(reason.textContent!.trim()).toBe("Keep at least one shown");
  expect(reason.checkVisibility()).toBe(true);
  expect(chooserRowContains(el, "count", reason)).toBe(true);
  expect(chooserBox(el, "extra").hasAttribute("aria-describedby")).toBe(false);
  el.lastShownColumnLabel = "Deja al menos una visible";
  await el.updateComplete;
  expect(reason.textContent!.trim()).toBe("Deja al menos una visible");
  await userEvent.click(chooserRow(el, "extra").querySelector("label")!);
  await el.updateComplete;
  expect(headers(el)).toEqual(["Name", "Count", "Extra", "Actions"]);
  expect(chooserBox(el, "count").disabled).toBe(false);
  expect(chooserBox(el, "count").hasAttribute("aria-describedby")).toBe(false);
  expect(chooserRow(el, "count").querySelector(".column-note")).toBeNull();
});

function chooserRowContains(el: AnyTable, key: string, node: Element): boolean {
  return chooserRow(el, key).contains(node);
}

type StickyRow = {
  id: string;
  parent: string | null;
  name: string;
  kind: "category" | "product";
  price: number;
};
// Categories, a sub-category in each and products under it: long enough to scroll a 560 px box,
// and wide enough to scroll a 320 px one sideways.
const stickyRows: StickyRow[] = ["Food", "Drink", "Bakery", "Deli"].flatMap((top, t) => [
  { id: `c${t}`, parent: null, name: top, kind: "category" as const, price: 0 },
  { id: `c${t}s`, parent: `c${t}`, name: `${top} specials`, kind: "category" as const, price: 0 },
  ...Array.from({ length: 6 }, (_, p) => ({
    id: `p${t}-${p}`,
    parent: `c${t}s`,
    name: `${top} item ${p}`,
    kind: "product" as const,
    price: p + 1,
  })),
]);
const stickyColumns: DataTableColumn<StickyRow>[] = [
  { key: "name", label: "Name", cell: (r) => `${r.name}: ${wide}`, sortValue: (r) => r.name },
  {
    key: "kind",
    label: "Kind",
    cell: (r) => r.kind,
    choosable: "shown",
    filter: {
      label: "Kind",
      allLabel: "Any kind",
      value: (r) => r.kind,
      options: [
        { value: "category", label: "Category" },
        { value: "product", label: "Product" },
      ],
    },
  },
  {
    key: "price",
    label: "Price",
    cell: (r) => `${r.price}: ${wide}`,
    sortValue: (r) => r.price,
    choosable: "shown",
  },
  {
    key: "actions",
    label: "Actions",
    pinned: "end",
    cell: (r) =>
      html`<wt-row-actions label=${`Actions for ${r.name}`} align="end"
        ><button>Edit</button><button>Move</button><button>Delete</button></wt-row-actions
      >`,
  },
];

async function stickyTable(
  props: Partial<WtDataTable<StickyRow>> = {},
): Promise<{ el: WtDataTable<StickyRow>; scroll: HTMLElement }> {
  const el = (await mount(
    '<wt-data-table aria-label="Products"></wt-data-table>',
  )) as WtDataTable<StickyRow>;
  el.style.width = "320px";
  el.style.setProperty("--wt-table-max", "560px");
  Object.assign(el, {
    rows: stickyRows,
    columns: stickyColumns,
    rowKey: (r: StickyRow) => r.id,
    rowParent: (r: StickyRow) => r.parent,
    searchable: true,
    ...props,
  });
  await el.updateComplete;
  return { el, scroll: el.shadowRoot!.querySelector<HTMLElement>(".scroll")! };
}

const settle = () => new Promise((resolve) => requestAnimationFrame(resolve));
const centreOf = (box: DOMRect) => [box.x + box.width / 2, box.y + box.height / 2] as const;
const stickyHeadings = (el: WtDataTable<StickyRow>) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>("thead th"),
];
/** The top of the box's scrollport: below its own border. */
const scrollportTop = (scroll: HTMLElement) =>
  scroll.getBoundingClientRect().top + scroll.clientTop;

/** A point in the part of a heading the box shows, clear of the pinned corner; null when none is. */
function headingPoint(el: WtDataTable<StickyRow>, scroll: HTMLElement, heading: HTMLElement) {
  const box = heading.getBoundingClientRect();
  const port = scroll.getBoundingClientRect();
  const corner = el.shadowRoot!.querySelector('th[data-pinned="end"]')!.getBoundingClientRect();
  const left = Math.max(box.left, port.left + scroll.clientLeft);
  const right = heading.dataset.pinned ? box.right : Math.min(box.right, corner.left);
  if (right - left < 4) return null;
  return [(left + right) / 2, box.y + box.height / 2] as const;
}

test("a capped table scrolls its rows inside its own box, under headings and a toolbar that stay put", async () => {
  const { el, scroll } = await stickyTable();
  expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
  expect(scroll.getBoundingClientRect().bottom).toBeCloseTo(el.getBoundingClientRect().bottom, 0);
  const toolbar = () =>
    el.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect().toJSON();
  const before = toolbar();
  scroll.scrollTop = 300;
  await settle();
  expect(scroll.scrollTop).toBe(300);
  expect(toolbar()).toEqual(before);
  let checked = 0;
  for (const left of [0, scroll.scrollWidth]) {
    scroll.scrollLeft = left;
    await settle();
    for (const heading of stickyHeadings(el)) {
      const label = `${heading.textContent!.trim()} at scrollLeft ${left}`;
      expect(heading.getBoundingClientRect().top, label).toBeCloseTo(scrollportTop(scroll), 0);
      const point = headingPoint(el, scroll, heading);
      if (!point) continue;
      // A row really is under the heading here, so the heading winning the hit test is its doing.
      const under = [...el.shadowRoot!.querySelectorAll("tbody tr")].find((row) => {
        const r = row.getBoundingClientRect();
        return r.top <= point[1] && r.bottom >= point[1];
      });
      expect(under, label).toBeDefined();
      const hit = el.shadowRoot!.elementFromPoint(...point);
      expect(hit !== null && heading.contains(hit), label).toBe(true);
      checked++;
    }
  }
  expect(checked).toBeGreaterThanOrEqual(stickyHeadings(el).length);
});

test("a sticky heading's sort button and the Filters button work while rows are scrolled under them", async () => {
  const { el, scroll } = await stickyTable();
  const sort = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-sort="price"]')!;
  scroll.scrollTop = 300;
  scroll.scrollLeft = sort.closest("th")!.offsetLeft;
  await settle();
  const [x, y] = centreOf(sort.getBoundingClientRect());
  const hit = el.shadowRoot!.elementFromPoint(x, y);
  expect(hit !== null && sort.contains(hit)).toBe(true);
  const sorts: unknown[] = [];
  el.addEventListener("wt-sort-change", (event) => sorts.push((event as CustomEvent).detail));
  await userEvent.click(sort);
  expect(sorts).toEqual([{ sortKey: "price", sortDirection: "ascending" }]);
  const filters = el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
  await userEvent.click(filters);
  const panelEl = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
  expect(panelEl.matches(":popover-open")).toBe(true);
  // The panel opens over the sticky headings, not under them.
  const headingCentre = headingPoint(el, scroll, sort.closest("th")!)!;
  const panelBox = panelEl.getBoundingClientRect();
  expect(headingCentre[0]).toBeGreaterThan(panelBox.left);
  expect(headingCentre[0]).toBeLessThan(panelBox.right);
  expect(headingCentre[1]).toBeGreaterThan(panelBox.top);
  expect(headingCentre[1]).toBeLessThan(panelBox.bottom);
  const over = el.shadowRoot!.elementFromPoint(...headingCentre);
  expect(over !== null && panelEl.contains(over)).toBe(true);
});

test("a sticky table's headings stay over their own columns at every sideways scroll, after a column is hidden and another moved", async () => {
  const { el, scroll } = await stickyTable();
  expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
  scroll.scrollTop = 200;
  const aligned = async (label: string) => {
    for (const left of [0, scroll.scrollWidth / 3, scroll.scrollWidth]) {
      scroll.scrollLeft = left;
      await settle();
      const headings = stickyHeadings(el);
      const rowUnder = [...el.shadowRoot!.querySelectorAll("tbody tr")].find(
        (row) => row.getBoundingClientRect().top > headings[0]!.getBoundingClientRect().bottom,
      )!;
      const cells = [...rowUnder.querySelectorAll("td")];
      expect(cells).toHaveLength(headings.length);
      headings.forEach((heading, index) => {
        const head = heading.getBoundingClientRect();
        const cell = cells[index]!.getBoundingClientRect();
        expect(head.left, `${label}, column ${index}, scrollLeft ${left}`).toBeCloseTo(
          cell.left,
          0,
        );
        expect(head.right, `${label}, column ${index}, scrollLeft ${left}`).toBeCloseTo(
          cell.right,
          0,
        );
        expect(head.top, `${label}, column ${index}`).toBeCloseTo(scrollportTop(scroll), 0);
      });
    }
  };
  await aligned("as drawn");
  await userEvent.click(trigger(el));
  chooserBox(el, "kind").click();
  await el.updateComplete;
  expect(stickyHeadings(el).map((th) => th.textContent!.trim())).toEqual([
    "Name",
    "Price",
    "Actions",
  ]);
  await aligned("kind hidden");
  chooserBox(el, "kind").click();
  await el.updateComplete;
  panel(el).querySelector<HTMLButtonElement>('[data-reorder="price"]')!.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  expect(stickyHeadings(el).map((th) => th.textContent!.trim())).toEqual([
    "Name",
    "Price",
    "Kind",
    "Actions",
  ]);
  // The open dialog's backdrop, in the top layer, is what a press on a sticky heading reaches.
  const heading = headingPoint(el, scroll, stickyHeadings(el).at(-1)!)!;
  expect(el.shadowRoot!.elementFromPoint(...heading)).toBe(panel(el));
  await userEvent.keyboard("{Escape}");
  await el.updateComplete;
  await aligned("price moved");
});

test("a sticky table's pinned heading holds the corner above the other headings and the pinned cells", async () => {
  const { el, scroll } = await stickyTable();
  scroll.scrollTop = 250;
  scroll.scrollLeft = scroll.scrollWidth / 3;
  await settle();
  const corner = el.shadowRoot!.querySelector<HTMLElement>('th[data-pinned="end"]')!;
  const box = corner.getBoundingClientRect();
  const port = scroll.getBoundingClientRect();
  expect(box.right).toBeCloseTo(port.left + scroll.clientLeft + scroll.clientWidth, 0);
  expect(box.top).toBeCloseTo(scrollportTop(scroll), 0);
  const [x, y] = centreOf(box);
  // Under the corner pass both an unpinned heading and a pinned body cell.
  const passing = stickyHeadings(el).find((th) => {
    const r = th.getBoundingClientRect();
    return th !== corner && r.left <= x && r.right >= x;
  });
  expect(passing).toBeDefined();
  const pinnedUnder = [...el.shadowRoot!.querySelectorAll('td[data-pinned="end"]')].find((td) => {
    const r = td.getBoundingClientRect();
    return r.top <= y && r.bottom >= y;
  });
  expect(pinnedUnder).toBeDefined();
  const hit = el.shadowRoot!.elementFromPoint(x, y);
  expect(hit !== null && corner.contains(hit)).toBe(true);
});

test("scrolled to its end, a sticky table shows its last row whole below the headings, inside its box", async () => {
  const { el, scroll } = await stickyTable();
  scroll.scrollTop = scroll.scrollHeight;
  await settle();
  const last = [...el.shadowRoot!.querySelectorAll("tbody tr")].at(-1)!.getBoundingClientRect();
  const port = scroll.getBoundingClientRect();
  const headingsBottom = stickyHeadings(el)[0]!.getBoundingClientRect().bottom;
  expect(last.top).toBeGreaterThanOrEqual(headingsBottom - 0.5);
  expect(last.bottom).toBeLessThanOrEqual(port.bottom - scroll.clientTop + 0.5);
  for (const heading of stickyHeadings(el))
    expect(heading.getBoundingClientRect().bottom).toBeLessThanOrEqual(port.bottom);
  expect(port.bottom).toBeCloseTo(el.getBoundingClientRect().bottom, 0);
});

test("revealRow in a sticky table lands the row whole below the headings", async () => {
  const { el, scroll } = await stickyTable({ initiallyCollapsed: true });
  el.setExpanded("c3", true);
  el.setExpanded("c3s", true);
  await el.updateComplete;
  scroll.scrollTop = scroll.scrollHeight;
  await settle();
  for (const key of ["p0-2", "p3-5", "p0-0"]) {
    await el.revealRow(key);
    await settle();
    const row = el.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!.getBoundingClientRect();
    const headingsBottom = stickyHeadings(el)[0]!.getBoundingClientRect().bottom;
    const port = scroll.getBoundingClientRect();
    expect(row.top, key).toBeGreaterThanOrEqual(headingsBottom - 0.5);
    expect(row.bottom, key).toBeLessThanOrEqual(port.bottom - scroll.clientTop + 0.5);
  }
});

/** Reveals an early row from the box's end without waiting for a frame first. */
async function revealFromEnd(el: WtDataTable<StickyRow>, scroll: HTMLElement) {
  scroll.scrollTop = scroll.scrollHeight;
  expect(scroll.scrollTop).toBeGreaterThan(0);
  await el.revealRow("p0-2");
  const row = el.shadowRoot!.querySelector('tr[data-row-key="p0-2"]')!.getBoundingClientRect();
  expect(row.top).toBeGreaterThanOrEqual(
    stickyHeadings(el)[0]!.getBoundingClientRect().bottom - 0.5,
  );
}

test("revealRow straight after a sticky table first draws lands the row below the headings", async () => {
  const { el, scroll } = await stickyTable();
  await revealFromEnd(el, scroll);
});

test("revealRow straight after a cap is applied lands the row below the headings", async () => {
  const { el, scroll } = await stickyTable();
  el.style.setProperty("--wt-table-max", "480px");
  await el.updateComplete;
  await revealFromEnd(el, scroll);
});

test("a sticky table's scroll padding is set as soon as its headings are drawn, before a frame", async () => {
  const { el, scroll } = await stickyTable();
  el.style.setProperty("--wt-table-max", "480px");
  await el.updateComplete;
  const headHeight = el.shadowRoot!.querySelector("thead")!.getBoundingClientRect().height;
  expect(scroll.style.scrollPaddingBlockStart).toBe(`${headHeight}px`);
});

test("revealRow straight after a sticky table's headings grow lands the row below them", async () => {
  const { el, scroll } = await stickyTable();
  await settle();
  const before = stickyHeadings(el)[0]!.getBoundingClientRect().height;
  host.style.setProperty("--wt-space-3", "40px");
  expect(stickyHeadings(el)[0]!.getBoundingClientRect().height).toBeGreaterThan(before);
  await revealFromEnd(el, scroll);
});

test("revealRow, scrolling up from the end, puts each row of a fractional height wholly below the headings", async () => {
  // Each row is 0.3 px off a whole pixel more than the one above, so the rows' tops cover every
  // fraction, and a scroll position the browser rounds to a whole pixel can land a row under them.
  const { el, scroll } = await stickyTable({
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (r) => html`<div style="block-size: 30.3px">${r.name}</div>`,
      },
    ],
  });
  await settle();
  const products = stickyRows.filter((r) => r.kind === "product").map((r) => r.id);
  const under: string[] = [];
  for (const key of products) {
    scroll.scrollTop = scroll.scrollHeight;
    await settle();
    await el.revealRow(key);
    await settle();
    const row = el.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!.getBoundingClientRect();
    if (row.top < stickyHeadings(el)[0]!.getBoundingClientRect().bottom) under.push(key);
  }
  expect(products.length).toBeGreaterThan(10);
  expect(under).toEqual([]);
});

test("revealRow keeps the scroll position inside a row taller than the view that already spans it", async () => {
  const { el, scroll } = await stickyTable({
    columns: [
      {
        key: "name",
        label: "Name",
        cell: (r) =>
          html`<div style=${r.id === "p1-2" ? "block-size: 900px" : "block-size: 30.3px"}>
            ${r.name}
          </div>`,
      },
    ],
  });
  await settle();
  const tr = el.shadowRoot!.querySelector('tr[data-row-key="p1-2"]')!;
  scroll.scrollTop += tr.getBoundingClientRect().top - scroll.getBoundingClientRect().top + 200;
  await settle();
  const before = scroll.scrollTop;
  expect(tr.getBoundingClientRect().top).toBeLessThan(
    stickyHeadings(el)[0]!.getBoundingClientRect().bottom - 1,
  );
  expect(tr.getBoundingClientRect().bottom).toBeGreaterThan(scroll.getBoundingClientRect().bottom);
  await el.revealRow("p1-2");
  await settle();
  expect(scroll.scrollTop).toBe(before);
});

test("revealRow leaves the scroll position alone when the row is already wholly in view", async () => {
  const { el, scroll } = await stickyTable();
  await settle();
  scroll.scrollTop = 300;
  await settle();
  const headingsBottom = stickyHeadings(el)[0]!.getBoundingClientRect().bottom;
  const port = scroll.getBoundingClientRect();
  const shown = [...el.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].find(
    (tr) => {
      const box = tr.getBoundingClientRect();
      return box.top > headingsBottom + 50 && box.bottom < port.bottom - 50;
    },
  )!;
  await el.revealRow(shown.dataset.rowKey!);
  await settle();
  expect(scroll.scrollTop).toBe(300);
});

test("revealRow straight after a sticky table's rows come back from loading lands the row below the headings", async () => {
  const { el } = await stickyTable();
  el.loading = true;
  await el.updateComplete;
  el.loading = false;
  await el.updateComplete;
  await revealFromEnd(el, el.shadowRoot!.querySelector<HTMLElement>(".scroll")!);
});

test("tabbing back to a row hidden under a sticky table's headings scrolls it out from under them", async () => {
  const { el, scroll } = await stickyTable();
  await settle();
  scroll.scrollTop = 300;
  await settle();
  const headingsBottom = stickyHeadings(el)[0]!.getBoundingClientRect().bottom;
  // The last row whose menu button sits behind the headings.
  const hidden = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-row-actions")]
    .filter((menu) => {
      const box = menu.getBoundingClientRect();
      return box.top < headingsBottom && box.bottom > scrollportTop(scroll);
    })
    .at(-1)!;
  expect(hidden).toBeDefined();
  const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-row-actions")];
  rows[rows.indexOf(hidden) + 1]!.shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await settle();
  expect(hidden.shadowRoot!.activeElement).toBe(hidden.shadowRoot!.querySelector("button"));
  expect(hidden.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    stickyHeadings(el)[0]!.getBoundingClientRect().bottom - 0.5,
  );
});

test("a row menu opened in a sticky table is not clipped by the table's box", async () => {
  const { el, scroll } = await stickyTable();
  const port = scroll.getBoundingClientRect();
  // The last row whose menu button is in view, so its menu opens below the box's end.
  const actions = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-row-actions")]
    .filter((menu) => menu.getBoundingClientRect().bottom <= port.bottom)
    .at(-1)!;
  await userEvent.click(actions.shadowRoot!.querySelector("button")!);
  const popup = actions.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  const box = popup.getBoundingClientRect();
  expect(box.bottom).toBeGreaterThan(port.bottom);
  const hit = actions.shadowRoot!.elementFromPoint(box.x + box.width / 2, box.bottom - 4);
  expect(hit !== null && popup.contains(hit)).toBe(true);
  popup.hidePopover();
});

test("a sticky table's headings are opaque and draw their own lower line from tokens", async () => {
  const { el, scroll } = await stickyTable();
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
  scroll.scrollTop = 300;
  await settle();
  for (const heading of stickyHeadings(el)) {
    expect(getComputedStyle(heading).backgroundColor, heading.textContent!).toBe("rgb(7, 8, 9)");
    expect(getComputedStyle(heading).borderBottomWidth).toBe("0px");
    const line = getComputedStyle(heading, "::after");
    expect(line.borderBottomWidth).toBe("1px");
    expect(line.borderBottomStyle, heading.textContent!).toBe("solid");
    expect(line.borderBottomColor, heading.textContent!).toBe("rgb(1, 2, 3)");
  }
});

test("a filtered sticky heading keeps its filtered line and its sort marker shows", async () => {
  const { el, scroll } = await stickyTable({ sortKey: "price" });
  await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!);
  await chooseOption(el.shadowRoot!.querySelector('wt-combobox[data-filter="kind"]')!, "product");
  el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!.hidePopover();
  await el.updateComplete;
  scroll.scrollTop = 200;
  scroll.scrollLeft = el
    .shadowRoot!.querySelector<HTMLElement>('[data-sort="price"]')!
    .closest("th")!.offsetLeft;
  await settle();
  const kind = el.shadowRoot!.querySelector<HTMLElement>("th[data-filtered]")!;
  expect(getComputedStyle(kind.querySelector(".heading-label")!).textDecorationLine).toBe(
    "underline",
  );
  expect(el.shadowRoot!.querySelector("wt-count-badge")!.shadowRoot!.textContent).toBe("1");
  const marker = el.shadowRoot!.querySelector('[data-sort="price"] .indicator')!;
  expect(marker.textContent).toBe("▲");
  const [x, y] = centreOf(marker.getBoundingClientRect());
  const hit = el.shadowRoot!.elementFromPoint(x, y);
  expect(hit !== null && marker.closest("th")!.contains(hit)).toBe(true);
});

test("without a cap the table grows with its rows", async () => {
  const { el, scroll } = await stickyTable();
  el.style.removeProperty("--wt-table-max");
  await settle();
  expect(scroll.scrollHeight).toBe(scroll.clientHeight);
  expect(scroll.getBoundingClientRect().bottom).toBeCloseTo(el.getBoundingClientRect().bottom, 0);
});

/** An actions column whose one item reports the row it was drawn for, so a menu that ends up in
 * another row's place is caught acting on that other row. */
function actingColumn<R extends { id: string }>(acted: string[]): DataTableColumn<R> {
  return {
    key: "actions",
    label: "Actions",
    pinned: "end",
    cell: (r) =>
      html`<wt-row-actions label=${`Actions for ${r.id}`} align="end"
        ><button data-test="act" @click=${() => acted.push(r.id)}>Delete</button></wt-row-actions
      >`,
  };
}

async function moveUnderOpenMenu(
  el: WtDataTable<{ id: string }>,
  key: string,
  redraw: () => void,
): Promise<{ menu: HTMLElement; rowOfMenu: () => string | undefined }> {
  const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    `tr[data-row-key="${key}"] wt-row-actions`,
  )!;
  menu.show();
  redraw();
  await el.updateComplete;
  return { menu, rowOfMenu: () => menu.closest<HTMLElement>("tr")?.dataset.rowKey };
}

test("a row's open menu stays bound to its own row when a redraw inserts a row above it", async () => {
  const acted: string[] = [];
  const el = await table({ columns: [...columns, actingColumn<Row>(acted)] });
  const { menu, rowOfMenu } = await moveUnderOpenMenu(
    el as unknown as WtDataTable<{ id: string }>,
    "a",
    () => (el.rows = [{ id: "c", name: "Cy", count: 1 }, ...rows]),
  );
  expect(rowOfMenu()).toBe("a");
  menu.querySelector<HTMLElement>('[data-test="act"]')!.click();
  expect(acted).toEqual(["a"]);
});

test("in a tree, a row's open menu stays bound to its own row when a redraw inserts a row above it", async () => {
  const acted: string[] = [];
  const el = await treeTable({ columns: [...treeColumns, actingColumn<TreeRow>(acted)] });
  const { menu, rowOfMenu } = await moveUnderOpenMenu(
    el as unknown as WtDataTable<{ id: string }>,
    "drinks",
    () => (el.rows = [{ id: "bar", parent: null, name: "Bar" }, ...treeRows]),
  );
  expect(treeKeys(el)).toEqual(["bar", "food", "break", "eggs", "drinks"]);
  expect(rowOfMenu()).toBe("drinks");
  menu.querySelector<HTMLElement>('[data-test="act"]')!.click();
  expect(acted).toEqual(["drinks"]);
});

test("rows that share a key are each drawn with their own content, through a reorder", async () => {
  const row = (id: string): Row => ({ id, name: id.toUpperCase(), count: 0 });
  const el = await table({
    rowKey: (r) =>
      r.id === "p" || r.id === "q" ? "pq" : r.id === "r" || r.id === "s" ? "rs" : r.id,
    rows: ["s", "u", "q", "t"].map(row),
  });
  expect(rowText(el)).toEqual(["S0Edit", "U0Edit", "Q0Edit", "T0Edit"]);
  el.rows = ["p", "r", "q", "u", "w"].map(row);
  await el.updateComplete;
  expect(rowText(el)).toEqual(["P0Edit", "R0Edit", "Q0Edit", "U0Edit", "W0Edit"]);
});

test("rows that share a key three at a time are each drawn, through a reorder", async () => {
  const row = (id: string): Row => ({ id, name: id.toUpperCase(), count: 0 });
  const el = await table({
    rowKey: (r) => ("pqr".includes(r.id) ? "pqr" : "stu".includes(r.id) ? "stu" : r.id),
    rows: ["v", "q", "p", "w", "u"].map(row),
  });
  el.rows = ["p", "w", "r", "q", "u", "s"].map(row);
  await el.updateComplete;
  expect(rowText(el)).toEqual(["P0Edit", "W0Edit", "R0Edit", "Q0Edit", "U0Edit", "S0Edit"]);
});

/** A table with a control a screen slots at the toolbar's start, and the given
 * width, in a 1280×900 window unless the test changes it. */
async function filteredTable<R>(
  width: number,
  props: Partial<WtDataTable<R>>,
): Promise<{
  el: WtDataTable<R>;
  root: ShadowRoot;
  trigger: HTMLButtonElement;
  panel: HTMLElement;
}> {
  const el = (await mount(
    `<wt-data-table aria-label="Products"
      ><input slot="toolbar-start" type="search" aria-label="Search products"
    /></wt-data-table>`,
  )) as WtDataTable<R>;
  el.style.width = `${width}px`;
  Object.assign(el, props);
  await el.updateComplete;
  await settle();
  const root = el.shadowRoot!;
  return {
    el,
    root,
    trigger: root.querySelector<HTMLButtonElement>(".filters-trigger")!,
    panel: root.querySelector<HTMLElement>(".filters-panel")!,
  };
}

async function inWindow(width: number, height: number, body: () => Promise<void>): Promise<void> {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(width, height);
  try {
    await body();
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
}

const stickyTree = {
  rows: stickyRows,
  columns: stickyColumns,
  rowKey: (r: StickyRow) => r.id,
  rowParent: (r: StickyRow) => r.parent,
  expandAllLabel: "Expand all",
  collapseAllLabel: "Collapse all",
} satisfies Partial<WtDataTable<StickyRow>>;

const firstChoice = (panel: HTMLElement) =>
  panel.querySelector<WtCombobox>(".filter-section .table-filter")!;

/** Picks a row in a filter of a panel that is already open, as a person would. */
async function pickInOpenPanel(filter: WtCombobox, label: string): Promise<void> {
  await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
  await filter.updateComplete;
  const row = [...filter.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent!.trim() === label,
  )!;
  await userEvent.click(row);
  await filter.updateComplete;
}

test("Filters is drawn first, as an icon button named by its label and its count, with the panel it controls", async () => {
  const status = withStatus[1]!;
  const { el, root, trigger } = await filteredTable<RowS>(900, {
    rows: rowsS,
    rowKey: (r: RowS) => r.id,
    columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
  });
  const toolbar = root.querySelector(".table-toolbar")!;
  expect([...toolbar.children].find((child) => child.getClientRects().length)).toBe(trigger);
  const search = el.querySelector("input")!;
  expect(trigger.getBoundingClientRect().right).toBeLessThanOrEqual(
    search.getBoundingClientRect().left,
  );
  expect(trigger.getAttribute("aria-label")).toBe("Filters 1");
  const icon = trigger.querySelector('wt-icon[name="table-filter"]')!.getBoundingClientRect();
  const badge = trigger.querySelector("wt-count-badge")!;
  expect(badge.shadowRoot!.textContent).toBe("1");
  const count = badge.getBoundingClientRect();
  const button = trigger.getBoundingClientRect();
  expect(count.left).toBeGreaterThan(icon.right);
  expect(count.right).toBeLessThan(button.right);
  expect(count.top + count.height / 2).toBeCloseTo(icon.top + icon.height / 2, 0);
  expect(trigger.hasAttribute("aria-describedby")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(root.getElementById(trigger.getAttribute("aria-controls")!)).toBe(
    root.querySelector(".filters-panel"),
  );
  const tooltip = trigger.querySelector(".icon-tooltip")!;
  expect(tooltip.textContent!.trim()).toBe("Filters");
  expect(tooltip.getAttribute("aria-hidden")).toBe("true");
  expect(trigger.getBoundingClientRect().width).toBeLessThan(
    trigger.getBoundingClientRect().height * 2,
  );
});

test("a table with a filter column and no other setting draws the Filters icon button before its search box, and opens the panel beside the rows from 768 px and full screen below", async () => {
  onTestFinished(() => commands.parkPointer());
  await inWindow(1280, 900, async () => {
    for (const width of [768, 767]) {
      const el = await tableS({ searchable: true, columns: withStatus });
      el.style.width = `${width}px`;
      await settle();
      const root = el.shadowRoot!;
      const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
      const search = root.querySelector(".table-search")!;
      const panel = root.querySelector<HTMLElement>(".filters-panel")!;
      const toolbar = root.querySelector(".table-toolbar")!;
      expect([...toolbar.children].find((child) => child.getClientRects().length)).toBe(trigger);
      expect(trigger.getBoundingClientRect().right).toBeLessThanOrEqual(
        search.getBoundingClientRect().left,
      );
      expect(trigger.getAttribute("aria-label")).toBe("Filters");
      expect(trigger.querySelector('wt-icon[name="table-filter"]')).not.toBeNull();
      expect(panel.parentElement).toBe(root.querySelector(".table-body"));
      await userEvent.click(trigger);
      await el.updateComplete;
      await settle();
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      if (width >= 768) {
        expect(panel.hasAttribute("data-side")).toBe(true);
        expect(panel.matches(":popover-open")).toBe(false);
        expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(
          root.querySelector(".scroll")!.getBoundingClientRect().left,
        );
      } else {
        expect(panel.hasAttribute("data-side")).toBe(false);
        expect(panel.matches(":popover-open")).toBe(true);
        expect(panel.hasAttribute("data-fullscreen")).toBe(true);
        expect(panel.getBoundingClientRect().width).toBe(innerWidth);
      }
      cleanup();
    }
  });
});

test("a table taken off the page with its full-screen Filters open accepts new columns", async () => {
  await inWindow(390, 844, async () => {
    const { el, trigger, panel } = await filteredTable<StickyRow>(390, stickyTree);
    trigger.click();
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(true);
    el.remove();
    el.columns = [...stickyColumns];
    await expect(el.updateComplete).resolves.toBe(true);
  });
});

test("a table put back on the page after leaving with its full-screen Filters open shows Filters closed, and one click opens them", async () => {
  onTestFinished(() => commands.parkPointer());
  await inWindow(390, 844, async () => {
    const { el, trigger, panel } = await filteredTable<StickyRow>(390, stickyTree);
    const parent = el.parentElement!;
    trigger.click();
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(true);
    el.remove();
    el.columns = [...stickyColumns];
    await el.updateComplete;
    parent.append(el);
    await el.updateComplete;
    await settle();
    expect(panel.matches(":popover-open")).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });
});

test("the Filters button's tooltip shows on hover and on keyboard focus, over the sticky headings, and Escape hides it", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger } = await filteredTable<StickyRow>(900, {
      ...stickyTree,
      filtersLabel: "Show only some rows",
    });
    el.style.setProperty("--wt-table-max", "560px");
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    scroll.scrollTop = 200;
    await settle();
    const tooltip = trigger.querySelector<HTMLElement>(".icon-tooltip")!;
    const shown = () => getComputedStyle(tooltip).display !== "none";
    expect(shown()).toBe(false);
    await userEvent.hover(trigger);
    expect(shown()).toBe(true);
    const tip = tooltip.getBoundingClientRect();
    const button = trigger.getBoundingClientRect();
    // Inside the button's own border.
    expect(tip.left - button.left).toBeGreaterThanOrEqual(0);
    expect(tip.left - button.left).toBeLessThanOrEqual(1);
    expect(tip.top).toBeGreaterThanOrEqual(button.bottom);
    // One line, wider than the button it names.
    expect(tip.width).toBeGreaterThan(button.width);
    expect(tip.height).toBeLessThan(button.height);
    const heading = root.querySelector("thead th")!.getBoundingClientRect();
    expect(tip.bottom).toBeGreaterThan(heading.top);
    const hit = root.elementFromPoint(tip.left + 4, tip.bottom - 2);
    expect(hit !== null && tooltip.contains(hit)).toBe(true);
    await userEvent.keyboard("{Shift}");
    expect(shown()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(trigger.matches(":hover")).toBe(true);
    expect(shown()).toBe(false);
    await userEvent.unhover(trigger);
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.tab();
    expect(root.activeElement).toBe(trigger);
    expect(trigger.matches(":focus-visible")).toBe(true);
    expect(shown()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(root.activeElement).toBe(trigger);
    expect(shown()).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await userEvent.tab();
    await userEvent.tab({ shift: true });
    expect(root.activeElement).toBe(trigger);
    expect(shown()).toBe(true);
  });
});

test("a click on the Filters button's tooltip, where it lies over the headings, leaves Filters closed; a click on its icon opens it", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger } = await filteredTable<StickyRow>(900, stickyTree);
    el.style.setProperty("--wt-table-max", "560px");
    await settle();
    const tooltip = trigger.querySelector<HTMLElement>(".icon-tooltip")!;
    await userEvent.hover(trigger);
    expect(root.querySelector("thead th")!.getBoundingClientRect().top).toBeLessThan(
      tooltip.getBoundingClientRect().bottom,
    );
    await userEvent.click(tooltip);
    await el.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(trigger.querySelector("wt-icon")!);
    await el.updateComplete;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });
});

test("a wide Filters panel opens in the flow at the rows' leading side, with the rows visible beside it, and closing gives the rows back the width", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger, panel } = await filteredTable<StickyRow>(900, stickyTree);
    el.style.setProperty("--wt-table-max", "560px");
    await settle();
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const full = scroll.getBoundingClientRect().width;
    expect(getComputedStyle(panel).display).toBe("none");
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(false);
    expect(getComputedStyle(panel).display).not.toBe("none");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const filter = firstChoice(panel);
    await vi.waitFor(() =>
      expect(filter.shadowRoot!.activeElement).toBe(filter.shadowRoot!.querySelector(".trigger")),
    );
    const side = panel.getBoundingClientRect();
    const box = scroll.getBoundingClientRect();
    expect(side.left).toBeCloseTo(el.getBoundingClientRect().left, 0);
    expect(side.right).toBeLessThanOrEqual(box.left);
    expect(side.top).toBeCloseTo(box.top, 0);
    expect(box.width).toBeLessThan(full - side.width);
    expect(box.width).toBeGreaterThan(440);
    const row = root
      .querySelector<HTMLElement>('tr[data-row-key="c0"] td')!
      .getBoundingClientRect();
    const hit = root.elementFromPoint(row.left + 8, row.top + row.height / 2);
    expect(hit !== null && root.querySelector('tr[data-row-key="c0"]')!.contains(hit)).toBe(true);
    await userEvent.click(root.querySelector("thead th")!);
    expect(getComputedStyle(panel).display).not.toBe("none");
    root.querySelector<HTMLButtonElement>(".filters-close")!.click();
    await el.updateComplete;
    expect(getComputedStyle(panel).display).toBe("none");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(root.activeElement).toBe(trigger);
    expect(scroll.getBoundingClientRect().width).toBeCloseTo(full, 0);
    await userEvent.click(trigger);
    await el.updateComplete;
    await vi.waitFor(() =>
      expect(filter.shadowRoot!.activeElement).toBe(filter.shadowRoot!.querySelector(".trigger")),
    );
    await userEvent.keyboard("{Escape}");
    await el.updateComplete;
    expect(getComputedStyle(panel).display).toBe("none");
    expect(root.activeElement).toBe(trigger);
    await userEvent.click(trigger);
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(getComputedStyle(panel).display).toBe("none");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
});

test("a filter chosen in the side panel does not hold the rows at the narrower width once it closes", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger, panel } = await filteredTable<RowS>(900, {
      rows: rowsS,
      rowKey: (r: RowS) => r.id,
      columns: withStatus,
    });
    await userEvent.click(trigger);
    await el.updateComplete;
    await pickInOpenPanel(firstChoice(panel), "Active");
    await el.updateComplete;
    expect(rowKeysS(el)).toEqual(["1"]);
    root.querySelector<HTMLButtonElement>(".filters-close")!.click();
    await el.updateComplete;
    await settle();
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    expect(root.querySelector("table")!.getBoundingClientRect().width).toBeCloseTo(
      scroll.clientWidth,
      0,
    );
  });
});

test.each([
  [390, 390],
  [1280, 500],
])(
  "in a %i px window a %i px table opens Filters full screen, keeping Tab inside",
  async (windowWidth, width) => {
    await inWindow(windowWidth, 900, async () => {
      const { el, root, trigger, panel } = await filteredTable<RowS>(width, {
        rows: rowsS,
        rowKey: (r: RowS) => r.id,
        columns: [...withStatus, { ...withStatus[1]!, key: "other-status" }],
      });
      await userEvent.click(trigger);
      await el.updateComplete;
      expect(panel.matches(":popover-open")).toBe(true);
      const box = panel.getBoundingClientRect();
      expect(box.left).toBeCloseTo(0, 0);
      expect(box.width).toBeCloseTo(windowWidth, 0);
      expect(box.height).toBeCloseTo(900, 0);
      const first = firstChoice(panel);
      await vi.waitFor(() =>
        expect(first.shadowRoot!.activeElement).toBe(first.shadowRoot!.querySelector(".trigger")),
      );
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
      expect(root.activeElement).toBe(panel.querySelector(".filters-close"));
      const last = panel
        .querySelectorAll<WtCombobox>("wt-combobox")[1]!
        .shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
      last.focus();
      await userEvent.keyboard("{Tab}");
      expect(root.activeElement).toBe(panel.querySelector(".filters-clear-all"));
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect(panel.matches(":popover-open")).toBe(false);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(root.activeElement).toBe(trigger);
    });
  },
);

test("an open Filters panel moves between the side and full screen as the table's width crosses the threshold, keeping its choices", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger, panel } = await filteredTable<RowS>(900, {
      rows: rowsS,
      rowKey: (r: RowS) => r.id,
      columns: withStatus,
    });
    await userEvent.click(trigger);
    await el.updateComplete;
    await pickInOpenPanel(firstChoice(panel), "Inactive");
    await el.updateComplete;
    expect(rowKeysS(el)).toEqual(["2"]);
    el.style.width = "500px";
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(panel.getBoundingClientRect().width).toBeCloseTo(1280, 0);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(firstChoice(panel).value).toBe("off");
    expect(rowKeysS(el)).toEqual(["2"]);
    el.style.width = "900px";
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(false));
    await el.updateComplete;
    expect(getComputedStyle(panel).display).not.toBe("none");
    expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(
      root.querySelector(".scroll")!.getBoundingClientRect().left,
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.querySelector("wt-count-badge")!.shadowRoot!.textContent).toBe("1");
  });
});

test("when the filters hide every row, the side panel stays open beside the no-matches message", async () => {
  await inWindow(1280, 900, async () => {
    const status = withStatus[1]!;
    const { el, root, trigger, panel } = await filteredTable<RowS>(900, {
      rows: [rowsS[1]!],
      rowKey: (r: RowS) => r.id,
      columns: [withStatus[0]!, { ...status, filter: { ...status.filter!, initial: "active" } }],
      noMatchesMessage: "No matching users",
    });
    expect(rowKeysS(el)).toEqual([]);
    await userEvent.click(trigger);
    await el.updateComplete;
    const side = panel.getBoundingClientRect();
    const message = root.querySelector(".empty")!.getBoundingClientRect();
    expect(getComputedStyle(panel).display).not.toBe("none");
    expect(side.right).toBeLessThanOrEqual(message.left);
    expect(root.querySelector(".empty")!.textContent).toContain("No matching users");
    await pickInOpenPanel(root.querySelector<WtCombobox>('[data-filter="status"]')!, "Any status");
    await el.updateComplete;
    expect(rowKeysS(el)).toEqual(["2"]);
    const after = root.querySelector<HTMLElement>(".filters-panel")!;
    expect(getComputedStyle(after).display).not.toBe("none");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });
});

test("in a capped table the side panel fills the rows' height and it and its trigger stay put while the rows scroll", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger, panel } = await filteredTable<StickyRow>(900, stickyTree);
    el.style.setProperty("--wt-table-max", "560px");
    await userEvent.click(trigger);
    await el.updateComplete;
    await settle();
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
    const box = scroll.getBoundingClientRect();
    const before = [panel, trigger].map((item) => item.getBoundingClientRect().toJSON());
    expect(before[0]!.top).toBeCloseTo(box.top, 0);
    expect(before[0]!.bottom).toBeCloseTo(box.bottom, 0);
    expect(box.bottom).toBeCloseTo(el.getBoundingClientRect().bottom, 0);
    expect(getComputedStyle(panel).overflowY).toBe("auto");
    scroll.scrollTop = 300;
    await settle();
    expect(scroll.scrollTop).toBe(300);
    expect([panel, trigger].map((item) => item.getBoundingClientRect().toJSON())).toEqual(before);
    const [x, y] = centreOf(trigger.getBoundingClientRect());
    const hit = root.elementFromPoint(x, y);
    expect(hit !== null && trigger.contains(hit)).toBe(true);
    const filter = firstChoice(panel).getBoundingClientRect();
    const onFilter = root.elementFromPoint(filter.left + 4, filter.top + filter.height / 2);
    expect(onFilter !== null && panel.contains(onFilter)).toBe(true);
  });
});

test("the Filters button paints its open state and its tooltip from theme tokens", async () => {
  await inWindow(1280, 900, async () => {
    const { el, trigger } = await filteredTable<RowS>(900, {
      rows: rowsS,
      rowKey: (r: RowS) => r.id,
      columns: withStatus,
    });
    host.style.setProperty("--wt-color-primary", "rgb(78, 89, 100)");
    host.style.setProperty("--wt-color-primary-text", "rgb(11, 22, 33)");
    host.style.setProperty("--wt-color-surface-lifted", "rgb(44, 55, 66)");
    host.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-bg", "rgb(201, 202, 203)");
    host.style.setProperty("--wt-color-border", "rgb(45, 56, 67)");
    expect(getComputedStyle(trigger).borderTopColor).toBe("rgb(45, 56, 67)");
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(getComputedStyle(trigger).borderTopColor).toBe("rgb(78, 89, 100)");
    expect(getComputedStyle(trigger).backgroundColor).toBe("rgb(44, 55, 66)");
    expect(getComputedStyle(trigger).color).toBe("rgb(11, 22, 33)");
    const tooltip = trigger.querySelector<HTMLElement>(".icon-tooltip")!;
    expect(getComputedStyle(tooltip).backgroundColor).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(tooltip).color).toBe("rgb(201, 202, 203)");
  });
});

test("from 768 px a tree opens Filters beside rows that keep their wide indent, and below it full screen", async () => {
  await inWindow(1280, 900, async () => {
    const wide = await filteredTable<StickyRow>(768, stickyTree);
    wide.el.style.height = "560px";
    await userEvent.click(wide.trigger);
    await wide.el.updateComplete;
    await settle();
    await settle();
    expect(wide.panel.hasAttribute("data-side")).toBe(true);
    expect(wide.panel.matches(":popover-open")).toBe(false);
    expect(wide.el.hasAttribute("narrow")).toBe(false);
    cleanup();
    const narrow = await filteredTable<StickyRow>(767, stickyTree);
    await userEvent.click(narrow.trigger);
    await narrow.el.updateComplete;
    expect(narrow.panel.matches(":popover-open")).toBe(true);
  });
});

test("Escape with focus outside a full-screen Filters panel closes it and reports it closed, and Filters opens it again", async () => {
  await inWindow(1280, 900, async () => {
    const { el, root, trigger, panel } = await filteredTable<RowS>(500, {
      rows: rowsS,
      rowKey: (r: RowS) => r.id,
      columns: withStatus,
    });
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(true);
    (root.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{Escape}");
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(trigger);
    await el.updateComplete;
    expect(panel.matches(":popover-open")).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });
});

/** Chooses `steps` rows down (or up, when negative) from the chosen one in a filter that has
 * focus, with the keys alone. */
async function chooseByKeys(steps: number): Promise<void> {
  const key = steps < 0 ? "{ArrowUp}" : "{ArrowDown}";
  await userEvent.keyboard(`{Enter}${key.repeat(Math.abs(steps))}{Enter}`);
}

test.each([[900], [500]])(
  "in a %i px table, a keyboard choice that empties the rows and one that brings them back leave focus on the filter, and Escape still closes",
  async (width) => {
    await inWindow(1280, 900, async () => {
      const { el, root, trigger, panel } = await filteredTable<RowS>(width, {
        rows: [rowsS[0]!],
        rowKey: (r: RowS) => r.id,
        columns: withStatus,
        noMatchesMessage: "No matching users",
      });
      trigger.focus();
      await userEvent.keyboard("{Enter}");
      const filter = firstChoice(panel);
      const filterTrigger = filter.shadowRoot!.querySelector(".trigger");
      await vi.waitFor(() => expect(filter.shadowRoot!.activeElement).toBe(filterTrigger));
      await chooseByKeys(2);
      await el.updateComplete;
      expect(root.querySelector(".empty")!.textContent).toContain("No matching users");
      expect(root.querySelector(".filters-panel")).toBe(panel);
      expect(root.activeElement).toBe(filter);
      expect(filter.shadowRoot!.activeElement).toBe(filterTrigger);
      await chooseByKeys(-1);
      await el.updateComplete;
      expect(rowKeysS(el)).toEqual(["1"]);
      expect(root.activeElement).toBe(filter);
      expect(filter.shadowRoot!.activeElement).toBe(filterTrigger);
      await chooseByKeys(1);
      await el.updateComplete;
      expect(root.querySelector(".empty")).not.toBeNull();
      if (width < 768) {
        await userEvent.keyboard("{Tab}");
        expect(root.activeElement).toBe(panel.querySelector(".filters-clear-all"));
      }
      await userEvent.keyboard("{Escape}");
      await el.updateComplete;
      expect(getComputedStyle(panel).display).toBe("none");
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(root.activeElement).toBe(trigger);
    });
  },
);

test("the Filters button's tooltip stays shown while the pointer moves from the button across the gap onto it, and once hidden it takes no pointer", async () => {
  await inWindow(1280, 900, async () => {
    const { root, trigger } = await filteredTable<RowS>(900, {
      rows: rowsS,
      rowKey: (r: RowS) => r.id,
      columns: withStatus,
    });
    const tooltip = trigger.querySelector<HTMLElement>(".icon-tooltip")!;
    const shown = () => getComputedStyle(tooltip).display !== "none";
    await userEvent.hover(trigger);
    expect(shown()).toBe(true);
    const tip = tooltip.getBoundingClientRect();
    const gap = tip.top - trigger.getBoundingClientRect().bottom;
    expect(gap).toBeGreaterThan(0);
    await userEvent.hover(tooltip, { position: { x: 4, y: -gap / 2 }, timeout: 2000 });
    expect(shown()).toBe(true);
    await userEvent.hover(tooltip, { timeout: 2000 });
    expect(shown()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(shown()).toBe(false);
    await commands.parkPointer();
    const hit = root.elementFromPoint(tip.left + tip.width / 2, tip.top + tip.height / 2);
    expect(hit === null || !trigger.contains(hit)).toBe(true);
  });
});

for (const tree of [false, true])
  for (const selectable of [false, true]) {
    test(`keeps row controls in the leading column with selection ${selectable} and tree ${tree}`, async () => {
      const el = await table({
        rowControls: (row) => html`<button data-controls=${row.id}>Move ${row.name}</button>`,
        rowControlsLabel: "Move row",
        rowControlsAlign: tree ? "center" : "baseline",
        selectable,
        rowSelectable: (row) => row.id === "b",
        rowParent: tree ? (row) => (row.id === "b" ? "a" : null) : undefined,
      });
      const root = el.shadowRoot!;
      expect(root.querySelector("thead th")!.textContent!.trim()).toBe("Move row");
      for (const id of ["a", "b"]) {
        const row = root.querySelector(`tr[data-row-key="${id}"]`)!;
        const first = row.querySelector("td")!;
        expect(first.querySelector(`[data-controls="${id}"]`)).not.toBeNull();
        expect(first.querySelector('input[type="checkbox"]') !== null).toBe(
          selectable && id === "b",
        );
        expect(row.querySelector(".tree-cell")?.contains(first)).not.toBe(true);
      }
      if (selectable) {
        const changed = vi.fn();
        el.addEventListener("wt-selection-change", changed);
        root.querySelector<HTMLInputElement>('[data-test="select-b"]')!.click();
        expect(changed.mock.calls[0]![0].detail).toEqual({ selected: ["b"] });
      }
    });
  }

for (const tree of [false, true]) {
  test.each(["baseline", "center"] as const)(
    `paints %s row controls with tree ${tree}`,
    async (align) => {
      const el = await table({
        rowControls: (row) => html`<button>Move ${row.name}</button>`,
        rowControlsAlign: align,
        rowParent: tree ? () => null : undefined,
      });
      const native = el.shadowRoot!.querySelector("table")!;
      expect(native.hasAttribute("data-center-controls")).toBe(align === "center");
      for (const cell of native.querySelectorAll("tbody tr td:first-child")) {
        expect(getComputedStyle(cell).verticalAlign).toBe(
          align === "center" ? "middle" : "baseline",
        );
        expect(getComputedStyle(cell.querySelector(".row-controls")!).display).toBe(
          align === "center" ? "flex" : "contents",
        );
      }
    },
  );
  test(`locks filtered widths including the row-control column with tree ${tree}`, async () => {
    await page.viewport(1280, 844);
    const el = await tableS({
      columns: withStatus,
      rowControls: (row) => html`<button>Move ${row.name}</button>`,
      rowParent: tree ? () => null : undefined,
    });
    const root = el.shadowRoot!;
    const widths = [...root.querySelectorAll("thead th")].map(
      (cell) => cell.getBoundingClientRect().width,
    );
    expect(widths).toHaveLength(3);
    await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
    await el.updateComplete;
    const native = root.querySelector("table")!;
    expect(native.hasAttribute("data-locked-columns")).toBe(true);
    const cols = [...native.querySelectorAll<HTMLTableColElement>("colgroup col")];
    expect(cols).toHaveLength(3);
    for (let i = 0; i < cols.length; i++)
      expect(parseFloat(cols[i]!.style.width)).toBeCloseTo(widths[i]!, 1);
    expect(rowKeysS(el)).toEqual(["1"]);
  });
}

const multiRows: RowS[] = [
  { id: "1", name: "Ada", status: "active" },
  { id: "2", name: "Bea", status: "off" },
  { id: "3", name: "Cy", status: "paused" },
  { id: "4", name: "Ada", status: "off" },
];
const multiStatusFilter = {
  label: "Filter by status",
  allLabel: "Any status",
  value: (r: RowS) => r.status,
  options: [
    { value: "active", label: "Active" },
    { value: "off", label: "Inactive" },
    { value: "paused", label: "Paused" },
  ],
  multiple: true,
};
const multiStatus: DataTableColumn<RowS>[] = [
  {
    key: "name",
    label: "Name",
    cell: (r) => r.name,
    sortValue: (r) => r.name,
    filter: {
      label: "Filter by name",
      allLabel: "Anyone",
      value: (r) => r.name,
      options: [
        { value: "Ada", label: "Ada" },
        { value: "Bea", label: "Bea" },
        { value: "Cy", label: "Cy" },
      ],
    },
  },
  { key: "status", label: "Status", cell: (r) => r.status, filter: multiStatusFilter },
];
const multiInitial: DataTableColumn<RowS>[] = [
  multiStatus[0]!,
  { ...multiStatus[1]!, filter: { ...multiStatusFilter, initial: "active" } },
];
async function multiTable(props: Partial<WtDataTable<RowS>> = {}): Promise<WtDataTable<RowS>> {
  return tableS({ rows: multiRows, columns: multiStatus, ...props });
}
function nameSelect(el: WtDataTable<RowS>): WtCombobox {
  return el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="name"]')!;
}
function closedText(select: WtCombobox): string {
  return select.shadowRoot!.querySelector(".value")!.textContent!.trim();
}

test("a multi-select filter with two values chosen keeps the rows matching either", async () => {
  const el = await multiTable();
  expect(statusSelect(el).multiple).toBe(true);
  expect(nameSelect(el).multiple).toBe(false);
  await chooseOptions(statusSelect(el), ["active", "paused"]);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "3"]);
});

test("a list-valued multi-select filter keeps a row whose list holds any chosen value", async () => {
  type Tagged = { id: string; tags: string[] };
  const el = (await mount(
    '<wt-data-table aria-label="Tagged"></wt-data-table>',
  )) as WtDataTable<Tagged>;
  Object.assign(el, {
    rows: [
      { id: "1", tags: ["a", "b"] },
      { id: "2", tags: ["c"] },
      { id: "3", tags: ["b"] },
      { id: "4", tags: [] },
    ],
    rowKey: (r: Tagged) => r.id,
    columns: [
      {
        key: "tags",
        label: "Tags",
        cell: (r: Tagged) => r.tags.join(","),
        filter: {
          label: "Tag",
          allLabel: "Any tag",
          value: (r: Tagged) => r.tags,
          options: ["a", "b", "c"].map((value) => ({ value, label: value })),
          multiple: true,
        },
      },
    ],
  });
  await el.updateComplete;
  await chooseOptions(el.shadowRoot!.querySelector('wt-combobox[data-filter="tags"]')!, ["a", "c"]);
  await el.updateComplete;
  expect(
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((r) => r.getAttribute("data-row-key")),
  ).toEqual(["1", "2"]);
});

test("a table filter keeps its reserved dropdown options through a choice", async () => {
  const el = await multiTable();
  const choice = statusSelect(el);
  const reserved = choice.shadowRoot!.querySelector(".width-option");
  expect(reserved).not.toBeNull();
  await chooseOptions(choice, ["active"]);
  await el.updateComplete;
  await choice.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(choice.shadowRoot!.querySelector(".width-option")).toBe(reserved);
});

test("a multi-select filter and a second filter still narrow together", async () => {
  const el = await multiTable();
  await chooseOptions(statusSelect(el), ["active", "off"]);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2", "4"]);
  await chooseOption(nameSelect(el), "Ada");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "4"]);
});

test("a multi-select filter holding two values counts once in the badge and marks its heading", async () => {
  const el = await multiTable();
  const root = el.shadowRoot!;
  await chooseOptions(statusSelect(el), ["active", "off"]);
  await el.updateComplete;
  expect(root.querySelector("wt-count-badge")!.shadowRoot!.textContent!.trim()).toBe("1");
  const filtered = [...root.querySelectorAll("thead th[data-filtered]")];
  expect(filtered.map((cell) => cell.textContent!.trim())).toEqual(["Status"]);
});

test("a multi-select filter reports every chosen value once per change, and its key goes once none is", async () => {
  const el = await multiTable({ viewKey: "test.multi-event" });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) =>
    seen.push((event as CustomEvent).detail.filters),
  );
  await chooseOptions(statusSelect(el), ["active"]);
  await chooseOptions(statusSelect(el), ["active", "off"]);
  await chooseOptions(statusSelect(el), []);
  expect(seen).toEqual([{ status: ["active"] }, { status: ["active", "off"] }, {}]);
  expect(storedFilters("test.multi-event")).toEqual({});
});

test("unticking every value of a multi-select filter with an initial choice remembers none", async () => {
  const el = await multiTable({ viewKey: "test.multi-initial", columns: multiInitial });
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) =>
    seen.push((event as CustomEvent).detail.filters),
  );
  await chooseOptions(statusSelect(el), []);
  await el.updateComplete;
  expect(seen).toEqual([{ status: [] }]);
  expect(storedFilters("test.multi-initial")).toEqual({ status: [] });
  expect(rowKeysS(el)).toEqual(["1", "2", "3", "4"]);
});

test("a multi-select filter shows picked labels and its empty choice", async () => {
  const el = await multiTable();
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  expect(closedText(statusSelect(el))).toBe("Any status");
  await chooseOptions(statusSelect(el), ["off"]);
  await el.updateComplete;
  expect(closedText(statusSelect(el))).toBe("Inactive");
  await chooseOptions(statusSelect(el), ["off", "paused"]);
  await el.updateComplete;
  expect(closedText(statusSelect(el))).toBe("Inactive, Paused");
});

test("a multi-select filter's list keeps its all row first, and choosing it shows every row", async () => {
  const el = await multiTable();
  await chooseOptions(statusSelect(el), ["off"]);
  await el.updateComplete;
  await clickFilterRow(statusSelect(el), "Any status");
  await el.updateComplete;
  expect(statusSelect(el).values).toEqual([]);
  expect(rowKeysS(el)).toEqual(["1", "2", "3", "4"]);
  const options = [...statusSelect(el).shadowRoot!.querySelectorAll('[role="option"]')];
  expect(options.map((row) => row.textContent!.trim())).toEqual([
    "Any status",
    "Active",
    "Inactive",
    "Paused",
  ]);
  await userEvent.click(options[3]!);
  await el.updateComplete;
  await userEvent.click(options[1]!);
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "3"]);
});

test("a stored list restores a multi-select filter and its dropdown shows those values", async () => {
  sessionStorage.setItem(
    "test.multi-restore",
    JSON.stringify({ filters: { status: ["off", "paused"] } }),
  );
  const el = await multiTable({ viewKey: "test.multi-restore" });
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2", "3", "4"]);
  expect(statusSelect(el).values).toEqual(["off", "paused"]);
  expect(closedText(statusSelect(el))).toBe("Inactive, Paused");
});

test("a stored filter whose shape does not match its column's mode is dropped", async () => {
  sessionStorage.setItem(
    "test.multi-shape",
    JSON.stringify({ filters: { status: "off", name: ["Ada"] } }),
  );
  const el = await multiTable({ viewKey: "test.multi-shape" });
  expect(rowKeysS(el)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-shape")).toEqual({});
});

test("a stored list loses the values its column stops offering once options load", async () => {
  sessionStorage.setItem(
    "test.multi-unoffered",
    JSON.stringify({ filters: { status: ["off", "gone"] } }),
  );
  const loading: DataTableColumn<RowS>[] = [
    multiStatus[0]!,
    { ...multiStatus[1]!, filter: { ...multiStatusFilter, options: [] } },
  ];
  const el = await multiTable({ viewKey: "test.multi-unoffered", columns: loading });
  expect(storedFilters("test.multi-unoffered")).toEqual({ status: ["off", "gone"] });
  el.columns = multiStatus;
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["2", "4"]);
  expect(storedFilters("test.multi-unoffered")).toEqual({ status: ["off"] });
});

test("a stored list whose every value stops being offered is removed, so the column's initial applies again", async () => {
  sessionStorage.setItem("test.multi-emptied", JSON.stringify({ filters: { status: ["gone"] } }));
  const plain = await multiTable({ viewKey: "test.multi-emptied" });
  expect(rowKeysS(plain)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-emptied")).toEqual({});
  cleanup();
  sessionStorage.setItem("test.multi-emptied2", JSON.stringify({ filters: { status: ["gone"] } }));
  const initial = await multiTable({ viewKey: "test.multi-emptied2", columns: multiInitial });
  expect(rowKeysS(initial)).toEqual(["1"]);
  expect(storedFilters("test.multi-emptied2")).toEqual({});
  expect(statusSelect(initial).values).toEqual(["active"]);
});

test("a stored empty list is kept as none only where the column has an initial", async () => {
  sessionStorage.setItem("test.multi-none", JSON.stringify({ filters: { status: [] } }));
  const plain = await multiTable({ viewKey: "test.multi-none" });
  expect(rowKeysS(plain)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-none")).toEqual({});
  cleanup();
  sessionStorage.setItem("test.multi-none2", JSON.stringify({ filters: { status: [] } }));
  const initial = await multiTable({ viewKey: "test.multi-none2", columns: multiInitial });
  expect(rowKeysS(initial)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-none2")).toEqual({ status: [] });
});

test("Clear all empties a multi-select filter, to none where the column has an initial", async () => {
  const plain = await multiTable({ viewKey: "test.multi-clear" });
  await chooseOptions(statusSelect(plain), ["off", "paused"]);
  plain.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await plain.updateComplete;
  expect(rowKeysS(plain)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-clear")).toEqual({});
  cleanup();
  const initial = await multiTable({ viewKey: "test.multi-clear2", columns: multiInitial });
  initial.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await initial.updateComplete;
  expect(rowKeysS(initial)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-clear2")).toEqual({ status: [] });
  expect(statusSelect(initial).values).toEqual([]);
});

test("a multi-select filter with an initial choice starts on that one value", async () => {
  const el = await multiTable({ columns: multiInitial });
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(statusSelect(el).values).toEqual(["active"]);
});

test("a multi-select filter reporting the chosen values in another order is no change", async () => {
  const el = await multiTable({ viewKey: "test.multi-order" });
  await chooseOptions(statusSelect(el), ["active", "paused"]);
  const seen: unknown[] = [];
  el.addEventListener("wt-filter-change", (event) =>
    seen.push((event as CustomEvent).detail.filters),
  );
  await chooseOptions(statusSelect(el), ["paused", "active"]);
  await el.updateComplete;
  expect(seen).toEqual([]);
  expect(storedFilters("test.multi-order")).toEqual({ status: ["active", "paused"] });
});

test("a listener changing a reported multi-select list does not change the table's filter", async () => {
  const el = await multiTable({ viewKey: "test.multi-detail" });
  el.addEventListener(
    "wt-filter-change",
    (event) => (event as CustomEvent).detail.filters.status.push("off"),
    { once: true },
  );
  await chooseOptions(statusSelect(el), ["active"]);
  await chooseOption(nameSelect(el), "Ada");
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1"]);
  expect(storedFilters("test.multi-detail")).toEqual({ status: ["active"], name: "Ada" });
});

test("a listener changing the list Clear all reports does not change the table's filter", async () => {
  const el = await multiTable({ viewKey: "test.multi-clear-detail", columns: multiInitial });
  el.addEventListener("wt-filter-change", (event) =>
    (event as CustomEvent).detail.filters.status.push("off"),
  );
  el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!.click();
  await el.updateComplete;
  el.requestUpdate();
  await el.updateComplete;
  expect(rowKeysS(el)).toEqual(["1", "2", "3", "4"]);
  expect(storedFilters("test.multi-clear-detail")).toEqual({ status: [] });
});

test.each(
  [390, 1280].flatMap((width) =>
    (["light", "dark"] as const).map((theme) => [width, theme] as const),
  ),
)("Tab follows the toolbar's visual order at %i px (%s)", async (width, theme) => {
  await page.viewport(width, 844);
  onTestFinished(() => page.viewport(1280, 844));
  const el = await table({
    searchable: true,
    columns: [
      { ...columns[0], choosable: "shown" },
      { ...columns[1], choosable: "shown" },
      columns[2],
    ],
    viewKey: "toolbar-tab",
  });
  host.setAttribute("data-theme", theme);
  host.style.background = "var(--wt-color-bg)";
  host.style.color = "var(--wt-color-text)";
  const before = document.createElement("button");
  before.textContent = "Before table";
  host.prepend(before);
  const extra = document.createElement("button");
  extra.slot = "toolbar-end";
  extra.textContent = "Add user";
  el.append(extra);
  el.requestUpdate();
  await el.updateComplete;
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(width === 390));
  const controls = [
    extra,
    el.shadowRoot!.querySelector<HTMLElement>(".table-search")!,
    el.shadowRoot!.querySelector<HTMLElement>(".columns-trigger")!,
  ];
  before.focus();
  for (const control of controls) {
    await userEvent.keyboard("{Tab}");
    expect(el.shadowRoot!.activeElement ?? document.activeElement).toBe(control);
  }
});

test("a screen-owned search is available when it is the only toolbar control", async () => {
  const el = (await mount(
    '<wt-data-table aria-label="Users"><input slot="toolbar-search" type="search" aria-label="Search users"></wt-data-table>',
  )) as WtDataTable<Row>;
  Object.assign(el, { rows, columns: [columns[0]], rowKey: (row: Row) => row.id });
  await el.updateComplete;
  const search = el.querySelector<HTMLInputElement>("input")!;
  expect(search.getBoundingClientRect().height).toBeGreaterThan(0);
  search.focus();
  await userEvent.keyboard("Ada");
  expect(search.value).toBe("Ada");
});

/** The Customise dialog's scrolling body, opened in a 1280×600 window. */
async function customiseBody(el: AnyTable): Promise<HTMLElement> {
  const [width, height] = [innerWidth, innerHeight];
  await page.viewport(1280, 600);
  onTestFinished(() => page.viewport(width, height));
  await userEvent.click(trigger(el));
  return panel(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
}

test("edge scroll reaches hidden column choices during a stationary reorder", async () => {
  const el = await table({
    columns: [
      choosable[0]!,
      ...Array.from({ length: 35 }, (_, i) => ({
        key: `edge-${i}`,
        label: `Edge ${i}`,
        cell: () => "value",
        choosable: "shown" as const,
      })),
    ],
  });
  const box = await customiseBody(el);
  expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
  const source = panel(el).querySelector<HTMLElement>('[data-reorder="edge-0"]')!;
  const start = source.getBoundingClientRect();
  const bounds = box.getBoundingClientRect();
  source.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 90,
      clientX: start.left + 8,
      clientY: start.top + 8,
      bubbles: true,
    }),
  );
  document.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerId: 90,
      clientX: start.left + 8,
      clientY: bounds.bottom - 8,
    }),
  );
  try {
    await expect.poll(() => box.scrollTop, { timeout: 1500 }).toBeGreaterThan(150);
    document.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 90,
        clientX: start.left + 8,
        clientY: bounds.bottom - 8,
      }),
    );
    await el.updateComplete;
    expect(headers(el).indexOf("Edge 0")).toBeGreaterThan(4);
  } finally {
    document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 90 }));
  }
});

test.each(["up", "leave", "cancel", "Escape", "disconnect", "fits"])(
  "edge scroll column drag handles %s",
  async (action) => {
    const el = await table({
      columns: [
        choosable[0]!,
        ...Array.from({ length: action === "fits" ? 2 : 35 }, (_, i) => ({
          key: `lifecycle-${i}`,
          label: `Lifecycle ${i}`,
          cell: () => "value",
          choosable: "shown" as const,
        })),
      ],
    });
    const box = await customiseBody(el);
    if (action !== "fits") expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    const key = action === "up" ? "lifecycle-30" : "lifecycle-0";
    const source = panel(el).querySelector<HTMLElement>(`[data-reorder="${key}"]`)!;
    if (action === "up")
      box.scrollTop = source.getBoundingClientRect().top - box.getBoundingClientRect().top - 100;
    const start = source.getBoundingClientRect();
    const bounds = box.getBoundingClientRect();
    const initial = box.scrollTop;
    const pending = new Set<number>();
    const requestFrame = window.requestAnimationFrame.bind(window);
    const cancelFrame = window.cancelAnimationFrame.bind(window);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      const id = requestFrame((time) => {
        pending.delete(id);
        callback(time);
      });
      // The edge scroll's frames only: the dialog asks for frames of its own as the list changes.
      if (new Error().stack?.includes("drag-edge-scroll")) pending.add(id);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      pending.delete(id);
      cancelFrame(id);
    });
    source.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 94,
        clientX: start.left + 8,
        clientY: start.top + 8,
        bubbles: true,
      }),
    );
    const send = (type: string, y = action === "up" ? bounds.top + 8 : bounds.bottom - 8) =>
      document.dispatchEvent(
        new PointerEvent(type, { pointerId: 94, clientX: start.left + 8, clientY: y }),
      );
    send("pointermove");
    try {
      if (action === "fits") expect(box.scrollHeight).toBeLessThanOrEqual(box.clientHeight);
      else
        await expect
          .poll(() => (action === "up" ? initial - box.scrollTop : box.scrollTop), {
            timeout: 1500,
          })
          .toBeGreaterThan(100);
      if (action === "cancel" || action === "Escape") expect(pending.size).toBe(1);
      if (action === "up") {
        send("pointerup");
        await el.updateComplete;
        expect(headers(el).indexOf("Lifecycle 30")).toBeLessThan(28);
      } else if (action === "leave") send("pointermove", bounds.top + bounds.height / 2);
      else if (action === "cancel") send("pointercancel");
      else if (action === "Escape")
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      else if (action === "disconnect") el.remove();
      if (action === "cancel" || action === "Escape" || action === "fits")
        expect(pending.size).toBe(0);
      await el.updateComplete;
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const ended = box.scrollTop;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      expect(box.scrollTop).toBe(ended);
    } finally {
      send("pointercancel");
    }
  },
);

test("scrolling Customise mid-drag keeps the copy under the pointer and moves the gap", async () => {
  const el = await table({
    columns: [
      choosable[0]!,
      ...Array.from({ length: 35 }, (_, i) => ({
        key: `scroll-${i}`,
        label: `Scroll ${i}`,
        cell: () => "value",
        choosable: "shown" as const,
      })),
    ],
  });
  const box = await customiseBody(el);
  const height = columnRow(el, "scroll-3").getBoundingClientRect().height;
  expect(box.scrollHeight - box.clientHeight).toBeGreaterThan(3 * height);
  const scrollBy = async (delta: number) => {
    const scrolled = new Promise((resolve) =>
      box.addEventListener("scroll", resolve, { once: true }),
    );
    box.scrollTop += delta;
    await scrolled;
  };
  const errors = collectErrors();
  const start = grabColumn(el, "scroll-3", 19);
  const y = start.y + 6;
  try {
    await scrollBy(height);
    expect(panel(el).querySelector("[data-dragging], [data-sliding]")).toBeNull();
    await scrollBy(-height);
    sendColumnPointer("pointermove", 19, start.x, y);
    const copy = panel(el).querySelector<HTMLElement>(".drag-copy")!;
    const centreY = () => {
      const { top, height } = copy.getBoundingClientRect();
      return top + height / 2;
    };
    expect(centreY()).toBeCloseTo(y, 0);
    await scrollBy(3 * height);
    expect(centreY()).toBeCloseTo(y, 0);
    for (const key of ["scroll-4", "scroll-5", "scroll-6"])
      expect(new DOMMatrixReadOnly(columnRow(el, key).style.transform).m42).toBeCloseTo(-height, 0);
    expect(columnRow(el, "scroll-7").style.transform).toBe("");
    sendColumnPointer("pointerup", 19, start.x, y);
    await el.updateComplete;
    expect(headers(el).slice(3, 8)).toEqual([
      "Scroll 2",
      "Scroll 4",
      "Scroll 5",
      "Scroll 6",
      "Scroll 3",
    ]);
    await scrollBy(-height);
    expect(errors).toEqual([]);
    expect(copy.isConnected).toBe(false);
    expectNoDisplacedColumnRow(el);
  } finally {
    sendColumnPointer("pointercancel", 19, start.x, y);
  }
});

const a461Rows: TreeRow[] = [
  { id: "drinks", parent: null, name: "Drinks" },
  { id: "iced", parent: "coffee", name: "Iced coffee" },
  { id: "ice", parent: "coffee", name: "Add ice" },
  { id: "coffee", parent: "drinks", name: "Coffee" },
  { id: "ginger", parent: "coffee", name: "Ginger tea" },
  { id: "espresso", parent: "coffee", name: "Espresso" },
  { id: "desserts", parent: null, name: "Desserts" },
  { id: "cake", parent: "desserts", name: "Coffee cake" },
];

async function a461Table(props: Partial<WtDataTable<TreeRow>> = {}) {
  return treeTable({
    rows: a461Rows,
    initiallyCollapsed: true,
    flatTreeSearch: true,
    searchTerm: "coffee",
    sortKey: "name",
    expandAllLabel: "Expand all",
    collapseAllLabel: "Collapse all",
    ...props,
  });
}

function a461Toggle(el: WtDataTable<TreeRow>, key: string) {
  el.shadowRoot!.querySelector<HTMLButtonElement>(
    `tr[data-row-key="${key}"] .tree-toggle`,
  )!.click();
}

test("A461 flat roots rank by own names ahead of grouping", async () => {
  const contexts = new Map<string, boolean | undefined>();
  const el = await a461Table({
    rowGroup: (row) => (row.id === "iced" ? 0 : 1),
    columns: [
      {
        ...treeColumns[0]!,
        cell: (row, context) => {
          contexts.set(row.id, context.searchRoot);
          return row.name;
        },
      },
    ],
  });
  expect(treeKeys(el)).toEqual(["coffee", "cake", "iced"]);
  expect(
    [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) => row.getAttribute("aria-level")),
  ).toEqual(["1", "1", "1"]);
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="coffee"]')!.getAttribute("aria-expanded"),
  ).toBe("false");
  expect(
    el
      .shadowRoot!.querySelector('tr[data-row-key="coffee"] .tree-toggle')!
      .getAttribute("aria-label"),
  ).toBe("Expand");
  expect([...contexts.values()]).toEqual([true, true, true]);
  expect(el.shownKeys()).toEqual(["coffee", "cake", "iced"]);
});

test("A461 opened matches coexist and openings persist in the saved tree", async () => {
  const el = await a461Table({ searchTerm: "", rememberExpanded: true, viewKey: "a461-expansion" });
  el.setExpanded("drinks", true);
  await el.updateComplete;
  el.searchTerm = "coffee";
  await el.updateComplete;
  a461Toggle(el, "coffee");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "ice", "espresso", "ginger", "iced", "cake", "iced"]);
  expect(el.shadowRoot!.querySelector('tr[data-row-key="iced"]')!.getAttribute("aria-level")).toBe(
    "2",
  );
  expect(el.shownKeys()).toEqual(["coffee", "ice", "espresso", "ginger", "iced", "cake", "iced"]);
  expect(el.isExpanded("coffee")).toBe(true);
  expect(JSON.parse(localStorage.getItem("a461-expansion:expanded")!)).toContain("coffee");
  a461Toggle(el, "coffee");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "cake", "iced"]);
  el.setExpanded("coffee", true);
  await el.updateComplete;
  el.searchTerm = "coff";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "cake", "iced"]);
  expect(el.isExpanded("coffee")).toBe(false);
  el.searchTerm = "   ";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual([
    "desserts",
    "drinks",
    "coffee",
    "ice",
    "espresso",
    "ginger",
    "iced",
  ]);
  expect(JSON.parse(localStorage.getItem("a461-expansion:expanded")!)).toEqual(
    expect.arrayContaining(["drinks", "coffee"]),
  );
  expect(el.isExpanded("drinks")).toBe(true);
  expect(el.isExpanded("coffee")).toBe(true);
});

test("A461 Expand all only reaches matching roots and supports reveal and refresh", async () => {
  const el = await a461Table();
  el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "ice", "espresso", "ginger", "iced", "cake", "iced"]);
  expect(el.isExpanded("drinks")).toBe(false);
  el.shadowRoot!.querySelector<HTMLButtonElement>(".expand-all")!.click();
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "cake", "iced"]);
  await el.revealRow("espresso");
  expect(treeKeys(el)).toContain("espresso");
  el.rows = el.rows.filter((row) => row.id !== "coffee");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["cake", "iced"]);
  el.rows = a461Rows;
  await el.updateComplete;
  expect(el.isExpanded("coffee")).toBe(false);
});

test("A461 higher-ranked descendant keeps its flat row beside its branch copy", async () => {
  const el = await a461Table({
    rows: [
      { id: "parent", parent: null, name: "Coffee collection" },
      { id: "child", parent: "parent", name: "Coffee" },
    ],
  });
  expect(treeKeys(el)).toEqual(["child", "parent"]);
  el.setExpanded("parent", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["child", "parent", "child"]);
});

test("A461 flat search preserves query boundaries, filters and visible select all", async () => {
  const selection = vi.fn();
  const el = await a461Table({ selectable: true });
  el.addEventListener("wt-selection-change", selection);
  el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-all"]')!.click();
  expect(selection.mock.calls[0]![0].detail.selected).toEqual(["coffee", "cake", "iced"]);
  el.searchTerm = "gin ";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual([]);
  el.searchTerm = "&";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector(".table-toolbar")).not.toBeNull();
  el.searchTerm = "coffee";
  el.columns = [
    {
      ...treeColumns[0]!,
      filter: {
        label: "Kind",
        allLabel: "Any kind",
        value: (row) => (row.id === "ice" ? "hidden" : "keep"),
        options: [
          { value: "keep", label: "Keep" },
          { value: "hidden", label: "Hidden" },
        ],
        initial: "keep",
      },
    },
  ];
  await el.updateComplete;
  el.setExpanded("coffee", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "espresso", "ginger", "iced", "cake", "iced"]);
  el.rowSelectAll = (row, filtered) => !filtered || row.id !== "coffee";
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-all"]')!.click();
  expect(selection.mock.calls[1]![0].detail.selected).toEqual(["iced", "cake"]);
});

test("A461 roots tied on closeness use the chosen column sort", async () => {
  const el = await a461Table({
    rows: [
      { id: "z", parent: null, name: "Z" },
      { id: "a", parent: null, name: "A" },
    ],
    columns: [{ ...treeColumns[0]!, searchValue: () => "Coffee" }],
  });
  expect(treeKeys(el)).toEqual(["a", "z"]);
  el.sortDirection = "descending";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["z", "a"]);
});

test("A461 flat search flag leaves flat tables alone", async () => {
  const flat = await table({
    flatTreeSearch: true,
    searchable: true,
    columns: [{ ...columns[0]!, searchValue: (row: Row) => row.name }, ...columns.slice(1)],
  });
  expect(rowText(flat)).toEqual(["Bea2Edit", "Ada10Edit"]);
  const input = tableSearchInput(flat.shadowRoot!);
  input.value = "bea";
  input.dispatchEvent(new Event("input"));
  await flat.updateComplete;
  expect(rowText(flat)).toEqual(["Bea2Edit"]);
});

test("A461 opened search branches preserve child order and context", async () => {
  const context = new Map<string, { ancestorOnly: boolean; searchRoot?: boolean }>();
  const el = await a461Table({
    rows: [
      { id: "coffee", parent: null, name: "Coffee" },
      { id: "variant", parent: "coffee", name: "Large" },
      { id: "context", parent: "coffee", name: "Hidden category" },
      { id: "leaf", parent: "context", name: "Allowed" },
      { id: "regular", parent: "coffee", name: "Regular" },
    ],
    rowKeepsChildOrder: (row) => row.id === "coffee",
    rowJoinsParent: (row) => row.id === "variant",
    columns: [
      {
        ...treeColumns[0]!,
        cell: (row, value) => {
          context.set(row.id, value);
          return row.name;
        },
        filter: {
          label: "Kind",
          allLabel: "Any kind",
          value: (row) => (row.id === "context" ? "hidden" : "keep"),
          options: [
            { value: "keep", label: "Keep" },
            { value: "hidden", label: "Hidden" },
          ],
          initial: "keep",
        },
      },
    ],
  });
  el.setExpanded("coffee", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "variant", "context", "regular"]);
  expect(context.get("context")).toEqual({ ancestorOnly: true, searchRoot: false });
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="variant"]')!.classList.contains("joined"),
  ).toBe(true);
  el.setExpanded("context", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["coffee", "variant", "context", "leaf", "regular"]);
  expect(el.shadowRoot!.querySelector('tr[data-row-key="leaf"]')!.getAttribute("aria-level")).toBe(
    "3",
  );
  el.chooseFilter("name", []);
  await el.updateComplete;
  expect(el.isExpanded("coffee")).toBe(true);
  expect(context.get("context")).toEqual({ ancestorOnly: false, searchRoot: false });
});

test("A461 retaining a hidden tick uses domain eligibility", async () => {
  const selected = vi.fn();
  const el = await a461Table({
    rows: [
      ...a461Rows,
      { id: "hidden", parent: null, name: "Tea" },
      { id: "readonly", parent: null, name: "Read only" },
    ],
    searchTerm: "cake",
    selectable: true,
    selected: ["hidden", "readonly", "removed"],
    rowSelectable: (row) => row.id !== "hidden",
    rowSelectionAllowed: (row) => row.id !== "readonly",
  });
  el.addEventListener("wt-selection-change", selected);
  el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-cake"]')!.click();
  expect(selected.mock.calls[0]![0].detail.selected).toEqual(["hidden", "cake"]);
  expect(selected.mock.calls[0]![0].bubbles).toBe(true);
  expect(selected.mock.calls[0]![0].composed).toBe(true);
  el.rowSelectionAllowed = undefined;
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-cake"]')!.click();
  expect(selected.mock.calls[1]![0].detail.selected).toEqual(["readonly", "removed", "cake"]);
});

test("A461 select all changes only rendered selectable rows", async () => {
  const el = await a461Table({
    rows: [...a461Rows, { id: "hidden", parent: null, name: "Tea" }],
    selectable: true,
    selected: ["hidden"],
    rowSelectable: (row) => !["hidden", "iced", "drinks", "desserts"].includes(row.id),
    rowSelectionAllowed: () => true,
  });
  const changes: string[][] = [];
  el.addEventListener("wt-selection-change", ((event: CustomEvent<{ selected: string[] }>) => {
    changes.push(event.detail.selected);
    el.selected = event.detail.selected;
  }) as EventListener);
  const all = () => el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-all"]')!;
  expect(all().checked).toBe(false);
  expect(all().indeterminate).toBe(false);
  all().click();
  await el.updateComplete;
  expect(changes[0]).toEqual(["hidden", "coffee", "cake"]);
  expect(all().checked).toBe(true);
  all().click();
  await el.updateComplete;
  expect(changes[1]).toEqual(["hidden"]);
  el.setExpanded("coffee", true);
  await el.updateComplete;
  all().click();
  await el.updateComplete;
  expect(changes[2]).toEqual(["hidden", "coffee", "ice", "espresso", "ginger", "cake"]);
  el.searchTerm = "nothing matches";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[data-test="select-all"]')).toBeNull();
  expect(el.selected).toEqual(["hidden", "coffee", "ice", "espresso", "ginger", "cake"]);
});

test("Select all can pick search matches while context rows keep their checkboxes", async () => {
  const el = await a461Table({ selectable: true, rowSelectAll: () => true });
  const selection = vi.fn();
  el.addEventListener("wt-selection-change", selection);
  el.setExpanded("coffee", true);
  await el.updateComplete;
  const root = el.shadowRoot!;
  root.querySelector<HTMLInputElement>('[data-test="select-all"]')!.click();
  expect(selection.mock.calls[0]![0].detail.selected).toEqual(["coffee", "iced", "cake"]);
  root.querySelector<HTMLInputElement>('[data-test="select-ginger"]')!.click();
  expect(selection.mock.calls[1]![0].detail.selected).toEqual(["ginger"]);
});

test("A461 retaining selection never admits a newly ticked domain-ineligible row", async () => {
  const el = await a461Table({
    selectable: true,
    searchTerm: "cake",
    rowSelectionAllowed: () => false,
  });
  const selected = vi.fn();
  el.addEventListener("wt-selection-change", selected);
  el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-cake"]')!.click();
  expect(selected.mock.calls[0]![0].detail.selected).toEqual([]);
});

test("A461 duplicate matches share native ticks and select all deduplicates", async () => {
  const el = await a461Table({ selectable: true, rowSelectionAllowed: () => true });
  el.addEventListener("wt-selection-change", ((event: CustomEvent<{ selected: string[] }>) => {
    el.selected = event.detail.selected;
  }) as EventListener);
  el.setExpanded("coffee", true);
  await el.updateComplete;
  const copies = () => [
    ...el.shadowRoot!.querySelectorAll<HTMLInputElement>(
      'tr[data-row-key="iced"] input[type="checkbox"]',
    ),
  ];
  expect(copies()).toHaveLength(2);
  copies()[0]!.click();
  await el.updateComplete;
  expect(copies().map((input) => input.checked)).toEqual([true, true]);
  copies()[1]!.click();
  await el.updateComplete;
  expect(el.selected).toEqual([]);
  el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-all"]')!.click();
  await el.updateComplete;
  expect(el.selected).toEqual(["coffee", "ice", "espresso", "ginger", "iced", "cake"]);
});

test("A461 opening a search child remembers its ancestors for the next visit", async () => {
  localStorage.removeItem("a461-ancestors:expanded");
  const el = await a461Table({ rememberExpanded: true, viewKey: "a461-ancestors" });
  el.setExpanded("coffee", true);
  await el.updateComplete;
  el.searchTerm = "cake";
  await el.updateComplete;
  expect(el.isExpanded("coffee")).toBe(false);
  el.searchTerm = "";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual([
    "desserts",
    "drinks",
    "coffee",
    "ice",
    "espresso",
    "ginger",
    "iced",
  ]);
  const nextVisit = await a461Table({
    searchTerm: "",
    rememberExpanded: true,
    viewKey: "a461-ancestors",
  });
  expect(nextVisit.isExpanded("drinks")).toBe(true);
  expect(nextVisit.isExpanded("coffee")).toBe(true);
  expect(treeKeys(nextVisit)).toEqual(treeKeys(el));
});

test("A461 distinct row paths can share one controlled selection", async () => {
  const el = await table({
    selectable: true,
    rowSelectionKey: () => "a",
    rowSelectionAllowed: () => true,
  });
  el.addEventListener("wt-selection-change", (event) => {
    el.selected = (event as CustomEvent).detail.selected;
  });
  const box = (key: string) =>
    el.shadowRoot!.querySelector<HTMLInputElement>(`[data-test=select-${key}]`)!;
  box("b").click();
  await el.updateComplete;
  expect(el.selected).toEqual(["a"]);
  expect(box("a").checked).toBe(true);
  expect(box("b").checked).toBe(true);
  expect(el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.checked).toBe(
    true,
  );
  box("a").click();
  await el.updateComplete;
  expect(el.selected).toEqual([]);
  expect(box("b").checked).toBe(false);
  el.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-all]")!.click();
  await el.updateComplete;
  expect(el.selected).toEqual(["a"]);
});

test.each(
  [390, 1280].flatMap((width) =>
    ["light", "dark"].flatMap((theme) =>
      ["Search", "Buscar"].flatMap((label) =>
        [false, true].map((forwarded) => [width, theme, label, forwarded] as const),
      ),
    ),
  ),
)(
  "A462 Customise is last after search at %i px (%s, %s, forwarded=%s)",
  async (width, theme, label, forwarded) => {
    await page.viewport(width, 844);
    onTestFinished(() => page.viewport(1280, 844));
    const el = await table({ searchable: !forwarded, searchLabel: label, columns: choosable });
    host.setAttribute("data-theme", theme);
    host.style.background = "var(--wt-color-bg)";
    host.style.color = "var(--wt-color-text)";
    const before = document.createElement("button");
    before.textContent = "Before";
    host.prepend(before);
    const extra = document.createElement("button");
    extra.slot = "toolbar-end";
    extra.textContent = "Add";
    el.append(extra);
    let search: HTMLInputElement;
    if (forwarded) {
      search = document.createElement("input");
      search.type = "search";
      search.name = "forwarded-search";
      search.setAttribute("aria-label", label);
      search.slot = "toolbar-search";
      search.style.flex = "1";
      search.style.minWidth = "0";
      el.append(search);
    } else search = tableSearchInput(el.shadowRoot!);
    el.requestUpdate();
    await el.updateComplete;
    await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(width === 390));
    const chooser = trigger(el);
    await vi.waitFor(() => {
      const toolbar = el.shadowRoot!.querySelector(".table-toolbar")!.getBoundingClientRect();
      const s = search.getBoundingClientRect(),
        c = chooser.getBoundingClientRect();
      expect(s.right).toBeLessThanOrEqual(c.left);
      expect(s.top).toBeLessThan(c.bottom);
      expect(c.top).toBeLessThan(s.bottom);
      expect(c.right).toBeCloseTo(toolbar.right, 0);
      expect(s.left).toBeGreaterThanOrEqual(toolbar.left);
      expect(c.bottom).toBeLessThanOrEqual(toolbar.bottom);
      if (width === 390) expect(s.top).toBeGreaterThanOrEqual(extra.getBoundingClientRect().bottom);
    });
    before.focus();
    for (const control of [extra, search, chooser]) {
      await userEvent.keyboard("{Tab}");
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      expect(focused).toBe(control);
    }
    await page.screenshot({
      path: `__screenshots__/a462-task1/shared-${width}-${theme}-${label}-${forwarded}.png`,
    });
  },
);

test("A462 Customise follows search through forwarded slot changes in a narrow container", async () => {
  await page.viewport(1280, 844);
  const el = await table({ columns: choosable });
  el.style.width = "390px";
  await settle();
  expect(el.hasAttribute("stacked-search")).toBe(false);
  const search = document.createElement("input");
  search.slot = "toolbar-search";
  search.setAttribute("aria-label", "Search");
  el.append(search);
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
  expect(search.getBoundingClientRect().right).toBeLessThan(
    trigger(el).getBoundingClientRect().left,
  );
  el.style.display = "none";
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(false));
  el.style.display = "";
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
  search.remove();
  await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(false));
  expect(trigger(el).getBoundingClientRect().width).toBeGreaterThan(0);
});

test("keeps Filters and slotted Search on one line above phone rows", async () => {
  await inWindow(390, 844, async () => {
    const el = await table({
      ...phoneList,
      columns: [
        choosable[0]!,
        {
          ...choosable[1]!,
          filter: {
            label: "Count",
            allLabel: "Any count",
            value: (row) => String(row.count),
            options: [{ value: "2", label: "Two" }],
            initial: "2",
          },
        },
        choosable[2]!,
      ],
    });
    const search = document.createElement("wt-input");
    search.type = "search";
    search.label = "Search";
    search.slot = "toolbar-search";
    el.append(search);
    await expect.poll(() => el.hasAttribute("stacked-search")).toBe(true);
    const filter = el.shadowRoot!.querySelector(".filters-trigger")!.getBoundingClientRect();
    const input = search.getBoundingClientRect();
    const midpoint = ({ top, bottom }: DOMRect) => (top + bottom) / 2;
    expect(midpoint(input)).toBeCloseTo(midpoint(filter), 0);
    expect(input.left).toBeGreaterThan(filter.right);
  });
});

test("A462 Customise stays after both search channels with no matches or no source rows", async () => {
  const el = await table({ columns: choosable, searchable: true });
  const forwarded = document.createElement("input");
  forwarded.slot = "toolbar-search";
  forwarded.setAttribute("aria-label", "Other search");
  el.append(forwarded);
  el.requestUpdate();
  await el.updateComplete;
  const own = tableSearchInput(el.shadowRoot!);
  own.focus();
  await userEvent.keyboard("{Tab}");
  expect(document.activeElement).toBe(forwarded);
  await userEvent.keyboard("{Tab}");
  expect(el.shadowRoot!.activeElement).toBe(trigger(el));
  own.value = "no matching name";
  own.dispatchEvent(new Event("input"));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".message")).not.toBeNull();
  expect(trigger(el).getBoundingClientRect().width).toBeGreaterThan(0);
  el.rows = [];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".table-search")).not.toBeNull();
  expect(tableSearchInput(el.shadowRoot!)).toBe(own);
  expect(trigger(el)).toBeVisible();
});

test("A462 Customise without search is last and no chooser is introduced without a choice", async () => {
  const el = await table({ columns: choosable });
  const start = document.createElement("button");
  start.slot = "toolbar-start";
  start.textContent = "Select";
  el.append(start);
  el.requestUpdate();
  await el.updateComplete;
  start.focus();
  await userEvent.keyboard("{Tab}");
  expect(el.shadowRoot!.activeElement).toBe(trigger(el));
  el.columns = [columns[0]!];
  el.searchable = true;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".columns-trigger")).toBeNull();
  expect(el.shadowRoot!.querySelector(".table-search")).not.toBeNull();
});

const selectionGeometryCases = [
  [390, "light", "Select all", "baseline", true, true],
  [390, "dark", "Seleccionar todo", "center", true, false],
  [1280, "light", "Seleccionar todo", "center", true, true],
  [1280, "dark", "Select all", "baseline", true, false],
  [390, "dark", "Select all", "baseline", false, false],
  [390, "light", "Seleccionar todo", "center", false, true],
  [1280, "dark", "Seleccionar todo", "center", false, false],
  [1280, "light", "Select all", "baseline", false, true],
] as const;

test.each(selectionGeometryCases)(
  "A462 native select-all aligns with native row boxes at %i px (%s, %s, %s, grip=%s, tree=%s)",
  async (width, theme, label, align, grip, tree) => {
    await page.viewport(width, 844);
    const el = await table({
      rows: [
        { id: "a", name: "Ada", count: 1 },
        {
          id: "b",
          name: "A long product name that wraps across several lines on a phone",
          count: 2,
        },
        { id: "c", name: "Not selectable", count: 3 },
      ],
      columns: [
        {
          ...columns[0],
          cell: (row) =>
            html`<span data-name style="display:block;max-width:160px;white-space:normal"
              >${row.name}</span
            >`,
        },
        { ...columns[2], key: "actions", pinned: "end" },
      ],
      selectable: true,
      selectAllLabel: label,
      rowSelectable: (row) => row.id !== "c",
      rowSelectionKey: (row) => `member-${row.id}`,
      rowParent: tree ? (row) => (row.id === "a" ? null : "a") : undefined,
      rowControlsAlign: align,
      rowControls: grip
        ? (row) => html`<button data-grip=${row.id} aria-label=${`Move ${row.name}`}>↕</button>`
        : undefined,
    });
    host.setAttribute("data-theme", theme);
    const root = el.shadowRoot!;
    const header = root.querySelector<HTMLInputElement>("[data-test=select-all]")!;
    const headerRect = header.getBoundingClientRect();
    expect(header.getAttribute("aria-label")).toBe(label);
    expect(root.querySelector("[data-test=select-c]")).toBeNull();
    for (const id of ["a", "b"]) {
      const row = root.querySelector<HTMLTableRowElement>(`tr[data-row-key="${id}"]`)!;
      const rect = row
        .querySelector<HTMLInputElement>(`[data-test=select-${id}]`)!
        .getBoundingClientRect();
      expect(Math.abs(rect.left - headerRect.left)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(rect.width - headerRect.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(rect.height - headerRect.height)).toBeLessThanOrEqual(0.5);
      const name = row.cells[1]!.getBoundingClientRect();
      const menu = row.cells[2]!.getBoundingClientRect();
      expect(rect.right).toBeLessThanOrEqual(name.left);
      expect(rect.right).toBeLessThanOrEqual(menu.left);
      if (grip) {
        const handle = row
          .querySelector<HTMLElement>(`[data-grip="${id}"]`)!
          .getBoundingClientRect();
        expect(rect.right).toBeLessThanOrEqual(handle.left);
        expect(handle.right).toBeLessThanOrEqual(name.left);
      }
    }
    expect(
      root.querySelector('[data-row-key="b"] [data-name]')!.getBoundingClientRect().height,
    ).toBeGreaterThan(
      root.querySelector('[data-row-key="a"] [data-name]')!.getBoundingClientRect().height,
    );
    const seen: string[][] = [];
    el.addEventListener("wt-selection-change", (event) => {
      const selected = (event as CustomEvent<{ selected: string[] }>).detail.selected;
      seen.push(selected);
      el.selected = selected;
    });
    root.querySelector<HTMLInputElement>("[data-test=select-a]")!.click();
    await el.updateComplete;
    expect(header.indeterminate).toBe(true);
    header.click();
    await el.updateComplete;
    expect(seen).toEqual([["member-a"], ["member-a", "member-b"]]);
    expect(header.checked).toBe(true);
    expect(header.indeterminate).toBe(false);
    await page.screenshot({
      path: `__screenshots__/a462-task2/shared-${width}-${theme}-${align}-${grip}-${tree}.png`,
    });
  },
);

test("A462 native select-all and row boxes paint from the same size and accent tokens", async () => {
  const el = await table({ selectable: true, rowControls: () => html`<button>Move</button>` });
  el.style.setProperty("--wt-space-4", "21px");
  el.style.setProperty("--wt-color-primary", "rgb(11, 22, 33)");
  const boxes = [...el.shadowRoot!.querySelectorAll<HTMLInputElement>(".select input")];
  expect(boxes).toHaveLength(3);
  for (const box of boxes) {
    const css = getComputedStyle(box);
    expect(css.width).toBe("21px");
    expect(css.height).toBe("21px");
    expect(css.accentColor).toBe("rgb(11, 22, 33)");
  }
});

const a462TreeRows: TreeRow[] = [
  { id: "root", parent: null, name: "All products" },
  { id: "drinks", parent: "root", name: "Drinks" },
  { id: "beer", parent: "drinks", name: "Beer" },
  { id: "product", parent: "beer", name: "Beer bottle" },
  { id: "variant", parent: "product", name: "Large" },
  { id: "sibling", parent: "root", name: "Desserts" },
  { id: "cake", parent: "sibling", name: "Cake" },
];

async function a462Cascade(props: Partial<WtDataTable<TreeRow>> = {}) {
  return treeTable({
    rows: a462TreeRows,
    initiallyCollapsed: true,
    collapseDescendants: true,
    rowInitiallyExpanded: (row: TreeRow) => row.id === "root",
    rowToggleLabel: (row: TreeRow, open: boolean) => `${open ? "Close" : "Open"} ${row.name}`,
    rememberExpanded: true,
    viewKey: "a462-tree",
    ...props,
  });
}

function a462Expanded(el: WtDataTable<TreeRow>) {
  return ["root", "drinks", "beer", "product", "sibling"].map((key) => el.isExpanded(key));
}

test("A462 cascade seeds only the root open and closes hidden descendants", async () => {
  const el = await a462Cascade();
  expect(treeKeys(el)).toEqual(["root", "drinks", "sibling"]);
  expect(a462Expanded(el)).toEqual([true, false, false, false, false]);
  for (const key of ["drinks", "beer", "product", "sibling"]) el.setExpanded(key, true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks", "beer", "product", "variant", "sibling", "cake"]);
  el.searchTerm = "Desserts";
  await el.updateComplete;
  el.setExpanded("drinks", false);
  el.setExpanded("drinks", true);
  el.searchTerm = "";
  await el.updateComplete;
  expect(a462Expanded(el)).toEqual([true, true, false, false, true]);
  expect(treeKeys(el)).toEqual(["root", "drinks", "beer", "sibling", "cake"]);
  a461Toggle(el, "root");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root"]);
  expect(a462Expanded(el)).toEqual([false, false, false, false, false]);
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="root"]')!.getAttribute("aria-expanded"),
  ).toBe("false");
  expect(JSON.parse(localStorage.getItem("a462-tree:expanded")!)).toEqual([]);
  expect(JSON.parse(localStorage.getItem("a462-tree:collapsed") ?? "[]").sort()).toEqual([
    "beer",
    "drinks",
    "product",
    "root",
    "sibling",
  ]);
  cleanup();
  const remounted = await a462Cascade();
  expect(treeKeys(remounted)).toEqual(["root"]);
  remounted.setExpanded("root", true);
  await remounted.updateComplete;
  expect(treeKeys(remounted)).toEqual(["root", "drinks", "sibling"]);
  remounted.rows = [...a462TreeRows];
  await remounted.updateComplete;
  expect(a462Expanded(remounted)).toEqual([true, false, false, false, false]);
  await remounted.revealRow("variant");
  expect(treeKeys(remounted)).toEqual(["root", "drinks", "beer", "product", "variant", "sibling"]);
  expect(a462Expanded(remounted)).toEqual([true, true, true, true, false]);
});

test("A462 cascade keeps flat own results while retiring saved descendant openings", async () => {
  const el = await a462Cascade({
    flatTreeSearch: true,
    searchTerm: "beer",
    selectable: true,
    selected: ["cake"],
  });
  el.setExpanded("beer", true);
  el.setExpanded("product", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["beer", "product", "variant", "product", "variant"]);
  a461Toggle(el, "beer");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["beer", "product"]);
  expect(el.isExpanded("beer")).toBe(false);
  expect(el.isExpanded("product")).toBe(false);
  expect(el.selected).toEqual(["cake"]);
  expect(JSON.parse(localStorage.getItem("a462-tree:expanded")!)).toEqual(["drinks", "root"]);
  el.searchTerm = "   ";
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks", "beer", "sibling"]);
  el.searchTerm = "beer";
  await el.updateComplete;
  el.setExpanded("product", true);
  await el.updateComplete;
  el.searchTerm = "Beer bottle";
  await el.updateComplete;
  expect(el.isExpanded("product")).toBe(false);
  el.searchTerm = "";
  await el.updateComplete;
  expect(a462Expanded(el)).toEqual([true, true, true, true, false]);
  el.setExpanded("root", false);
  await el.updateComplete;
  cleanup();
  const remounted = await a462Cascade();
  expect(treeKeys(remounted)).toEqual(["root"]);
  expect(a462Expanded(remounted)).toEqual([false, false, false, false, false]);
});

const a462FilterColumns: DataTableColumn<TreeRow>[] = [
  {
    ...treeColumns[0]!,
    filter: {
      label: "Kind",
      allLabel: "All",
      value: (row) => (row.id === "variant" ? "variant" : "other"),
      options: [
        { value: "variant", label: "Variant" },
        { value: "other", label: "Other" },
      ],
    },
  },
];

test("A462 cascade honours deliberate closures over filter-held paths", async () => {
  const el = await a462Cascade({ columns: a462FilterColumns });
  el.chooseFilter("name", ["variant"]);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks", "beer", "product", "variant"]);
  expect(a462Expanded(el)).toEqual([true, true, true, true, false]);
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="drinks"]')!.getAttribute("aria-expanded"),
  ).toBe("true");
  a461Toggle(el, "drinks");
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks"]);
  expect(a462Expanded(el)).toEqual([true, false, false, false, false]);
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="drinks"]')!.getAttribute("aria-expanded"),
  ).toBe("false");
  el.chooseFilter("name", []);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks", "sibling"]);
  el.chooseFilter("name", ["variant"]);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks"]);
  a461Toggle(el, "root");
  await el.updateComplete;
  cleanup();
  const remounted = await a462Cascade({ columns: a462FilterColumns });
  expect(treeKeys(remounted)).toEqual(["root"]);
  await remounted.revealRow("variant");
  expect(treeKeys(remounted)).toEqual(["root", "drinks", "beer", "product", "variant"]);
  expect(JSON.parse(localStorage.getItem("a462-tree:collapsed")!)).toEqual(["sibling"]);
});

test("A462 cascade seeds late children once and does not reopen a refreshed root", async () => {
  const el = await a462Cascade({ rows: [a462TreeRows[0]!] });
  el.setExpanded("root", false);
  await el.updateComplete;
  el.rows = [...a462TreeRows];
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root"]);
  el.setExpanded("root", true);
  el.setExpanded("drinks", true);
  await el.updateComplete;
  el.rows = [...a462TreeRows, { id: "new", parent: "variant", name: "New child" }];
  await el.updateComplete;
  expect(el.isExpanded("drinks")).toBe(true);
  el.setExpanded("variant", true);
  await el.updateComplete;
  el.setExpanded("root", false);
  await el.updateComplete;
  expect(el.isExpanded("variant")).toBe(false);
});

test("A462 cascade bounds cycles and uses graph keys rather than their prefixes", async () => {
  const el = await a462Cascade({
    rows: [
      ...a462TreeRows,
      { id: "drinks-copy", parent: "root", name: "Copy" },
      { id: "copy-child", parent: "drinks-copy", name: "Child" },
      { id: "orphan", parent: "missing", name: "Orphan" },
      { id: "cycle-a", parent: "cycle-b", name: "Cycle A" },
      { id: "cycle-b", parent: "cycle-a", name: "Cycle B" },
    ],
  });
  for (const key of ["drinks", "beer", "drinks-copy", "cycle-a", "cycle-b"])
    el.setExpanded(key, true);
  el.setExpanded("drinks", false);
  el.setExpanded("cycle-a", false);
  el.setExpanded("missing", false);
  await el.updateComplete;
  expect(el.isExpanded("beer")).toBe(false);
  expect(el.isExpanded("drinks-copy")).toBe(true);
  expect(el.isExpanded("cycle-a")).toBe(false);
  expect(el.isExpanded("cycle-b")).toBe(false);
  expect(treeKeys(el)).toEqual([
    "root",
    "drinks",
    "sibling",
    "drinks-copy",
    "copy-child",
    "orphan",
  ]);
});

test.each(["{", "5", '{"root":true}', '[5,"gone"]'])(
  "A462 cascade invalid closed storage keeps first-visit defaults (%s)",
  async (stored) => {
    localStorage.setItem("a462-tree:collapsed", stored);
    const el = await a462Cascade();
    expect(treeKeys(el)).toEqual(["root", "drinks", "sibling"]);
    a461Toggle(el, "root");
    await el.updateComplete;
    expect(treeKeys(el)).toEqual(["root"]);
  },
);

test("A462 cascade saved closure wins a conflicting open key", async () => {
  localStorage.setItem("a462-tree:expanded", '["root","drinks","beer"]');
  localStorage.setItem("a462-tree:collapsed", '[5,"root","beer"]');
  const el = await a462Cascade();
  expect(a462Expanded(el)).toEqual([false, true, false, false, false]);
  expect(treeKeys(el)).toEqual(["root"]);
  el.setExpanded("root", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks", "beer", "sibling"]);
  expect(JSON.parse(localStorage.getItem("a462-tree:collapsed")!)).toEqual(["beer"]);
});

test.each(["blocked", "no-key", "no-remember"])(
  "A462 cascade works without persistence (%s)",
  async (mode) => {
    localStorage.setItem("a462-tree:collapsed", '["root"]');
    if (mode === "blocked") {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked");
      });
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("blocked");
      });
    }
    const el = await a462Cascade({
      ...(mode === "no-key" ? { viewKey: undefined } : {}),
      ...(mode === "no-remember" ? { rememberExpanded: false } : {}),
    });
    expect(treeKeys(el)).toEqual(["root", "drinks", "sibling"]);
    el.setExpanded("drinks", true);
    el.setExpanded("beer", true);
    el.setExpanded("root", false);
    await el.updateComplete;
    expect(a462Expanded(el)).toEqual([false, false, false, false, false]);
    el.setExpanded("root", true);
    await el.updateComplete;
    expect(treeKeys(el)).toEqual(["root", "drinks", "sibling"]);
  },
);

test("A462 default preserves descendants and ignores opted-in closed storage", async () => {
  localStorage.setItem("test.tree:collapsed", '["food"]');
  const el = await treeTable({
    initiallyCollapsed: true,
    rememberExpanded: true,
    viewKey: "test.tree",
  });
  el.setExpanded("food", true);
  el.setExpanded("break", true);
  el.setExpanded("food", false);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "drinks"]);
  el.setExpanded("food", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["food", "break", "eggs", "drinks"]);
  expect(el.isExpanded("break")).toBe(true);
});

test("A462 cascade closes one placement while preserving a distinct path and shared tick", async () => {
  const el = await a462Cascade({
    rows: [
      ...a462TreeRows,
      { id: "beer-copy", parent: "sibling", name: "Beer" },
      { id: "product-copy", parent: "beer-copy", name: "Beer bottle" },
      { id: "variant-copy", parent: "product-copy", name: "Large" },
    ],
    selectable: true,
    selected: ["same-product"],
    rowSelectionKey: (row) => (row.id.startsWith("product") ? "same-product" : row.id),
    rowSelectionAllowed: (row) => row.id.startsWith("product"),
    rowSelectable: (row) => row.id.startsWith("product"),
  });
  for (const key of ["drinks", "beer", "product", "sibling", "beer-copy", "product-copy"])
    el.setExpanded(key, true);
  await el.updateComplete;
  el.setExpanded("drinks", false);
  await el.updateComplete;
  expect(el.isExpanded("beer")).toBe(false);
  expect(el.isExpanded("product")).toBe(false);
  expect(el.isExpanded("beer-copy")).toBe(true);
  expect(el.isExpanded("product-copy")).toBe(true);
  expect(treeKeys(el)).toEqual([
    "root",
    "drinks",
    "sibling",
    "cake",
    "beer-copy",
    "product-copy",
    "variant-copy",
  ]);
  expect(el.selected).toEqual(["same-product"]);
  expect(
    el.shadowRoot!.querySelector<HTMLInputElement>('tr[data-row-key="product-copy"] input')!
      .checked,
  ).toBe(true);
});

test("A462 cascade preserves noncollapsible branches while closing their descendants", async () => {
  const el = await a462Cascade({ rowCollapsible: (row) => row.id !== "drinks" });
  el.setExpanded("beer", true);
  el.setExpanded("product", true);
  el.setExpanded("root", false);
  await el.updateComplete;
  expect(el.isExpanded("drinks")).toBe(true);
  expect(el.isExpanded("beer")).toBe(false);
  el.setExpanded("root", true);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["root", "drinks", "beer", "sibling"]);
  expect(el.shadowRoot!.querySelector('tr[data-row-key="drinks"] .tree-toggle')).toBeNull();
});

test("A462 cascade flat always-open branch reports the expansion it draws", async () => {
  const el = await a462Cascade({
    flatTreeSearch: true,
    searchTerm: "drinks",
    rowCollapsible: (row) => row.id !== "drinks",
  });
  expect(treeKeys(el)).toEqual(["drinks", "beer"]);
  expect(
    el.shadowRoot!.querySelector('tr[data-row-key="drinks"]')!.getAttribute("aria-expanded"),
  ).toBe("true");
  expect(el.isExpanded("drinks")).toBe(true);
  el.setExpanded("drinks", false);
  await el.updateComplete;
  expect(treeKeys(el)).toEqual(["drinks", "beer"]);
  expect(el.isExpanded("drinks")).toBe(true);
});

test.each([390, 1000].flatMap((width) => [false, true].map((chooser) => ({ width, chooser }))))(
  "A462 no-search trailing controls stay together at the edge ($width, chooser: $chooser)",
  async ({ width, chooser }) => {
    await page.viewport(width, 844);
    onTestFinished(() => page.viewport(1280, 844));
    const el = await table({
      rows: [
        { id: "root", name: "Root", count: 0 },
        { id: "child", name: "Child", count: 1 },
      ],
      rowParent: (row) => (row.id === "root" ? null : "root"),
      columns: chooser
        ? [
            { ...columns[0], choosable: "shown" },
            { ...columns[1], choosable: "shown" },
            { key: "id", label: "ID", cell: (row) => row.id, choosable: "shown" },
          ]
        : [columns[0]],
      viewKey: chooser ? "review-no-search" : "",
      expandAllLabel: "Expand all",
      collapseAllLabel: "Collapse all",
    });
    const end = document.createElement("button");
    end.slot = "toolbar-end";
    end.textContent = "Add item";
    el.append(end);
    el.style.display = "block";
    el.style.width = "100%";
    el.requestUpdate();
    await el.updateComplete;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const bar = el
      .shadowRoot!.querySelector<HTMLElement>(".table-toolbar")!
      .getBoundingClientRect();
    const all = el.shadowRoot!.querySelector<HTMLElement>(".expand-all")!.getBoundingClientRect();
    const last = chooser ? el.shadowRoot!.querySelector<HTMLElement>(".columns-trigger")! : end;
    expect(last).not.toBeNull();
    expect(last.getBoundingClientRect().right).toBeCloseTo(bar.right, 0);
    expect(end.getBoundingClientRect().left - all.right).toBeLessThanOrEqual(12);
    if (chooser)
      expect(
        last.getBoundingClientRect().left - end.getBoundingClientRect().right,
      ).toBeLessThanOrEqual(12);
    await page.screenshot({
      path: `__screenshots__/a462-review/no-search-${width}-${chooser}.png`,
    });
  },
);

test("search text keeps a 16px minimum and follows doubled browser text", async () => {
  const rootStyle = document.documentElement.getAttribute("style");
  try {
    const el = await table({ searchable: true });
    const control = tableSearchInput(el.shadowRoot!);
    expect(getComputedStyle(control).fontSize).toBe("16px");
    document.documentElement.style.fontSize = "32px";
    expect(getComputedStyle(control).fontSize).toBe("32px");
    host.style.setProperty("--wt-font-size-md", "2rem");
    expect(getComputedStyle(control).fontSize).toBe("64px");
  } finally {
    if (rootStyle === null) document.documentElement.removeAttribute("style");
    else document.documentElement.setAttribute("style", rootStyle);
  }
});

test("aligns the toolbar, rows, empty and loading states with the container", async () => {
  const box = await mount(
    '<div style="width: 300px; margin-inline: 20px"><wt-data-table aria-label="Users"><h2 slot="toolbar-start">By action</h2></wt-data-table></div>',
  );
  const el = box.querySelector("wt-data-table") as WtDataTable<Row>;
  Object.assign(el, { rows, columns, rowKey: (row: Row) => row.id });
  await el.updateComplete;
  const outer = box.getBoundingClientRect();
  const heading = () => el.querySelector("h2")!.getBoundingClientRect().left;
  const frame = (selector: string) =>
    el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
  const expectAligned = (selector: string) => {
    const { left, right } = frame(selector);
    expect(left).toBe(outer.left);
    expect(right).toBe(outer.right);
  };
  expect(heading()).toBe(outer.left);
  expectAligned(".table-toolbar");
  expectAligned(".scroll");
  el.rows = [];
  await el.updateComplete;
  expectAligned(".empty");
  el.loading = true;
  await el.updateComplete;
  expectAligned(".table-loading");
});

test("keeps the rows within the table and spaced from a Filters panel beside them", async () => {
  const previousWidth = innerWidth;
  const previousHeight = innerHeight;
  await page.viewport(1280, 900);
  try {
    const el = await tableS({ columns: withStatus });
    const root = el.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    await el.updateComplete;
    const panel = root.querySelector<HTMLElement>(".filters-panel")!;
    expect(panel.hasAttribute("data-side")).toBe(true);
    const scroll = root.querySelector(".scroll")!.getBoundingClientRect();
    expect(scroll.left - panel.getBoundingClientRect().right).toBe(
      Number.parseFloat(getComputedStyle(root.querySelector(".table-body")!).columnGap),
    );
    expect(scroll.right).toBe(el.getBoundingClientRect().right);
  } finally {
    await page.viewport(previousWidth, previousHeight);
  }
});

test("filter and column controls follow the page language unless overridden", async () => {
  const pageRoot = document.documentElement;
  const previous = pageRoot.lang;
  onTestFinished(() => {
    pageRoot.lang = previous;
  });
  pageRoot.lang = "es-ES";
  const el = await tableS({
    columns: [
      withStatus[0]!,
      { ...withStatus[1]!, choosable: "shown" },
      { key: "extra", label: "Extra", cell: () => "", choosable: "hidden" },
    ],
  });
  const root = el.shadowRoot!;
  const label = (selector: string) => root.querySelector(selector)!.getAttribute("aria-label");
  expect(label(".filters-trigger")).toBe("Filtros");
  expect(label(".columns-trigger")).toBe("Personalizar columnas");
  el.chooseFilter("status", ["active"]);
  await el.updateComplete;
  expect(label("th[data-filtered]")).toBe("Status: Filtrada");
  await userEvent.click(trigger(el));
  const move = panel(el).querySelector<HTMLButtonElement>('[data-reorder="status"]')!;
  expect(move.getAttribute("aria-label")).toBe("Mover Status");
  expect(chooserBox(el, "extra").getAttribute("aria-label")).toBe("Mostrar Extra");
  expect(chooserBox(el, "status").getAttribute("aria-label")).toBe("Ocultar Status");
  expect(panel(el).getAttribute("heading")).toBe("Personalizar");
  expect(
    [...panel(el).querySelectorAll('[slot="footer"]')].map((button) => button.textContent!.trim()),
  ).toEqual(["Restaurar valores predeterminados", "Listo"]);
  move.focus();
  await userEvent.keyboard("{ArrowDown}");
  await el.updateComplete;
  expect(panel(el).querySelector('[role="status"]')!.textContent!.trim()).toBe("Status, 3 de 3");
  await userEvent.keyboard("{Escape}");
  el.filtersLabel = "Narrow results";
  await el.updateComplete;
  pageRoot.lang = "gl-ES";
  await vi.waitFor(() => expect(label(".columns-trigger")).toBe("Personaliza as columnas"));
  expect(label(".filters-trigger")).toBe("Narrow results 1");
  expect(root.querySelector(".filters-close")!.textContent!.trim()).toBe("Pecha os filtros");
});
