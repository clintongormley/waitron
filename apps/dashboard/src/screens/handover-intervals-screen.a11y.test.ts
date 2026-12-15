import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { en, es, regionalDashboardCatalogues, type StringKey } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { HandoverIntervalsScreen } from "./handover-intervals-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
describe.each(["light", "dark"] as const)("handover intervals (%s)", (theme) => {
  it("keeps empty, populated and failed states accessible, with keyboard retry", async () => {
    setLocale("en-GB");
    const list = vi
      .fn()
      .mockResolvedValueOnce({ intervals: [], timeZone: "Europe/Madrid" })
      .mockResolvedValueOnce({
        intervals: [
          {
            operationId: "op",
            inventoryReceived: true,
            sourceName: "Old box",
            destinationName: "New box",
            lastChangeAtMs: null,
            declaredAtMs: 1794304800000,
            activatedAt: "2026-11-10T10:01:00Z",
            reason: "Power failure",
          },
        ],
        timeZone: "Europe/Madrid",
      })
      .mockRejectedValueOnce({ code: "report.failed" })
      .mockResolvedValue({ intervals: [], timeZone: "Europe/Madrid" });
    const { el, host } = await mountWidget<HandoverIntervalsScreen>(
      "dashboard-handover-intervals-screen",
      {
        api: {
          listHandoverIntervals: list,
          listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
          listReturnedInvoices: async () => ({
            rows: [],
            total: 0,
            page: 0,
            pageSize: 50,
            timeZone: "Europe/Madrid",
          }),
        } as unknown as DashboardApi,
      },
      theme,
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot?.querySelector("wt-data-table")?.loading).toBe(false),
    );
    await expectNoA11yViolations(host);
    const button = el.shadowRoot!.querySelector("wt-button")!;
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(el.shadowRoot?.querySelector("wt-data-table")?.rows).toHaveLength(1),
    );
    await expectNoA11yViolations(host);
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(el.shadowRoot?.querySelector("wt-data-table")?.readError).toBeDefined(),
    );
    await expectNoA11yViolations(host);
    button.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(el.shadowRoot?.querySelector("wt-data-table")?.readError).toBeUndefined(),
    );
    expect(el.shadowRoot!.querySelector("wt-data-table")!.rows).toEqual([]);
  });
});

describe.each(["light", "dark"] as const)("returned invoices (%s)", (theme) => {
  it.each([
    ["en-GB", en],
    ["es-ES", es],
    ["ca-ES", regionalDashboardCatalogues["ca-ES"]],
    [
      "ca-ES-valencia",
      { ...regionalDashboardCatalogues["ca-ES"], ...regionalDashboardCatalogues["ca-ES-valencia"] },
    ],
  ] as const)(
    "keeps loading, empty, populated and failed states accessible (%s)",
    async (language, words: Partial<Record<StringKey, string>>) => {
      setLocale(language);
      let resolve!: (value: unknown) => void;
      const row = {
        recordId: "cancellation",
        saleId: "sale",
        sourceNodeId: "old",
        sourceName: "Old box",
        generationId: "chain",
        installation: "ABCDE",
        sequence: 2,
        invoiceNumber: "A/42",
        issueDate: "2026-07-20",
        kind: "cancellation",
        category: "cancellation",
        correctsRecordId: "prior-record",
        taxable: null,
        gross: null,
        tax: null,
        receivedAt: "2026-07-21T23:30:00Z",
      };
      const records = [
        row,
        {
          ...row,
          recordId: "original",
          kind: "F2",
          category: "simplified",
          correctsRecordId: null,
          taxable: "100.00",
          gross: "121.00",
          tax: "21.00",
        },
      ];
      const listReturnedInvoices = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((r) => {
              resolve = r;
            }),
        )
        .mockResolvedValueOnce({
          rows: records,
          total: records.length,
          page: 0,
          pageSize: 50,
          timeZone: "Europe/Madrid",
        })
        .mockRejectedValueOnce({ code: "report.failed" })
        .mockResolvedValue({
          rows: [],
          total: 0,
          page: 0,
          pageSize: 50,
          timeZone: "Europe/Madrid",
        });
      const { el, host } = await mountWidget<HandoverIntervalsScreen>(
        "dashboard-handover-intervals-screen",
        {
          api: {
            listHandoverIntervals: async () => ({ intervals: [], timeZone: "Europe/Madrid" }),
            listCopiedBills: async () => ({ rows: [], timeZone: "Europe/Madrid" }),
            listReturnedInvoices,
          } as unknown as DashboardApi,
        },
        theme,
      );
      const table = () => el.shadowRoot!.querySelectorAll("wt-data-table")[1]!;
      expect(table().loading).toBe(true);
      await expectNoA11yViolations(host);
      resolve({ rows: [], total: 0, page: 0, pageSize: 50, timeZone: "Europe/Madrid" });
      await vi.waitFor(() => expect(table().loading).toBe(false));
      expect(table().emptyMessage).toBe(words["returned_invoices.empty"]);
      await expectNoA11yViolations(host);
      const button = el.shadowRoot!.querySelector<HTMLElement>('[data-invoices="refresh"]')!;
      await userEvent.click(button);
      await vi.waitFor(() => expect(table().rows).toEqual(records));
      await table().updateComplete;
      expect(table().shadowRoot!.textContent).toContain(words["returned_invoices.not_recorded"]);
      expect(table().shadowRoot!.textContent).toContain(
        words["returned_invoices.kind_cancellation"],
      );
      expect(table().shadowRoot!.textContent).toContain(words["returned_invoices.kind_simplified"]);
      expect(table().shadowRoot!.textContent).toContain("F2");
      expect(table().shadowRoot!.textContent).toContain(
        language === "en-GB" ? "€100.00" : "100,00\u00a0€",
      );
      expect(table().shadowRoot!.textContent).toContain("prior-record");
      expect(table().shadowRoot!.textContent).toContain(
        language === "en-GB"
          ? "20 Jul 2026"
          : language === "ca-ES" || language === "ca-ES-valencia"
            ? "20 de jul. 2026"
            : "20 jul 2026",
      );
      expect(table().shadowRoot!.textContent).toContain("1:30");
      await expectNoA11yViolations(host);
      await userEvent.click(button);
      await vi.waitFor(() => expect(table().readError).toBeDefined());
      await expectNoA11yViolations(host);
      button.focus();
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(table().readError).toBeUndefined());
      expect(table().rows).toEqual([]);
    },
  );
});

describe.each(["light", "dark"] as const)("lists kept under the page's one panel (%s)", (theme) => {
  const unreachable = { code: "connection.failed" };
  const page = {
    rows: [
      {
        recordId: "original",
        saleId: "sale",
        sourceNodeId: "old",
        sourceName: "Old box",
        generationId: "chain",
        installation: "ABCDE",
        sequence: 2,
        invoiceNumber: "A/42",
        issueDate: "2026-07-20",
        kind: "F2",
        category: "simplified",
        correctsRecordId: null,
        taxable: "100.00",
        gross: "121.00",
        tax: "21.00",
        receivedAt: "2026-07-21T23:30:00Z",
      },
    ],
    total: 1,
    page: 0,
    pageSize: 50,
    timeZone: "Europe/Madrid",
  };
  const bills = {
    rows: [
      {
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
      },
    ],
    timeZone: "Europe/Madrid",
  };
  const interval = {
    operationId: "op",
    inventoryReceived: true,
    sourceName: "Old box",
    destinationName: "New box",
    lastChangeAtMs: null,
    declaredAtMs: 1794304800000,
    activatedAt: "2026-11-10T10:01:00Z",
    reason: "Power failure",
  };
  const mountKept = async (listHandoverIntervals: DashboardApi["listHandoverIntervals"]) => {
    setLocale("en-GB");
    const { el, host } = await mountWidget<HandoverIntervalsScreen>(
      "dashboard-handover-intervals-screen",
      {
        api: {
          listHandoverIntervals,
          listReturnedInvoices: vi.fn().mockResolvedValueOnce(page).mockRejectedValue(unreachable),
          listCopiedBills: vi.fn().mockResolvedValueOnce(bills).mockRejectedValue(unreachable),
        } as unknown as DashboardApi,
      },
      theme,
    );
    const list = el.shadowRoot!.querySelector("dashboard-copied-bills-list")!;
    const tables = () => [
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
        ".returned-invoices wt-data-table",
      ),
      list.shadowRoot!.querySelector("wt-data-table"),
    ];
    await vi.waitFor(() => expect(tables().map((table) => table?.rows.length)).toEqual([1, 1]));
    await userEvent.click(el.shadowRoot!.querySelector("[data-invoices=refresh]")!);
    await userEvent.click(list.shadowRoot!.querySelector("wt-button")!);
    return { el, host, list, tables };
  };

  it("keeps loaded rows accessible while the page's panel stands for every list, the intervals without rows", async () => {
    const { el, host, list, tables } = await mountKept(vi.fn().mockRejectedValue(unreachable));
    await vi.waitFor(() => {
      expect(
        el.shadowRoot!.querySelectorAll('[data-test="load-error"] [data-stage="unreachable"]'),
      ).toHaveLength(1);
      expect(
        el.shadowRoot!.querySelector('wt-data-table[viewKey="waitron.handover-intervals.table"]'),
      ).toBeNull();
      expect(tables().map((table) => table?.readError)).toEqual([undefined, undefined]);
      expect(tables().map((table) => table?.rows.length)).toEqual([1, 1]);
      expect(list.shadowRoot!.querySelector("wt-data-table")!.loading).toBe(false);
    });
    await expectNoA11yViolations(host);
  });

  it("keeps the intervals' own rows accessible under the page's panel", async () => {
    const { el, host, tables } = await mountKept(
      vi
        .fn()
        .mockResolvedValueOnce({ intervals: [interval], timeZone: "Europe/Madrid" })
        .mockRejectedValue(unreachable),
    );
    const intervals = el.shadowRoot!.querySelector("wt-data-table")!;
    await vi.waitFor(() => expect(intervals.rows).toHaveLength(1));
    await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
    await vi.waitFor(() => {
      expect(
        el.shadowRoot!.querySelectorAll('[data-test="load-error"] [data-stage="unreachable"]'),
      ).toHaveLength(1);
      for (const table of [intervals, ...tables()]) {
        expect(table!.readError).toBeUndefined();
        expect(table!.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
      }
    });
    await expectNoA11yViolations(host);
  });
});
