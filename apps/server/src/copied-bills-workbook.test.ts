import { expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import type { CopiedBillRow } from "./copied-bills-report.js";
import { renderCopiedBillsWorkbook } from "./copied-bills-workbook.js";
import { row, worksheetRows, worksheetText } from "./testing/xlsx-rows.js";

const base: CopiedBillRow = {
  billId: "b",
  openedAt: "2026-11-30T20:03:00.000Z",
  markedBy: "emergency_switch",
  orderNumber: 12,
  label: null,
  tables: ["T4"],
  counter: false,
  total: decimal("53.00"),
  ending: "not_answered",
  answer: null,
  invoices: [],
  oldInvoice: null,
  twoInvoices: null,
};
const at = "2026-11-30T21:15:00.000Z";

/** One row per ending of Decision 3 and per old-invoice wording of Decision 4. */
const cases: CopiedBillRow[] = [
  base,
  {
    ...base,
    ending: "sold_on_old_box",
    answer: { kind: "sold_on_old_box", by: null, at, typedNumber: null },
    oldInvoice: { number: "OLD-1", source: "returned", paid: true },
  },
  {
    ...base,
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", at, typedNumber: "T1-415" },
    oldInvoice: { number: "T1-415", source: "typed", paid: null },
  },
  {
    ...base,
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", at, typedNumber: null },
    oldInvoice: { number: null, source: "typed", paid: null },
  },
  {
    ...base,
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", at, typedNumber: null },
    oldInvoice: { number: "R-7", source: "printed", paid: false },
  },
  {
    ...base,
    ending: "paid",
    label: "Garden party",
    orderNumber: null,
    tables: [],
    counter: true,
    answer: { kind: "normal", by: "Anna", at, typedNumber: null },
    invoices: [
      { number: "A-1", correctives: ["R-1", "R-2"] },
      { number: "A-2", correctives: [] },
    ],
    oldInvoice: { number: "OLD-2", source: "returned", paid: false },
  },
  { ...base, ending: "cancelled", oldInvoice: { number: "R-8", source: "printed", paid: true } },
];

const sheet = async (rows: readonly CopiedBillRow[], language: "en" | "es", timeZone = "UTC") =>
  worksheetText(await renderCopiedBillsWorkbook(rows, language, timeZone));

it("writes each ending and the old invoice in English", async () => {
  const xml = await sheet(cases, "en");
  const rows = worksheetRows(xml);
  expect(rows[0]).toEqual([
    "Opened",
    "Marked by",
    "Bill",
    "Table or counter",
    "Total",
    "How it ended",
    "Answered by",
    "Answered at",
    "Invoice",
    "Corrections",
    "Old box&apos;s invoice",
    "Old box&apos;s invoice status",
    "Number typed by staff",
    "Two invoices",
    "VAT on the old box&apos;s invoice",
  ]);
  expect(rows.slice(1)).toEqual([
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "No. 12",
      "T4",
      "53.00",
      "Not answered yet",
      "",
      "",
      "",
      "",
      "None",
    ],
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "No. 12",
      "T4",
      "53.00",
      "Closed by itself: paid on the old box",
      "",
      "2026-11-30 21:15",
      "",
      "",
      "OLD-1",
      "received, paid",
    ],
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "No. 12",
      "T4",
      "53.00",
      "Closed as paid on the old box",
      "Anna",
      "2026-11-30 21:15",
      "",
      "",
      "T1-415",
      "typed by staff, not among the returned invoices",
      "T1-415",
    ],
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "No. 12",
      "T4",
      "53.00",
      "Closed as paid on the old box",
      "Anna",
      "2026-11-30 21:15",
      "",
      "",
      "Not known",
      "typed by staff, not among the returned invoices",
    ],
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "No. 12",
      "T4",
      "53.00",
      "Closed as paid on the old box",
      "Anna",
      "2026-11-30 21:15",
      "",
      "",
      "R-7",
      "printed on the old box, no payment",
    ],
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "Garden party",
      "Counter",
      "53.00",
      "Paid",
      "Anna",
      "2026-11-30 21:15",
      "A-1, A-2",
      "R-1, R-2",
      "OLD-2",
      "received, no payment",
    ],
    [
      "2026-11-30 20:03",
      "Emergency switch",
      "No. 12",
      "T4",
      "53.00",
      "Cancelled",
      "",
      "",
      "",
      "",
      "R-8",
      "printed on the old box, paid",
    ],
  ]);
});

it("writes them in Spanish", async () => {
  const rows = worksheetRows(
    await sheet([{ ...cases[1]!, markedBy: "restore" }, cases[5]!, cases[3]!], "es"),
  );
  expect(rows[0]!.slice(0, 6)).toEqual([
    "Apertura",
    "Marcada por",
    "Cuenta",
    "Mesa o mostrador",
    "Total",
    "Cómo terminó",
  ]);
  expect(rows[1]!.slice(1, 12)).toEqual([
    "Restauración",
    "N.º 12",
    "T4",
    "53.00",
    "Cerrada sola: pagada en el servidor anterior",
    "",
    "2026-11-30 21:15",
    "",
    "",
    "OLD-1",
    "recibida, cobrada",
  ]);
  expect([rows[2]![3], rows[2]![5], rows[2]![11]]).toEqual([
    "Mostrador",
    "Pagada",
    "recibida, sin cobro",
  ]);
  expect(rows[3]!.slice(10, 12)).toEqual([
    "No se sabe",
    "escrita por el personal, no está entre las facturas devueltas",
  ]);
});

it("amounts are number cells", async () => {
  const xml = await sheet([{ ...base, total: decimal("1234.5") }], "en");
  expect(xml).toMatch(/<c r="E2" t="n"[^>]*><v>1234.50<\/v><\/c>/);
});

it("a bill with two invoices names the old box's VAT", async () => {
  const xml = await sheet(
    [
      {
        ...cases[5]!,
        oldInvoice: { number: "OLD-2", source: "returned", paid: true },
        twoInvoices: { vatOld: decimal("5.55") },
      },
    ],
    "en",
  );
  expect(row(xml, 2).slice(13)).toEqual(["Two invoices", "5.55"]);
  expect(xml).toMatch(/<c r="O2" t="n"/);
});

it("times are in the venue's time zone", async () => {
  const rows = worksheetRows(
    await sheet([{ ...cases[2]!, openedAt: "2026-11-30T20:03:00Z" }], "en", "Europe/Madrid"),
  );
  expect([rows[1]![0], rows[1]![7]]).toEqual(["2026-11-30 21:03", "2026-11-30 22:15"]);
});
