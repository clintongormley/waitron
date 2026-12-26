import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import type { CopiedBillRow } from "./copied-bills-report.js";
import { renderCopiedBillsWorkbook } from "./copied-bills-workbook.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
import { COPIED_BILLS_REPORT_WORDS } from "./i18n/copied-bills-report.js";
import { row, sheetNamed, worksheetRows, worksheetText } from "./testing/xlsx-rows.js";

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

/** One row per ending and per old-invoice wording. */
const cases: CopiedBillRow[] = [
  base,
  {
    ...base,
    ending: "sold_on_old_box",
    answer: { kind: "sold_on_old_box", by: null, at, typedNumber: null },
    oldInvoice: { number: "OLD-1", source: "returned", paid: true, correctives: [] },
  },
  {
    ...base,
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", at, typedNumber: "T1-415" },
    oldInvoice: { number: "T1-415", source: "typed", paid: null, correctives: [] },
  },
  {
    ...base,
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", at, typedNumber: null },
    oldInvoice: { number: null, source: "typed", paid: null, correctives: [] },
  },
  {
    ...base,
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", at, typedNumber: null },
    oldInvoice: { number: "R-7", source: "printed", paid: false, correctives: [] },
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
      { number: "A-1", correctives: ["R-1", "R-3"] },
      { number: "A-2", correctives: ["R-2"] },
    ],
    oldInvoice: { number: "OLD-2", source: "returned", paid: false, correctives: ["R-4"] },
  },
  {
    ...base,
    ending: "cancelled",
    oldInvoice: { number: "R-8", source: "printed", paid: true, correctives: [] },
  },
];

const sheet = async (
  rows: readonly CopiedBillRow[],
  language: keyof typeof COPIED_BILLS_REPORT_WORDS,
  timeZone = "UTC",
) => worksheetText(await renderCopiedBillsWorkbook(rows, language, timeZone));

it("writes each ending and the old invoice in English", async () => {
  const xml = await sheet(cases, "en");
  const rows = worksheetRows(xml);
  expect(rows[0]).toEqual([
    "Opened",
    "Marked by",
    "Bill",
    "Table or counter",
    "Total (EUR)",
    "How it ended",
    "Answered by",
    "Answered at",
    "Invoice",
    "Correctives",
    "Old box&apos;s invoice",
    "Old box&apos;s invoice status",
    "Number typed by staff",
    "Two invoices",
    "VAT on the old box&apos;s invoice (EUR)",
  ]);
  expect(rows[1]).toEqual([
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
  ]);
  // How it ended, Answered by, Answered at, Invoice, Corrections, Old box's invoice and its status,
  // Number typed by staff.
  const told = rows.slice(2).map((cells) => cells.slice(5, 13).join(" | "));
  expect(told).toEqual([
    "Closed by itself: paid on the old box |  | 2026-11-30 21:15 |  |  | OLD-1 | Received, paid",
    "Closed as paid on the old box | Anna | 2026-11-30 21:15 |  |  | T1-415 | From staff&apos;s answer; no returned invoice is linked to this bill | T1-415",
    "Closed as paid on the old box | Anna | 2026-11-30 21:15 |  |  | Not known | From staff&apos;s answer; no returned invoice is linked to this bill",
    "Closed as paid on the old box | Anna | 2026-11-30 21:15 |  |  | R-7 | Printed on the old box, no payment",
    "Paid | Anna | 2026-11-30 21:15 | A-1, A-2 | R-1 (A-1), R-3 (A-1), R-2 (A-2), R-4 (OLD-2) | OLD-2 | Received, no payment",
    "Cancelled |  |  |  |  | R-8 | Printed on the old box, paid",
  ]);
  expect(rows[6]!.slice(2, 4)).toEqual(["Garden party", "Counter"]);
});

it("writes them in Spanish", async () => {
  const es = COPIED_BILLS_REPORT_WORDS.es;
  const rows = worksheetRows(
    await sheet([{ ...cases[1]!, markedBy: "restore" }, cases[5]!, cases[3]!], "es"),
  );
  expect(rows[0]).toEqual([...es.columns]);
  expect(rows[1]!.slice(1, 12)).toEqual([
    es.markedBy.restore,
    es.orderNumber(12),
    "T4",
    "53.00",
    es.endings.sold_on_old_box,
    "",
    "2026-11-30 21:15",
    "",
    "",
    "OLD-1",
    es.oldInvoice.returned.paid,
  ]);
  expect([rows[2]![3], rows[2]![5], rows[2]![11]]).toEqual([
    es.counter,
    es.endings.paid,
    es.oldInvoice.returned.unpaid,
  ]);
  expect(rows[3]!.slice(10, 12)).toEqual([es.oldInvoice.notKnown, es.oldInvoice.typed]);
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)("writes them in %s", async (language) => {
  const words = COPIED_BILLS_REPORT_WORDS[language];
  const rows = worksheetRows(
    await sheet([{ ...cases[1]!, markedBy: "restore" }, cases[5]!, cases[3]!, cases[4]!], language),
  );
  expect(rows[0]).toEqual([...words.columns]);
  expect(rows[0]![13]).toBe(words.twoInvoices);
  expect(rows[1]!.slice(1, 12)).toEqual([
    words.markedBy.restore,
    words.orderNumber(12),
    "T4",
    "53.00",
    words.endings.sold_on_old_box,
    "",
    "2026-11-30 21:15",
    "",
    "",
    "OLD-1",
    words.oldInvoice.returned.paid,
  ]);
  expect([rows[2]![3], rows[2]![5], rows[2]![11]]).toEqual([
    words.counter,
    words.endings.paid,
    words.oldInvoice.returned.unpaid,
  ]);
  expect(rows[3]!.slice(10, 12)).toEqual([words.oldInvoice.notKnown, words.oldInvoice.typed]);
  expect(rows[4]![11]).toBe(words.oldInvoice.printed.unpaid);
  const ending = language === "gl-ES" ? "sold_on_old_box" : "paid";
  expect(words.endings[ending]).not.toBe(COPIED_BILLS_REPORT_WORDS.es.endings[ending]);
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
        oldInvoice: { number: "OLD-2", source: "returned", paid: true, correctives: [] },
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

it("aligns both refund outcomes under the right box when a payment takes extra columns", async () => {
  const payment = {
    method: "card",
    amount: 1234,
    tip: 0,
    outcome: null,
    at: "2026-07-20T17:21:02.000Z",
  };
  const refund = { ...payment, amount: 500, outcome: "completed" as const };
  const difference = {
    invoice: "A/1",
    sourceName: "Office",
    destinationName: "Bar",
    oldBox: [refund],
    newBox: [{ ...refund, outcome: "failed" as const }],
  };
  const bytes = await renderCopiedBillsWorkbook([], "en", "Europe/Madrid", [
    difference,
    { ...difference, invoice: "A/2", oldBox: [payment, refund] },
  ]);
  const xml = sheetNamed(unzipSync(bytes), "Payment differences")!;
  const [heading, first, second] = worksheetRows(xml);
  const start = heading!.indexOf("New box");
  expect(first![5]).toBe("Refund completed");
  expect(first![start]).toBe("Bar");
  expect(second![start]).toBe("Bar");
  expect(first![start + 4]).toBe("Refund failed");
  expect(xml).toContain("<v>5.00</v>");
});

it.each(["en", "es", "ca-ES", "gl-ES"] as const)(
  "names a refund outside Waitron among the differences in %s",
  async (language) => {
    const name = DAILY_REPORT_EMAIL_WORDS[language].methods.outside_waitron;
    expect(name === "Outside Waitron").toBe(language === "en");
    const back = {
      method: "outside_waitron" as const,
      amount: 800,
      tip: 0,
      outcome: "completed" as const,
      at: "2026-07-20T17:21:02.000Z",
    };
    const bytes = await renderCopiedBillsWorkbook([], language, "Europe/Madrid", [
      { invoice: "A/1", sourceName: "Office", destinationName: "Bar", oldBox: [back], newBox: [] },
    ]);
    const [, row] = worksheetRows(
      sheetNamed(unzipSync(bytes), COPIED_BILLS_REPORT_WORDS[language].difference[0])!,
    );
    expect(row).toContain(name);
  },
);
