import { html } from "lit";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  chooseOption,
  cleanup,
  elementPixels,
  emulateForcedColours,
  host,
  mount,
} from "../test-helpers.js";
import type { WtButton } from "./wt-button.js";
import type { WtCombobox } from "./wt-combobox.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";
import "./wt-banner.js";
import "./wt-button.js";
import "./wt-switch.js";
import "./wt-data-table.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

type Row = { id: string; parent: string | null; name: string; status: string };

const rows: Row[] = [
  { id: "food", parent: null, name: "Food", status: "active" },
  { id: "eggs", parent: "food", name: "Eggs", status: "off" },
  { id: "drinks", parent: null, name: "Drinks", status: "active" },
];

const statusFilter: NonNullable<DataTableColumn<Row>["filter"]> = {
  label: "Filter by status",
  allLabel: "Any status",
  value: (row) => row.status,
  options: [
    { value: "active", label: "Active" },
    { value: "off", label: "Inactive" },
  ],
};

const nameColumn: DataTableColumn<Row> = {
  key: "name",
  label: "Name",
  cell: (row) => row.name,
  searchValue: (row) => row.name,
};
const statusColumn: DataTableColumn<Row> = {
  key: "status",
  label: "Status",
  cell: (row) => row.status,
  filter: statusFilter,
};

async function table(props: Partial<WtDataTable<Row>> = {}): Promise<WtDataTable<Row>> {
  const el = (await mount('<wt-data-table aria-label="Menu"></wt-data-table>')) as WtDataTable<Row>;
  Object.assign(el, { rows, columns: [nameColumn], rowKey: (row: Row) => row.id, ...props });
  await el.updateComplete;
  return el;
}

test("keeps a native totals row under sorted report rows and follows column choices", async () => {
  const viewKey = "test.report";
  localStorage.setItem(`${viewKey}:column-order`, JSON.stringify(["name", "detail", "amount"]));
  localStorage.setItem(`${viewKey}:columns`, JSON.stringify({ detail: false }));
  const el = await table({
    viewKey,
    report: true,
    columns: [
      { ...nameColumn, rowHeader: true, sortValue: (row) => row.name },
      { key: "amount", label: "Amount", cell: () => "€8.00", numeric: true, align: "start" },
      { key: "detail", label: "Details", cell: () => "Details", choosable: "shown" },
    ],
    totalsRows: [{ label: "Total", cells: { amount: "€24.00", detail: "Three items" } }],
  });
  const root = el.shadowRoot!;
  const footer = root.querySelector("tfoot tr");
  expect(footer).not.toBeNull();
  const heading = root.querySelector("tbody th[scope=row]")!;
  const total = footer!.querySelector("th[scope=row]")!;
  const amount = root.querySelector("tbody td")!;
  const headings = [...root.querySelectorAll("thead th")].map((cell) => cell.textContent!.trim());
  expect(headings).toEqual(["Name", "Amount"]);
  expect(getComputedStyle(heading).color).toBe(getComputedStyle(amount).color);
  expect(getComputedStyle(heading).fontSize).toBe(getComputedStyle(amount).fontSize);
  expect(getComputedStyle(amount).fontVariantNumeric).toBe("tabular-nums");
  expect(getComputedStyle(amount).textAlign).toBe("end");
  expect(heading.parentElement!.getBoundingClientRect().height).toBe(44);
  expect(getComputedStyle(total).color).toBe(getComputedStyle(amount).color);
  const totalAmount = getComputedStyle(footer!.querySelector("td")!);
  expect(totalAmount.textAlign).toBe("end");
  expect(totalAmount.fontVariantNumeric).toBe("tabular-nums");
  expect(getComputedStyle(total).borderTopWidth).toBe("2px");
  expect(getComputedStyle(total).fontWeight).toBe("600");
  expect(getComputedStyle(heading).fontWeight).toBe(getComputedStyle(amount).fontWeight);
  expect([...footer!.children].map((cell) => cell.textContent!.trim())).toEqual([
    "Total",
    "€24.00",
  ]);

  await userEvent.click(page.elementLocator(root.querySelector('[data-sort="name"]')!));
  expect([...root.querySelectorAll("tbody th")].map((cell) => cell.textContent!.trim())).toEqual([
    "Drinks",
    "Eggs",
    "Food",
  ]);
  expect(root.querySelector("tfoot tr")?.textContent).toContain("€24.00");

  el.viewKey = "test.report.reordered";
  localStorage.setItem(`${el.viewKey}:column-order`, JSON.stringify(["detail", "amount"]));
  await el.updateComplete;
  expect(
    [...root.querySelector("tfoot tr")!.children].map((cell) => cell.textContent!.trim()),
  ).toEqual(["Total", "Three items", "€24.00"]);
  el.rows = [];
  await el.updateComplete;
  expect(root.querySelectorAll("thead th")).toHaveLength(3);
  expect(root.querySelectorAll("tbody tr")).toHaveLength(0);
  expect(root.querySelector("tfoot tr")?.textContent).toContain("€24.00");
});

test("only spans empty columns before the first supplied total when requested", async () => {
  const cells = { amount: 0 };
  const el = await table({
    report: true,
    columns: [
      nameColumn,
      statusColumn,
      { key: "amount", label: "Amount", cell: () => 0 },
      { key: "detail", label: "Details", cell: () => "" },
    ],
    totalsRows: [
      { label: "Short", cells },
      { label: "Long", cells, spanEmptyColumns: true },
    ],
  });
  const [short, long] = el.shadowRoot!.querySelectorAll("tfoot tr");
  expect(short!.children).toHaveLength(4);
  expect(long!.querySelector("th")!.colSpan).toBe(2);
  expect([...long!.querySelectorAll("td")].map((cell) => cell.textContent!.trim())).toEqual([
    "0",
    "",
  ]);
});

test("keeps a tree report total below sorted branches and exposes their row headings", async () => {
  const el = await table({
    report: true,
    rowParent: (row) => row.parent,
    rowCollapsible: () => false,
    columns: [
      { ...nameColumn, rowHeader: true, sortValue: (row) => row.name },
      { key: "amount", label: "Amount", cell: () => 4, numeric: true },
    ],
    totalsRows: [{ label: "Total", cells: { amount: html`<span>12</span>` } }],
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("tfoot span")?.textContent).toBe("12");
  await userEvent.click(page.elementLocator(root.querySelector('[data-sort="name"]')!));
  expect(
    [...root.querySelectorAll("tbody th[role=rowheader]")].map((cell) => cell.textContent!.trim()),
  ).toEqual(["Drinks", "Food", "Eggs"]);
  expect(root.querySelector("table")?.lastElementChild?.localName).toBe("tfoot");
  expect(root.querySelector("tfoot th")?.textContent?.trim()).toBe("Total");
});

test.each(["selection", "row controls"])(
  "leaves totals out of a table with %s",
  async (control) => {
    const el = await table({
      columns: [nameColumn, statusColumn],
      selectable: control === "selection",
      rowControls: control === "row controls" ? () => "Reorder" : undefined,
      totalsRows: [{ label: "Total", cells: { status: 3 } }],
    });
    expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(el.shadowRoot!.querySelector("tfoot")).toBeNull();
  },
);

test("repeats the shown columns within one tree table under each named row", async () => {
  const el = await table({
    rows: [...rows, { id: "tea", parent: "drinks", name: "Tea", status: "active" }],
    columns: [
      nameColumn,
      { key: "status", label: "Status", cell: (row) => row.status, choosable: "shown" },
      { key: "detail", label: "Details", cell: () => "Details", choosable: "shown" },
      { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
    ],
    rowParent: (row) => row.parent,
    rowRepeatsHeadings: (row: Row) => row.parent === null,
  });
  const root = el.shadowRoot!;
  expect(root.querySelectorAll("table")).toHaveLength(1);
  expect(root.querySelector("thead")).toBeNull();
  const body = [...root.querySelectorAll<HTMLTableRowElement>("tbody tr")];
  expect(body.map((row) => row.dataset.rowKey ?? "headings")).toEqual([
    "food",
    "headings",
    "eggs",
    "drinks",
    "headings",
    "tea",
  ]);
  const headings = [body[1]!, body[4]!];
  for (const row of headings) {
    expect([...row.cells].map((cell) => cell.textContent!.trim())).toEqual([
      "Name",
      "Status",
      "Details",
      "Actions",
    ]);
    expect(row.lastElementChild?.getAttribute("data-pinned")).toBe("end");
  }
  const widths = (row: HTMLTableRowElement) => [...row.cells].map((cell) => box(cell).width);
  expect(widths(headings[0]!)).toEqual(widths(body[2]!));
  expect(widths(headings[1]!)).toEqual(widths(body[5]!));
  const firstHeading = headings[0]!;
  const background = getComputedStyle(firstHeading).backgroundColor;
  await userEvent.hover(firstHeading);
  expect(getComputedStyle(firstHeading).backgroundColor).toBe(background);

  expect(root.querySelectorAll(".columns-trigger")).toHaveLength(1);
  const chooser = root.querySelector(".columns-trigger")!;
  await userEvent.click(chooser);
  root.querySelector<HTMLInputElement>('[data-column="status"]')!.click();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => chooser.getAttribute("aria-expanded")).toBe("false");
  await el.updateComplete;
  expect([...firstHeading.cells].map((cell) => cell.textContent!.trim())).toEqual([
    "Name",
    "Details",
    "Actions",
  ]);
  expect(widths(firstHeading)).toEqual(widths(body[2]!));
  expect(widths(headings[1]!)).toEqual(widths(body[5]!));
  el.rowRepeatsHeadings = undefined;
  await el.updateComplete;
  expect(root.querySelectorAll("thead th")).toHaveLength(3);
  expect(root.querySelector("tbody th")).toBeNull();
});

function box(element: Element): DOMRect {
  return element.getBoundingClientRect();
}

async function wide(): Promise<void> {
  const width = innerWidth;
  const height = innerHeight;
  await page.viewport(1280, 844);
  onTestFinished(() => page.viewport(width, height));
}

async function clickPadding(cell: Element, x = 3): Promise<void> {
  const { left, top } = box(cell);
  const position = { x, y: 3 };
  const root = cell.getRootNode() as ShadowRoot;
  expect(root.elementFromPoint(left + position.x, top + position.y)).toBe(cell);
  await userEvent.click(cell, { position });
}

test.each([
  { kind: "heading", dir: "ltr" },
  { kind: "cell", dir: "ltr" },
  { kind: "cell", dir: "rtl" },
  { kind: "row button", dir: "ltr" },
] as const)(
  "focus reveals the $kind under a pinned column at phone width ($dir)",
  async ({ kind, dir }) => {
    const width = innerWidth;
    const height = innerHeight;
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(width, height));
    const rowButton = kind === "row button";
    const el = await table({
      rowClick: rowButton ? () => {} : undefined,
      columns: [
        {
          ...nameColumn,
          activatesRow: rowButton ? false : undefined,
          cell: () => "A long staff name in the first column",
        },
        {
          key: "measure",
          label: "Measure",
          cell: () => (rowButton ? "Weight" : html`<wt-button>Weight</wt-button>`),
          sortValue: (row) => row.name,
        },
        { key: "count", label: "Products sold in this unit", cell: () => 15 },
        {
          key: "actions",
          label: "Actions",
          pinned: "end",
          cell: () => html`<wt-button>Actions</wt-button>`,
        },
      ],
    });
    el.dir = dir;
    const root = el.shadowRoot!;
    const cell = root.querySelector<HTMLTableCellElement>("tbody tr:first-child td:nth-child(2)")!;
    const cellButton = cell.querySelector<WtButton>("wt-button");
    await cellButton?.updateComplete;
    const control =
      kind === "heading"
        ? root.querySelector<HTMLButtonElement>('[data-sort="measure"]')!
        : (cellButton ?? cell.querySelector<HTMLButtonElement>(".row-activate")!);
    const focused =
      cellButton && kind === "cell" ? cellButton.shadowRoot!.querySelector("button")! : control;
    const target = rowButton ? cell : focused;
    const pinned = control.closest("tr")!.querySelector('[data-pinned="end"]')!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const gap = () =>
      dir === "rtl" ? box(target).left - box(pinned).right : box(pinned).left - box(target).right;

    expect(gap()).toBeLessThan(0);
    control.focus();
    expect(root.activeElement).toBe(control);
    expect(box(target).left).toBeGreaterThanOrEqual(box(scroll).left);
    expect(box(target).right).toBeLessThanOrEqual(box(scroll).right);
    const { outlineWidth, outlineOffset } = getComputedStyle(focused);
    expect(gap()).toBeGreaterThanOrEqual(parseFloat(outlineWidth) + parseFloat(outlineOffset));
  },
);

test.each(["ltr", "rtl"] as const)(
  "focus keeps the start of a control wider than the space beside Actions visible (%s)",
  async (dir) => {
    const el = await table({
      columns: [
        { ...nameColumn, cell: () => "A long staff name in the first column" },
        {
          key: "measure",
          label: "Measure",
          cell: () => html`<button style="inline-size: 450px">Weight or volume</button>`,
        },
        { key: "actions", label: "Actions", pinned: "end", cell: () => "Edit" },
      ],
    });
    el.style.inlineSize = "390px";
    el.dir = dir;
    const root = el.shadowRoot!;
    const control = root.querySelector<HTMLButtonElement>("tbody button")!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const pinned = control.closest("tr")!.querySelector('[data-pinned="end"]')!;
    const available =
      dir === "rtl" ? box(scroll).right - box(pinned).right : box(pinned).left - box(scroll).left;
    expect(box(control).width).toBeGreaterThan(available);

    control.focus();

    expect(root.activeElement).toBe(control);
    expect(Math.abs(scroll.scrollLeft)).toBeGreaterThan(0);
    const start =
      dir === "rtl" ? box(scroll).right - box(control).right : box(control).left - box(scroll).left;
    const { outlineWidth, outlineOffset } = getComputedStyle(control);
    expect(start).toBeGreaterThanOrEqual(parseFloat(outlineWidth) + parseFloat(outlineOffset));
    expect(start).toBeLessThan(available);
  },
);

test.each(["tree", "pinned"] as const)("sorts from blank %s heading space once", async (mode) => {
  const pinned = mode === "pinned";
  const sortable = { ...nameColumn, sortValue: (row: Row) => row.name };
  const el = await table({
    rows: pinned ? Array.from({ length: 20 }, (_, i) => ({ ...rows[0]!, id: String(i) })) : rows,
    columns: pinned
      ? [
          {
            ...statusColumn,
            cell: () => "Long status ".repeat(18),
            sortValue: (row) => row.status,
          },
          { ...sortable, pinned: "end" },
        ]
      : [sortable, statusColumn],
    rowParent: pinned ? undefined : (row) => row.parent,
    sortKey: pinned ? "status" : undefined,
  });
  const root = el.shadowRoot!;
  const style = document.createElement("style");
  style.textContent = "wt-data-table::part(tree-heading) { margin-inline-start: 100px; }";
  el.parentElement!.append(style);
  const scroll = root.querySelector<HTMLElement>(".scroll")!;
  if (pinned) {
    el.style.width = "300px";
    el.style.setProperty("--wt-table-max", "180px");
    // Playwright reveals the heading before clicking. Let it count the visible sticky strip.
    const tester = document.createElement("style");
    tester.textContent = ".scroll { scroll-padding-block-start: 0 !important; }";
    root.append(tester);
    scroll.scrollTo(200, 110);
    expect(scroll.scrollLeft).toBe(200);
    expect(scroll.scrollTop).toBe(110);
  }
  const button = root.querySelector<HTMLButtonElement>('[data-sort="name"]')!;
  const cell = button.closest("th")!;
  const x = pinned ? 4 : 70;
  expect(box(cell).left + x).toBeLessThan(box(button).left);
  const sort = vi.fn();
  el.addEventListener("wt-sort-change", sort);
  await clickPadding(cell, x);
  await el.updateComplete;
  expect(sort).toHaveBeenCalledTimes(1);
  expect(root.activeElement).toBe(button);
  expect([...root.querySelectorAll("th[aria-sort]")]).toEqual([cell]);
  expect(cell.getAttribute("aria-sort")).toBe("ascending");
  expect(getComputedStyle(cell).cursor).toBe("pointer");
  if (pinned) {
    expect(scroll.scrollLeft).toBe(200);
    expect(scroll.scrollTop).toBe(110);
  }
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(sort).toHaveBeenCalledTimes(2);
  expect(cell.getAttribute("aria-sort")).toBe("descending");
});

test.each([false, true])(
  "sort buttons fit the tap target in a compact heading (hidden label %s)",
  async (hideHeadingLabel) => {
    const el = await table({
      columns: [{ ...nameColumn, hideHeadingLabel, sortValue: (row) => row.name }],
    });
    const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.sort")!;
    const tapHeight = parseFloat(getComputedStyle(button).getPropertyValue("--wt-tap-min"));
    expect(tapHeight).toBeGreaterThan(0);
    expect(box(button).height).toBeGreaterThanOrEqual(tapHeight);
    if (hideHeadingLabel) expect(box(button).width).toBeGreaterThanOrEqual(tapHeight);
    expect(box(button.closest("th")!).height).toBeLessThanOrEqual(tapHeight + 1);
  },
);

test("sort and plain heading labels line up in the same table", async () => {
  const el = await table({
    columns: [
      { ...nameColumn, sortValue: (row) => row.name },
      { ...statusColumn, filter: undefined },
    ],
  });
  const root = el.shadowRoot!;
  const sorted = box(root.querySelector('[part="column-heading-name"]')!);
  const plain = box(root.querySelector('[part="column-heading-status"]')!);
  expect(sorted.top).toBeCloseTo(plain.top, 0);
});

test("numeric heading text lines up with its values before and after sorting", async () => {
  const el = await table({
    columns: [
      nameColumn,
      {
        key: "price",
        label: "Price",
        numeric: true,
        cell: () => html`<span>€8.00</span>`,
        sortValue: () => 8,
      },
    ],
  });
  const root = el.shadowRoot!;
  const button = root.querySelector('[data-sort="price"]')!;
  const heading = button.querySelector('[part="column-heading-price"]')!;
  const firstPrice = () => root.querySelector("tbody td:last-child span")!;
  expect(box(heading).right).toBeCloseTo(box(firstPrice()).right, 0);
  await userEvent.click(page.elementLocator(button));
  expect(box(heading).right).toBeCloseTo(box(firstPrice()).right, 0);
  expect(button.querySelector(".indicator")!.textContent).toBe("▲");
  expect(box(button.querySelector(".indicator")!).right).toBeLessThan(box(heading).left);
});

test.each(["start", "end"] as const)(
  "wrapped sort labels align to the %s of their column",
  async (align) => {
    const el = await table({
      wrapToFit: true,
      columns: [
        {
          ...nameColumn,
          label: "Management permissions for this task",
          align,
          sortValue: (row) => row.name,
        },
      ],
    });
    el.parentElement!.style.inlineSize = "150px";
    const label = el.shadowRoot!.querySelector('[part="column-heading-name"]')!;
    const text = document.createRange();
    text.selectNodeContents(label);
    const lines = [...text.getClientRects()];
    expect(lines.length).toBeGreaterThan(1);
    const edge = align === "start" ? "left" : "right";
    for (const line of lines) expect(line[edge]).toBeCloseTo(box(label)[edge], 0);
  },
);

test("the keyboard focus ring clears the sort label and arrow", async () => {
  const el = await table({
    columns: [
      { ...nameColumn, sortValue: (row) => row.name },
      { ...statusColumn, filter: undefined, sortValue: (row) => row.status },
    ],
    sortKey: "status",
  });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[data-sort="name"]')!.focus();
  await userEvent.tab();

  const button = root.querySelector<HTMLButtonElement>('[data-sort="status"]')!;
  expect(button.matches(":focus-visible")).toBe(true);
  const { outlineStyle, outlineOffset } = getComputedStyle(button);
  expect(outlineStyle).toBe("solid");
  const bounds = box(button);
  const label = box(button.querySelector('[part="column-heading-status"]')!);
  const arrow = box(button.querySelector(".indicator")!);
  const inset = -parseFloat(outlineOffset);
  expect(label.left).toBeGreaterThan(bounds.left + inset);
  expect(arrow.right).toBeLessThan(bounds.right - inset);
});

test("sorts from a visible heading without scrolling to its hidden button", async () => {
  const el = await table({
    columns: [
      { ...nameColumn, sortValue: (row) => row.name, cell: (row) => `${row.name} `.repeat(50) },
      statusColumn,
    ],
  });
  el.style.width = "300px";
  const root = el.shadowRoot!;
  const scroll = root.querySelector<HTMLElement>(".scroll")!;
  scroll.scrollLeft = 200;
  const button = root.querySelector<HTMLButtonElement>("button.sort")!;
  const cell = button.closest("th")!;
  expect(box(button).right).toBeLessThan(box(scroll).left);
  // Playwright can aim at the visible padding without revealing the whole heading.
  const visiblePadding = document.createElement("span");
  visiblePadding.style.cssText =
    "position: absolute; inset: 3px auto auto 240px; width: 12px; height: 12px";
  cell.append(visiblePadding);
  const scrollAtPress: number[] = [];
  visiblePadding.addEventListener("pointerdown", () => scrollAtPress.push(scroll.scrollLeft));
  const sort = vi.fn();
  el.addEventListener("wt-sort-change", sort);
  await clickPadding(visiblePadding);
  expect(scrollAtPress).toEqual([200]);
  expect(sort).toHaveBeenCalledTimes(1);
  expect(root.activeElement).toBe(button);
  expect(scroll.scrollLeft).toBe(200);
});

test.each(["sort", "checkbox"] as const)(
  "finishes a press on the cell's own %s in its padding",
  async (kind) => {
    const el = await table({
      columns: [{ ...nameColumn, sortValue: (row) => row.name }],
      selectable: kind === "checkbox",
    });
    const root = el.shadowRoot!;
    const control = root.querySelector(kind === "sort" ? ".sort" : '[data-test="select-food"]')!;
    const cell = control.closest("th, td")!;
    const from = box(control);
    const to = box(cell);
    const x = kind === "sort" ? from.left - 2 : from.left + from.width / 2;
    const y = kind === "sort" ? from.top + from.height / 2 : from.top - 2;
    const hit = root.elementFromPoint(x, y);
    expect(cell.contains(hit)).toBe(true);
    expect(control.contains(hit)).toBe(false);
    const change = vi.fn();
    el.addEventListener(kind === "sort" ? "wt-sort-change" : "wt-selection-change", change);
    await userEvent.dragAndDrop(control, cell, {
      sourcePosition: { x: from.width / 2, y: 1 },
      targetPosition: { x: x - to.left, y: y - to.top },
    });
    expect(change).toHaveBeenCalledTimes(1);
  },
);

test.each([
  { tree: false, activation: "click", grip: false },
  { tree: true, activation: "toggle", grip: true },
  { tree: true, activation: "none", grip: false },
] as const)(
  "ticks from blank selection space once ($activation)",
  async ({ tree, activation, grip }) => {
    const open = vi.fn();
    const el = await table({
      selectable: true,
      rowParent: tree ? (row) => row.parent : undefined,
      rowActivation: () => activation,
      rowClick: open,
      rowControls: grip ? () => html`<button>Move</button>` : undefined,
    });
    const root = el.shadowRoot!;
    const changes: string[][] = [];
    el.addEventListener("wt-selection-change", (event) => {
      const { selected } = (event as CustomEvent<{ selected: string[] }>).detail;
      el.selected = selected;
      changes.push(selected);
    });
    const expand = vi.fn();
    el.addEventListener("wt-expand-change", expand);
    const click = vi.fn();
    el.addEventListener("click", click);
    const rowBox = root.querySelector<HTMLInputElement>('[data-test="select-food"]')!;
    const cell = rowBox.closest("td")!;
    await clickPadding(cell);
    expect(changes).toEqual([["food"]]);
    expect(click).toHaveBeenCalledTimes(1);
    expect(root.activeElement).toBe(rowBox);
    expect(getComputedStyle(cell).cursor).toBe("pointer");
    expect(open).not.toHaveBeenCalled();
    expect(expand).not.toHaveBeenCalled();
    await userEvent.keyboard(" ");
    expect(changes).toEqual([["food"], []]);
    await userEvent.click(rowBox);
    expect(changes).toEqual([["food"], [], ["food"]]);
    await el.updateComplete;
    const selectAll = root.querySelector<HTMLInputElement>('[data-test="select-all"]')!;
    const heading = selectAll.closest("th")!;
    expect(selectAll.indeterminate).toBe(true);
    await clickPadding(heading);
    expect(changes).toHaveLength(4);
    expect(changes[3]).toEqual(expect.arrayContaining(["food", "drinks"]));
    expect(selectAll.checked).toBe(true);
    expect(selectAll.indeterminate).toBe(false);
    expect(getComputedStyle(heading).cursor).toBe("pointer");
  },
);

test("padding beside a grip without a checkbox still opens its row", async () => {
  const open = vi.fn();
  const el = await table({ rowControls: () => html`<button>Move</button>`, rowClick: open });
  const root = el.shadowRoot!;
  const cell = root.querySelector("tbody td.select")!;
  const { left, top } = box(cell);
  const hit = root.elementFromPoint(left + 3, top + 3)!;
  const landed = box(hit);
  await userEvent.click(hit, { position: { x: left + 3 - landed.left, y: top + 3 - landed.top } });
  expect(open).toHaveBeenCalledTimes(1);
  expect(open.mock.calls[0]?.[0]).toEqual(rows[0]);
});

test("a supplied row control in a shadow root keeps its click", async () => {
  const el = await table({
    selectable: true,
    rowControls: (row) => html`<wt-switch label=${`Available: ${row.name}`}></wt-switch>`,
  });
  const toggle = el.shadowRoot!.querySelector("wt-switch")!;
  await toggle.updateComplete;
  const selection = vi.fn();
  el.addEventListener("wt-selection-change", selection);
  await userEvent.click(page.getByRole("switch", { name: "Available: Food" }));
  expect(toggle.checked).toBe(true);
  expect(selection).not.toHaveBeenCalled();
});

test("a joined row's contrast marker stays visible past its checkbox", async () => {
  onTestFinished(() => emulateForcedColours(null));
  await emulateForcedColours("active");
  const el = await table({
    rowParent: (row) => row.parent,
    rowJoinsParent: (row) => row.id === "eggs",
  });
  const row = el.shadowRoot!.querySelector('tr[data-row-key="eggs"]')!;
  const pixelsOnLeadingEdge = async () => {
    const at = await elementPixels(el);
    const { left, top, height } = box(row);
    return [0, 1, 2, 3].map((offset) => at(left + offset, top + height / 2).join());
  };
  const edge = await pixelsOnLeadingEdge();
  expect(edge).toContain("0,0,0");
  el.selectable = true;
  await el.updateComplete;
  expect(await pixelsOnLeadingEdge()).toEqual(edge);
});

test.each([false, true])(
  "changes only opted-in body padding at the table's own width, tree %s",
  async (tree) => {
    const el = await table({
      rowParent: tree ? (row) => row.parent : undefined,
      wrapToFit: true,
      topAligned: true,
      columns: [
        { ...nameColumn, cell: () => html`<button style="min-height: 44px">Open</button>` },
        {
          key: "details",
          label: "Details",
          cell: (row) =>
            row.id === "drinks"
              ? "A description with enough text to wrap onto several separate lines at the smaller width. ".repeat(
                  5,
                )
              : "",
        },
      ],
    });
    const root = el.shadowRoot!;
    const head = root.querySelector("th")!;
    const cell = root.querySelector("tbody td")!;
    const headerPadding = getComputedStyle(head).padding;
    const inline = getComputedStyle(cell).paddingInline;
    const ordinary = getComputedStyle(cell).paddingBlock;
    const row = cell.closest("tr")!;
    el.style.width = "540px";
    el.denseRows = true;
    await el.updateComplete;
    await vi.waitFor(() => expect(el.hasAttribute("narrow")).toBe(false));
    expect(getComputedStyle(cell).paddingBlock).toBe("2px");
    expect(box(row).height).toBeGreaterThanOrEqual(48);
    expect(box(row).height).toBeLessThanOrEqual(52);
    el.style.setProperty("--wt-space-1", "10px");
    expect(getComputedStyle(cell).paddingBlock).toBe("5px");
    el.style.removeProperty("--wt-space-1");
    el.style.width = "320px";
    await vi.waitFor(() => expect(el.hasAttribute("narrow")).toBe(true));
    expect(getComputedStyle(cell).paddingBlock).toBe("4px");
    expect(box(row).height).toBeGreaterThanOrEqual(52);
    expect(box(row).height).toBeLessThanOrEqual(56);
    expect(box(root.querySelector('tr[data-row-key="drinks"]')!).height).toBeGreaterThan(53);
    expect(getComputedStyle(head).padding).toBe(headerPadding);
    expect(getComputedStyle(cell).paddingInline).toBe(inline);
    el.style.setProperty("--wt-space-2", "14px");
    expect(getComputedStyle(cell).paddingBlock).toBe("7px");
    el.denseRows = false;
    await el.updateComplete;
    expect(getComputedStyle(cell).paddingBlock).toBe(ordinary);
    expect(el.hasAttribute("narrow")).toBe(tree);
    const parent = el.parentElement!;
    el.style.width = "540px";
    el.denseRows = true;
    await vi.waitFor(() => expect(getComputedStyle(cell).paddingBlock).toBe("2px"));
    el.remove();
    el.style.width = "320px";
    parent.append(el);
    await vi.waitFor(() => expect(getComputedStyle(cell).paddingBlock).toBe("7px"));
  },
);

for (const controls of ["none", "selectable", "row controls"] as const) {
  test(`each column group's heading sits over its own columns, with ${controls}`, async () => {
    await wide();
    const cell = (key: string) => (row: Row) => `${key} ${row.name}`;
    const el = await table({
      columns: [
        { key: "a", label: "A", group: "Kitchen", cell: cell("a") },
        { key: "b", label: "B", group: "Kitchen", cell: cell("b") },
        { key: "c", label: "C", group: "Kitchen", cell: cell("c") },
        { key: "d", label: "D", cell: cell("d") },
        { key: "e", label: "E", group: "Bar", cell: cell("e") },
      ],
      selectable: controls === "selectable",
      rowControls: controls === "row controls" ? (row) => html`<b>${row.id}</b>` : undefined,
    });
    const root = el.shadowRoot!;
    const groups = [...root.querySelectorAll<HTMLElement>('thead th[scope="colgroup"]')];
    expect(groups.map((group) => group.textContent!.trim())).toEqual(["Kitchen", "Bar"]);
    const heading = (label: string) =>
      box(
        [...root.querySelectorAll('thead th[scope="col"]')].find(
          (th) => th.textContent!.trim() === label,
        )!,
      );
    expect(box(groups[0]!).left).toBeCloseTo(heading("A").left, 0);
    expect(box(groups[0]!).right).toBeCloseTo(heading("C").right, 0);
    expect(box(groups[1]!).left).toBeCloseTo(heading("E").left, 0);
    expect(box(groups[1]!).right).toBeCloseTo(heading("E").right, 0);
  });
}

test("only a heading whose filter narrows the rows is named as filtered", async () => {
  const el = await table({ columns: [nameColumn, statusColumn] });
  const root = el.shadowRoot!;
  const named = () =>
    [...root.querySelectorAll('thead th[scope="col"]')].map((th) => th.getAttribute("aria-label"));
  expect(named()).toEqual([null, null]);
  await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
  expect(named()).toEqual([null, "Status: Filtered"]);
});

for (const tree of [false, true]) {
  test(`centred row controls are a row-controls setting: a selectable table without them stays on the baseline, tree ${tree}`, async () => {
    const el = await table({
      selectable: true,
      rowControlsAlign: "center",
      rowParent: tree ? (row) => row.parent : undefined,
    });
    for (const cell of el.shadowRoot!.querySelectorAll("tbody td"))
      expect(getComputedStyle(cell).verticalAlign).toBe("baseline");
  });

  test(`only the actions column shrinks to its menu among the end-pinned columns, tree ${tree}`, async () => {
    await wide();
    const button = (row: Row) => html`<button>Edit ${row.id}</button>`;
    const el = await table({
      columns: [
        nameColumn,
        { key: "notes", label: "Notes", pinned: "end", cell: button },
        { key: "actions", label: "Actions", pinned: "end", cell: button },
        { key: "extra", label: "Extra", pinned: "end", cell: (row) => row.id },
      ],
      rowParent: tree ? (row) => row.parent : undefined,
    });
    const width = (label: string) =>
      box(
        [...el.shadowRoot!.querySelectorAll("thead th")].find(
          (th) => th.textContent!.trim() === label,
        )!,
      ).width;
    const content = box(el.shadowRoot!.querySelector('tbody tr[data-row-key="food"] td button')!);
    // The actions column is as wide as its button and the cell's padding, no wider; the other
    // end-pinned column before the last, holding the same button, takes a share of the spare width.
    expect(width("Actions")).toBeLessThan(content.width + 40);
    expect(width("Notes")).toBeGreaterThan(content.width + 80);
  });
}

const filterRows: Row[] = [
  { id: "1", parent: null, name: "Ada Active", status: "active" },
  { id: "2", parent: null, name: "Bea Inactive", status: "off" },
];

test("row controls the consumer adds while a filter holds the widths take their own width", async () => {
  await wide();
  const el = await table({ rows: filterRows, columns: [nameColumn, statusColumn] });
  const root = el.shadowRoot!;
  await chooseOption(root.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
  el.rowControls = (row) => html`<button>Move ${row.name}</button>`;
  await el.updateComplete;
  const controls = root.querySelector("tbody tr td.select")!;
  const button = controls.querySelector("button")!;
  expect(box(button).right).toBeLessThanOrEqual(box(controls).right);
  expect(box(root.querySelector("table")!).right).toBeLessThanOrEqual(
    box(root.querySelector(".scroll")!).right + 0.5,
  );
});

test("the chooser draws a column that cannot be hidden muted, and one that can in the text colour", async () => {
  const el = await table({
    columns: [
      nameColumn,
      { key: "a", label: "A", cell: (row) => row.id, choosable: "shown" },
      { key: "b", label: "B", cell: (row) => row.id },
      { key: "c", label: "C", cell: (row) => row.id, choosable: "hidden" },
    ],
  });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".columns-trigger")!.click();
  await el.updateComplete;
  const colour = (key: string) =>
    getComputedStyle(root.querySelector(`[data-column-row="${key}"]`)!).color;
  expect(colour("b")).toBe(colour("name"));
  expect(colour("a")).not.toBe(colour("b"));
  expect(colour("c")).toBe(colour("a"));
});

test("an arrow key moves a column while the pinned first column stays fixed", async () => {
  const el = await table({
    columns: [
      { ...nameColumn, rowHeader: true, pinned: "start", choosable: "hidden" },
      { key: "a", label: "A", cell: (row) => row.id, choosable: "shown" },
      { key: "b", label: "B", cell: (row) => row.id, choosable: "shown" },
    ],
  });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".columns-trigger")!.click();
  await el.updateComplete;
  const outside = vi.fn();
  document.addEventListener("keydown", outside);
  onTestFinished(() => document.removeEventListener("keydown", outside));
  const press = new KeyboardEvent("keydown", {
    key: "ArrowDown",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  expect(root.querySelector('button[data-reorder="a"]')!.dispatchEvent(press)).toBe(false);
  await el.updateComplete;
  expect(outside).not.toHaveBeenCalled();
  expect([...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim())).toEqual([
    "Name",
    "B",
    "A",
  ]);
  expect(root.querySelector('[data-reorder="name"]')).toBeNull();
  root.querySelector<HTMLButtonElement>(".columns-trigger")!.click();
  el.closest("[data-wt-theme-root]")!.setAttribute("data-theme", "dark");
  el.style.inlineSize = "180px";
  const scroll = root.querySelector<HTMLElement>(".scroll")!;
  root.querySelector("table")!.style.minInlineSize = "320px";
  const heading = root.querySelector("thead th")!;
  const name = root.querySelector('tbody th[scope="row"]')!;
  const secondHeading = heading.nextElementSibling!;
  const secondStart = box(secondHeading).left;
  const resting = getComputedStyle(name).backgroundColor;
  scroll.scrollLeft = 100;
  expect(scroll.scrollLeft).toBe(100);
  expect(box(heading).left).toBeCloseTo(box(scroll).left + scroll.clientLeft, 0);
  expect(box(name).left).toBeCloseTo(box(heading).left, 0);
  expect(box(secondHeading).left).toBeCloseTo(secondStart - 100, 0);
  await userEvent.hover(name);
  expect(getComputedStyle(name).backgroundColor).toBe(
    getComputedStyle(name.parentElement!).backgroundColor,
  );
  expect(getComputedStyle(name).backgroundColor).not.toBe(resting);
});

test("Tab in the full-screen Filters panel moves on from Clear all and from a filter that is not the last", async () => {
  const width = innerWidth;
  const height = innerHeight;
  await page.viewport(390, 900);
  onTestFinished(() => page.viewport(width, height));
  const el = await table({
    columns: [nameColumn, statusColumn, { ...statusColumn, key: "other" }],
  });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  trigger.click();
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  const panel = root.querySelector<HTMLElement>(".filters-panel")!;
  await vi.waitFor(() => expect(panel.hasAttribute("data-fullscreen")).toBe(true));
  panel.querySelector<HTMLButtonElement>(".filters-clear-all")!.focus();
  await userEvent.keyboard("{Tab}");
  expect(root.activeElement).toBe(panel.querySelector(".filters-close"));
  const [first, second] = panel.querySelectorAll<WtCombobox>("wt-combobox");
  first!.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.focus();
  await userEvent.keyboard("{Tab}");
  expect(root.activeElement).toBe(second);
});

test("puts the Close filters button on its own row if the two filter actions cannot fit", async () => {
  await wide();
  const el = await table({
    columns: [nameColumn, statusColumn],
    filtersClearAllLabel: "Clear all selected table filters",
    filtersCloseLabel: "Close this table's filters",
  });
  const root = el.shadowRoot!;
  root.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
  await el.updateComplete;
  const panel = root.querySelector<HTMLElement>(".filters-panel")!;
  await vi.waitFor(() => expect(panel.hasAttribute("data-side")).toBe(true));
  const clear = panel.querySelector(".filters-clear-all")!.getBoundingClientRect();
  const close = panel.querySelector(".filters-close")!.getBoundingClientRect();
  expect(close.top).toBeGreaterThanOrEqual(clear.bottom);
});

test("Escape in the Filters panel beside the rows closes it, returns focus to Filters and is consumed", async () => {
  await wide();
  const el = await table({ columns: [nameColumn, statusColumn] });
  const root = el.shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger")!;
  const panel = root.querySelector<HTMLElement>(".filters-panel")!;
  await vi.waitFor(() => expect(panel.hasAttribute("data-side")).toBe(true));
  trigger.click();
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  await el.updateComplete;
  expect(panel.hidden).toBe(false);
  const close = panel.querySelector<HTMLButtonElement>(".filters-close")!;
  close.focus();
  const press = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  expect(close.dispatchEvent(press)).toBe(false);
  await el.updateComplete;
  expect(panel.hidden).toBe(true);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(root.activeElement).toBe(trigger);
});

const treeProps = { rowParent: (row: Row) => row.parent };

test("a branch the person closed is drawn open while a search holds it open for a match below", async () => {
  const el = await table(treeProps);
  el.setExpanded("food", false);
  await el.updateComplete;
  el.searchTerm = "eggs";
  await el.updateComplete;
  const food = el.shadowRoot!.querySelector('tr[data-row-key="food"]')!;
  expect(food.getAttribute("aria-expanded")).toBe("true");
  expect(el.shadowRoot!.querySelector('tr[data-row-key="eggs"]')).not.toBeNull();
});

test("a top-level row is never drawn joined to a parent, even when rowJoinsParent says so", async () => {
  const background = async (props: Partial<WtDataTable<Row>>) => {
    const el = await table({ ...treeProps, ...props });
    const cell = (key: string) =>
      getComputedStyle(el.shadowRoot!.querySelector(`tr[data-row-key="${key}"] td`)!)
        .backgroundColor;
    const colours = [cell("food"), cell("eggs")];
    cleanup();
    return colours;
  };
  const [plainRoot, plainChild] = await background({});
  const [joinedRoot, joinedChild] = await background({ rowJoinsParent: () => true });
  expect(joinedRoot).toBe(plainRoot);
  expect(joinedChild).not.toBe(plainChild);
});

test("clicking the empty space of an end-pinned cell opens a tree row", async () => {
  const opened = vi.fn();
  const el = await table({
    ...treeProps,
    columns: [nameColumn, { key: "menu", label: "Menu", pinned: "end", cell: () => "" }],
    rowClick: opened,
  });
  el.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="eggs"] td[data-pinned="end"]',
  )!.click();
  expect(opened).toHaveBeenCalledExactlyOnceWith(rows[1], expect.anything());
  expect(opened.mock.calls[0]![1]).toBe(
    el.shadowRoot!.querySelector('tr[data-row-key="eggs"] .row-activate'),
  );
});

test("clicking an end-pinned cell of a tree row that opens nothing does nothing", async () => {
  const errors: string[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.message);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  onTestFinished(() => window.removeEventListener("error", onError));
  const el = await table({
    ...treeProps,
    columns: [nameColumn, { key: "menu", label: "Menu", pinned: "end", cell: () => "" }],
  });
  el.shadowRoot!.querySelector<HTMLElement>(
    'tr[data-row-key="eggs"] td[data-pinned="end"]',
  )!.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(errors).toEqual([]);
});

test("in a tree row that opens something, a click on a cell opens it unless the column opts out", async () => {
  await wide();
  const opened = vi.fn();
  const el = await table({
    ...treeProps,
    columns: [
      nameColumn,
      { key: "status", label: "Status", cell: (row) => row.status },
      { key: "own", label: "Own", activatesRow: false, cell: (row) => row.id },
    ],
    rowClick: opened,
  });
  const cells = el.shadowRoot!.querySelectorAll('tr[data-row-key="eggs"] td');
  const hit = (cell: Element) => el.shadowRoot!.elementFromPoint(box(cell).x + 2, box(cell).y + 2);
  expect(hit(cells[2]!)).toBe(cells[2]);
  (cells[2] as HTMLElement).click();
  expect(opened).not.toHaveBeenCalled();
  const activator = hit(cells[1]!) as HTMLButtonElement;
  expect(activator.matches(".row-activate")).toBe(true);
  activator.click();
  expect(opened).toHaveBeenCalledExactlyOnceWith(rows[1], expect.anything());
  expect(opened.mock.calls[0]![1]).toBe(activator);
});

test("wrapToFit wraps headings and text at spaces to fit the box, keeps a no-wrap item whole, and scrolls only when even that cannot fit", async () => {
  const words = "one two three four five six seven eight nine ten";
  const columns: DataTableColumn<Row>[] = [
    { key: "name", label: `Name ${words}`, cell: (row) => `${row.name} ${words}` },
    {
      key: "tag",
      label: "Tag",
      cell: () => html`<span data-test="whole" style="white-space: nowrap">kept on one line</span>`,
    },
    { key: "actions", label: "Actions", pinned: "end", cell: () => "Edit" },
  ];
  const measure = async (frameWidth: number, wrapToFit: boolean) => {
    const el = await table({ columns, wrapToFit });
    el.parentElement!.style.inlineSize = `${frameWidth}px`;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = el.shadowRoot!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const heading = root.querySelector<HTMLElement>("thead th")!;
    const whole = root.querySelector<HTMLElement>("[data-test=whole]")!;
    const lines = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    };
    const result = {
      attribute: el.hasAttribute("wrap-to-fit"),
      overflow: scroll.scrollWidth - scroll.clientWidth,
      headingLines: lines(heading),
      wholeLines: lines(whole),
      cellsHoldTheirContent: [...root.querySelectorAll<HTMLElement>("th, td")].every(
        (cell) => cell.scrollWidth <= cell.clientWidth + 1,
      ),
    };
    cleanup();
    return result;
  };

  const plain = await measure(400, false);
  expect(plain).toMatchObject({ attribute: false, headingLines: 1, wholeLines: 1 });
  expect(plain.overflow).toBeGreaterThan(50);

  const fitted = await measure(400, true);
  expect(fitted.attribute).toBe(true);
  expect(fitted.overflow).toBeLessThanOrEqual(1);
  expect(fitted.headingLines).toBeGreaterThan(1);
  expect(fitted).toMatchObject({ wholeLines: 1, cellsHoldTheirContent: true });

  const tooNarrow = await measure(120, true);
  expect(tooNarrow.overflow).toBeGreaterThan(50);
  expect(tooNarrow).toMatchObject({ wholeLines: 1, cellsHoldTheirContent: true });
});

test("a capped table holds grouped, wrapped headings together and reveals rows below both", async () => {
  const el = await table({
    rows: Array.from({ length: 40 }, (_, index) => ({
      id: `r${index}`,
      parent: null,
      name: `Product ${index}`,
      status: "active",
    })),
    columns: [
      { ...nameColumn, group: "Kitchen", label: "Product name used by staff" },
      { ...statusColumn, group: "Kitchen", label: "Availability for ordering" },
    ],
    wrapToFit: true,
  });
  el.style.width = "300px";
  el.style.setProperty("--wt-table-max", "240px");
  const root = el.shadowRoot!;
  const scroll = root.querySelector<HTMLElement>(".scroll")!;
  scroll.scrollTop = scroll.scrollHeight;
  await new Promise(requestAnimationFrame);
  expect(scroll.scrollTop).toBeGreaterThan(0);
  const group = root.querySelector('th[scope="colgroup"]')!.getBoundingClientRect();
  const heading = root.querySelector('th[scope="col"]')!.getBoundingClientRect();
  expect(group.bottom).toBeLessThanOrEqual(heading.top + 0.5);
  await el.revealRow("r0");
  const row = root.querySelector('tr[data-row-key="r0"]')!.getBoundingClientRect();
  expect(row.top).toBeGreaterThanOrEqual(
    root.querySelector('th[scope="col"]')!.getBoundingClientRect().bottom - 0.5,
  );
});

test("cell inline spacing preserves the narrow tree target and leaves other spacing alone", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(390, 844);
  const el = await table({ rowParent: (row) => row.parent, searchable: true });
  await vi.waitFor(() => expect(el.hasAttribute("narrow")).toBe(true));
  const root = el.shadowRoot!;
  const cell = root.querySelector<HTMLElement>('tbody tr[data-row-key="food"] td')!;
  const toggle = cell.querySelector<HTMLElement>(".tree-toggle")!;
  const toolbar = root.querySelector<HTMLElement>(".table-toolbar")!;
  const toolbarGap = getComputedStyle(toolbar).gap;
  expect(getComputedStyle(cell).paddingInlineStart).toBe("12px");
  el.style.setProperty("--wt-space-3", "16px");
  expect(getComputedStyle(cell).paddingInlineStart).toBe("16px");
  el.style.removeProperty("--wt-space-3");
  el.style.setProperty("--wt-table-cell-padding-inline", "var(--wt-space-1)");
  for (const painted of root.querySelectorAll("th, td")) {
    expect(getComputedStyle(painted).paddingInlineStart).toBe("4px");
    expect(getComputedStyle(painted).paddingBlockStart).toBe("12px");
  }
  expect(box(toggle).width).toBe(44);
  expect(box(toggle).height).toBe(44);
  expect(box(toggle).left).toBeGreaterThanOrEqual(box(cell).left);
  expect(getComputedStyle(toggle).marginInlineStart).toBe("-4px");
  expect(getComputedStyle(toolbar).gap).toBe(toolbarGap);
});

test("resolves default cell spacing at a part-local heading override", async () => {
  const el = await table();
  const root = el.shadowRoot!;
  el.style.setProperty("--wt-table-cell-padding-inline", "var(--wt-space-2)");
  for (const cell of root.querySelectorAll("th, td"))
    expect(getComputedStyle(cell).paddingInlineStart).toBe("8px");
  el.style.removeProperty("--wt-table-cell-padding-inline");
  const style = document.createElement("style");
  style.textContent = "wt-data-table::part(table-head) { --wt-space-3: var(--wt-space-1); }";
  document.head.append(style);
  onTestFinished(() => style.remove());
  const heading = root.querySelector("th")!;
  expect(getComputedStyle(heading).paddingBlockStart).toBe("4px");
  expect(getComputedStyle(root.querySelector("td")!).paddingInlineStart).toBe("12px");
  expect(getComputedStyle(heading).paddingInlineStart).toBe("4px");
});

test("a tree row that spans the unpinned columns draws its heading across them and keeps its pinned cells", async () => {
  const offered: string[][] = [];
  const priceColumn: DataTableColumn<Row> = { key: "price", label: "Price", cell: () => "1" };
  const actionsColumn: DataTableColumn<Row> = {
    key: "actions",
    label: "Actions",
    cell: (row) => `edit ${row.id}`,
    pinned: "end",
  };
  const el = await table({
    columns: [nameColumn, statusColumn, priceColumn, actionsColumn],
    rowParent: (row: Row) => row.parent,
    rowSpansUnpinnedColumns: (row: Row, columns: readonly DataTableColumn<Row>[]) => {
      offered.push(columns.map((column) => column.key));
      return row.id === "food";
    },
  });
  const cells = (key: string) =>
    [...el.shadowRoot!.querySelectorAll(`tr[data-row-key="${key}"] td`)].map((td) => [
      td.textContent!.replace(/\s+/g, " ").trim(),
      td.getAttribute("colspan"),
    ]);
  expect(offered[0]).toEqual(["name", "status", "price"]);
  expect(el.isExpanded("food")).toBe(true);
  expect(cells("food")).toEqual([
    ["Food", "3"],
    ["edit food", null],
  ]);
  expect(cells("eggs")).toEqual([
    ["Eggs", null],
    ["off", null],
    ["1", null],
    ["edit eggs", null],
  ]);
  el.rowSpansUnpinnedColumns = (row: Row) => row.id === "eggs";
  await el.updateComplete;
  expect(cells("food")).toEqual([
    ["Food", null],
    ["active", null],
    ["1", null],
    ["edit food", null],
  ]);
  expect(cells("eggs")).toEqual([
    ["Eggs", "3"],
    ["edit eggs", null],
  ]);
});

test("a tree's Select all is unavailable only when its own check leaves no row to pick", async () => {
  const all = (el: WtDataTable<Row>) =>
    el.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-all"]')!;
  const tree = { selectable: true, rowParent: (row: Row) => row.parent };
  const unfiltered = await table({ ...tree, rowSelectAll: (_row, filtered) => !filtered });
  expect(all(unfiltered).disabled).toBe(false);
  unfiltered.rowSelectAll = () => false;
  await unfiltered.updateComplete;
  expect(all(unfiltered).disabled).toBe(true);
  const unchecked = await table({ ...tree, rowSelectable: () => false });
  expect(all(unchecked).disabled).toBe(false);
});

test("a focused control in a tree cell keeps its focus when the columns are reordered", async () => {
  const editColumn: DataTableColumn<Row> = {
    key: "edit",
    label: "Edit",
    cell: (row) => html`<button data-edit=${row.id}>Edit</button>`,
  };
  const el = await table({
    columns: [nameColumn, statusColumn, editColumn],
    rowParent: (row: Row) => row.parent,
  });
  const button = () => el.shadowRoot!.querySelector<HTMLButtonElement>('[data-edit="eggs"]')!;
  const focused = button();
  focused.focus();
  el.columns = [nameColumn, editColumn, statusColumn];
  await el.updateComplete;
  const cells = el.shadowRoot!.querySelectorAll('tr[data-row-key="eggs"] td');
  expect(cells[1]!.contains(focused)).toBe(true);
  expect(button()).toBe(focused);
  expect(el.shadowRoot!.activeElement).toBe(focused);
});

const widthRows: Row[] = [
  { id: "1", parent: null, name: "Ada", status: "active" },
  { id: "2", parent: null, name: "A much longer product name than the rest", status: "off" },
];

function headerWidths(el: WtDataTable<Row>): number[] {
  return [...el.shadowRoot!.querySelectorAll("thead th")].map((cell) => box(cell).width);
}

async function chooseActive(el: WtDataTable<Row>): Promise<void> {
  await chooseOption(el.shadowRoot!.querySelector<WtCombobox>('[data-filter="status"]')!, "active");
  await el.updateComplete;
}

test("columns a layout hides while a filter holds the widths release the held widths", async () => {
  await wide();
  const extra: DataTableColumn<Row> = { key: "extra", label: "Extra", cell: (row) => row.id };
  const columns = [nameColumn, statusColumn, extra];
  const natural = headerWidths(await table({ rows: widthRows.slice(0, 1), columns }));
  const el = await table({ rows: widthRows, columns });
  const before = headerWidths(el);
  expect(natural).not.toEqual(before);
  await chooseActive(el);
  expect(headerWidths(el)).toEqual(before);
  el.layoutHiddenColumns = ["extra"];
  await el.updateComplete;
  expect(headerWidths(el)).toHaveLength(2);
  el.layoutHiddenColumns = undefined;
  await el.updateComplete;
  expect(headerWidths(el)).toEqual(natural);
});

test("widths a filter holds are let go and redrawn when the table's own width changes", async () => {
  await wide();
  const sized = async (rows: Row[], width: string) => {
    const el = await table({ rows, columns: [nameColumn, statusColumn] });
    el.style.display = "block";
    el.style.width = width;
    return el;
  };
  const natural = await sized(widthRows.slice(0, 1), "1000px");
  const el = await sized(widthRows, "900px");
  // Without this wait the case still passes when the redraw after letting the widths go is removed.
  for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
  await el.updateComplete;
  const before = headerWidths(el);
  await chooseActive(el);
  expect(headerWidths(el)).toEqual(before);
  expect(headerWidths(natural)).not.toEqual(before);
  el.style.width = "1000px";
  await vi.waitFor(() => expect(headerWidths(el)).toEqual(headerWidths(natural)));
});

test("opens a flat row through its named link and keeps a button for a row without an address", async () => {
  const open = vi.fn();
  const el = await table({
    rowClick: open,
    rowClickLabel: (row) => `Open ${row.name}`,
    rowHref: (row: Row) => (row.id === "food" ? "/items/food" : null),
  });
  const root = el.shadowRoot!;
  const link = page.getByRole("link", { name: "Open Food" });
  await expect.element(link).toHaveAttribute("href", "/items/food");
  const anchor = link.element() as HTMLAnchorElement;
  expect(anchor.draggable).toBe(true);
  await userEvent.click(link);
  expect(open.mock.calls).toEqual([[rows[0], anchor]]);
  expect(root.activeElement).toBe(anchor);
  await userEvent.keyboard("{Enter}");
  expect(open.mock.calls).toEqual([
    [rows[0], anchor],
    [rows[0], anchor],
  ]);
  await expect.element(page.getByRole("button", { name: "Open Drinks" })).toBeVisible();
});

test("a pinned cell keeps its own controls and offers its row's link in the visible blank space", async () => {
  const open = vi.fn();
  const action = vi.fn();
  const el = await table({
    rowClick: open,
    rowHref: (row: Row) => `/items/${row.id}`,
    rowClickLabel: (row) => `Open ${row.name}`,
    columns: [
      {
        ...nameColumn,
        cell: (row) => html`<span style="display:inline-block;width:185px">${row.name}</span>`,
      },
      {
        key: "other",
        label: "Other",
        cell: () =>
          html`<a href="/another-item" style="display:inline-block;width:250px">Other item</a>`,
      },
      {
        key: "actions",
        label: "Actions",
        pinned: "end",
        cell: () => html`<button @click=${action}>Act</button>`,
      },
    ],
  });
  el.style.width = "240px";
  const root = el.shadowRoot!;
  const row = root.querySelector('tr[data-row-key="food"]')!;
  const primary = page.getByRole("link", { name: "Open Food" }).element();
  const cell = row.querySelector('td[data-pinned="end"]')!;
  const button = cell.querySelector("button")!;
  root.querySelector(".scroll")!.scrollLeft = 80;
  const { left, top } = box(cell);
  const other = box(row.querySelector("a[href='/another-item']")!);
  const x = left + 3;
  const y = other.top + other.height / 2;
  const position = { x: x - left, y: y - top };
  expect(x).toBeGreaterThan(other.left);
  expect(x).toBeLessThan(other.right);
  const hit = root.elementFromPoint(x, y);
  expect(hit).toBeInstanceOf(HTMLAnchorElement);
  expect(hit).not.toBe(primary);
  expect(hit?.getAttribute("href")).toBe("/items/food");
  expect(hit?.getAttribute("tabindex")).toBe("-1");
  expect(hit?.getAttribute("aria-hidden")).toBe("true");
  await userEvent.click(button);
  expect(action).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
  el.addEventListener("auxclick", (event) => event.preventDefault(), { once: true });
  await userEvent.click(cell, { position, button: "middle", force: true });
  expect(root.activeElement).not.toBe(hit);
  expect(open).not.toHaveBeenCalled();
  await userEvent.click(cell, { position, force: true });
  expect(open.mock.calls).toEqual([[rows[0], primary]]);
  expect(root.activeElement).toBe(primary);
});

test.each([false, true])("drag follows the row setting, tree %s", async (tree) => {
  const el = await table({
    rowParent: tree ? (row) => row.parent : undefined,
    rowClick: vi.fn(),
    rowHref: (row) => `/items/${row.id}`,
    rowLinkDraggable: (row) => row.parent === null,
  });
  const link = (id: string) =>
    el.shadowRoot!.querySelector<HTMLAnchorElement>(`tr[data-row-key="${id}"] a.row-activate`)!;
  expect(link("food").draggable).toBe(true);
  expect(link("eggs").draggable).toBe(false);
});

test("a row link drags its address by default and opens once on a slight move", async () => {
  const open = vi.fn();
  const el = await table({
    rowClick: open,
    rowHref: (row: Row) => `/items/${row.id}`,
  });
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>(
    'tr[data-row-key="food"] a.row-activate',
  )!;
  let url: string | undefined;
  link.addEventListener("dragstart", (event) => {
    url = event.dataTransfer?.getData("text/uri-list");
  });
  const move = (distance: number) =>
    userEvent.dragAndDrop(link, link, {
      sourcePosition: { x: 8, y: 12 },
      targetPosition: { x: 8 + distance, y: 12 },
    });
  await move(24);
  expect(url).toBe(new URL("/items/food", location.origin).href);
  expect(open).not.toHaveBeenCalled();
  await move(2);
  expect(open.mock.calls).toEqual([[rows[0], link]]);
});

test("opens a linked row when the pointer moves slightly during a click", async () => {
  const open = vi.fn();
  const el = await table({
    rowClick: open,
    rowLinkDraggable: false,
    rowHref: (row: Row) => `/items/${row.id}`,
  });
  const anchor = el.shadowRoot!.querySelector('tr[data-row-key="food"] a.row-activate')!;
  await userEvent.dragAndDrop(anchor, anchor, {
    sourcePosition: { x: 8, y: 12 },
    targetPosition: { x: 20, y: 12 },
  });
  expect(open.mock.calls).toEqual([[rows[0], anchor]]);
});

test("tree child links open after slight movement in the row and its pinned space", async () => {
  const open = vi.fn();
  const el = await table({
    ...treeProps,
    columns: [nameColumn, { key: "menu", label: "Menu", pinned: "end", cell: () => "" }],
    rowActivation: (row) => (row.parent ? "click" : "toggle"),
    rowClick: open,
    rowClickLabel: (row) => `Open ${row.name}`,
    rowHref: (row) => `/items/${row.id}`,
    rowLinkDraggable: false,
  });
  const root = el.shadowRoot!;
  const branch = root.querySelector('tr[data-row-key="food"] .row-activate')!;
  expect(branch).toBeInstanceOf(HTMLButtonElement);
  await userEvent.click(branch);
  expect(root.querySelector('tr[data-row-key="eggs"]')).toBeNull();
  await userEvent.click(branch);
  expect(open).not.toHaveBeenCalled();
  const child = root.querySelector('tr[data-row-key="eggs"]')!;
  const link = page.getByRole("link", { name: "Open Eggs" });
  await expect.element(link).toHaveAttribute("href", "/items/eggs");
  const anchor = link.element();
  const pinned = child.querySelector('td[data-pinned="end"] a')!;
  expect(pinned.getAttribute("href")).toBe("/items/eggs");
  for (const surface of [anchor, pinned]) {
    const { width, height } = surface.getBoundingClientRect();
    await userEvent.dragAndDrop(surface, surface, {
      sourcePosition: { x: 4, y: height / 2 },
      targetPosition: { x: Math.min(width - 1, 16), y: height / 2 },
    });
  }
  expect(open.mock.calls).toEqual([
    [rows[1], anchor],
    [rows[1], anchor],
  ]);
  expect(root.activeElement).toBe(anchor);
  await userEvent.click(branch);
  expect(root.querySelector('tr[data-row-key="eggs"]')).toBeNull();
});

test("totals show under a flat list and a tree report, never under a plain tree or one repeating its headings", async () => {
  const totalsRows = [{ label: "Total", cells: { status: "3" } }];
  const columns = [nameColumn, statusColumn];
  const tree = { rowParent: (row: Row) => row.parent };
  const flat = await table({ columns, totalsRows });
  expect(flat.shadowRoot!.querySelector("tfoot th")?.textContent?.trim()).toBe("Total");
  const report = await table({ columns, totalsRows, report: true, ...tree });
  expect(report.shadowRoot!.querySelector("tfoot th")?.textContent?.trim()).toBe("Total");
  const plainTree = await table({ columns, totalsRows, ...tree });
  expect(plainTree.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(3);
  expect(plainTree.shadowRoot!.querySelector("tfoot")).toBeNull();
  const repeating = await table({
    columns,
    totalsRows,
    report: true,
    rowRepeatsHeadings: () => true,
    ...tree,
  });
  expect(repeating.shadowRoot!.querySelector("tbody tr")).not.toBeNull();
  expect(repeating.shadowRoot!.querySelector("tfoot")).toBeNull();
});

test("a totals list whose search matches nothing says so instead of drawing the totals alone", async () => {
  const el = await table({
    columns: [nameColumn, statusColumn],
    totalsRows: [{ label: "Total", cells: { status: "3" } }],
    noMatchesMessage: "Nothing matches",
    searchTerm: "zzz",
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("table")).toBeNull();
  expect(root.textContent).toContain("Nothing matches");
});

test("a searchable list that is loading or failed shows its message beside the toolbar", async () => {
  const loading = await table({ searchable: true, loading: true, loadingMessage: "Loading menu" });
  expect(loading.shadowRoot!.textContent).toContain("Loading menu");
  expect(loading.shadowRoot!.querySelector(".table-search")).not.toBeNull();
  const failed = await table({ searchable: true, errorMessage: "Could not load the menu" });
  expect(failed.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(
    "Could not load the menu",
  );
  expect(failed.shadowRoot!.querySelector(".table-search")).not.toBeNull();
  const ready = await table({ searchable: true });
  expect(ready.shadowRoot!.querySelector(".table-search")).not.toBeNull();
});

test("a table whose first column stays put fades its far edge only while columns lie beyond it", async () => {
  const el = await table({
    columns: [
      { ...nameColumn, rowHeader: true, pinned: "start" },
      { key: "a", label: "A", cell: (row) => row.id },
      { key: "b", label: "B", cell: (row) => row.id },
    ],
  });
  const root = el.shadowRoot!;
  const scroll = root.querySelector<HTMLElement>(".scroll")!;
  const faded = () => getComputedStyle(scroll).maskImage !== "none";
  const pinnedCells = [root.querySelector("thead th")!, root.querySelector("tbody th")!];
  const dividers = () =>
    pinnedCells.map((cell) => getComputedStyle(cell, "::before").borderInlineEndWidth);
  el.style.inlineSize = "600px";
  await vi.waitFor(() => expect(scroll.clientWidth).toBeGreaterThan(500));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(scroll.scrollWidth).toBe(scroll.clientWidth);
  expect(faded()).toBe(false);
  expect(dividers()).toEqual(["0px", "0px"]);
  root.querySelector("table")!.style.minInlineSize = "1000px";
  await vi.waitFor(() => expect(faded()).toBe(true));
  expect(dividers()).toEqual(["1px", "1px"]);
  const scrolled = (left: number) => {
    const done = new Promise((resolve) =>
      scroll.addEventListener("scroll", resolve, { once: true }),
    );
    scroll.scrollLeft = left;
    return done;
  };
  await scrolled(scroll.scrollWidth - scroll.clientWidth);
  expect(faded()).toBe(false);
  expect(dividers()).toEqual(["1px", "1px"]);
  root.querySelector("table")!.style.minInlineSize = "1400px";
  await vi.waitFor(() => expect(faded()).toBe(true));
  await scrolled(scroll.scrollWidth - scroll.clientWidth);
  expect(faded()).toBe(false);
  await scrolled(scroll.scrollWidth - scroll.clientWidth - 1);
  expect(faded()).toBe(true);
  root.querySelector("table")!.style.removeProperty("min-inline-size");
  await vi.waitFor(() => expect(dividers()).toEqual(["0px", "0px"]));
});

async function tableWithRefusal(rows: number, width: number) {
  const table =
    (await mount(`<wt-data-table><div slot="row-refusal" style="position:sticky;inset-block-start:0;z-index:4">
    <wt-banner variant="floating-dismissible" tone="error" close-label="Close" message="This category and its subcategories cannot be chosen as its parent category."></wt-banner>
    </div></wt-data-table>`)) as WtDataTable<string>;
  host.style.width = width + "px";
  table.denseRows = true;
  table.columns = [{ key: "name", label: "Name", cell: (name) => name }];
  table.rows = Array.from({ length: rows }, (_, index) => "Row " + index);
  table.rowKey = (name) => name;
  await table.updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  return table.querySelector("wt-banner")!;
}

test.each([390, 1440])(
  "the whole refusal is visible beside a one-row list (%d px)",
  async (width) => {
    const previous = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(width, 844);
      const panel = await tableWithRefusal(1, width);
      const close = panel.shadowRoot!.querySelector("wt-icon-button")!;
      const box = close.getBoundingClientRect();
      expect(panel.shadowRoot!.elementFromPoint(box.x + box.width / 2, box.bottom - 2)).toBe(close);
    } finally {
      await page.viewport(...previous);
    }
  },
);

test("a refusal stays below repeated headings when the first group grows taller", async () => {
  const panel = await tableWithRefusal(1, 390);
  const table = panel.closest("wt-data-table") as WtDataTable<Row>;
  table.columns = [
    {
      key: "name",
      label: "Name",
      cell: (row) =>
        html`<span style="display:block;max-inline-size:12rem;white-space:normal"
          >${row.name}</span
        >`,
    },
  ];
  table.rowKey = (row) => row.id;
  table.rowParent = (row) => row.parent;
  table.rowRepeatsHeadings = (row) => row.id === "food";
  table.rows = rows;
  await table.updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  const headings = table.shadowRoot!.querySelector("tr[data-repeated-headings]")!;
  const bottom = () => headings.getBoundingClientRect().bottom;
  const top = () => panel.getBoundingClientRect().top;
  await expect.poll(top).toBeGreaterThanOrEqual(bottom() - 0.5);

  const originalBottom = bottom();
  const department = table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="food"] td')!;
  department.style.paddingBlockEnd = "80px";
  expect(bottom()).toBeGreaterThan(originalBottom);
  await expect.poll(top).toBeGreaterThanOrEqual(bottom() - 0.5);
});

test("phone summaries retain accessible repeated headings and place a refusal below the group", async () => {
  const panel = await tableWithRefusal(1, 390);
  const el = panel.closest("wt-data-table") as WtDataTable<Row>;
  el.columns = [nameColumn];
  el.rowKey = (row) => row.id;
  el.rowParent = (row) => row.parent;
  el.rowRepeatsHeadings = (row) => row.id === "food";
  el.phoneRow = (row) => ({ title: row.name });
  el.rows = rows;
  await expect.poll(() => el.hasAttribute("phone-rows")).toBe(true);
  const root = el.shadowRoot!;
  const heading = root.querySelector("tr[data-repeated-headings]")!;
  await expect.element(page.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
  expect(box(heading).height).toBeLessThanOrEqual(1);
  const group = root.querySelector('tr[data-row-key="food"]')!;
  await expect.poll(() => Math.abs(box(panel).top - box(group).bottom)).toBeLessThanOrEqual(1);
});

test.each([390, 1440])(
  "a refusal stands 4 px under the headings, and at the top of a list without them (%d px)",
  async (width) => {
    const previous = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(width, 844);
      const panel = await tableWithRefusal(3, width);
      const table = panel.closest("wt-data-table") as WtDataTable<string>;
      const root = table.shadowRoot!;
      const top = () => panel.shadowRoot!.querySelector("[part=bar]")!.getBoundingClientRect().top;
      await expect
        .poll(() => top() - root.querySelector("thead")!.getBoundingClientRect().bottom)
        .toBeCloseTo(4, 1);

      table.rows = [];
      await table.updateComplete;
      expect(root.querySelector("thead")).toBeNull();
      await expect
        .poll(() => top() - root.querySelector(".table-rows")!.getBoundingClientRect().top)
        .toBeCloseTo(0, 1);
    } finally {
      await page.viewport(...previous);
    }
  },
);

test("on a phone, a refusal stands 4 px under the count line of a tree's one top row, and at the top of a list with several", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const panel = await tableWithRefusal(1, 390);
    const table = panel.closest("wt-data-table") as WtDataTable<Row>;
    const root = table.shadowRoot!;
    table.rowKey = (row) => row.id;
    table.rowParent = (row) => row.parent;
    table.phoneRow = (row) => ({
      title: row.name,
      disclosure: row.parent === null ? { label: "1 category, 2 products" } : undefined,
    });
    table.rows = [
      { id: "all", parent: null, name: "All products", status: "active" },
      ...rows.map((row) => ({ ...row, parent: row.parent ?? "all" })),
    ];
    await table.updateComplete;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    expect(table.hasAttribute("phone-rows")).toBe(true);
    const top = () => panel.shadowRoot!.querySelector("[part=bar]")!.getBoundingClientRect().top;
    const countLine = (key: string) =>
      root
        .querySelector(`tr[data-row-key="${key}"] [part="phone-row-disclosure"]`)!
        .getBoundingClientRect().bottom;
    await expect.poll(() => top() - countLine("all")).toBeCloseTo(4, 1);

    table.rows = rows;
    await table.updateComplete;
    await expect.poll(() => top() - countLine("food")).toBeLessThan(0);
  } finally {
    await page.viewport(...previous);
  }
});

test("on a phone, a refusal under a tree's count line is at least 54 px tall and covers the first child row's text", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const panel = await tableWithRefusal(1, 390);
    panel.setAttribute("message", "Request unsuccessful, please try again.");
    const table = panel.closest("wt-data-table") as WtDataTable<Row>;
    table.rowKey = (row) => row.id;
    table.rowParent = (row) => row.parent;
    table.phoneRow = (row) => ({
      title: row.name,
      disclosure: { label: row.parent === null ? "1 category, 2 products" : "0 products" },
    });
    table.rows = [
      { id: "all", parent: null, name: "All products", status: "active" },
      { id: "food", parent: "all", name: "Food", status: "active" },
      { id: "drinks", parent: "all", name: "Drinks", status: "active" },
    ];
    await table.updateComplete;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const box = () => panel.shadowRoot!.querySelector("[part=bar]")!.getBoundingClientRect();
    const textBottom = (words: string) => {
      const walker = document.createTreeWalker(
        table.shadowRoot!.querySelector('tr[data-row-key="food"]')!,
        NodeFilter.SHOW_TEXT,
      );
      while (walker.nextNode()) {
        if (walker.currentNode.textContent!.trim() !== words) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        return range.getBoundingClientRect().bottom;
      }
      throw new Error(`no "${words}" in the first child row`);
    };
    await expect.poll(() => box().height).toBeGreaterThanOrEqual(54);
    expect(box().bottom).toBeGreaterThan(textBottom("Food"));
    expect(box().bottom).toBeGreaterThan(textBottom("0 products"));
  } finally {
    await page.viewport(...previous);
  }
});

test("a refusal remains visible when the pane surrounding an uncapped table scrolls", async () => {
  const panel = await tableWithRefusal(35, 390);
  host.style.height = "340px";
  host.style.overflowY = "auto";
  host.scrollTop = 500;
  await new Promise(requestAnimationFrame);
  expect(host.scrollTop).toBeGreaterThan(0);
  expect(panel.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    host.getBoundingClientRect().top - 0.5,
  );
});
