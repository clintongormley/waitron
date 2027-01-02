import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { useLocale } from "../testing/locale-setup.js";
import { page, userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import { setHelpMode } from "@waitron/ui";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { OverdueOrder, SalesOverview } from "../api/reporting-api.js";
import { setLocale, t } from "../i18n/t.js";
import { OverviewScreen } from "./dashboard-overview-screen.js";

useLocale("es-ES");

const overview: SalesOverview = {
  businessDay: "2026-08-29",
  takings: { tenderTotal: "1234.50", tipTotal: "45.00", grossTotal: "1279.50" },
  departmentTakings: [],
  closureSummary: {
    billsClosed: { count: 42, total: "1279.50" },
    deferredPayments: "0.00",
    received: "1234.50",
  },
  counts: { sales: 42, corrections: 2, voids: 1 },
  openTables: { open: 3, total: 12 },
  topSellers: [
    {
      name: "Coffee with milk",
      quantity: "18",
      total: "36.00",
      variants: [
        { name: "Large coffee with milk", quantity: "10", total: "22.00" },
        { name: "Small coffee with milk", quantity: "8", total: "14.00" },
      ],
    },
    { name: "Croissant", quantity: "12", total: "24.00", variants: [] },
  ],
};

// Two currently-open orders past their station's overdue threshold, WORST-FIRST, as
// `/reports/overdue-orders` returns them. The screen must not re-sort these.
const overdueOrders: OverdueOrder[] = [
  {
    orderId: "o-1",
    orderNumber: 101,
    tableLabel: "T4",
    stationName: "Grill",
    ageMinutes: 2,
    band: "forgotten",
  },
  {
    orderId: "o-2",
    orderNumber: 102,
    tableLabel: null,
    stationName: "Bar",
    ageMinutes: 11,
    band: "overdue",
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getSalesOverview: vi.fn().mockResolvedValue(overview),
    getOverdueOrders: vi.fn().mockResolvedValue({ orders: [] }),
    ...overrides,
  } as unknown as DashboardApi;
}
async function flush(el: OverviewScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
function overdueRows(root: ShadowRoot): NodeListOf<Element> | undefined {
  return root
    .querySelector('wt-data-table[data-test="overdue-table"]')
    ?.shadowRoot?.querySelectorAll("[data-row-key]");
}

afterEach(() => {
  cleanupWidgets();
  for (const key of ["waitron.overview.departments", "waitron.overview.overdue-orders"]) {
    sessionStorage.removeItem(key);
  }
});

describe("dashboard-overview-screen", () => {
  it("keeps one waiting notice as sales arrive before overdue orders", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    let answer!: (value: SalesOverview) => void;
    const sales = new Promise<SalesOverview>((resolve) => {
      answer = resolve;
    });
    const api = stubApi({
      getSalesOverview: () => sales,
      getOverdueOrders: () => new Promise(() => {}),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    const root = el.shadowRoot!;
    await vi.advanceTimersByTimeAsync(5100);
    expect(root.querySelector("[data-test=sales-loading] wt-placeholder")).not.toBeNull();
    expect(root.querySelector("[data-test=overdue-loading] wt-placeholder")).not.toBeNull();
    expect(
      root.querySelector("[data-test=overdue-loading]")!.getBoundingClientRect().top -
        root.querySelector("[data-test=sales-loading]")!.getBoundingClientRect().bottom,
    ).toBeCloseTo(16);
    expect(root.querySelectorAll('[data-stage="waiting"]')).toHaveLength(1);
    answer(overview);
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector("[data-test=takings]")).not.toBeNull();
    expect(root.querySelector("[data-test=sales-loading]")).toBeNull();
    expect(root.querySelector('[data-test=overdue-loading] [data-stage="waiting"]')).not.toBeNull();
  });

  it.each([
    ["en-GB", "Today"],
    ["es-ES", "Hoy"],
    ["ca-ES", "Avui"],
    ["ca-ES-valencia", "Hui"],
  ])("names the venue's current business day after midnight in %s", async (locale, label) => {
    setLocale(locale);
    vi.setSystemTime(new Date("2026-08-30T01:30:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
      api: stubApi(),
    });
    await flush(el);
    const day = el.shadowRoot!.querySelector("[data-test=business-day]");
    expect(day?.textContent?.trim()).toBe(label);
    expect(day?.querySelector("time")?.getAttribute("datetime")).toBe("2026-08-29");
  });

  it.each([
    ["ca-ES", "ca", "o, si encara no en té, al seu", "Avui d’una ullada"],
    ["ca-ES-valencia", "ca-ES-valencia", "o, si encara no en té, al seu", "Hui d’una ullada"],
  ])("opens department Help in %s", async (locale, lang, issued, title) => {
    setHelpMode(false);
    onTestFinished(() => setHelpMode(false));
    setLocale(locale);
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue({
        ...overview,
        departmentTakings: [
          {
            departmentId: "restaurant",
            departmentName: "Restaurant",
            active: true,
            byMethod: [],
            billsClosed: { count: 0, total: "0.00" },
          },
        ],
      }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    const table = root.querySelector('[data-test="department-table"]')!.shadowRoot!;
    expect.soft(root.querySelector("h1")?.textContent?.trim()).toBe(title);
    expect(table.querySelector("thead th")?.textContent?.trim()).toBe("Departament");
    const help = page.getByRole("button", { name: "Ajuda: Per departament", exact: true });
    await expect.element(help).not.toBeInTheDocument();
    expect(
      root.querySelector('[data-test="department-table"]')!.previousElementSibling?.tagName,
    ).toBe("H2");
    setHelpMode(true);
    await userEvent.click(help);
    const bubble = root.querySelector("h2 wt-help-tooltip")!;
    await vi.waitFor(() =>
      expect(bubble.shadowRoot!.querySelector(":popover-open")).not.toBeNull(),
    );
    expect(bubble.textContent).toContain(issued);
    await expect
      .element(page.getByRole("link", { name: "Més informació a la guia" }))
      .toHaveAttribute("href", `/help/${lang}/sales#takings-by-department`);
  });

  it.each(["en-GB", "es-ES"] as const)(
    "shows department cash, card, deferred and closed bills in %s",
    async (locale) => {
      setLocale(locale);
      const api = stubApi({
        getSalesOverview: vi.fn().mockResolvedValue({
          ...overview,
          departmentTakings: [
            {
              departmentId: "restaurant",
              departmentName: "Restaurant",
              active: true,
              byMethod: [],
              billsClosed: { count: 0, total: "0.00" },
            },
            {
              departmentId: null,
              departmentName: null,
              active: null,
              byMethod: [
                { method: "cash", amount: "10.00", tip: "0.00" },
                { method: "card", amount: "20.00", tip: "0.00" },
                { method: "deferred", amount: "30.00", tip: "0.00" },
              ],
              billsClosed: { count: 2, total: "60.00" },
            },
            {
              departmentId: "old-bar",
              departmentName: "Bar",
              active: false,
              byMethod: [],
              billsClosed: { count: 1, total: "5.00" },
            },
          ],
        }),
      });
      const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      await flush(el);
      const root = el.shadowRoot!;
      const table = root.querySelector('wt-data-table[data-test="department-table"]')?.shadowRoot;
      expect(table).toBeDefined();
      const keys = () =>
        [...table!.querySelectorAll("[data-row-key]")].map((row) =>
          row.getAttribute("data-row-key"),
        );
      expect(keys()).toEqual(["old-bar", "restaurant", "unallocated"]);
      const bills = page.elementLocator(table!.querySelector('[data-sort="bills"]')!);
      await userEvent.click(bills);
      expect(keys()).toEqual(["restaurant", "old-bar", "unallocated"]);
      await userEvent.click(bills);
      expect(keys()).toEqual(["old-bar", "restaurant", "unallocated"]);
      await userEvent.click(page.elementLocator(table!.querySelector(".columns-trigger")!));
      expect(
        table!.querySelector(
          `[aria-label="${tableDefaultWords(currentLocale()).hideColumn} ${t("reports.cash")}"]`,
        ),
      ).not.toBeNull();
      expect(root.querySelector('[data-test="departments-empty"]')).toBeNull();
      const row = table!.querySelector('[data-row-key="unallocated"]');
      expect(row).not.toBeNull();
      expect(table!.querySelectorAll("thead th[data-numeric]")).toHaveLength(4);
      const values = [...row!.querySelectorAll("td[data-numeric]")].map((td) =>
        td.textContent?.trim(),
      );
      expect(values).toEqual(
        locale === "en-GB"
          ? ["€10.00", "€20.00", "€30.00", "2 · €60.00"]
          : ["10,00 €", "20,00 €", "30,00 €", "2 · 60,00 €"],
      );
      expect(row!.textContent).toContain(locale === "en-GB" ? "Unallocated" : "Sin asignar");
      expect(table!.querySelector('[data-row-key="old-bar"]')!.textContent).toContain(
        locale === "en-GB" ? "Inactive" : "Inactivo",
      );
    },
  );

  it.each([390, 820])(
    "keeps a long department name beside the last figure at %i px",
    async (width) => {
      const previous = [innerWidth, innerHeight] as const;
      await page.viewport(width, 900);
      try {
        setLocale("es-ES");
        const name = "Winter garden terrace beside the restaurant entrance".repeat(
          width === 390 ? 1 : 4,
        );
        const api = stubApi({
          getSalesOverview: vi.fn().mockResolvedValue({
            ...overview,
            departmentTakings: [
              {
                departmentId: "terrace",
                departmentName: name,
                active: true,
                byMethod: [],
                billsClosed:
                  width === 390
                    ? { count: 53, total: "1790.04" }
                    : { count: 1234, total: "123456.78" },
              },
            ],
          }),
        });
        const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
        if (width === 820) el.style.maxInlineSize = "440px";
        await flush(el);
        const table = el.shadowRoot!.querySelector('[data-test="department-table"]')!.shadowRoot!;
        const scroll = table.querySelector<HTMLElement>(".scroll")!;
        const heading = table.querySelector("thead th")!;
        const label = table.querySelector('tbody th[scope="row"]')!;
        const figure = label.parentElement!.lastElementChild!;
        const start = scroll.getBoundingClientRect().left + scroll.clientLeft;
        scroll.scrollLeft = scroll.scrollWidth;
        expect(scroll.scrollLeft).toBeGreaterThan(0);
        expect(heading.getBoundingClientRect().left).toBeCloseTo(start, 0);
        expect(label.getBoundingClientRect().left).toBeCloseTo(start, 0);
        if (width === 390) expect(label.getBoundingClientRect().width).toBeCloseTo(132, 0);
        expect(label.textContent!.trim()).toBe(name);
        const nameRange = document.createRange();
        nameRange.selectNodeContents(label.querySelector('[part="pinned-label"]')!);
        expect(nameRange.getClientRects().length).toBeGreaterThan(1);
        expect(nameRange.getBoundingClientRect().right).toBeLessThan(
          label.getBoundingClientRect().right,
        );
        expect(figure.textContent!.trim()).toBe(
          width === 390 ? "53 · 1790,04 €" : "1234 · 123.456,78 €",
        );
        expect(figure.getBoundingClientRect().left).toBeGreaterThanOrEqual(
          label.getBoundingClientRect().right,
        );
        expect(figure.getBoundingClientRect().right).toBeLessThanOrEqual(
          scroll.getBoundingClientRect().right + 1,
        );
      } finally {
        await page.viewport(...previous);
      }
    },
  );

  it("loads today's overview on connect and renders the takings totals", async () => {
    const api = stubApi();
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    expect(api.getSalesOverview).toHaveBeenCalledTimes(1);
    expect(
      el.shadowRoot!.querySelector('[data-test="departments-empty"] [role="status"]')?.textContent,
    ).toContain("No hay cobros");
    const root = el.shadowRoot!;
    expect(root.querySelector('[data-test="department-table"]')).toBeNull();
    expect(root.querySelector("[data-test=gross-total]")!.textContent).toBe("1279,50\u00a0€");
    expect(root.querySelector("[data-test=tender-total]")!.textContent).toBe("1234,50\u00a0€");
    expect(root.querySelector("[data-test=tip-total]")!.textContent).toBe("45,00\u00a0€");
  });

  it("writes the takings and the top sellers' totals as English writes euros", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
      api: stubApi(),
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=gross-total]")!.textContent).toBe("€1,279.50");
    expect(root.querySelector("[data-test=tender-total]")!.textContent).toBe("€1,234.50");
    expect(root.querySelector("[data-test=tip-total]")!.textContent).toBe("€45.00");
    const sellers = root.querySelector("[data-test=top-sellers-table]")!.shadowRoot!;
    const cells = (key: string) =>
      [...sellers.querySelectorAll(`[data-row-key="${key}"] td`)].map((cell) =>
        cell.textContent?.trim(),
      );
    expect(cells("seller-row-0")).toEqual(["18", "€36.00"]);
    expect(cells("seller-row-0-variant-1")).toEqual(["8", "€14.00"]);
  });

  it("shows bills closed and the deferred-payment amount apart from the money received", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue({
        ...overview,
        takings: { ...overview.takings, tenderTotal: "330.00" },
        departmentTakings: [],
        closureSummary: {
          billsClosed: { count: 2, total: "320.00" },
          deferredPayments: "220.00",
          received: "110.00",
        },
      }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=bills-closed]")!.textContent).toBe("2 · €320.00");
    expect(root.querySelector("[data-test=deferred-total]")!.textContent).toBe("€220.00");
    expect(root.querySelector("[data-test=tender-total]")!.textContent).toBe("€110.00");
    expect(
      root.querySelector("[data-test=deferred-total]")!.parentElement!.querySelector(".label")!
        .textContent,
    ).toBe("Deferred payment");
  });

  it("renders the record counts", async () => {
    const api = stubApi();
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=count-sales]")!.textContent).toContain("42");
    expect(root.querySelector("[data-test=count-corrections]")!.textContent).toContain("2");
    expect(root.querySelector("[data-test=count-voids]")!.textContent).toContain("1");
  });

  it("renders open-of-total tables", async () => {
    const api = stubApi();
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const text = el.shadowRoot!.querySelector("[data-test=open-tables]")!.textContent ?? "";
    expect(text).toContain("3");
    expect(text).toContain("12");
  });

  it("renders each top-seller row's plain staff name, in server order", async () => {
    const api = stubApi();
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    // The shared table (stable `top-sellers-table` hook) sits inside the overview's `top-sellers` card.
    const card = el.shadowRoot!.querySelector("[data-test=top-sellers]")!;
    expect(card).not.toBeNull();
    expect(card.querySelector("[data-test=top-sellers-table]")).not.toBeNull();
    const sellers = card.querySelector("[data-test=top-sellers-table]")!.shadowRoot!;
    expect(sellers.querySelector("thead th")!.textContent!.trim()).toBe("Producto");
    expect(sellers.querySelector("thead")!.textContent).toContain(t("sales.net"));
    const names = [...sellers.querySelectorAll("[data-test=seller-name]")].map((n) =>
      n.textContent?.trim(),
    );
    expect(names).toEqual(["Coffee with milk", "Croissant"]);
    const variants = [...sellers.querySelectorAll("[data-test=variant-name]")].map(
      (n) => n.textContent,
    );
    expect(variants).toEqual(["Large coffee with milk", "Small coffee with milk"]);
    expect(sellers.querySelector('[data-row-key="seller-row-0-variant-1"]')!.textContent).toContain(
      "14,00\u00a0€",
    );
    expect(sellers.querySelector('[data-row-key="seller-row-1-variant-0"]')).toBeNull();
    // Painted by this screen's styles: the variant's name is indented past its product's.
    const parentIndent = parseFloat(
      getComputedStyle(sellers.querySelector('tbody [part="tree-cell"]')!).paddingLeft,
    );
    const variantIndent = parseFloat(
      getComputedStyle(
        sellers.querySelector('[data-row-key="seller-row-0-variant-0"] [part="tree-cell"]')!,
      ).paddingLeft,
    );
    expect(variantIndent).toBeGreaterThan(parentIndent);
  });

  it("shows the empty prompt when there are no top sellers", async () => {
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue({ ...overview, topSellers: [] }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector('wt-card[data-test="top-sellers"] [role="status"]')?.textContent,
    ).toBe(t("overview.empty_sellers"));
  });

  it("leaves space around the department heading and between the last two reports", async () => {
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
      api: stubApi(),
    });
    await flush(el);
    const root = el.shadowRoot!;
    const departments = root.querySelector("[data-test=departments-empty]")!;
    const heading = departments.previousElementSibling!.getBoundingClientRect();
    const summary = root.querySelector(".cards")!.getBoundingClientRect();
    const sellers = root.querySelector("[data-test=top-sellers]")!.getBoundingClientRect();
    const overdue = root.querySelector("[data-test=overdue]")!.getBoundingClientRect();
    expect.soft(heading.top - summary.bottom).toBeCloseTo(16);
    expect.soft(departments.getBoundingClientRect().top - heading.bottom).toBeCloseTo(8);
    expect(overdue.top - sellers.bottom).toBeCloseTo(16);
  });

  it("shows the first local failure when both reads fail", async () => {
    const failed = vi.fn().mockRejectedValue({ status: 500, code: "server.internal" });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
      api: stubApi({ getSalesOverview: failed, getOverdueOrders: failed }),
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    const alert = root.querySelector("[role=alert]")!;
    expect(alert.textContent).toContain(t("overview.sales_failed"));
    expect(alert.textContent).not.toContain(t("overview.overdue_failed"));
  });

  it("retries sales and overdue orders together, then only the remaining failure", async () => {
    setLocale("en");
    const sales = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(overview);
    let fail!: (error: unknown) => void;
    const pending = new Promise((_, reject) => {
      fail = reject;
    });
    const overdue = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(pending)
      .mockResolvedValue({ orders: overdueOrders });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
      api: stubApi({ getSalesOverview: sales, getOverdueOrders: overdue }),
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    expect(root.querySelector("[data-test=overdue]")).toBeNull();
    expect(root.querySelector("[role=alert]")?.textContent).toContain("Can't reach the box.");
    const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]")!;
    retry().focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => root.querySelector("[data-test=count-sales]")?.textContent)
      .toContain("42");
    expect(retry().hasAttribute("loading")).toBe(true);
    fail({ code: "server.internal" });
    await expect.poll(() => retry().hasAttribute("loading")).toBe(false);
    expect(root.querySelector("[role=alert]")?.textContent).toContain(t("overview.overdue_failed"));
    retry().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeNull();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    expect(sales).toHaveBeenCalledTimes(2);
    expect(overdue).toHaveBeenCalledTimes(3);
    expect(overdueRows(root)?.length).toBeGreaterThan(0);
  });

  it("shows the error banner when the load rejects", async () => {
    const api = stubApi({
      getSalesOverview: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=error]")).not.toBeNull();
    expect((el as unknown as { overviewErrorKey: string | null }).overviewErrorKey).toBe(
      "server.internal",
    );
  });

  it("falls back to server.internal when a thrown error carries no code", async () => {
    const api = stubApi({ getSalesOverview: vi.fn().mockRejectedValue(new Error("network down")) });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    expect((el as unknown as { overviewErrorKey: string | null }).overviewErrorKey).toBe(
      "server.internal",
    );
  });
});

describe("dashboard-overview-screen — overdue orders (KDS order-timing alerts)", () => {
  it("fetches overdue orders on load and renders the count tile + a worst-first list", async () => {
    setLocale("en"); // asserts the literal English copy; afterEach restores es-ES
    const api = stubApi({ getOverdueOrders: vi.fn().mockResolvedValue({ orders: overdueOrders }) });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    expect(api.getOverdueOrders).toHaveBeenCalledTimes(1);

    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=overdue-count]")!.textContent).toContain(
      "2 orders overdue",
    );
    expect(root.querySelector("[data-test=overdue] [role=status]")).toBeNull();

    const card = root.querySelector("wt-card[data-test=overdue]")!;
    expect(card.querySelector("h2")?.textContent).toBe("Orders taking too long");
    const rows = [...(overdueRows(root) ?? [])];
    expect(rows.map((row) => row.getAttribute("data-row-key"))).toEqual(["o-1", "o-2"]);
    // A forgotten order can be younger when stations use different thresholds.
    expect(rows[0]!.textContent).toContain("T4");
    expect(rows[0]!.textContent).toContain("Grill");
    expect(rows[0]!.querySelector("[data-numeric]")!.textContent!.trim()).toBe("2");
    expect(rows[0]!.lastElementChild!.textContent).toContain("Forgotten");
    // A bare walk-up (no table) renders the em-dash placeholder.
    expect(rows[1]!.textContent).toContain("—");
    expect(rows[1]!.textContent).toContain("Bar");
    expect(rows[1]!.textContent).toContain("11");
    expect(rows[1]!.lastElementChild!.textContent).toContain("Overdue");
    const table = card.querySelector('wt-data-table[data-test="overdue-table"]')!.shadowRoot!;
    const age = page.elementLocator(table.querySelector('[data-sort="age"]')!);
    await userEvent.click(age);
    expect(overdueRows(root)?.[0]?.getAttribute("data-row-key")).toBe("o-1");
    await userEvent.click(age);
    expect([...overdueRows(root)!].map((row) => row.getAttribute("data-row-key"))).toEqual([
      "o-2",
      "o-1",
    ]);
    await userEvent.click(page.elementLocator(table.querySelector(".columns-trigger")!));
    expect(
      [...table.querySelectorAll("[data-column]")].map((input) =>
        input.getAttribute("data-column"),
      ),
    ).toEqual(["station", "band"]);
  });

  it("shows overdue orders in Spanish and sorts Status by urgency", async () => {
    setLocale("es-ES");
    const api = stubApi({ getOverdueOrders: vi.fn().mockResolvedValue({ orders: overdueOrders }) });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=overdue-count]")!.textContent).toBe(
      "2 pedidos con retraso",
    );
    const status = root
      .querySelector("[data-test=overdue-table]")!
      .shadowRoot!.querySelector('[data-sort="band"]')!;
    await userEvent.click(page.elementLocator(status));
    expect(overdueRows(root)?.[1]?.lastElementChild?.textContent?.trim()).toBe("Con retraso");
  });

  it("says no order is «con retraso» in Spanish when none is overdue", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=overdue] [role=status]")!.textContent).toBe(
      "Ningún pedido con retraso",
    );
  });

  it.each([
    ["eu-ES", 1, "Eskaera bat atzeratuta"],
    ["eu-ES", 2, "2 eskaera atzeratuta"],
    ["en", 1, "1 order overdue"],
    ["en", 2, "2 orders overdue"],
    ["es-ES", 1, "1 pedido con retraso"],
    ["es-ES", 2, "2 pedidos con retraso"],
    ["ca-ES", 1, "1 comanda amb retard"],
    ["ca-ES", 2, "2 comandes amb retard"],
    ["ca-ES-valencia", 1, "1 comanda amb retard"],
    ["ca-ES-valencia", 2, "2 comandes amb retard"],
  ] as const)("in %s counts %i late order(s) as «%s»", async (locale, count, expected) => {
    setLocale(locale);
    const api = stubApi({
      getOverdueOrders: vi.fn().mockResolvedValue({ orders: overdueOrders.slice(0, count) }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=overdue-count]")!.textContent).toBe(expected);
  });

  it.each([
    ["eu-ES", "Ez dago atzeratutako eskaerarik"],
    ["en", "No overdue orders"],
    ["es-ES", "Ningún pedido con retraso"],
  ] as const)("in %s shows no count and «%s» for no late orders", async (locale, expected) => {
    setLocale(locale);
    const api = stubApi({ getOverdueOrders: vi.fn().mockResolvedValue({ orders: [] }) });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=overdue-count]")).toBeNull();
    const message = root.querySelector("[data-test=overdue] [role=status]")!;
    expect(message.textContent).toBe(expected);
    expect(getComputedStyle(message).textAlign).toBe("center");
  });

  it("shows a calm zero-state when there are no overdue orders", async () => {
    const api = stubApi({ getOverdueOrders: vi.fn().mockResolvedValue({ orders: [] }) });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=overdue] [role=status]")).not.toBeNull();
    expect(root.querySelector("[data-test=overdue-count]")).toBeNull();
    expect(root.querySelector("[data-test=overdue-table]")).toBeNull();
  });

  it("stops both live reads when detached", async () => {
    vi.useFakeTimers();
    try {
      const liveData = new LiveData();
      const api = stubApi({ liveData });
      const { host } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      expect(api.getOverdueOrders).toHaveBeenCalledTimes(1);
      expect(api.getSalesOverview).toHaveBeenCalledTimes(1);
      expect(liveData.interests).not.toEqual([]);

      host.remove();
      expect(liveData.interests).toEqual([]);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(api.getOverdueOrders).toHaveBeenCalledTimes(1);
      expect(api.getSalesOverview).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("(b) sets the OVERDUE note when a polled refetch rejects, then CLEARS it once a later tick recovers — the overview is unaffected throughout", async () => {
    vi.useFakeTimers();
    try {
      const getOverdueOrders = vi
        .fn()
        .mockResolvedValueOnce({ orders: overdueOrders }) // the initial connect-time load succeeds
        .mockRejectedValueOnce({ code: "server.internal" }) // the first poll tick fails
        .mockResolvedValue({ orders: [] }); // every poll tick after that recovers
      const api = stubApi({ liveData: new LiveData(), getOverdueOrders });
      const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      const root = el.shadowRoot!;
      const state = () =>
        el as unknown as { overviewErrorKey: string | null; overdueErrorKey: string | null };
      expect(state().overdueErrorKey).toBeNull();
      expect(state().overviewErrorKey).toBeNull();

      await vi.advanceTimersByTimeAsync(30_000); // first tick: fails
      expect(state().overdueErrorKey).toBe("server.internal");
      expect(root.querySelector("[data-test=overdue-error]")).not.toBeNull();
      expect(overdueRows(root)).toHaveLength(2);
      expect(state().overviewErrorKey).toBeNull();
      expect(root.querySelector("[data-test=error]")).toBeNull();

      await vi.advanceTimersByTimeAsync(30_000); // second tick: recovers
      expect(state().overdueErrorKey).toBeNull();
      expect(root.querySelector("[data-test=overdue-error]")).toBeNull();
      expect(state().overviewErrorKey).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("(a) an overview error is NOT cleared by a later overdue poll tick that succeeds", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi({
        liveData: new LiveData(),
        getSalesOverview: vi.fn().mockRejectedValue({ code: "server.internal" }),
        getOverdueOrders: vi.fn().mockResolvedValue({ orders: overdueOrders }),
      });
      const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      const root = el.shadowRoot!;
      const state = () =>
        el as unknown as { overviewErrorKey: string | null; overdueErrorKey: string | null };
      expect(state().overviewErrorKey).toBe("server.internal");
      expect(root.querySelector("[data-test=error]")).not.toBeNull();

      await vi.advanceTimersByTimeAsync(30_000); // an overdue poll tick — succeeds
      expect(state().overdueErrorKey).toBeNull(); // the tick itself succeeded
      // The overview's error is UNCHANGED by that unrelated success: a single shared `errorKey` would
      // have been cleared here.
      expect(state().overviewErrorKey).toBe("server.internal");
      expect(root.querySelector("[data-test=error]")).not.toBeNull();
      expect(overdueRows(root)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("(b-init) a failing overdue-orders fetch on initial load leaves the sales-overview tiles rendered, with its own retry panel", async () => {
    const api = stubApi({
      getOverdueOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=gross-total]")!.textContent).toContain("1279,50\u00a0€");
    expect(root.querySelector("[data-test=count-sales]")!.textContent).toContain("42");
    expect(root.querySelector("[data-test=top-sellers]")).not.toBeNull();
    expect(root.querySelector("[data-test=error]")).toBeNull();
    expect(root.querySelector("[data-test=overdue-count]")).toBeNull();
    expect(root.querySelector("[data-test=overdue-table]")).toBeNull();
    expect(root.querySelector("[data-test=overdue] [role=status]")).toBeNull();
    expect(root.querySelector("[data-test=overdue-error]")).not.toBeNull();
    const panel = root.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
    expect(root.querySelector("time")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.top,
    );
    expect(root.querySelector(".cards")!.getBoundingClientRect().top - panel.bottom).toBe(12);
    expect((el as unknown as { overviewErrorKey: string | null }).overviewErrorKey).toBeNull();
    expect((el as unknown as { overdueErrorKey: string | null }).overdueErrorKey).toBe(
      "server.internal",
    );
  });

  it("(vice versa) a failing sales-overview fetch on initial load leaves the overdue tile rendered, without an overdue failure", async () => {
    const api = stubApi({
      getSalesOverview: vi.fn().mockRejectedValue({ code: "server.internal" }),
      getOverdueOrders: vi.fn().mockResolvedValue({ orders: overdueOrders }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    // The overdue tile still renders its full list, even though the sales overview failed — and
    // carries no error note of its own, since ITS fetch succeeded.
    expect(overdueRows(root)).toHaveLength(2);
    expect(root.querySelector("[data-test=overdue] [role=status]")).toBeNull();
    expect(root.querySelector("[data-test=overdue-error]")).toBeNull();
    // The sales-overview cards never got data to show — but the OVERALL screen doesn't crash and
    // the failure is surfaced via the TOP banner (the overview's own error).
    expect(root.querySelector("[data-test=takings]")).toBeNull();
    expect(root.querySelector("[data-test=error]")).not.toBeNull();
    expect((el as unknown as { overviewErrorKey: string | null }).overviewErrorKey).toBe(
      "server.internal",
    );
    expect((el as unknown as { overdueErrorKey: string | null }).overdueErrorKey).toBeNull();
  });

  it("hides the empty overdue state when the sales overview read fails", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getSalesOverview: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=error]")).not.toBeNull();
    expect(root.querySelector("[data-test=overdue]")).toBeNull();
  });

  it("hides a previously empty overdue state when the overdue read fails", async () => {
    vi.useFakeTimers();
    try {
      const getOverdueOrders = vi
        .fn()
        .mockResolvedValueOnce({ orders: [] })
        .mockRejectedValue({ code: "server.internal" });
      const api = stubApi({ liveData: new LiveData(), getOverdueOrders });
      const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      const root = el.shadowRoot!;
      expect(root.querySelector("[data-test=overdue] [role=status]")).not.toBeNull();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(root.querySelector("[data-test=overdue-error]")).not.toBeNull();
      expect(root.querySelector("[data-test=overdue] [role=status]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("(c) the two error fields are fully independent — neither fetch's outcome ever touches the other's error key", async () => {
    // Direction 1: overdue fails, overview succeeds → the overview error key is NEVER set.
    {
      const api = stubApi({
        getOverdueOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      const { el, host } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      await flush(el);
      expect((el as unknown as { overviewErrorKey: string | null }).overviewErrorKey).toBeNull();
      expect((el as unknown as { overdueErrorKey: string | null }).overdueErrorKey).toBe(
        "server.internal",
      );
      host.remove();
    }
    // Direction 2: overview fails, overdue succeeds → the overdue error key is NEVER set.
    {
      const api = stubApi({
        getSalesOverview: vi.fn().mockRejectedValue({ code: "server.internal" }),
      });
      const { el, host } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
      await flush(el);
      expect((el as unknown as { overdueErrorKey: string | null }).overdueErrorKey).toBeNull();
      expect((el as unknown as { overviewErrorKey: string | null }).overviewErrorKey).toBe(
        "server.internal",
      );
      host.remove();
    }
  });
});

it("updates today's sales cards after a sale elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
  await vi.waitFor(() => expect(api.getSalesOverview).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 0));
  vi.mocked(api.getSalesOverview).mockResolvedValue({
    ...overview,
    counts: { ...overview.counts, sales: 101 },
  });
  liveData.invalidate([{ type: "sales", id: "new-sale" }]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=count-sales]")?.textContent).toContain("101"),
  );
});

it.each(["dining_tables", "floor_zones"])(
  "refreshes open tables after %s changes",
  async (type) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", { api });
    await flush(el);
    vi.mocked(api.getSalesOverview).mockResolvedValue({
      ...overview,
      openTables: { open: 1, total: 5 },
    });
    liveData.invalidate([{ type, id: "changed" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=open-tables]")?.textContent).toContain(
        "1 / 5",
      ),
    );
    expect(api.getSalesOverview).toHaveBeenCalledTimes(2);
  },
);

describe.each(["light", "dark"] as const)("overview card layout (%s)", (theme) => {
  it.each([
    ["en-GB", 1280],
    ["es-ES", 1280],
    ["en-GB", 1600],
    ["es-ES", 1600],
    ["en-GB", 900],
    ["es-ES", 900],
    ["en-GB", 390],
    ["es-ES", 390],
  ] as const)("fills each card's grid cell in %s at %i px", async (locale, width) => {
    const previous = [innerWidth, innerHeight] as const;
    await page.viewport(width, 1000);
    try {
      setLocale(locale);
      const { el } = await mountWidget<OverviewScreen>(
        "dashboard-overview-screen",
        { api: stubApi() },
        theme,
      );
      await flush(el);
      const cards = [
        ...el.shadowRoot!.querySelectorAll<HTMLElement>(".cards > wt-card, .top-sellers"),
      ];
      expect(cards).toHaveLength(4);
      await Promise.all(
        cards.map(
          (card) => (card as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete,
        ),
      );
      await document.fonts.ready;
      const painted = cards.map((card) =>
        card.shadowRoot!.querySelector(".card")!.getBoundingClientRect(),
      );
      if (width >= 900) {
        const firstRow = painted.slice(0, 3);
        for (const box of firstRow) {
          expect(box.top).toBeCloseTo(painted[0]!.top, 1);
          expect(box.bottom).toBeCloseTo(painted[0]!.bottom, 1);
        }
        expect(painted[3]!.top).toBeGreaterThan(painted[0]!.bottom);
        const grid = el.shadowRoot!.querySelector(".cards")!.getBoundingClientRect();
        expect(painted[0]!.left).toBeCloseTo(grid.left, 1);
        expect(painted[2]!.right).toBeCloseTo(grid.right, 1);
      } else {
        for (let i = 1; i < painted.length; i++) {
          expect(painted[i]!.top).toBeGreaterThan(painted[i - 1]!.bottom);
        }
      }
      for (const [index, card] of cards.entries()) {
        const host = card.getBoundingClientRect();
        expect(painted[index]!.height).toBeGreaterThan(0);
        expect(painted[index]!.bottom).toBeCloseTo(host.bottom, 1);
        expect(painted[index]!.right).toBeLessThanOrEqual(innerWidth);
      }
    } finally {
      await page.viewport(...previous);
    }
  });
});

describe.each(["light", "dark"] as const)("top-seller name overflow (%s)", (theme) => {
  it.each([
    ["en-GB", 1280],
    ["es-ES", 1280],
    ["en-GB", 390],
    ["es-ES", 390],
  ] as const)("truncates names and retains hover text in %s at %i px", async (locale, width) => {
    const previous = [innerWidth, innerHeight] as const;
    await page.viewport(width, 1000);
    try {
      setLocale(locale);
      const productName = "SupercalifragilisticexpialidociousChocolate";
      const variantName = "SupercalifragilisticexpialidociousChocolateFamily";
      const { el } = await mountWidget<OverviewScreen>(
        "dashboard-overview-screen",
        {
          api: stubApi({
            getSalesOverview: vi.fn().mockResolvedValue({
              ...overview,
              topSellers: [
                {
                  name: productName,
                  quantity: "99999",
                  total: "99999.99",
                  variants: [{ name: variantName, quantity: "88888", total: "88888.88" }],
                },
                {
                  name: "Handmade chicken croquettes",
                  quantity: "55555",
                  total: "55555.55",
                  variants: [],
                },
              ],
            }),
          }),
        },
        theme,
      );
      await flush(el);
      const card = el.shadowRoot!.querySelector<HTMLElement>("[data-test=top-sellers]")!;
      card.style.maxWidth = "300px";
      await (card as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      await document.fonts.ready;
      expect(innerWidth).toBe(width);
      const surface = card.shadowRoot!.querySelector<HTMLElement>(".card")!;
      const cardBox = surface.getBoundingClientRect();
      const padding = getComputedStyle(surface);
      const sellers = card.querySelector("[data-test=top-sellers-table]")!.shadowRoot!;
      const table = sellers.querySelector("table")!;
      const tableBox = table.getBoundingClientRect();
      expect(tableBox.left).toBeGreaterThanOrEqual(cardBox.left + parseFloat(padding.paddingLeft));
      expect(tableBox.right).toBeLessThanOrEqual(cardBox.right - parseFloat(padding.paddingRight));
      expect(cardBox.right).toBeLessThanOrEqual(innerWidth);
      const ordinaryName = sellers.querySelector<HTMLElement>(
        '[data-row-key="seller-row-1"] [data-test=seller-name]',
      )!;
      expect(ordinaryName.textContent).toBe("Handmade chicken croquettes");
      expect(ordinaryName.title).toBe("Handmade chicken croquettes");
      const range = document.createRange();
      range.selectNodeContents(ordinaryName);
      const tops = [...range.getClientRects()].map((box) => box.top);
      expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(0);
      expect(ordinaryName.scrollWidth).toBeLessThanOrEqual(ordinaryName.clientWidth);
      const names = [
        sellers.querySelector<HTMLElement>("[data-test=seller-name]")!,
        sellers.querySelector<HTMLElement>("[data-test=variant-name]")!,
      ];
      for (const [index, name] of names.entries()) {
        expect(name.textContent).toBe([productName, variantName][index]);
        expect(name.title).toBe([productName, variantName][index]);
        const word = name.querySelector<HTMLElement>('[part="seller-word"]')!;
        const style = getComputedStyle(word);
        expect(style.textOverflow).toBe("ellipsis");
        expect(style.whiteSpace).toBe("nowrap");
        expect(style.overflowX).toBe("hidden");
        expect(word.clientWidth).toBeGreaterThan(0);
        expect(word.scrollWidth).toBeGreaterThan(word.clientWidth);
      }
      const numbers = [...table.querySelectorAll<HTMLElement>("td")];
      expect(numbers.map((cell) => cell.textContent?.trim())).toEqual(
        locale === "en-GB"
          ? ["99999", "€99,999.99", "88888", "€88,888.88", "55555", "€55,555.55"]
          : ["99999", "99.999,99\u00a0€", "88888", "88.888,88\u00a0€", "55555", "55.555,55\u00a0€"],
      );
      for (const number of numbers) {
        expect(number.scrollWidth).toBeLessThanOrEqual(number.clientWidth);
      }
    } finally {
      await page.viewport(...previous);
    }
  });
});

it.each([1280, 985, 390])(
  "keeps ordinary top-seller words whole at %i CSS pixels",
  async (width) => {
    const previous = [innerWidth, innerHeight] as const;
    await page.viewport(width, 1000);
    try {
      const { el } = await mountWidget<OverviewScreen>("dashboard-overview-screen", {
        api: stubApi({
          getSalesOverview: vi.fn().mockResolvedValue({
            ...overview,
            topSellers: [
              { name: "Octopus", quantity: "12.000", total: "240.00", variants: [] },
              { name: "Croquettes", quantity: "36.000", total: "108.00", variants: [] },
            ],
          }),
        }),
      });
      await flush(el);
      await document.fonts.ready;
      const sellers = el.shadowRoot!.querySelector("[data-test=top-sellers-table]")!.shadowRoot!;
      const words = [...sellers.querySelectorAll<HTMLElement>('[part="seller-word"]')];
      expect(words.map((word) => word.textContent)).toEqual(["Octopus", "Croquettes"]);
      for (const word of words)
        expect(word.scrollWidth, word.textContent!).toBeLessThanOrEqual(word.clientWidth);
    } finally {
      await page.viewport(...previous);
    }
  },
);
