import type { CountryWorkRules } from "@waitron/country";
import { addDay } from "@waitron/shared";
import type { Period } from "./projection.js";
import type { PlannedShift } from "./roster-validation.js";
import type { AbsenceKind } from "./schema/absences.js";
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
const earliest = (...days: string[]) => days.reduce((a, b) => (a < b ? a : b));
const latest = (...days: string[]) => days.reduce((a, b) => (a > b ? a : b));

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
      const rules = rulesOn({ ...data, contracts: [contract] }, personId, addDay(before, -1))!;
      const { termsId, minutesPerWeek } = rules;
      parts.push({ employmentId, termsId, from, before, minutesPerWeek, rules });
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
  const { publicHolidaysUseLeave } = part.rules.figures ?? country.noProfile;
  const publicDays = new Set(publicHolidays.filter(isInside));
  const leaveDays: CountedDays["leave"] = new Map();
  for (const { date, kind } of leave) {
    if (!isInside(date) || !isCounted(midnight(date))) continue;
    if (publicDays.has(date) && kind === "holiday" && !publicHolidaysUseLeave) continue;
    // Counts once, as leave.
    publicDays.delete(date);
    leaveDays.set(kind, (leaveDays.get(kind) ?? 0) + 1);
  }
  return { days, leave: leaveDays, publicHolidayDays: publicDays.size };
}

/** Touching parts of one contract at the same hours a week. */
function stretchesOf(parts: readonly ContractPart[]): ContractPart[][] {
  const stretches: ContractPart[][] = [];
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
  // Gives each part what it adds to the rounded sum, so the parts add up to one rounding.
  const runningSum = () => {
    let days = 0;
    let publicDays = 0;
    const rounded = () =>
      Math.round(unroundedMinutes(stretch[0]!.minutesPerWeek, days, publicDays, country));
    return (moreDays: number, morePublicDays: number) => {
      const before = rounded();
      days += moreDays;
      publicDays += morePublicDays;
      return rounded() - before;
    };
  };
  const contractSum = runningSum();
  const askedSum = runningSum();
  const publicHolidaySum = runningSum();
  const leaveSums = new Map<AbsenceKind, ReturnType<typeof runningSum>>();

  const lines: { minutes: number }[] = [];
  let left = 0;
  const parts = stretch.map((part) => {
    const { days, publicHolidayDays, leave: leaveCounts } = count(part);
    let leaveDays = 0;
    const leave = [...leaveCounts].map(([kind, kindDays]) => {
      leaveDays += kindDays;
      const leaveSum = leaveSums.get(kind) ?? runningSum();
      leaveSums.set(kind, leaveSum);
      return { kind, days: kindDays, minutes: leaveSum(kindDays, 0) };
    });
    const publicHoliday = { minutes: publicHolidaySum(0, -publicHolidayDays) };
    lines.push(...leave, ...(publicHolidayDays ? [publicHoliday] : []));
    const minutes = askedSum(days - leaveDays, publicHolidayDays);
    left += contractSum(days, 0) - minutes;
    return { part, minutes, publicHolidayDays, publicHoliday, leave };
  });

  const last = lines.filter((line) => line.minutes !== 0).at(-1) ?? lines.at(-1);
  if (last !== undefined) last.minutes += lines.reduce((rest, line) => rest - line.minutes, left);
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

/** Each shift's minutes, by its id, without the break that does not count as work. */
export function plannedMinutes(
  shifts: readonly PlannedShift[],
  rule: CountryWorkRules["breakRule"],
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

    let left = !rule.counts && total > rule.overMinutes ? rule.minutes : 0;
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
