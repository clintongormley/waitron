import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { pressOnBox } from "../testing/phone-press.js";
import { NavigationGuard } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page as browserPage, userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { OrderRowDto } from "../api/orders-api.js";
import type {
  MonthDownloadDto,
  TaxOfficeInvoiceDto,
  TaxOfficePageDto,
  TaxOfficeQuery,
} from "../api/reporting-api.js";
import { en, es, regionalDashboardCatalogues } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { clockTime, monthName } from "../tax-office-download.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { chooseOption, rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import type { TaxOfficeScreen } from "./tax-office-screen.js";
import "./tax-office-screen.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en-GB");
  history.replaceState(null, "", "/invoices");
  localStorage.removeItem("waitron.invoices.table:columns");
});
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLocale(locale);
  history.replaceState(null, "", "/");
});

function invoice(over: Partial<TaxOfficeInvoiceDto> = {}): TaxOfficeInvoiceDto {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    number: "A/12",
    kind: "F2",
    issuedAt: "2026-11-05T10:30:00.000Z",
    issueDate: "2026-11-05",
    operationDate: null,
    customerName: null,
    customerTaxId: null,
    vat: [{ rate: "10.00", base: "10.00", tax: "1.00" }],
    total: "11.00",
    corrects: [],
    reissueOf: null,
    cancelledAt: null,
    ...over,
  };
}

const twoRates = invoice({
  id: "00000000-0000-4000-8000-0000000000a2",
  number: "B/7",
  kind: "F1",
  customerName: "Comidas Ruiz SL",
  customerTaxId: "B12345678",
  vat: [
    { rate: "10.00", base: "20.00", tax: "2.00" },
    { rate: "21.00", base: "10.00", tax: "2.10" },
  ],
  total: "34.10",
});

const page = (rows: TaxOfficeInvoiceDto[], next: TaxOfficePageDto["next"] = null) => ({
  rows,
  next,
  timeZone: "Europe/Madrid",
});

/** The screen with the app shell's part played: the shell holds the month file's view, takes a
 * request's answer into it and marks a downloaded or missing file settled. */
async function mount(api: Partial<DashboardApi>, props: Partial<TaxOfficeScreen> = {}) {
  const { el } = await mountWidget<TaxOfficeScreen>("dashboard-tax-office-screen", {
    api: {
      liveData: new LiveData(),
      getTaxOfficeMonthDownload: vi.fn().mockResolvedValue({ status: "none" }),
      ...api,
    } as DashboardApi,
    ...props,
  });
  el.addEventListener("tax-office-month-requested", (event) => {
    el.monthFile = (event as CustomEvent<MonthDownloadDto>).detail;
  });
  el.addEventListener("tax-office-month-settled", (event) => {
    el.settledFile = (event as CustomEvent<{ id: string }>).detail.id;
  });
  return el;
}

const table = (el: TaxOfficeScreen) => el.shadowRoot!.querySelector("wt-data-table")!;
const dateFilter = (el: TaxOfficeScreen, range: "issued" | "operation") =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-date-range-filter"]>(
    `wt-date-range-filter[data-range="${range}"]`,
  )!;
const field = (el: TaxOfficeScreen, name: string) =>
  (el.shadowRoot!.querySelector(`[name="${name}"]`) ??
    dateFilter(
      el,
      name.startsWith("operation") ? "operation" : "issued",
    )?.shadowRoot!.querySelector(`[name="${name}"]`)) as HTMLElement & {
    error: string;
    value: string;
  };
async function setFiltersOpen(el: TaxOfficeScreen, open: boolean) {
  const subject = table(el);
  await subject.updateComplete;
  const trigger = subject.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
  if (trigger.getAttribute("aria-expanded") !== String(open)) trigger.click();
  await subject.updateComplete;
}

async function chooseDate(el: TaxOfficeScreen, range: "issued" | "operation", key: string) {
  await setFiltersOpen(el, range === "operation");
  const chip = dateFilter(el, range);
  const presets = chip.shadowRoot!.querySelector("wt-combobox");
  if (presets) {
    await chooseOption(presets, key);
    await chip.updateComplete;
    return;
  }
  const menu = chip.shadowRoot!.querySelector("wt-row-actions")!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
  await userEvent.click(menu.querySelector<HTMLElement>(`[data-choice="${key}"]`)!);
  await chip.updateComplete;
}
const tableText = async (el: TaxOfficeScreen) => {
  await table(el).updateComplete;
  return table(el).shadowRoot!.textContent!.replace(/\s+/g, " ");
};
const lastQuery = (list: ReturnType<typeof vi.fn>) => list.mock.calls.at(-1)![0] as TaxOfficeQuery;

it("offers distinct Issued and Operation preset menus before showing custom dates", async () => {
  vi.setSystemTime(new Date(2028, 0, 15, 12));
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  const issued = dateFilter(el, "issued");
  const operation = dateFilter(el, "operation");
  expect(issued?.getAttribute("heading")).toBe("Issued");
  expect(operation?.getAttribute("heading")).toBe("Operation");
  expect(issued?.shadowRoot?.querySelector("wt-input")).toBeNull();
  expect(operation?.shadowRoot?.querySelector("wt-input")).toBeNull();
  const subject = table(el);
  await subject.updateComplete;
  const filters = subject.shadowRoot!.querySelector(".filters-trigger")!;
  const issuedBox = issued.shadowRoot!.querySelector("wt-row-actions")!.getBoundingClientRect();
  expect(issuedBox.width).toBeGreaterThan(0);
  expect(issuedBox.right).toBeLessThan(filters.getBoundingClientRect().left);
  await setFiltersOpen(el, true);
  const fieldset = el.shadowRoot!.querySelector('[slot="filters-start"]')!;
  expect(fieldset.contains(operation)).toBe(true);
  const labels = [...fieldset.querySelectorAll("h3")].map((heading) => heading.textContent);
  expect(labels).toEqual(["Amount", "VAT rate", "Kind", "Operation"]);
  expect(operation.shadowRoot!.querySelector("wt-combobox")?.value).toBe("any");
  expect(operation.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
  await chooseDate(el, "issued", "last-month");
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({ from: "2027-12-01", to: "2027-12-31" });
  expect(monthButton(el).textContent!.trim()).toBe("Download December 2027");
  await chooseDate(el, "operation", "this-month");
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({
    from: "2027-12-01",
    to: "2027-12-31",
    operationFrom: "2028-01-01",
    operationTo: "2028-01-31",
  });
  await chooseDate(el, "operation", "any");
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({ from: "2027-12-01", to: "2027-12-31" });
  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(4);
});

it("restores preset and one-sided operation dates when going back", async () => {
  vi.setSystemTime(new Date(2028, 0, 15, 12));
  history.replaceState(null, "", "/invoices/from/2028-01-01/to/2028-01-31/operation-to/2028-01-04");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  const operation = dateFilter(el, "operation");
  await setFiltersOpen(el, true);
  const preset = operation.shadowRoot!.querySelector("wt-combobox")!;
  const trigger = () => preset.shadowRoot!.querySelector('[part="value"]')!.textContent!.trim();
  expect(trigger()).toBe("Until 4 Jan 2028");
  await expect.element(browserPage.getByRole("combobox", { name: "Operation" })).toBeVisible();
  await chooseDate(el, "issued", "last-month");
  await chooseDate(el, "operation", "any");
  await chooseDate(el, "issued", "custom");
  const back = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history.go(-2);
  await back;
  await setFiltersOpen(el, true);
  await vi.waitFor(() => {
    expect(dateFilter(el, "issued").chosen).toBe("this-month");
    expect(operation.chosen).toBe("custom");
    expect(trigger()).toBe("Until 4 Jan 2028");
    expect(browserPage.getByRole("combobox", { name: "Operation" }).query()).not.toBeNull();
    expect(lastQuery(listTaxOfficeInvoices)).toEqual({
      from: "2028-01-01",
      to: "2028-01-31",
      operationTo: "2028-01-04",
    });
  });
});

it.each(["last-month", "this-month"])(
  "shows %s immediately after a date refusal and starts a fresh read",
  async (preset) => {
    vi.setSystemTime(new Date(2028, 0, 15, 12));
    let answer!: (result: TaxOfficePageDto) => void;
    const pending = new Promise<TaxOfficePageDto>((resolve) => (answer = resolve));
    const listTaxOfficeInvoices = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "from" } })
      .mockReturnValueOnce(pending);
    const el = await mount({ listTaxOfficeInvoices });
    await vi.waitFor(() => expect(field(el, "from").error).toBe(en["tax_office.refused.date"]));
    await chooseDate(el, "issued", preset);

    expect(dateFilter(el, "issued").chosen).toBe(preset);
    expect(dateFilter(el, "issued").shadowRoot!.querySelector("wt-input")).toBeNull();
    expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2);
    answer(page([]));
    await vi.waitFor(() => expect(table(el).loading).toBe(false));
  },
);

it("keeps the custom fields open when a correction happens to match a preset", async () => {
  vi.setSystemTime(new Date(2028, 0, 15, 12));
  history.replaceState(null, "", "/invoices/from/2027-12-02/to/2027-12-31");
  const listTaxOfficeInvoices = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "from" } })
    .mockResolvedValueOnce(page([invoice()]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(field(el, "from").error).toBe(en["tax_office.refused.date"]));

  changeField(el, "from", "2027-12-01");
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({ from: "2027-12-01", to: "2027-12-31" });
  const issued = dateFilter(el, "issued");
  await issued.updateComplete;
  expect(issued.chosen).toBe("custom");
  expect(field(el, "from").error).toBe("");
});

it("lists the route's rows, one line per VAT rate, with the kind, customer and total", async () => {
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice(), twoRates]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  expect(table(el).rows).toHaveLength(2);
  const text = await tableText(el);
  const singleLine = table(el).shadowRoot!.querySelector(
    'tbody tr[data-row-key="00000000-0000-4000-8000-000000000001"]',
  )!;
  expect(singleLine.getBoundingClientRect().height).toBeLessThanOrEqual(52);
  const arrowLink = singleLine.querySelector("a.pinned-row-link")!;
  expect(arrowLink.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(text).toContain("A/12");
  expect(text).toContain("Comidas Ruiz SL");
  expect(text).toContain("B12345678");
  expect(text).toContain("34.10");
  const kinds = [...table(el).shadowRoot!.querySelectorAll("abbr")].map((kind) => [
    kind.textContent!.trim(),
    kind.title,
  ]);
  expect(kinds).toEqual([
    ["F2", en["tax_office.kind.F2"]],
    ["F1", en["tax_office.kind.F1"]],
  ]);
  const root = table(el).shadowRoot!;
  const row = root.querySelector<HTMLTableRowElement>(`[data-row-key="${twoRates.id}"]`)!;
  const lines = (part: string) =>
    [...row.querySelectorAll(`[part~="${part}"]`)].map((line) => line.textContent!.trim());
  expect(lines("base")).toEqual([
    expect.stringContaining("20.00"),
    expect.stringContaining("10.00"),
  ]);
  expect(lines("rate")).toEqual(["10%", "21%"]);
  expect(lines("tax")).toEqual([expect.stringContaining("2.00"), expect.stringContaining("2.10")]);

  for (const column of ["total", "base", "rate", "tax"]) {
    const heading = root.querySelector<HTMLTableCellElement>(`th[part="column-${column}"]`)!;
    for (const element of [heading, row.cells[heading.cellIndex]!]) {
      const style = getComputedStyle(element);
      expect.soft(style.textAlign, column).toBe("end");
      expect.soft(style.fontVariantNumeric, column).toBe("tabular-nums");
    }
  }
});

it("writes each rate as Spanish writes a percentage, under the Spanish headings", async () => {
  setLocale("es-ES");
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])) });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  await table(el).updateComplete;
  const rates = [...table(el).shadowRoot!.querySelectorAll('[part~="rate"]')].map(
    (line) => line.textContent,
  );
  expect(rates).toEqual([
    new Intl.NumberFormat("es-ES", { style: "percent" }).format(0.1),
    new Intl.NumberFormat("es-ES", { style: "percent" }).format(0.21),
  ]);
  expect(rates[1]).toMatch(/^21\s%$/);
  const headings = [...table(el).shadowRoot!.querySelectorAll("th:not([data-pinned=end])")].map(
    (th) => th.textContent!.trim(),
  );
  expect(headings).toEqual(
    (["number", "kind", "issued", "customer", "total", "base", "rate", "tax"] as const).map(
      (column) => es[`tax_office.col.${column}`],
    ),
  );
});

it("offers every column but the invoice number in a translated chooser, and remembers a hidden one", async () => {
  setLocale("es-ES");
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])) });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  await table(el).updateComplete;
  const root = table(el).shadowRoot!;

  expect(root.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
    tableDefaultWords("es-ES").customiseColumns,
  );
  expect(
    [...root.querySelectorAll<HTMLInputElement>("input[data-column]")].map((box) => [
      box.dataset.column,
      box.checked,
    ]),
  ).toEqual(
    ["kind", "issued", "customer", "total", "base", "rate", "tax"].map((key) => [key, true]),
  );
  const box = root.querySelector<HTMLInputElement>('input[data-column="customer"]')!;
  box.checked = false;
  box.dispatchEvent(new Event("change"));
  await table(el).updateComplete;

  expect([...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim())).not.toContain(
    es["tax_office.col.customer"],
  );
  expect(JSON.parse(localStorage.getItem("waitron.invoices.table:columns")!)).toEqual({
    customer: false,
  });
});

it("links to the guide page on showing invoices to the tax office", async () => {
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) });

  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("a.guide")!;
  expect(link.getAttribute("href")).toBe("/help/en/invoices");
  expect(link.textContent).toBe(en["tax_office.guide"]);
});

it("shows the issue time on the venue's calendar", async () => {
  vi.setSystemTime(new Date("2026-11-05T03:00:00Z"));
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue({
      rows: [invoice({ issuedAt: "2026-11-05T02:30:00.000Z", issueDate: "2026-11-04" })],
      next: null,
      timeZone: "America/New_York",
    }),
  });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  const text = await tableText(el);
  expect(text).toContain("Today 21:30");
});

it("defaults the issue range to the current month", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2028, 1, 10, 12) });
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalled());

  expect(listTaxOfficeInvoices.mock.calls[0]![0]).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  expect(dateFilter(el, "issued").chosen).toBe("this-month");
  await chooseDate(el, "issued", "custom");
  expect(field(el, "from").value).toBe("2028-02-01");
  expect(field(el, "to").value).toBe("2028-02-29");
});

it.each([
  ["q", "Ruiz", { q: "Ruiz" }],
  ["rate", "21", { rate: "21" }],
  ["amount", "34.10", { amount: "34.10" }],
] as const)("sends the %s filter as its query parameter", async (name, value, sent) => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1));

  await setFiltersOpen(el, name !== "q");
  const input = field(el, name).shadowRoot!.querySelector("input")!;
  await userEvent.type(input, value);
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() =>
    expect(lastQuery(listTaxOfficeInvoices)).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      ...sent,
    }),
  );
  expect(location.pathname).toContain(`/${name}/`);
});

it("shows a negative amount to two decimals after leaving without issuing another read", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1));
  await setFiltersOpen(el, true);
  const amount = field(el, "amount");
  const input = amount.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "-4.5");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(lastQuery(listTaxOfficeInvoices).amount).toBe("-4.5"));
  input.blur();
  await (amount as HTMLElementTagNameMap["wt-price-input"]).updateComplete;
  expect(input.value).toBe("-4.50");
  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2);
});

it("keeps the amount filter explanation visible below the field", async () => {
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) });
  await setFiltersOpen(el, true);
  const root = field(el, "amount").shadowRoot!;
  const input = root.querySelector("input")!;
  expect(input.placeholder).toBe("");
  const help = root.querySelector<HTMLElement>("[data-hint]")!;
  expect(help.textContent).toBe(en["tax_office.amount_hint"]);
  expect(help.getBoundingClientRect().height).toBeGreaterThan(1);
  expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(help.id);
});

it("marks a leading-zero amount when leaving the filter", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await setFiltersOpen(el, true);
  const amount = field(el, "amount");
  const input = amount.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "07");
  input.blur();
  await el.updateComplete;
  expect(amount.error).toBe(en["tax_office.refused.amount"]);
});

it.each([
  ["ca-ES", "Cerca"],
  ["ca-ES-valencia", "Busca"],
] as const)("shows the invoice heading and filters in %s", async (locale, search) => {
  setLocale(locale);
  const words = { ...regionalDashboardCatalogues["ca-ES"], ...regionalDashboardCatalogues[locale] };
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])) });
  await setFiltersOpen(el, true);

  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Factures");
  expect(dateFilter(el, "issued").heading).toBe(words["tax_office.issued_dates"]);
  expect(field(el, "q").getAttribute("label")).toBe(search);
  expect([...el.shadowRoot!.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual([
    words["tax_office.amount"],
    words["tax_office.rate"],
    words["tax_office.kind"],
    words["tax_office.operation_dates"],
  ]);
});

it.each(["gl-ES", "eu-ES"] as const)(
  "shows the invoice issue-date and amount filters in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])) });
    await setFiltersOpen(el, true);
    const words = regionalDashboardCatalogues[locale];
    expect(dateFilter(el, "issued").heading).toBe(words["tax_office.issued_dates"]);
    expect(field(el, "amount").getAttribute("label")).toBe(words["tax_office.amount"]);
  },
);

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "explains an invalid invoice amount in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) });
    await setFiltersOpen(el, true);
    const amount = field(el, "amount");
    const input = amount.shadowRoot!.querySelector("input")!;
    await userEvent.fill(input, "07");
    input.blur();
    await el.updateComplete;

    expect(amount.error).toBe(regionalDashboardCatalogues["ca-ES"]["tax_office.refused.amount"]);
    expect(amount.error).toContain("12,10");
  },
);

it("sends the issue range, the operation range and the kind as their query parameters", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1));
  const change = (name: string, value: string) =>
    field(el, name).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );

  await chooseDate(el, "issued", "custom");
  await chooseDate(el, "operation", "custom");
  change("from", "2026-10-01");
  change("to", "2026-10-31");
  change("operationFrom", "2026-09-01");
  change("operationTo", "2026-09-30");
  change("kind", "R5");

  await vi.waitFor(() =>
    expect(lastQuery(listTaxOfficeInvoices)).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
      operationFrom: "2026-09-01",
      operationTo: "2026-09-30",
      kind: "R5",
    }),
  );
});

it("reads the filters from the address", async () => {
  history.replaceState(
    null,
    "",
    "/invoices/from/2026-10-01/to/2026-10-31/q/Ruiz/rate/21/amount/34.10/operation-from/2026-09-01/operation-to/2026-09-30/kind/F1",
  );
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalled());

  expect(listTaxOfficeInvoices.mock.calls[0]![0]).toEqual({
    from: "2026-10-01",
    to: "2026-10-31",
    q: "Ruiz",
    rate: "21",
    amount: "34.10",
    operationFrom: "2026-09-01",
    operationTo: "2026-09-30",
    kind: "F1",
  });
  expect(table(el).shadowRoot!.querySelector(".filter-tags")?.textContent).toContain(
    "Operation: 1\u00a0– 30\u00a0Sep\u00a02026",
  );
});

it("clears the panel filters in one read and restores them on Back with the panel open", async () => {
  const base = "/invoices/from/2026-11-01/to/2026-11-30/q/Ruiz";
  const filtered = `${base}/rate/21.00/amount/34.10/operation-to/2026-11-05/kind/F1`;
  history.replaceState(null, "", filtered);
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([twoRates]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  const root = table(el).shadowRoot!;
  const trigger = root.querySelector<HTMLButtonElement>(".filters-trigger");
  expect(trigger).not.toBeNull();
  await userEvent.click(trigger!);
  await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-clear-all")!);

  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2));
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({
    from: "2026-11-01",
    to: "2026-11-30",
    q: "Ruiz",
  });
  expect(location.pathname).toBe(base);
  expect(trigger!.getAttribute("aria-expanded")).toBe("true");

  const back = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await back;
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(3));
  expect(location.pathname).toBe(filtered);
  expect(trigger!.getAttribute("aria-expanded")).toBe("true");
  expect(field(el, "rate").value).toBe("21.00");
  expect(field(el, "amount").value).toBe("34.10");
  expect(field(el, "kind").value).toBe("F1");
  expect(dateFilter(el, "operation").to?.value).toBe("2026-11-05");
  expect(root.querySelector(".filter-tags")?.textContent).toContain("Operation: Until 5 Nov 2026");
});

it("offers R1 in the kind filter and reads it from the address", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30/kind/R1");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalled());

  expect(lastQuery(listTaxOfficeInvoices).kind).toBe("R1");
  const options = (field(el, "kind") as unknown as { options: { value: string; label: string }[] })
    .options;
  expect(options).toContainEqual({ value: "R1", label: "R1 Corrective invoice" });
});

it("asks for the next page with the keyset the last page named, and adds its rows", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30/kind/F2");
  const next = { at: "2026-11-05T10:30:00.000Z", id: "sale-1" };
  const listTaxOfficeInvoices = vi
    .fn()
    .mockResolvedValueOnce(page([invoice()], next))
    .mockResolvedValueOnce(page([invoice({ id: "sale-0", number: "A/11" })]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=more]")!);

  await vi.waitFor(() => expect(table(el).rows).toHaveLength(2));
  expect(listTaxOfficeInvoices.mock.calls[1]![0]).toEqual({
    from: "2026-11-01",
    to: "2026-11-30",
    kind: "F2",
    after: next,
  });
  expect(el.shadowRoot!.querySelector("[data-test=more]")).toBeNull();
});

it("reads the next page with the listed rows' filter while a new range is half typed", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const next = { at: "2026-11-05T10:30:00.000Z", id: "sale-1" };
  const listTaxOfficeInvoices = vi
    .fn()
    .mockResolvedValueOnce(page([invoice()], next))
    .mockResolvedValueOnce(page([invoice({ id: "sale-0", number: "A/11" })]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  await chooseDate(el, "issued", "custom");
  field(el, "from").dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "" }, bubbles: true, composed: true }),
  );

  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=more]")!);

  await vi.waitFor(() => expect(table(el).rows).toHaveLength(2));
  expect(listTaxOfficeInvoices.mock.calls[1]![0]).toEqual({
    from: "2026-11-01",
    to: "2026-11-30",
    after: next,
  });
});

const printableOrder: OrderRowDto = {
  kind: "bill",
  id: "bill-2",
  at: twoRates.issuedAt,
  orderNumber: 8,
  label: null,
  partyId: null,
  partyName: null,
  tables: [],
  counter: true,
  saleId: twoRates.id,
  invoiceNumber: twoRates.number,
  invoiceType: "F1",
  correctives: [],
  status: "paid",
  credited: null,
  total: twoRates.total,
  stillOwed: null,
  staff: [],
  departedAt: null,
};

const preview = (order: OrderRowDto | null = null) => ({
  kind: "a4" as const,
  invoiceNumber: twoRates.number,
  pages: [],
  order,
});

const issuedList = "/invoices/from/2026-11-01/to/2026-11-30";
const invoiceAddress = `${issuedList}/invoice/${twoRates.id}`;

function invoiceWindow(el: TaxOfficeScreen) {
  return el.shadowRoot!.querySelector("dashboard-invoice-preview-dialog");
}

async function visiblePreview(el: TaxOfficeScreen) {
  await vi.waitFor(() =>
    expect(invoiceWindow(el)?.shadowRoot?.querySelector("wt-modal")?.open).toBe(true),
  );
  return invoiceWindow(el)!.shadowRoot!.querySelector("wt-modal")!;
}

async function previewOpener(el: TaxOfficeScreen, index = 0) {
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  await table(el).updateComplete;
  return table(el).shadowRoot!.querySelectorAll<HTMLAnchorElement>("a.row-activate")[index]!;
}

it("gives an invoice row one link, opens its preview with Enter and returns focus on Escape", async () => {
  history.replaceState(null, "", `${issuedList}/q/B%2F7`);
  const getTaxOfficeInvoicePreview = vi.fn().mockResolvedValue(preview());
  const downloadTaxOfficeInvoicePdf = vi.fn();
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview,
    downloadTaxOfficeInvoicePdf,
  });

  const link = await previewOpener(el);
  expect(link?.getAttribute("href")).toBe(invoiceAddress);
  const row = link.closest("tr")!;
  expect(row.querySelectorAll('a:not([tabindex="-1"]), button')).toHaveLength(1);
  const marker = row.querySelector("td:last-child wt-icon[name=chevron-right]");
  expect(marker).not.toBeNull();
  const markerLink = marker?.closest("td")?.querySelector("a[href]");
  expect(markerLink?.getAttribute("href")).toBe(invoiceAddress);
  expect(row.querySelector('[part="open"]')?.textContent?.trim()).toBe("B/7");
  expect(link.getAttribute("aria-label")).toBe(
    en["tax_office.open_label"].replace("{number}", "B/7"),
  );
  link.focus();
  await userEvent.keyboard("{Enter}");

  const dialog = await visiblePreview(el);
  expect(dialog.heading).toBe("B/7");
  expect(getTaxOfficeInvoicePreview).toHaveBeenCalledExactlyOnceWith(
    twoRates.id,
    expect.any(AbortSignal),
  );
  expect(downloadTaxOfficeInvoicePdf).not.toHaveBeenCalled();
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(dialog.open).toBe(false);
  expect(table(el).shadowRoot!.activeElement).toBe(link);
});

it("opens one preview from a later cell's blank space and restores focus to that row", async () => {
  const getTaxOfficeInvoicePreview = vi.fn().mockResolvedValue(preview());
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview,
  });
  await previewOpener(el);
  const found = table(el);
  const row = found.shadowRoot!.querySelector<HTMLElement>(
    `tbody tr[data-row-key="${twoRates.id}"]`,
  )!;
  const { button: opener, click } = await rowBlankSpot(row.querySelector("td:nth-child(3)")!);
  expect(opener.getAttribute("aria-label")).toBe(
    en["tax_office.open_label"].replace("{number}", "B/7"),
  );

  await click();
  const dialog = await visiblePreview(el);
  expect(getTaxOfficeInvoicePreview).toHaveBeenCalledExactlyOnceWith(
    twoRates.id,
    expect.any(AbortSignal),
  );
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-test=preview-close]")!);
  await closed;
  expect(found.shadowRoot!.activeElement).toBe(opener);
});

it("opens an off-page invoice from a saved address without downloading its PDF", async () => {
  history.replaceState(null, "", `${issuedList}/invoice/${twoRates.id.toUpperCase()}`);
  const next = { at: invoice().issuedAt, id: invoice().id };
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice()], next));
  const getTaxOfficeInvoicePreview = vi.fn().mockResolvedValue(preview());
  const downloadTaxOfficeInvoicePdf = vi.fn();
  const el = await mount({
    listTaxOfficeInvoices,
    getTaxOfficeInvoicePreview,
    downloadTaxOfficeInvoicePdf,
  });

  const dialog = await visiblePreview(el);
  await vi.waitFor(() => expect(dialog.heading).toBe("B/7"));
  expect(table(el).rows).toEqual([invoice()]);
  expect(el.shadowRoot!.querySelector("[data-test=more]")).not.toBeNull();
  expect(listTaxOfficeInvoices).toHaveBeenCalledExactlyOnceWith({
    from: "2026-11-01",
    to: "2026-11-30",
  });
  expect(getTaxOfficeInvoicePreview).toHaveBeenCalledExactlyOnceWith(
    twoRates.id,
    expect.any(AbortSignal),
  );
  expect(downloadTaxOfficeInvoicePdf).not.toHaveBeenCalled();
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-test=preview-close]")!);
  await vi.waitFor(() => expect(location.pathname).toBe(issuedList));
  expect(dialog.open).toBe(false);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
});

it("uses Back and Forward for the row preview while keeping the loaded pages and filters", async () => {
  const base = `${issuedList}/kind/F1`;
  history.replaceState(null, "", base);
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  onTestFinished(() => guard.dispose());
  const listTaxOfficeInvoices = vi
    .fn()
    .mockResolvedValueOnce(
      page([invoice({ kind: "F1" })], { at: invoice().issuedAt, id: invoice().id }),
    )
    .mockResolvedValueOnce(page([twoRates]));
  const el = await mount({
    listTaxOfficeInvoices,
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue(preview()),
  });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=more]")!);
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(2));
  const link = await previewOpener(el, 1);
  link.click();
  const dialog = await visiblePreview(el);
  expect(location.pathname).toBe(`${invoiceAddress}/kind/F1`);

  history.back();
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  expect(location.pathname).toBe(base);
  expect(table(el).shadowRoot!.activeElement).toBe(link);
  history.forward();
  await visiblePreview(el);
  expect(dialog.heading).toBe("B/7");
  expect(table(el).rows).toHaveLength(2);
  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2);
});

it("commits the pending search before opening an invoice from a row", async () => {
  history.replaceState(null, "", issuedList);
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([twoRates]));
  const el = await mount({
    listTaxOfficeInvoices,
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue(preview()),
  });
  const link = await previewOpener(el);
  changeField(el, "q", "Ruiz");
  link.click();
  const dialog = await visiblePreview(el);
  expect(lastQuery(listTaxOfficeInvoices).q).toBe("Ruiz");
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-test=preview-close]")!);
  await vi.waitFor(() => expect(location.pathname).toBe(`${issuedList}/q/Ruiz`));
  expect(field(el, "q").value).toBe("Ruiz");
});

it("keeps a half-typed date while applying a pending search when opening an invoice", async () => {
  history.replaceState(null, "", issuedList);
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  onTestFinished(() => guard.dispose());
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([twoRates]));
  const el = await mount({
    listTaxOfficeInvoices,
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue(preview()),
  });
  const link = await previewOpener(el);
  await chooseDate(el, "issued", "custom");
  changeField(el, "from", "");
  changeField(el, "q", "Ruiz");
  link.click();
  const dialog = await visiblePreview(el);
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({
    from: "2026-11-01",
    to: "2026-11-30",
    q: "Ruiz",
  });
  expect(location.pathname).toBe(`${invoiceAddress}/q/Ruiz`);
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-test=preview-close]")!);
  await vi.waitFor(() => expect(location.pathname).toBe(`${issuedList}/q/Ruiz`));
  expect(field(el, "from")).not.toBeNull();
  expect(field(el, "from").value).toBe("");
  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2);
});

it.each([
  ["missing", "dismiss"],
  ["malformed", "dismiss"],
  ["missing", "search"],
  ["missing", "open another invoice"],
] as const)(
  "keeps the dated list and a notice for a %s invoice link until %s",
  async (kind, clear) => {
    history.replaceState(
      null,
      "",
      kind === "missing" ? invoiceAddress : `${issuedList}/invoice/B-7`,
    );
    const getTaxOfficeInvoicePreview = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice_delivery.not_found" })
      .mockResolvedValue({ ...preview(), invoiceNumber: "A/12" });
    const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice()]));
    const el = await mount({
      listTaxOfficeInvoices,
      getTaxOfficeInvoicePreview,
    });
    const notice = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      );
    await vi.waitFor(() => expect(notice()?.message).toBe("That invoice was not found."));
    expect(location.pathname).toBe(issuedList);
    expect(table(el).rows).toEqual([invoice()]);
    expect(invoiceWindow(el)?.shadowRoot?.querySelector("wt-modal")?.open).toBe(false);
    expect(getTaxOfficeInvoicePreview).toHaveBeenCalledTimes(kind === "missing" ? 1 : 0);
    if (kind === "missing") {
      await expect
        .poll(() => el.shadowRoot!.activeElement)
        .toBe(el.shadowRoot!.querySelector("h1"));
    }
    if (clear === "search") {
      changeField(el, "q", "A/12");
      await vi.waitFor(() => expect(lastQuery(listTaxOfficeInvoices).q).toBe("A/12"));
    } else if (clear === "open another invoice") {
      (await previewOpener(el)).focus();
      await userEvent.keyboard("{Enter}");
      const dialog = await visiblePreview(el);
      await expect.poll(() => dialog.heading).toBe("A/12");
    } else {
      await userEvent.click(notice()!.shadowRoot!.querySelector<HTMLElement>("wt-icon-button")!);
    }
    await vi.waitFor(() => expect(notice()).toBeNull());
  },
);

it("clears a missing invoice notice when Back returns to a different date range", async () => {
  const earlierList = "/invoices/from/2026-10-01/to/2026-10-31";
  history.replaceState(null, "", earlierList);
  history.pushState(null, "", invoiceAddress);
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice()]));
  const el = await mount({
    listTaxOfficeInvoices,
    getTaxOfficeInvoicePreview: vi.fn().mockRejectedValue({ code: "invoice_delivery.not_found" }),
  });
  const notice = () => el.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]');
  await vi.waitFor(() => expect(notice()).not.toBeNull());

  history.back();
  await vi.waitFor(() => expect(lastQuery(listTaxOfficeInvoices).from).toBe("2026-10-01"));
  expect(location.pathname).toBe(earlierList);
  await expect.poll(notice).toBeNull();
});

it("leaves a closed invoice's late reply out of the next preview", async () => {
  let answer!: (value: ReturnType<typeof preview>) => void;
  const getTaxOfficeInvoicePreview = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    )
    .mockResolvedValueOnce({ ...preview(), invoiceNumber: "A/12" });
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates, invoice()])),
    getTaxOfficeInvoicePreview,
  });
  await userEvent.click(await previewOpener(el));
  const first = await visiblePreview(el);
  const closed = new Promise((resolve) =>
    first.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(first.querySelector<HTMLElement>("[data-test=preview-close]")!);
  await closed;
  expect(getTaxOfficeInvoicePreview.mock.calls[0]![1].aborted).toBe(true);

  await userEvent.click(await previewOpener(el, 1));
  const second = await visiblePreview(el);
  answer(preview(printableOrder));
  await invoiceWindow(el)!.updateComplete;
  expect(second.heading).toBe("A/12");
  expect(second.querySelector("[data-test=preview-print]")).toBeNull();
});

it("offers Print for the visible bill and opens its invoice printer chooser", async () => {
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue(preview(printableOrder)),
    getOrder: vi.fn().mockResolvedValue({ row: printableOrder, deliveries: null }),
  });

  await userEvent.click(await previewOpener(el));
  const dialog = await visiblePreview(el);
  const print = dialog.querySelector<HTMLElement>("[data-test=preview-print]")!;
  expect(print.textContent?.trim()).toBe("Print…");
  await userEvent.click(print);
  const chooser = invoiceWindow(el)!.shadowRoot!.querySelector("dashboard-order-reprint-dialog")!;
  await vi.waitFor(() => expect(chooser.shadowRoot?.querySelector("wt-dialog")?.open).toBe(true));
  expect(chooser.row).toEqual(printableOrder);
  expect(chooser.mode).toBe("invoice");
  expect(chooser.shadowRoot!.querySelector("[data-test=document-back]")).toBeNull();
});

it.each([
  [1280, 800],
  [390, 780],
])(
  "closes the print window after a receipt and says so above the buttons, over a page longer than a %i by %i screen",
  async (width, height) => {
    const before = [innerWidth, innerHeight] as const;
    await browserPage.viewport(width, height);
    onTestFinished(() => browserPage.viewport(...before));
    const paper = Object.assign(document.createElement("canvas"), { width: 1400, height: 4000 });
    const data = paper.toDataURL().split(",")[1]!;
    const receipt = { ...printableOrder, invoiceType: "F2" as const };
    const reprintOrder = vi.fn().mockResolvedValue({ jobId: "job-1", invoiceNumber: "B/7" });
    const el = await mount({
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
      getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue({
        ...preview(receipt),
        pages: [{ data, width: 1400, height: 4000 }],
      }),
      getOrderPrinters: vi.fn().mockResolvedValue([{ id: "printer-1", name: "Bar" }]),
      reprintOrder,
    });
    await userEvent.click(await previewOpener(el));
    const dialog = await visiblePreview(el);
    await expect
      .poll(() => dialog.querySelector(".invoice-page")!.getBoundingClientRect().height)
      .toBeGreaterThan(innerHeight);
    const print = dialog.querySelector<HTMLElement>("[data-test=preview-print]")!;
    await userEvent.click(print);
    const root = invoiceWindow(el)!.shadowRoot!;
    const chooser = root.querySelector("dashboard-order-reprint-dialog")!;
    await vi.waitFor(() =>
      expect(chooser.shadowRoot!.querySelector("wt-combobox")?.value).toBe("printer-1"),
    );
    const chooserWindow = chooser
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    expect(chooserWindow.open).toBe(true);
    await userEvent.click(chooser.shadowRoot!.querySelector<HTMLElement>("[data-test=print]")!);
    await expect.poll(() => chooserWindow.open).toBe(false);
    expect(reprintOrder).toHaveBeenCalledExactlyOnceWith("bill-2", "printer-1");
    expect(dialog.open).toBe(true);
    const notice = dialog.querySelector("wt-toast")!;
    await expect
      .poll(() => notice.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim())
      .toBe("Receipt B/7 queued for Bar.");
    const box = notice.getBoundingClientRect();
    expect(box.height).toBeGreaterThan(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(print.getBoundingClientRect().top);
    expect(print.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    await expect.poll(() => root.activeElement).toBe(print);
  },
);

it("hides Print without a visible bill and downloads one PDF on request", async () => {
  const downloadTaxOfficeInvoicePdf = vi.fn().mockResolvedValue(new Blob(["%PDF"]));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:the-pdf");
  const clicked: { href: string; download: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push({ href: this.href, download: this.download });
  });
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue(preview()),
    downloadTaxOfficeInvoicePdf,
  });

  await userEvent.click(await previewOpener(el));
  const dialog = await visiblePreview(el);
  expect(dialog.querySelector("[data-test=preview-print]")).toBeNull();
  const download = dialog.querySelector<HTMLElement>("[data-test=preview-download]")!;
  pressOnBox(download);
  expect(downloadTaxOfficeInvoicePdf).not.toHaveBeenCalled();
  await userEvent.click(download);
  await vi.waitFor(() => expect(clicked).toEqual([{ href: "blob:the-pdf", download: "B-7.pdf" }]));
  expect(downloadTaxOfficeInvoicePdf).toHaveBeenCalledExactlyOnceWith(twoRates.id);
});

it("disables download for a failed off-page preview until retry supplies the number", async () => {
  history.replaceState(null, "", invoiceAddress);
  const getTaxOfficeInvoicePreview = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValueOnce(preview());
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])),
    getTaxOfficeInvoicePreview,
  });

  const dialog = await visiblePreview(el);
  await vi.waitFor(() => expect(dialog.querySelector("[data-first-read-failed]")).not.toBeNull());
  expect(table(el).errorMessage).toBe("");
  expect(table(el).rows).toHaveLength(1);
  const download = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=preview-download]",
  )!;
  expect(download.disabled).toBe(true);
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(dialog.querySelector("[data-first-read-failed]")).toBeNull());
  expect(download.disabled).toBe(false);
  expect(getTaxOfficeInvoicePreview).toHaveBeenCalledTimes(2);
});

it("downloads a copy when the preview fails and finishes even if the preview is retried first", async () => {
  history.replaceState(null, "", invoiceAddress);
  let answer!: (file: Blob) => void;
  const downloadTaxOfficeInvoicePdf = vi.fn().mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const getTaxOfficeInvoicePreview = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValueOnce(preview());
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview,
    downloadTaxOfficeInvoicePdf,
  });

  const dialog = await visiblePreview(el);
  await vi.waitFor(() => expect(dialog.querySelector("[data-first-read-failed]")).not.toBeNull());
  const download = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=preview-download]",
  )!;
  expect(download.disabled).toBe(false);
  await userEvent.click(download);
  await vi.waitFor(() => expect(download.loading).toBe(true));
  expect(downloadTaxOfficeInvoicePdf).toHaveBeenCalledExactlyOnceWith(twoRates.id);

  await userEvent.click(dialog.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(dialog.querySelector("[data-first-read-failed]")).toBeNull());
  answer(new Blob(["%PDF"]));
  await vi.waitFor(() => expect(download.loading).toBe(false));
});

it.each([
  [384, 203],
  [512, 180],
])("shows a %i-dot ticket at its %i dpi print scale", async (width, dpi) => {
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])),
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue({
      ...preview(),
      kind: "ticket",
      invoiceNumber: "A/12",
      pages: [{ width, height: 900, data: "" }],
    }),
  });
  await userEvent.click(await previewOpener(el));
  const dialog = await visiblePreview(el);
  await vi.waitFor(() => {
    const paper = dialog.querySelector<HTMLImageElement>(".invoice-page")!;
    expect(paper.getBoundingClientRect().width).toBeCloseTo((width * 96 * 0.75) / dpi, 1);
  });
});

it("cancels the unanswered preview read when the connection notice is retried", async () => {
  const getTaxOfficeInvoicePreview = vi
    .fn()
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValueOnce(preview());
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview,
  });
  const button = await previewOpener(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  button.click();
  const dialog = await visiblePreview(el);
  await vi.advanceTimersByTimeAsync(15_000);
  dialog.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(getTaxOfficeInvoicePreview).toHaveBeenCalledTimes(2));
  expect(getTaxOfficeInvoicePreview.mock.calls[0]![1].aborted).toBe(true);
});

const monthButton = (el: TaxOfficeScreen) =>
  el.shadowRoot!.querySelector<HTMLElement & { loading: boolean; disabled: boolean }>(
    "[data-test=download-month]",
  )!;

it("names the month of the issue range's start on the download action, in the person's language", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  expect(monthButton(el).textContent!.trim()).toBe("Download March 2026");
  expect(monthButton(el).getAttribute("variant")).toBe("primary");

  setLocale("es-ES");
  el.requestUpdate();
  await el.updateComplete;
  expect(monthButton(el).textContent!.trim()).toBe("Descargar marzo de 2026");
});

it("keeps the download action quiet and switched off while the issue start date is empty", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const requestTaxOfficeMonth = vi.fn();
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth,
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  changeField(el, "from", "");
  await el.updateComplete;

  expect(monthButton(el).disabled).toBe(true);
  expect(monthButton(el).textContent!.trim()).toBe("Download the month");
  expect(monthButton(el).getAttribute("variant")).toBe("secondary");
  monthButton(el).click();
  expect(requestTaxOfficeMonth).not.toHaveBeenCalled();
});

it("keeps the download action quiet and switched off when the address holds an impossible start date", async () => {
  history.replaceState(null, "", "/invoices/from/2026-13-01/to/2026-13-31");
  const requestTaxOfficeMonth = vi.fn();
  const el = await mount({
    listTaxOfficeInvoices: vi
      .fn()
      .mockRejectedValue({ code: "management.request_invalid", params: { field: "from" } }),
    requestTaxOfficeMonth,
  });

  await vi.waitFor(() => expect(field(el, "from").error).toBe(en["tax_office.refused.date"]));
  expect(monthButton(el).disabled).toBe(true);
  expect(monthButton(el).textContent!.trim()).toBe("Download the month");
  expect(monthButton(el).getAttribute("variant")).toBe("secondary");
  monthButton(el).click();
  expect(requestTaxOfficeMonth).not.toHaveBeenCalled();
});

const building = (month = "2026-03", id = "b1"): MonthDownloadDto => ({
  status: "building",
  id,
  month,
});
const ready = (month = "2026-03", id = "b1"): MonthDownloadDto => ({
  status: "ready",
  id,
  month,
  bytes: 154_000_000,
  expiresAt: "2026-03-31T15:45:00.000Z",
});
const monthLine = (el: TaxOfficeScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=month-file]");
const lineText = (el: TaxOfficeScreen) => monthLine(el)?.textContent!.replace(/\s+/g, " ").trim();
const saveButton = (el: TaxOfficeScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=save-month-file]");
const actionError = (el: TaxOfficeScreen) =>
  el.shadowRoot!.querySelector("[data-test=action-error]")?.textContent!.trim();
const PREPARING = "The file downloads by itself when ready, if the Dashboard is still open.";

it.each(["ca-ES", "ca-ES-valencia"])("shows preparation for April in %s", async (locale) => {
  setLocale(locale);
  history.replaceState(null, "", "/invoices/from/2026-04-01/to/2026-04-30");
  const el = await mount(
    { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
    { monthFile: building("2026-04") },
  );
  expect(monthButton(el).textContent!.trim()).toBe("Preparant abril del 2026…");
  expect(lineText(el)).toBe(t("backup.download.leave", locale));
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES", "es-ES"])(
  "words the ready line in %s",
  async (locale) => {
    setLocale(locale);
    const el = await mount(
      { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
      { monthFile: ready("2026-04") },
    );
    const time = clockTime("2026-03-31T15:45:00.000Z");
    const line = fill("tax_office.notice_ready", { month: monthName("2026-04"), time });
    expect(lineText(el)).toBe(`${line} ${fill("action.download_size", { size: "154 MB" })}`);
  },
);

it("Download asks the server to prepare the month, tells the app, and shows it being prepared", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const requestTaxOfficeMonth = vi.fn().mockResolvedValue(building());
  const told: unknown[] = [];
  const listen = (event: Event) => told.push((event as CustomEvent).detail);
  document.addEventListener("tax-office-month-requested", listen);
  onTestFinished(() => document.removeEventListener("tax-office-month-requested", listen));
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth,
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  expect(monthLine(el)).toBeNull();

  pressOnBox(monthButton(el));
  expect(requestTaxOfficeMonth).not.toHaveBeenCalled();
  await userEvent.click(monthButton(el));

  await vi.waitFor(() => expect(told).toEqual([building()]));
  expect(requestTaxOfficeMonth).toHaveBeenCalledWith("2026-03");
  await el.updateComplete;
  expect(monthButton(el).loading).toBe(true);
  expect(monthButton(el).textContent!.trim()).toBe("Preparing March 2026…");
  expect(lineText(el)).toBe(PREPARING);
  expect(saveButton(el)).toBeNull();
});

it("says in Spanish that the month is being prepared", async () => {
  setLocale("es-ES");
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount(
    { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
    { monthFile: building() },
  );

  await vi.waitFor(() => expect(lineText(el)).toBe(es["backup.download.leave"]));
});

it("ignores a second press while the month is being asked for and prepared", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  let answer!: (view: MonthDownloadDto) => void;
  const requestTaxOfficeMonth = vi.fn(
    () => new Promise<MonthDownloadDto>((resolve) => (answer = resolve)),
  );
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth,
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  await userEvent.click(monthButton(el));
  await vi.waitFor(() => expect(monthButton(el).loading).toBe(true));
  expect(monthButton(el).textContent!.trim()).toBe("Preparing March 2026…");
  monthButton(el).click();
  answer(building());
  await vi.waitFor(() => expect(lineText(el)).toBe(PREPARING));
  monthButton(el).click();
  await el.updateComplete;

  expect(requestTaxOfficeMonth).toHaveBeenCalledTimes(1);
  expect(monthButton(el).loading).toBe(true);
});

it("shows the state the app holds when the person leaves the page and comes back", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const api: Partial<DashboardApi> = {
    liveData: new LiveData(),
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth: vi.fn().mockResolvedValue(building()),
  };
  const first = await mount(api);
  await vi.waitFor(() => expect(table(first).loading).toBe(false));
  await userEvent.click(monthButton(first));
  await vi.waitFor(() => expect(lineText(first)).toBe(PREPARING));
  first.remove();

  const during = await mount(api, { monthFile: building() });
  await vi.waitFor(() => expect(lineText(during)).toBe(PREPARING));
  expect(monthButton(during).loading).toBe(true);
  during.remove();

  const after = await mount(api, { monthFile: ready() });
  await vi.waitFor(() =>
    expect(lineText(after)).toContain(
      fill("tax_office.notice_ready", {
        month: "March 2026",
        time: clockTime("2026-03-31T15:45:00.000Z"),
      }),
    ),
  );
  expect(monthButton(after).loading).toBe(false);
  expect(monthButton(after).textContent!.trim()).toBe("Download March 2026");
});

it("follows the app's record while the page is open, from preparing to ready", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount(
    { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
    { monthFile: building() },
  );
  await vi.waitFor(() => expect(lineText(el)).toBe(PREPARING));

  el.monthFile = ready();

  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());
  expect(monthButton(el).loading).toBe(false);
});

it("Download on the ready line starts the browser's download, shows the file's size, and the line goes", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const startDownload = vi.fn();
  const el = await mount(
    {
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
      getTaxOfficeMonthDownload: vi.fn().mockResolvedValue(ready()),
      taxOfficeMonthFileUrl: (id: string) => `/management-api/tax-office/month-download/${id}/file`,
    },
    { startDownload, monthFile: ready() },
  );
  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());
  expect(lineText(el)).toBe(
    `${fill("tax_office.notice_ready", {
      month: "March 2026",
      time: clockTime("2026-03-31T15:45:00.000Z"),
    })} Download (154 MB)`,
  );

  pressOnBox(saveButton(el)!);
  expect(startDownload).not.toHaveBeenCalled();
  await userEvent.click(saveButton(el)!);

  await vi.waitFor(() =>
    expect(startDownload).toHaveBeenCalledWith("/management-api/tax-office/month-download/b1/file"),
  );
  await el.updateComplete;
  expect(monthLine(el)).toBeNull();
  expect(actionError(el)).toBeUndefined();
});

it("starts one download when the ready line's button is pressed twice", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const startDownload = vi.fn();
  const el = await mount(
    {
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
      getTaxOfficeMonthDownload: vi.fn().mockResolvedValue(ready()),
      taxOfficeMonthFileUrl: () => "/file",
    },
    { startDownload, monthFile: ready() },
  );
  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());
  saveButton(el)!.click();
  saveButton(el)!.click();
  await vi.waitFor(() => expect(monthLine(el)).toBeNull());
  expect(startDownload).toHaveBeenCalledOnce();
});

it("says the file is no longer on the box when Download finds it gone, and downloads nothing", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const startDownload = vi.fn();
  const el = await mount(
    {
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
      getTaxOfficeMonthDownload: vi.fn().mockResolvedValue({ status: "none" }),
      taxOfficeMonthFileUrl: () => "/file",
    },
    { startDownload, monthFile: ready() },
  );
  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());

  await userEvent.click(saveButton(el)!);

  await vi.waitFor(() => expect(actionError(el)).toBe("This file is no longer on the box."));
  expect(startDownload).not.toHaveBeenCalled();
  expect(monthLine(el)).toBeNull();
});

it("tells the app which file was downloaded from the ready line", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const told: unknown[] = [];
  const listen = (event: Event) => told.push((event as CustomEvent).detail);
  document.addEventListener("tax-office-month-settled", listen);
  onTestFinished(() => document.removeEventListener("tax-office-month-settled", listen));
  const startDownload = vi.fn();
  const el = await mount(
    {
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
      getTaxOfficeMonthDownload: vi.fn().mockResolvedValue(ready()),
      taxOfficeMonthFileUrl: () => "/file",
    },
    { startDownload, monthFile: ready() },
  );
  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());

  await userEvent.click(saveButton(el)!);

  await vi.waitFor(() => expect(told).toEqual([{ id: "b1" }]));
});

it("keeps Download when the check before it is refused for another reason", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const told: unknown[] = [];
  const listen = (event: Event) => told.push((event as CustomEvent).detail);
  document.addEventListener("tax-office-month-settled", listen);
  onTestFinished(() => document.removeEventListener("tax-office-month-settled", listen));
  const startDownload = vi.fn();
  const el = await mount(
    {
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
      getTaxOfficeMonthDownload: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      taxOfficeMonthFileUrl: () => "/file",
    },
    { startDownload, monthFile: ready() },
  );
  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());

  await userEvent.click(saveButton(el)!);

  await vi.waitFor(() => expect(actionError(el)).toBeTruthy());
  await el.updateComplete;
  expect(saveButton(el)).not.toBeNull();
  expect(startDownload).not.toHaveBeenCalled();
  expect(told).toEqual([]);
});

it("takes the ready line away once the app marks that same file settled", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount(
    { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
    { monthFile: ready() },
  );
  await vi.waitFor(() => expect(saveButton(el)).not.toBeNull());
  const saved = (id: string) => (el.settledFile = id);

  saved("b0");
  await el.updateComplete;
  expect(saveButton(el)).not.toBeNull();
  saved("b1");
  await el.updateComplete;
  expect(monthLine(el)).toBeNull();
});

it("names the month whose invoices could not be prepared", async () => {
  history.replaceState(null, "", "/invoices/from/2026-04-15/to/2026-04-30");
  const el = await mount(
    { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
    { monthFile: { status: "failed", id: "b1", month: "2026-03", refusal: null } },
  );

  await vi.waitFor(() =>
    expect(lineText(el)).toBe("The invoices for March 2026 could not be prepared."),
  );
  expect(saveButton(el)).toBeNull();
  expect(monthButton(el).loading).toBe(false);
  expect(monthButton(el).textContent!.trim()).toBe("Download April 2026");
});

it("says why the month could not be downloaded, and keeps the list", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])),
    requestTaxOfficeMonth: vi.fn().mockRejectedValue({ code: "tax_office.export_running" }),
  });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  await userEvent.click(monthButton(el));

  await vi.waitFor(() =>
    expect(actionError(el)).toBe("Invoices for a month are already being prepared on the box."),
  );
  expect(monthButton(el).loading).toBe(false);
  expect(monthLine(el)).toBeNull();
  expect(table(el).errorMessage).toBe("");
  expect(table(el).rows).toHaveLength(1);
});

it("names the free and needed space when the disk is too full to prepare the month", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const params = { freeBytes: 2_300_000_000, neededBytes: 2_416_000_000 };
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])),
    requestTaxOfficeMonth: vi.fn().mockRejectedValue({ code: "tax_office.space_low", params }),
  });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  await userEvent.click(monthButton(el));

  await vi.waitFor(() =>
    expect(actionError(el)).toBe(
      "The box's disk is nearly full: it has 2.3 GB free, and preparing this file needs 2.4 GB.",
    ),
  );
  expect(table(el).errorMessage).toBe("");
  expect(table(el).rows).toHaveLength(1);
});

const spaceLow = {
  code: "tax_office.space_low" as const,
  params: { freeBytes: 2_300_000_000, neededBytes: 2_416_000_000 },
};
const RAN_OUT_EN =
  "The box ran short of disk space while preparing this file, so it stopped and deleted it. The file had already reached 412 MB.";
const ranOut = {
  code: "tax_office.space_ran_out" as const,
  params: { writtenBytes: 412_000_000 },
};
const nextStep = (el: TaxOfficeScreen, test: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`);

it("says how far the month had got when the box ran short of space, in place of the plain failure", async () => {
  history.replaceState(null, "", "/invoices/from/2026-04-15/to/2026-04-30");
  const el = await mount(
    { listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])) },
    { monthFile: { status: "failed", id: "b1", month: "2026-03", refusal: ranOut } },
  );

  await vi.waitFor(() => expect(lineText(el)).toContain(RAN_OUT_EN));
  expect(lineText(el)).not.toContain("could not be prepared");
  expect(saveButton(el)).toBeNull();
});

it.each([
  ["the line of a month that stopped", "line"],
  ["the refusal of a request", "request"],
] as const)(
  "offers an administrator's sign-in beside %s for want of space when the person cannot open Backups",
  async (_case, where) => {
    history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
    const el = await mount(
      {
        listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
        requestTaxOfficeMonth: vi.fn().mockRejectedValue(spaceLow),
      },
      where === "line"
        ? { monthFile: { status: "failed", id: "b1", month: "2026-03", refusal: ranOut } }
        : {},
    );
    await vi.waitFor(() => expect(table(el).loading).toBe(false));
    if (where === "request") await userEvent.click(monthButton(el));
    const asked: string[] = [];
    el.addEventListener("admin-sign-in", () => asked.push("admin-sign-in"));
    el.addEventListener("wt-alert-go-to", () => asked.push("go-to"));

    await vi.waitFor(() => expect(nextStep(el, "space-admin-sign-in")).not.toBeNull());
    expect(nextStep(el, "space-go-to-backups")).toBeNull();
    expect(nextStep(el, "space-admin-sign-in")!.textContent!.trim()).toBe(
      "Sign in as an administrator",
    );
    nextStep(el, "space-admin-sign-in")!.click();
    expect(asked).toEqual(["admin-sign-in"]);
  },
);

it.each([
  ["the line of a month that stopped", "line"],
  ["the refusal of a request", "request"],
] as const)(
  "offers Backups beside %s for want of space when the person can open it",
  async (_case, where) => {
    history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
    const el = await mount(
      {
        listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
        requestTaxOfficeMonth: vi.fn().mockRejectedValue(spaceLow),
      },
      where === "line"
        ? {
            canOpenBackups: true,
            monthFile: { status: "failed", id: "b1", month: "2026-03", refusal: ranOut },
          }
        : { canOpenBackups: true },
    );
    await vi.waitFor(() => expect(table(el).loading).toBe(false));
    if (where === "request") await userEvent.click(monthButton(el));
    const went: unknown[] = [];
    el.addEventListener("wt-alert-go-to", (event) => went.push((event as CustomEvent).detail));

    await vi.waitFor(() => expect(nextStep(el, "space-go-to-backups")).not.toBeNull());
    expect(nextStep(el, "space-admin-sign-in")).toBeNull();
    expect(nextStep(el, "space-go-to-backups")!.textContent!.trim()).toBe("Go to Backups");
    nextStep(el, "space-go-to-backups")!.click();
    expect(went).toEqual([{ screen: "backup" }]);
  },
);

it("offers no next step beside a refusal that is not about disk space", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount(
    {
      listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
      requestTaxOfficeMonth: vi.fn().mockRejectedValue({ code: "tax_office.export_running" }),
    },
    { monthFile: { status: "failed", id: "b1", month: "2026-03", refusal: null } },
  );
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  await userEvent.click(monthButton(el));
  await vi.waitFor(() => expect(actionError(el)).toBeDefined());

  expect(nextStep(el, "space-admin-sign-in")).toBeNull();
  expect(nextStep(el, "space-go-to-backups")).toBeNull();
});

it("keeps naming the month being prepared when Issued from moves to another month", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const requestTaxOfficeMonth = vi.fn().mockResolvedValue(building());
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth,
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  await userEvent.click(monthButton(el));
  await vi.waitFor(() => expect(lineText(el)).toBe(PREPARING));
  changeField(el, "from", "2026-04-02");
  await el.updateComplete;
  expect(monthButton(el).textContent!.trim()).toBe("Preparing March 2026…");
  expect(lineText(el)).toBe(PREPARING);

  el.monthFile = ready();
  await vi.waitFor(() => expect(monthButton(el).loading).toBe(false));
  expect(requestTaxOfficeMonth).toHaveBeenCalledWith("2026-03");
  expect(monthButton(el).textContent!.trim()).toBe("Download April 2026");
});

it("keeps the download action primary and busy when Issued from is cleared while the month is prepared", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth: vi.fn().mockResolvedValue(building()),
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  await userEvent.click(monthButton(el));
  await vi.waitFor(() => expect(monthButton(el).loading).toBe(true));
  changeField(el, "from", "");
  await el.updateComplete;
  expect(monthButton(el).getAttribute("variant")).toBe("primary");
  expect(monthButton(el).disabled).toBe(false);
  expect(monthButton(el).loading).toBe(true);
  expect(monthButton(el).textContent!.trim()).toBe("Preparing March 2026…");

  el.monthFile = ready();
  await vi.waitFor(() => expect(monthButton(el).loading).toBe(false));
  expect(monthButton(el).disabled).toBe(true);
  expect(monthButton(el).getAttribute("variant")).toBe("secondary");
  expect(monthButton(el).textContent!.trim()).toBe("Download the month");
});

it("clears an earlier download refusal when the month is asked for again", async () => {
  history.replaceState(null, "", "/invoices/from/2026-03-15/to/2026-04-10");
  const requestTaxOfficeMonth = vi
    .fn()
    .mockRejectedValueOnce({ code: "tax_office.export_running" })
    .mockResolvedValueOnce(building());
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([])),
    requestTaxOfficeMonth,
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));

  await userEvent.click(monthButton(el));
  await vi.waitFor(() => expect(actionError(el)).toBeDefined());
  expect(
    el.shadowRoot!.querySelector("[data-test=action-error] .form-message")?.textContent?.trim(),
  ).toBe(actionError(el));
  const message = el.shadowRoot!.querySelector("[data-test=action-error] .form-message")!;
  expect(
    message.getBoundingClientRect().top -
      el.shadowRoot!.querySelector(".guide-line")!.getBoundingClientRect().bottom,
  ).toBe(16);

  await userEvent.click(monthButton(el));
  await vi.waitFor(() => expect(lineText(el)).toBe(PREPARING));
  expect(actionError(el)).toBeUndefined();
});

it("refreshes the venue's cancellation date at browser midnight without another read", async () => {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout"],
    now: new Date("2026-11-06T00:30:00Z"),
  });
  const listTaxOfficeInvoices = vi
    .fn()
    .mockResolvedValue(page([invoice({ cancelledAt: "2026-11-05T23:30:00.000Z" })]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  await table(el).updateComplete;

  const cancelled = () => table(el).shadowRoot!.querySelector('[part~="cancelled"]')!;
  expect(cancelled().textContent!.trim()).toBe(en["tax_office.cancelled"]);
  expect(cancelled().nextElementSibling!.textContent!.trim()).toBe("Today");

  await vi.advanceTimersByTimeAsync(Date.parse("2026-11-07T00:00:00Z") - Date.now());
  await el.updateComplete;
  await table(el).updateComplete;
  expect(cancelled().nextElementSibling!.textContent!.trim()).toBe("Yesterday");
  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1);
});

it("names the invoice a corrective corrects, and an operation date that differs", async () => {
  const el = await mount({
    listTaxOfficeInvoices: vi
      .fn()
      .mockResolvedValue(
        page([invoice({ kind: "R5", corrects: ["A/3"], operationDate: "2026-11-01" })]),
      ),
  });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  const text = await tableText(el);
  expect(text).toContain(en["tax_office.corrects"].replace("{numbers}", "A/3"));
  expect(text).toContain(en["tax_office.operation_on"].replace("{date}", "1 Nov 2026"));
});

const madeFromReceipt = () => page([invoice({ kind: "F1", reissueOf: "A/123" })]);

it("names the receipt a credit or full invoice was made from", async () => {
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(madeFromReceipt()) });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  expect(await tableText(el)).toContain(en["tax_office.reissue_of"].replace("{number}", "A/123"));
});

it("names the receipt it was made from in Spanish", async () => {
  setLocale("es-ES");
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(madeFromReceipt()) });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  expect(await tableText(el)).toContain(es["tax_office.reissue_of"].replace("{number}", "A/123"));
});

it("draws no receipt line for an invoice not made from a receipt", async () => {
  const el = await mount({ listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])) });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  const text = await tableText(el);
  expect(text).not.toContain(en["tax_office.reissue_of"].replace(" {number}", ""));
  expect(text).not.toContain("A/123");
});

it("draws no operation line for an invoice whose operation was on its issue day", async () => {
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([invoice()])),
  });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));

  expect(await tableText(el)).not.toContain(en["tax_office.operation_on"].replace(" {date}", ""));
});

it("retries the failed first page in the table instead of showing an empty list", async () => {
  const listTaxOfficeInvoices = vi
    .fn()
    .mockRejectedValueOnce({ code: "report.failed" })
    .mockResolvedValue(page([invoice()]));
  const el = await mount({ listTaxOfficeInvoices });
  const panel = () => table(el).shadowRoot!.querySelector("[data-first-read-failed]");
  await expect.poll(() => panel()?.textContent).toContain("Invoices could not be loaded.");
  expect(table(el).shadowRoot!.textContent).not.toContain(table(el).emptyMessage);
  expect(table(el).rows).toEqual([]);
  expect(table(el).loading).toBe(false);
  await userEvent.click(panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await expect.poll(() => table(el).rows).toEqual([invoice()]);
  expect(listTaxOfficeInvoices.mock.calls[1]).toEqual(listTaxOfficeInvoices.mock.calls[0]);
  expect(panel()).toBeNull();
});

it("keeps the failed page message beside More until the retry succeeds", async () => {
  history.replaceState(null, "", issuedList);
  const next = { at: invoice().issuedAt, id: invoice().id };
  let answer!: (result: TaxOfficePageDto) => void;
  const retry = new Promise<TaxOfficePageDto>((resolve) => (answer = resolve));
  const listTaxOfficeInvoices = vi
    .fn()
    .mockResolvedValueOnce(page([invoice()], next))
    .mockRejectedValueOnce({ status: 500 })
    .mockReturnValueOnce(retry);
  const el = await mount({ listTaxOfficeInvoices });
  const root = el.shadowRoot!;
  await expect.poll(() => table(el).rows).toHaveLength(1);
  root.querySelector<HTMLElement>("[data-test=more]")!.click();
  const panel = () => root.querySelector("[data-first-read-failed]");
  await expect.poll(() => panel()?.textContent).toContain("More invoices could not be loaded.");
  expect(
    panel()!.getBoundingClientRect().top - table(el).getBoundingClientRect().bottom,
  ).toBeCloseTo(12);
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await el.updateComplete;
  expect(panel()).not.toBeNull();
  answer(page([]));
  await expect.poll(panel).toBeNull();
});

it("retries More from the same cursor and keeps the invoices already shown", async () => {
  history.replaceState(null, "", issuedList);
  const next = { at: invoice().issuedAt, id: invoice().id };
  const older = invoice({ id: "sale-0", number: "A/11" });
  const listTaxOfficeInvoices = vi
    .fn()
    .mockResolvedValueOnce(page([invoice()], next))
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValueOnce(page([older]));
  const el = await mount({ listTaxOfficeInvoices });
  await expect.poll(() => table(el).rows).toHaveLength(1);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=more]")!);
  const failure = () =>
    el.shadowRoot!.querySelector("[data-first-read-failed]") ??
    table(el).shadowRoot!.querySelector("[data-first-read-failed]");
  const retry = () => failure()?.querySelector<HTMLElement>("[data-first-read-retry]") ?? null;
  await expect.poll(retry).toBeTruthy();
  expect(failure()?.textContent).toContain("Can't reach the box.");
  const row = table(el).shadowRoot!.querySelector("tbody tr[data-row-key]")!;
  expect(failure()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    row.getBoundingClientRect().bottom,
  );
  expect(table(el).rows).toEqual([invoice()]);
  await chooseDate(el, "issued", "custom");
  field(el, "from").dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "" }, bubbles: true, composed: true }),
  );
  await userEvent.click(retry()!);
  await expect.poll(() => table(el).rows).toEqual([invoice(), older]);
  expect(listTaxOfficeInvoices.mock.calls[2]).toEqual([
    { ...listTaxOfficeInvoices.mock.calls[0]![0], after: next },
  ]);
  expect(retry()).toBeNull();
});

it.each([
  [
    "rate",
    "rate",
    "The VAT rate is invalid. Accepted rates include 10 and 21, without extra zeros at the start.",
  ],
  [
    "amount",
    "amount",
    "The amount is invalid. Accepted amounts include 12.10, without extra zeros at the start.",
  ],
  ["q", "q", "The search is longer than 100 characters."],
  ["from", "from", "The date is invalid. The format is day, month and year."],
  ["range", "to", "The Issued range ends before it starts or exceeds 366 days."],
  ["operationRange", "operationTo", "The operation end date is before the start date."],
  ["kind", "kind", "The invoice kind isn't in the list."],
] as const)("puts a refusal naming %s beside its field", async (refused, control, message) => {
  const el = await mount({
    listTaxOfficeInvoices: vi
      .fn()
      .mockRejectedValue({ code: "management.request_invalid", params: { field: refused } }),
  });

  await vi.waitFor(() => expect(field(el, control).error).toBe(message));
  const outsidePanel = control === "q" || control === "from" || control === "to";
  expect(table(el).errorMessage).toBe(outsidePanel ? "" : field(el, control).error);
});

it("clears an earlier field refusal once a read succeeds", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30/rate/x");
  const listTaxOfficeInvoices = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "rate" } })
    .mockResolvedValueOnce(page([invoice()]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(field(el, "rate").error).not.toBe(""));
  const root = table(el).shadowRoot!;
  expect(root.querySelector(".filters-trigger")?.getAttribute("aria-expanded")).toBe("false");
  expect(root.querySelector('[role="alert"]')?.textContent).toBe(en["tax_office.refused.rate"]);
  expect(root.querySelector(".empty")).toBeNull();

  field(el, "kind").dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "F2" }, bubbles: true, composed: true }),
  );

  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  await el.updateComplete;
  expect(field(el, "rate").error).toBe("");
  expect(table(el).errorMessage).toBe("");
});

it("explains a partly typed issue date but leaves a cleared one silent", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice()]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
  await chooseDate(el, "issued", "custom");
  const root = field(el, "from").shadowRoot!;
  const input = root.querySelector("input")!;
  await userEvent.clear(input);
  await el.updateComplete;
  expect(root.querySelector("[data-error]")).toBeNull();
  await userEvent.type(input, "12");
  expect(input.validity.badInput).toBe(true);
  expect(root.querySelector("[data-error]")?.textContent).toBe(
    en["attendance_export.invalid_date"],
  );
  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1);
});

it.each(["from", "to"] as const)(
  "marks a cleared %s date as needed, and reads again once it is filled",
  async (name) => {
    history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
    const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice()]));
    const el = await mount({ listTaxOfficeInvoices });
    await vi.waitFor(() => expect(table(el).rows).toHaveLength(1));
    await chooseDate(el, "issued", "custom");
    const change = (value: string) =>
      field(el, name).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );

    change("");
    await el.updateComplete;
    expect(field(el, name).error).toBe(EMPTY_REQUIRED);
    expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1);
    expect(table(el).rows).toHaveLength(1);

    change(name === "from" ? "2026-10-01" : "2026-12-31");
    await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2));
    await el.updateComplete;
    expect(field(el, name).error).toBe("");
  },
);

const changeField = (el: TaxOfficeScreen, name: string, value: string) =>
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );

it("keeps a text filter edited moments before another one", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  changeField(el, "q", "Ruiz");
  vi.advanceTimersByTime(100);
  changeField(el, "amount", "34.10");
  vi.advanceTimersByTime(400);
  await el.updateComplete;

  expect(lastQuery(listTaxOfficeInvoices)).toEqual({
    from: "2026-11-01",
    to: "2026-11-30",
    q: "Ruiz",
    amount: "34.10",
  });
  expect(field(el, "q").value).toBe("Ruiz");
  expect(location.pathname).toBe("/invoices/from/2026-11-01/to/2026-11-30/q/Ruiz/amount/34.10");
});

it("drops an edit still waiting to be sent when Back restores an earlier search", async () => {
  const base = "/invoices/from/2026-11-01/to/2026-11-30/q/";
  history.replaceState(null, "", `${base}Restored`);
  history.pushState(null, "", `${base}Current`);
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  changeField(el, "q", "Pending");
  const back = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await back;
  vi.advanceTimersByTime(400);
  await el.updateComplete;

  expect(listTaxOfficeInvoices.mock.calls.map((call) => (call[0] as TaxOfficeQuery).q)).toEqual([
    "Current",
    "Restored",
  ]);
  expect(field(el, "q").value).toBe("Restored");
  expect(location.pathname).toBe(`${base}Restored`);
});

it("reads nothing and leaves the address alone while an issue date is empty, when Search or Kind changes", async () => {
  history.replaceState(null, "", "/invoices/from/2026-10-01/to/2026-10-31");
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([invoice()]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  changeField(el, "from", "");
  changeField(el, "q", "Ruiz");
  vi.advanceTimersByTime(400);
  changeField(el, "kind", "F1");
  await el.updateComplete;

  expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(1);
  expect(location.pathname).toBe("/invoices/from/2026-10-01/to/2026-10-31");
  expect(field(el, "from").value).toBe("");
  expect(field(el, "from").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "q").value).toBe("Ruiz");

  changeField(el, "from", "2026-09-01");
  await vi.waitFor(() => expect(listTaxOfficeInvoices).toHaveBeenCalledTimes(2));
  expect(lastQuery(listTaxOfficeInvoices)).toEqual({
    from: "2026-09-01",
    to: "2026-10-31",
    q: "Ruiz",
    kind: "F1",
  });
});

it("keeps a space still being typed once the app's guarded address takes the search, and reads each search once", async () => {
  history.replaceState(null, "", "/invoices/from/2026-11-01/to/2026-11-30");
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  onTestFinished(() => guard.dispose());
  const listTaxOfficeInvoices = vi.fn().mockResolvedValue(page([]));
  const el = await mount({ listTaxOfficeInvoices });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  changeField(el, "q", "Comidas ");
  vi.advanceTimersByTime(400);
  await el.updateComplete;

  expect(location.pathname).toBe("/invoices/from/2026-11-01/to/2026-11-30/q/Comidas");
  expect(field(el, "q").value).toBe("Comidas ");

  changeField(el, "q", "Ruiz");
  await el.updateComplete;
  field(el, "q").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  await el.updateComplete;

  expect(location.pathname).toBe("/invoices/from/2026-11-01/to/2026-11-30/q/Ruiz");
  expect(listTaxOfficeInvoices.mock.calls.map((call) => (call[0] as TaxOfficeQuery).q)).toEqual([
    undefined,
    "Comidas",
    "Ruiz",
  ]);
});

it("names AEAT's R1 a corrective invoice, its R4 one for other causes and its R5 a corrective receipt", () => {
  expect(en["tax_office.kind.R1"]).toBe("Corrective invoice");
  expect(en["tax_office.kind.R4"]).toBe("Corrective invoice (other causes)");
  expect(en["tax_office.kind.R5"]).toBe("Corrective receipt");
  expect(es["tax_office.kind.R4"]).not.toBe(es["tax_office.kind.R1"]);
});

it("says why the PDF was not downloaded and lets the person press again", async () => {
  const downloadTaxOfficeInvoicePdf = vi.fn().mockRejectedValue({ code: "connection.failed" });
  const el = await mount({
    listTaxOfficeInvoices: vi.fn().mockResolvedValue(page([twoRates])),
    getTaxOfficeInvoicePreview: vi.fn().mockResolvedValue(preview()),
    downloadTaxOfficeInvoicePdf,
  });
  await userEvent.click(await previewOpener(el));
  const dialog = await visiblePreview(el);
  const actions = dialog.querySelector("wt-form-actions")!;
  const download = dialog.querySelector<HTMLElement>("[data-test=preview-download]")!;
  await userEvent.click(download);
  await expect.poll(() => actions.error).toBe(codeMessage("connection.failed"));
  await userEvent.click(download);
  await expect.poll(() => downloadTaxOfficeInvoicePdf.mock.calls.length).toBe(2);
});
