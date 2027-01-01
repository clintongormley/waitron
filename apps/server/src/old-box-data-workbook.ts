import { liveBackupQuery, type Database } from "@waitron/db";
import type { CanonicalValue } from "@waitron/membership";
import {
  MalformedHoldingsError,
  selectTimeRecordExport,
  type ModuleHandoverContribution,
  type UnreturnedChain,
  type WaitronModule,
} from "@waitron/module";
import {
  INVOICE_LINE_KEYS,
  invoiceLineCells,
  paymentOnAccount,
  readAccountantInvoices,
} from "./accountant-export.js";
import { ACCOUNTANT_EXPORT_WORDS } from "./i18n/accountant-export.js";
import { OLD_BOX_DATA_WORDS } from "./i18n/old-box-data.js";
import type { OutputLanguage } from "./i18n/output-language.js";
import type { HeardHoldings } from "./old-box-holdings.js";
import { addDay, timeZoneOffsetMinutes } from "@waitron/shared";
import { workforceUnreturnedDays } from "@waitron/workforce";
import { attendanceSheet } from "./attendance-export-xlsx.js";
import { venueTimeZoneIn } from "./venue-time-zone.js";
import { renderWorkbook, type Cell, type WorkbookSheet } from "./xlsx-workbook.js";

export interface OldBoxWorkbookInput {
  /** This (old) box's venue database; only read, never inside a write transaction. */
  db: Database;
  modules: readonly WaitronModule[];
  /**
   * The main box's chain summary from its latest answer, and when it arrived; null when none was
   * heard. When it does not name some module that fills the `unreturned` seat, or that module's
   * comparison throws `MalformedHoldingsError`, every module is listed whole.
   */
  mainHoldings: HeardHoldings | null;
  madeAt: Date;
  language: OutputLanguage;
}

/** The workbook's bytes and how many rows each tab lists, for the download's log line. */
export interface OldBoxWorkbook {
  bytes: Uint8Array<ArrayBuffer>;
  /** `madeAt`'s date on the venue's calendar, `YYYY-MM-DD`, for the file's name. */
  madeOn: string;
  counts: {
    invoiceRows: number;
    hoursRows?: number;
  };
}

/** Minutes east of UTC at an instant. */
type OffsetAt = (at: Date) => number;

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * `at` on a clock `offset` minutes east of UTC, as `YYYY-MM-DD HH:MM:SS.mmm+HH:MM`, or to the
 * minute: the offset tells apart the two hours a clock change repeats. Not workforce's
 * `localWallClock`, which drops the milliseconds this file's cutoffs are compared to.
 */
function wallClock(at: Date, offset: number, to: "ms" | "minute" = "ms"): string {
  const local = new Date(at.getTime() + offset * 60_000)
    .toISOString()
    .slice(0, to === "ms" ? 23 : 16)
    .replace("T", " ");
  const size = Math.abs(offset);
  return `${local}${offset < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
}

const QUARTER_HOUR_MS = 15 * 60_000;
const LAST_DATE_MS = 8.64e15;

/**
 * The venue zone's offset, asked once per quarter hour of UTC while the quarter's first and last
 * millisecond agree, and once per instant in a quarter holding a change.
 */
function zoneOffsets(zone: string): OffsetAt {
  const quarters = new Map<number, number | null>();
  return (at) => {
    const quarter = Math.floor(at.getTime() / QUARTER_HOUR_MS);
    let offset = quarters.get(quarter);
    if (offset === undefined) {
      const start = quarter * QUARTER_HOUR_MS;
      const first = timeZoneOffsetMinutes(zone, new Date(start));
      const last = timeZoneOffsetMinutes(
        zone,
        new Date(Math.min(start + QUARTER_HOUR_MS - 1, LAST_DATE_MS)),
      );
      offset = first === last ? first : null;
      quarters.set(quarter, offset);
    }
    return offset ?? timeZoneOffsetMinutes(zone, at);
  };
}

/** A stored time on the clock `offsetAt` gives; text that is not a time is shown as stored. */
function localTime(stored: string | null, offsetAt: OffsetAt): Cell {
  if (stored === null) return null;
  const at = new Date(stored);
  return Number.isNaN(at.getTime()) ? stored : wallClock(at, offsetAt(at));
}

type Seat = { name: string; unreturned: NonNullable<ModuleHandoverContribution["unreturned"]> };

/**
 * Each seat's records the summary does not cover; null, so that every module is listed whole and
 * the first line can say so truly, when the summary does not name a module or a seat cannot read
 * its part.
 */
async function comparedChains(
  db: Database,
  seats: readonly Seat[],
  summary: Readonly<Record<string, CanonicalValue>> | undefined,
): Promise<UnreturnedChain[] | null> {
  if (summary === undefined || seats.some(({ name }) => summary[name] === undefined)) return null;
  const chains: UnreturnedChain[] = [];
  for (const { name, unreturned } of seats)
    try {
      for (const chain of await unreturned(liveBackupQuery(db), summary[name])) chains.push(chain);
    } catch (error) {
      if (error instanceof MalformedHoldingsError) return null;
      throw error;
    }
  return chains;
}

async function wholeChains(db: Database, seats: readonly Seat[]): Promise<UnreturnedChain[]> {
  const chains: UnreturnedChain[] = [];
  for (const { unreturned } of seats)
    for (const chain of await unreturned(liveBackupQuery(db), undefined)) chains.push(chain);
  return chains;
}

/**
 * The venue's own working-time export of the days that hold an entry the main box lacks: every day
 * when its summary is missing or cannot be read. It starts a day earlier, for a shift that began the
 * evening before. Undefined when no entry is lacking or working hours are off.
 */
async function hoursSheet(
  { db, modules, mainHoldings, language }: OldBoxWorkbookInput,
  name: string,
): Promise<WorkbookSheet | undefined> {
  const exporter = selectTimeRecordExport(modules);
  if (exporter === undefined || !modules.some((module) => module.name === "workforce"))
    return undefined;
  const query = liveBackupQuery(db);
  const days = await workforceUnreturnedDays(query, mainHoldings?.holdings.workforce).catch(
    (error: unknown) => {
      if (error instanceof MalformedHoldingsError) return workforceUnreturnedDays(query, undefined);
      throw error;
    },
  );
  if (days === null) return undefined;
  // On the handle, not in `withTransaction`, whose `change_log` drain would write.
  const format = await exporter.prepare(db, {
    period: { start: addDay(days.first, -1), end: addDay(days.last, 1) },
    audience: "standard",
    locale: language,
  });
  return { ...attendanceSheet(await format()), name };
}

/**
 * The workbook an old main box makes, with each tab's row count: an Invoices tab listing, for each
 * module that fills the `unreturned` seat, the records the main box's summary does not show it
 * holds (all of them, for every module, when one module's part is not compared), each with its
 * invoice's accountant columns, one line per VAT rate; then `hoursSheet`'s tab.
 */
export async function makeOldBoxWorkbook(input: OldBoxWorkbookInput): Promise<OldBoxWorkbook> {
  const { language } = input;
  const words = OLD_BOX_DATA_WORDS[language];
  const accountant = ACCOUNTANT_EXPORT_WORDS[language];
  const offsetAt = zoneOffsets(await venueTimeZoneIn(input.db));
  const seats = input.modules.flatMap((module) => {
    const unreturned = module.handover?.unreturned;
    return unreturned === undefined ? [] : [{ name: module.name, unreturned }];
  });
  const compared = await comparedChains(input.db, seats, input.mainHoldings?.holdings);
  const chains = compared ?? (await wholeChains(input.db, seats));
  const saleIds = [...new Set(chains.flatMap((chain) => chain.records.map((r) => r.saleId)))];
  const invoices = new Map(
    (await readAccountantInvoices(input.db, { saleIds })).map((invoice) => [invoice.id, invoice]),
  );
  const headings: Cell[] = [
    ...INVOICE_LINE_KEYS.map((key) =>
      key === "voidedAt" ? words.voidedAtColumn : accountant.invoiceColumns[key],
    ),
    accountant.saleDateColumn,
    accountant.paymentOnAccountColumn,
    ...words.recordColumns,
  ];
  const rows: Cell[][] = [];
  for (const chain of chains) {
    const chainName = Object.entries(chain.ids)
      .map(([key, value]) => `${words.chainFields[key] ?? key}: ${value}`)
      .join("; ");
    for (const record of chain.records) {
      const recordCells: Cell[] = [
        chainName,
        String(record.number),
        words.recordTypes[record.type],
        localTime(record.createdAt, offsetAt),
        record.filingState === null
          ? words.notFiled
          : (words.filingStates[record.filingState] ?? record.filingState),
        chain.whole ? words.yes : words.no,
      ];
      const invoice = invoices.get(record.saleId);
      if (invoice === undefined) {
        rows.push([
          record.saleId,
          ...Array<Cell>(headings.length - words.recordColumns.length - 1).fill(null),
          ...recordCells,
        ]);
        continue;
      }
      for (const cells of invoiceLineCells(invoice, accountant, (stored) =>
        localTime(stored, offsetAt),
      ))
        rows.push([
          ...cells,
          invoice.saleDate ?? null,
          paymentOnAccount(invoice, accountant),
          ...recordCells,
        ]);
    }
  }
  const heardAt = (compared !== null ? input.mainHoldings?.heardAt : undefined) ?? input.madeAt;
  const time = wallClock(heardAt, offsetAt(heardAt), "minute");
  const sheets: WorkbookSheet[] = [
    {
      name: words.invoiceSheet,
      rows: [
        [
          (compared !== null ? words.invoiceIntro : words.uncomparedIntro).replace(
            "{time}",
            () => time,
          ),
        ],
        headings,
        ...rows,
      ],
    },
  ];
  const counts: OldBoxWorkbook["counts"] = { invoiceRows: rows.length };
  const hours = await hoursSheet(input, words.hoursSheet);
  if (hours !== undefined) {
    counts.hoursRows = hours.rows.length - 1;
    sheets.push(hours);
  }
  const madeOn = wallClock(input.madeAt, offsetAt(input.madeAt)).slice(0, 10);
  return { bytes: await renderWorkbook(sheets), madeOn, counts };
}
