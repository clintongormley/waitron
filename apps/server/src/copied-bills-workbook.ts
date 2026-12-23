import { centsToDecimal } from "@waitron/shared";
import type { PaymentDifference } from "./return-payment-differences.js";
import { DAILY_REPORT_EMAIL_WORDS } from "./i18n/daily-report-email.js";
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

export async function renderCopiedBillsWorkbook(
  rows: readonly CopiedBillRow[],
  language: OutputLanguage,
  timeZone: string,
  differences: readonly PaymentDifference[] = [],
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
  const bills = { name: words.sheet, rows: [words.columns, ...body] };
  if (!differences.length) return renderWorkbook([bills]);
  const [name, invoice, oldBox, newBox, method, amount, outcome, date, completed, failed, none] =
    words.difference;
  const { methods, tips } = DAILY_REPORT_EMAIL_WORDS[language];
  const width = Math.max(...differences.map((d) => d.oldBox.length), 1);
  const fields = [method, amount, tips, outcome, date];
  const headers = (count: number) => Array.from({ length: count }, () => fields).flat();
  const figures = (side: PaymentDifference["oldBox"]) =>
    side.length
      ? side.flatMap((f) => [
          methods[f.method as keyof typeof methods],
          numeric(centsToDecimal(f.amount)),
          numeric(centsToDecimal(f.tip)),
          f.outcome === null ? undefined : f.outcome === "completed" ? completed : failed,
          minute(f.at, timeZone),
        ])
      : [none];
  const comparisons = differences.map((d) => {
    const row: Cell[] = [d.invoice, d.sourceName, ...figures(d.oldBox)];
    row.length = 2 + width * fields.length;
    return [...row, d.destinationName, ...figures(d.newBox)];
  });
  return renderWorkbook([
    bills,
    {
      name,
      rows: [
        [
          invoice,
          oldBox,
          ...headers(width),
          newBox,
          ...headers(Math.max(1, ...differences.map((d) => d.newBox.length))),
        ],
        ...comparisons,
      ],
    },
  ]);
}
