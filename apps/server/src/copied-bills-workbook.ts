import { calendarDateKey, formatClockTime } from "@waitron/shared";
import type { CopiedBillRow } from "./copied-bills-report.js";
import { COPIED_BILLS_REPORT_WORDS } from "./i18n/copied-bills-report.js";
import type { OutputLanguage } from "./i18n/output-language.js";
import { numeric, renderWorkbook, type Cell } from "./xlsx-workbook.js";

type Words = (typeof COPIED_BILLS_REPORT_WORDS)[OutputLanguage];

const minute = (at: string, timeZone: string) =>
  `${calendarDateKey(at, timeZone)} ${formatClockTime(at, timeZone)}`;

const text = (value: string | null | undefined): Cell =>
  value === null || value === undefined || value === "" ? undefined : value;

function oldInvoiceCells(old: CopiedBillRow["oldInvoice"], words: Words): [Cell, Cell] {
  if (old === null) return [words.oldInvoice.none, undefined];
  if (old.source === "typed")
    return [old.number ?? words.oldInvoice.notKnown, words.oldInvoice.typed];
  return [old.number!, words.oldInvoice[old.source][old.paid ? "paid" : "unpaid"]];
}

/** One sheet, one row per bill in the order given; times as text in `timeZone`. */
export async function renderCopiedBillsWorkbook(
  rows: readonly CopiedBillRow[],
  language: OutputLanguage,
  timeZone: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const words = COPIED_BILLS_REPORT_WORDS[language];
  const body = rows.map((bill): Cell[] => {
    // A bill still asking shows no answer, whatever it was answered before.
    const answer = bill.ending === "not_answered" ? null : bill.answer;
    return [
      minute(bill.openedAt, timeZone),
      words.markedBy[bill.markedBy],
      bill.orderNumber === null ? text(bill.label) : words.orderNumber(bill.orderNumber),
      text(bill.tables.join(", ")) ?? (bill.counter ? words.counter : undefined),
      numeric(bill.total),
      words.endings[bill.ending],
      text(answer?.by),
      answer === null ? undefined : minute(answer.at, timeZone),
      text(bill.invoices.map(({ number }) => number).join(", ")),
      text(
        [...bill.invoices, ...(bill.oldInvoice === null ? [] : [bill.oldInvoice])]
          .flatMap(({ number, correctives }) => correctives.map((each) => `${each} (${number})`))
          .join(", "),
      ),
      ...oldInvoiceCells(bill.oldInvoice, words),
      text(bill.answer?.typedNumber),
      bill.twoInvoices === null ? undefined : words.twoInvoices,
      bill.twoInvoices === null ? undefined : numeric(bill.twoInvoices.vatOld),
    ];
  });
  return renderWorkbook([{ name: words.sheet, rows: [words.columns, ...body] }]);
}
