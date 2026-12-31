import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  dateFilterField,
  expectNoA11yViolations,
  mountWidget,
  openCustomDates,
} from "../widgets/test-helpers.js";
import "./dashboard-sales-screen.js";
import type { SalesScreen } from "./dashboard-sales-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { CategorySalesDto, DailyCloseDto, SalesPeriodDto } from "../api/reporting-api.js";
import { today } from "../date-utils.js";
import { t } from "../i18n/t.js";

const close: DailyCloseDto = {
  overpaid: { count: 0, allIssued: true, rows: [], total: "0.00" },
  timeZone: "Europe/Madrid",
  outsidePayments: [
    {
      id: "p1",
      workingOrderId: "bill-1",
      orderNumber: 77,
      saleId: null,
      invoiceNumber: null,
      nodeId: "box-1",
      settledAt: "2026-11-03T12:00:00.000Z",
      amount: "12.34",
      refunded: "0.00",
      externalProvider: null,
      externalMachine: null,
      externalRef: null,
      state: "captured",
    },
  ],
  businessDay: "2026-08-29",
  vat: {
    byRate: [{ rate: "21.00", base: "100.00", tax: "21.00" }],
    baseTotal: "100.00",
    taxTotal: "21.00",
    grossTotal: "121.00",
  },
  cash: {
    byOrigin: [
      {
        source: "device",
        deviceId: "device-1",
        deviceName: "Bar 1",
        byMethod: [
          { method: "cash", amount: "50.00", tip: "5.00" },
          { method: "card", amount: "71.00", tip: "0.00" },
        ],
        cashTakings: "50.00",
      },
    ],
    tenderTotal: "121.00",
    tipTotal: "5.00",
  },
  departmentTakings: [
    {
      departmentId: "dining",
      departmentName: "Dining",
      active: true,
      byMethod: [{ method: "cash", amount: "50.00", tip: "0.00" }],
      billsClosed: { count: 2, total: "50.00" },
    },
  ],
  closureSummary: {
    billsClosed: { count: 8, total: "121.00" },
    deferredPayments: "0.00",
    received: "121.00",
  },
  counts: { sales: 8, corrections: 0, voids: 1 },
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
    {
      name: "Croquette",
      quantity: "40",
      total: "80.00",
      variants: [{ name: "Ham croquette", quantity: "40", total: "80.00" }],
    },
  ],
};

const direct = (gross: string, net: string, lines: number) => ({ gross, net, lines });

// Every row kind the table draws: a parent with a Directly-in row, a leaf, No category, and Not
// recorded with its own row and a free-text child; and the incomplete note.
const categories: CategorySalesDto = {
  mode: "at_time_of_sale",
  tree: [
    {
      kind: "category",
      id: "c-drinks",
      name: "House drinks",
      depth: 0,
      gross: "20.00",
      net: "17.00",
      direct: direct("5.00", "4.50", 2),
      children: [
        {
          kind: "category",
          id: "c-softs",
          name: "House soft drinks",
          depth: 1,
          gross: "15.00",
          net: "12.50",
          direct: direct("15.00", "12.50", 3),
          children: [],
        },
      ],
    },
    {
      kind: "uncategorised",
      id: "uncategorised",
      name: "",
      depth: 0,
      gross: "3.00",
      net: "2.70",
      direct: direct("3.00", "2.70", 1),
      children: [],
    },
    {
      kind: "not_recorded",
      id: "not_recorded",
      name: "",
      depth: 0,
      gross: "1.00",
      net: "6.00",
      direct: direct("0.00", "2.00", 2),
      children: [
        {
          kind: "free_text",
          id: "Old snacks",
          name: "Old snacks",
          depth: 1,
          gross: "1.00",
          net: "4.00",
          direct: direct("1.00", "4.00", 3),
          children: [],
        },
      ],
    },
  ],
  gross: "24.00",
  net: "25.70",
  grossComplete: false,
  linesWithoutGross: 5,
};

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
    getCategorySales: vi.fn().mockResolvedValue(categories),
    getReportPrinters: vi.fn().mockResolvedValue([{ id: "p-bar", name: "House bar" }]),
    printCategorySales: vi.fn().mockResolvedValue({ jobId: "job-1" }),
    ...overrides,
  } as unknown as DashboardApi;
}
async function flush(el: SalesScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("dashboard-sales-screen a11y (%s theme)", (theme) => {
  it("renders the single-day close accessibly", async () => {
    const { el, host } = await mountWidget<SalesScreen>(
      "dashboard-sales-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders the period roll-up accessibly", async () => {
    const { el, host } = await mountWidget<SalesScreen>(
      "dashboard-sales-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await openCustomDates(el);
    const to = dateFilterField(el, "to");
    to.value = "2030-06-15";
    to.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "2030-06-15" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders the category report, the incomplete note and a sent print accessibly", async () => {
    const { el, host } = await mountWidget<SalesScreen>(
      "dashboard-sales-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-categories]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=gross-incomplete]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=print-status]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders a refused current report and no printers accessibly", async () => {
    const api = stubApi({
      getCategorySales: vi.fn().mockRejectedValue({ code: "sale_classification.invalid" }),
      getReportPrinters: vi.fn().mockResolvedValue([]),
    });
    const { el, host } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api }, theme);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=categories-error]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=no-printers]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=no-printers-sign-in]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the no-printers note with its Printers link accessibly", async () => {
    const api = stubApi({ getReportPrinters: vi.fn().mockResolvedValue([]) });
    const { el, host } = await mountWidget<SalesScreen>(
      "dashboard-sales-screen",
      { api, canManagePrinters: true },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=no-printers-link]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders a refused print accessibly", async () => {
    const api = stubApi({
      printCategorySales: vi.fn().mockRejectedValue({ code: "printer.not_found" }),
    });
    const { el, host } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api }, theme);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=print-categories]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=print-error]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the accountant download and its refusal accessibly", async () => {
    const { el, host } = await mountWidget<SalesScreen>(
      "dashboard-sales-screen",
      {
        api: stubApi({
          downloadAccountantExport: vi
            .fn()
            .mockRejectedValue({ code: "authorization.not_permitted" }),
        }),
        canExport: true,
      },
      theme,
    );
    await flush(el);
    const action = el.shadowRoot!.querySelector<HTMLElement>("[data-test=export-accountant]");
    expect(action).not.toBeNull();
    await expect
      .element(action!.shadowRoot!.querySelector("button")!)
      .toHaveAccessibleDescription(t("sales.accountant_dates"));
    el.canViewHours = true;
    await flush(el);
    await expect
      .element(action!.shadowRoot!.querySelector("button")!)
      .toHaveAccessibleDescription(t("sales.accountant_dates") + " Payroll covers whole months.");
    await expectNoA11yViolations(host);
    action!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=accountant-error]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
