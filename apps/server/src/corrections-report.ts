import { formatInvoiceNumber } from "@waitron/core";
import type { LiquidationPeriod, VatCorrections } from "@waitron/reporting";
import { toScale, type Decimal } from "@waitron/shared";
import type { FreeItem } from "./free-items.js";
import { CORRECTIONS_REPORT_WORDS } from "./i18n/corrections-report.js";
import type { OutputLanguage } from "./i18n/output-language.js";
import { numeric, renderWorkbook, type Cell, type WorkbookSheet } from "./xlsx-workbook.js";
import {
  RECORDING_PERIOD_KIND,
  type WrongVatRateBlock,
  type WrongVatRateFigures,
  type WrongVatRatePeriod,
} from "./wrong-vat-rates.js";

type Words = (typeof CORRECTIONS_REPORT_WORDS)[OutputLanguage];

const invoiceText = (invoice: { seriesCode: string; number: number } | null): string | null =>
  invoice === null ? null : formatInvoiceNumber(invoice.seriesCode, invoice.number);

function percent(words: Words, rate: Decimal): string {
  return words.wrongPercent(rate.replace(/\.?0+$/, ""));
}

function dayText(words: Words, day: string, withYear = true): string {
  const [year, month, date] = day.split("-");
  const text = `${Number(date)} ${words.wrongMonths[Number(month) - 1]}`;
  return withYear ? `${text} ${year}` : text;
}

function wrongTable(
  words: Words,
  block: WrongVatRateBlock,
  periods: readonly WrongVatRatePeriod[],
  periodHeading: string,
): Cell[][] {
  const right = percent(words, block.rightRate);
  const amounts = (figures: WrongVatRateFigures | { [K in keyof WrongVatRateFigures]: null }) =>
    [figures.priceCharged, figures.vatCharged, figures.vatAtRightRate, figures.difference].map(
      (value) => (value === null ? null : numeric(value)),
    );
  const rows: Cell[][] = [
    [
      periodHeading,
      ...words.wrongColumns,
      block.direction === "short" ? words.wrongShort : words.wrongOverpaid,
      words.wrongNote,
    ],
  ];
  for (const { period, lines, totals } of periods) {
    for (const line of lines) {
      const [price, charged, atRight, difference] = amounts(line);
      const menu =
        line.setMenu === undefined
          ? null
          : line.setMenu.name +
            (line.setMenu.price === null ? "" : words.wrongMenuPrice(line.setMenu.price));
      const notes = [
        ...(line.voided ? [words.wrongVoided] : []),
        ...("checkByHand" in line
          ? [words.wrongCheckByHand(menu!)]
          : menu !== null
            ? [words.wrongShare(menu)]
            : []),
      ];
      rows.push([
        line.period,
        line.mealDay,
        invoiceText(line.invoice),
        invoiceText(line.corrects),
        { number: toScale(line.quantity, 3), places: 3 },
        price,
        line.rateCharged === null ? null : percent(words, line.rateCharged),
        charged,
        right,
        atRight,
        difference,
        notes.length === 0 ? undefined : notes.join(". "),
      ]);
    }
    const bold = (value: Decimal): Cell => ({ number: toScale(value, 2), bold: true });
    rows.push([
      { text: period, bold: true },
      { text: words.wrongLines(lines.length), bold: true },
      null,
      null,
      null,
      bold(totals.priceCharged),
      null,
      bold(totals.vatCharged),
      null,
      bold(totals.vatAtRightRate),
      bold(totals.difference),
    ]);
  }
  return rows;
}

/** The accountant's sheet of wrong takeaway VAT rates: each block a bold title, two plain lines and
 * its table, with what was found since its recording below under its own heading. */
export function wrongVatRatesSheet(
  blocks: readonly WrongVatRateBlock[],
  language: OutputLanguage,
  periodKind: LiquidationPeriod["kind"],
): WorkbookSheet {
  const words = CORRECTIONS_REPORT_WORDS[language];
  const periodHeading = periodKind === "quarter" ? words.wrongQuarter : words.wrongMonth;
  const rows: Cell[][] = blocks.length === 0 ? [[words.wrongNothing]] : [];
  for (const [index, block] of blocks.entries()) {
    if (index > 0) rows.push([]);
    const right = percent(words, block.rightRate);
    rows.push(
      [
        {
          text: words.wrongTitle(
            block.variant === null ? block.product : `${block.product}, ${block.variant}`,
          ),
          bold: true,
        },
      ],
      [
        words.wrongStory({
          charged:
            block.ratesCharged.length === 0
              ? null
              : words.wrongRates(block.ratesCharged.map((rate) => percent(words, rate))),
          right,
          startsOn: dayText(words, block.startsOn),
          recordedOn: dayText(words, block.recordedOn),
          recordedBy: block.recordedBy,
          rateFrom: dayText(words, block.recordedOn, false),
        }),
      ],
      [
        block.periods.length === 0 && block.found.length === 0
          ? words.wrongNone
          : `${words.wrongDirection[block.direction]} ${words.wrongBasis}`,
      ],
    );
    if (block.periods.length > 0) {
      for (const row of wrongTable(words, block, block.periods, periodHeading)) rows.push(row);
    }
    if (block.found.length > 0) {
      rows.push([words.wrongFound]);
      for (const row of wrongTable(words, block, block.found, periodHeading)) rows.push(row);
    }
  }
  return { name: words.wrongSheet, rows };
}

/** The download offered straight after a correction is recorded: its sheet alone. */
export function renderWrongVatRatesWorkbook(
  blocks: readonly WrongVatRateBlock[],
  language: OutputLanguage,
): Promise<Uint8Array<ArrayBuffer>> {
  return renderWorkbook([wrongVatRatesSheet(blocks, language, RECORDING_PERIOD_KIND)]);
}

export function renderCorrectionsWorkbook(
  corrections: VatCorrections,
  free: readonly FreeItem[],
  language: OutputLanguage,
  wrong: readonly WrongVatRateBlock[],
  periodKind: LiquidationPeriod["kind"],
): Promise<Uint8Array<ArrayBuffer>> {
  const words = CORRECTIONS_REPORT_WORDS[language];
  const summary: Cell[][] =
    corrections.summary.length === 0
      ? [[words.nothing]]
      : corrections.summary.map((line) => [
          corrections.madeIn,
          line.belongsTo,
          numeric(line.rate),
          words.directions[line.direction],
          numeric(line.base),
          numeric(line.tax),
        ]);
  const rows: Cell[][] = corrections.rows.map((row) => [
    row.madeDay,
    words.kinds[row.kind],
    formatInvoiceNumber(row.invoice.seriesCode, row.invoice.number),
    row.corrects === null
      ? null
      : formatInvoiceNumber(row.corrects.seriesCode, row.corrects.number),
    row.corrects?.issueDate ?? null,
    row.belongsTo,
    numeric(row.rate),
    numeric(row.base),
    numeric(row.tax),
    words.directions[row.direction],
  ]);
  const given: Cell[][] = free.map((item) => [
    item.date,
    item.invoice === null
      ? null
      : formatInvoiceNumber(item.invoice.seriesCode, item.invoice.number),
    item.item ?? words.wholeBill,
    item.quantity === null ? null : { number: item.quantity },
    words.freeKinds[item.kind],
    item.department,
    numeric(item.menuPrice),
    numeric(item.amountTakenOff),
    item.estimatedCost === null ? null : numeric(item.estimatedCost),
    item.reason,
    item.note,
  ]);
  return renderWorkbook([
    { name: words.summarySheet, rows: [words.summaryColumns, ...summary] },
    { name: words.rowsSheet, rows: [words.rowColumns, ...rows] },
    { name: words.freeSheet, rows: [words.freeColumns, ...given] },
    wrongVatRatesSheet(wrong, language, periodKind),
  ]);
}
