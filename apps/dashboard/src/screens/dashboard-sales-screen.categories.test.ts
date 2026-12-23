import { useLocale } from "../testing/locale-setup.js";
import { page, userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  dateFilterField,
  mountWidget,
  openCustomDates,
} from "../widgets/test-helpers.js";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { WtSegmentedControl } from "@waitron/ui/src/components/wt-segmented-control.js";
import type { DashboardApi } from "../api/client.js";
import type {
  CategorySalesDto,
  CategoryTotalDto,
  DailyCloseDto,
  SalesPeriodDto,
} from "../api/reporting-api.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { today } from "../date-utils.js";
import type { SalesScreen } from "./dashboard-sales-screen.js";
import "./dashboard-sales-screen.js";

useLocale("es-ES");

const close: DailyCloseDto = {
  overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
  timeZone: "Europe/Madrid",
  outsidePayments: [],
  businessDay: "2026-08-29",
  vat: { byRate: [], baseTotal: "0.00", taxTotal: "0.00", grossTotal: "0.00" },
  cash: { byOrigin: [], tenderTotal: "0.00", tipTotal: "0.00" },
  departmentTakings: [],
  closureSummary: {
    billsClosed: { count: 0, total: "0.00" },
    deferredPayments: "0.00",
    received: "0.00",
  },
  counts: { sales: 0, corrections: 0, voids: 0 },
  topSellers: [],
};
const period: SalesPeriodDto = {
  overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
  from: "2026-08-01",
  to: "2026-08-29",
  vat: { byRate: [], baseTotal: "0.00", taxTotal: "0.00", grossTotal: "0.00" },
  topSellers: [],
};

function node(
  partial: Partial<CategoryTotalDto> & Pick<CategoryTotalDto, "kind" | "id" | "depth">,
): CategoryTotalDto {
  return {
    name: "",
    gross: "0.00",
    net: "0.00",
    direct: { gross: "0.00", net: "0.00", lines: 0 },
    children: [],
    ...partial,
  };
}

// Names no localized string uses, so a row reading the wrong field cannot pass.
const report: CategorySalesDto = {
  mode: "at_time_of_sale",
  tree: [
    node({
      kind: "category",
      id: "c-drinks",
      name: "House drinks",
      depth: 0,
      gross: "20.00",
      net: "17.00",
      direct: { gross: "5.00", net: "4.50", lines: 2 },
      children: [
        node({
          kind: "category",
          id: "c-softs",
          name: "House soft drinks",
          depth: 1,
          gross: "15.00",
          net: "12.50",
          direct: { gross: "15.00", net: "12.50", lines: 3 },
        }),
      ],
    }),
    node({
      kind: "category",
      id: "c-kitchen",
      name: "House kitchen",
      depth: 0,
      gross: "20.00",
      net: "18.00",
      children: [
        node({
          kind: "category",
          id: "c-starters",
          name: "House starters",
          depth: 1,
          gross: "20.00",
          net: "18.00",
          // A sale and a later day's void of it: amounts cancel, the lines still count.
          direct: { gross: "0.00", net: "0.00", lines: 2 },
          children: [
            node({
              kind: "category",
              id: "c-croquettes",
              name: "House croquettes",
              depth: 2,
              gross: "20.00",
              net: "18.00",
              direct: { gross: "20.00", net: "18.00", lines: 4 },
            }),
          ],
        }),
      ],
    }),
    node({
      kind: "uncategorised",
      id: "uncategorised",
      depth: 0,
      gross: "3.00",
      net: "2.70",
      direct: { gross: "3.00", net: "2.70", lines: 1 },
    }),
    node({
      kind: "not_recorded",
      id: "not_recorded",
      depth: 0,
      gross: "1.00",
      net: "6.00",
      direct: { gross: "0.00", net: "2.00", lines: 2 },
      children: [
        node({
          kind: "free_text",
          id: "Old tapas",
          name: "Old tapas",
          depth: 1,
          gross: "1.00",
          net: "4.00",
          direct: { gross: "1.00", net: "4.00", lines: 3 },
        }),
      ],
    }),
  ],
  gross: "44.00",
  net: "43.70",
  grossComplete: false,
  linesWithoutGross: 5,
};

const currentReport: CategorySalesDto = {
  mode: "current",
  tree: [
    node({
      kind: "category",
      id: "c-drinks",
      name: "Current drinks",
      depth: 0,
      gross: "4.00",
      net: "3.60",
      direct: { gross: "4.00", net: "3.60", lines: 1 },
    }),
    node({
      kind: "not_recorded",
      id: "not_recorded",
      depth: 0,
      gross: "0.00",
      net: "2.00",
      direct: { gross: "0.00", net: "2.00", lines: 2 },
    }),
  ],
  gross: "4.00",
  net: "5.60",
  grossComplete: true,
  linesWithoutGross: 0,
};

const printers = [
  { id: "p-bar", name: "House bar" },
  { id: "p-kitchen", name: "House kitchen printer" },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getSalesOverview: vi.fn().mockImplementation(async () => ({
      businessDay: today(),
      takings: { tenderTotal: "0.00", tipTotal: "0.00", grossTotal: "0.00" },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 0, total: "0.00" },
        deferredPayments: "0.00",
        received: "0.00",
      },
      counts: { sales: 0, corrections: 0, voids: 0 },
      openTables: { open: 0, total: 0 },
      topSellers: [],
    })),
    getDailyClose: vi.fn().mockResolvedValue(close),
    getSalesPeriod: vi.fn().mockResolvedValue(period),
    getCategorySales: vi.fn().mockResolvedValue(report),
    getReportPrinters: vi.fn().mockResolvedValue(printers),
    printCategorySales: vi.fn().mockResolvedValue({ jobId: "job-1" }),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: SalesScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}

async function mount(api: DashboardApi, props: Partial<SalesScreen> = {}): Promise<SalesScreen> {
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api, ...props });
  await flush(el);
  return el;
}

function q<T extends Element = HTMLElement>(el: SalesScreen, test: string): T | null {
  return el.shadowRoot!.querySelector<T>(`[data-test="${test}"]`);
}

type PrinterField = HTMLElement & {
  name: string;
  value: string;
  options: { value: string; label: string; trailing?: string }[];
};

async function setDate(el: SalesScreen, field: "from" | "to", value: string): Promise<void> {
  await openCustomDates(el);
  const input = dateFilterField(el, field);
  input.value = value;
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

function pickMode(el: SalesScreen, mode: "at_time_of_sale" | "current"): void {
  const bar = q<WtSegmentedControl>(el, "category-mode")!;
  bar.shadowRoot!.querySelector<HTMLButtonElement>(`button[value="${mode}"]`)!.click();
}

function categoryRoot(el: SalesScreen): ShadowRoot {
  return q(el, "category-table")!.shadowRoot!;
}

/** Each rendered row as [name shown, depth, kind, gross, net]. */
function rows(el: SalesScreen): [string, number, string, string, string][] {
  return [...categoryRoot(el).querySelectorAll<HTMLElement>("tbody [data-row-key]")].map((row) => [
    row.querySelector("[data-test=category-label]")!.textContent!.trim(),
    Number(row.getAttribute("aria-level")) - 1,
    row.querySelector<HTMLElement>("[data-test=category-label]")!.dataset.kind!,
    row.querySelector("td:first-of-type")!.textContent!.trim(),
    row.querySelector("td:last-of-type")!.textContent!.trim(),
  ]);
}

afterEach(() => {
  cleanupWidgets();
});

describe("dashboard-sales-screen — category report", () => {
  it("asks for today's categories at time of sale, extras separate, and says so in the heading", async () => {
    const api = stubApi();
    const el = await mount(api);
    expect(api.getCategorySales).toHaveBeenCalledTimes(1);
    expect(api.getCategorySales).toHaveBeenCalledWith(today(), today(), "at_time_of_sale", false);
    expect(q(el, "categories-heading")!.textContent!.trim()).toBe(
      "Categorías en el momento de la venta",
    );
    expect(q<WtSegmentedControl>(el, "category-mode")!.value).toBe("at_time_of_sale");
    expect(q<HTMLInputElement>(el, "extras-into-dish")!.checked).toBe(false);
    expect(q<HTMLInputElement>(el, "extras-into-dish")!.name).toBe("extrasIntoDish");
  });

  it("re-asks in current mode when the mode changes, and the heading follows it", async () => {
    const api = stubApi({
      getCategorySales: vi.fn(async (_f: string, _t: string, mode: string) =>
        mode === "current" ? currentReport : report,
      ) as unknown as DashboardApi["getCategorySales"],
    });
    const el = await mount(api);
    pickMode(el, "current");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenLastCalledWith(today(), today(), "current", false);
    expect(q(el, "categories-heading")!.textContent!.trim()).toBe("Categorías actuales");
    expect(rows(el).map((r) => r[0])).toEqual(["Current drinks", "No registrada"]);
    pickMode(el, "at_time_of_sale");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenLastCalledWith(
      today(),
      today(),
      "at_time_of_sale",
      false,
    );
    expect(q(el, "categories-heading")!.textContent!.trim()).toBe(
      "Categorías en el momento de la venta",
    );
  });

  it("reloads only when the focused category mode is committed with the keyboard", async () => {
    const api = stubApi();
    const el = await mount(api);
    const bar = page.getByRole("radiogroup", { name: t("sales.categories_mode") });
    const atTimeOfSale = bar.getByRole("radio", { name: t("sales.mode_at_time_of_sale") });
    const current = bar.getByRole("radio", { name: t("sales.mode_current") });
    (atTimeOfSale.element() as HTMLElement).focus();

    await userEvent.keyboard("{ArrowRight}");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenCalledTimes(1);
    expect(current.element().matches(":focus")).toBe(true);

    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenCalledTimes(2);
    expect(api.getCategorySales).toHaveBeenLastCalledWith(today(), today(), "current", false);
    expect(q(el, "categories-heading")!.textContent!.trim()).toBe("Categorías actuales");
    expect(current.element().matches(":focus")).toBe(true);
  });

  it("re-asks with extras rolled into their dish when the box is ticked, and without when cleared", async () => {
    const api = stubApi();
    const el = await mount(api);
    q<HTMLInputElement>(el, "extras-into-dish")!.click();
    await flush(el);
    expect(api.getCategorySales).toHaveBeenLastCalledWith(
      today(),
      today(),
      "at_time_of_sale",
      true,
    );
    q<HTMLInputElement>(el, "extras-into-dish")!.click();
    await flush(el);
    expect(api.getCategorySales).toHaveBeenLastCalledWith(
      today(),
      today(),
      "at_time_of_sale",
      false,
    );
  });

  it("asks for the chosen range, and keeps the chosen mode, on a period", async () => {
    const api = stubApi();
    const el = await mount(api);
    pickMode(el, "current");
    await flush(el);
    await setDate(el, "from", "2026-08-01");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenLastCalledWith("2026-08-01", today(), "current", false);
    expect(q(el, "period")).not.toBeNull();
    expect(q(el, "category-table")).not.toBeNull();
  });

  it("asks for nothing, and shows no section, while the range runs backwards", async () => {
    const api = stubApi();
    const el = await mount(api);
    await setDate(el, "from", "2099-01-01");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenCalledTimes(1);
    expect(q(el, "categories")).toBeNull();
  });

  it("lays the tree out depth first, with a Directly-in row only for a parent that has children and lines of its own", async () => {
    const el = await mount(stubApi());
    expect(rows(el)).toEqual([
      ["House drinks", 0, "category", "20,00\u00a0€", "17,00\u00a0€"],
      ["Directamente en House drinks", 1, "direct", "5,00\u00a0€", "4,50\u00a0€"],
      ["House soft drinks", 1, "category", "15,00\u00a0€", "12,50\u00a0€"],
      // No Directly-in row: House kitchen has children but no lines of its own.
      ["House kitchen", 0, "category", "20,00\u00a0€", "18,00\u00a0€"],
      ["House starters", 1, "category", "20,00\u00a0€", "18,00\u00a0€"],
      // Its direct amounts cancel to zero, but it has lines, so the row stays.
      ["Directamente en House kitchen › House starters", 2, "direct", "0,00\u00a0€", "0,00\u00a0€"],
      // A leaf with lines of its own has no Directly-in row.
      ["House croquettes", 2, "category", "20,00\u00a0€", "18,00\u00a0€"],
      ["Sin categoría", 0, "uncategorised", "3,00\u00a0€", "2,70\u00a0€"],
      ["No registrada", 0, "not_recorded", "1,00\u00a0€", "6,00\u00a0€"],
      ["Categoría desconocida", 1, "direct", "0,00\u00a0€", "2,00\u00a0€"],
      ["Old tapas", 1, "free_text", "1,00\u00a0€", "4,00\u00a0€"],
    ]);
    expect(
      categoryRoot(el).querySelector("[data-test=category-total-gross]")!.textContent!.trim(),
    ).toBe("44,00\u00a0€");
    expect(categoryRoot(el).querySelector("tfoot td:last-child")!.textContent!.trim()).toBe(
      "43,70\u00a0€",
    );
  });

  it("indents each row by its depth, and shows a category's parents before its own name", async () => {
    const el = await mount(stubApi());
    const cells = [...categoryRoot(el).querySelectorAll<HTMLElement>('tbody [part="tree-cell"]')];
    const indent = (i: number): number => parseFloat(getComputedStyle(cells[i]!).paddingLeft);
    // Rows 0, 4 and 6 are House drinks (0), House starters (1) and House croquettes (2).
    expect(indent(4)).toBeGreaterThan(indent(0));
    expect(indent(6)).toBeGreaterThan(indent(4));
    expect(indent(3)).toBe(indent(0));
    const path = cells[6]!.querySelector<HTMLElement>('[part="category-path"]')!;
    expect(path.textContent).toBe("House kitchen › House starters › ");
    expect(path.offsetWidth).toBeGreaterThan(1);
    expect(cells[6]!.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "House kitchen › House starters › House croquettes",
    );
    expect(cells[6]!.querySelector('[part="category-context"]')).toBeNull();
    expect(cells[0]!.querySelector('[part="category-path"]')).toBeNull();
    expect(cells[0]!.querySelector('[part="category-context"]')).toBeNull();
    // A Directly-in row names its category by the whole path, so it needs no path of its own.
    expect(cells[5]!.textContent!.trim()).toBe("Directamente en House kitchen › House starters");
    expect(cells[5]!.querySelector('[part="category-path"]')).toBeNull();
    el.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
    expect(getComputedStyle(cells[5]!.querySelector('[part="category-direct"]')!).color).toBe(
      "rgb(7, 8, 9)",
    );
    expect(getComputedStyle(cells[6]!).color).not.toBe("rgb(7, 8, 9)");
  });

  it("tells two categories with one name apart by their paths, each mode naming its own parents", async () => {
    const mains = (id: string, parent: string, name: string, mode: CategorySalesDto["mode"]) =>
      ({
        mode,
        tree: [
          node({
            kind: "category",
            id: parent,
            name,
            depth: 0,
            gross: "10.00",
            net: "9.00",
            children: [
              node({
                kind: "category",
                id,
                name: "House mains",
                depth: 1,
                gross: "10.00",
                net: "9.00",
                direct: { gross: "10.00", net: "9.00", lines: 1 },
              }),
            ],
          }),
        ],
        gross: "10.00",
        net: "9.00",
        grossComplete: true,
        linesWithoutGross: 0,
      }) satisfies CategorySalesDto;
    // Today's tree renamed Early lunch to Midday, so each mode's rows name their own parents.
    const twoBranches = (mode: CategorySalesDto["mode"]): CategorySalesDto => {
      const food = mains("c-food-mains", "c-food", "House food", mode);
      const lunchName = mode === "current" ? "Midday" : "Early lunch";
      const lunch = mains("c-lunch-mains", "c-lunch", lunchName, mode);
      return { ...food, tree: [...lunch.tree, ...food.tree], gross: "20.00", net: "18.00" };
    };
    const api = stubApi({
      getCategorySales: vi.fn(async (_f: string, _t: string, mode: CategorySalesDto["mode"]) =>
        twoBranches(mode),
      ) as unknown as DashboardApi["getCategorySales"],
    });
    const el = await mount(api);
    // What is drawn: the text a screen reader alone hears is left out.
    const shown = (): string[] =>
      [...categoryRoot(el).querySelectorAll<HTMLElement>('tbody [part="tree-cell"]')].map((th) => {
        const copy = th.cloneNode(true) as HTMLElement;
        for (const hidden of copy.querySelectorAll('[part="category-context"]')) hidden.remove();
        return copy.textContent!.replace(/\s+/g, " ").trim();
      });
    expect(shown()).toEqual([
      "Early lunch",
      "Early lunch › House mains",
      "House food",
      "House food › House mains",
    ]);
    pickMode(el, "current");
    await flush(el);
    expect(api.getCategorySales).toHaveBeenLastCalledWith(today(), today(), "current", false);
    expect(shown()).toEqual([
      "Midday",
      "Midday › House mains",
      "House food",
      "House food › House mains",
    ]);
  });

  it("shows no path for No category, Not recorded or what sits under Not recorded", async () => {
    const el = await mount(stubApi());
    const cells = [...categoryRoot(el).querySelectorAll<HTMLElement>('tbody [part="tree-cell"]')];
    // Rows 7 to 10: No category, Not recorded, Category unknown, Old tapas.
    for (const cell of cells.slice(7)) {
      expect(cell.querySelector('[part="category-path"]')).toBeNull();
    }
    expect(cells[7]!.textContent!.trim()).toBe("Sin categoría");
    expect(cells[8]!.textContent!.trim()).toBe("No registrada");
    // A screen reader still hears which row they sit under; nothing is shown.
    const hidden = cells[10]!.querySelector<HTMLElement>('[part="category-context"]')!;
    expect(hidden.textContent).toBe("No registrada › ");
    expect(hidden.offsetWidth).toBeLessThanOrEqual(1);
    expect(cells[9]!.querySelector('[part="category-context"]')!.textContent).toBe(
      "No registrada › ",
    );
  });

  it("names Advance payments in Spanish and English, with no path", async () => {
    const withAdvances: CategorySalesDto = {
      ...report,
      tree: [
        node({
          kind: "payments_on_account",
          id: "payments_on_account",
          depth: 0,
          gross: "-10.00",
          net: "-9.09",
          direct: { gross: "-10.00", net: "-9.09", lines: 3 },
        }),
      ],
    };
    const api = stubApi({
      getCategorySales: vi.fn().mockResolvedValue(withAdvances),
    });
    const el = await mount(api);
    expect(rows(el)).toEqual([
      ["Pagos a cuenta", 0, "payments_on_account", "−10,00\u00a0€", "−9,09\u00a0€"],
    ]);
    const cell = categoryRoot(el).querySelector<HTMLElement>('tbody [part="tree-cell"]')!;
    expect(cell.querySelector('[part="category-path"]')).toBeNull();
    cleanupWidgets();
    setLocale("en");
    expect(rows(await mount(api))).toEqual([
      ["Advance payments", 0, "payments_on_account", "−\u2060€10.00", "−\u2060€9.09"],
    ]);
  });

  it("names Custom items in Spanish and English", async () => {
    const api = stubApi({
      getCategorySales: vi.fn().mockResolvedValue({
        ...report,
        tree: [
          node({
            kind: "custom_items",
            id: "custom_items",
            depth: 0,
            gross: "12.00",
            net: "9.92",
            direct: { gross: "12.00", net: "9.92", lines: 2 },
          }),
        ],
      } satisfies CategorySalesDto),
    });
    const el = await mount(api);
    expect(rows(el)).toEqual([
      ["Artículos libres", 0, "custom_items", "12,00\u00a0€", "9,92\u00a0€"],
    ]);
    cleanupWidgets();
    setLocale("en");
    expect(rows(await mount(api))[0]![0]).toBe("Custom items");
  });

  it("names the screen's own rows and the mode in English", async () => {
    setLocale("en");
    const api = stubApi({
      getCategorySales: vi.fn(async (_f: string, _t: string, mode: string) =>
        mode === "current" ? currentReport : report,
      ) as unknown as DashboardApi["getCategorySales"],
    });
    const el = await mount(api);
    expect(q(el, "categories-heading")!.textContent!.trim()).toBe("Categories at time of sale");
    const names = rows(el).map((r) => r[0]);
    expect(names).toContain("Directly in House drinks");
    expect(names).toContain("No category");
    expect(names).toContain("Not recorded");
    expect(names).toContain("Category unknown");
    expect(names).not.toContain("Directly in Not recorded");
    pickMode(el, "current");
    await flush(el);
    expect(q(el, "categories-heading")!.textContent!.trim()).toBe("Current categories");
  });

  it("keeps a name holding a replacement pattern as it is", async () => {
    setLocale("en");
    const drinks = { ...report.tree[0]!, name: "Bar $& Grill" };
    const el = await mount(
      stubApi({ getCategorySales: vi.fn().mockResolvedValue({ ...report, tree: [drinks] }) }),
    );
    expect(rows(el)[1]![0]).toBe("Directly in Bar $& Grill");
  });

  it("says the gross total is incomplete, with the count of lines, in Spanish and English", async () => {
    const el = await mount(stubApi());
    expect(q(el, "gross-incomplete")!.textContent!.trim()).toBe(
      "Total bruto incompleto: 5 líneas registradas antes de que empezara la clasificación",
    );
    cleanupWidgets();
    setLocale("en");
    const english = await mount(stubApi());
    expect(q(english, "gross-incomplete")!.textContent!.trim()).toBe(
      "Gross total incomplete: 5 lines recorded before classification began",
    );
  });

  it("reads the incomplete note with the gross total", async () => {
    const el = await mount(stubApi());
    const total = q(el, "category-table")?.shadowRoot?.querySelector("tfoot td");
    expect(total).toBeDefined();
    await expect
      .element(page.elementLocator(total!))
      .toHaveAccessibleName(`44,00\u00a0€ ${q(el, "gross-incomplete")!.textContent!.trim()}`);
  });

  it("keeps direct sales first within their parent when Gross is sorted", async () => {
    const el = await mount(stubApi());
    const table = q(el, "category-table");
    expect(table?.localName).toBe("wt-data-table");
    const root = table!.shadowRoot!;
    expect(root.querySelector('[role="treegrid"]')?.getAttribute("aria-label")).toBe(
      "Ventas por categoría",
    );
    await userEvent.click(page.elementLocator(root.querySelector('[data-sort="gross"]')!));
    await userEvent.click(page.elementLocator(root.querySelector('[data-sort="gross"]')!));
    const names = [...root.querySelectorAll("[data-test=category-label]")].map(
      (cell) => cell.textContent,
    );
    expect(names.slice(0, 3)).toEqual([
      "House drinks",
      "Directamente en House drinks",
      "House soft drinks",
    ]);
    expect(root.querySelector("tfoot")?.textContent).toContain("43,70\u00a0€");
  });

  it("says one line in the singular", async () => {
    const api = stubApi({
      getCategorySales: vi.fn().mockResolvedValue({ ...report, linesWithoutGross: 1 }),
    });
    const el = await mount(api);
    expect(q(el, "gross-incomplete")!.textContent!.trim()).toBe(
      "Total bruto incompleto: 1 línea registrada antes de que empezara la clasificación",
    );
    cleanupWidgets();
    setLocale("en");
    const english = await mount(api);
    expect(q(english, "gross-incomplete")!.textContent!.trim()).toBe(
      "Gross total incomplete: 1 line recorded before classification began",
    );
  });

  it("shows no incomplete note when every line has a gross", async () => {
    const el = await mount(stubApi({ getCategorySales: vi.fn().mockResolvedValue(currentReport) }));
    expect(q(el, "category-table")).not.toBeNull();
    expect(q(el, "gross-incomplete")).toBeNull();
    expect(categoryRoot(el).querySelector("tfoot td")!.textContent?.trim()).toBe("4,00\u00a0€");
  });

  it("says so when no sale falls in the range", async () => {
    const el = await mount(
      stubApi({
        getCategorySales: vi.fn().mockResolvedValue({
          ...currentReport,
          tree: [],
          gross: "0.00",
          net: "0.00",
        }),
      }),
    );
    expect(q(el, "category-table")).toBeNull();
    expect(q(el, "categories-empty")?.querySelector('[role="status"]')?.textContent).toBe(
      "No hay ventas en este intervalo.",
    );
  });

  it("explains a refused current report and preserves the daily close", async () => {
    setLocale("en");
    const api = stubApi({
      getCategorySales: vi.fn(async (_f: string, _t: string, mode: string) => {
        if (mode === "current") throw { code: "sale_classification.invalid" };
        return report;
      }) as unknown as DashboardApi["getCategorySales"],
    });
    const el = await mount(api);
    pickMode(el, "current");
    await flush(el);
    const message = q(el, "categories-error")!.querySelector("[role=alert]")!;
    expect(message.getAttribute("role")).toBe("alert");
    expect(message.textContent!.trim()).toBe(
      "Category sales could not be loaded. Current categories could not be read: a product's category setup is inconsistent.",
    );
    expect(q(el, "category-table")).toBeNull();
    expect(el.shadowRoot!.querySelector(".read-kept > [data-first-read-failed]")).toBeNull();
    expect(q(el, "daily-close")).not.toBeNull();
    // Back at time of sale, the report returns and the message goes.
    pickMode(el, "at_time_of_sale");
    await flush(el);
    expect(q(el, "categories-error")).toBeNull();
    expect(q(el, "category-table")).not.toBeNull();
  });

  it("has an English and a Spanish sentence for a refused current report", () => {
    const generic = codeMessage("test.unmapped_code", "en");
    expect(codeMessage("sale_classification.invalid", "en")).not.toBe(generic);
    const spanishRefusal = codeMessage("sale_classification.invalid", "es");
    expect(spanishRefusal).not.toBe(codeMessage("test.unmapped_code", "es"));
    expect(spanishRefusal).not.toContain("momento de la venta");
    expect(spanishRefusal).toMatch(/^[^.]+\.$/);
  });

  it("drops the refusal when a refresh after the menu is fixed succeeds", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        getCategorySales: vi.fn().mockRejectedValue({ code: "sale_classification.invalid" }),
      }),
      { liveData },
    );
    const el = await mount(api);
    pickMode(el, "current");
    await vi.waitFor(() =>
      expect(api.getCategorySales).toHaveBeenLastCalledWith(today(), today(), "current", false),
    );
    await vi.waitFor(() => expect(q(el, "categories-error")).not.toBeNull());
    vi.mocked(api.getCategorySales).mockResolvedValue(currentReport);
    liveData.invalidate([{ type: "categories", id: "fixed" }]);
    await vi.waitFor(() => expect(q(el, "category-table")).not.toBeNull());
    expect(q(el, "categories-error")).toBeNull();
  });

  it("takes the older report off screen when a live refresh is refused, and shows the next report that succeeds", async () => {
    setLocale("en");
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    pickMode(el, "current");
    await vi.waitFor(() =>
      expect(api.getCategorySales).toHaveBeenLastCalledWith(today(), today(), "current", false),
    );
    await vi.waitFor(() => expect(rows(el)).toHaveLength(11));
    vi.mocked(api.getCategorySales).mockRejectedValue({ code: "sale_classification.invalid" });
    liveData.invalidate([{ type: "categories", id: "edited" }]);
    await vi.waitFor(() => expect(q(el, "categories-error")).not.toBeNull());
    expect(q(el, "categories-error")!.querySelector("[role=alert]")!.textContent!.trim()).toBe(
      "Category sales could not be loaded. " + codeMessage("sale_classification.invalid", "en"),
    );
    expect(q(el, "category-table")).toBeNull();
    expect(q(el, "categories-empty")).toBeNull();
    vi.mocked(api.getCategorySales).mockResolvedValue(currentReport);
    liveData.invalidate([{ type: "categories", id: "fixed" }]);
    await vi.waitFor(() => expect(rows(el)).toHaveLength(2));
    expect(q(el, "categories-error")).toBeNull();
  });

  it("refreshes the category report when a sale lands", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    await vi.waitFor(() => expect(rows(el)).toHaveLength(11));
    vi.mocked(api.getCategorySales).mockResolvedValue(currentReport);
    liveData.invalidate([{ type: "sale_lines", id: "new-line" }]);
    await vi.waitFor(() => expect(rows(el)).toHaveLength(2));
  });

  it("keeps the report at time of sale when the menu is edited, and refreshes today's", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    await vi.waitFor(() => expect(rows(el)).toHaveLength(11));
    liveData.invalidate([{ type: "categories", id: "edited" }]);
    liveData.invalidate([{ type: "products", id: "edited" }]);
    await flush(el);
    expect(api.getCategorySales).toHaveBeenCalledTimes(1);
    pickMode(el, "current");
    await vi.waitFor(() => expect(api.getCategorySales).toHaveBeenCalledTimes(2));
    liveData.invalidate([{ type: "categories", id: "edited" }]);
    await vi.waitFor(() => expect(api.getCategorySales).toHaveBeenCalledTimes(3));
  });
});

describe("dashboard-sales-screen — printing the category report", () => {
  it("offers this venue's printers and sends the report as shown to the chosen one", async () => {
    setLocale("en");
    const api = stubApi();
    const el = await mount(api);
    const select = q<PrinterField>(el, "print-printer")!;
    expect(select.name).toBe("printerId");
    expect(select.options.map((o) => [o.value, o.label])).toEqual([
      ["p-bar", "House bar"],
      ["p-kitchen", "House kitchen printer"],
    ]);
    expect(select.value).toBe("p-bar");
    q<HTMLInputElement>(el, "extras-into-dish")!.click();
    await flush(el);
    await chooseOption(select, "p-kitchen");
    q(el, "print-categories")!.click();
    await flush(el);
    expect(api.printCategorySales).toHaveBeenCalledWith({
      from: today(),
      to: today(),
      mode: "at_time_of_sale",
      extrasIntoDish: true,
      printerId: "p-kitchen",
    });
    const status = q(el, "print-status")!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent!.trim()).toBe("Category sales sent to House kitchen printer.");
    expect(q(el, "print-error")).toBeNull();
    // A new question clears the answer to the old one.
    pickMode(el, "current");
    await flush(el);
    expect(q(el, "print-status")).toBeNull();
  });

  it.each([
    ["en", "receipt paper"],
    ["es", "papel de ticket"],
  ])("shows receipt paper after each printer's name in %s", async (locale, paper) => {
    setLocale(locale);
    const el = await mount(stubApi());
    const select = q<PrinterField>(el, "print-printer")!;
    expect(select.options).toEqual([
      { value: "p-bar", label: "House bar", trailing: paper },
      { value: "p-kitchen", label: "House kitchen printer", trailing: paper },
    ]);
  });

  it("marks the button busy while the job is being sent", async () => {
    let finish!: (value: { jobId: string }) => void;
    const api = stubApi({
      printCategorySales: vi.fn(
        () => new Promise<{ jobId: string }>((resolve) => (finish = resolve)),
      ),
    });
    const el = await mount(api);
    const button = q<HTMLElement & { loading: boolean }>(el, "print-categories")!;
    button.click();
    await flush(el);
    expect(button.loading).toBe(true);
    // A second press while the first is in flight sends nothing more.
    button.click();
    await flush(el);
    expect(api.printCategorySales).toHaveBeenCalledTimes(1);
    finish({ jobId: "job-1" });
    await flush(el);
    expect(button.loading).toBe(false);
  });

  it("shows no answer from a print sent for the report shown before the question changed", async () => {
    let finish!: (value: { jobId: string }) => void;
    const api = stubApi({
      printCategorySales: vi.fn(
        () => new Promise<{ jobId: string }>((resolve) => (finish = resolve)),
      ),
    });
    const el = await mount(api);
    const button = q<HTMLElement & { loading: boolean }>(el, "print-categories")!;
    button.click();
    await flush(el);
    pickMode(el, "current");
    await flush(el);
    finish({ jobId: "job-1" });
    await flush(el);
    expect(q(el, "print-status")).toBeNull();
    expect(q(el, "print-error")).toBeNull();
    expect(button.loading).toBe(false);
  });

  it("shows no refusal of a print sent for the report shown before the question changed", async () => {
    let refuse!: (reason: unknown) => void;
    const api = stubApi({
      printCategorySales: vi.fn(
        () => new Promise<{ jobId: string }>((_resolve, reject) => (refuse = reject)),
      ),
    });
    const el = await mount(api);
    const button = q<HTMLElement & { loading: boolean }>(el, "print-categories")!;
    button.click();
    await flush(el);
    q<HTMLInputElement>(el, "extras-into-dish")!.click();
    await flush(el);
    refuse({ code: "printer.not_found" });
    await flush(el);
    expect(q(el, "print-error")).toBeNull();
    expect(q(el, "print-status")).toBeNull();
    expect(button.loading).toBe(false);
  });

  it("shows a refused print by its code's message", async () => {
    setLocale("en");
    const api = stubApi({
      printCategorySales: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const el = await mount(api);
    q(el, "print-categories")!.click();
    await flush(el);
    const error = q(el, "print-error")!;
    expect(error.querySelector("[data-error][role=alert]")?.textContent?.trim()).toBe(
      codeMessage("printer.not_found", "en"),
    );
    expect(error.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      q(el, "print-categories")!.getBoundingClientRect().top,
    );
    expect(q(el, "print-status")).toBeNull();
    // The next attempt's success replaces the refusal.
    vi.mocked(api.printCategorySales).mockResolvedValue({ jobId: "job-2" });
    q(el, "print-categories")!.click();
    await flush(el);
    expect(q(el, "print-error")).toBeNull();
    expect(q(el, "print-status")).not.toBeNull();
  });

  it("says there is nowhere to print, and disables Print, when the venue has no printer", async () => {
    setLocale("en");
    const api = stubApi({ getReportPrinters: vi.fn().mockResolvedValue([]) });
    const el = await mount(api, { canManagePrinters: true });
    expect(q(el, "print-printer")).toBeNull();
    expect(q(el, "no-printers")).not.toBeNull();
    expect(q(el, "no-printers-text")!.textContent!.trim()).toBe(
      "No active printer at this venue. Add a receipt printer on Printers to print this report here.",
    );
    const link = q<HTMLAnchorElement>(el, "no-printers-link")!;
    expect(link.getAttribute("href")).toBe("/printers");
    expect(link.textContent!.trim()).toBe("Printers");
    expect(q(el, "no-printers-sign-in")).toBeNull();
    const button = q<HTMLElement & { disabled: boolean }>(el, "print-categories")!;
    expect(button.disabled).toBe(true);
    button.click();
    await flush(el);
    expect(api.printCategorySales).not.toHaveBeenCalled();
  });

  it("tells a person who may add printers where to add one, in Spanish", async () => {
    setLocale("es");
    const el = await mount(stubApi({ getReportPrinters: vi.fn().mockResolvedValue([]) }), {
      canManagePrinters: true,
    });
    expect(q(el, "no-printers-text")!.textContent!.trim()).toBe(
      "No hay ninguna impresora activa en este local. Añade una impresora de recibos en Impresoras para imprimir aquí este informe.",
    );
    const link = q<HTMLAnchorElement>(el, "no-printers-link")!;
    expect(link.getAttribute("href")).toBe("/printers");
    expect(link.textContent!.trim()).toBe("Impresoras");
  });

  it.each([
    [
      "en",
      "No active printer at this venue. Sign in as an administrator to add a receipt printer on Printers, so this report can be printed here. Doing so signs you out first.",
      "Sign in as an administrator",
    ],
    [
      "es",
      "No hay ninguna impresora activa en este local. Inicia sesión como administrador para añadir una impresora de recibos en Impresoras y poder imprimir aquí este informe. Al hacerlo, primero se cierra tu sesión actual.",
      "Iniciar sesión como administrador",
    ],
  ])(
    "offers an administrator sign-in when the person cannot add a printer (%s)",
    async (locale, text, action) => {
      setLocale(locale);
      const el = await mount(stubApi({ getReportPrinters: vi.fn().mockResolvedValue([]) }));
      expect(q(el, "no-printers-text")!.textContent!.trim()).toBe(text);
      expect(q(el, "no-printers-link")).toBeNull();
      const signIn = q(el, "no-printers-sign-in")!;
      expect(signIn.textContent!.trim()).toBe(action);
      const asked = vi.fn();
      el.addEventListener("admin-sign-in", asked);
      signIn.click();
      expect(asked).toHaveBeenCalledOnce();
      const event = asked.mock.calls[0]![0] as Event;
      expect(event.bubbles).toBe(true);
      expect(event.composed).toBe(true);
    },
  );

  it("does not say there is nowhere to print while the printers load or after their read fails", async () => {
    const pending = await mount(
      stubApi({ getReportPrinters: vi.fn().mockReturnValue(new Promise(() => undefined)) }),
    );
    expect(q(pending, "print-categories")).not.toBeNull();
    expect(q(pending, "no-printers")).toBeNull();
    const failed = await mount(
      stubApi({ getReportPrinters: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    );
    await vi.waitFor(() => expect(q(failed, "printers-error")).not.toBeNull());
    expect(q(failed, "no-printers")).toBeNull();
  });

  it("falls back to the first printer when the chosen one leaves the list", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const el = await mount(api);
    await vi.waitFor(() => expect(q(el, "print-printer")).not.toBeNull());
    const select = q<PrinterField>(el, "print-printer")!;
    await chooseOption(select, "p-kitchen");
    // A refresh that still holds the chosen printer keeps it.
    vi.mocked(api.getReportPrinters).mockResolvedValue([
      { id: "p-new", name: "House patio" },
      ...printers,
    ]);
    liveData.invalidate([{ type: "printers", id: "p-new" }]);
    await vi.waitFor(() => expect(q<PrinterField>(el, "print-printer")!.options).toHaveLength(3));
    expect(q<PrinterField>(el, "print-printer")!.value).toBe("p-kitchen");
    vi.mocked(api.getReportPrinters).mockResolvedValue([{ id: "p-new", name: "House patio" }]);
    liveData.invalidate([{ type: "printers", id: "p-kitchen" }]);
    await vi.waitFor(() => expect(q<PrinterField>(el, "print-printer")!.value).toBe("p-new"));
    q(el, "print-categories")!.click();
    await flush(el);
    expect(api.printCategorySales).toHaveBeenCalledWith(
      expect.objectContaining({ printerId: "p-new" }),
    );
  });

  it("keeps the picker usable during a failed refresh and retries just the printers", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const el = await mount(api);
    vi.mocked(api.getReportPrinters).mockRejectedValueOnce({ code: "connection.failed" });
    api.liveData.invalidate([{ type: "printers", id: "p-bar" }]);
    await vi.waitFor(() => expect(q(el, "printers-error")).not.toBeNull());
    const top = q(el, "print-printer")!.getBoundingClientRect().top;
    expect(top - q(el, "printers-error")!.getBoundingClientRect().bottom).toBe(12);
    await chooseOption(q<PrinterField>(el, "print-printer")!, "p-kitchen");
    await userEvent.click(
      q(el, "printers-error")!.querySelector<HTMLElement>("[data-first-read-retry]")!,
    );
    await vi.waitFor(() => expect(q(el, "printers-error")).toBeNull());
    expect(q<PrinterField>(el, "print-printer")!.value).toBe("p-kitchen");
    expect(api.getCategorySales).toHaveBeenCalledOnce();
  });

  it("drops the printer list's failure when a later read succeeds", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({ getReportPrinters: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
      { liveData },
    );
    const el = await mount(api);
    await vi.waitFor(() => expect(q(el, "printers-error")).not.toBeNull());
    vi.mocked(api.getReportPrinters).mockResolvedValue(printers);
    liveData.invalidate([{ type: "printers", id: "p-bar" }]);
    await vi.waitFor(() => expect(q(el, "print-printer")).not.toBeNull());
    expect(q(el, "printers-error")).toBeNull();
  });

  it("shows why the printer list could not be read", async () => {
    setLocale("en");
    const api = stubApi({
      getReportPrinters: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const el = await mount(api);
    expect(q(el, "printers-error")!.querySelector("[role=alert]")!.textContent!.trim()).toBe(
      "Printers could not be loaded. " + codeMessage("authorization.not_permitted", "en"),
    );
    expect(q<HTMLElement & { disabled: boolean }>(el, "print-categories")!.disabled).toBe(true);
    // A new question about the report leaves the list's failure standing.
    pickMode(el, "current");
    await flush(el);
    expect(q(el, "printers-error")).not.toBeNull();
  });
});

describe("dashboard-sales-screen — the report printer field", () => {
  it("picks the printer from a labelled dropdown starting on the first, and prints to the one chosen", async () => {
    const api = stubApi();
    const el = await mount(api);
    const printer = el.shadowRoot!.querySelector("wt-combobox[data-test=print-printer]") as
      | (HTMLElement & {
          name: string;
          label: string;
          search: string;
          value: string;
          options: { value: string; label: string }[];
        })
      | null;
    expect(printer!.name).toBe("printerId");
    expect(printer!.label).toBe(t("sales.printer"));
    expect(printer!.search).toBe("auto");
    expect(printer!.options).toEqual([
      { value: "p-bar", label: "House bar", trailing: "papel de ticket" },
      { value: "p-kitchen", label: "House kitchen printer", trailing: "papel de ticket" },
    ]);
    expect(printer!.value).toBe("p-bar");
    await chooseOption(printer!, "p-kitchen");
    q(el, "print-categories")!.click();
    await flush(el);
    expect(api.printCategorySales).toHaveBeenCalledWith(
      expect.objectContaining({ printerId: "p-kitchen" }),
    );
  });

  it("is wide enough for the longest printer's name and paper words, so the chosen name is not cut", async () => {
    const el = await mount(stubApi());
    const printer = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "wt-combobox[data-test=print-printer]",
    )!;
    await chooseOption(printer, "p-kitchen");
    const value = printer.shadowRoot!.querySelector<HTMLElement>(".value")!;
    expect(value.textContent!.trim()).toBe("House kitchen printer");
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  });
});
