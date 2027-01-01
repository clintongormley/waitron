import type { CountryWorkRules } from "@waitron/country";
import { addDay } from "@waitron/shared";
import { stretchesOf } from "./contract-hours.js";

export type OwedRules = CountryWorkRules["noProfile"];

/** One part of a contract's hours, cut at the day counting starts. Minutes are whole everywhere. */
export interface MonthPart {
  employmentId: string;
  from: string;
  before: string;
  fullTime: boolean;
  minutesPerWeek: number;
  rules: OwedRules;
  allowanceMinutes?: number;
  workedMinutes: number;
  /** 0 once the month is closed. */
  rotaMinutes: number;
  contractMinutes: number;
}
export type MonthlyExtras = Map<string, { over: number; counted: number; projected?: number }>;

export interface OwedMonth {
  /** "2026-12" */
  month: string;
  closedAt: string | null;
  /** Earlier part first. */
  parts: readonly MonthPart[];
}
/**
 * One unbroken run of contracts: after a gap, the next contract has a sum of its own. Every `at` and
 * `closedAt` is written in one format, because they are put in order as text. The first ten
 * characters of an `at` are read as its business day; a UTC time can name another day.
 */
export interface HoursOwedInput {
  /** The business day. */
  today: string;
  /** The run's last day, when no contract follows the next day. */
  ending: string | null;
  /** The last day up to which every day from today has a published rota. */
  rotaUntil: string | null;
  /** What was owed before Waitron. */
  before: {
    employmentId: string;
    minutes: number;
    by: string;
    backMinutesPerHour: number;
    fullTime: boolean;
  } | null;
  /** From the month counting starts to the month under way, in order. */
  months: readonly OwedMonth[];
  /** Without the rows somebody removed. */
  payroll: readonly {
    id: string;
    employmentId: string;
    at: string;
    month: string;
    workedMinutes: number;
    fullTime: boolean;
    answersQuestion: boolean;
    makeUpMonths: number | null;
  }[];
  /** Keep as time off. */
  kept: readonly { at: string; month: string }[];
  corrections: readonly {
    id: string;
    employmentId: string;
    at: string;
    side: "time_off" | "make_up";
    changeMinutes: number;
    by: string | null;
    month: string;
    backMinutesPerHour: number;
    fullTime: boolean;
    makeUpMonths: number | null;
  }[];
}
export interface PayrollHours {
  partTimeMinutes: number;
  fullTimeMinutes: number;
}
/** Hours one contract gives the payroll of `month`. */
export interface PaidHours {
  employmentId: string;
  month: string;
  fullTime: boolean;
  minutes: number;
}
type LineSource =
  | { kind: "before" }
  | { kind: "month"; month: string }
  | { kind: "payroll"; id: string; month: string; reduction?: { original: number; less: number } }
  | { kind: "correction"; id: string }
  | { kind: "lapsed"; on: string };
/** `minutes` is signed: what the line did to the total. */
export type OwedLine = { minutes: number } & LineSource;
export interface HoursOwed {
  overdueByYear: ReadonlyMap<number, number>;
  /** Over 0 is owed, under 0 is to be made up. */
  totalMinutes: number;
  /** No date after the contract ends or when the return period is off. */
  owed: readonly { minutes: number; by: string | null }[];
  makeUp: readonly { minutes: number; month: string; by: string | null }[];
  /** Add up to `totalMinutes`. */
  lines: readonly OwedLine[];
  monthEnd: { month: string; differenceMinutes: number; totalMinutes: number } | null;
  /** In hours worked, not time off. */
  question: { minutes: number; months: readonly string[]; reduced: boolean } | null;
  /** In hours worked, not time off. */
  forPayroll: {
    startMinutes: number;
    mostMinutes: number;
    canAddSeparately: boolean;
    entries?: readonly PayrollEntry[];
  };
  /** Paid extra hours and additions, by the month whose payroll has them. */
  extraByMonth: ReadonlyMap<string, PayrollHours>;
  /** The same hours, by contract. */
  paid: readonly PaidHours[];
  /**
   * What each payroll row gives, by its id: less than it was made with when a leaver's hours were
   * corrected down since.
   */
  givenByPayroll: ReadonlyMap<string, number>;
}

interface OwedEntry {
  employmentId: string;
  minutes: number;
  /** Kept beside `minutes`: worked out again from rounded time off, it would not always match. */
  workedMinutes: number;
  by: string | null;
  /** Empty for what was owed before Waitron. */
  month: string;
  backMinutesPerHour: number;
  fullTime: boolean;
  waiting: boolean;
  allowanceYear?: string;
  excessYear?: number;
}
interface MakeUpEntry {
  minutes: number;
  by: string | null;
  month: string;
}
/** Both lists are kept oldest first, and never both have entries. */
interface Books {
  overdueByYear: Map<number, number>;
  extraWorked: MonthlyExtras;
  allowanceUsed: Map<string, number>;
  originalQuestion: Map<string, number>;
  owed: OwedEntry[];
  makeUp: MakeUpEntry[];
  lines: OwedLine[];
  extraByMonth: Map<string, PayrollHours>;
  paid: PaidHours[];
  givenByPayroll: Map<string, number>;
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sum = <T>(items: readonly T[], minutes: (item: T) => number) =>
  items.reduce((total, item) => total + minutes(item), 0);
const total = (books: Books) =>
  sum(books.owed, (entry) => entry.minutes) - sum(books.makeUp, (entry) => entry.minutes);
const timeOff = (workedMinutes: number, backMinutesPerHour: number) =>
  Math.round((workedMinutes * backMinutesPerHour) / 60);
const worked = (minutes: number, backMinutesPerHour: number) =>
  Math.round((minutes * 60) / backMinutesPerHour);
export const difference = (part: MonthPart) =>
  part.minutesPerWeek === 0 ? 0 : part.workedMinutes + part.rotaMinutes - part.contractMinutes;

export function lastDay(month: string, monthsLater = 0): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number + monthsLater, 0)).toISOString().slice(0, 10);
}
const makeUpBy = (month: string, months: number | null) =>
  months === null ? null : lastDay(month, months);

function add<T extends { minutes: number; by: string | null }>(entries: T[], entry: T): void {
  if (entry.minutes === 0) return;
  entries.push(entry);
  entries.sort((a, b) => compareText(a.by ?? "9999", b.by ?? "9999"));
}
function dropUsedUp(entries: { minutes: number }[]): void {
  entries.splice(0, entries.length, ...entries.filter((entry) => entry.minutes > 0));
}
function overdueYear(entry: OwedEntry, day: string) {
  return entry.by && entry.by < day ? entry.excessYear : undefined;
}

function countOverdue(books: Books, entry: OwedEntry, day: string, minutes: number) {
  const year = overdueYear(entry, day);
  if (year === undefined || !minutes) return;
  books.overdueByYear.set(year, (books.overdueByYear.get(year) ?? 0) + minutes);
}

/** Takes minutes off, oldest first, and returns those that found nothing to come off. */
function take(
  entries: OwedEntry[] | MakeUpEntry[],
  minutes: number,
  timeOffIn?: { books: Books; month: string },
): number {
  let left = minutes;
  for (const entry of entries) {
    const used = Math.min(entry.minutes, left);
    entry.minutes -= used;
    left -= used;
    if (used > 0 && "workedMinutes" in entry) {
      const previous = entry.workedMinutes;
      entry.workedMinutes = worked(entry.minutes, entry.backMinutesPerHour);
      // A quiet month counts when worked, even if it is closed after the deadline.
      if (timeOffIn)
        countOverdue(
          timeOffIn.books,
          entry,
          lastDay(timeOffIn.month),
          previous - entry.workedMinutes,
        );
    }
  }
  dropUsedUp(entries);
  return left;
}

function pay(books: Books, paid: PaidHours): void {
  const { month, fullTime, minutes } = paid;
  if (minutes === 0) return;
  books.paid.push(paid);
  const hours = books.extraByMonth.get(month) ?? { partTimeMinutes: 0, fullTimeMinutes: 0 };
  hours[fullTime ? "fullTimeMinutes" : "partTimeMinutes"] += minutes;
  books.extraByMonth.set(month, hours);
}

function record(books: Books, source: LineSource, act: () => void): void {
  const before = total(books);
  act();
  const minutes = total(books) - before;
  if (minutes !== 0 || source.kind === "payroll") books.lines.push({ minutes, ...source });
}

/** Hours to make up lapse once `day` is over: those due by then, or all of them on `ending`. */
function lapse(books: Books, day: string, ending: string | null = null): void {
  const lapsed = new Map<string, number>();
  for (const entry of books.makeUp) {
    const on = ending ?? (entry.by !== null && entry.by <= day ? entry.by : null);
    if (on === null) continue;
    lapsed.set(on, (lapsed.get(on) ?? 0) + entry.minutes);
    entry.minutes = 0;
  }
  dropUsedUp(books.makeUp);
  for (const [on, minutes] of lapsed) books.lines.push({ minutes, kind: "lapsed", on });
}

function settleMonth(books: Books, { month, parts }: OwedMonth, ending: string | null): void {
  record(books, { kind: "month", month }, () => {
    const extras = { over: 0, counted: 0 };
    books.extraWorked.set(month, extras);
    for (const stretch of stretchesOf(parts)) {
      // Hours over in one part and short in the next cancel out; the last day's terms apply.
      const { employmentId, fullTime, rules, allowanceMinutes = 0 } = stretch.at(-1)!;
      const { extraHours, makeUpMonths } = rules;
      const minutes = sum(stretch, difference);
      if (minutes < 0) {
        const left = take(books.owed, -minutes, { books, month });
        add(books.makeUp, { minutes: left, month, by: makeUpBy(month, makeUpMonths) });
        continue;
      }
      const over = take(books.makeUp, minutes);
      const allowanceYear = month.slice(0, 4);
      const used = books.allowanceUsed.get(allowanceYear) ?? 0;
      const within = Math.min(over, Math.max(0, allowanceMinutes - used));
      const counted = fullTime && extraHours.kind === "paid" ? within : over;
      extras.over += over;
      extras.counted += counted;
      books.allowanceUsed.set(allowanceYear, used + within);
      add(books.owed, {
        employmentId,
        allowanceYear,
        minutes: within,
        workedMinutes: within,
        by: makeUpBy(month, makeUpMonths),
        month,
        backMinutesPerHour: 60,
        fullTime,
        waiting: false,
      });
      const left = over - within;
      if (extraHours.kind === "paid") {
        pay(books, { employmentId, month, fullTime, minutes: left });
        continue;
      }
      add(books.owed, {
        employmentId,
        excessYear: fullTime ? Number(allowanceYear) : undefined,
        minutes: timeOff(left, extraHours.backMinutesPerHour),
        workedMinutes: left,
        by: lastDay(month, extraHours.months),
        month,
        backMinutesPerHour: extraHours.backMinutesPerHour,
        fullTime,
        waiting: extraHours.kind === "either",
      });
    }
  });
  // A single month can span contracts with different rates. Convert each part before adding.
  const offered = books.owed.filter((entry) => entry.waiting && entry.month === month);
  if (offered.length) {
    const original = sum(offered, (entry) => worked(entry.minutes, entry.backMinutesPerHour));
    // Below an hour back, converting rounded time off can add a minute per month.
    const rounding = offered.some((entry) => entry.backMinutesPerHour < 60) ? 1 : 0;
    books.originalQuestion.set(month, original - rounding);
  }
  lapse(books, lastDay(month), ending?.startsWith(month) ? ending : null);
}

type PayrollEntry = Pick<
  OwedEntry,
  "minutes" | "workedMinutes" | "backMinutesPerHour" | "waiting" | "fullTime"
> & { overdueYear?: number | undefined };

function* payrollParts<T extends PayrollEntry>(
  entries: readonly T[],
  left: number,
  answersQuestion: boolean,
) {
  const first = (entry: T) => entry.waiting === answersQuestion;
  for (const entry of [...entries.filter(first), ...entries.filter((e) => !first(e))]) {
    const used = Math.min(entry.workedMinutes, left);
    // Time off that rounds to no minute worked goes with any row: nothing else could pay it.
    if (used === 0 && entry.workedMinutes > 0) continue;
    left -= used;
    yield { entry, used, remaining: timeOff(entry.workedMinutes - used, entry.backMinutesPerHour) };
  }
}

export function payrollPreview(
  entries: readonly PayrollEntry[] | undefined,
  workedMinutes: number,
  answersQuestion: boolean,
  year: number | undefined,
) {
  if (!entries || !workedMinutes)
    return { removed: workedMinutes, added: workedMinutes, fullTimeMinutes: workedMinutes };
  let removed = 0;
  let added = workedMinutes;
  let fullTimeMinutes = workedMinutes;
  for (const { entry, remaining, used } of payrollParts(entries, workedMinutes, answersQuestion)) {
    removed += entry.minutes - remaining;
    if (!entry.fullTime) fullTimeMinutes -= used;
    if (!entry.fullTime || (year !== undefined && entry.overdueYear === year)) added -= used;
  }
  return { removed, added, fullTimeMinutes };
}

function addToPayroll(
  books: Books,
  row: HoursOwedInput["payroll"][number],
  input: HoursOwedInput,
): void {
  const line: LineSource = { kind: "payroll", id: row.id, month: row.month };
  record(books, line, () => {
    let left = row.workedMinutes;
    for (const { entry, used, remaining } of payrollParts(books.owed, left, row.answersQuestion)) {
      // Time off settles the debt but only pay frees the original year's allowance.
      if (entry.allowanceYear !== undefined) {
        const year = entry.allowanceYear;
        books.allowanceUsed.set(year, books.allowanceUsed.get(year)! - used);
      }
      if (entry.allowanceYear !== undefined || entry.excessYear !== undefined)
        books.extraWorked.get(entry.month)!.counted -= used;
      entry.workedMinutes -= used;
      entry.minutes = remaining;
      entry.waiting = false;
      left -= used;
      const { employmentId, fullTime } = entry;
      pay(books, { employmentId, month: row.month, fullTime, minutes: used });
    }
    dropUsedUp(books.owed);
    if (row.answersQuestion) for (const entry of books.owed) entry.waiting = false;

    // Nobody who has left can make hours up: the row gives payroll that much less.
    const isLowered = hasEnded(input);
    books.givenByPayroll.set(row.id, row.workedMinutes - (isLowered ? left : 0));
    if (isLowered) {
      if (left) line.reduction = { original: row.workedMinutes, less: left };
      return;
    }
    const { employmentId, month, fullTime } = row;
    pay(books, { employmentId, month, fullTime, minutes: left });
    add(books.makeUp, { minutes: left, month, by: makeUpBy(month, row.makeUpMonths) });
  });
}

function correctBalance(books: Books, row: HoursOwedInput["corrections"][number]): void {
  // Otherwise the correction would disappear into hours nobody saw on that day.
  lapse(books, addDay(row.at.slice(0, 10), -1));
  record(books, { kind: "correction", id: row.id }, () => {
    const isTimeOff = row.side === "time_off";
    if (row.changeMinutes < 0) {
      take(isTimeOff ? books.owed : books.makeUp, -row.changeMinutes);
      return;
    }
    const minutes = take(isTimeOff ? books.makeUp : books.owed, row.changeMinutes);
    const { employmentId, month, backMinutesPerHour, fullTime, makeUpMonths } = row;
    if (isTimeOff) {
      const { by } = row;
      const workedMinutes = worked(minutes, backMinutesPerHour);
      const hours = { minutes, workedMinutes, by, month, backMinutesPerHour, fullTime };
      add(books.owed, { employmentId, ...hours, waiting: false });
    } else {
      add(books.makeUp, { minutes, month, by: makeUpBy(month, makeUpMonths) });
    }
  });
}

const hasEnded = ({ today, ending }: HoursOwedInput) => ending !== null && ending < today;

/** When a month counts: as it closes, or at the latest the day after the contract ends. */
function settlesAt({ month, closedAt }: OwedMonth, { today, ending }: HoursOwedInput) {
  if (ending === null || ending >= today || month > ending) return closedAt;
  const dayAfter = addDay(ending, 1);
  return closedAt !== null && closedAt < dayAfter ? closedAt : dayAfter;
}

/** Settled months and people's choices, in the order they happened. */
function settledBooks(input: HoursOwedInput, extraWorked: MonthlyExtras) {
  const { before, months, payroll, kept, corrections, ending } = input;
  const books: Books = {
    overdueByYear: new Map(),
    extraWorked,
    allowanceUsed: new Map(),
    originalQuestion: new Map(),
    owed: [],
    makeUp: [],
    lines: [],
    extraByMonth: new Map(),
    paid: [],
    givenByPayroll: new Map(),
  };
  if (before !== null) {
    const workedMinutes = worked(before.minutes, before.backMinutesPerHour);
    record(books, { kind: "before" }, () =>
      add(books.owed, { ...before, workedMinutes, month: "", waiting: false }),
    );
  }
  const events: { at: string; act: () => void }[] = [];
  // Months come first: the sort keeps this order at the same instant.
  for (const month of months) {
    const at = settlesAt(month, input);
    if (at === null) continue;
    events.push({ at, act: () => settleMonth(books, month, ending) });
  }
  for (const row of payroll) {
    events.push({ at: row.at, act: () => addToPayroll(books, row, input) });
  }
  for (const { at, month } of kept) {
    const act = () => {
      for (const entry of books.owed) if (entry.month === month) entry.waiting = false;
    };
    events.push({ at, act });
  }
  for (const row of corrections) {
    events.push({ at: row.at, act: () => correctBalance(books, row) });
  }
  for (const { act } of events.sort((a, b) => compareText(a.at, b.at))) act();
  return books;
}

export function previewTimeOff(input: HoursOwedInput, draft: OwedMonth[]) {
  const books = settledBooks(input, new Map());
  lapse(books, addDay(input.today, -1));
  const parts = draft.flatMap(({ parts }) => parts);
  const last = parts.at(-1);
  const excess = sum(parts, difference);
  if (last && excess > 0) {
    const part = { ...last, workedMinutes: 0, rotaMinutes: excess, contractMinutes: 0 };
    settleMonth(
      books,
      { month: last.from.slice(0, 7), closedAt: null, parts: [part] },
      input.ending,
    );
  }
  return {
    totalMinutes: total(books),
    owed: books.owed.map(({ minutes, by }) => ({ minutes, by })),
  };
}

/** The oldest month still to settle, when no more hours can be planned in it. */
function knownOpenMonth(input: HoursOwedInput): OwedMonth | null {
  const { months, today, ending, rotaUntil } = input;
  if (hasEnded(input)) return null;
  const open = months.find((month) => month.closedAt === null);
  if (open === undefined) return null;
  const monthEnds = lastDay(open.month);
  const end = ending !== null && ending < monthEnds ? ending : monthEnds;
  return end < today || (rotaUntil !== null && rotaUntil >= end) ? open : null;
}

export const totalHours = (hours: readonly PayrollHours[]): PayrollHours => ({
  partTimeMinutes: sum(hours, (one) => one.partTimeMinutes),
  fullTimeMinutes: sum(hours, (one) => one.fullTimeMinutes),
});
/** What a closed month gave payroll. `changes` are of the other months closed by then. */
export interface GivenMonth {
  month: string;
  extra: PayrollHours;
  changes: PayrollHours;
}
/**
 * What `month` gives payroll: its own paid hours, and those of the other closed months less what
 * payroll was already given. `paid` and `given` are those of one contract, or of one run.
 */
export function payrollMonth(input: {
  month: string;
  isClosed: (month: string) => boolean;
  paid: readonly PaidHours[];
  given: readonly GivenMonth[];
}): GivenMonth {
  const { month, isClosed, paid, given } = input;
  const hoursOf = (isCounted: (month: string) => boolean) => {
    const minutes = (isFullTime: boolean) =>
      sum(paid, (row) => (row.fullTime === isFullTime && isCounted(row.month) ? row.minutes : 0));
    return { partTimeMinutes: minutes(false), fullTimeMinutes: minutes(true) };
  };
  const now = hoursOf((other) => other !== month && isClosed(other));
  const before = totalHours(given.flatMap(({ extra, changes }) => [extra, changes]));
  return {
    month,
    extra: hoursOf((other) => other === month),
    changes: {
      partTimeMinutes: now.partTimeMinutes - before.partTimeMinutes,
      fullTimeMinutes: now.fullTimeMinutes - before.fullTimeMinutes,
    },
  };
}

export function hoursOwed(
  input: HoursOwedInput,
  extraWorked: MonthlyExtras = new Map(),
): HoursOwed {
  const { today, ending } = input;
  const books = settledBooks(input, extraWorked);
  const open = knownOpenMonth(input);
  // Copied before today's lapses: a month still open can fill hours that are past their date.
  const next = structuredClone(books);
  if (open !== null) settleMonth(next, open, ending);
  lapse(books, addDay(today, -1));

  const ended = hasEnded(input);
  const totalMinutes = total(books);
  const differenceMinutes = open === null ? 0 : sum(open.parts, difference);
  const waiting = next.owed.filter((entry) => entry.waiting && entry.month !== open?.month);
  const inWorked = (entries: readonly OwedEntry[]) => sum(entries, (entry) => entry.workedMinutes);
  const questionMinutes = ended ? 0 : inWorked(waiting);
  const months = [...new Set(waiting.map((entry) => entry.month))].sort();
  const original = sum(months, (month) => books.originalQuestion.get(month)!);
  const mostMinutes = inWorked(books.owed);
  for (const entry of books.owed) countOverdue(books, entry, today, entry.workedMinutes);
  return {
    totalMinutes,
    owed: books.owed.map(({ minutes, by }) => ({ minutes, by: ended ? null : by })),
    makeUp: books.makeUp.map(({ minutes, month, by }) => ({ minutes, month, by })),
    lines: books.lines,
    monthEnd:
      open !== null && differenceMinutes * totalMinutes < 0
        ? { month: open.month, differenceMinutes, totalMinutes: total(next) }
        : null,
    question:
      questionMinutes === 0
        ? null
        : {
            minutes: questionMinutes,
            months,
            reduced: questionMinutes < original,
          },
    forPayroll: {
      ...(books.owed.some(
        (e) => !e.fullTime || e.backMinutesPerHour !== 60 || overdueYear(e, today) !== undefined,
      ) && {
        entries: books.owed.map((entry) => ({
          minutes: entry.minutes,
          workedMinutes: entry.workedMinutes,
          backMinutesPerHour: entry.backMinutesPerHour,
          fullTime: entry.fullTime,
          waiting: entry.waiting,
          overdueYear: overdueYear(entry, today),
        })),
      }),
      startMinutes: Math.min(mostMinutes, inWorked(next.owed)),
      mostMinutes,
      canAddSeparately:
        !ended && books.owed.some((entry) => !entry.waiting && entry.workedMinutes > 0),
    },
    overdueByYear: books.overdueByYear,
    extraByMonth: books.extraByMonth,
    paid: books.paid,
    givenByPayroll: books.givenByPayroll,
  };
}
