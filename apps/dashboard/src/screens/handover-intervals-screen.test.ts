import { tableSearchInput } from "@waitron/ui/src/test-helpers.js";
import { TABLE_CUSTOMISATION_STRINGS } from "@waitron/dashboard-kit/src/strings.js";
import { afterEach, expect, it, vi } from "vitest";
import { formatVenueZone, LiveData } from "@waitron/dashboard-kit";
import type {
  CopiedBillRow,
  ReturnedInvoicesQuery,
  ReturnedInvoices,
  ReturnedInvoiceRecord,
} from "../api/reporting-api.js";
import { userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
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
  ["en-GB", en, "Time zone: Central European Time"],
  [
    "es-ES",
    es,
    es["handover_intervals.zone"].replace("{zone}", formatVenueZone("Europe/Madrid", "es-ES")),
  ],
] as const)(
  "labels each clock in the venue zone, with backwards dates and unknown activity (%s)",
  async (language, words, zone) => {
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
    await vi.waitFor(() =>
      expect(
        [...el.shadowRoot!.querySelectorAll("p")]
          .map((line) => line.textContent!.trim())
          .filter((line) => line === zone),
      ).toHaveLength(2),
    );
    expect(el.shadowRoot!.textContent).not.toContain("Europe/Madrid");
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
const pagePanels = (el: HandoverIntervalsScreen) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>(
    '[data-test="load-error"] [data-first-read-failed]',
  ),
];
/** How many panels the page draws itself, then how many each of its three tables draws. */
const allPanels = (el: HandoverIntervalsScreen) => [pagePanels(el).length, ...panelsOn(el)];
const pageTryAgain = (el: HandoverIntervalsScreen) =>
  pagePanels(el)[0]!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
const rowsDrawn = (el: HandoverIntervalsScreen) =>
  pageTables(el).map((table) => table?.shadowRoot!.querySelectorAll("tbody tr").length ?? 0);
const tablesDrawn = (el: HandoverIntervalsScreen) => pageTables(el).map((table) => table !== null);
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
    expect(allPanels(el)).toEqual([1, 0, 0, 0]);
    expect(tablesDrawn(el)).toEqual([false, false, false]);
  });
  expect(pagePanels(el)[0]!.dataset.stage).toBe("unreachable");
  await userEvent.click(pageTryAgain(el));
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
  expect(el.shadowRoot!.querySelector('[data-test="load-error"]')).toBeNull();
  expect(pageTables(el).map((table) => table?.loading)).toEqual([true, true, true]);
  for (const resolve of pending) resolve();
  await vi.waitFor(() => expect(pageTables(el)[0]?.rows).toEqual([row]));
  await vi.waitFor(() => expect(pageTables(el)[1]?.rows).toEqual([invoice]));
  expect(listHandoverIntervals).toHaveBeenCalledTimes(2);
  expect(listReturnedInvoices).toHaveBeenCalledTimes(2);
  expect(listCopiedBills).toHaveBeenCalledTimes(2);
  await drawn(el);
  expect(panelsOn(el)).toEqual([0, 0, 0]);
  const heading = el.shadowRoot!.querySelector("h1");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading));
});

it("puts the page's one panel above the intervals when the returned invoices and the bills cannot reach the box, and its Try again reads both", async () => {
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
    expect(allPanels(el)).toEqual([1, 0, 0, 0]);
  });
  await userEvent.click(pageTryAgain(el));
  await vi.waitFor(() => expect(pageTables(el)[1]?.rows).toEqual([invoice]));
  await vi.waitFor(() => expect(listCopiedBills).toHaveBeenCalledTimes(2));
  expect(listReturnedInvoices).toHaveBeenCalledTimes(2);
  expect(listHandoverIntervals).toHaveBeenCalledTimes(1);
  await drawn(el);
  expect(allPanels(el)).toEqual([0, 0, 0, 0]);
});

it("keeps its busy panel in the page, and none over the returned invoices' first rows, while its Try again still reads the bills", async () => {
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
    expect(allPanels(el)).toEqual([1, 0, 0, 0]);
  });
  await userEvent.click(pageTryAgain(el));
  await vi.waitFor(() => expect(pageTables(el)[1]?.rows).toEqual([invoice]));
  await drawn(el);
  expect(allPanels(el)).toEqual([1, 0, 0, 0]);
  expect(pageTryAgain(el).loading).toBe(true);
  answerBills({ rows: [bill], timeZone: "Europe/Madrid" });
  await vi.waitFor(() => expect(pageTables(el)[2]?.rows).toEqual([bill]));
  await drawn(el);
  expect(allPanels(el)).toEqual([0, 0, 0, 0]);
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
    expect(allPanels(el)).toEqual([1, 0, 0, 0]);
    expect(tablesDrawn(el)).toEqual([false, false, false]);
  });
  expect(el.shadowRoot!.querySelector("#returned-invoices-title")?.textContent).toBe(
    en["returned_invoices.title"],
  );
  expect(bills.shadowRoot!.querySelector("h2")?.textContent).toBe(en["copied_bills.title"]);

  await userEvent.click(pageTryAgain(el));
  await vi.waitFor(() => expect(pageTables(el)[0]?.rows).toEqual([row]));
  await vi.waitFor(() => expect(pageTables(el)[1]?.rows).toEqual([invoice]));
  await vi.waitFor(() => expect(pageTables(el)[2]?.rows).toEqual([bill]));
  await drawn(el);
  expect(allPanels(el)).toEqual([0, 0, 0, 0]);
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
    expect(allPanels(el)).toEqual([1, 0, 0, 0]);
    expect(tablesDrawn(el)).toEqual([false, false, false]);
  });
  await userEvent.click(pageTryAgain(el));
  await vi.waitFor(() =>
    expect(Object.values(answers).map((pending) => pending.length)).toEqual([1, 1, 1]),
  );

  answers.intervals[0]!({ intervals: [row], timeZone: "Europe/Madrid" });
  await vi.waitFor(() => expect(pageTables(el)[0]?.rows).toEqual([row]));
  await drawn(el);
  expect(allPanels(el)).toEqual([0, 0, 0, 0]);
  expect(pageTables(el)[1]!.loading).toBe(true);

  answers.invoices[0]!(unreachable);
  await vi.waitFor(() => expect(pageTables(el)[1]?.loading ?? false).toBe(false));
  await drawn(el);
  await bills.updateComplete;
  expect(allPanels(el)).toEqual([0, 0, 0, 0]);

  answers.bills[0]!(unreachable);
  await vi.waitFor(async () => {
    await drawn(el);
    await bills.updateComplete;
    expect(allPanels(el)).toEqual([1, 0, 0, 0]);
  });
  expect(pagePanels(el)[0]!.dataset.stage).toBe("unreachable");
  expect(tablesDrawn(el)).toEqual([true, false, false]);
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

type List = "intervals" | "invoices" | "bills";
const everyList: readonly List[] = ["intervals", "invoices", "bills"];

/** The page at rest once the last read of each of `failed` could not reach the box. A list in
 * `empty` has no rows: it answered with none, or, if it failed, never answered. The others keep one
 * row. Every later read waits for `answers`. */
async function unreachablePage(failed: readonly List[] = everyList, empty: readonly List[] = []) {
  setLocale("en-GB");
  const unreachable = { code: "connection.failed" };
  const answers = {} as Record<
    List,
    { resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >;
  const intervalsPage = { intervals: [row], timeZone: "Europe/Madrid" };
  const billsPage = { rows: [bill], timeZone: "Europe/Madrid" };
  const read = (list: List, full: unknown, none: unknown) => {
    const mock = vi.fn();
    const hasNone = empty.includes(list);
    if (!hasNone || !failed.includes(list)) mock.mockResolvedValueOnce(hasNone ? none : full);
    if (failed.includes(list)) mock.mockRejectedValueOnce(unreachable);
    return mock.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answers[list] = { resolve, reject };
        }),
    );
  };
  const reads = {
    intervals: read("intervals", intervalsPage, { ...intervalsPage, intervals: [] }),
    invoices: read("invoices", invoicePage, noInvoices),
    bills: read("bills", billsPage, { ...billsPage, rows: [] }),
  };
  const { el } = await mountWidget<HandoverIntervalsScreen>("dashboard-handover-intervals-screen", {
    api: {
      listHandoverIntervals: reads.intervals,
      listReturnedInvoices: reads.invoices,
      listCopiedBills: reads.bills,
    } as unknown as DashboardApi,
  });
  const bills = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
  const settled = async () => {
    await drawn(el);
    await bills.updateComplete;
    await drawn(el);
  };
  const rows = everyList.map((list) => (empty.includes(list) ? 0 : 1));
  await vi.waitFor(async () => {
    await settled();
    expect(rowsDrawn(el)).toEqual(rows);
  });
  const refreshButtons = {
    intervals: el.shadowRoot!.querySelector("wt-button")!,
    invoices: el.shadowRoot!.querySelector<WtButton>("[data-invoices=refresh]")!,
    bills: bills.shadowRoot!.querySelector("wt-button")!,
  };
  const refresh = (list: List) => userEvent.click(refreshButtons[list]);
  for (const list of failed) if (!empty.includes(list)) await refresh(list);
  await vi.waitFor(async () => {
    await settled();
    expect(allPanels(el)).toEqual([failed.length > 0 ? 1 : 0, 0, 0, 0]);
    expect(rowsDrawn(el)).toEqual(rows);
    expect(tablesDrawn(el)).toEqual(
      everyList.map((list) => !(failed.includes(list) && empty.includes(list))),
    );
    expect(Object.values(refreshButtons).map((button) => button.disabled)).toEqual([
      false,
      false,
      false,
    ]);
  });
  const greyed = () =>
    pageTables(el).map((table) => {
      const body = table?.shadowRoot!.querySelector("tbody");
      return !!body && getComputedStyle(body).opacity !== "1";
    });
  const readsAtRest = everyList.map((list) => reads[list].mock.calls.length);
  return {
    el,
    answers,
    settled,
    refresh,
    rows,
    greyed,
    unreachable,
    intervalsPage,
    billsPage,
    refreshButtons,
    /** How many times each list has been read since the page came to rest. */
    reread: () =>
      everyList.map((list, index) => reads[list].mock.calls.length - readsAtRest[index]!),
  };
}

/** `unreachablePage` with its Try again pressed by keyboard. */
async function retryingOverKeptRows(
  failed: readonly List[] = everyList,
  empty: readonly List[] = [],
) {
  const page = await unreachablePage(failed, empty);
  const { el, answers, settled } = page;
  const again = pageTryAgain(el);
  again.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(Object.keys(answers).sort()).toEqual([...failed].sort()));
  await settled();
  const expectBusy = () => {
    expect.soft(again.isConnected && again.loading).toBe(true);
    expect.soft(el.shadowRoot!.activeElement).toBe(again);
  };
  const expectHeld = (rows = page.rows) => {
    expect.soft(rowsDrawn(el)).toEqual(rows);
    expect.soft(page.greyed()).toEqual([false, false, false]);
    expect.soft(allPanels(el)).toEqual([1, 0, 0, 0]);
    expectBusy();
  };
  return { ...page, again, expectBusy, expectHeld };
}

it.each<[failed: List[], empty: List[]]>([
  [["invoices"], []],
  [["bills"], []],
  [["invoices", "bills"], []],
  [["intervals"], ["intervals"]],
  [["invoices"], ["intervals"]],
  [["bills"], ["intervals"]],
  [["intervals", "invoices", "bills"], ["intervals"]],
  [
    ["invoices", "bills"],
    ["invoices", "bills"],
  ],
])(
  "draws one panel above the intervals, over nothing, when %j cannot reach the box and %j have no rows",
  async (failed, empty) => {
    const page = await unreachablePage(failed, empty);
    const [panel] = pagePanels(page.el);
    expect(panel!.dataset.stage).toBe("unreachable");
    const below =
      pageTables(page.el)[0] ?? page.el.shadowRoot!.querySelector("section.returned-invoices")!;
    expect(panel!.compareDocumentPosition(below)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(panel!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      below.getBoundingClientRect().top,
    );
    expect(page.greyed()).toEqual([false, false, false]);
    const emptyWords = {
      intervals: "handover_intervals.empty",
      invoices: "returned_invoices.empty",
      bills: "copied_bills.empty",
    } as const;
    for (const [index, list] of everyList.entries()) {
      const text = pageTables(page.el)[index]?.shadowRoot!.textContent ?? "";
      expect(text.includes(en[emptyWords[list]])).toBe(
        empty.includes(list) && !failed.includes(list),
      );
    }
    const nextPage = pageTables(page.el)[1]?.shadowRoot!.querySelector("[data-next-page]");
    expect(!!nextPage).toBe(!empty.includes("invoices"));
  },
);

it.each<[failed: List[], empty: List[]]>([
  [["invoices"], []],
  [["bills"], []],
  [["bills"], ["intervals", "invoices"]],
  [
    ["intervals", "invoices", "bills"],
    ["intervals", "bills"],
  ],
  [
    ["intervals", "invoices", "bills"],
    ["intervals", "invoices"],
  ],
])(
  "keeps its busy panel and every kept row until %j, %j without rows, have all answered Try again",
  async (failed, empty) => {
    const page = await retryingOverKeptRows(failed, empty);
    page.expectHeld();
    expect(pageTables(page.el).map((table) => table?.loading)).toEqual(
      everyList.map((list) => failed.includes(list) && empty.includes(list)),
    );
    const replies = { intervals: page.intervalsPage, invoices: invoicePage, bills: page.billsPage };
    const rows = [...page.rows];
    for (const list of failed.slice(0, -1)) {
      page.answers[list].resolve(replies[list]);
      rows[everyList.indexOf(list)] = 1;
      await vi.waitFor(() => expect(rowsDrawn(page.el)).toEqual(rows));
      await page.settled();
      page.expectHeld(rows);
    }
    const last = failed.at(-1)!;
    page.answers[last].resolve(replies[last]);
    const heading = page.el.shadowRoot!.querySelector("h1");
    await vi.waitFor(() => expect(page.el.shadowRoot!.activeElement).toBe(heading));
    await page.settled();
    expect(allPanels(page.el)).toEqual([0, 0, 0, 0]);
  },
);

it.each<[own: List, failed: List[]]>([
  ["intervals", ["invoices"]],
  ["invoices", ["intervals", "bills"]],
  ["bills", ["intervals", "invoices"]],
])(
  "keeps the panel of the %s for their own failure beside the page's panel for %j, each Try again reading only what it stands for",
  async (own, failed) => {
    const page = await unreachablePage(failed);
    const [index, message] = ownFailures[own];
    const fail = () => page.answers[own].reject({ code: "server.internal" });
    const expectBoth = async () => {
      await page.settled();
      expect(allPanels(page.el)).toEqual([1, ...everyList.map((list) => (list === own ? 1 : 0))]);
      expect(pageTables(page.el)[index]!.readError?.message).toContain(en[message]);
      expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
    };
    const ownReads = (count: number) => everyList.map((list) => (list === own ? count : 0));
    await page.refresh(own);
    await vi.waitFor(() => expect(page.reread()).toEqual(ownReads(1)));
    fail();
    await vi.waitFor(expectBoth);

    await userEvent.click(
      pageTables(page.el)[index]!.shadowRoot!.querySelector<HTMLElement>(
        "[data-first-read-retry]",
      )!,
    );
    await vi.waitFor(() => expect(page.reread()[index]).toBe(2));
    await expectBoth();
    const again = pageTables(page.el)[index]!.shadowRoot!.querySelector<WtButton>(
      "[data-first-read-retry]",
    )!;
    expect(again.loading).toBe(true);
    expect(page.reread()).toEqual(ownReads(2));
    fail();
    await vi.waitFor(expectBoth);
    expect(page.reread()).toEqual(ownReads(2));

    await userEvent.click(pageTryAgain(page.el));
    const afterBoth = everyList.map((list) => (list === own ? 2 : failed.includes(list) ? 1 : 0));
    await vi.waitFor(() => expect(page.reread()).toEqual(afterBoth));
    await expectBoth();
    expect(page.reread()).toEqual(afterBoth);
    expect(pageTryAgain(page.el).loading).toBe(true);
  },
);

it.each(["intervals", "bills"] as const)(
  "keeps the rows of the %s drawn while their own Refresh reads them again during the page's Try again",
  async (list) => {
    const page = await retryingOverKeptRows();
    const [index] = ownFailures[list];
    const replies = { intervals: page.intervalsPage, bills: page.billsPage };
    page.answers[list].resolve(replies[list]);
    await vi.waitFor(() => expect(page.refreshButtons[list].disabled).toBe(false));
    await page.refresh(list);
    await vi.waitFor(() => expect(page.reread()[index]).toBe(2));
    await page.settled();
    expect(page.refreshButtons[list].disabled).toBe(true);
    expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
    expect(page.greyed()).toEqual([false, false, false]);
    expect(allPanels(page.el)).toEqual([1, 0, 0, 0]);
    expect(page.again.isConnected && page.again.loading).toBe(true);
  },
);

it("keeps Try again busy until the newest read of the returned invoices has answered, sending nothing when pressed again", async () => {
  const page = await retryingOverKeptRows(["invoices"]);
  await page.refresh("invoices");
  await vi.waitFor(() => expect(page.reread()).toEqual([0, 2, 0]));
  await page.settled();
  expect(allPanels(page.el)).toEqual([1, 0, 0, 0]);
  expect(page.again.isConnected && page.again.loading).toBe(true);
  await userEvent.click(page.again, { force: true });
  await page.settled();
  expect(page.reread()).toEqual([0, 2, 0]);

  const recovered = { ...invoice, invoiceNumber: "A/43" };
  page.answers.invoices.resolve({ ...invoicePage, rows: [recovered] });
  await vi.waitFor(() => expect(allPanels(page.el)).toEqual([0, 0, 0, 0]));
  expect(pageTables(page.el)[1]!.rows).toEqual([recovered]);
});

it("keeps the returned invoices' own Try again busy until their newest read has answered, sending nothing when pressed again", async () => {
  const page = await unreachablePage([]);
  await page.refresh("invoices");
  await vi.waitFor(() => expect(page.answers.invoices).toBeDefined());
  page.answers.invoices.reject({ code: "server.internal" });
  const again = await vi.waitFor(() => {
    const found = pageTables(page.el)[1]!.shadowRoot!.querySelector<WtButton>(
      "[data-first-read-retry]",
    );
    expect(found).not.toBeNull();
    return found!;
  });
  await userEvent.click(again);
  await page.refresh("invoices");
  await vi.waitFor(() => expect(page.reread()).toEqual([0, 3, 0]));
  await page.settled();
  expect(again.isConnected && again.loading).toBe(true);
  await userEvent.click(again, { force: true });
  await page.settled();
  expect(page.reread()).toEqual([0, 3, 0]);

  page.answers.invoices.resolve(invoicePage);
  await vi.waitFor(() => expect(allPanels(page.el)).toEqual([0, 0, 0, 0]));
});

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
  expect(pagePanels(page.el)).toHaveLength(0);
  expect(panelsOn(page.el)).toEqual([0, 0, 0]);
  expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
});

it("keeps the page's panel and the focus on its Try again when the box still cannot be reached", async () => {
  const page = await retryingOverKeptRows();
  for (const read of Object.values(page.answers)) read.reject(page.unreachable);
  await vi.waitFor(() => expect(page.again.loading).toBe(false));
  await page.settled();
  expect(page.again.isConnected).toBe(true);
  expect(page.el.shadowRoot!.activeElement).toBe(page.again);
  expect([pagePanels(page.el).length, ...panelsOn(page.el)]).toEqual([1, 0, 0, 0]);
  expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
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
    expect(allPanels(page.el)).toEqual([0, ...[0, 1, 2].map((at) => (at === index ? 1 : 0))]);
    expect(pageTables(page.el)[index]!.readError?.message).toContain(en[message]);
  });
  expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
}

it.each<[own: List, failed: List[]]>([
  ["invoices", ["intervals", "invoices", "bills"]],
  ["bills", ["intervals", "invoices", "bills"]],
  ["intervals", ["intervals", "invoices", "bills"]],
  ["invoices", ["invoices", "bills"]],
])(
  "shows a different failure of the %s in its own panel at once, beside the busy page panel for %j",
  async (list, failed) => {
    const page = await retryingOverKeptRows(failed);
    const [index, message] = ownFailures[list];
    page.answers[list].reject({ code: "server.internal" });
    await vi.waitFor(async () => {
      await page.settled();
      expect(allPanels(page.el)).toEqual([1, ...[0, 1, 2].map((at) => (at === index ? 1 : 0))]);
    });
    expect(pageTables(page.el)[index]!.readError?.message).toContain(en[message]);
    expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
    page.expectBusy();
    await expectOnlyOwnPanel(page, list);
  },
);

it("keeps its busy panel with the focus, over no list's rows, until the returned invoices and the bills have both answered its Try again", async () => {
  const page = await retryingOverKeptRows(["invoices", "bills"]);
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
  expect(allPanels(page.el)).toEqual([0, 0, 0, 0]);
  expect(rowsDrawn(page.el)).toEqual([1, 1, 1]);
});

it("keeps its panel and the focus on its Try again when the returned invoices and the bills still cannot reach the box", async () => {
  const page = await retryingOverKeptRows(["invoices", "bills"]);
  for (const read of Object.values(page.answers)) read.reject(page.unreachable);
  await vi.waitFor(() => expect(page.again.loading).toBe(false));
  await page.settled();
  expect(pageTryAgain(page.el)).toBe(page.again);
  expect(page.el.shadowRoot!.activeElement).toBe(page.again);
  expect(allPanels(page.el)).toEqual([1, 0, 0, 0]);
});

it("keeps its one busy panel in place when the intervals' own Refresh cannot reach the box during its Try again, and once they are read again", async () => {
  const page = await retryingOverKeptRows(["invoices", "bills"]);
  const expectStillBusy = async () => {
    await page.settled();
    expect(allPanels(page.el)).toEqual([1, 0, 0, 0]);
    expect(page.again.isConnected && page.again.loading).toBe(true);
  };
  await page.refresh("intervals");
  await vi.waitFor(() => expect(page.answers.intervals).toBeDefined());
  page.answers.intervals.reject(page.unreachable);
  await vi.waitFor(() => expect(page.refreshButtons.intervals.disabled).toBe(false));
  await expectStillBusy();
  const recovered = { ...invoice, invoiceNumber: "A/43" };
  page.answers.invoices.resolve({ ...invoicePage, rows: [recovered] });
  await vi.waitFor(() => expect(pageTables(page.el)[1]!.rows).toEqual([recovered]));
  await expectStillBusy();

  await page.refresh("intervals");
  await vi.waitFor(() => expect(page.reread()[0]).toBe(2));
  page.answers.intervals.resolve(page.intervalsPage);
  await vi.waitFor(() => expect(page.refreshButtons.intervals.disabled).toBe(false));
  await expectStillBusy();
  await userEvent.click(page.again, { force: true });
  expect(page.reread()[2]).toBe(1);
  await expectStillBusy();

  page.answers.bills.resolve(page.billsPage);
  await vi.waitFor(() => expect(allPanels(page.el)).toEqual([0, 0, 0, 0]));
});

it("keeps its panel for intervals whose own Refresh could not reach the box during its Try again, which then reads them alone", async () => {
  const page = await retryingOverKeptRows(["invoices", "bills"]);
  await page.refresh("intervals");
  await vi.waitFor(() => expect(page.answers.intervals).toBeDefined());
  const refreshed = page.answers.intervals;
  refreshed.reject(page.unreachable);
  await vi.waitFor(() => expect(page.refreshButtons.intervals.disabled).toBe(false));
  page.answers.invoices.resolve(invoicePage);
  page.answers.bills.resolve(page.billsPage);
  await vi.waitFor(() => expect(page.again.loading).toBe(false));
  await page.settled();
  expect(allPanels(page.el)).toEqual([1, 0, 0, 0]);
  expect(pageTryAgain(page.el)).toBe(page.again);

  await userEvent.click(page.again);
  await vi.waitFor(() => expect(page.answers.intervals).not.toBe(refreshed));
  await page.settled();
  expect(allPanels(page.el)).toEqual([1, 0, 0, 0]);
  expect(page.again.isConnected && page.again.loading).toBe(true);
  expect(page.reread()[2]).toBe(1);
  page.answers.intervals.resolve(page.intervalsPage);
  await vi.waitFor(() => expect(allPanels(page.el)).toEqual([0, 0, 0, 0]));
});
