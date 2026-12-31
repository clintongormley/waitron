import type { CountryWorkRules } from "@waitron/country";
import { addDay } from "@waitron/shared";

export type OwedRules = CountryWorkRules["noProfile"];

/** One part of a contract's hours, cut at the day counting starts. Minutes are whole everywhere. */
export interface MonthPart {
  employmentId: string;
  from: string;
  before: string;
  fullTime: boolean;
  minutesPerWeek: number;
  rules: OwedRules;
  workedMinutes: number;
  /** 0 once the month is closed. */
  rotaMinutes: number;
  contractMinutes: number;
}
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
  before: { minutes: number; by: string; backMinutesPerHour: number; fullTime: boolean } | null;
  /** From the month counting starts to the month under way, in order. */
  months: readonly OwedMonth[];
  /** Without the rows somebody removed. */
  payroll: readonly {
    id: string;
    at: string;
    month: string;
    workedMinutes: number;
    answersQuestion: boolean;
    makeUpMonths: number | null;
  }[];
  /** Keep as time off. */
  kept: readonly { at: string; month: string }[];
  corrections: readonly {
    id: string;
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
type LineSource =
  | { kind: "before" }
  | { kind: "month"; month: string }
  | { kind: "payroll"; id: string; month: string }
  | { kind: "correction"; id: string }
  | { kind: "lapsed"; on: string };
/** `minutes` is signed: what the line did to the total. */
export type OwedLine = { minutes: number } & LineSource;
export interface HoursOwed {
  /** Over 0 is owed, under 0 is to be made up. */
  totalMinutes: number;
  /** `by` is null once the contract has ended: due at once. */
  owed: readonly { minutes: number; by: string | null }[];
  makeUp: readonly { minutes: number; month: string; by: string | null }[];
  /** Add up to `totalMinutes`. */
  lines: readonly OwedLine[];
  monthEnd: { month: string; differenceMinutes: number; totalMinutes: number } | null;
  /** In hours worked, not time off. */
  question: { minutes: number; months: readonly string[] } | null;
  /** In hours worked, not time off. */
  forPayroll: { startMinutes: number; mostMinutes: number };
  /** Paid extra hours and additions, by the month whose payroll has them. */
  extraByMonth: ReadonlyMap<string, PayrollHours>;
  /**
   * What each payroll row gives, by its id: less than it was made with when a leaver's hours were
   * corrected down since.
   */
  givenByPayroll: ReadonlyMap<string, number>;
}

interface OwedEntry {
  minutes: number;
  /** Kept beside `minutes`: worked out again from rounded time off, it would not always match. */
  workedMinutes: number;
  by: string | null;
  /** Empty for what was owed before Waitron. */
  month: string;
  backMinutesPerHour: number;
  fullTime: boolean;
  waiting: boolean;
}
interface MakeUpEntry {
  minutes: number;
  by: string | null;
  month: string;
}
/** Both lists are kept oldest first, and never both have entries. */
interface Books {
  owed: OwedEntry[];
  makeUp: MakeUpEntry[];
  lines: OwedLine[];
  extraByMonth: Map<string, PayrollHours>;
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

/**
 * Joins the parts of one contract that touch and have the same hours a week, so that hours over in
 * one and short in the next cancel out. The rules, and full or part time, are those of the last day.
 */
function stretches(parts: readonly MonthPart[]): MonthPart[] {
  const joined: MonthPart[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (
      last === undefined ||
      last.employmentId !== part.employmentId ||
      last.minutesPerWeek !== part.minutesPerWeek ||
      last.before !== part.from
    ) {
      joined.push(part);
      continue;
    }
    joined[joined.length - 1] = {
      ...part,
      from: last.from,
      workedMinutes: last.workedMinutes + part.workedMinutes,
      rotaMinutes: last.rotaMinutes + part.rotaMinutes,
      contractMinutes: last.contractMinutes + part.contractMinutes,
    };
  }
  return joined;
}

function lastDay(month: string, monthsLater = 0): string {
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
/** Takes minutes off, oldest first, and returns those that found nothing to come off. */
function take(entries: OwedEntry[] | MakeUpEntry[], minutes: number): number {
  let left = minutes;
  for (const entry of entries) {
    const used = Math.min(entry.minutes, left);
    entry.minutes -= used;
    left -= used;
    if (used > 0 && "workedMinutes" in entry) {
      entry.workedMinutes = worked(entry.minutes, entry.backMinutesPerHour);
    }
  }
  dropUsedUp(entries);
  return left;
}

function pay(books: Books, month: string, fullTime: boolean, minutes: number): void {
  if (minutes === 0) return;
  const hours = books.extraByMonth.get(month) ?? { partTimeMinutes: 0, fullTimeMinutes: 0 };
  hours[fullTime ? "fullTimeMinutes" : "partTimeMinutes"] += minutes;
  books.extraByMonth.set(month, hours);
}

function record(books: Books, source: LineSource, act: () => void): void {
  const before = total(books);
  act();
  const minutes = total(books) - before;
  if (minutes !== 0) books.lines.push({ minutes, ...source });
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
    for (const stretch of stretches(parts)) {
      const { extraHours, makeUpMonths } = stretch.rules;
      const minutes = difference(stretch);
      if (minutes < 0) {
        const left = take(books.owed, -minutes);
        add(books.makeUp, { minutes: left, month, by: makeUpBy(month, makeUpMonths) });
        continue;
      }
      const left = take(books.makeUp, minutes);
      if (extraHours.kind === "paid") {
        pay(books, month, stretch.fullTime, left);
        continue;
      }
      add(books.owed, {
        minutes: timeOff(left, extraHours.backMinutesPerHour),
        workedMinutes: left,
        by: lastDay(month, extraHours.months),
        month,
        backMinutesPerHour: extraHours.backMinutesPerHour,
        fullTime: stretch.fullTime,
        waiting: extraHours.kind === "either",
      });
    }
  });
  lapse(books, lastDay(month), ending?.startsWith(month) ? ending : null);
}

function addToPayroll(
  books: Books,
  row: HoursOwedInput["payroll"][number],
  input: HoursOwedInput,
): void {
  record(books, { kind: "payroll", id: row.id, month: row.month }, () => {
    let left = row.workedMinutes;
    const isFirst = (entry: OwedEntry) => entry.waiting === row.answersQuestion;
    const order = [...books.owed.filter(isFirst), ...books.owed.filter((entry) => !isFirst(entry))];
    for (const entry of order) {
      const used = Math.min(entry.workedMinutes, left);
      // Time off that rounds to no minute worked goes with any row: nothing else could pay it.
      if (used === 0 && entry.workedMinutes > 0) continue;
      entry.workedMinutes -= used;
      entry.minutes = timeOff(entry.workedMinutes, entry.backMinutesPerHour);
      entry.waiting = false;
      left -= used;
      pay(books, row.month, entry.fullTime, used);
    }
    dropUsedUp(books.owed);
    if (row.answersQuestion) for (const entry of books.owed) entry.waiting = false;

    // Nobody who has left can make hours up: the row gives payroll that much less.
    const isLowered = hasEnded(input);
    books.givenByPayroll.set(row.id, row.workedMinutes - (isLowered ? left : 0));
    if (isLowered) return;
    const day = row.at.slice(0, 10);
    const parts = input.months.flatMap((month) => month.parts);
    const inForce = parts.filter((part) => part.from <= day).at(-1);
    pay(books, row.month, inForce?.fullTime ?? false, left);
    const by = makeUpBy(row.month, row.makeUpMonths);
    add(books.makeUp, { minutes: left, month: row.month, by });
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
    const { month, backMinutesPerHour, fullTime, makeUpMonths } = row;
    if (isTimeOff) {
      const { by } = row;
      const workedMinutes = worked(minutes, backMinutesPerHour);
      const entry = { minutes, workedMinutes, by, month, backMinutesPerHour, fullTime };
      add(books.owed, { ...entry, waiting: false });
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
function settledBooks(input: HoursOwedInput) {
  const { before, months, payroll, kept, corrections, ending } = input;
  const books: Books = {
    owed: [],
    makeUp: [],
    lines: [],
    extraByMonth: new Map(),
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

export function hoursOwed(input: HoursOwedInput): HoursOwed {
  const { today, ending } = input;
  const books = settledBooks(input);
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
  const mostMinutes = inWorked(books.owed);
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
            months: [...new Set(waiting.map((entry) => entry.month))].sort(),
          },
    forPayroll: { startMinutes: Math.min(mostMinutes, inWorked(next.owed)), mostMinutes },
    extraByMonth: books.extraByMonth,
    givenByPayroll: books.givenByPayroll,
  };
}
