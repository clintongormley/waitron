import { pressOnBox } from "../testing/phone-press.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { formatVenueZone } from "@waitron/dashboard-kit";
import type { WtButton } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { CopiedBillRow } from "../api/reporting-api.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { CopiedBillsList } from "./copied-bills-list.js";
import "./copied-bills-list.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
  vi.restoreAllMocks();
  localStorage.removeItem("waitron.copied-bills.table:columns");
});

const AT = "2026-11-30T20:14:00Z";
const base: CopiedBillRow = {
  billId: "",
  openedAt: "2026-11-30T19:00:00Z",
  markedBy: "emergency_switch",
  orderNumber: 41,
  label: null,
  tables: ["7"],
  counter: false,
  total: "48.50",
  ending: "paid",
  answer: null,
  invoices: [],
  oldInvoice: null,
  twoInvoices: null,
};
const row = (billId: string, fields: Partial<CopiedBillRow>): CopiedBillRow => ({
  ...base,
  billId,
  ...fields,
});
const marta = { by: "Marta", at: AT, typedNumber: null };
const ROWS: CopiedBillRow[] = [
  row("asking", { ending: "not_answered", answer: { kind: "paid_on_old_box", ...marta } }),
  row("sold", {
    markedBy: "restore",
    ending: "sold_on_old_box",
    answer: { kind: "sold_on_old_box", by: null, at: AT, typedNumber: null },
    oldInvoice: { number: "T1-000412", source: "printed", paid: true, correctives: [] },
  }),
  row("typed", {
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", ...marta, typedNumber: "T1-000415" },
    oldInvoice: { number: "T1-000415", source: "typed", paid: null, correctives: [] },
  }),
  row("unknown", {
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", ...marta },
    oldInvoice: { number: null, source: "typed", paid: null, correctives: [] },
  }),
  row("normal", {
    answer: { kind: "normal", by: "Luis", at: AT, typedNumber: null },
    invoices: [{ number: "S2-000022", correctives: ["R2-000001"] }],
    oldInvoice: { number: "T1-000411", source: "returned", paid: false, correctives: ["R1-3"] },
  }),
  row("deferred", {
    ending: "deferred_payment",
    oldInvoice: { number: "T1-000409", source: "printed", paid: false, correctives: [] },
  }),
  row("cancelled", {
    ending: "cancelled",
    orderNumber: null,
    label: "Bar tab",
    tables: [],
    counter: true,
    total: "0.00",
  }),
  row("two", {
    invoices: [{ number: "S2-000019", correctives: [] }],
    oldInvoice: { number: "T1-000410", source: "returned", paid: true, correctives: [] },
    twoInvoices: { vatOld: "5.55" },
  }),
  row("bare", { orderNumber: null, label: null, tables: [], counter: false }),
];

function stubApi(fields: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listCopiedBills: vi.fn().mockResolvedValue({ rows: ROWS, timeZone: "Europe/Madrid" }),
    downloadCopiedBills: vi.fn(),
    ...fields,
  } as unknown as DashboardApi;
}

async function mount(api: DashboardApi, canExport = false) {
  const { el } = await mountWidget<CopiedBillsList>("dashboard-copied-bills-list", {
    api,
    canExport,
  });
  await vi.waitFor(() => expect(table(el).loading).toBe(false));
  await table(el).updateComplete;
  return el;
}
const table = (el: CopiedBillsList) => el.shadowRoot!.querySelector("wt-data-table")!;
const rowOf = (el: CopiedBillsList, key: string) =>
  table(el).shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!;
/** Each cell after Opened, its lines joined with " | ". */
function cells(el: CopiedBillsList, key: string): string[] {
  return [...rowOf(el, key).querySelectorAll("td, th")].slice(1).map((cell) =>
    (cell as HTMLElement).innerText
      .replace(/[\u00a0\u202f]/g, " ")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join(" | "),
  );
}
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const at = (text: string) => expect.stringMatching(new RegExp(`^${escape(text)}.*21:14$`));

/** Each bill's cells after Opened, worded from the language's own catalogue. */
function expectedCells(c: Record<StringKey, string>, money: { full: string; zero: string }) {
  const no41 = c["orders.order_number"].replace("{number}", "41");
  const switched = c["copied_bills.marked_by.emergency_switch"];
  const paidOnOld = c["copied_bills.ending.paid_on_old_box"];
  const typed = c["copied_bills.old.typed"];
  return {
    asking: [
      switched,
      no41,
      "7",
      money.full,
      c["copied_bills.ending.not_answered"],
      "",
      c["copied_bills.old.none"],
    ],
    sold: [
      c["copied_bills.marked_by.restore"],
      no41,
      "7",
      money.full,
      at(`${c["copied_bills.ending.sold_on_old_box"]} | `),
      "",
      `T1-000412 | ${c["copied_bills.old.printed_paid"]}`,
    ],
    typed: [
      switched,
      no41,
      "7",
      money.full,
      at(`${paidOnOld} | Marta, `),
      "",
      `T1-000415 | ${typed}`,
    ],
    unknown: [
      switched,
      no41,
      "7",
      money.full,
      at(`${paidOnOld} | Marta, `),
      "",
      `${c["copied_bills.old.not_known"]} | ${typed}`,
    ],
    normal: [
      switched,
      no41,
      "7",
      money.full,
      at(
        `${c["orders.status.paid"]} | ${c["copied_bills.normal_answer"].replace("{answer}", "Luis, ")}`,
      ),
      "S2-000022 | R2-000001",
      `T1-000411 | ${c["copied_bills.old.returned_unpaid"]} | R1-3`,
    ],
    deferred: [
      switched,
      no41,
      "7",
      money.full,
      c["orders.status.deferred_payment"],
      "",
      `T1-000409 | ${c["copied_bills.old.printed_unpaid"]}`,
    ],
    cancelled: [
      switched,
      "Bar tab",
      c["orders.counter"],
      money.zero,
      c["orders.status.cancelled"],
      "",
      c["copied_bills.old.none"],
    ],
    bare: [switched, "", "", money.full, c["orders.status.paid"], "", c["copied_bills.old.none"]],
  };
}

it.each([
  [
    "en-GB",
    expectedCells(en, { full: "€48.50", zero: "€0.00" }),
    "Time zone: Central European Time",
  ],
  [
    "es-ES",
    expectedCells(es, { full: "48,50 €", zero: "0,00 €" }),
    `${es["venue_details.timeZone"]}: ${formatVenueZone("Europe/Madrid", "es-ES")}`,
  ],
] as const)(
  "shows each ending, how each was marked and each old invoice (%s)",
  async (language, expected, zone) => {
    setLocale(language);
    const el = await mount(stubApi());
    for (const [key, want] of Object.entries(expected)) expect(cells(el, key)).toEqual(want);
    expect(el.shadowRoot!.textContent).toContain(zone);
  },
);

it("wraps the ending and answer at the same width in How it ended", async () => {
  setLocale("gl-ES");
  const el = await mount(
    stubApi({
      listCopiedBills: vi.fn().mockResolvedValue({
        rows: [
          ROWS[1]!,
          row("long", {
            tables: ["Garden terrace by the fountain"],
            answer: { ...marta, kind: "normal", by: "Alexandra Garcia Fernandez Rodriguez" },
          }),
        ],
        timeZone: "Europe/Madrid",
      }),
    }),
  );
  const mark = rowOf(el, "long").querySelector<HTMLElement>('[part~="mark"]')!;
  const ending = rowOf(el, "sold").querySelector<HTMLElement>('[part~="value"]')!;
  for (const width of ["800px", "390px"]) {
    el.style.width = width;
    mark.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" });
    const bounds = table(el).getBoundingClientRect();
    for (const line of [ending, mark]) {
      expect(line.clientWidth).toBe(176);
      expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth + 1);
      expect(line.getBoundingClientRect().left).toBeGreaterThanOrEqual(bounds.left);
      expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
    }
  }
});

it("marks a bill with two invoices and the old box's VAT, and not one the old box was not paid for", async () => {
  setLocale("en-GB");
  localStorage.setItem("waitron.copied-bills.table:columns", JSON.stringify({ oldInvoice: false }));
  const el = await mount(stubApi());
  expect(cells(el, "two").slice(-2)).toEqual([
    "S2-000019",
    "T1-000410 | Received, paid | Two invoices | VAT on the old box's invoice: €5.55",
  ]);
  const lozenge = rowOf(el, "two").querySelector("wt-lozenge")!;
  expect(lozenge.getAttribute("tone")).toBe("warning");
  expect(rowOf(el, "normal").querySelector("wt-lozenge")).toBeNull();
});

it("offers Download only with report.export", async () => {
  setLocale("en-GB");
  const without = await mount(stubApi());
  expect(without.shadowRoot!.querySelector("[data-test=download]")).toBeNull();
  const withExport = await mount(stubApi(), true);
  const download = withExport.shadowRoot!.querySelector("[data-test=download]")!;
  expect(download.textContent!.trim()).toBe("Download spreadsheet");
  expect(download.getBoundingClientRect().left).toBe(
    download.previousElementSibling!.getBoundingClientRect().right + 8,
  );
});

it("downloads the spreadsheet, shows it is working, and says what failed when it cannot", async () => {
  setLocale("en-GB");
  const file = new Blob(["xlsx"]);
  let answer!: (value: unknown) => void;
  const api = stubApi({
    downloadCopiedBills: vi
      .fn()
      .mockRejectedValueOnce({ code: "report.failed" })
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce({ blob: file, fileName: null }),
  });
  const el = await mount(api, true);
  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:bills");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  const alert = () => el.shadowRoot!.querySelector("[role=alert]");
  const button = el.shadowRoot!.querySelector<WtButton>("[data-test=download]")!;
  pressOnBox(button);
  expect(api.downloadCopiedBills).not.toHaveBeenCalled();
  await userEvent.click(button);
  await vi.waitFor(() => expect(alert()?.textContent?.trim()).toBe(codeMessage("report.failed")));
  expect(button.parentElement!.previousElementSibling).toBe(alert());
  expect(alert()!.classList.contains("form-message")).toBe(true);
  expect(button.loading).toBe(false);
  await userEvent.click(button);
  await vi.waitFor(() => expect(button.loading).toBe(true));
  await userEvent.click(button, { force: true });
  expect(api.downloadCopiedBills).toHaveBeenCalledTimes(2);
  answer({ blob: file, fileName: "copied-bills-2026-12-05.xlsx" });
  await vi.waitFor(() => expect(names).toEqual(["copied-bills-2026-12-05.xlsx"]));
  await vi.waitFor(() => expect(button.loading).toBe(false));
  expect(alert()).toBeNull();
  await userEvent.click(button);
  await vi.waitFor(() =>
    expect(names).toEqual(["copied-bills-2026-12-05.xlsx", "copied-bills.xlsx"]),
  );
  expect(createObjectURL).toHaveBeenCalledWith(file);
  expect(api.downloadCopiedBills).toHaveBeenCalledTimes(3);
});

it("keeps the bills on screen when Refresh fails, and says what failed", async () => {
  setLocale("en-GB");
  const api = stubApi({
    listCopiedBills: vi
      .fn()
      .mockResolvedValueOnce({ rows: ROWS, timeZone: "Europe/Madrid" })
      .mockRejectedValueOnce({ code: "report.failed" }),
  });
  const el = await mount(api);
  const refresh = [...el.shadowRoot!.querySelectorAll("wt-button")].find(
    (button) => button.textContent!.trim() === "Refresh bills",
  )!;
  await userEvent.click(refresh);
  const root = table(el).shadowRoot!;
  await vi.waitFor(() =>
    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      en["copied_bills.load_failed"],
    ),
  );
  expect(api.listCopiedBills).toHaveBeenCalledTimes(2);
  expect(root.querySelectorAll("tbody tr")).toHaveLength(ROWS.length);
  expect(cells(el, "asking")[0]).toBe("Emergency switch");
});

it("tells the page when it cannot reach the box, drawing no table of its own, and when it can again", async () => {
  setLocale("en-GB");
  let refuse!: (error: unknown) => void;
  const listCopiedBills = vi
    .fn()
    .mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)))
    .mockResolvedValue({ rows: [ROWS[0]], timeZone: "Europe/Madrid" });
  const told: boolean[] = [];
  const { el } = await mountWidget<CopiedBillsList>("dashboard-copied-bills-list", {
    api: stubApi({ listCopiedBills }),
    onConnectionFailure: (failed: boolean) => told.push(failed),
  });
  expect(el.hasRows).toBe(false);
  refuse({ code: "connection.timed_out" });
  await vi.waitFor(() => expect(told.at(-1)).toBe(true));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull();
  await el.retryConnectionRead();
  expect(told.at(-1)).toBe(false);
  expect(el.hasRows).toBe(true);
  await el.updateComplete;
  await table(el).updateComplete;
  expect(rowOf(el, "asking")).not.toBeNull();
  expect(listCopiedBills).toHaveBeenCalledTimes(2);
  expect(table(el).shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});

it("a failed read is retried from the table", async () => {
  setLocale("en-GB");
  const api = stubApi({
    listCopiedBills: vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.timed_out" })
      .mockResolvedValue({ rows: [ROWS[0]], timeZone: "Europe/Madrid" }),
  });
  const el = await mount(api);
  const root = table(el).shadowRoot!;
  expect(root.querySelector('[data-stage="unreachable"] [role="alert"]')?.textContent?.trim()).toBe(
    "Can't reach the box.",
  );
  await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(rowOf(el, "asking")).not.toBeNull());
  expect(api.listCopiedBills).toHaveBeenCalledTimes(2);
  expect(root.querySelector('[role="alert"]')).toBeNull();
});

it("moves keyboard focus from the table's Try again to the page heading once the list loads", async () => {
  const api = stubApi({
    listCopiedBills: vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue({ rows: [ROWS[0]], timeZone: "Europe/Madrid" }),
  });
  const el = await mount(api);
  const heading = el.parentNode!.insertBefore(document.createElement("h1"), el);
  table(el).shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(rowOf(el, "asking")).not.toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(heading));
});

it("leaves a box it cannot reach to the page's panel, not a failure of its own", async () => {
  setLocale("en-GB");
  const listCopiedBills = vi.fn().mockRejectedValue({ code: "connection.failed" });
  const { el } = await mountWidget<CopiedBillsList>("dashboard-copied-bills-list", {
    api: stubApi({ listCopiedBills }),
    onConnectionFailure: () => {},
  });
  await vi.waitFor(() => expect(listCopiedBills).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull());
  await el.retryConnectionRead();
  expect(listCopiedBills).toHaveBeenCalledTimes(2);
  listCopiedBills.mockRejectedValue({ code: "report.failed" });
  await el.retryConnectionRead();
  expect(listCopiedBills).toHaveBeenCalledTimes(3);
  await el.updateComplete;
  await table(el).updateComplete;
  expect(table(el).readError?.message).toBe(en["copied_bills.load_failed"]);
  expect(table(el).shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
  expect(el.retryConnectionRead()).toBeUndefined();
  expect(listCopiedBills).toHaveBeenCalledTimes(3);
});

it("draws no table while the page's panel stands for its failed read, and brings it back with its rows", async () => {
  setLocale("en-GB");
  const listCopiedBills = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue({ rows: [ROWS[0]], timeZone: "Europe/Madrid" });
  const { el } = await mountWidget<CopiedBillsList>("dashboard-copied-bills-list", {
    api: stubApi({ listCopiedBills }),
    onConnectionFailure: () => {},
  });
  await vi.waitFor(() => expect(listCopiedBills).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull());
  expect(el.shadowRoot!.querySelector("h2")?.textContent).toBe(en["copied_bills.title"]);
  await el.retryConnectionRead();
  await el.updateComplete;
  expect(rowOf(el, "asking")).not.toBeNull();
});

it("shows its loading state through the page's retry when it has no rows", async () => {
  setLocale("en-GB");
  let answer!: (value: unknown) => void;
  const listCopiedBills = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const { el } = await mountWidget<CopiedBillsList>("dashboard-copied-bills-list", {
    api: stubApi({ listCopiedBills }),
    onConnectionFailure: () => {},
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-data-table")).toBeNull());
  const read = el.retryConnectionRead();
  await el.updateComplete;
  await table(el).updateComplete;
  expect(table(el).loading).toBe(true);
  await vi.waitFor(() =>
    expect(table(el).shadowRoot!.querySelector(".read-list-shapes")).not.toBeNull(),
  );
  answer({ rows: [ROWS[0]], timeZone: "Europe/Madrid" });
  await read;
  await el.updateComplete;
  expect(rowOf(el, "asking")).not.toBeNull();
});

it("shows both payment figures without copied bills, keeping Invoice pinned", async () => {
  setLocale("en-GB");
  const el = await mount(
    stubApi({
      listCopiedBills: vi.fn().mockResolvedValue({
        rows: [],
        timeZone: "Europe/Madrid",
        differences: [
          {
            invoice: "A/1042",
            sourceName: "Office box",
            destinationName: "Bar box",
            oldBox: [{ method: "cash", amount: 2000, tip: 200, at: AT, outcome: null }],
            newBox: [
              { method: "card", amount: 500, tip: 0, at: AT, outcome: "failed" },
              { method: "outside_waitron", amount: 300, tip: 0, at: AT, outcome: "completed" },
            ],
          },
        ],
      }),
    }),
  );
  const comparison = el.shadowRoot!.querySelectorAll("wt-data-table")[1];
  expect(comparison).toBeDefined();
  expect(comparison!.getAttribute("aria-label")).toBe("Payment differences");
  await comparison!.updateComplete;
  expect(comparison!.columns[0]?.pinned).toBe("start");
  const cells = [...comparison!.shadowRoot!.querySelectorAll("tbody td, tbody th")].map((cell) =>
    cell.textContent!.trim(),
  );
  expect(cells).toEqual([
    "A/1042",
    expect.stringContaining("Office box · Cash €20.00 · Tip €2.00"),
    expect.stringMatching(
      /Bar box · Card · Refund €5\.00 · Refund failed.*Bar box · Outside Waitron · Refund €3\.00/s,
    ),
  ]);

  expect.soft(el.shadowRoot!.querySelector("h3")?.textContent).toBe("Payment differences");
  const told = vi.fn();
  el.onConnectionFailure = told;
  vi.mocked(el.api.listCopiedBills).mockRejectedValueOnce({ code: "connection.timed_out" });
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() => expect(told).toHaveBeenLastCalledWith(true));
  await el.updateComplete;
  expect(el.hasRows).toBe(true);
  expect(el.shadowRoot!.querySelectorAll("wt-data-table")).toHaveLength(1);
  expect(table(el).getAttribute("aria-label")).toBe("Payment differences");
});
