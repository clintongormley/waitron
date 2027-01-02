import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { pressOnBox } from "../testing/phone-press.js";
import { formatVenueZone, LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  dateFilter,
  dateFilterField,
  mountWidget,
  openCustomDates,
} from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { DailyCloseDto, SalesOverview, SalesPeriodDto } from "../api/reporting-api.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { galicianSales } from "../i18n/strings/sales-gl.js";
import { catalanSales } from "../i18n/strings/sales.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { today } from "../date-utils.js";
import { SalesScreen } from "./dashboard-sales-screen.js";
import type { WtButton } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const close: DailyCloseDto = {
  overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
  outsidePayments: [],
  timeZone: "Europe/Madrid",
  businessDay: "2026-08-29",
  vat: {
    byRate: [
      { rate: "21.00", base: "100.00", tax: "21.00" },
      { rate: "10.00", base: "50.00", tax: "5.00" },
    ],
    baseTotal: "150.00",
    taxTotal: "26.00",
    grossTotal: "176.00",
  },
  cash: {
    byOrigin: [
      {
        source: "device",
        deviceId: "device-1",
        deviceName: "Bar 1",
        byMethod: [
          { method: "cash", amount: "80.00", tip: "5.00" },
          { method: "card", amount: "96.00", tip: "3.00" },
        ],
        cashTakings: "80.00",
      },
    ],
    tenderTotal: "176.00",
    tipTotal: "8.00",
  },
  departmentTakings: [],
  closureSummary: {
    billsClosed: { count: 10, total: "176.00" },
    deferredPayments: "0.00",
    received: "176.00",
  },
  counts: { sales: 10, corrections: 1, voids: 2 },
  topSellers: [
    {
      name: "Coffee",
      quantity: "5",
      total: "10.00",
      variants: [
        { name: "Double", quantity: "3", total: "7.50" },
        { name: "Single", quantity: "2", total: "2.50" },
      ],
    },
  ],
};

const period: SalesPeriodDto = {
  overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
  from: "2026-08-01",
  to: "2026-08-29",
  vat: {
    byRate: [{ rate: "21.00", base: "1000.00", tax: "210.00" }],
    baseTotal: "1000.00",
    taxTotal: "210.00",
    grossTotal: "1210.00",
  },
  topSellers: [
    { name: "Croquette", quantity: "40", total: "80.00", variants: [] },
    { name: "Omelette", quantity: "12", total: "36.00", variants: [] },
  ],
};

function overview(businessDay: string): SalesOverview {
  return {
    businessDay,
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
  };
}

const failedRead = "[data-first-read-failed]";
const reportPanel = `.read-kept > ${failedRead}`;
const reportTitle = `${reportPanel} [data-danger-title]`;
const reportCode = (el: SalesScreen) =>
  codeOf((el as unknown as { errorKey: { error: unknown } }).errorKey.error);

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getSalesOverview: vi.fn().mockResolvedValue(overview(today())),
    getDailyClose: vi.fn().mockResolvedValue(close),
    getSalesPeriod: vi.fn().mockResolvedValue(period),
    getCategorySales: vi.fn().mockResolvedValue({
      mode: "at_time_of_sale",
      tree: [],
      gross: "0.00",
      net: "0.00",
      grossComplete: true,
      linesWithoutGross: 0,
    }),
    getReportPrinters: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as DashboardApi;
}
async function flush(el: SalesScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
async function setDate(el: SalesScreen, field: "from" | "to", value: string): Promise<void> {
  await openCustomDates(el);
  const input = dateFilterField(el, field);
  input.value = value;
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}
function reportRoot(
  root: ShadowRoot,
  report: "tips" | "overpaid" | "tender" | "vat" | "department" | "top-sellers",
): ShadowRoot {
  return root.querySelector(`wt-data-table[data-test=${report}-table]`)!.shadowRoot!;
}
afterEach(() => {
  cleanupWidgets();
  for (const key of [
    "waitron.sales.tender",
    "waitron.sales.tips",
    "waitron.sales.overpaid",
    "waitron.sales.vat",
    "waitron.sales.outside-payments",
  ]) {
    localStorage.removeItem(`${key}:columns`);
    sessionStorage.removeItem(key);
  }
  setLocale("es-ES"); // restore the shipped default (a test switches it)
  vi.useRealTimers();
});

function bannerLinks(root: ShadowRoot) {
  return [...root.querySelectorAll("wt-banner")].flatMap((banner) =>
    [...banner.shadowRoot!.querySelectorAll('[part="action"]')].flatMap((action) =>
      [...action.shadowRoot!.querySelectorAll("a[href]")].map((link) => ({
        href: link.getAttribute("href"),
        label: action.textContent,
      })),
    ),
  );
}

describe("dashboard-sales-screen", () => {
  it("explains tips on the running day without a table or warning", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({ ...close, tipShares: "running" }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      canExport: true,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.textContent).toContain("This business day has not ended.");
    expect(root.querySelector('[data-test="tips-table"], wt-banner')).toBeNull();
  });

  it.each([true, false])("tip warning links (several departments: %s)", async (multi) => {
    setLocale("en-GB");
    const tipShares = {
      missingTimes: 1,
      firstMissing: { personId: "ana", date: "2030-06-11" },
      multipleDepartments: multi,
      unchosen: [{ department: "Deli", from: null }],
      rows: [
        {
          departmentId: "d",
          department: "Deli",
          personId: null,
          name: null,
          minutes: null,
          cents: 800,
        },
      ],
    };
    const api = stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, tipShares }) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      canExport: true,
      canViewHours: true,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.textContent).toContain("Clock times are missing for 1 shift.");
    expect(root.textContent).toContain(
      multi ? "Who gets the tips in Deli is not chosen." : "Who gets the tips is not chosen.",
    );
    expect(reportRoot(root, "tips").textContent).not.toContain("Hours");
    expect(reportRoot(root, "tips").textContent!.includes("Deli")).toBe(multi);
    const links = () => bannerLinks(root).map((link) => link.href);
    expect(links()).toEqual(["/hours/person/ana/day/2030-06-11"]);
    el.canViewHours = false;
    el.canConfigureTips = true;
    await flush(el);
    expect(links()).toEqual(["/venue-settings/view/venue"]);
    expect(bannerLinks(root)[0]?.label).toContain("Choose");
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    expect(root.textContent).not.toContain("Tips by person");
    expect(links()).toEqual([]);
  });

  it("lists tips for Runner 6 before Runner 12, and Bar 6 before Bar 12 across the top", async () => {
    setLocale("en-GB");
    const rows = [12, 6].map((number) => ({
      departmentId: `d${number}`,
      department: `Bar ${number}`,
      personId: `p${number}`,
      name: `Runner ${number}`,
      minutes: 60,
      cents: 100,
    }));
    const unshared = { ...rows[0]!, personId: null, name: null, minutes: null };
    const tipShares = {
      missingTimes: 0,
      multipleDepartments: true,
      unchosen: [],
      rows: [unshared, ...rows],
    };
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, tipShares }) }),
      canExport: true,
    });
    await flush(el);
    const table = reportRoot(el.shadowRoot!, "tips");
    const names = Array.from(table.querySelectorAll('tbody [part="pinned-label"]'), (name) =>
      name.textContent.trim(),
    );
    expect.soft(names.slice(0, 3)).toEqual(["Runner 6", "Runner 12", "Not shared out"]);
    const headings = Array.from(table.querySelectorAll("thead th"), (th) => th.textContent.trim());
    expect(headings.filter((heading) => heading.startsWith("Bar"))).toEqual(["Bar 6", "Bar 12"]);
  });

  it("shows counted hours for a day and totals each person's tips across departments for a range", async () => {
    setLocale("en-GB");
    const deli = {
      departmentId: "d",
      department: "Deli",
      personId: "a",
      name: "Ana",
      minutes: 270,
      cents: 800,
    };
    const tipShares = {
      rows: [deli],
      missingTimes: 0,
      unchosen: [{ department: "Deli", from: "2030-06-05", editable: true }],
      multipleDepartments: false,
    };
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({ ...close, tipShares }),
      getSalesPeriod: vi.fn().mockResolvedValue({
        ...period,
        tipShares: {
          ...tipShares,
          counted: { from: "2030-06-01", to: "2030-06-14" },
          unchosen: [{ department: "Deli", from: "2030-06-05", editable: false }],
          multipleDepartments: true,
          rows: [
            deli,
            { ...deli, departmentId: "r", department: "Restaurant", minutes: 0, cents: -125 },
            { ...deli, personId: null, name: null, minutes: null, cents: 200 },
          ],
        },
      }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      canConfigureTips: true,
      canExport: true,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.textContent).toContain("Tips by person");
    expect(root.textContent).toContain("Tips before 5 Jun 2030 are not shared out.");
    expect(bannerLinks(root)[0]?.label).toContain("Change");
    const figures = () => reportRoot(root, "tips").textContent!.replace(/\s+/g, " ");
    expect(figures()).toMatch(/Person.*Hours.*Tips.*Ana.*4 h 30 min.*8[.]00/);
    expect(reportRoot(root, "tips").querySelector(".columns-trigger")).not.toBeNull();
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    const title = "Tips by person · 1 – 14 Jun 2030";
    expect(
      root
        .querySelector('[data-test="tips-table"]')
        ?.getAttribute("aria-label")
        ?.replace(/\s/g, " "),
    ).toBe(title);
    expect(root.textContent?.replace(/\s/g, " ")).toContain(title);
    expect(root.textContent).toContain("Tips in Deli before 5 Jun 2030 are not shared out.");
    expect(bannerLinks(root)).toHaveLength(0);
    expect(figures()).toMatch(
      /Person.*Tips.*Deli.*Restaurant.*Ana.*6[.]75.*8[.]00.*4 h 30 min.*1[.]25.*Not shared out.*2[.]00.*Total.*8[.]75.*10[.]00/,
    );
    expect(reportRoot(root, "tips").querySelectorAll('[part="tip-hours"]')).toHaveLength(1);
    const table = reportRoot(root, "tips");
    await userEvent.click(page.elementLocator(table.querySelector(".columns-trigger")!));
    await userEvent.click(
      page.elementLocator(table.querySelector('[data-column-row="department-d"] .eye-toggle')!),
    );
    expect(localStorage.getItem("waitron.sales.tips:columns")).toContain("department-d");
    expect(table.querySelector('[part="tip-hours"]')).toBeNull();
    expect(figures()).toMatch(/Total.*8[.]75/);
    el.canExport = false;
    await el.updateComplete;
    expect(root.querySelector("[data-test=tips-table]")).toBeNull();
  });

  it("shows the Galician report and accountant download names", async () => {
    setLocale("gl-ES");
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi(),
      canExport: true,
    });
    await flush(el);
    await expect.element(page.getByRole("heading", { name: "Vendas e cobramentos" })).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: galicianSales["sales.export_accountant"] }))
      .toBeVisible();
  });

  it("labels the Basque takings table and accountant download", async () => {
    setLocale("eu-ES");
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi(),
      canExport: true,
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=tender-table]")?.getAttribute("aria-label")).toBe(
      "Kobrantzak gailuka",
    );
    await expect
      .element(page.getByRole("button", { name: "Deskargatu kontabilitaterako (XLSX)" }))
      .toBeVisible();
  });

  it("shows Catalan headings for one trading day and a custom period", async () => {
    setLocale("ca-ES");
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("h1")?.textContent?.trim()).toBe("Vendes i cobraments");
    expect(root.querySelector("[data-test=tender-table]")?.getAttribute("aria-label")).toBe(
      "Cobraments per dispositiu",
    );

    await setDate(el, "to", "2030-06-15");
    await flush(el);
    expect(
      root.querySelector("[data-test=period] [data-test=vat-table]")?.getAttribute("aria-label"),
    ).toBe(catalanSales["sales.vat_title"]);
  });

  it("sorts outside payments by bill, actual payment time, terminal, reference and refunded amount", async () => {
    const payment = {
      id: "earlier",
      workingOrderId: "bill-1",
      orderNumber: 108,
      saleId: "sale-1",
      invoiceNumber: "A/8",
      nodeId: "box-1",
      amount: "150.00",
      refunded: "125.50",
      settledAt: "2026-11-02T18:00:00.000Z",
      externalProvider: "other",
      externalMachine: "Terrace",
      externalRef: "001",
      state: "partially_refunded",
    } satisfies DailyCloseDto["outsidePayments"][number];
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi({
        getDailyClose: vi.fn().mockResolvedValue({
          ...close,
          outsidePayments: [
            payment,
            {
              ...payment,
              id: "later",
              workingOrderId: "bill-2",
              saleId: "sale-2",
              invoiceNumber: "A/9",
              orderNumber: 99,
              settledAt: "2026-11-03T08:00:00.000Z",
              externalMachine: "Bar",
              externalRef: "002",
              refunded: "9.00",
            },
          ],
        }),
      }),
    });
    await flush(el);
    const details = el.shadowRoot!.querySelector(
      'wt-data-table[data-test="outside-payments"]',
    )!.shadowRoot!;
    for (const [column, first, second] of [
      ["bill", "later", "earlier"],
      ["time", "earlier", "later"],
      ["machine", "later", "earlier"],
      ["operation", "earlier", "later"],
      ["refunded", "later", "earlier"],
    ]) {
      await userEvent.click(page.elementLocator(details.querySelector(`[data-sort="${column}"]`)!));
      expect(
        [...details.querySelectorAll("[data-row-key]")].map((row) =>
          row.getAttribute("data-row-key"),
        ),
      ).toEqual([first, second]);
    }
  });

  it.each(["en-GB", "es-ES"])(
    "shows recorded outside payment details without changing totals (%s)",
    async (locale) => {
      setLocale(locale);
      const payment = {
        id: "p1",
        workingOrderId: "bill-1",
        orderNumber: 77,
        saleId: "sale-1",
        invoiceNumber: "A/1",
        nodeId: "box-1",
        amount: "12.34",
        refunded: "3.03",
        settledAt: "2026-11-03T12:00:00.000Z",
        externalProvider: "other",
        externalMachine: "Backup 001",
        externalRef: "00042",
        state: "partially_refunded",
      } satisfies DailyCloseDto["outsidePayments"][number];
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
        api: stubApi({
          getDailyClose: vi.fn().mockResolvedValue({
            ...close,
            outsidePayments: [
              { ...payment, id: "p2", amount: "10002.34", orderNumber: 78, refunded: "0.00" },
              payment,
            ],
          }),
        }),
      });
      await flush(el);
      const root = el.shadowRoot!;
      const details = root.querySelector('wt-data-table[data-test="outside-payments"]')?.shadowRoot;
      expect(details).toBeDefined();
      expect(
        root.querySelector("[data-test=outside-payments]")?.previousElementSibling?.tagName,
      ).toBe("H2");
      expect(details!.querySelector('[data-sort="time"]')!.textContent!.trim()).toBe(
        locale === "en-GB"
          ? "Paid at (Central European Time)"
          : `Pagado el (${formatVenueZone("Europe/Madrid", "es-ES")})`,
      );
      const row = details!.querySelector('[data-row-key="p1"]')!;
      expect(
        [...details!.querySelectorAll("thead th[data-numeric]")].map((cell) =>
          cell.getAttribute("part"),
        ),
      ).toEqual(["column-amount", "column-refunded"]);
      expect(row.querySelectorAll("td[data-numeric]")).toHaveLength(2);
      const text = row.textContent!;
      for (const value of ["#77", "A/1", "Backup 001", "00042", "12.34", "3.03"]) {
        expect(text.replaceAll(",", ".")).toContain(value);
      }
      expect(text).toContain("13:00");
      expect(details!.querySelector("thead th:last-child button")!.textContent!.trim()).toBe(
        locale === "en-GB" ? "Successful refunds" : "Reembolsos completados",
      );
      expect(row.querySelector('th[scope="row"] [title="bill-1"]')).not.toBeNull();
      expect(text).toContain(
        locale === "en-GB" ? "Paid outside Waitron" : "Cobrado fuera de Waitron",
      );
      expect(text).toContain(
        locale === "en-GB" ? "Partially refunded" : "Reembolsado parcialmente",
      );
      const paymentKeys = () =>
        [...details!.querySelectorAll("[data-row-key]")].map((row) =>
          row.getAttribute("data-row-key"),
        );
      expect(paymentKeys()).toEqual(["p2", "p1"]);
      await userEvent.click(page.elementLocator(details!.querySelector('[data-sort="amount"]')!));
      expect(paymentKeys()).toEqual(["p1", "p2"]);
      await userEvent.click(page.elementLocator(details!.querySelector(".columns-trigger")!));
      expect(details!.querySelector("[data-column=amount], [data-column=refunded]")).toBeNull();
      expect(
        details!.querySelector(
          `[aria-label="${tableDefaultWords(currentLocale()).hideColumn} ${t("sales.outside_source")}"]`,
        ),
      ).not.toBeNull();
      expect(
        reportRoot(root, "tender")
          .querySelector("tfoot td:nth-last-child(2)")!
          .textContent!.trim()
          .replaceAll(",", "."),
      ).toContain("176.00");
    },
  );

  it("shows department subtotals beside the retained till breakdown", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({
        ...close,
        departmentTakings: [
          {
            departmentId: "dining",
            departmentName: "Dining",
            active: true,
            byMethod: [
              { method: "cash", amount: "80.00", tip: "5.00" },
              { method: "card", amount: "96.00", tip: "3.00" },
            ],
            billsClosed: { count: 10, total: "176.00" },
          },
        ],
      }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    const row = reportRoot(root, "department").querySelector('[data-row-key="dining"]');
    expect(row).not.toBeNull();
    const heading = root.querySelector('[data-test="department-table"]')!.previousElementSibling;
    expect(heading?.tagName).toBe("H2");
    expect(heading!.querySelector('wt-help-tooltip[mode="help-mode"]')).not.toBeNull();
    expect(getComputedStyle(row!.querySelector('th[scope="row"]')!).position).toBe("sticky");
    expect([...row!.querySelectorAll("td")].map((td) => td.textContent?.trim())).toEqual([
      "€80.00",
      "€96.00",
      "€0.00",
      "10 · €176.00",
    ]);
    expect(
      reportRoot(root, "tender").querySelector("[data-row-key=device-1-cash]")!.textContent,
    ).toContain("Bar 1");
    expect(
      reportRoot(root, "tender").querySelector("tfoot td:nth-last-child(2)")!.textContent!.trim(),
    ).toBe("€176.00");
  });

  it("lists takings for Bar 6 before Bar 12", async () => {
    setLocale("en-GB");
    const departmentTakings = [12, 6].map((number) => ({
      departmentId: `d${number}`,
      departmentName: `Bar ${number}`,
      active: true,
      byMethod: [],
      billsClosed: { count: 0, total: "0.00" },
    }));
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, departmentTakings }) }),
    });
    await flush(el);
    const rows = reportRoot(el.shadowRoot!, "department").querySelectorAll("tbody [data-row-key]");
    expect(Array.from(rows, (row) => row.getAttribute("data-row-key"))).toEqual(["d6", "d12"]);
  });

  it("opens on Overview's business day when it differs from the UTC date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-27T01:00:00Z"));
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue(overview("2026-09-26")),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);

    expect(api.getSalesOverview).toHaveBeenCalledOnce();
    expect(api.getDailyClose).toHaveBeenCalledWith("2026-09-26");
    expect(api.getCategorySales).toHaveBeenCalledWith(
      "2026-09-26",
      "2026-09-26",
      "at_time_of_sale",
      false,
    );
    expect(dateFilter(el).from?.value).toBe("2026-09-26");
    expect(dateFilter(el).to?.value).toBe("2026-09-26");
  });

  it("uses Overview's business day at noon rather than assuming the UTC date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-27T12:00:00Z"));
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue(overview("2026-09-26")),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);

    expect(api.getDailyClose).toHaveBeenCalledWith("2026-09-26");
    expect(dateFilter(el).from?.value).toBe("2026-09-26");
    expect(dateFilter(el).to?.value).toBe("2026-09-26");
  });

  it("keeps today's business day at noon when Overview reports today", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-27T12:00:00Z"));
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue(overview("2026-09-27")),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);

    expect(api.getSalesOverview).toHaveBeenCalledOnce();
    expect(api.getDailyClose).toHaveBeenCalledTimes(1);
    expect(api.getDailyClose).toHaveBeenCalledWith("2026-09-27");
    expect(dateFilter(el).from?.value).toBe("2026-09-27");
    expect(dateFilter(el).to?.value).toBe("2026-09-27");
  });

  it("keeps the daily close available when Overview refuses", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getSalesOverview: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);

    expect(api.getDailyClose).toHaveBeenCalledWith(today());
    expect(api.getCategorySales).toHaveBeenCalledWith(today(), today(), "at_time_of_sale", false);
    expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).not.toBeNull();
    const panel = el.shadowRoot!.querySelector(reportPanel)!;
    expect(panel.textContent).toContain("The business day could not be loaded.");
    expect(panel.classList.contains("inline")).toBe(true);
  });

  it.each([true, false])(
    "drops the preset retry on Custom with report failure %s",
    async (failed) => {
      const api = stubApi();
      if (failed) vi.mocked(api.getDailyClose).mockRejectedValueOnce({ code: "connection.failed" });
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
      await flush(el);
      vi.mocked(api.getSalesOverview).mockRejectedValueOnce({ code: "server.internal" });
      dateFilter(el).dispatchEvent(
        new CustomEvent("wt-date-preset", { detail: { key: "business-day" } }),
      );
      await flush(el);
      const retry = () => el.shadowRoot!.querySelector("[data-first-read-retry]");
      expect(retry()).not.toBeNull();
      await openCustomDates(el);
      if (failed) {
        await userEvent.click(retry() as HTMLElement);
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).not.toBeNull(),
        );
      }
      expect(retry()).toBeNull();
    },
  );

  it("keeps reports available while Overview has not answered", async () => {
    const api = stubApi({ getSalesOverview: vi.fn().mockReturnValue(new Promise(() => {})) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);

    expect(api.getDailyClose).toHaveBeenCalledWith(today());
    expect(api.getCategorySales).toHaveBeenCalledWith(today(), today(), "at_time_of_sale", false);
    expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).not.toBeNull();
  });

  it("takes the fresh business day when reset replaces an unfinished Overview read", async () => {
    setLocale("en-GB");
    const getSalesOverview = vi
      .fn()
      .mockReturnValueOnce(new Promise<SalesOverview>(() => {}))
      .mockResolvedValue(overview("2026-09-28"));
    const api = stubApi({ getSalesOverview });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await expect.poll(() => getSalesOverview.mock.calls.length).toBe(1);
    await openCustomDates(el);
    await page.getByRole("button", { name: /^Business days:/ }).click({ timeout: 1000 });
    await page.getByRole("menuitemradio", { name: "This business day" }).click();
    await expect.poll(() => vi.mocked(api.getDailyClose).mock.lastCall).toEqual(["2026-09-28"]);
    expect(dateFilter(el).textContent).toContain("28 Sep 2026");
  });

  it("keeps an operator's range if Overview answers after the operator changes it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-27T01:00:00Z"));
    let answerOverview!: (value: SalesOverview) => void;
    const pendingOverview = new Promise<SalesOverview>((resolve) => {
      answerOverview = resolve;
    });
    const api = stubApi({ getSalesOverview: vi.fn().mockReturnValue(pendingOverview) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);

    await setDate(el, "to", "2030-06-15");
    await flush(el);
    answerOverview(overview("2026-09-26"));
    await flush(el);

    expect(api.getSalesOverview).toHaveBeenCalledOnce();
    expect(dateFilter(el).from?.value).toBe("2026-09-27");
    expect(dateFilter(el).to?.value).toBe("2030-06-15");
    expect(api.getSalesPeriod).toHaveBeenLastCalledWith("2026-09-27", "2030-06-15");
  });

  it("keeps drawer history in place when the printer field arrives", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let ready!: () => void;
    const printers = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const api = stubApi({
      getReportPrinters: async () => {
        await printers;
        return [{ id: "p1", name: "Office" }];
      },
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await vi.advanceTimersByTimeAsync(500);
    const root = el.shadowRoot!;
    const top = () =>
      root.querySelector("dashboard-drawer-close-history")!.getBoundingClientRect().top;
    expect(root.querySelector("[data-test=printers-loading]")).toBeTruthy();
    const before = top();
    ready();
    await vi.advanceTimersByTimeAsync(1);
    expect(root.querySelector("[data-test=print-printer]")).toBeTruthy();
    expect(top()).toBeCloseTo(before);
  });

  it("shows shapes for each pending report with one waiting notice", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const api = stubApi({
      getDailyClose: vi.fn().mockReturnValue(new Promise(() => {})),
      getCategorySales: vi.fn().mockReturnValue(new Promise(() => {})),
      getReportPrinters: () => new Promise(() => {}),
      getDrawerCloses: vi.fn().mockReturnValue(new Promise(() => {})),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    const root = el.shadowRoot!;
    expect(root.querySelector("wt-date-range-filter")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(5_100);
    const drawer = root.querySelector("dashboard-drawer-close-history")?.shadowRoot;
    expect(root.querySelector("[data-test=sales-loading] wt-placeholder")).not.toBeNull();
    expect(root.querySelector("[data-test=categories] wt-placeholder")).not.toBeNull();
    expect(
      root.querySelectorAll(".print [data-test=printers-loading] wt-placeholder"),
    ).toHaveLength(1);
    expect(drawer?.querySelector("wt-placeholder")).toBeTruthy();
    expect(root.querySelectorAll('[data-stage="waiting"]')).toHaveLength(1);
    expect(drawer?.querySelector('[data-stage="waiting"]')).toBeNull();
  });

  it("waits once when only printers and drawer history are slow", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const api = stubApi({
      getReportPrinters: () => new Promise(() => {}),
      getDrawerCloses: vi.fn().mockReturnValue(new Promise(() => {})),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await vi.advanceTimersByTimeAsync(5100);
    const root = el.shadowRoot!;
    expect(root.querySelectorAll('[data-stage="waiting"]')).toHaveLength(1);
    expect(
      root
        .querySelector("dashboard-drawer-close-history")!
        .shadowRoot!.querySelector('[data-stage="waiting"]'),
    ).toBeNull();
  });

  it("defaults to a single-day close for today, calling getDailyClose(today)", async () => {
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(api.getDailyClose).toHaveBeenCalledTimes(1);
    expect(api.getDailyClose).toHaveBeenCalledWith(today());
    expect(api.getSalesPeriod).not.toHaveBeenCalled();
  });

  it("frames the message when the day has no top sellers", async () => {
    const api = stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, topSellers: [] }) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector('[data-test="top-sellers-empty"] [role="status"]')?.textContent,
    ).toBe(t("sales.empty_sellers"));
  });

  it("renders the per-device tender table, VAT-by-rate table, counts and top sellers on a single day", async () => {
    setLocale("es-ES");
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;

    expect(root.querySelector("wt-banner[tone=warning], [data-test=overpaid-table]")).toBeNull();
    // Tender table: a per-device row per method, with the tender + tip totals.
    expect(root.querySelector("[data-test=tender-table]")).not.toBeNull();
    const cashRow = reportRoot(root, "tender").querySelector("[data-row-key=device-1-cash]")!;
    expect(cashRow.textContent).toContain("80,00\u00a0€");
    expect(cashRow.textContent).toContain("5,00\u00a0€");
    expect(
      reportRoot(root, "tender").querySelector("tfoot td:nth-last-child(2)")!.textContent,
    ).toContain("176,00\u00a0€");
    expect(reportRoot(root, "tender").querySelector("tfoot td:last-child")!.textContent).toContain(
      "8,00\u00a0€",
    );

    // VAT-by-rate table with per-rate rows and the base/tax/gross totals.
    expect(root.querySelector("[data-test=vat-table]")).not.toBeNull();
    expect(reportRoot(root, "vat").querySelector('[data-row-key="21.00"]')!.textContent).toContain(
      "21\u00a0%",
    );
    expect(reportRoot(root, "vat").querySelector("tfoot td:first-of-type")!.textContent).toContain(
      "150,00\u00a0€",
    );
    expect(reportRoot(root, "vat").querySelector("tfoot td:last-child")!.textContent).toContain(
      "26,00\u00a0€",
    );
    expect(root.querySelector("[data-test=vat-gross-total]")!.textContent).toContain(
      "176,00\u00a0€",
    );

    // Record counts.
    expect(root.querySelector("[data-test=count-sales]")!.textContent).toContain("10");
    expect(root.querySelector("[data-test=count-corrections]")!.textContent).toContain("1");
    expect(root.querySelector("[data-test=count-voids]")!.textContent).toContain("2");

    // Top sellers, rendered through the shared table widget (stable `top-sellers-table` hook), with
    // the row's plain staff name — no locale lookup.
    expect(root.querySelector("[data-test=top-sellers-table]")).not.toBeNull();
    const sellers = reportRoot(root, "top-sellers");
    expect(sellers.querySelector("thead th")!.textContent!.trim()).toBe("Producto");
    expect(sellers.querySelector("thead")!.textContent).toContain(t("sales.net"));
    expect(sellers.querySelector("[data-test=seller-name]")!.textContent).toContain("Coffee");
    // Its variants follow as their own rows, each under its own name and figures.
    const variant0 = sellers.querySelector('[data-row-key="seller-row-0-variant-0"]')!;
    expect(variant0.querySelector("[data-test=variant-name]")!.textContent).toBe("Double");
    expect(variant0.textContent).toContain("7,50\u00a0€");
    const variant1 = sellers.querySelector('[data-row-key="seller-row-0-variant-1"]')!;
    expect(variant1.querySelector("[data-test=variant-name]")!.textContent).toBe("Single");
    // Painted by this screen's styles: the variant's name is indented past its product's, and the
    // product name repeated for screen readers takes no room on screen.
    const parentIndent = parseFloat(
      getComputedStyle(sellers.querySelector('tbody [part="tree-cell"]')!).paddingLeft,
    );
    const variantIndent = parseFloat(
      getComputedStyle(variant0.querySelector('[part="tree-cell"]')!).paddingLeft,
    );
    expect(variantIndent).toBeGreaterThan(parentIndent);
    expect(
      variant0.querySelector<HTMLElement>('[part="seller-context"]')!.offsetWidth,
    ).toBeLessThanOrEqual(1);

    expect(root.querySelector("[data-test=period-note]")).toBeNull();
  });

  it("says in the venue warning where to settle the bills when one is still open", async () => {
    setLocale("en-GB");
    const overpaid = { ...close.overpaid, count: 2, allIssued: false, open: true };
    const api = stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, overpaid }) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-banner[tone=warning]")?.textContent?.trim()).toBe(
      "2 bills were overpaid and are not settled yet. Settle them in Bills on a till.",
    );
  });

  it("keeps the venue warning outside the selected days and shows only the cash refund amount", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({
        ...close,
        cash: { ...close.cash, cashGivenBackForCardPayments: "7.00" },
        overpaid: { ...close.overpaid, count: 1, allIssued: false },
      }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    const warning = root.querySelector("wt-banner[tone=warning]");
    await expect.element(page.getByText(/1 bill was overpaid/)).toBeVisible();
    expect(warning?.querySelector("strong")).toBeNull();
    expect(warning?.textContent).toContain("1 bill was overpaid");
    expect(warning?.textContent).not.toContain("receipt was issued");
    expect(warning?.textContent?.trim()).toBe("1 bill was overpaid and is not settled yet.");
    expect(root.querySelector("[data-test=overpaid-table]")).toBeNull();
    expect(root.textContent).toContain("Cash refunds for card payments");
    expect(root.querySelector("[data-test=cash-refunds]")?.textContent).toBe("€7.00");
    expect(root.textContent).not.toContain("Cash from the drawer");
    expect(
      reportRoot(root, "tender").querySelector("[data-row-key=device-1-cash]")?.textContent,
    ).toContain("€80.00");
  });

  it("says under each total what of it an old box brought back that day", async () => {
    setLocale("en-GB");
    const shown = async (fromOldBox?: DailyCloseDto["fromOldBox"]) => {
      const api = stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, fromOldBox }) });
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
      await flush(el);
      return ["received", "gross"].map((part) => {
        const line = el.shadowRoot!.querySelector(`[data-test=old-box-${part}]`);
        const above = line?.previousElementSibling;
        return line && [line.textContent?.trim(), above?.localName, above?.textContent];
      });
    };
    const sales = "Includes older sales of €123.45 synced from the old box";
    const changes = `Includes older changes of ${formatMoney("-30.00", "en-GB")} synced from the old box`;
    const [received, gross] = await shown({ received: "123.45", gross: "-30.00" });
    expect(received?.slice(0, 2)).toEqual([sales, "wt-data-table"]);
    expect(gross?.[0]).toBe(changes);
    expect(gross?.[2]).toContain("Gross total");
    expect(await shown({ received: "0.00", gross: "0.00" })).toEqual([null, null]);
    expect(await shown()).toEqual([null, null]);
  });

  it("keeps the venue warning while new dates load and clears it on a settled report", async () => {
    let reject!: (error: unknown) => void;
    const pending = new Promise<SalesPeriodDto>((_, fail) => {
      reject = fail;
    });
    setLocale("en-GB");
    const rows = [
      {
        tableName: null,
        billName: null,
        billNumber: null,
        billId: "counter-23",
        orderNumber: 23,
        day: close.businessDay,
        amount: "4.00",
      },
    ];
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({
        ...close,
        overpaid: { ...close.overpaid, count: 1, rows, total: "4.00" },
      }),
      getSalesPeriod: vi.fn().mockReturnValueOnce(pending).mockResolvedValue(period),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      reportDay: close.businessDay,
    });
    await flush(el);
    const waitingMoney = () =>
      el.shadowRoot!.querySelector("[data-test=overpaid-table]")?.shadowRoot?.querySelector("tbody")
        ?.textContent ?? "";
    const warning = () => el.shadowRoot!.querySelector("wt-banner[tone=warning]");
    expect(warning()).not.toBeNull();
    expect(waitingMoney()).toContain("€4.00");
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    expect(warning()).not.toBeNull();
    expect(waitingMoney()).toContain("€4.00");
    const list = reportRoot(el.shadowRoot!, "overpaid");
    list.querySelector<HTMLElement>(".filters-trigger")!.click();
    await flush(el);
    const filter = list.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'wt-combobox[data-filter="status"]',
    )!;
    expect(filter.options.map((option) => option.label.replace(/\s/g, " "))).toContain(
      "Kept as tip · 29 Aug 2026",
    );
    await userEvent.click(list.querySelector<HTMLButtonElement>(".filters-close")!);
    reject({ code: "report.range" });
    await flush(el);
    expect(reportCode(el)).toBe("report.range");
    expect(warning()).not.toBeNull();
    expect(waitingMoney()).toContain("€4.00");
    await setDate(el, "to", "2025-01-01");
    await flush(el);
    expect(waitingMoney()).toContain("€4.00");
    await setDate(el, "to", "2030-06-16");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=period]")).not.toBeNull();
    expect(warning()).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=overpaid-table]")).toBeNull();
  });

  it("identifies an unnamed overpaid Counter bill by its order number", async () => {
    setLocale("en-GB");
    const rows = [
      {
        tableName: null,
        billName: null,
        billNumber: null,
        billId: "counter-23",
        orderNumber: 23,
        day: close.businessDay,
        amount: "4.00",
      },
    ];
    const overpaid = { count: 1, allIssued: true, rows, total: "4.00" };
    const api = stubApi({ getDailyClose: vi.fn().mockResolvedValue({ ...close, overpaid }) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(reportRoot(el.shadowRoot!, "overpaid").querySelector("tbody")?.textContent).toContain(
      "Counter · No. 23",
    );
  });

  it("separates waiting money and kept tips on the same bill across dates and visits", async () => {
    setLocale("en-GB");
    const before = location.href;
    history.replaceState(null, "", "/sales");
    onTestFinished(() => history.replaceState(null, "", before));
    const waiting = {
      billId: "seven",
      tableName: "Table 7",
      billName: null,
      billNumber: 1,
      orderNumber: 21,
      day: "2026-12-22",
      amount: "12.00",
    };
    const overpaid = {
      count: 1,
      allIssued: true,
      total: "12.00",
      rows: [waiting, { ...waiting, keptBy: "Marta", amount: "3.15" }],
    };
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        getOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
        getDailyClose: vi.fn().mockResolvedValue({ ...close, overpaid }),
        getSalesPeriod: vi.fn().mockResolvedValue({ ...period, overpaid }),
      }),
      { liveData },
    );
    const mount = async () => {
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
        api,
        reportDay: "2026-12-22",
      });
      await flush(el);
      return el;
    };
    const el = await mount();
    const root = el.shadowRoot!;
    const list = () => reportRoot(root, "overpaid");
    const body = () => list().querySelector("tbody")?.textContent;
    const total = () => list().querySelector("tfoot")?.textContent?.replace(/\s/g, " ");
    expect(body()).toContain("Not settled");
    expect(body()).not.toContain("Marta");
    const bill = list().querySelector('tbody th [part="table-text-link"]');
    expect(list().querySelectorAll("tbody a[href]")).toHaveLength(1);
    expect(bill?.textContent ?? "").toContain("Table 7");
    expect(getComputedStyle(bill!).textDecorationLine).toContain("underline");
    expect(total()).toContain("€12.00");
    expect(root.querySelector("wt-banner[tone=warning] + h2")?.textContent).toBe("Overpaid");
    expect(root.querySelector("[data-test=overpaid-table] + wt-date-range-filter")).toBeTruthy();
    expect(parseFloat(getComputedStyle(root.querySelector(".pickers")!).marginTop)).toBeGreaterThan(
      0,
    );
    list().querySelector<HTMLElement>(".filters-trigger")!.click();
    await flush(el);
    const choice = list().querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'wt-combobox[data-filter="status"]',
    )!;
    expect(choice.options.map((option) => option.label.replace(/\s/g, " "))).toEqual([
      "All",
      "Not settled",
      "Kept as tip · 22 Dec 2026",
    ]);
    choice.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "kept" } }));
    await flush(el);
    expect(body()).toContain("Kept as tip by Marta");
    expect(body()).not.toContain("Not settled");
    expect(total()).toContain("€3.15");
    await userEvent.click(list().querySelector<HTMLButtonElement>(".filters-close")!);
    await setDate(el, "to", "2026-12-23");
    await flush(el);
    expect(body()).toContain("Marta");
    expect(body()).not.toContain("Not settled");
    await userEvent.click(page.elementLocator(list().querySelector("tbody a[href]")!));
    await expect.poll(() => location.pathname).toBe("/sales/order/seven");
    const detail = root.querySelector("dashboard-order-detail-dialog")!;
    await userEvent.click(
      page.elementLocator(detail.shadowRoot!.querySelector('wt-button[slot="cancel"]')!),
    );
    await expect.poll(() => location.pathname).toBe("/sales");
    expect(body()).toContain("Marta");
    expect(body()).not.toContain("Not settled");
    expect(total()).toContain("€3.15");
    const remountWithoutStorage = async () => {
      vi.mocked(api.getSalesPeriod).mockResolvedValueOnce(period);
      await setDate(el, "to", "2026-12-24");
      await flush(el);
      expect(root.querySelector("[data-test=overpaid-table]")).toBeNull();
      sessionStorage.removeItem("waitron.sales.overpaid");
      await setDate(el, "to", "2026-12-23");
      await flush(el);
    };
    await remountWithoutStorage();
    expect(body()).toContain("Marta");
    expect(total()).toContain("€3.15");
    (list().host as HTMLElementTagNameMap["wt-data-table"]).clearFilters();
    await flush(el);
    expect(list().querySelectorAll("tbody tr")).toHaveLength(2);
    expect(total()).toContain("Not settled");
    expect(total()).toContain("Kept as tip · 22 – 23 Dec 2026");
    expect(total()).toContain("€12.00");
    expect(total()).toContain("€3.15");
    expect(total()).not.toContain("€15.15");
    await remountWithoutStorage();
    expect(list().querySelectorAll("tbody tr")).toHaveLength(2);
    vi.mocked(api.getSalesPeriod).mockResolvedValueOnce({
      ...period,
      overpaid: { ...overpaid, rows: [waiting, { ...waiting, keptBy: "Jo", amount: "3.15" }] },
    });
    liveData.invalidate([{ type: "persons", id: "staff" }]);
    await vi.waitFor(() => expect(body()).toContain("Jo"));
    list().querySelector<HTMLElement>(".columns-trigger")!.click();
    await flush(el);
    const hide = list().querySelector<HTMLElement>('[data-column-row="status"] .eye-toggle');
    expect(hide).toBeTruthy();
    hide!.click();
    await flush(el);
    el.remove();
    const reopened = await mount();
    const fresh = reportRoot(reopened.shadowRoot!, "overpaid");
    expect(fresh.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(fresh.querySelector("tbody")?.textContent).toContain("€12.00");
    expect(fresh.querySelector("thead")?.textContent).not.toContain("Status");
    expect(fresh.querySelector("tbody")?.textContent).not.toContain("Marta");
  });

  it.each(["es-ES", "gl-ES", "ca-ES", "ca-ES-valencia"] as const)(
    "fits the amounts and keeps the date range together on a phone in %s",
    async (locale) => {
      const { innerWidth, innerHeight } = window;
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      await page.viewport(390, 844);
      setLocale(locale);
      const row = {
        billId: "seven",
        tableName: "Table 7",
        billName: null,
        billNumber: 1,
        orderNumber: 21,
        day: "2026-12-19",
        amount: "12.00",
      };
      const overpaid = {
        count: 1,
        allIssued: true,
        total: "12.00",
        rows: [
          row,
          {
            ...row,
            day: "2026-12-22",
            billId: "two",
            tableName: "Table 2",
            keptBy: "Francisco",
            amount: "3.15",
          },
        ],
      };
      const api = stubApi({
        getSalesPeriod: vi.fn().mockResolvedValue({ ...period, overpaid }),
        getDailyClose: vi.fn().mockResolvedValue({ ...close, overpaid }),
      });
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
        api,
        reportDay: "2026-12-22",
      });
      el.style.width = "358px";
      await flush(el);
      await setDate(el, "to", "2026-12-23");
      await flush(el);
      const list = reportRoot(el.shadowRoot!, "overpaid");
      (list.host as HTMLElementTagNameMap["wt-data-table"]).clearFilters();
      await flush(el);
      await document.fonts.ready;
      expect(list.querySelector("tbody")?.textContent).toContain("Francisco");
      const dateLines = (start: string) => {
        const label = list.querySelector("tfoot tr:last-child th")!;
        const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const text = walker.currentNode;
          const offset = text.textContent!.indexOf(start);
          if (offset < 0) continue;
          const date = document.createRange();
          date.selectNodeContents(text);
          date.setStart(text, offset);
          return date.getClientRects().length;
        }
        return 0;
      };
      expect(dateLines("22")).toBe(1);
      await setDate(el, "from", "2026-11-28");
      await flush(el);
      expect(dateLines("28")).toBe(1);
      expect(
        list.querySelector("tbody tr td:last-child")!.getBoundingClientRect().right,
      ).toBeLessThanOrEqual(list.host.getBoundingClientRect().right + 1);
    },
  );

  it("keeps the filter available when only a fully refunded kept tip remains", async () => {
    setLocale("en-GB");
    const overpaid = {
      ...close.overpaid,
      rows: [
        {
          billId: "one",
          tableName: null,
          billName: null,
          billNumber: null,
          orderNumber: 1,
          day: "2026-12-22",
          amount: "0.00",
          keptBy: "Ana",
        },
      ],
    };
    const liveData = new LiveData();
    const getDailyClose = vi.fn().mockResolvedValue({ ...close, overpaid });
    const api = Object.assign(stubApi({ getDailyClose }), { liveData });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const table = reportRoot(el.shadowRoot!, "overpaid");
    expect(table.textContent).toContain("Nothing matches your search or filters.");
    expect(table.querySelector("tfoot")).toBeNull();
    (table.host as HTMLElementTagNameMap["wt-data-table"]).clearFilters();
    await flush(el);
    expect(table.querySelector("tbody")?.textContent).toContain("Kept as tip by Ana");
    expect(table.querySelector("tbody")?.textContent).toContain("€0.00");
    getDailyClose.mockResolvedValue({
      ...close,
      overpaid: { ...overpaid, rows: [{ ...overpaid.rows[0], keptBy: "Jo" }] },
    });
    liveData.invalidate([{ type: "persons", id: "staff" }]);
    await vi.waitFor(() =>
      expect(table.querySelector("tbody")?.textContent).toContain("Kept as tip by Jo"),
    );
  });

  it("shows overpaid bills by day and period, without explanations under the figures", async () => {
    setLocale("en-GB");
    const before = location.href;
    history.replaceState(null, "", "/sales");
    onTestFinished(() => history.replaceState(null, "", before));
    const table = {
      billId: "table-seven",
      tableName: "Table 7",
      billName: null,
      billNumber: 1,
      orderNumber: 21,
      day: "2026-08-29",
      amount: "10.00",
    };
    const counter = {
      billId: "counter-id",
      tableName: null,
      billName: "Ana’s birthday dinner on the terrace",
      billNumber: null,
      orderNumber: 20,
      day: "2026-08-28",
      amount: "4.00",
    };
    const overpaid = { count: 2, allIssued: true, rows: [table], total: "10.00" };
    const api = stubApi({
      getOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      getDailyClose: vi.fn().mockResolvedValue({ ...close, overpaid }),
      getSalesPeriod: vi.fn().mockResolvedValue({
        ...period,
        overpaid: { ...overpaid, rows: [counter, table], total: "14.00" },
      }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.textContent).toContain("2 bills were overpaid");
    expect(root.textContent).toContain("Their receipts were issued");
    expect.soft(root.textContent).not.toContain("Cash and Card include this money");
    expect.soft(root.textContent).not.toContain("the day it is refunded");
    expect(root.textContent).not.toContain("Cash refunds for card payments");
    const daily = reportRoot(root, "overpaid");
    expect.soft(daily.querySelector(".columns-trigger")).not.toBeNull();
    expect
      .soft(getComputedStyle(root.querySelector("wt-banner[tone=warning]")!).borderRadius)
      .not.toBe("0px");
    expect(daily.querySelector("tbody")?.textContent).toContain("Table 7 · Bill 1");
    expect(daily.querySelector<HTMLAnchorElement>("tbody a[href]")?.pathname).toBe(
      "/sales/order/table-seven",
    );
    expect(daily.querySelector("tfoot")?.textContent).toContain("€10.00");
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    const range = reportRoot(root, "overpaid");
    const report = range.host as HTMLElement;
    report.style.width = "358px";
    await document.fonts.ready;
    const date = document.createRange();
    date.selectNodeContents(range.querySelector("tbody tr td:nth-child(2)")!);
    expect(new Set([...date.getClientRects()].map((rect) => Math.round(rect.top))).size).toBe(1);
    expect(
      range.querySelector("tbody tr td:last-child")!.getBoundingClientRect().right,
    ).toBeLessThanOrEqual(report.getBoundingClientRect().right + 1);
    expect(range.querySelector("tbody")?.textContent).toContain("Ana");
    expect(range.querySelector("tfoot")?.textContent).toContain("€14.00");
    expect(root.textContent).not.toContain("Cash and Card include this money");
    expect(root.textContent).not.toContain("the day it is refunded");
    const link = range.querySelector<HTMLAnchorElement>("tbody a[href]")!;
    expect(link.pathname).toBe("/sales/order/counter-id");
    await userEvent.click(page.elementLocator(link));
    await expect.poll(() => location.pathname).toBe(link.pathname);
    expect(api.getOrder).toHaveBeenCalledWith("counter-id");
    const detail = root.querySelector("dashboard-order-detail-dialog")!;
    await userEvent.click(
      page.elementLocator(detail.shadowRoot!.querySelector('wt-button[slot="cancel"]')!),
    );
    await expect.poll(() => location.pathname).toBe("/sales");
    expect(dateFilterField(el, "to").value).toBe("2030-06-15");
    await userEvent.click(page.elementLocator(range.querySelector(".columns-trigger")!));
    await userEvent.click(
      page.elementLocator(range.querySelector('[data-column-row="day"] .eye-toggle')!),
    );
    expect(localStorage.getItem("waitron.sales.overpaid:columns")).toContain("day");
    expect(range.querySelector("tfoot")?.textContent).toContain("€14.00");
  });

  it("sorts Tender by raw amounts and keeps totals under the chosen columns", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({
        ...close,
        cash: {
          ...close.cash,
          byOrigin: close.cash.byOrigin.map((origin) => ({
            ...origin,
            byMethod: [
              { method: "card", amount: "1234.50", tip: "3.00" },
              { method: "cash", amount: "80.00", tip: "5.00" },
            ],
          })),
        },
        closureSummary: { ...close.closureSummary, received: "1314.50" },
      }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const tender = el.shadowRoot!.querySelector("wt-data-table[data-test=tender-table]");
    expect(tender).not.toBeNull();
    const root = tender!.shadowRoot!;
    await userEvent.click(page.elementLocator(root.querySelector('[data-sort="amount"]')!));
    expect(
      [...root.querySelectorAll("tbody td:nth-child(3)")].map((cell) => cell.textContent!.trim()),
    ).toEqual(["€80.00", "€1,234.50"]);
    await userEvent.click(page.elementLocator(root.querySelector(".columns-trigger")!));
    await userEvent.click(
      page.elementLocator(root.querySelector('[data-column-row="method"] .eye-toggle')!),
    );
    expect(
      [...root.querySelectorAll(".sort")].map((button) => button.getAttribute("data-sort")),
    ).toEqual(["device", "amount", "tip"]);
    expect(
      [...root.querySelectorAll("tfoot tr > *")].map((cell) => cell.textContent!.trim()),
    ).toEqual(["Total", "€1,314.50", "€8.00"]);
  });

  it("sorts Tender by the Spanish payment method labels", async () => {
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api: stubApi() });
    await flush(el);
    const root = reportRoot(el.shadowRoot!, "tender");
    await userEvent.click(page.elementLocator(root.querySelector('[data-sort="method"]')!));
    expect(
      [...root.querySelectorAll("tbody td:nth-child(2)")].map((cell) => cell.textContent!.trim()),
    ).toEqual(["Efectivo", "Tarjeta"]);
    expect(root.querySelector('th[aria-sort="ascending"]')?.getAttribute("part")).toBe(
      "column-method",
    );
  });

  it.each([
    ["en-GB", "%"],
    ["es-ES", "\u00a0%"],
    ["ca-ES", "\u00a0%"],
    ["ca-ES-valencia", "\u00a0%"],
  ])("localizes VAT rates and sorts them by percentage (%s)", async (locale, suffix) => {
    setLocale(locale);
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api: stubApi() });
    await flush(el);
    const vat = el.shadowRoot!.querySelector("wt-data-table[data-test=vat-table]");
    expect(vat).not.toBeNull();
    const root = vat!.shadowRoot!;
    expect(root.querySelector(".columns-trigger")).toBeNull();
    await userEvent.click(page.elementLocator(root.querySelector('[data-sort="rate"]')!));
    expect(
      [...root.querySelectorAll("tbody th[scope=row]")].map((cell) => cell.textContent!.trim()),
    ).toEqual([`10${suffix}`, `21${suffix}`]);
    expect(root.querySelector('[aria-sort="ascending"]')?.getAttribute("part")).toBe("column-rate");
  });

  it.each(["en-GB", "es-ES", "ca-ES", "gl-ES"])(
    "names a booking's payment and its refund by tender in %s",
    async (locale) => {
      const byMethod = [
        { method: "other", amount: "10.00", tip: "0.00" },
        { method: "outside_waitron", amount: "-8.00", tip: "0.00" },
      ];
      const byOrigin = [{ ...close.cash.byOrigin[0]!, byMethod }];
      const api = stubApi({
        getDailyClose: vi.fn().mockResolvedValue({ ...close, cash: { ...close.cash, byOrigin } }),
      });
      setLocale(locale);
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
      await flush(el);
      const rows = [...reportRoot(el.shadowRoot!, "tender").querySelectorAll("tbody tr")];
      expect(rows.map((row) => row.querySelector("td")!.textContent!.trim())).toEqual([
        t("copied_bills.diff.other"),
        t("copied_bills.diff.outside_waitron"),
      ]);
      expect(t("copied_bills.diff.outside_waitron", "en-GB")).toBe("Outside Waitron");
    },
  );

  it("retains headings and totals when there is no VAT detail and all tender is deferred", async () => {
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({
        ...close,
        cash: {
          byOrigin: close.cash.byOrigin.map((origin) => ({
            ...origin,
            byMethod: [{ method: "deferred", amount: "20.00", tip: "0.00" }],
            cashTakings: "0.00",
          })),
          tenderTotal: "0.00",
          tipTotal: "0.00",
        },
        vat: { byRate: [], baseTotal: "0.00", taxTotal: "0.00", grossTotal: "0.00" },
        closureSummary: {
          billsClosed: { count: 1, total: "20.00" },
          deferredPayments: "20.00",
          received: "0.00",
        },
      }),
    });
    setLocale("en-GB");
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    for (const [report, columns, label] of [
      ["tender-table", 4, "Total"],
      ["vat-table", 3, "Total"],
    ] as const) {
      const table = root.querySelector(`wt-data-table[data-test=${report}]`)?.shadowRoot;
      expect(table).toBeDefined();
      expect(table!.querySelectorAll("thead th")).toHaveLength(columns);
      expect(table!.querySelectorAll("tbody tr")).toHaveLength(0);
      expect(table!.querySelector("tfoot th")?.textContent?.trim()).toBe(label);
      expect(
        [...table!.querySelectorAll("tfoot td")]
          .map((cell) => cell.textContent!.trim())
          .filter(Boolean),
      ).toEqual(["€0.00", "€0.00"]);
    }
    expect(root.querySelector("[data-test=vat-gross-total]")?.textContent).toBe("€0.00");
    expect(root.querySelector("[data-test=deferred-total]")?.textContent).toBe("€20.00");
  });

  it("writes every amount of a day's tables as English writes euros, and shows VAT rates as percentages", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api: stubApi() });
    await flush(el);
    const root = el.shadowRoot!;
    const cells = (from: ShadowRoot, selector: string) =>
      [...from.querySelectorAll(`${selector} th, ${selector} td`)].map((cell) =>
        cell.textContent!.trim(),
      );
    const tender = reportRoot(root, "tender");
    const vat = reportRoot(root, "vat");
    expect(cells(tender, "[data-row-key=device-1-cash]")).toEqual([
      "Bar 1",
      "Cash",
      "€80.00",
      "€5.00",
    ]);
    expect(cells(tender, "tfoot")).toEqual(["Total", "", "€176.00", "€8.00"]);
    expect(cells(vat, '[data-row-key="21.00"]')).toEqual(["21%", "€100.00", "€21.00"]);
    expect(cells(vat, "tfoot")).toEqual(["Total", "€150.00", "€26.00"]);
    const gross = root.querySelector("[data-test=vat-gross-total]")!;
    expect(gross.parentElement!.querySelector(".label")!.textContent).toBe("Gross total");
    expect(gross.textContent).toBe("€176.00");
    expect(
      cells(reportRoot(root, "top-sellers"), '[data-row-key="seller-row-0-variant-0"]'),
    ).toEqual(["Coffee, Double", "3", "€7.50"]);
  });

  it("leaves a deferred payment out of the tender table and shows it, and the bills closed, on their own lines", async () => {
    const deferredDay: DailyCloseDto = {
      ...close,
      cash: {
        byOrigin: [
          {
            source: "device",
            deviceId: "device-1",
            deviceName: "Bar 1",
            byMethod: [
              { method: "cash", amount: "10.00", tip: "0.00" },
              { method: "deferred", amount: "220.00", tip: "0.00" },
            ],
            cashTakings: "10.00",
          },
        ],
        tenderTotal: "230.00",
        tipTotal: "0.00",
      },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 2, total: "320.00" },
        deferredPayments: "220.00",
        received: "110.00",
      },
    };
    const api = stubApi({ getDailyClose: vi.fn().mockResolvedValue(deferredDay) });
    setLocale("en-GB");
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    const text = (test: string) => root.querySelector(`[data-test=${test}]`)!.textContent;
    expect(reportRoot(root, "tender").querySelector("[data-row-key=device-1-cash]")).not.toBeNull();
    expect(reportRoot(root, "tender").querySelector("[data-row-key=device-1-deferred]")).toBeNull();
    expect(
      reportRoot(root, "tender").querySelector("tfoot td:nth-last-child(2)")!.textContent!.trim(),
    ).toBe("€110.00");
    expect(text("deferred-total")).toBe("€220.00");
    expect(text("bills-closed")).toBe("2 · €320.00");

    setLocale("es-ES");
    const spanish = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(spanish.el);
    const label = (test: string) =>
      spanish.el
        .shadowRoot!.querySelector(`[data-test=${test}]`)!
        .parentElement!.querySelector(".label")!.textContent;
    expect(label("deferred-total")).toBe(es["sales.deferred_payments"]);
    expect(label("bills-closed")).toBe("Cuentas cerradas");
  });

  it("heads each device's rows with its name, and a job's rows with the job's name", async () => {
    setLocale("en-GB");
    const api = stubApi({
      getDailyClose: vi.fn().mockResolvedValue({
        ...close,
        cash: {
          ...close.cash,
          byOrigin: [
            ...close.cash.byOrigin,
            {
              source: "demo_seed",
              deviceId: null,
              deviceName: null,
              byMethod: [{ method: "cash", amount: "15.00", tip: "0.00" }],
              cashTakings: "15.00",
            },
          ],
        },
      }),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const headings = [
      ...reportRoot(el.shadowRoot!, "tender").querySelectorAll("tbody th[scope=row]"),
    ].map((cell) => cell.textContent!.trim());
    expect(headings).toEqual(["Bar 1", "Bar 1", t("source.demo_seed")]);
    expect(headings).not.toContain("device-1");
  });

  it("groups thousands in a period's English totals, and not in its Spanish ones", async () => {
    const period = async () => {
      const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api: stubApi() });
      await flush(el);
      await setDate(el, "to", "2030-06-15");
      await flush(el);
      return el.shadowRoot!.querySelector("[data-test=vat-gross-total]")!.textContent!.trim();
    };
    expect(await period()).toBe("1210,00\u00a0€");
    setLocale("en-GB");
    expect(await period()).toBe("€1,210.00");
  });

  it("switches to a period roll-up when `to` is a later date, calling getSalesPeriod(from, to)", async () => {
    setLocale("es-ES");
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    expect(api.getSalesPeriod).toHaveBeenCalledTimes(1);
    expect(api.getSalesPeriod).toHaveBeenLastCalledWith(
      expect.stringMatching(DATE_RE),
      "2030-06-15",
    );
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=vat-table]")).not.toBeNull();
    expect(root.querySelector("[data-test=vat-gross-total]")!.textContent).toContain(
      "1210,00\u00a0€",
    );
    expect(root.querySelector("[data-test=period-note]")).toBeNull();
    expect(root.querySelector("[data-test=tender-table]")).toBeNull();
    expect(root.querySelector("[data-test=top-sellers-table]")).not.toBeNull();
    const names = [
      ...reportRoot(root, "top-sellers").querySelectorAll("[data-test=seller-name]"),
    ].map((n) => n.textContent?.trim());
    expect(names).toEqual(["Croquette", "Omelette"]); // each row's plain staff name, in server order
  });

  it("switches to a period roll-up when `from` is an earlier date", async () => {
    setLocale("es-ES");
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    await setDate(el, "from", "2020-01-01");
    await flush(el);
    expect(api.getSalesPeriod).toHaveBeenLastCalledWith("2020-01-01", today());
    expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).toBeNull();
  });

  it("returns to a single-day close when the range collapses back to one day", async () => {
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    await setDate(el, "to", "2030-06-15"); // period
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).toBeNull();
    await setDate(el, "from", "2030-06-15"); // from === to again → daily close
    await flush(el);
    expect(api.getDailyClose).toHaveBeenLastCalledWith("2030-06-15");
    expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=period-note]")).toBeNull();
  });

  it("shows the error banner when the daily-close load rejects", async () => {
    setLocale("en-GB");
    const api = stubApi();
    vi.mocked(api.getDailyClose).mockRejectedValueOnce({ code: "report.forbidden" });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector(reportPanel)).not.toBeNull();
    expect(reportCode(el)).toBe("report.forbidden");
    const root = el.shadowRoot!;
    expect(root.querySelector("[role=alert]")?.textContent).toContain("Sales could not be loaded.");
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(root.querySelector("[data-test=tender-table]")).not.toBeNull());
    expect(api.getCategorySales).toHaveBeenCalledOnce();
    expect(api.getReportPrinters).toHaveBeenCalledOnce();
  });

  it("shows the error banner when the period load rejects (e.g. from > to → 400 management.request_invalid)", async () => {
    const api = stubApi({ getSalesPeriod: vi.fn().mockRejectedValue({ code: "report.range" }) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    expect(reportCode(el)).toBe("report.range");
    // The previous single-day view must NOT survive the rejection beside the banner: #load clears
    // both branches up-front, so no stale close (tender/VAT tables) renders on the error path.
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=daily-close]")).toBeNull();
    expect(root.querySelector("[data-test=tender-table]")).toBeNull();
    expect(root.querySelector("[data-test=vat-table]")).toBeNull();
  });

  it("leaves no stale period view when a single-day load rejects after a successful period", async () => {
    // Symmetric direction: successful period → collapse to one day → getDailyClose rejects. The
    // period content must be gone, not lingering beside the error banner.
    const api = stubApi({
      getDailyClose: vi
        .fn()
        .mockResolvedValueOnce(close) // the initial single-day connect load succeeds
        .mockRejectedValue({ code: "report.forbidden" }), // the collapse-back single-day load rejects
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    await setDate(el, "to", "2030-06-15"); // → period (success)
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=period]")).not.toBeNull();
    await setDate(el, "from", "2030-06-15"); // from === to → single-day load rejects
    await flush(el);
    expect(reportCode(el)).toBe("report.forbidden");
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=period]")).toBeNull();
    expect(root.querySelector("[data-test=period-note]")).toBeNull();
    expect(root.querySelector("[data-test=vat-table]")).toBeNull();
  });

  it("falls back to server.internal when a thrown error carries no code", async () => {
    const api = stubApi({ getDailyClose: vi.fn().mockRejectedValue(new Error("network down")) });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(reportCode(el)).toBe("server.internal");
  });

  it("ignores a cleared date input (Invalid Date) without reloading", async () => {
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    expect(api.getDailyClose).toHaveBeenCalledTimes(1);
    await setDate(el, "to", ""); // cleared → Date.parse NaN → the handler bails
    await flush(el);
    expect(api.getDailyClose).toHaveBeenCalledTimes(1);
    expect(api.getSalesPeriod).not.toHaveBeenCalled();
  });
});

it("drops a pending first report's error when the dates run backwards", async () => {
  let reject!: (error: unknown) => void;
  const pending = new Promise<DailyCloseDto>((_, fail) => {
    reject = fail;
  });
  const api = stubApi({ getDailyClose: vi.fn().mockReturnValue(pending) });
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
    api,
    reportDay: close.businessDay,
  });
  await flush(el);
  await setDate(el, "to", "2025-01-01");
  reject({ code: "report.range" });
  await flush(el);
  expect(el.shadowRoot!.querySelector(reportPanel)).toBeNull();
});

it("refreshes the last overpaid list when a bill settles during a date edit", async () => {
  const liveData = new LiveData();
  const row = {
    billId: "seven",
    tableName: "Table 7",
    billName: null,
    billNumber: 1,
    orderNumber: 21,
    day: close.businessDay,
    amount: "12.00",
  };
  const getDailyClose = vi.fn().mockResolvedValue({
    ...close,
    overpaid: { ...close.overpaid, count: 1, total: row.amount, rows: [row] },
  });
  const api = Object.assign(stubApi({ getDailyClose }), { liveData });
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
    api,
    reportDay: close.businessDay,
  });
  await flush(el);
  const table = () => el.shadowRoot!.querySelector("[data-test=overpaid-table]");
  expect(table()).toBeTruthy();
  await setDate(el, "to", "2025-01-01");
  await flush(el);
  expect(table()).toBeTruthy();
  getDailyClose.mockResolvedValue(close);
  liveData.invalidate([{ type: "bill_kept_tips", id: "seven" }]);
  await vi.waitFor(() => expect(table()).toBeNull());
  expect(el.shadowRoot!.querySelector("[data-test=daily-close]")).toBeNull();
});

it("refreshes the selected daily report after a sale", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>("dashboard-sales-screen", {
    api,
  });
  await vi.waitFor(() => expect((el as unknown as { close: unknown }).close).toEqual(close));
  const updated = { ...close, businessDay: "2030-01-01" };
  vi.mocked(api.getDailyClose).mockResolvedValue(updated);
  liveData.invalidate([{ type: "sales", id: "new-sale" }]);
  await vi.waitFor(() => expect((el as unknown as { close: unknown }).close).toEqual(updated));
});

describe("dashboard-sales-screen after the server comes back", () => {
  const down = { code: "connection.failed" };

  it("keeps the last report dimmed through a failed outage retry", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    vi.mocked(api.getDailyClose).mockRejectedValue(down);
    vi.mocked(api.getCategorySales).mockRejectedValue(down);
    api.liveData.refresh();
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector("[data-first-read-retry]")).toBeTruthy());
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(api.getDailyClose).toHaveBeenCalledTimes(3));
    expect(root.querySelector("[data-test=tender-table]")).not.toBeNull();
    const content = root.querySelector(".read-kept-content")!;
    expect(Number(getComputedStyle(content).opacity)).toBeLessThan(1);
    const heading = content.querySelector("h2")!.getBoundingClientRect();
    expect(root.querySelector(reportPanel)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      heading.bottom,
    );
  });

  it("retries the business day, report, categories, printers and drawer history from one outage panel", async () => {
    setLocale("en-GB");
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const getDrawerCloses = vi
      .fn()
      .mockRejectedValueOnce(down)
      .mockResolvedValue({ closes: [], timeZone: "UTC" });
    api.getDrawerCloses = getDrawerCloses;
    api.getHandoverWarning = vi
      .fn()
      .mockRejectedValueOnce(down)
      .mockResolvedValue({ hasEmergencyHandover: false, hasReturnedInvoices: false });
    vi.mocked(api.getSalesOverview).mockRejectedValueOnce(down);
    vi.mocked(api.getDailyClose).mockRejectedValueOnce(down);
    vi.mocked(api.getCategorySales).mockRejectedValueOnce(down);
    vi.mocked(api.getReportPrinters).mockRejectedValueOnce(down);
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelectorAll(failedRead)).toHaveLength(1);
    const drawer = root.querySelector("dashboard-drawer-close-history")!.shadowRoot!;
    const warning = root.querySelector("dashboard-handover-report-warning")!.shadowRoot!;
    expect(root.querySelector(failedRead)?.textContent).toContain(
      "Takings from another box may be missing.",
    );
    expect(warning.querySelector(failedRead)).toBeNull();
    expect(drawer.querySelector(failedRead)).toBeNull();
    expect(drawer.textContent).not.toContain(t("sales.drawer_empty"));
    root.querySelector<WtButton>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("h1")));
    expect(drawer.textContent).toContain(t("sales.drawer_empty"));
    expect(getDrawerCloses).toHaveBeenCalledTimes(2);
    expect(api.getHandoverWarning).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(root.querySelector("[data-test=tender-table]")).not.toBeNull());
    expect(root.querySelector(failedRead)).toBeNull();
    expect(root.querySelector("[data-test=categories-empty]")).not.toBeNull();
    expect(root.querySelector("[data-test=no-printers]")).not.toBeNull();
    expect(api.getSalesOverview).toHaveBeenCalledTimes(2);
  });

  it("retries just drawer history and category sales for the selected dates", async () => {
    const getDrawerCloses = vi
      .fn()
      .mockRejectedValueOnce(down)
      .mockResolvedValue({ closes: [], timeZone: "UTC" });
    const api = stubApi({ getDrawerCloses });
    vi.mocked(api.getCategorySales).mockRejectedValueOnce(down).mockRejectedValueOnce(down);
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      reportDay: "2026-11-20",
    });
    await flush(el);
    const root = el.shadowRoot!;
    const drawer = root.querySelector("dashboard-drawer-close-history")!.shadowRoot!;
    expect(drawer.querySelector(failedRead)).toBeNull();
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(drawer.textContent).toContain(t("sales.drawer_empty")));
    await vi.waitFor(() =>
      expect(root.querySelector("[data-test=categories-error]")).not.toBeNull(),
    );
    expect(root.querySelectorAll(failedRead)).toHaveLength(1);
    expect(getDrawerCloses).toHaveBeenCalledTimes(2);
    expect(getDrawerCloses).toHaveBeenLastCalledWith("2026-11-20", "2026-11-20");
    expect(api.getCategorySales).toHaveBeenCalledTimes(2);
    await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
    await vi.waitFor(() => expect(root.querySelector(failedRead)).toBeNull());
    expect(getDrawerCloses).toHaveBeenCalledTimes(2);
    expect(api.getDailyClose).toHaveBeenCalledTimes(1);
    expect(api.getReportPrinters).toHaveBeenCalledTimes(1);
  });

  it("drops the shared printer and drawer retry when the dates run backwards", async () => {
    const api = stubApi({ getDrawerCloses: vi.fn().mockRejectedValue(down) });
    vi.mocked(api.getReportPrinters).mockRejectedValue(down);
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      reportDay: "2026-11-20",
    });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector(failedRead)).not.toBeNull();
    await setDate(el, "to", "2026-11-19");
    await flush(el);
    expect(root.querySelector("dashboard-drawer-close-history")).toBeNull();
    expect(root.querySelector(failedRead)).toBeNull();
  });

  it("clears the could-not-connect messages and shows the reports once the server answers again", async () => {
    setLocale("en-GB");
    const api = Object.assign(
      stubApi({
        getSalesOverview: vi.fn().mockRejectedValue(down),
        getDailyClose: vi.fn().mockRejectedValue(down),
        getCategorySales: vi.fn().mockRejectedValue(down),
        getReportPrinters: vi.fn().mockRejectedValue(down),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector(reportTitle)?.textContent?.trim()).toBe("Can't reach the box."),
    );
    expect(root.querySelectorAll(failedRead)).toHaveLength(1);
    expect(root.querySelector("[data-test=no-printers]")).toBeNull();
    expect(root.querySelector("[data-test=categories-empty]")).toBeNull();

    vi.mocked(api.getSalesOverview).mockResolvedValue(overview(today()));
    vi.mocked(api.getDailyClose).mockResolvedValue(close);
    vi.mocked(api.getCategorySales).mockResolvedValue({
      mode: "at_time_of_sale",
      tree: [],
      gross: "0.00",
      net: "0.00",
      grossComplete: true,
      linesWithoutGross: 0,
    });
    vi.mocked(api.getReportPrinters).mockResolvedValue([]);
    api.liveData.refresh();

    await vi.waitFor(() => expect(root.querySelector(failedRead)).toBeNull());
    expect(root.querySelector("[data-test=tender-table]")).not.toBeNull();
    expect(root.querySelector("[data-test=categories-error]")).toBeNull();
    expect(root.querySelector("[data-test=printers-error]")).toBeNull();
  });

  it("opens on Overview's business day once the server answers again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-27T01:00:00Z"));
    const api = Object.assign(
      stubApi({
        getSalesOverview: vi.fn().mockRejectedValue(down),
        getDailyClose: vi.fn().mockRejectedValue(down),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(reportPanel)).not.toBeNull());

    vi.mocked(api.getSalesOverview).mockResolvedValue(overview("2026-09-26"));
    vi.mocked(api.getDailyClose).mockResolvedValue(close);
    api.liveData.refresh();

    await vi.waitFor(() => expect(api.getDailyClose).toHaveBeenLastCalledWith("2026-09-26"));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(failedRead)).toBeNull());
    expect(el.shadowRoot!.querySelector("[data-test=tender-table]")).not.toBeNull();
  });

  it("moves to Overview's business day once the server answers again when only Overview failed", async () => {
    setLocale("en-GB");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-27T01:00:00Z"));
    const api = Object.assign(stubApi({ getSalesOverview: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    const root = el.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector(reportTitle)?.textContent?.trim()).toBe("Can't reach the box."),
    );
    expect(api.getDailyClose).toHaveBeenLastCalledWith("2026-09-27");

    vi.mocked(api.getSalesOverview).mockResolvedValue(overview("2026-09-26"));
    api.liveData.refresh();

    await vi.waitFor(() => expect(api.getDailyClose).toHaveBeenLastCalledWith("2026-09-26"));
    expect(api.getCategorySales).toHaveBeenLastCalledWith(
      "2026-09-26",
      "2026-09-26",
      "at_time_of_sale",
      false,
    );
    expect(dateFilter(el).from?.value).toBe("2026-09-26");
    await vi.waitFor(() => expect(root.querySelector(failedRead)).toBeNull());
    expect(root.querySelector("[data-test=tender-table]")).not.toBeNull();
  });

  it("clears Overview's message once it answers again with the day already shown", async () => {
    const api = Object.assign(stubApi({ getSalesOverview: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector(reportPanel)).not.toBeNull());

    vi.mocked(api.getSalesOverview).mockResolvedValue(overview(today()));
    api.liveData.refresh();

    await vi.waitFor(() => expect(root.querySelector(failedRead)).toBeNull());
    expect(api.getDailyClose).toHaveBeenLastCalledWith(today());
    expect(root.querySelector("[data-test=tender-table]")).not.toBeNull();
  });

  it("stops reading Overview once it has answered after a failure", async () => {
    const api = Object.assign(stubApi({ getSalesOverview: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(reportPanel)).not.toBeNull());
    vi.mocked(api.getSalesOverview).mockResolvedValue(overview(today()));
    api.liveData.refresh();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(failedRead)).toBeNull());
    const reads = vi.mocked(api.getSalesOverview).mock.calls.length;

    api.liveData.refresh();
    await flush(el);

    expect(api.getSalesOverview).toHaveBeenCalledTimes(reads);
  });
});

describe("dashboard-sales-screen date fields", () => {
  it("picks the range from two labelled date fields, and ignores one until its date is complete", async () => {
    const api = stubApi();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
    await flush(el);
    type Field = HTMLElement & { type: string; name: string; label: string; value: string };
    await openCustomDates(el);
    const from = dateFilterField(el, "from");
    const to = dateFilterField(el, "to");
    expect([from!.type, from!.name, from!.label, from!.value]).toEqual([
      "date",
      "from",
      t("sales.from"),
      today(),
    ]);
    expect([to!.type, to!.name, to!.label, to!.value]).toEqual([
      "date",
      "to",
      t("sales.to"),
      today(),
    ]);
    const send = (field: Field, value: string) =>
      field.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    send(to!, "");
    await flush(el);
    expect(api.getSalesPeriod).not.toHaveBeenCalled();
    send(to!, "2030-06-15");
    await flush(el);
    expect(api.getSalesPeriod).toHaveBeenLastCalledWith(today(), "2030-06-15");
    send(from!, "2030-06-01");
    await flush(el);
    expect(api.getSalesPeriod).toHaveBeenLastCalledWith("2030-06-01", "2030-06-15");
  });
});

describe("dashboard-sales-screen accountant workbook", () => {
  const button = (el: SalesScreen) =>
    el.shadowRoot!.querySelector<WtButton>("[data-test=export-accountant]");
  const error = (el: SalesScreen) =>
    el.shadowRoot!.querySelector("[data-test=accountant-error]")?.textContent?.trim() ?? null;
  afterEach(() => vi.restoreAllMocks());
  const fieldValue = (el: SalesScreen, field: "from" | "to") =>
    dateFilter(el).chosen === "custom"
      ? dateFilterField(el, field).value
      : dateFilter(el)[field]?.value;
  async function mount(api: DashboardApi, canExport: boolean): Promise<SalesScreen> {
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api, canExport });
    await flush(el);
    return el;
  }
  function catchDownloads(): { clicked: HTMLAnchorElement[] } {
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    return { clicked };
  }

  it("downloads the linked day from the existing export row for a report viewer", async () => {
    setLocale("en-GB");
    const downloadDailyReport = vi.fn().mockResolvedValue(new Blob(["daily report"]));
    const api = stubApi({
      getSalesOverview: vi.fn().mockResolvedValue(overview("2026-08-29")),
      downloadDailyReport,
    });
    const { clicked } = catchDownloads();
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      reportDay: "2026-10-12",
      canViewReport: true,
    });
    await flush(el);
    expect(api.getDailyClose).toHaveBeenLastCalledWith("2026-10-12");
    expect(downloadDailyReport).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Download daily report" }));
    expect(downloadDailyReport).toHaveBeenCalledExactlyOnceWith("2026-10-12");
    await expect
      .poll(() => clicked.map((link) => link.download))
      .toEqual(["daily-report-2026-10-12.txt"]);

    await setDate(el, "to", "2026-10-13");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=export-daily-report]")).toBeNull();
    expect(api.getSalesPeriod).toHaveBeenLastCalledWith("2026-10-12", "2026-10-13");

    await setDate(el, "from", "2026-10-13");
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=export-daily-report]")).toBeNull();
    expect(api.getDailyClose).toHaveBeenLastCalledWith("2026-10-13");
  });

  it("resets a historic report and its accountant download to the box's fresh business day", async () => {
    setLocale("en-GB");
    let answerOverview!: (value: SalesOverview) => void;
    const pendingOverview = new Promise<SalesOverview>((resolve) => (answerOverview = resolve));
    const getSalesOverview = vi
      .fn()
      .mockResolvedValueOnce(overview("2026-09-26"))
      .mockReturnValue(pendingOverview);
    const downloadAccountantExport = vi.fn().mockResolvedValue(new Blob());
    const printCategorySales = vi.fn().mockResolvedValue({});
    catchDownloads();
    const api = stubApi({
      getSalesOverview,
      downloadAccountantExport,
      getReportPrinters: vi.fn().mockResolvedValue([{ id: "bar", name: "Bar printer" }]),
      printCategorySales,
    });
    const el = await mount(api, true);

    const choose = async (choice: string) => {
      await page.getByRole("button", { name: /^Business days:/ }).click({ timeout: 1000 });
      await page.getByRole("menuitemradio", { name: choice }).click();
    };
    await choose("From / To");
    const dateRange = el.shadowRoot!.querySelector("wt-date-range-filter")!;
    for (const [field, value] of [
      ["from", "2026-08-01"],
      ["to", "2026-08-29"],
    ]) {
      dateRange
        .shadowRoot!.querySelector(`wt-input[name=${field}]`)!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    }
    await expect
      .poll(() => vi.mocked(api.getSalesPeriod).mock.lastCall)
      .toEqual(["2026-08-01", "2026-08-29"]);
    const printButton = el.shadowRoot!.querySelector<WtButton>("[data-test=print-categories]")!;
    expect(printButton.disabled).toBe(false);
    await choose("This business day");
    await expect.poll(() => getSalesOverview.mock.calls.length).toBe(2);
    await expect
      .element(page.getByRole("button", { name: "Business days: 1 – 29 Aug 2026" }))
      .toBeVisible();
    button(el)!.click();
    printButton.click();
    expect.soft(downloadAccountantExport).not.toHaveBeenCalled();
    expect.soft(printCategorySales).not.toHaveBeenCalled();
    expect.soft(button(el)!.disabled).toBe(true);
    expect.soft(printButton.disabled).toBe(true);

    answerOverview(overview("2026-09-28"));
    await expect.poll(() => vi.mocked(api.getDailyClose).mock.lastCall).toEqual(["2026-09-28"]);
    expect(getSalesOverview).toHaveBeenCalledTimes(2);
    expect(dateRange.textContent).toContain("28 Sep 2026");
    expect(api.getCategorySales).toHaveBeenLastCalledWith(
      "2026-09-28",
      "2026-09-28",
      "at_time_of_sale",
      false,
    );
    button(el)!.click();
    expect(downloadAccountantExport).toHaveBeenCalledWith({ from: "2026-09-28", to: "2026-09-28" });
    printButton.click();
    expect(printCategorySales).toHaveBeenCalledWith({
      from: "2026-09-28",
      to: "2026-09-28",
      mode: "at_time_of_sale",
      extrasIntoDish: false,
      printerId: "bar",
    });
  });

  it("offers one accountant download and explains the deferred tab's trading dates", async () => {
    setLocale("en-GB");
    const el = await mount(stubApi(), true);
    expect(el.shadowRoot!.querySelector("[data-test=export-deferred]")).toBeNull();
    const action = el.shadowRoot!.querySelector<WtButton>("[data-test=export-accountant]")!;
    expect(action.textContent!.trim()).toBe("Download for accountant (XLSX)");
    expect(action.getAttribute("aria-description")).toContain("trading day");
  });

  it("is disabled while a date field is cleared, and downloads what the fields show once it holds a date again", async () => {
    const downloadAccountantExport = vi.fn().mockResolvedValue(new Blob(["workbook"]));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:accountant");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    catchDownloads();
    const el = await mount(stubApi({ downloadAccountantExport }), true);
    await setDate(el, "from", "2030-06-01");
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    const nativeTo = dateFilterField(el, "to").shadowRoot!.querySelector<HTMLInputElement>(
      "input[type=date]",
    )!;

    await userEvent.clear(nativeTo);
    await flush(el);

    expect(fieldValue(el, "to")).toBe("");
    expect(button(el)!.disabled).toBe(true);
    button(el)!.click();
    await flush(el);
    expect(downloadAccountantExport).not.toHaveBeenCalled();

    await userEvent.fill(nativeTo, "2030-06-20");
    await flush(el);

    expect(button(el)!.disabled).toBe(false);
    button(el)!.click();
    await flush(el);
    expect(downloadAccountantExport).toHaveBeenCalledExactlyOnceWith({
      from: "2030-06-01",
      to: "2030-06-20",
    });
  });

  it("is enabled again when the business day fills a field cleared before it arrived", async () => {
    let answer!: (value: SalesOverview) => void;
    const getSalesOverview = vi.fn(() => new Promise<SalesOverview>((r) => (answer = r)));
    const downloadAccountantExport = vi.fn(() => new Promise<Blob>(() => {}));
    const el = await mount(stubApi({ getSalesOverview, downloadAccountantExport }), true);
    await setDate(el, "to", "");
    await flush(el);
    expect(button(el)!.disabled).toBe(true);

    answer(overview("2030-06-15"));
    await flush(el);

    expect(fieldValue(el, "to")).toBe("2030-06-15");
    expect(button(el)!.disabled).toBe(false);
    pressOnBox(button(el)!);
    expect(downloadAccountantExport).not.toHaveBeenCalled();
    button(el)!.click();
    await flush(el);
    expect(downloadAccountantExport).toHaveBeenCalledWith({ from: "2030-06-15", to: "2030-06-15" });
  });

  it("takes a refusal away once the business day replaces both dates", async () => {
    let answer!: (value: SalesOverview) => void;
    const getSalesOverview = vi.fn(() => new Promise<SalesOverview>((r) => (answer = r)));
    const downloadAccountantExport = vi
      .fn()
      .mockRejectedValue({ code: "authorization.not_permitted" });
    const el = await mount(stubApi({ getSalesOverview, downloadAccountantExport }), true);
    button(el)!.click();
    await flush(el);
    expect(error(el)).toBe(codeMessage("authorization.not_permitted"));

    expect(
      button(el)!.previousElementSibling?.querySelector(".form-message")?.textContent?.trim(),
    ).toBe(error(el));

    answer(overview("2030-06-15"));
    await flush(el);

    expect(fieldValue(el, "from")).toBe("2030-06-15");
    expect(fieldValue(el, "to")).toBe("2030-06-15");
    expect(error(el)).toBeNull();
  });

  it("drops a refusal arriving after the dates change", async () => {
    let refuse!: (reason: unknown) => void;
    const downloadAccountantExport = vi.fn(
      () => new Promise<Blob>((_, reject) => (refuse = reject)),
    );
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi({ downloadAccountantExport }),
      canExport: true,
    });
    await flush(el);
    button(el)!.click();
    await flush(el);
    await setDate(el, "to", "2030-06-20");
    refuse({ code: "authorization.not_permitted" });
    await flush(el);
    expect(error(el)).toBeNull();
    expect(button(el)!.loading).toBe(false);
  });

  it("offers no accountant download without report export permission", async () => {
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api: stubApi() });
    await flush(el);
    expect(button(el)).toBeNull();
  });

  it("downloads the selected calendar range even if the dates change while it is being prepared", async () => {
    let answer!: (file: Blob) => void;
    const downloadAccountantExport = vi.fn(() => new Promise<Blob>((r) => (answer = r)));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:accountant");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api: stubApi({ downloadAccountantExport }),
      canExport: true,
    });
    await flush(el);
    await setDate(el, "from", "2030-06-01");
    await setDate(el, "to", "2030-06-15");
    await flush(el);
    expect(button(el)).not.toBeNull();
    button(el)!.click();
    await flush(el);
    expect(button(el)!.loading).toBe(true);
    button(el)!.click();
    expect(downloadAccountantExport).toHaveBeenCalledExactlyOnceWith({
      from: "2030-06-01",
      to: "2030-06-15",
    });
    await setDate(el, "to", "2030-06-20");
    const file = new Blob(["workbook"]);
    answer(file);
    await flush(el);
    expect(create).toHaveBeenCalledWith(file);
    expect(clicked.map((link) => [link.download, link.href])).toEqual([
      ["accountant-2030-06-01-2030-06-15.xlsx", "blob:accountant"],
    ]);
    expect(revoke).toHaveBeenCalledWith("blob:accountant");
    expect(button(el)!.loading).toBe(false);
  });

  it("blocks missing and backwards dates, then retries a refusal without a report refresh erasing it", async () => {
    setLocale("en-GB");
    let refuseRetry!: (reason: unknown) => void;
    const downloadAccountantExport = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockImplementationOnce(() => new Promise<Blob>((_, reject) => (refuseRetry = reject)));
    const liveData = new LiveData();
    const api = stubApi({ downloadAccountantExport, liveData } as Partial<DashboardApi>);
    const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
      api,
      canExport: true,
    });
    await flush(el);
    expect(button(el)).not.toBeNull();
    await setDate(el, "to", "");
    await flush(el);
    expect(button(el)!.disabled).toBe(true);
    button(el)!.click();
    expect(downloadAccountantExport).not.toHaveBeenCalled();
    await setDate(el, "from", "2030-06-15");
    await setDate(el, "to", "2030-06-01");
    await flush(el);
    expect.soft(dateFilterField(el, "to").error).toBe("The final date is before the first date.");
    expect.soft(api.getSalesPeriod).not.toHaveBeenCalledWith("2030-06-15", "2030-06-01");
    expect(button(el)!.disabled).toBe(true);
    await setDate(el, "to", "2030-06-20");
    await flush(el);
    button(el)!.click();
    await flush(el);
    expect(error(el)).toBe(codeMessage("authorization.not_permitted"));
    const reads = vi.mocked(api.getSalesPeriod).mock.calls.length;
    liveData.refresh();
    await vi.waitFor(() => expect(api.getSalesPeriod).toHaveBeenCalledTimes(reads + 1));
    await flush(el);
    expect(error(el)).toBe(codeMessage("authorization.not_permitted"));
    expect(el.shadowRoot!.querySelector(failedRead)).toBeNull();
    expect(button(el)!.disabled).toBe(false);
    button(el)!.click();
    await flush(el);
    expect(downloadAccountantExport).toHaveBeenCalledTimes(2);
    expect(downloadAccountantExport).toHaveBeenLastCalledWith({
      from: "2030-06-15",
      to: "2030-06-20",
    });
    expect(error(el)).toBeNull();
    expect(button(el)!.loading).toBe(true);
    refuseRetry({ code: "authorization.not_permitted" });
    await flush(el);
    expect(error(el)).toBe(codeMessage("authorization.not_permitted"));
    await setDate(el, "to", "2030-06-21");
    await flush(el);
    expect(error(el)).toBeNull();
  });
});

it("places handover status before the sales and cash-up reports without loading full inventory", async () => {
  const fullRead = vi.fn().mockRejectedValue(new Error("A report must not load inventory receipt"));
  const returnedRead = vi
    .fn()
    .mockResolvedValue({ rows: [], total: 0, page: 0, pageSize: 50, timeZone: "Europe/Madrid" });
  const api = Object.assign(stubApi(), {
    getHandoverWarning: vi
      .fn()
      .mockResolvedValue({ hasEmergencyHandover: true, hasReturnedInvoices: true }),
    listHandoverIntervals: fullRead,
    listReturnedInvoices: returnedRead,
  });
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
  const notice = el.shadowRoot!.querySelector<HTMLElement & { api: DashboardApi }>(
    "dashboard-handover-report-warning",
  );
  expect(notice).not.toBeNull();
  expect(notice!.api).toBe(api);
  await vi.waitFor(() => expect(notice!.shadowRoot!.querySelector("a")).not.toBeNull());
  await setDate(el, "from", "2026-08-01");
  await setDate(el, "to", "2026-08-29");
  await flush(el);
  expect(api.getHandoverWarning).toHaveBeenCalledTimes(1);
  expect(fullRead).not.toHaveBeenCalled();
  expect(returnedRead).not.toHaveBeenCalled();
});
