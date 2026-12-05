import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { CopiedBillRow } from "../api/reporting-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { CopiedBillsList } from "./copied-bills-list.js";
import "./copied-bills-list.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
  vi.restoreAllMocks();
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
const at = (text: string) => expect.stringMatching(new RegExp(`^${text}.*21:14$`));

it.each([
  [
    "en-GB",
    {
      asking: ["Emergency switch", "No. 41", "7", "€48.50", "Not answered yet", "", "None"],
      sold: [
        "Restore",
        "No. 41",
        "7",
        "€48.50",
        at("Closed by itself: paid on the old box \\| "),
        "",
        "T1-000412 | Printed on the old box, paid",
      ],
      typed: [
        "Emergency switch",
        "No. 41",
        "7",
        "€48.50",
        at("Closed as paid on the old box \\| Marta, "),
        "",
        "T1-000415 | From staff's answer; no returned invoice is linked to this bill",
      ],
      unknown: [
        "Emergency switch",
        "No. 41",
        "7",
        "€48.50",
        at("Closed as paid on the old box \\| Marta, "),
        "",
        "Not known | From staff's answer; no returned invoice is linked to this bill",
      ],
      normal: [
        "Emergency switch",
        "No. 41",
        "7",
        "€48.50",
        at("Paid \\| Treated as a normal bill: Luis, "),
        "S2-000022 | R2-000001",
        "T1-000411 | Received, no payment | R1-3",
      ],
      deferred: [
        "Emergency switch",
        "No. 41",
        "7",
        "€48.50",
        "Deferred payment",
        "",
        "T1-000409 | Printed on the old box, no payment",
      ],
      cancelled: ["Emergency switch", "Bar tab", "Counter", "€0.00", "Cancelled", "", "None"],
    },
  ],
  [
    "es-ES",
    {
      asking: ["Traspaso de emergencia", "N.º 41", "7", "48,50 €", "Sin responder", "", "Ninguna"],
      sold: [
        "Restauración",
        "N.º 41",
        "7",
        "48,50 €",
        at("Cerrada por sí sola: pagada en el servidor anterior \\| "),
        "",
        "T1-000412 | Impresa en el servidor anterior, cobrada",
      ],
      typed: [
        "Traspaso de emergencia",
        "N.º 41",
        "7",
        "48,50 €",
        at("Cerrada como pagada en el servidor anterior \\| Marta, "),
        "",
        "T1-000415 | Según la respuesta del personal; ninguna factura devuelta está vinculada a esta cuenta",
      ],
      unknown: [
        "Traspaso de emergencia",
        "N.º 41",
        "7",
        "48,50 €",
        at("Cerrada como pagada en el servidor anterior \\| Marta, "),
        "",
        "No se sabe | Según la respuesta del personal; ninguna factura devuelta está vinculada a esta cuenta",
      ],
      normal: [
        "Traspaso de emergencia",
        "N.º 41",
        "7",
        "48,50 €",
        at("Pagada \\| Tratada como cuenta normal: Luis, "),
        "S2-000022 | R2-000001",
        "T1-000411 | Recibida, sin cobro | R1-3",
      ],
      deferred: [
        "Traspaso de emergencia",
        "N.º 41",
        "7",
        "48,50 €",
        "Pago aplazado",
        "",
        "T1-000409 | Impresa en el servidor anterior, sin cobro",
      ],
      cancelled: [
        "Traspaso de emergencia",
        "Bar tab",
        "Mostrador",
        "0,00 €",
        "Cancelada",
        "",
        "Ninguna",
      ],
    },
  ],
] as const)(
  "shows each ending, how each was marked and each old invoice (%s)",
  async (language, expected) => {
    setLocale(language);
    const el = await mount(stubApi());
    for (const [key, want] of Object.entries(expected)) expect(cells(el, key)).toEqual(want);
    expect(el.shadowRoot!.textContent).toContain("Europe/Madrid");
  },
);

it("marks a bill with two invoices and the old box's VAT, and not one the old box was not paid for", async () => {
  setLocale("en-GB");
  const el = await mount(stubApi());
  expect(cells(el, "two").slice(-2)).toEqual([
    "S2-000019",
    "T1-000410 | Received, paid | Two invoices | VAT on the old box's invoice: €5.55",
  ]);
  expect(rowOf(el, "two").querySelector("wt-lozenge")!.getAttribute("tone")).toBe("warning");
  for (const cell of rowOf(el, "two").querySelectorAll("td, th"))
    expect(cell.getAttribute("part")).toContain("two-invoices");
  expect(rowOf(el, "normal").querySelector("wt-lozenge")).toBeNull();
  for (const cell of rowOf(el, "normal").querySelectorAll("td, th"))
    expect(cell.getAttribute("part") ?? "").not.toContain("two-invoices");
});

it("offers Download only with report.export", async () => {
  setLocale("en-GB");
  const without = await mount(stubApi());
  expect(without.shadowRoot!.querySelector("[data-test=download]")).toBeNull();
  const withExport = await mount(stubApi(), true);
  expect(withExport.shadowRoot!.querySelector("[data-test=download]")!.textContent!.trim()).toBe(
    "Download spreadsheet",
  );
});

it("downloads the spreadsheet, and says what failed when it cannot", async () => {
  setLocale("en-GB");
  const file = new Blob(["xlsx"]);
  const api = stubApi({
    downloadCopiedBills: vi
      .fn()
      .mockRejectedValueOnce({ code: "report.failed" })
      .mockResolvedValueOnce({ blob: file, fileName: "copied-bills-2026-12-05.xlsx" }),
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
  const button = el.shadowRoot!.querySelector<HTMLElement>("[data-test=download]")!;
  await userEvent.click(button);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
      codeMessage("report.failed"),
    ),
  );
  await userEvent.click(button);
  await vi.waitFor(() => expect(names).toEqual(["copied-bills-2026-12-05.xlsx"]));
  expect(createObjectURL).toHaveBeenCalledWith(file);
  expect(api.downloadCopiedBills).toHaveBeenCalledTimes(2);
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it("a failed read is retried from the table", async () => {
  setLocale("en-GB");
  const api = stubApi({
    listCopiedBills: vi
      .fn()
      .mockRejectedValueOnce({ code: "report.failed" })
      .mockResolvedValue({ rows: [ROWS[0]], timeZone: "Europe/Madrid" }),
  });
  const el = await mount(api);
  const root = table(el).shadowRoot!;
  expect(root.querySelector('[role="alert"]')?.textContent).toContain(codeMessage("report.failed"));
  await userEvent.click(root.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(rowOf(el, "asking")).not.toBeNull());
  expect(api.listCopiedBills).toHaveBeenCalledTimes(2);
  expect(root.querySelector('[role="alert"]')).toBeNull();
});
