import { tableSearchInput } from "@waitron/ui/src/test-helpers.js";
import { TABLE_CUSTOMISATION_STRINGS } from "@waitron/dashboard-kit/src/strings.js";
import { afterEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type {
  CopiedBillRow,
  ReturnedInvoicesQuery,
  ReturnedInvoices,
  ReturnedInvoiceRecord,
} from "../api/reporting-api.js";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { en, es, regionalDashboardCatalogues, type StringKey } from "../i18n/strings.js";
import type { CopiedBillsList } from "../widgets/copied-bills-list.js";
import { HandoverIntervalsScreen } from "./handover-intervals-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  sessionStorage.removeItem("waitron.returned-invoices.table");
  setLocale(locale);
});
const invoice: ReturnedInvoiceRecord = {
  recordId: "original",
  saleId: "sale",
  sourceName: "Old box",
  sourceNodeId: "old",
  generationId: "chain",
  installation: "ABCDE",
  sequence: 12,
  invoiceNumber: "A/42",
  issueDate: "2026-07-20",
  kind: "F2",
  category: "simplified",
  correctsRecordId: null,
  taxable: "0.30",
  gross: "0.33",
  tax: "0.03",
  receivedAt: "2026-07-21T23:30:00Z",
};
const invoicePage = {
  rows: [invoice],
  page: 0,
  pageSize: 50,
  total: 101,
  timeZone: "Europe/Madrid",
};
const row = {
  operationId: "op",
  inventoryReceived: true,
  sourceName: "Kitchen box",
  destinationName: "Counter box",
  lastChangeAtMs: Date.parse("2026-11-10T09:50:00Z"),
  declaredAtMs: Date.parse("2026-11-10T10:00:00Z"),
  activatedAt: "2026-11-10T09:59:00Z",
  reason: "Power failure",
};

it("keeps loading, empty, failure and retry distinct", async () => {
  setLocale("en-GB");
  let resolve!: (value: unknown) => void;
  const listHandoverIntervals = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    )
    .mockRejectedValueOnce({ code: "report.failed" })
    .mockResolvedValue({ intervals: [row], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: async () => ({
        rows: [],
        total: 0,
        page: 0,
        pageSize: 50,
        timeZone: "Europe/Madrid",
      }),
    } as unknown as DashboardApi,
  });
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector("wt-data-table")?.loading).toBe(true));
  resolve({ intervals: [], timeZone: "Europe/Madrid" });
  await vi.waitFor(() =>
    expect(el.shadowRoot?.querySelector("wt-data-table")?.emptyMessage).toBe(
      en["handover_intervals.empty"],
    ),
  );
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot?.querySelector("wt-data-table")?.readError?.message).toBe(
      en["handover_intervals.load_failed"],
    ),
  );
  await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelector(".empty")).toBe(
    null,
  );
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot?.querySelector("wt-data-table")?.rows).toEqual([row]),
  );
  expect(el.shadowRoot!.querySelector("wt-data-table")!.readError).toBeUndefined();
});

it.each([
  ["en-GB", en],
  ["es-ES", es],
] as const)(
  "labels each clock in the venue zone, with backwards dates and unknown activity (%s)",
  async (language, words) => {
    setLocale(language);
    const { el } = await mountWidget<HandoverIntervalsScreen>(
      "dashboard-handover-intervals-screen",
      {
        api: {
          listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
          listReturnedInvoices: async () => ({
            rows: [],
            total: 0,
            page: 0,
            pageSize: 50,
            timeZone: "Europe/Madrid",
          }),
          listHandoverIntervals: async () => ({
            intervals: [
              row,
              { ...row, operationId: "unknown", inventoryReceived: false, lastChangeAtMs: null },
            ],
            timeZone: "Europe/Madrid",
          }),
        } as unknown as DashboardApi,
      },
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot?.querySelector("wt-data-table")?.rows).toHaveLength(2),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const text = table.shadowRoot!.textContent!;
    for (const key of ["copy", "declared", "activated"] as const)
      expect(text).toContain(words[`handover_intervals.${key}`]);
    for (const value of [
      "Kitchen box",
      "Counter box",
      "Power failure",
      "10:50",
      "11:00",
      "10:59",
      words["handover_intervals.unknown"],
      words["handover_intervals.received"],
      words["handover_intervals.not_received"],
    ])
      expect(text).toContain(value);
    expect(el.shadowRoot!.textContent).toContain("Europe/Madrid");
    expect(el.shadowRoot!.textContent).toContain(words["handover_intervals.unconfirmed"]);
    expect(el.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe(
      `/help/${language.startsWith("es") ? "es" : "en"}/servers#reconciliation`,
    );
  },
);

it("loads returned invoices independently and pages, retries and refreshes to zero", async () => {
  setLocale("en-GB");
  let resolve!: (value: unknown) => void;
  const listReturnedInvoices = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    )
    .mockRejectedValueOnce({ code: "report.failed" })
    .mockResolvedValueOnce(invoicePage)
    .mockResolvedValueOnce({
      ...invoicePage,
      rows: [{ ...invoice, recordId: "next" }],
      page: 1,
      total: 51,
      timeZone: "Europe/Madrid",
    })
    .mockImplementation(async (query: ReturnedInvoicesQuery) => ({
      ...invoicePage,
      page: query.page,
    }));
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
      listReturnedInvoices,
    } as unknown as DashboardApi,
  });
  const table = () => el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
  await vi.waitFor(() => expect(table()?.loading).toBe(true));
  resolve({ ...invoicePage, rows: [], total: 0 });
  await vi.waitFor(() => expect(table().emptyMessage).toBe(en["returned_invoices.empty"]));
  const click = async (action: string) =>
    userEvent.click(
      action === "refresh"
        ? el.shadowRoot!.querySelector('[data-invoices="refresh"]')!
        : table().shadowRoot!.querySelector(`button[data-${action}-page]`)!,
    );
  await click("refresh");
  await vi.waitFor(() => expect(table().readError).toBeDefined());
  await table().updateComplete;
  expect(table().shadowRoot!.querySelector(".empty")).toBe(null);
  await click("refresh");
  await vi.waitFor(() => expect(table().rows).toEqual([invoice]));
  expect(table().shadowRoot!.textContent).toContain("Receipt");
  expect(table().shadowRoot!.textContent).toContain("F2");
  expect(table().shadowRoot!.textContent).toContain("20 Jul 2026");
  expect(table().shadowRoot!.textContent).toContain("01:30");
  await click("next");
  await vi.waitFor(() => expect(table().rows[0]).toMatchObject({ recordId: "next" }));
  expect(
    table().shadowRoot!.querySelector<HTMLButtonElement>("button[data-next-page]")!.disabled,
  ).toBe(true);
  await click("previous");
  await vi.waitFor(() => expect(table().rows).toEqual([invoice]));
  await click("next");
  await vi.waitFor(() => expect(listReturnedInvoices).toHaveBeenCalledTimes(6));
  await click("refresh");
  await vi.waitFor(() => expect(listReturnedInvoices).toHaveBeenCalledTimes(7));
  expect(listReturnedInvoices.mock.calls.map(([query]) => query.page)).toEqual([
    0, 0, 0, 1, 0, 1, 0,
  ]);
});

it("restores Received before reading, debounces search and keeps rows and header focus while newer replies replace stale ones", async () => {
  setLocale("en-GB");
  sessionStorage.setItem(
    "waitron.returned-invoices.table",
    JSON.stringify({ sortKey: "receivedAt", sortDirection: "ascending" }),
  );
  let finish!: (value: ReturnedInvoices) => void;
  const late = new Promise<ReturnedInvoices>((resolve) => {
    finish = resolve;
  });
  const read = vi
    .fn()
    .mockResolvedValueOnce(invoicePage)
    .mockReturnValueOnce(late)
    .mockResolvedValue({ ...invoicePage, rows: [{ ...invoice, recordId: "newer" }] });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: async () => {
        throw { code: "report.failed" };
      },
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: read,
    } as unknown as DashboardApi,
  });
  const table = el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
  await vi.waitFor(() => expect(table.rows).toEqual([invoice]));
  expect(read.mock.calls.map(([q]) => q)).toEqual([
    { search: "", page: 0, sortKey: "receivedAt", sortDirection: "ascending" },
  ]);
  expect(table.columns.filter((c) => c.sortValue).map((c) => c.key)).toEqual(["receivedAt"]);
  const header = table.shadowRoot!.querySelector<HTMLButtonElement>(
    'button[data-sort="receivedAt"]',
  )!;
  await userEvent.click(header);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(table.loading).toBe(false);
  expect(table.rows).toEqual([invoice]);
  expect(table.shadowRoot!.activeElement).toBe(header);
  const input = tableSearchInput(table.shadowRoot!);
  input.value = "A/42 ";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(read).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(table.rows[0]).toMatchObject({ recordId: "newer" }));
  expect(read.mock.lastCall![0]).toMatchObject({
    search: "A/42 ",
    page: 0,
    sortDirection: "descending",
  });
  finish({ ...invoicePage, rows: [{ ...invoice, recordId: "stale" }] });
  await late;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(table.rows[0]).toMatchObject({ recordId: "newer" });
  expect(el.shadowRoot!.querySelector("wt-data-table")!.readError).toBeDefined();
});

it("retries a refused move and keeps live refresh on the server-corrected page as totals grow again", async () => {
  let total = 101;
  const read = vi.fn(async (query: ReturnedInvoicesQuery) => ({
    ...invoicePage,
    total,
    page: Math.min(query.page, Math.ceil(total / 50) - 1),
  }));
  const liveData = new LiveData();
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      liveData,
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: read,
      listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  const table = el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
  await vi.waitFor(() => expect(table.rows).toEqual([invoice]));
  read.mockRejectedValueOnce({ code: "report.failed" });
  const next = () =>
    table.dispatchEvent(new CustomEvent("wt-page-change", { detail: { page: 2 } }));
  next();
  await vi.waitFor(() => expect(table.readError).toBeDefined());
  next();
  await vi.waitFor(() => expect(table.serverPaging?.page).toBe(2));
  expect(read.mock.calls.map(([q]) => q.page)).toEqual([0, 2, 2]);
  total = 1;
  liveData.refresh();
  await vi.waitFor(() => expect(table.serverPaging?.page).toBe(0));
  await vi.waitFor(() => expect(read.mock.lastCall![0].page).toBe(0));
  total = 101;
  liveData.refresh();
  await vi.waitFor(() => expect(read.mock.calls.map(([q]) => q.page)).toEqual([0, 2, 2, 2, 0, 0]));
  expect(table.serverPaging?.page).toBe(0);
  table.dispatchEvent(new CustomEvent("wt-page-change", { detail: { page: 1 } }));
  await vi.waitFor(() => expect(table.serverPaging?.page).toBe(1));
  vi.useFakeTimers();
  try {
    const input = tableSearchInput(table.shadowRoot!);
    const beforeSearch = read.mock.calls.length;
    input.value = "A/42 ";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await table.updateComplete;
    table.dispatchEvent(new CustomEvent("wt-page-change", { detail: { page: 2 } }));
    await vi.advanceTimersByTimeAsync(200);
    expect(
      read.mock.calls
        .slice(beforeSearch)
        .map(([query]) => ({ page: query.page, search: query.search })),
    ).toEqual([{ page: 0, search: "A/42 " }]);
  } finally {
    vi.useRealTimers();
  }
});

it("flushes a pending search on Enter without a second debounced request", async () => {
  const read = vi.fn().mockResolvedValue(invoicePage);
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: read,
      listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  const table = el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
  await vi.waitFor(() => expect(table.rows).toEqual([invoice]));
  vi.useFakeTimers();
  try {
    const input = tableSearchInput(table.shadowRoot!);
    input.value = "A/42 ";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await table.updateComplete;
    await el.updateComplete;
    expect(read).toHaveBeenCalledTimes(1);
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.lastCall![0].search).toBe("A/42 ");
    await vi.advanceTimersByTimeAsync(200);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["waitron.handover-intervals.table", "destination", 0],
  ["waitron.returned-invoices.table", "chain", 1],
] as const)("offers localized remembered columns for %s", async (key, hidden, index) => {
  setLocale("es-ES");
  localStorage.setItem(`${key}:columns`, JSON.stringify({ [hidden]: false }));
  try {
    const { el } = await mountWidget<HandoverIntervalsScreen>(
      "dashboard-handover-intervals-screen",
      {
        api: {
          listHandoverIntervals: async () => ({ intervals: [row], timeZone: "Europe/Madrid" }),
          listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
          listReturnedInvoices: async () => invoicePage,
        } as unknown as DashboardApi,
      },
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelectorAll("wt-data-table")[index]!.rows).toHaveLength(1),
    );
    const root = el.shadowRoot!.querySelectorAll("wt-data-table")[index]!.shadowRoot!;
    const chooser = root.querySelector<HTMLElement>(".columns-trigger");
    expect(chooser?.getAttribute("aria-label")).toBe(
      TABLE_CUSTOMISATION_STRINGS.es["table.customise_columns"],
    );
    await userEvent.click(chooser!);
    expect(root.querySelector(`input[data-column="${hidden}"]`)).toHaveProperty("checked", false);
    expect(root.querySelector("wt-dialog")).toHaveProperty(
      "heading",
      TABLE_CUSTOMISATION_STRINGS.es["table.customise"],
    );
  } finally {
    localStorage.removeItem(`${key}:columns`);
  }
});

it.each([
  ["R5", "en-GB", false, "Receipt correction"],
  ["R4", "en-GB", false, "Invoice correction"],
  ["R1", "en-GB", false, "Invoice correction"],
  ["R5", "es-ES", false, es["returned_invoices.kind_correction_receipt"]],
  ["R4", "es-ES", false, es["returned_invoices.kind_correction"]],
  ["R5", "en-GB", true, "Cancellation receipt"],
  ["R1", "en-GB", true, "Cancellation invoice"],
  ["R5", "es-ES", true, es["returned_invoices.kind_cancellation_receipt"]],
  ["R1", "es-ES", true, es["returned_invoices.kind_cancellation_invoice"]],
  ["R5", "en-GB", "replacesOriginal", "Replacement receipt correction"],
  ["R4", "en-GB", "replacesOriginal", "Replacement invoice correction"],
  ["R1", "en-GB", "replacesOriginal", "Replacement invoice correction"],
  ["R5", "es-ES", "replacesOriginal", es["returned_invoices.kind_replacement_correction_receipt"]],
  ["R1", "es-ES", "replacesOriginal", es["returned_invoices.kind_replacement_correction_invoice"]],
  ["R5", "en-GB", "receiptCredit", "Credit of a receipt"],
  ["R5", "es-ES", "receiptCredit", es["returned_invoices.kind_receipt_credit"]],
  ["F2", "en-GB", "receiptCredit", "Credit of a receipt"],
  ["F2", "es-ES", "receiptCredit", es["returned_invoices.kind_receipt_credit"]],
  [
    "R5",
    "ca-ES",
    false,
    regionalDashboardCatalogues["ca-ES"]["returned_invoices.kind_correction_receipt"],
    "earlier-ca",
  ],
  [
    "R5",
    "ca-ES-valencia",
    false,
    regionalDashboardCatalogues["ca-ES"]["returned_invoices.kind_correction_receipt"],
    "earlier-va",
  ],
] as const)(
  "names a returned %s in %s (mark: %s)",
  async (kind, locale, mark, named, correctsRecordId?: string) => {
    setLocale(locale);
    const { el } = await mountWidget<HandoverIntervalsScreen>(
      "dashboard-handover-intervals-screen",
      {
        api: {
          listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
          listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
          listReturnedInvoices: async () => ({
            ...invoicePage,
            rows: [
              {
                ...invoice,
                kind,
                category: kind === "F2" ? "simplified" : "correction",
                correctsRecordId: correctsRecordId ?? null,
                ...(mark === false ? {} : { [mark === true ? "cancellation" : mark]: true }),
              },
            ],
            total: 1,
          }),
        } as unknown as DashboardApi,
      },
    );
    const table = () => el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
    await vi.waitFor(() => expect(table().rows).toHaveLength(1));
    await table().updateComplete;
    const invoiceText =
      [...table().shadowRoot!.querySelectorAll('[part~="value"]')].find((value) =>
        value.textContent?.includes(invoice.invoiceNumber),
      )?.textContent ?? "";
    expect(invoiceText).toContain(invoice.invoiceNumber);
    expect(invoiceText).toContain(named);
    expect(invoiceText).toContain(kind);
    if (locale === "ca-ES" || locale === "ca-ES-valencia") {
      const words: Partial<Record<StringKey, string>> = {
        ...regionalDashboardCatalogues["ca-ES"],
        ...regionalDashboardCatalogues[locale],
      };
      const searchLabel = tableSearchInput(table().shadowRoot!).placeholder;
      expect(searchLabel).not.toBe(en["returned_invoices.search"]);
      expect(searchLabel).toBe(words["returned_invoices.search"]);
      expect(el.shadowRoot!.querySelector("section.returned-invoices p")?.textContent).toBe(
        words["returned_invoices.tracking"],
      );
      expect(table().shadowRoot!.textContent).toContain(
        words["returned_invoices.position"]!.replace("{sequence}", String(invoice.sequence)),
      );
      expect(table().getAttribute("aria-label")).toBe(words["returned_invoices.title"]);
      expect(table().columns.find(({ key }) => key === "source")?.label).toBe(
        words["handover_intervals.source"],
      );
      expect(table().shadowRoot!.textContent).toContain(
        words["returned_invoices.corrects"]!.replace("{id}", correctsRecordId!),
      );
    }
  },
);

it.each([
  [
    "en-GB",
    "10 Dec 2026",
    "Invoice cancelled",
    ["−\u2060€30.91", "−\u2060€34.00", "−\u2060€3.09"],
    "Not recorded",
  ],
  [
    "es-ES",
    "10 dic 2026",
    es["returned_invoices.kind_cancellation"],
    ["−30,91\u00a0€", "−34,00\u00a0€", "−3,09\u00a0€"],
    es["returned_invoices.not_recorded"],
  ],
] as const)(
  "writes returned amounts as money on the right and issue dates as days in %s",
  async (locale, day, cancelled, amounts, notRecorded) => {
    setLocale(locale);
    const correction: ReturnedInvoiceRecord = {
      ...invoice,
      recordId: "correction",
      invoiceNumber: "R/7",
      issueDate: "2026-12-10",
      kind: "R1",
      category: "correction",
      taxable: "-30.91",
      gross: "-34.00",
      tax: "-3.09",
    };
    const annulment: ReturnedInvoiceRecord = {
      ...invoice,
      recordId: "annulment",
      invoiceNumber: "T/203",
      issueDate: "2026-12-10",
      kind: "cancellation",
      category: "cancellation",
      taxable: null,
      gross: null,
      tax: null,
    };
    const { el } = await mountWidget<HandoverIntervalsScreen>(
      "dashboard-handover-intervals-screen",
      {
        api: {
          listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
          listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
          listReturnedInvoices: async () => ({
            ...invoicePage,
            rows: [correction, annulment],
            total: 2,
          }),
        } as unknown as DashboardApi,
      },
    );
    const table = () => el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
    await vi.waitFor(() => expect(table().rows).toHaveLength(2));
    await table().updateComplete;
    const root = table().shadowRoot!;
    for (const key of ["taxable", "gross", "tax"])
      expect(root.querySelector(`th[part="column-${key}"][data-numeric]`)).not.toBeNull();
    const rows = [...root.querySelectorAll("tbody tr")];
    const numbers = (row: Element) =>
      [...row.querySelectorAll("td[data-numeric]")].map((cell) => cell.textContent!.trim());
    expect(rows.map(numbers)).toEqual([amounts, [notRecorded, notRecorded, notRecorded]]);
    const invoiceLines = (number: string) =>
      [...root.querySelectorAll<HTMLElement>('[part~="value"]')]
        .find((value) => value.textContent!.includes(number))!
        .innerText.split("\n");
    expect(invoiceLines("R/7").slice(0, 2)).toEqual(["R/7", day]);
    expect(invoiceLines("T/203")).toEqual(["T/203", day, cancelled]);
  },
);

it("lists the bills from before a switch or restore after Returned invoices, passing on whether the session may export", async () => {
  setLocale("en-GB");
  const listCopiedBills = vi.fn().mockResolvedValue({ rows: [], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
      listCopiedBills,
      listReturnedInvoices: async () => invoicePage,
    } as unknown as DashboardApi,
    canExport: true,
  });
  const next = el.shadowRoot!.querySelector("section.returned-invoices")!.nextElementSibling;
  expect(next?.localName).toBe("dashboard-copied-bills-list");
  const list = next as CopiedBillsList;
  expect(list.api).toBe(el.api);
  expect(list.canExport).toBe(true);
  await vi.waitFor(() => expect(listCopiedBills).toHaveBeenCalledOnce());
  el.canExport = false;
  await el.updateComplete;
  expect(list.canExport).toBe(false);
});

/** The intervals, returned invoices and copied bills tables; `null` where a list draws none. */
type Table = HTMLElementTagNameMap["wt-data-table"];
const pageTables = (el: HandoverIntervalsScreen) => [
  el.shadowRoot!.querySelector<Table>(`wt-data-table[viewKey="waitron.handover-intervals.table"]`),
  el.shadowRoot!.querySelector<Table>(".returned-invoices wt-data-table"),
  el
    .shadowRoot!.querySelector("dashboard-copied-bills-list")!
    .shadowRoot!.querySelector<Table>("wt-data-table"),
];
const panelsOn = (el: HandoverIntervalsScreen) =>
  pageTables(el).map(
    (table) => table?.shadowRoot!.querySelectorAll("[data-first-read-failed]").length ?? 0,
  );
const drawn = async (el: HandoverIntervalsScreen) => {
  await el.updateComplete;
  for (const table of pageTables(el)) await table?.updateComplete;
};
const noInvoices = { ...invoicePage, rows: [], total: 0 };
const bill: CopiedBillRow = {
  billId: "b1",
  openedAt: "2026-11-30T19:00:00Z",
  markedBy: "emergency_switch",
  orderNumber: 41,
  label: null,
  tables: ["7"],
  counter: false,
  total: "48.50",
  ending: "not_answered",
  answer: null,
  invoices: [],
  oldInvoice: null,
  twoInvoices: null,
};

it("shows one panel when every read on the page cannot reach the box, and its Try again repeats all three", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const pending: (() => void)[] = [];
  const held =
    <T>(value: T) =>
    () =>
      new Promise<T>((resolve) => pending.push(() => resolve(value)));
  const listHandoverIntervals = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockImplementation(held({ intervals: [row], timeZone: "Europe/Madrid" }));
  const listReturnedInvoices = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockImplementation(held(invoicePage));
  const listCopiedBills = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockImplementation(held({ rows: [], timeZone: "Europe/Madrid" }));
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices,
      listCopiedBills,
    } as unknown as DashboardApi,
  });
  await vi.waitFor(async () => {
    await drawn(el);
    expect(panelsOn(el)).toEqual([1, 0, 0]);
  });
  const [intervals] = pageTables(el);
  expect(intervals!.shadowRoot!.querySelector('[data-stage="unreachable"]')).not.toBeNull();
  await userEvent.click(
    intervals!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!,
  );
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
  expect(el.shadowRoot!.querySelector('[data-test="load-error"]')).toBeNull();
  for (const resolve of pending) resolve();
  await vi.waitFor(() => expect(intervals!.rows).toEqual([row]));
  await vi.waitFor(() => expect(pageTables(el)[1]?.rows).toEqual([invoice]));
  expect(listHandoverIntervals).toHaveBeenCalledTimes(2);
  expect(listReturnedInvoices).toHaveBeenCalledTimes(2);
  expect(listCopiedBills).toHaveBeenCalledTimes(2);
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
});

it("puts the page's one panel in the returned invoices when they and the bills cannot reach the box, and its Try again reads both", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const listHandoverIntervals = vi.fn(async () => ({
    intervals: [row],
    timeZone: "Europe/Madrid",
  }));
  const listReturnedInvoices = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockResolvedValue(invoicePage);
  const listCopiedBills = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockResolvedValue({ rows: [], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices,
      listCopiedBills,
    } as unknown as DashboardApi,
  });
  await vi.waitFor(async () => {
    await drawn(el);
    expect(panelsOn(el)).toEqual([0, 1, 0]);
  });
  const invoices = pageTables(el)[1]!;
  await userEvent.click(
    invoices.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!,
  );
  await vi.waitFor(() => expect(invoices.rows).toEqual([invoice]));
  await vi.waitFor(() => expect(listCopiedBills).toHaveBeenCalledTimes(2));
  expect(listReturnedInvoices).toHaveBeenCalledTimes(2);
  expect(listHandoverIntervals).toHaveBeenCalledTimes(1);
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
});

it("draws no panel over the returned invoices' first rows while their Try again still reads the bills", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  let answerBills!: (value: unknown) => void;
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: async () => ({ intervals: [row], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: vi
        .fn()
        .mockRejectedValueOnce(unreachable)
        .mockResolvedValue(invoicePage),
      listCopiedBills: vi
        .fn()
        .mockRejectedValueOnce(unreachable)
        .mockImplementation(() => new Promise((resolve) => (answerBills = resolve))),
    } as unknown as DashboardApi,
  });
  await vi.waitFor(async () => {
    await drawn(el);
    expect(panelsOn(el)).toEqual([0, 1, 0]);
  });
  const invoices = pageTables(el)[1]!;
  await userEvent.click(
    invoices.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!,
  );
  await vi.waitFor(() => expect(invoices.rows).toEqual([invoice]));
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
  answerBills({ rows: [bill], timeZone: "Europe/Madrid" });
  await vi.waitFor(() => expect(pageTables(el)[2]?.rows).toEqual([bill]));
});

it("keeps each list's own panel for its own failure", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: async () => ({ intervals: [row], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: async () => {
        throw { code: "report.failed" };
      },
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  const [intervals, invoices] = pageTables(el);
  await vi.waitFor(() =>
    expect(invoices!.readError?.message).toBe(en["returned_invoices.load_failed"]),
  );
  await vi.waitFor(() => expect(intervals!.rows).toEqual([row]));
  await drawn(el);
  expect(intervals!.readError).toBeUndefined();
  expect(panelsOn(el)).toEqual([0, 1, 0]);
});

it("keeps the rows under the panel when a refresh fails", async () => {
  setLocale("en-GB");
  const listHandoverIntervals = vi
    .fn()
    .mockResolvedValueOnce({ intervals: [row], timeZone: "Europe/Madrid" })
    .mockRejectedValueOnce({ code: "report.failed" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices: async () => noInvoices,
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  const intervals = pageTables(el)[0]!;
  await vi.waitFor(() => expect(intervals.rows).toEqual([row]));
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() => expect(intervals.readError).toBeDefined());
  await drawn(el);
  expect(intervals.rows).toEqual([row]);
  expect(intervals.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(intervals.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
});

it("moves keyboard focus from Try again to the page's heading once the intervals load", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue({ intervals: [row], timeZone: "Europe/Madrid" }),
      listReturnedInvoices: async () => noInvoices,
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  const intervals = pageTables(el)[0]!;
  await vi.waitFor(async () => {
    await drawn(el);
    expect(intervals.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
  });
  intervals.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(intervals.rows).toEqual([row]));
  const heading = el.shadowRoot!.querySelector("h1");
  expect(heading?.textContent).toBe(en["handover_intervals.title"]);
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading));
});

it("draws no table for a list with no rows whose failed read the page's one panel stands for, and brings it back with its rows", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const listHandoverIntervals = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockResolvedValue({ intervals: [row], timeZone: "Europe/Madrid" });
  const listReturnedInvoices = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockResolvedValue(invoicePage);
  const listCopiedBills = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockResolvedValue({ rows: [bill], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices,
      listCopiedBills,
    } as unknown as DashboardApi,
  });
  const bills = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  await vi.waitFor(async () => {
    await drawn(el);
    await bills.updateComplete;
    expect(panelsOn(el)).toEqual([1, 0, 0]);
    expect(pageTables(el).map((table) => table !== null)).toEqual([true, false, false]);
  });
  expect(el.shadowRoot!.querySelector("#returned-invoices-title")?.textContent).toBe(
    en["returned_invoices.title"],
  );
  expect(bills.shadowRoot!.querySelector("h2")?.textContent).toBe(en["copied_bills.title"]);

  await userEvent.click(
    pageTables(el)[0]!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!,
  );
  await vi.waitFor(() => expect(pageTables(el)[1]?.rows).toEqual([invoice]));
  await vi.waitFor(() => expect(pageTables(el)[2]?.rows).toEqual([bill]));
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
});

it("keeps loaded rows, and the returned invoices' paging, under the page's one panel when every refresh cannot reach the box", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const listHandoverIntervals = vi
    .fn()
    .mockResolvedValueOnce({ intervals: [row], timeZone: "Europe/Madrid" })
    .mockRejectedValue(unreachable);
  const listReturnedInvoices = vi
    .fn()
    .mockResolvedValueOnce(invoicePage)
    .mockRejectedValue(unreachable);
  const listCopiedBills = vi
    .fn()
    .mockResolvedValueOnce({ rows: [bill], timeZone: "Europe/Madrid" })
    .mockRejectedValue(unreachable);
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices,
      listCopiedBills,
    } as unknown as DashboardApi,
  });
  const bills = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  await vi.waitFor(() => {
    expect(pageTables(el)[1]?.rows).toEqual([invoice]);
    expect(pageTables(el)[2]?.rows).toEqual([bill]);
  });
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  await userEvent.click(el.shadowRoot!.querySelector("[data-invoices=refresh]")!);
  await userEvent.click(bills.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(async () => {
    await drawn(el);
    await bills.updateComplete;
    expect(listCopiedBills).toHaveBeenCalledTimes(2);
    expect(
      el.shadowRoot!.querySelectorAll('[data-test="load-error"] [data-stage="unreachable"]'),
    ).toHaveLength(1);
    expect(panelsOn(el)).toEqual([0, 0, 0]);
    expect(pageTables(el).map((table) => table !== null)).toEqual([true, true, true]);
  });
  expect(listReturnedInvoices).toHaveBeenCalledTimes(2);
  const [intervalsTable, invoices, billsTable] = pageTables(el);
  for (const table of [intervalsTable!, invoices!, billsTable!])
    expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(invoices!.shadowRoot!.querySelector("[data-next-page]")).not.toBeNull();
});

it("draws no new panel while the page's Try again is still reading, then one for whatever is still unreachable", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const answers: Record<"intervals" | "invoices" | "bills", ((outcome: unknown) => void)[]> = {
    intervals: [],
    invoices: [],
    bills: [],
  };
  const held = (list: keyof typeof answers) => () =>
    new Promise((resolve, reject) =>
      answers[list].push((outcome) =>
        outcome === unreachable ? reject(outcome) : resolve(outcome),
      ),
    );
  const listHandoverIntervals = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockImplementation(held("intervals"));
  const listReturnedInvoices = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockImplementation(held("invoices"));
  const listCopiedBills = vi
    .fn()
    .mockRejectedValueOnce(unreachable)
    .mockImplementation(held("bills"));
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices,
      listCopiedBills,
    } as unknown as DashboardApi,
  });
  const bills = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  await vi.waitFor(async () => {
    await drawn(el);
    expect(panelsOn(el)).toEqual([1, 0, 0]);
  });
  await userEvent.click(
    pageTables(el)[0]!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!,
  );
  await vi.waitFor(() =>
    expect(Object.values(answers).map((pending) => pending.length)).toEqual([1, 1, 1]),
  );

  answers.intervals[0]!({ intervals: [row], timeZone: "Europe/Madrid" });
  await vi.waitFor(() => expect(pageTables(el)[0]!.rows).toEqual([row]));
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
  expect(pageTables(el)[1]!.loading).toBe(true);

  answers.invoices[0]!(unreachable);
  await vi.waitFor(() => expect(pageTables(el)[1]?.loading ?? false).toBe(false));
  await drawn(el);
  await bills.updateComplete;
  expect(panelsOn(el)).toEqual([0, 0, 0]);

  answers.bills[0]!(unreachable);
  await vi.waitFor(async () => {
    await drawn(el);
    await bills.updateComplete;
    expect(panelsOn(el)).toEqual([0, 1, 0]);
  });
  expect(pageTables(el)[1]!.readError?.unreachable).toBe(true);
  expect(pageTables(el)[2]).toBeNull();
});

it("draws the page's one panel above the intervals it keeps, leaving every row at full strength", async () => {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const second = { ...row, operationId: "op-2", reason: "Planned move" };
  const listHandoverIntervals = vi
    .fn()
    .mockResolvedValueOnce({ intervals: [row, second], timeZone: "Europe/Madrid" })
    .mockRejectedValueOnce(unreachable)
    .mockResolvedValue({ intervals: [row, second], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals,
      listReturnedInvoices: async () => noInvoices,
      listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
    } as unknown as DashboardApi,
  });
  const intervals = pageTables(el)[0]!;
  await vi.waitFor(() => expect(intervals.rows).toEqual([row, second]));
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  const panel = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-failed]");
    expect(found).not.toBeNull();
    return found!;
  });
  await drawn(el);
  expect(panel.dataset.stage).toBe("unreachable");
  expect(panel.compareDocumentPosition(intervals) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(intervals.readError).toBeUndefined();
  expect(panelsOn(el)).toEqual([0, 0, 0]);
  const rows = intervals.shadowRoot!.querySelectorAll("tbody tr");
  expect(rows).toHaveLength(2);
  expect(getComputedStyle(intervals.shadowRoot!.querySelector("tbody")!).opacity).toBe("1");

  await userEvent.click(panel.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull(),
  );
  expect(listHandoverIntervals).toHaveBeenCalledTimes(3);
});

/** The page with rows in all three lists after a refresh of each failed to reach the box (with the
 * panel in Returned invoices, of each but the intervals), and its Try again was pressed by
 * keyboard: every later read waits for `answers`. */
async function retryingOverKeptRows(panelIn: "page" | "invoices" = "page") {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const answers = {} as Record<
    "intervals" | "invoices" | "bills",
    { resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >;
  const onPage = panelIn === "page";
  const kept = (list: keyof typeof answers, value: unknown) => {
    const read = vi.fn().mockResolvedValueOnce(value);
    if (onPage || list !== "intervals") read.mockRejectedValueOnce(unreachable);
    return read.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answers[list] = { resolve, reject };
        }),
    );
  };
  const intervalsPage = { intervals: [row], timeZone: "Europe/Madrid" };
  const billsPage = { rows: [bill], timeZone: "Europe/Madrid" };
  const listCopiedBills = kept("bills", billsPage);
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: kept("intervals", intervalsPage),
      listReturnedInvoices: kept("invoices", invoicePage),
      listCopiedBills,
    } as unknown as DashboardApi,
  });
  const bills = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  const settled = async () => {
    await drawn(el);
    await bills.updateComplete;
    await drawn(el);
  };
  const rowsDrawn = () =>
    pageTables(el).map((table) => table?.shadowRoot!.querySelectorAll("tbody tr").length ?? 0);
  const pagePanels = () => [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(
      '[data-test="load-error"] [data-first-read-failed]',
    ),
  ];
  await vi.waitFor(async () => {
    await settled();
    expect(rowsDrawn()).toEqual([1, 1, 1]);
  });
  const panels = () => [pagePanels().length, ...panelsOn(el)];
  const held = onPage ? [1, 0, 0, 0] : [0, 0, 1, 0];
  const refreshIntervals = () => userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  if (onPage) await refreshIntervals();
  await userEvent.click(el.shadowRoot!.querySelector("[data-invoices=refresh]")!);
  await userEvent.click(bills.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(async () => {
    await settled();
    expect(listCopiedBills).toHaveBeenCalledTimes(2);
    expect(panels()).toEqual(held);
    expect(rowsDrawn()).toEqual([1, 1, 1]);
  });
  const panelRoot = onPage ? el.shadowRoot! : pageTables(el)[1]!.shadowRoot!;
  const tryAgain = () =>
    panelRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
  const again = tryAgain();
  again.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(Object.keys(answers).sort()).toEqual([
      "bills",
      ...(onPage ? ["intervals"] : []),
      "invoices",
    ]),
  );
  await settled();
  const expectBusy = () => {
    expect.soft(again.isConnected && again.loading).toBe(true);
    expect.soft(panelRoot.activeElement).toBe(again);
  };
  const expectHeld = () => {
    expect.soft(rowsDrawn()).toEqual([1, 1, 1]);
    const greyed = pageTables(el).map(
      (table) => getComputedStyle(table!.shadowRoot!.querySelector("tbody") ?? el).opacity !== "1",
    );
    expect.soft(greyed).toEqual([false, !onPage, false]);
    expect.soft(panels()).toEqual(held);
    expectBusy();
  };
  return {
    el,
    answers,
    settled,
    rowsDrawn,
    pagePanels,
    panels,
    refreshIntervals,
    listCopiedBills,
    tryAgain,
    again,
    expectBusy,
    expectHeld,
    unreachable,
    intervalsPage,
    billsPage,
  };
}

it("keeps every row, and its one busy panel with the focus, until all the reads of its Try again have settled", async () => {
  const page = await retryingOverKeptRows();
  page.expectHeld();

  const recovered = { ...row, reason: "Planned move" };
  page.answers.intervals.resolve({ intervals: [recovered], timeZone: "Europe/Madrid" });
  await vi.waitFor(() => expect(pageTables(page.el)[0]!.rows).toEqual([recovered]));
  await page.settled();
  page.expectHeld();

  page.answers.invoices.resolve(invoicePage);
  page.answers.bills.resolve(page.billsPage);
  const heading = page.el.shadowRoot!.querySelector("h1");
  await vi.waitFor(() => expect(page.el.shadowRoot!.activeElement).toBe(heading));
  await page.settled();
  expect(page.pagePanels()).toHaveLength(0);
  expect(panelsOn(page.el)).toEqual([0, 0, 0]);
  expect(page.rowsDrawn()).toEqual([1, 1, 1]);
});

it("keeps the page's panel and the focus on its Try again when the box still cannot be reached", async () => {
  const page = await retryingOverKeptRows();
  for (const read of Object.values(page.answers)) read.reject(page.unreachable);
  await vi.waitFor(() => expect(page.again.loading).toBe(false));
  await page.settled();
  expect(page.again.isConnected).toBe(true);
  expect(page.el.shadowRoot!.activeElement).toBe(page.again);
  expect([page.pagePanels().length, ...panelsOn(page.el)]).toEqual([1, 0, 0, 0]);
  expect(page.rowsDrawn()).toEqual([1, 1, 1]);
});

const ownFailures = {
  intervals: [0, "handover_intervals.load_failed"],
  invoices: [1, "returned_invoices.load_failed"],
  bills: [2, "copied_bills.load_failed"],
} as const;

/** Answers every other read, then expects the one panel left to be `list`'s own. */
async function expectOnlyOwnPanel(
  page: Awaited<ReturnType<typeof retryingOverKeptRows>>,
  list: keyof typeof ownFailures,
) {
  const [index, message] = ownFailures[list];
  const replies = { intervals: page.intervalsPage, invoices: invoicePage, bills: page.billsPage };
  for (const other of ["intervals", "invoices", "bills"] as const)
    if (other !== list) page.answers[other]?.resolve(replies[other]);
  await vi.waitFor(async () => {
    await page.settled();
    expect(page.panels()).toEqual([0, ...[0, 1, 2].map((at) => (at === index ? 1 : 0))]);
    expect(pageTables(page.el)[index]!.readError?.message).toContain(en[message]);
  });
  expect(page.rowsDrawn()).toEqual([1, 1, 1]);
}

it.each([
  ["intervals", "page"],
  ["invoices", "invoices"],
] as const)(
  "holds back a different failure of the %s, the list its busy panel describes, until that Try again has settled",
  async (list, panelIn) => {
    const page = await retryingOverKeptRows(panelIn);
    page.answers[list].reject({ code: "server.internal" });
    await new Promise((resolve) => setTimeout(resolve));
    await page.settled();
    page.expectHeld();
    await expectOnlyOwnPanel(page, list);
  },
);

it.each(["invoices", "bills"] as const)(
  "shows a different failure of the %s in its own panel at once, beside the busy page panel",
  async (list) => {
    const page = await retryingOverKeptRows();
    const [index, message] = ownFailures[list];
    page.answers[list].reject({ code: "server.internal" });
    await vi.waitFor(async () => {
      await page.settled();
      expect(page.panels()).toEqual([1, ...[0, 1, 2].map((at) => (at === index ? 1 : 0))]);
    });
    expect(pageTables(page.el)[index]!.readError?.message).toContain(en[message]);
    expect(page.rowsDrawn()).toEqual([1, 1, 1]);
    page.expectBusy();
    await expectOnlyOwnPanel(page, list);
  },
);

it("keeps the returned invoices' panel busy with the focus, over their greyed rows, until all the reads of its Try again have settled", async () => {
  const page = await retryingOverKeptRows("invoices");
  page.expectHeld();

  const recovered = { ...invoice, invoiceNumber: "A/43" };
  page.answers.invoices.resolve({ ...invoicePage, rows: [recovered] });
  await vi.waitFor(() => expect(pageTables(page.el)[1]!.rows).toEqual([recovered]));
  await page.settled();
  page.expectHeld();

  page.answers.bills.resolve(page.billsPage);
  const heading = page.el.shadowRoot!.querySelector("h1");
  await vi.waitFor(() => expect(page.el.shadowRoot!.activeElement).toBe(heading));
  await page.settled();
  expect(page.panels()).toEqual([0, 0, 0, 0]);
  expect(page.rowsDrawn()).toEqual([1, 1, 1]);
});

it("keeps the returned invoices' panel and the focus on its Try again when the box still cannot be reached", async () => {
  const page = await retryingOverKeptRows("invoices");
  for (const read of Object.values(page.answers)) read.reject(page.unreachable);
  await vi.waitFor(() => expect(page.again.loading).toBe(false));
  await page.settled();
  expect(page.tryAgain()).toBe(page.again);
  expect(pageTables(page.el)[1]!.shadowRoot!.activeElement).toBe(page.again);
  expect(page.panels()).toEqual([0, 0, 1, 0]);
});

it("moves its one panel above the intervals when their own Refresh cannot reach the box during the returned invoices' Try again, and back once they are read again", async () => {
  const page = await retryingOverKeptRows("invoices");
  await page.refreshIntervals();
  await vi.waitFor(() => expect(page.answers.intervals).toBeDefined());
  page.answers.intervals.reject(page.unreachable);
  await vi.waitFor(async () => {
    await page.settled();
    expect(page.panels()).toEqual([1, 0, 0, 0]);
  });
  const recovered = { ...invoice, invoiceNumber: "A/43" };
  page.answers.invoices.resolve({ ...invoicePage, rows: [recovered] });
  await vi.waitFor(() => expect(pageTables(page.el)[1]!.rows).toEqual([recovered]));
  await page.settled();
  expect(page.panels()).toEqual([1, 0, 0, 0]);

  await page.refreshIntervals();
  page.answers.intervals.resolve(page.intervalsPage);
  await vi.waitFor(async () => {
    await page.settled();
    expect(page.panels()).toEqual([0, 0, 1, 0]);
  });
  expect(page.listCopiedBills).toHaveBeenCalledTimes(3);
  const again = page.tryAgain();
  await userEvent.click(again);
  expect(page.listCopiedBills).toHaveBeenCalledTimes(4);
  await page.settled();
  expect(page.panels()).toEqual([0, 0, 1, 0]);
  expect(again.isConnected && again.loading).toBe(true);
});

it("keeps the page's panel until its own Try again has settled, whenever an earlier one in the returned invoices does", async () => {
  const page = await retryingOverKeptRows("invoices");
  const earlierBills = page.answers.bills;
  await page.refreshIntervals();
  await vi.waitFor(() => expect(page.answers.intervals).toBeDefined());
  page.answers.intervals.reject(page.unreachable);
  await vi.waitFor(() => expect(page.pagePanels()).toHaveLength(1));
  const again = page
    .pagePanels()[0]!
    .querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
  await userEvent.click(again);
  await vi.waitFor(() => expect(page.answers.bills).not.toBe(earlierBills));
  page.answers.intervals.resolve(page.intervalsPage);
  page.answers.invoices.resolve(invoicePage);
  earlierBills.resolve(page.billsPage);
  await new Promise((resolve) => setTimeout(resolve));
  await page.settled();
  expect(page.panels()).toEqual([1, 0, 0, 0]);
  expect(again.isConnected && again.loading).toBe(true);

  page.answers.bills.resolve(page.billsPage);
  await vi.waitFor(() => expect(page.panels()).toEqual([0, 0, 0, 0]));
});
