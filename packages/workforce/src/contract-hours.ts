import type { CountryWorkRules } from "@waitron/country";
import { addDay } from "@waitron/shared";
import type { Period } from "./projection.js";
import type { PlannedShift } from "./roster-validation.js";
import type { AbsenceKind } from "./absence-kinds.js";
import { rulesOn } from "./work-rules.js";
import type { RulesOn, WorkRulesData } from "./work-rules.js";

/** The days from `from` up to, not including, `before`, under one set of terms. */
export interface ContractPart {
  employmentId: string;
  termsId: string;
  from: string;
  before: string;
  minutesPerWeek: number;
  /** Those of the part's last day. */
  rules: RulesOn;
  /** A profile can change inside a part. */
  figuresOn(day: string): RulesOn["figures"];
}
/** One approved day of leave. */
export interface LeaveDay {
  date: string;
  kind: AbsenceKind;
}
export interface ContractHours {
  minutes: number;
  parts: {
    part: ContractPart;
    minutes: number;
    publicHolidayDays: number;
    publicHolidayMinutes: number;
    leave: { kind: AbsenceKind; days: number; minutes: number }[];
  }[];
}

const DAY_MS = 86_400_000;
const midnight = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const earliest = (...days: string[]) => days.reduce((a, b) => (a < b ? a : b));
export const latest = (...days: string[]) => days.reduce((a, b) => (a > b ? a : b));

export function contractParts(
  data: WorkRulesData,
  personId: string,
  period: Period,
): ContractPart[] {
  const parts: ContractPart[] = [];
  for (const contract of data.contracts) {
    if (contract.personId !== personId) continue;
    const { employmentId, startDate, endDate } = contract;
    const end = endDate === null ? period.end : earliest(period.end, addDay(endDate, 1));
    const starts = contract.terms.map((terms) => terms.startsOn).sort();
    for (const [index, startsOn] of starts.entries()) {
      const from = latest(startsOn, startDate, period.start);
      const before = earliest(end, starts[index + 1] ?? end);
      if (from >= before) continue;
      const on = (day: string) => rulesOn({ ...data, contracts: [contract] }, personId, day)!;
      const rules = on(addDay(before, -1));
      const { termsId, minutesPerWeek } = rules;
      const figuresOn = (day: string) => on(day).figures;
      parts.push({ employmentId, termsId, from, before, minutesPerWeek, rules, figuresOn });
    }
  }
  return parts.sort((a, b) => (a.from < b.from ? -1 : 1));
}

export const calendarDays = ({ from, before }: Pick<ContractPart, "from" | "before">) =>
  (midnight(before) - midnight(from)) / DAY_MS;

/** What the contracts ask for in the week `parts` were cut to: their weekly minutes shared by the
 * days they cover, so a week only partly under contract asks for the full week. `null` without any. */
export function contractedWeekMinutes(parts: readonly ContractPart[]): number | null {
  let covered = 0;
  let weighted = 0;
  for (const part of parts) {
    const days = calendarDays(part);
    covered += days;
    weighted += part.minutesPerWeek * days;
  }
  return covered ? Math.round(weighted / covered) : null;
}

/** What the contract asks for on `days` days, less `publicHolidayDays`: not rounded. */
export function unroundedMinutes(
  minutesPerWeek: number,
  days: number,
  publicHolidayDays: number,
  { leave, publicHolidays }: CountryWorkRules,
): number {
  // Keep the two deductions over a common denominator until the final division.
  return (
    (minutesPerWeek * (days * publicHolidays.weekDivisor - publicHolidayDays * leave.weekDivisor)) /
    (leave.weekDivisor * publicHolidays.weekDivisor)
  );
}

export interface CountedDays {
  /** Leave included. */
  days: number;
  leave: Map<AbsenceKind, number>;
  publicHolidayDays: number;
}
export function countDays(
  part: ContractPart,
  leave: readonly LeaveDay[],
  publicHolidays: readonly string[],
  country: CountryWorkRules,
): CountedDays {
  const { weekdays } = country.leave;
  const isCounted = (time: number) => weekdays.includes(new Date(time).getUTCDay());
  const isInside = (day: string) => part.from <= day && day < part.before;

  let days = 0;
  for (let day = 0; day < calendarDays(part); day++) {
    if (isCounted(midnight(part.from) + day * DAY_MS)) days++;
  }
  const usesLeave = (date: string) =>
    (part.figuresOn(date) ?? country.noProfile).publicHolidaysUseLeave;
  const publicDays = new Set(publicHolidays.filter(isInside));
  const leaveDays: CountedDays["leave"] = new Map();
  for (const { date, kind } of leave) {
    if (!isInside(date) || !isCounted(midnight(date))) continue;
    if (publicDays.has(date) && kind === "holiday" && !usesLeave(date)) continue;
    // Counts once, as leave.
    publicDays.delete(date);
    leaveDays.set(kind, (leaveDays.get(kind) ?? 0) + 1);
  }
  return { days, leave: leaveDays, publicHolidayDays: publicDays.size };
}

/** Touching parts of one contract at the same hours a week. */
export function stretchesOf<
  T extends Pick<ContractPart, "employmentId" | "minutesPerWeek" | "from" | "before">,
>(parts: readonly T[]): T[][] {
  const stretches: T[][] = [];
  for (const part of parts) {
    const stretch = stretches.at(-1);
    const last = stretch?.at(-1);
    if (
      last?.employmentId === part.employmentId &&
      last.minutesPerWeek === part.minutesPerWeek &&
      last.before === part.from
    )
      stretch!.push(part);
    else stretches.push([part]);
  }
  return stretches;
}

function stretchHours(
  stretch: readonly ContractPart[],
  count: (part: ContractPart) => CountedDays,
  country: CountryWorkRules,
): ContractHours["parts"] {
  const rounded = (days: number, publicHolidayDays: number) =>
    Math.round(unroundedMinutes(stretch[0]!.minutesPerWeek, days, publicHolidayDays, country));
  let contractDays = 0;
  let daysWithoutLeave = 0;
  let publicDays = 0;
  let asked = 0;
  const lines: { minutes: number }[] = [];
  const parts = stretch.map((part) => {
    const { days, publicHolidayDays, leave: leaveCounts } = count(part);
    const leave = [...leaveCounts].map(([kind, kindDays]) => ({
      kind,
      days: kindDays,
      minutes: rounded(kindDays, 0),
    }));
    const publicHoliday = { minutes: rounded(0, -publicHolidayDays) };
    lines.push(...leave, ...(publicHolidayDays ? [publicHoliday] : []));

    contractDays += days;
    daysWithoutLeave += leave.reduce((left, line) => left - line.days, days);
    publicDays += publicHolidayDays;
    const askedBefore = asked;
    asked = rounded(daysWithoutLeave, publicDays);
    return { part, minutes: asked - askedBefore, publicHolidayDays, publicHoliday, leave };
  });

  let rest = lines.reduce((left, line) => left - line.minutes, rounded(contractDays, 0) - asked);
  const shown = lines.filter((line) => line.minutes !== 0);
  for (const line of shown.length ? shown.reverse() : lines.slice(-1)) {
    const change = Math.max(rest, -line.minutes);
    line.minutes += change;
    rest -= change;
  }
  return parts.map(({ publicHoliday, ...line }) => ({
    ...line,
    publicHolidayMinutes: publicHoliday.minutes,
  }));
}

/** Moves what a part is below zero to its neighbour; the month itself stops at zero. */
function settleShortfalls(parts: ContractHours["parts"]): void {
  const own = parts.map(({ minutes }) => minutes);
  const move = (from: number, to: number) => {
    const short = Math.min(0, parts[from]!.minutes);
    parts[from]!.minutes -= short;
    parts[to]!.minutes += short;
  };
  for (let i = 0; i < parts.length - 1; i++) move(i, i + 1);
  for (let i = parts.length - 1; i > 0; i--) move(i, i - 1);

  let below = Math.max(0, -(parts[0]?.minutes ?? 0));
  for (const [index, line] of parts.entries()) {
    // Only the public holidays can bring a part below zero, so their line has this much to give.
    const cut = Math.min(below, Math.max(0, -own[index]!));
    line.publicHolidayMinutes -= cut;
    below -= cut;
    line.minutes = Math.max(0, line.minutes);
  }
}

export function contractHours(input: {
  parts: readonly ContractPart[];
  leave: readonly LeaveDay[];
  publicHolidays: readonly string[];
  country: CountryWorkRules;
}): ContractHours {
  const { leave, publicHolidays, country } = input;
  const count = (part: ContractPart) => countDays(part, leave, publicHolidays, country);
  const parts = stretchesOf(input.parts).flatMap((stretch) =>
    stretchHours(stretch, count, country),
  );
  settleShortfalls(parts);
  return { minutes: parts.reduce((total, { minutes }) => total + minutes, 0), parts };
}

export interface ShiftWork {
  setupMinutes?: number;
  cleanupMinutes?: number;
  setupNote?: string;
  cleanupNote?: string;
}

export function shiftWorkFits(
  { startsAt, endsAt }: { startsAt: string; endsAt: string },
  { setupMinutes = 0, cleanupMinutes = 0 }: ShiftWork,
) {
  return (
    [setupMinutes, cleanupMinutes].every((n) => typeof n === "number" && n >= 0 && n % 15 === 0) &&
    (setupMinutes + cleanupMinutes) * 60_000 <= Date.parse(endsAt) - Date.parse(startsAt)
  );
}

/** Each shift's minutes, by its id, without the break that does not count as work. */
export function plannedMinutes(
  shifts: readonly Pick<PlannedShift, "shiftId" | "personId" | "startsAt" | "endsAt">[],
  rule: CountryWorkRules["breakRule"],
  breakAtEndOf?: Set<string>,
): Map<string, number> {
  const minutes = new Map<string, number>();
  const time = (at: string) => Date.parse(at) / 60_000;
  const sorted = [...shifts].sort(
    (a, b) => a.personId.localeCompare(b.personId) || time(a.startsAt) - time(b.startsAt),
  );
  let stretch: string[] = [];
  let total = 0;
  for (const [index, shift] of sorted.entries()) {
    const length = time(shift.endsAt) - time(shift.startsAt);
    minutes.set(shift.shiftId, length);
    stretch.unshift(shift.shiftId);
    total += length;
    const next = sorted[index + 1];
    if (next?.personId === shift.personId && time(next.startsAt) === time(shift.endsAt)) continue;

    const hasBreak = total > rule.overMinutes && rule.minutes > 0;
    if (hasBreak) breakAtEndOf?.add(shift.shiftId);
    let left = !rule.counts && hasBreak ? rule.minutes : 0;
    for (const shiftId of stretch) {
      const planned = minutes.get(shiftId)!;
      minutes.set(shiftId, Math.max(0, planned - left));
      left = Math.max(0, left - planned);
    }
    stretch = [];
    total = 0;
  }
  return minutes;
}

export interface Run<T> {
  contracts: T[];
  startsOn: string;
  ending: string | null;
}

/** `contracts` in the order they start. */
export function runsOf<T extends { startDate: string; endDate: string | null }>(
  contracts: readonly T[],
): Run<T>[] {
  const runs: Run<T>[] = [];
  for (const contract of contracts) {
    const { startDate: startsOn, endDate: ending } = contract;
    const run = runs.at(-1);
    if (run?.ending && startsOn <= addDay(run.ending, 1)) {
      run.contracts.push(contract);
      run.ending = ending;
    } else runs.push({ contracts: [contract], startsOn, ending });
  }
  return runs;
}

export interface FirstClockIns {
  venue: string | null;
  person: string | null;
}
export function defaultDay(startsOn: string, first: FirstClockIns, today: string): string {
  if (first.venue !== null && startsOn > first.venue) return startsOn;
  return latest(startsOn, first.person ?? today);
}
export function earlierFigures(
  startsOn: string,
  first: FirstClockIns,
  today: string,
  saved: readonly { countFrom: string | null; holidayDays: number | null; at: string }[],
) {
  const countFromOf = (row?: (typeof saved)[number]) =>
    row?.countFrom
      ? latest(row.countFrom, first.venue ?? startsOn, startsOn)
      : defaultDay(startsOn, first, today);
  const before = saved.at(-1);
  const holidayDaysOf = (row: (typeof saved)[number] | undefined, year: number) =>
    row && Number((row.countFrom ?? countFromOf(row)).slice(0, 4)) === year
      ? row.holidayDays
      : null;
  /** Typing the days of a year anew replaces the corrections made of it until then. */
  const isReplaced = ({ holidayYear, at }: { holidayYear: number | null; at: string }) =>
    holidayYear !== null &&
    saved.some(
      (row, index) =>
        row.at >= at &&
        holidayDaysOf(row, holidayYear) !== holidayDaysOf(saved[index - 1], holidayYear),
    );
  return { countFrom: countFromOf(before), isReplaced };
}
