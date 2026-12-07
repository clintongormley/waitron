import { html } from "lit";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, commands, page, userEvent } from "vitest/browser";
import { chooseOption, chooseOptions, cleanup, host, tableSearchInput } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { setHelpMode } from "../help-mode.js";
import type { WtHelpTooltip } from "./wt-help-tooltip.js";
import type { WtCombobox } from "./wt-combobox.js";
import "./wt-switch.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";
import "./wt-button.js";
import "./wt-data-table.js";
import "./wt-input.js";

// axe does not measure the placeholder against the search field's fill.
function contrastRatio(a: string, b: string): number {
  const luminance = (rgb: string) => {
    expect(rgb).toMatch(/^rgb\(/);
    const channels = rgb.match(/\d+(?:\.\d+)?/g)!.map((channel) => Number(channel) / 255);
    const [red, green, blue] = channels.map((v) =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

afterEach(cleanup);
afterEach(() => setHelpMode(false));

describe.each(["light", "dark"] as const)("report totals a11y (%s)", (theme) => {
  test.each([true, false])("named report with detail %s", async (hasDetail) => {
    const el = (await mountThemed(
      '<wt-data-table report aria-label="Tender"></wt-data-table>',
      theme,
    )) as WtDataTable<string>;
    el.columns = [
      { key: "till", label: "Till", rowHeader: true, cell: (row) => row, sortValue: (row) => row },
      { key: "amount", label: "Amount", numeric: true, cell: () => "€4.00" },
    ];
    el.rows = hasDetail ? ["Bar"] : [];
    el.totalsRows = [{ label: "Total", cells: { amount: hasDetail ? "€4.00" : "€0.00" } }];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("table")?.getAttribute("aria-label")).toBe("Tender");
    expect(el.shadowRoot!.querySelector("tfoot th")?.textContent?.trim()).toBe("Total");
    await expectNoA11yViolations(host);
  });
});

test.each(["light", "dark"] as const)(
  "tree report keeps its name and total roles (%s)",
  async (theme) => {
    const el = (await mountThemed(
      '<wt-data-table report aria-label="Sales"></wt-data-table>',
      theme,
    )) as WtDataTable<string>;
    el.columns = [
      { key: "name", label: "Name", rowHeader: true, cell: (row) => row },
      { key: "amount", label: "Amount", numeric: true, cell: () => "4" },
    ];
    el.rows = ["Drinks", "Wine"];
    el.rowKey = (row) => row;
    el.rowParent = (row) => (row === "Wine" ? "Drinks" : null);
    el.rowCollapsible = () => false;
    el.totalsRows = [{ label: "Total", cells: { amount: "8" } }];
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("[role=treegrid]")?.getAttribute("aria-label")).toBe("Sales");
    expect(
      root.querySelector("tfoot[role=rowgroup] tr[role=row] [role=rowheader]")?.textContent?.trim(),
    ).toBe("Total");
    expect(root.querySelector("tfoot [role=gridcell]")?.textContent?.trim()).toBe("8");
    await expectNoA11yViolations(host);
  },
);

describe.each(["light", "dark"] as const)("server-paged table a11y (%s)", (theme) => {
  test.each(["page", "loading", "empty", "error", "read error", "dates", "tags"])(
    "%s",
    async (state) => {
      const el = (await mountThemed(
        '<wt-data-table aria-label="Transactions"></wt-data-table>',
        theme,
      )) as WtDataTable<{ id: string; name: string }>;
      el.columns = [
        { key: "name", label: "Invoice", cell: (row) => row.name, searchValue: (row) => row.name },
      ];
      el.rows = state === "empty" ? [] : [{ id: "sale-1", name: "T1/51" }];
      el.rowKey = (row) => row.id;
      el.serverPaging = { page: 1, pageSize: 50, total: 101 };
      el.searchable = true;
      el.loading = state === "loading";
      el.errorMessage = state === "error" ? "The read failed" : "";
      if (state === "read error") el.readError = { message: "Read failed", retry: vi.fn() };
      if (state === "dates") {
        el.externalFilterTags = [
          { key: "from", label: "From", choice: "1 March", remove: vi.fn() },
          { key: "to", label: "To", choice: "31 March", remove: vi.fn() },
        ];
        el.style.width = "390px";
        const dates = document.createElement("div");
        dates.slot = "filters-start";
        dates.innerHTML =
          '<wt-input name="from" label="From" type="date"></wt-input><wt-input name="to" label="To" type="date"></wt-input>';
        el.appendChild(dates);
      }
      if (state === "tags") {
        el.columns = [
          ...el.columns,
          ...["status", "type"].map((key) => ({
            key,
            label: key === "status" ? "Status" : "Type",
            cell: () => key,
            filter: {
              label: key === "status" ? "Status" : "Type",
              allLabel: "All",
              initial: "current",
              value: () => "current",
              options: [{ value: "current", label: "Current" }],
            },
          })),
        ];
        el.style.width = "390px";
      }
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector(".table-search")).not.toBeNull();
      expect(Boolean(el.shadowRoot!.querySelector("[data-next-page]"))).toBe(
        !["loading", "error", "read error"].includes(state),
      );
      if (state === "read error") {
        const alert = el.shadowRoot!.querySelector('[role="alert"]');
        expect(alert?.textContent?.trim()).toBe("Read failed");
        expect(alert?.querySelector("wt-button")).toBeNull();
        expect(page.getByRole("button", { name: "Try again" }).elements()).toHaveLength(1);
      }
      if (state === "dates") {
        expect(page.getByRole("button", { name: "Remove From: 1 March" }).elements()).toHaveLength(
          1,
        );
        expect(page.getByRole("button", { name: "Remove To: 31 March" }).elements()).toHaveLength(
          1,
        );
        expect(
          page.getByRole("button", { name: "Clear all", exact: true }).elements(),
        ).toHaveLength(1);
        await expectNoA11yViolations(host);
        await userEvent.click(
          page.elementLocator(el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!),
        );
        expect(
          el.shadowRoot!.querySelector(".filters-trigger")!.getAttribute("aria-expanded"),
        ).toBe("true");
        expect(
          el
            .querySelector('wt-input[name="from"]')!
            .shadowRoot!.querySelector('input[type="date"]'),
        ).not.toBeNull();
      }
      if (state === "tags") {
        expect(
          page.getByRole("button", { name: "Remove Status: Current" }).elements(),
        ).toHaveLength(1);
        expect(page.getByRole("button", { name: "Remove Type: Current" }).elements()).toHaveLength(
          1,
        );
        expect(
          page.getByRole("button", { name: "Clear all", exact: true }).elements(),
        ).toHaveLength(1);
        await expectNoA11yViolations(host);
        await userEvent.click(
          page.elementLocator(el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!),
        );
        expect(
          el.shadowRoot!.querySelector(".filters-trigger")!.getAttribute("aria-expanded"),
        ).toBe("true");
        expect(el.shadowRoot!.querySelector('[data-filter="status"]')).not.toBeNull();
      }
      await expectNoA11yViolations(host);
    },
  );
});

test.each(["light", "dark"] as const)(
  "repeated treegrid headings are exposed in order (%s)",
  async (theme) => {
    type GroupedRow = { name: string; parent: string | null };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Service"></wt-data-table>',
      theme,
    )) as WtDataTable<GroupedRow>;
    el.columns = [
      { key: "name", label: "Period", cell: (row) => row.name },
      { key: "hours", label: "Hours", cell: (row) => (row.parent ? "12:00–15:00" : "") },
    ];
    el.rows = [
      { name: "Restaurant", parent: null },
      { name: "Lunch", parent: "Restaurant" },
      { name: "Deli", parent: null },
      { name: "Open", parent: "Deli" },
    ];
    el.rowKey = (row) => row.name;
    el.rowParent = (row) => row.parent;
    el.rowCollapsible = () => false;
    el.rowSpansUnpinnedColumns = (row) => row.parent === null;
    el.rowRepeatsHeadings = (row) => row.parent === null;
    await el.updateComplete;
    await expectNoA11yViolations(host);

    const session = cdp();
    const frames = (await session.send("Page.getFrameTree" as never)) as {
      frameTree: { childFrames: { frame: { id: string } }[] };
    };
    const { nodes } = (await session.send(
      "Accessibility.getFullAXTree" as never,
      { frameId: frames.frameTree.childFrames[0]!.frame.id } as never,
    )) as {
      nodes: {
        nodeId: string;
        childIds?: string[];
        role?: { value: string };
        name?: { value: string };
        properties?: { name: string; value: { value: unknown } }[];
      }[];
    };
    expect(nodes.filter((node) => node.role?.value === "treegrid")).toHaveLength(1);
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const rows = nodes.filter((node) => node.role?.value === "row");
    expect(
      rows.map((row) =>
        row.childIds?.map((id) => {
          const cell = byId.get(id);
          return [cell?.role?.value, cell?.name?.value];
        }),
      ),
    ).toEqual([
      [["gridcell", "Restaurant"]],
      [
        ["columnheader", "Period"],
        ["columnheader", "Hours"],
      ],
      [
        ["gridcell", "Lunch"],
        ["gridcell", "12:00–15:00"],
      ],
      [["gridcell", "Deli"]],
      [
        ["columnheader", "Period"],
        ["columnheader", "Hours"],
      ],
      [
        ["gridcell", "Open"],
        ["gridcell", "12:00–15:00"],
      ],
    ]);
    expect(
      rows.map((row) => row.properties?.find((property) => property.name === "level")?.value.value),
    ).toEqual([1, undefined, 2, 1, undefined, 2]);
  },
);

type Row = { id: string; name: string; status: string };

describe.each(["light", "dark"] as const)("wt-data-table a11y (%s theme)", (theme) => {
  test.each(["roots", "opened", "empty"])("A461 flat tree search %s", async (state) => {
    type SearchRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Products"></wt-data-table>',
      theme,
    )) as WtDataTable<SearchRow>;
    el.rows = [
      { id: "drinks", parent: null, name: "Drinks" },
      { id: "coffee", parent: "drinks", name: "Coffee" },
      { id: "iced", parent: "coffee", name: "Iced coffee" },
      { id: "ice", parent: "coffee", name: "Add ice" },
    ];
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, searchValue: (row) => row.name },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    el.rowToggleLabel = (row, expanded) => `${expanded ? "Collapse" : "Expand"} ${row.name}`;
    el.flatTreeSearch = true;
    el.searchable = true;
    el.searchLabel = "Search products";
    el.initiallyCollapsed = true;
    await el.updateComplete;
    const search = tableSearchInput(el.shadowRoot!);
    search.value = state === "empty" ? "&" : "coffee";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await el.updateComplete;
    if (state === "opened") {
      el.setExpanded("coffee", true);
      await el.updateComplete;
    }
    expect(el.shownKeys()).toEqual(
      state === "empty"
        ? []
        : state === "opened"
          ? ["coffee", "iced", "ice", "iced"]
          : ["coffee", "iced"],
    );
    await expectNoA11yViolations(host);
  });

  test.each([false, true])("leading row controls with selection %s", async (selectable) => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.rowControls = (row) => html`<button>Move ${row.name}</button>`;
    el.rowControlsLabel = "Move row";
    el.rowControlsAlign = "center";
    el.selectable = selectable;
    el.selectionLabel = (row) => `Select ${row.name}`;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test.each(["gripless", "grips", "controls-only"])("A462 selection controls %s", async (state) => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Products"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.rows = [
      { id: "a", name: "Ada", status: "Active" },
      { id: "b", name: "A long product name", status: "Inactive" },
    ];
    el.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
    el.rowKey = (row) => row.id;
    el.selectable = state !== "controls-only";
    el.rowSelectable = (row) => row.id === "a";
    el.selectionLabel = (row) => `Select ${row.name}`;
    el.rowControlsLabel = "Move row";
    el.rowControlsAlign = "center";
    if (state !== "gripless")
      el.rowControls = (row) => html`<button aria-label=${`Move ${row.name}`}>↕</button>`;
    await el.updateComplete;
    await expectNoA11yViolations(host);
    if (el.selectable) {
      el.selected = ["a"];
      await el.updateComplete;
      await expectNoA11yViolations(host);
    }
  });

  test("search field while focused", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.searchable = true;
    el.searchLabel = "Search users";
    await el.updateComplete;
    const search = tableSearchInput(el.shadowRoot!);
    search.focus();
    expect(search.matches(":focus-visible")).toBe(true);
    const frame = (search.getRootNode() as ShadowRoot).querySelector('[part="field"]')!;
    const style = getComputedStyle(frame);
    const placeholder = getComputedStyle(search, "::placeholder");
    expect
      .soft(contrastRatio(placeholder.color, style.backgroundColor))
      .toBeGreaterThanOrEqual(4.5);
    expect.soft(placeholder.opacity).toBe("1");
    expect.soft(style.borderStyle).toBe("solid");
    expect.soft(style.borderWidth).toBe("2px");
    await expectNoA11yViolations(host);
  });

  test("sortable rows with an action", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      { key: "status", label: "Status", cell: (row) => row.status },
      {
        key: "action",
        label: "Actions",
        cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("an empty table with the Add button its screen put in the empty-action slot", async () => {
    const el = (await mountThemed(
      `<wt-data-table aria-label="Users"
        ><wt-button slot="empty-action">Add user</wt-button></wt-data-table
      >`,
      theme,
    )) as WtDataTable<Row>;
    el.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
    el.rows = [];
    el.emptyMessage = "No users yet.";
    await el.updateComplete;
    expect(el.querySelector("wt-button")!.assignedSlot).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  test("clickable rows with a stretched row activator", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      { key: "status", label: "Status", cell: (row) => row.status },
      {
        key: "action",
        label: "Actions",
        cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.rowClick = (row) => void row.id;
    el.rowClickLabel = (row) => `Open ${row.name}`;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("clickable rows beside a row whose rowActivation is 'none'", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name },
      { key: "status", label: "Status", cell: (row) => row.status },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [
      { id: "1", name: "Ada", status: "Active" },
      { id: "2", name: "Bea", status: "Removed" },
    ];
    el.rowKey = (row) => row.id;
    el.rowClick = (row) => void row.id;
    el.rowClickLabel = (row) => `Open ${row.name}`;
    el.rowActivation = (row) => (row.status === "Active" ? "click" : "none");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll(".row-activate")).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  test.each([false, true])("selectable rows with mixed select-all, dense %s", async (denseRows) => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      { key: "status", label: "Status", cell: (row) => row.status },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [
      { id: "1", name: "Ada", status: "Active" },
      { id: "2", name: "Bea", status: "Inactive" },
    ];
    el.rowKey = (row) => row.id;
    el.denseRows = denseRows;
    el.selectable = true;
    el.selected = ["1"];
    el.selectionLabel = (row) => `Select ${row.name}`;
    el.selectAllLabel = "Select all products";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("unselectable rows preserve the selection column without a checkbox", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      { key: "status", label: "Status", cell: (row) => row.status },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [
      { id: "1", name: "Ada", status: "Active" },
      { id: "2", name: "Bea", status: "Inactive" },
    ];
    el.rowKey = (row) => row.id;
    el.selectable = true;
    el.rowSelectable = (row) => row.id !== "2";
    el.selected = ["1"];
    el.selectionLabel = (row) => `Select ${row.name}`;
    el.selectAllLabel = "Select all products";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("tree mode with a collapsed branch", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Categories"></wt-data-table>',
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "food", parent: null, name: "Food" },
      { id: "break", parent: "food", name: "Breakfast" },
      { id: "eggs", parent: "break", name: "Eggs" },
      { id: "drinks", parent: null, name: "Drinks" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>(
      'tbody tr[data-row-key="break"] button.tree-toggle',
    )!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("a phone-width tree with a toggle focused from the keyboard", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Categories"></wt-data-table>',
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "food", parent: null, name: "Food" },
      { id: "break", parent: "food", name: "Breakfast" },
      { id: "eggs", parent: "break", name: "Eggs" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    el.style.width = "360px";
    await el.updateComplete;
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(el.hasAttribute("narrow")).toBe(true);
    const toggle = el.shadowRoot!.querySelector<HTMLButtonElement>(
      'tbody tr[data-row-key="food"] button.tree-toggle',
    )!;
    toggle.focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await userEvent.keyboard("{Tab}");
    expect(toggle.matches(":focus-visible")).toBe(true);
    await expectNoA11yViolations(host);
  });

  test("a tree with a leaf row focused by the arrow keys", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Categories"></wt-data-table>',
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "food", parent: null, name: "Food" },
      { id: "eggs", parent: "food", name: "Eggs" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>("button.tree-toggle")!.focus();
    await userEvent.keyboard("{ArrowDown}");
    const leaf = el.shadowRoot!.querySelector<HTMLElement>('tbody tr[data-row-key="eggs"]')!;
    expect(el.shadowRoot!.activeElement).toBe(leaf);
    expect(leaf.matches(":focus-visible")).toBe(true);
    // Chromium's own focus outline is "auto"; the table's token ring is solid and drawn inside the row.
    expect(getComputedStyle(leaf).outlineStyle).toBe("solid");
    expect(getComputedStyle(leaf).outlineOffset).toBe(
      `-${getComputedStyle(el).getPropertyValue("--wt-focus-offset").trim()}`,
    );
    await expectNoA11yViolations(host);
  });

  test("tree mode with an always-open top branch", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Categories"></wt-data-table>',
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "all", parent: null, name: "All products" },
      { id: "food", parent: "all", name: "Food" },
      { id: "eggs", parent: "food", name: "Eggs" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    el.rowCollapsible = (row) => row.id !== "all";
    el.initiallyCollapsed = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("tree mode with rows that toggle from the row and rows that open", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Categories"></wt-data-table>',
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "food", parent: null, name: "Food" },
      { id: "break", parent: "food", name: "Breakfast" },
      { id: "eggs", parent: "break", name: "Eggs" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    el.rowActivation = (row) => (row.id === "eggs" ? "click" : "toggle");
    el.rowClick = (row) => void row.id;
    el.rowClickLabel = (row) => `Open ${row.name}`;
    el.rowToggleLabel = (row, expanded) => `${expanded ? "Close" : "Open"} ${row.name}`;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("tree mode with an opened branch whose children join it on the band", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      '<wt-data-table aria-label="Products"></wt-data-table>',
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      {
        key: "actions",
        label: "Actions",
        pinned: "end",
        cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "bun", parent: null, name: "Bun" },
      { id: "small", parent: "bun", name: "Small" },
      { id: "large", parent: "bun", name: "Large" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    el.rowJoinsParent = (row) => row.parent !== null;
    el.rowClick = (row) => void row.id;
    el.rowClickLabel = (row) => `Open ${row.name}`;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('tr[data-row-key="small"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('tr[data-row-key="small"]')!.matches(".joined")).toBe(true);
    await expectNoA11yViolations(host);
  });

  test("toolbar with a search box and a filter dropdown", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<{ id: string; name: string; status: string }>;
    el.columns = [
      { key: "name", label: "Name", cell: (r) => r.name, searchValue: (r) => r.name },
      {
        key: "status",
        label: "Status",
        cell: (r) => r.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (r) => r.status,
          options: [{ value: "a", label: "Active" }],
        },
      },
    ];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.searchable = true;
    el.searchLabel = "Search users";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("a phone-width searchable table with search and Customise on its final line", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users" style="width: 390px"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name },
      {
        choosable: "shown",
        key: "status",
        label: "Status",
        cell: (row) => row.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (row) => row.status,
          options: [{ value: "Active", label: "Active" }],
        },
      },
      { key: "id", label: "ID", cell: (row) => row.id },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.searchable = true;
    el.searchLabel = "Search users";
    await el.updateComplete;
    await vi.waitFor(() => expect(el.hasAttribute("stacked-search")).toBe(true));
    const search = tableSearchInput(el.shadowRoot!).getBoundingClientRect();
    const chooser = el
      .shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!
      .getBoundingClientRect();
    expect(search.right).toBeLessThan(chooser.left);
    expect(chooser.top).toBeLessThan(search.bottom);
    await userEvent.keyboard("{Tab}");
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!;
    trigger.focus();
    expect(getComputedStyle(trigger.querySelector(".icon-tooltip")!).display).toBe("block");
    await expectNoA11yViolations(host);
  });

  test("an open full-screen Filters panel with a chosen filter", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users" style="width: 500px"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name },
      {
        key: "status",
        label: "Status",
        cell: (row) => row.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (row) => row.status,
          options: [{ value: "Active", label: "Active" }],
          initial: "Active",
        },
      },
    ];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    await vi.waitFor(() => expect(panel.matches(":popover-open")).toBe(true));
    expect(panel.hasAttribute("data-fullscreen")).toBe(true);
    await expectNoA11yViolations(host);
  });

  test("toolbar with an active filter and a search that matches nothing", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (r) => r.name, searchValue: (r) => r.name },
      {
        key: "status",
        label: "Status",
        cell: (r) => r.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (r) => r.status,
          options: [
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ],
        },
      },
    ];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.searchable = true;
    el.searchLabel = "Search users";
    el.noMatchesMessage = "No users match";
    await el.updateComplete;
    const select = el.shadowRoot!.querySelector<WtCombobox>(".table-filter")!;
    await chooseOption(select, "Active");
    const search = tableSearchInput(el.shadowRoot!);
    search.value = "zzz";
    search.dispatchEvent(new Event("input"));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[role=status]")!.textContent).toContain("No users match");
    await expectNoA11yViolations(host);
  });

  test("a filter dropdown with its list open", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (r) => r.name },
      {
        key: "status",
        label: "Status",
        cell: (r) => r.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (r) => r.status,
          options: [
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ],
        },
      },
    ];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
    const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
    await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await filter.updateComplete;
    expect(filter.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    await expectNoA11yViolations(host);
  });

  test("an open Filters panel with a multi-select filter holding two values, its list open", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (r) => r.name },
      {
        key: "status",
        label: "Status",
        cell: (r) => r.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (r) => r.status,
          options: [
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
            { value: "Paused", label: "Paused" },
          ],
          multiple: true,
        },
      },
    ];
    el.rows = [
      { id: "1", name: "Ada", status: "Active" },
      { id: "2", name: "Bea", status: "Paused" },
    ];
    el.rowKey = (row) => row.id;
    await el.updateComplete;
    const filter = el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[data-filter="status"]')!;
    await chooseOptions(filter, ["Active", "Paused"]);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!.click();
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
    await vi.waitFor(() => expect(panel.hasAttribute("hidden")).toBe(false));
    await userEvent.click(filter.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await filter.updateComplete;
    expect(filter.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    await expect
      .element(filter.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!, { timeout: 1000 })
      .toHaveAccessibleName("Filter by status Active, Paused");
    await expectNoA11yViolations(host);
  });

  test.each([
    ["unscrolled", false],
    ["scrolled to the end", true],
  ])("a pinned action column over rows that scroll sideways, %s", async (_, scrolled) => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    const wide = "a status long enough to scroll the table sideways";
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      { key: "status", label: "Status", cell: (row) => `${row.status}, ${wide}` },
      {
        key: "action",
        label: "Actions",
        pinned: "end",
        cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    el.style.width = "240px";
    await el.updateComplete;
    const scroll = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
    if (scrolled) scroll.scrollLeft = scroll.scrollWidth;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await expectNoA11yViolations(host);
  });

  async function chooserTable(): Promise<WtDataTable<Row>> {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, choosable: "shown" },
      { key: "status", label: "Status", cell: (row) => row.status, choosable: "shown" },
      { key: "id", label: "Code", cell: (row) => row.id, choosable: "hidden" },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    await el.updateComplete;
    return el;
  }

  test("column chooser closed", async () => {
    await chooserTable();
    await expectNoA11yViolations(host);
  });

  test("Customise dialog open, with the first and unchoosable columns fixed", async () => {
    const el = await chooserTable();
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!;
    await userEvent.click(trigger);
    el.shadowRoot!.querySelector<HTMLInputElement>('input[data-column="status"]')!.click();
    await el.updateComplete;
    const panel = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(".columns-panel")!;
    expect(panel.open).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(el.shadowRoot!.querySelector('input[data-column="name"]')).toBeNull();
    await expectNoA11yViolations(host);
  });

  test("Customise dialog with always-shown columns and a refused last eye", async () => {
    const el = await chooserTable();
    el.columns = [
      ...el.columns,
      { key: "actions", label: "Actions", cell: () => "Edit", pinned: "end" },
    ];
    await el.updateComplete;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!);
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".columns-panel")!;
    expect(panel.querySelectorAll(".column-state")).toHaveLength(2);
    expect(panel.querySelector(".column-note")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  test("Customise dialog after a keyboard move and a hidden column", async () => {
    const el = await chooserTable();
    await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!);
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".columns-panel")!;
    const handle = panel.querySelector<HTMLButtonElement>('[data-reorder="id"]')!;
    handle.focus();
    await userEvent.keyboard("{ArrowUp}");
    el.shadowRoot!.querySelector<HTMLInputElement>('input[data-column="status"]')!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("Customise dialog during a pointer drag", async () => {
    const el = await chooserTable();
    await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger")!);
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".columns-panel")!;
    const source = panel.querySelector<HTMLButtonElement>('[data-reorder="status"]')!;
    const destination = panel.querySelector<HTMLElement>('[data-column-row="id"]')!;
    const start = source.getBoundingClientRect();
    const end = destination.getBoundingClientRect();
    source.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 12,
        button: 0,
        clientX: start.left + start.width / 2,
        clientY: start.top + start.height / 2,
      }),
    );
    try {
      document.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 12,
          clientX: end.left + end.width / 2,
          clientY: end.top + end.height / 2,
        }),
      );
      await el.updateComplete;
      const dragged = panel.querySelector<HTMLElement>('[data-column-row="status"]')!;
      expect(dragged.hasAttribute("data-dragging")).toBe(true);
      expect(panel.querySelector(".drag-copy")).not.toBeNull();
      await expectNoA11yViolations(host);
    } finally {
      document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 12 }));
    }
  });

  test("a tree's toolbar with Expand all and slotted controls", async () => {
    type TreeRow = { id: string; parent: string | null; name: string };
    const el = (await mountThemed(
      `<wt-data-table aria-label="Categories"
        ><input slot="toolbar-start" type="search" aria-label="Search categories" /><button
          slot="toolbar-end"
          type="button"
        >Select</button></wt-data-table
      >`,
      theme,
    )) as WtDataTable<TreeRow>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
    ] satisfies DataTableColumn<TreeRow>[];
    el.rows = [
      { id: "food", parent: null, name: "Food" },
      { id: "eggs", parent: "food", name: "Eggs" },
    ];
    el.rowKey = (row) => row.id;
    el.rowParent = (row) => row.parent;
    el.expandAllLabel = "Expand all";
    el.collapseAllLabel = "Collapse all";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  async function filteredTable(): Promise<WtDataTable<Row>> {
    const el = (await mountThemed(
      `<wt-data-table aria-label="Users" style="width: 900px"
        ><input slot="toolbar-start" type="search" aria-label="Search users"
      /></wt-data-table>`,
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name },
      {
        key: "status",
        label: "Status",
        cell: (row) => row.status,
        filter: {
          label: "Filter by status",
          allLabel: "Any status",
          value: (row) => row.status,
          options: [{ value: "Active", label: "Active" }],
          initial: "Active",
        },
      },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    await el.updateComplete;
    return el;
  }

  test("a Filters button with a count, its tooltip shown on keyboard focus", async () => {
    const el = await filteredTable();
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement).toBe(trigger);
    expect(getComputedStyle(trigger.querySelector(".icon-tooltip")!).display).toBe("block");
    expect(trigger.querySelector("wt-count-badge")!.shadowRoot!.textContent).toBe("1");
    await expectNoA11yViolations(host);
  });

  test("a Filters panel open beside the rows", async () => {
    const width = innerWidth,
      height = innerHeight;
    await page.viewport(1280, 900);
    try {
      const el = await filteredTable();
      const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
      await userEvent.click(trigger);
      await el.updateComplete;
      const panel = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
      expect(panel.hasAttribute("data-side")).toBe(true);
      expect(getComputedStyle(panel).display).not.toBe("none");
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(width, height);
    }
  });

  test("an open Filters panel with a switch the screen put in the filters-start slot", async () => {
    const width = innerWidth,
      height = innerHeight;
    await page.viewport(1280, 900);
    try {
      const el = (await mountThemed(
        `<wt-data-table aria-label="Users" style="width: 900px"
          ><wt-switch slot="filters-start" label="Show archived"></wt-switch
        ></wt-data-table>`,
        theme,
      )) as WtDataTable<Row>;
      el.columns = [
        { key: "name", label: "Name", cell: (row) => row.name },
        {
          key: "status",
          label: "Status",
          cell: (row) => row.status,
          filter: {
            label: "Filter by status",
            allLabel: "Any status",
            value: (row) => row.status,
            options: [{ value: "Active", label: "Active" }],
          },
        },
      ] satisfies DataTableColumn<Row>[];
      el.rows = [{ id: "1", name: "Ada", status: "Active" }];
      el.rowKey = (row) => row.id;
      await el.updateComplete;
      const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
      await userEvent.click(trigger);
      await el.updateComplete;
      const panel = el.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
      expect(getComputedStyle(panel).display).not.toBe("none");
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(el.querySelector("wt-switch")!.assignedSlot!.closest(".filters-panel")).toBe(panel);
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(width, height);
    }
  });

  test("sticky headings, one sorted and one filtered, with rows scrolled under them", async () => {
    const el = (await mountThemed(
      '<wt-data-table aria-label="Users" style="height: 480px"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name, sortValue: (row) => row.name },
      {
        key: "status",
        label: "Status",
        cell: (row) => row.status,
        filter: {
          label: "Status",
          allLabel: "Any status",
          value: (row) => row.status,
          options: [{ value: "Active", label: "Active" }],
          initial: "Active",
        },
      },
      {
        key: "actions",
        label: "Actions",
        pinned: "end",
        cell: (row) => html`<button aria-label=${`Edit ${row.name}`}>Edit</button>`,
      },
    ] satisfies DataTableColumn<Row>[];
    el.rows = Array.from({ length: 30 }, (_, index) => ({
      id: String(index),
      name: `Person ${index}`,
      status: "Active",
    }));
    el.rowKey = (row) => row.id;
    el.sortKey = "name";
    el.style.setProperty("--wt-table-max", "400px");
    await el.updateComplete;
    const scroll = el.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    scroll.scrollTop = 200;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scroll.scrollTop).toBe(200);
    expect(el.shadowRoot!.querySelector("th[data-filtered]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  test.each(["off", "on"] as const)("a column with help, help %s", async (state) => {
    const on = state === "on";
    const el = (await mountThemed(
      '<wt-data-table aria-label="Products"></wt-data-table>',
      theme,
    )) as WtDataTable<Row>;
    el.columns = [
      { key: "name", label: "Name", cell: (row) => row.name },
      {
        key: "status",
        label: "Availability",
        cell: (row) => row.status,
        sortValue: (row) => row.status,
        help: { text: "Whether it can be sold now.", label: "Help: Availability" },
      },
    ] satisfies DataTableColumn<Row>[];
    el.rows = [{ id: "1", name: "Ada", status: "Active" }];
    el.rowKey = (row) => row.id;
    await el.updateComplete;
    const badge = el.shadowRoot!.querySelector<WtHelpTooltip>("wt-help-tooltip")!;
    setHelpMode(on);
    await badge.updateComplete;
    const heading = el.shadowRoot!.querySelectorAll<HTMLElement>('th[role="columnheader"]')[1]!;
    await expect.element(page.elementLocator(heading)).toHaveAccessibleName("Availability");
    await expectNoA11yViolations(host, on ? { enable: ["target-size"] } : {});
  });
});

describe.each(["light", "dark"] as const)("A462 cascade accessibility (%s)", (theme) => {
  test.each([390, 1280])("native branch closure at %i px", async (width) => {
    await page.viewport(width, 900);
    try {
      for (const language of ["en", "es"]) {
        type Branch = { id: string; parent: string | null; name: string };
        const el = (await mountThemed(
          '<wt-data-table aria-label="Products"></wt-data-table>',
          theme,
        )) as WtDataTable<Branch>;
        el.rows = [
          {
            id: "root",
            parent: null,
            name: language === "en" ? "All products" : "Todos los productos",
          },
          { id: "drinks", parent: "root", name: language === "en" ? "Drinks" : "Bebidas" },
          { id: "beer", parent: "drinks", name: language === "en" ? "Beer" : "Cerveza" },
          {
            id: "bottle",
            parent: "beer",
            name: language === "en" ? "Beer bottle" : "Botella de cerveza",
          },
        ];
        el.columns = [
          {
            key: "name",
            label: language === "en" ? "Product" : "Producto",
            cell: (row) => row.name,
            searchValue: (row) => row.name,
          },
        ];
        el.rowKey = (row) => row.id;
        el.rowParent = (row) => row.parent;
        el.initiallyCollapsed = true;
        el.collapseDescendants = true;
        el.rowInitiallyExpanded = (row) => row.id === "root";
        el.rowToggleLabel = (row, open) =>
          `${language === "en" ? (open ? "Close" : "Open") : open ? "Cerrar" : "Abrir"} ${row.name}`;
        el.flatTreeSearch = true;
        await el.updateComplete;
        for (const key of ["drinks", "beer"]) el.setExpanded(key, true);
        await el.updateComplete;
        await expectNoA11yViolations(host);
        const rootButton = el.shadowRoot!.querySelector<HTMLButtonElement>(
          'tr[data-row-key="root"] .tree-toggle',
        )!;
        rootButton.focus();
        await userEvent.keyboard("{Enter}");
        await el.updateComplete;
        expect(
          [...el.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
            row.getAttribute("data-row-key"),
          ),
        ).toEqual(["root"]);
        expect(el.shadowRoot!.activeElement).toBe(
          el.shadowRoot!.querySelector('tr[data-row-key="root"] .tree-toggle'),
        );
        await expectNoA11yViolations(host);
        for (const state of ["closed", "reopened", "search"] as const) {
          if (state === "reopened") el.setExpanded("root", true);
          if (state === "search") el.searchTerm = language === "en" ? "beer" : "cerveza";
          await el.updateComplete;
          await new Promise(requestAnimationFrame);
          expect(window.innerWidth).toBe(width);
          expect(host.scrollWidth).toBeLessThanOrEqual(width);
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/a462-task3/cascade-${width}-${theme}-${language}-${state}.png`,
          });
        }
        cleanup();
      }
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

describe.each(["light", "dark"] as const)("row focus modes (%s)", (theme) => {
  test("keeps keyboard focus visible after a pointer-focused row", async () => {
    const table = (await mountThemed(
      '<wt-data-table aria-label="Devices"></wt-data-table>',
      theme,
    )) as WtDataTable<{ id: string; name: string }>;
    table.columns = [{ key: "name", label: "Name", cell: (row) => row.name }];
    table.rows = [
      { id: "counter", name: "Counter" },
      { id: "bar", name: "Bar" },
    ];
    table.rowKey = (row) => row.id;
    table.rowClickLabel = (row) => row.name;
    table.rowClick = () => undefined;
    await table.updateComplete;
    const [first, second] = [
      ...table.shadowRoot!.querySelectorAll<HTMLButtonElement>(".row-activate"),
    ];
    await userEvent.click(first!);
    await commands.parkPointer();
    expect(getComputedStyle(first!).outlineStyle).toBe("none");
    await expectNoA11yViolations(host);
    await userEvent.keyboard("{Tab}");
    expect(table.shadowRoot!.activeElement).toBe(second);
    expect(second!.matches(":focus-visible")).toBe(true);
    await expectNoA11yViolations(host);
  });
});
