import { fullTimeMonths } from "./hours-year.js";
import { contractDates } from "./contract-dates.js";
import { longStretches } from "./long-stretch.js";
import { nightWarning } from "./night-minutes.js";
import { daysOff } from "./days-off.js";
import { daysInRow } from "./days-in-row.js";
import { limitBreaches, type LimitBreach } from "./limit-checks.js";
import { addDay, businessDayAt, type BusinessDayClock } from "@waitron/shared";
import { contractedWeekMinutes, contractParts, plannedMinutes } from "./contract-hours.js";
import { rulesOn } from "./work-rules.js";
import type { RuleSource, RulesOn, WorkRulesData } from "./work-rules.js";

/**
 * Every threshold comes from the caller's `WorkRulesData`; none is hard-coded here.
 *
 * Owner decision, 2026-08-02: breaches are advisory. The engine never throws, a breaching roster is
 * published anyway, and so the breach kinds are not registered error codes.
 */

/** `startsAt`/`endsAt` are absolute instants; each offset shifts its instant to local wall time. */
export interface PlannedShift {
  /** Omitted when the picker does not know the date, null for a new draft shift. */
  announcedAt?: string | null;
  shiftId: string;
  personId: string;
  /** The venue's business day the shift starts in; a shift counts wholly to it. */
  businessDay: string;
  startsAt: string;
  startsOffsetMinutes: number;
  endsAt: string;
  endsOffsetMinutes: number;
}

/** What every breach of one day says; `source` is where its limit comes from. */
interface DayBreach {
  personId: string;
  businessDay: string;
  source: RuleSource;
}

/** Rest is measured between working days, not between the same-day parts of a split shift.
 * `previousShiftId` ends the earlier working day; `shiftId` opens `businessDay`. */
export interface RestTooShortBreach
  extends DayBreach, Pick<PlannedShift, "startsAt" | "startsOffsetMinutes"> {
  kind: "rest_too_short";
  previousShiftId: string;
  shiftId: string;
  restMinutes: number;
  requiredMinutes: number;
}

export interface ExceedsDailyMaxBreach extends DayBreach {
  kind: "exceeds_daily_max";
  plannedMinutes: number;
  maxMinutes: number;
}

/** `weekStart` is the week's Monday. */
export interface ExceedsWeeklyMaxBreach {
  allowance?: { minutes: number; limitMinutes: number; source: RuleSource };
  extraMinutes?: number;
  kind: "exceeds_weekly_max";
  personId: string;
  weekStart: string;
  plannedMinutes: number;
  maxMinutes: number;
  source: RuleSource;
}

export interface SplitSegmentBreach extends DayBreach {
  kind: "split_segment_too_short" | "split_segment_too_long";
  shiftId: string;
  plannedMinutes: number;
  limitMinutes: number;
}
/** `gapMinutes` is negative when the shifts overlap. */
export interface SplitGapTooShortBreach extends DayBreach {
  kind: "split_gap_too_short";
  shiftId: string;
  gapMinutes: number;
  requiredMinutes: number;
}
export interface SplitGapTooLongBreach extends DayBreach {
  kind: "split_gap_too_long";
  shiftId: string;
  gapMinutes: number;
  maxMinutes: number;
}
export interface SplitNotAllowedBreach extends DayBreach {
  kind: "split_not_allowed";
  shiftId: string;
}
interface ShortNoticeBreach extends DayBreach {
  kind: "short_notice";
  shiftId: string;
  days: number;
  leastDays: number;
  published: boolean;
}

export type RosterBreach =
  | {
      kind: "part_time_year" | "paid_year";
      personId: string;
      weekStart: string;
      extraMinutes: number;
      maxMinutes: number;
      source: RuleSource;
    }
  | {
      kind: "full_time_month";
      personId: string;
      weekStart: string;
      month: string;
      minutes: number;
      fullTimeMinutes: number;
    }
  | ReturnType<typeof contractDates>[number]
  | ReturnType<typeof longStretches>[number]
  | ReturnType<typeof nightWarning>[number]
  | ReturnType<typeof daysOff>[number]
  | ReturnType<typeof daysInRow>[number]
  | LimitBreach
  | ShortNoticeBreach
  | RestTooShortBreach
  | ExceedsDailyMaxBreach
  | ExceedsWeeklyMaxBreach
  | SplitSegmentBreach
  | SplitGapTooShortBreach
  | SplitGapTooLongBreach
  | SplitNotAllowedBreach;
export type RosterBreachKind = RosterBreach["kind"];

export const MS_PER_MINUTE = 60_000;
const DAYS_PER_WEEK = 7;

export function minutesBetween(fromInstant: string, toInstant: string): number {
  return Math.round((Date.parse(toInstant) - Date.parse(fromInstant)) / MS_PER_MINUTE);
}

/** The Monday of the week a `YYYY-MM-DD` date falls in; a Sunday belongs to the previous Monday. */
export function weekStartOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDay(date, -((weekday + 6) % DAYS_PER_WEEK)); // Sun=0 → 6, Mon=1 → 0, …
}

/** One person's business day; `shifts` in order of start. */
interface Workday {
  personId: string;
  businessDay: string;
  shifts: PlannedShift[];
  plannedMinutes: number;
  /** `null` without a contract that day. */
  rules: RulesOn | null;
  /** Whether its week is one the caller asked for. */
  asked: boolean;
}

/** Each person's working days in order. */
function workdaysByPerson(
  shifts: readonly PlannedShift[],
  data: WorkRulesData,
  weeks: readonly string[],
  minutes: ReadonlyMap<string, number>,
): Workday[][] {
  const people = new Map<string, Map<string, Workday>>();
  const byStart = [...shifts].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  for (const shift of byStart) {
    const { personId, businessDay } = shift;
    const days = people.get(personId) ?? new Map<string, Workday>();
    people.set(personId, days);
    const day = days.get(businessDay) ?? {
      personId,
      businessDay,
      shifts: [],
      plannedMinutes: 0,
      rules: rulesOn(data, personId, businessDay),
      asked: weeks.includes(weekStartOf(businessDay)),
    };
    days.set(businessDay, day);
    day.shifts.push(shift);
    day.plannedMinutes += minutes.get(shift.shiftId)!;
  }
  return [...people.values()].map((days) =>
    [...days.values()].sort((a, b) => a.businessDay.localeCompare(b.businessDay)),
  );
}

/** Rest runs from a working day's last end to the next working day's first start. */
function checkRest(days: readonly Workday[]): RestTooShortBreach[] {
  const breaches: RestTooShortBreach[] = [];
  for (const [index, { personId, businessDay, shifts, rules, asked }] of days.entries()) {
    const before = days[index - 1];
    const requiredMinutes = rules?.figures?.minRestMinutes ?? null;
    if (before === undefined || rules === null || requiredMinutes === null) continue;
    if (!asked && !before.asked) continue;
    // A shift that starts earlier may end later.
    const previous = before.shifts.reduce((last, shift) =>
      Date.parse(shift.endsAt) > Date.parse(last.endsAt) ? shift : last,
    );
    const first = shifts[0]!;
    const restMinutes = minutesBetween(previous.endsAt, first.startsAt);
    if (restMinutes < requiredMinutes) {
      breaches.push({
        kind: "rest_too_short",
        personId,
        previousShiftId: previous.shiftId,
        shiftId: first.shiftId,
        startsAt: first.startsAt,
        startsOffsetMinutes: first.startsOffsetMinutes,
        businessDay,
        restMinutes,
        requiredMinutes,
        source: rules.source("minRestMinutes"),
      });
    }
  }
  return breaches;
}

function checkDay(days: readonly Workday[]): ExceedsDailyMaxBreach[] {
  const breaches: ExceedsDailyMaxBreach[] = [];
  for (const { personId, businessDay, plannedMinutes, rules, asked } of days) {
    const maxMinutes = rules?.figures?.maxDayMinutes ?? null;
    if (!asked || rules === null || maxMinutes === null || plannedMinutes <= maxMinutes) continue;
    breaches.push({
      kind: "exceeds_daily_max",
      personId,
      businessDay,
      plannedMinutes,
      maxMinutes,
      source: rules.source("maxDayMinutes"),
    });
  }
  return breaches;
}

export function weekContract(data: WorkRulesData, personId: string, weekStart: string) {
  let rules: RulesOn | null = null;
  for (let day = DAYS_PER_WEEK - 1; day >= 0 && rules === null; day -= 1) {
    rules = rulesOn(data, personId, addDay(weekStart, day));
  }
  if (!rules) return null;
  const { figures } = rules;
  return { rules, extra: figures === null ? 0 : figures.maxExtraWeekMinutes };
}

/** The most minutes `personId` may be planned for in the week, the contract's when both are equal. */
function weekLimit(
  data: WorkRulesData,
  personId: string,
  weekStart: string,
  asked: number | null,
  plannedMinutes: number,
  contribution: number,
  total: number,
): Pick<ExceedsWeeklyMaxBreach, "maxMinutes" | "source" | "extraMinutes" | "allowance"> | null {
  const contract = weekContract(data, personId, weekStart);
  if (!contract) return null;
  const { rules, extra } = contract;
  const profile = rules.figures?.maxWeekMinutes ?? null;
  if (extra !== null && asked !== null && rules.minutesPerWeek > 0) {
    const left = data.weekAllowanceMinutes?.[weekStart]?.[personId];
    const weeklyExtra = Math.max(0, plannedMinutes - asked);
    const allowed =
      extra + (left === undefined ? 0 : Math.max(0, weeklyExtra - contribution + left));
    const maxMinutes = asked + allowed;
    if (profile === null || maxMinutes <= profile) {
      const year = data.yearExtra?.[personId];
      return {
        maxMinutes,
        source: { kind: "contract" },
        ...(allowed ? { extraMinutes: allowed } : {}),
        ...(left !== undefined &&
          rules.fullTime &&
          year?.weekStart === weekStart &&
          year.limitMinutes !== null && {
            allowance: {
              minutes: total,
              limitMinutes: year.limitMinutes,
              source: rules.source("yearToleranceBasisPoints"),
            },
          }),
      };
    }
  }
  return profile === null ? null : { maxMinutes: profile, source: rules.source("maxWeekMinutes") };
}

function checkWeek(days: readonly Workday[], data: WorkRulesData): RosterBreach[] {
  const planned = new Map<string, number>();
  for (const { businessDay, plannedMinutes, asked } of days) {
    const weekStart = weekStartOf(businessDay);
    if (asked) planned.set(weekStart, (planned.get(weekStart) ?? 0) + plannedMinutes);
  }
  const { personId } = days[0]!;
  return [...planned].flatMap(([weekStart, plannedMinutes]) => {
    const parts = contractParts(data, personId, {
      start: weekStart,
      end: addDay(weekStart, DAYS_PER_WEEK),
    });
    const asked = contractedWeekMinutes(parts);
    const projection = data.yearExtra?.[personId];
    let contribution = Math.max(0, plannedMinutes - (asked ?? 0));
    let total = 0;
    if (projection?.weekStart === weekStart) {
      contribution = 0;
      total = projection.usedMinutes;
      for (const row of projection.months) {
        const minutes = days.reduce(
          (sum, day) =>
            weekStartOf(day.businessDay) === weekStart && day.businessDay.startsWith(row.month)
              ? sum + day.plannedMinutes
              : sum,
          0,
        );
        if (!minutes) continue;
        const over = Math.max(0, row.balance + minutes - row.planned);
        contribution += over - row.before;
        total += over - (row.planned ? Math.max(0, row.balance) : row.before);
      }
    }
    const limit = weekLimit(data, personId, weekStart, asked, plannedMinutes, contribution, total);
    const breaches: RosterBreach[] = [];
    if (limit !== null && plannedMinutes > limit.maxMinutes) {
      breaches.push({ kind: "exceeds_weekly_max", personId, weekStart, plannedMinutes, ...limit });
    }
    const paid = data.paidYear?.[personId];
    const year = paid ?? data.partTimeYear?.[personId];
    if (year?.weekStart === weekStart && asked !== null && (!paid || plannedMinutes > asked)) {
      const covered = paid ? (data.weekAllowanceMinutes?.[weekStart]?.[personId] ?? 0) : 0;
      const extraMinutes = year.usedMinutes + contribution - covered;
      const { maxMinutes, source } = year;
      if ((!paid || contribution > covered) && extraMinutes > maxMinutes)
        breaches.push({
          kind: paid ? "paid_year" : "part_time_year",
          personId,
          weekStart,
          extraMinutes,
          maxMinutes,
          source,
        });
    }
    return breaches;
  });
}

/** Shifts that touch or overlap are one stretch, named by its first shift. */
function checkSplit({ personId, businessDay, shifts, rules, asked }: Workday): RosterBreach[] {
  if (!asked || rules === null || rules.figures === null) return [];
  const { allowed, minPartMinutes, maxPartMinutes, minGapMinutes, maxGapMinutes } =
    rules.figures.split;
  const of = { personId, businessDay, source: rules.source("split") };
  const under = (ms: number, limit: number | null) => limit !== null && ms < limit * MS_PER_MINUTE;
  const over = (ms: number, limit: number | null) => limit !== null && ms > limit * MS_PER_MINUTE;

  const breaches: RosterBreach[] = [];
  const stretches: { shiftId: string; start: number; end: number }[] = [];
  for (const { shiftId, startsAt, endsAt } of shifts) {
    const start = Date.parse(startsAt);
    const end = Date.parse(endsAt);
    const previous = stretches.at(-1);
    if (previous === undefined) {
      stretches.push({ shiftId, start, end });
      continue;
    }
    const gap = start - previous.end;
    if (gap !== 0 && under(gap, minGapMinutes)) {
      const gapMinutes = Math.floor(gap / MS_PER_MINUTE);
      const requiredMinutes = minGapMinutes!;
      breaches.push({ ...of, kind: "split_gap_too_short", shiftId, gapMinutes, requiredMinutes });
    }
    if (over(gap, maxGapMinutes)) {
      const gapMinutes = Math.ceil(gap / MS_PER_MINUTE);
      const maxMinutes = maxGapMinutes!;
      breaches.push({ ...of, kind: "split_gap_too_long", shiftId, gapMinutes, maxMinutes });
    }
    if (gap > 0) stretches.push({ shiftId, start, end });
    else previous.end = Math.max(previous.end, end);
  }
  if (!allowed) {
    return stretches.slice(1).map(({ shiftId }) => ({ ...of, kind: "split_not_allowed", shiftId }));
  }
  if (stretches.length < 2) return breaches;
  for (const { shiftId, start, end } of stretches) {
    if (under(end - start, minPartMinutes)) {
      const plannedMinutes = Math.floor((end - start) / MS_PER_MINUTE);
      const limitMinutes = minPartMinutes!;
      breaches.push({
        ...of,
        kind: "split_segment_too_short",
        shiftId,
        plannedMinutes,
        limitMinutes,
      });
    }
    if (over(end - start, maxPartMinutes)) {
      const plannedMinutes = Math.ceil((end - start) / MS_PER_MINUTE);
      const limitMinutes = maxPartMinutes!;
      breaches.push({
        ...of,
        kind: "split_segment_too_long",
        shiftId,
        plannedMinutes,
        limitMinutes,
      });
    }
  }
  return breaches;
}

interface NoticeContext {
  clock: BusinessDayClock;
  today: string;
}

function checkNotice(
  { personId, businessDay, shifts, rules, asked }: Workday,
  { clock, today }: NoticeContext,
): ShortNoticeBreach[] {
  const leastDays = rules?.figures?.noticeDays ?? null;
  if (!asked || rules === null || leastDays === null) return [];
  const breaches: ShortNoticeBreach[] = [];
  for (const { shiftId, announcedAt } of shifts) {
    if (announcedAt === undefined) continue;
    const from = announcedAt === null ? today : businessDayAt(clock, new Date(announcedAt));
    const days = (Date.parse(businessDay) - Date.parse(from)) / 86_400_000;
    if (days >= 0 && days < leastDays) {
      breaches.push({
        kind: "short_notice",
        personId,
        businessDay,
        shiftId,
        days,
        leastDays,
        published: announcedAt !== null,
        source: rules.source("noticeDays"),
      });
    }
  }
  return breaches;
}

export function rosterWeeks(week: string) {
  return [-14, -7, 0, 7, 14].map((offset) => addDay(week, offset));
}

/** Include two weeks on either side for consecutive days and rests shared across a Monday. */
export function validateRoster(
  shifts: readonly PlannedShift[],
  options: {
    data: WorkRulesData;
    weeks: readonly string[];
    clock: BusinessDayClock;
    today?: string | undefined;
  },
): RosterBreach[] {
  const { data, weeks, clock, today } = options;
  const minutes = plannedMinutes(shifts, data.breakRule);
  const people = workdaysByPerson(shifts, data, weeks, minutes);
  return [
    ...shifts.flatMap((shift) => {
      const ownWeek = weeks.includes(weekStartOf(shift.businessDay));
      return limitBreaches(
        shift,
        data.limits,
        clock,
        ownWeek ? undefined : (day) => weeks.includes(weekStartOf(day)),
      );
    }),
    ...people.flatMap((days) => {
      const { personId } = days[0]!;
      const own = days.flatMap((day) => day.shifts);
      const lookup = (day: string) => rulesOn(data, personId, day);
      // Earlier weeks get first pick of a rest even when only the current week is displayed.
      const workedWeeks = [...new Set(days.map((day) => weekStartOf(day.businessDay)))];
      return [
        ...daysOff(personId, own, workedWeeks, clock, lookup, minutes).filter((b) =>
          weeks.includes(b.weekStart),
        ),
        ...daysInRow(personId, own, weeks, lookup),
        ...longStretches(personId, own, lookup).filter((b) =>
          weeks.includes(weekStartOf(b.businessDay)),
        ),
        ...days
          .filter((day) => day.asked)
          .flatMap(({ shifts, rules }) =>
            shifts.flatMap((shift) => [
              ...contractDates(shift, data.contracts),
              ...nightWarning(shift, rules, clock),
            ]),
          ),
      ];
    }),
    ...people.flatMap(checkRest),
    ...people.flatMap(checkDay),
    ...people.flatMap((days) => checkWeek(days, data)),
    ...people.flatMap((days) => {
      const { personId } = days[0]!;
      const months = (data.partTimeMonths?.[personId] ?? []).flatMap((row) => {
        const planned = days.reduce(
          (total, day) =>
            day.asked &&
            day.rules?.fullTime === false &&
            day.businessDay.startsWith(row.month) &&
            weekStartOf(day.businessDay) === row.weekStart
              ? total + day.plannedMinutes
              : total,
          0,
        );
        return planned ? [{ ...row, minutes: row.minutes + planned }] : [];
      });
      return fullTimeMonths(months).map((row) => ({
        ...row,
        personId,
        kind: "full_time_month" as const,
      }));
    }),
    ...people.flat().flatMap(checkSplit),
    ...(today === undefined
      ? []
      : people.flat().flatMap((day) => checkNotice(day, { clock, today }))),
  ];
}
