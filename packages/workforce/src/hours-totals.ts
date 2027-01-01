import type { CountryWorkRules } from "@waitron/country";
import { readVenueClock, type Transaction } from "@waitron/db";
import { addDay, businessDayAt, businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import { readHolidays } from "@waitron/venue-service";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { readContractPay } from "./contract-pay.js";
import { extraHour, holidayDayPay, hoursInYear, roundCents } from "./work-cost.js";
import { readApprovedLeave, type ApprovedDay } from "./approved-leave.js";
import {
  contractedWeekMinutes,
  contractHours,
  calendarDays,
  unroundedMinutes,
  contractParts,
  defaultDay,
  earlierFigures,
  type FirstClockIns,
  earliest,
  latest,
  plannedMinutes,
  runsOf,
  type Run as ContractRun,
} from "./contract-hours.js";
import type { ContractHours } from "./contract-hours.js";
import { closedPayrollTotals, combineChanges, payrollAdjustments } from "./hours-totals-payroll.js";
import { hoursDifferences } from "./hours-differences.js";
import { difference, hoursOwed, payrollMonth, totalHours } from "./hours-owed.js";
import type {
  GivenMonth,
  HoursOwed,
  HoursOwedInput,
  MonthlyExtras,
  OwedMonth,
} from "./hours-owed.js";
import {
  dayInRun,
  holidayCalculation,
  holidayBalances,
  runYear,
  yearParts,
  previewHoliday,
  type HolidayChange,
} from "./hours-totals-year.js";
import type { HolidayBooking, PersonMonth, PersonTotals, RunTotals } from "./hours-totals-types.js";
import { fullTimeMonths, hasAllowance, monthsInYear, sum, yearLimits } from "./hours-year.js";
import { nightMinutes } from "./night-minutes.js";
import type { ClosingPayroll, SavedPayroll } from "./payroll-months.js";
import { readClosureDates, readSavedPayroll, readPayrollSources } from "./pay-period-reads.js";
import { readPaidBreakPolicy, resolvePayPeriod } from "./pay-periods.js";
import { groupByPerson, type Period } from "./projection.js";
import { entryDate } from "./record-period.js";
import type { PaidBreakPolicy } from "./ruleset.js";
import { publishedShifts } from "./schedule-reads.js";
import type { AbsenceKind } from "./schema/absences.js";
import {
  balanceCorrections,
  beforeWaitron,
  employments,
  payrollAdditions,
  payrollMonths,
  rosterVersions,
  timeOffChoices,
} from "./schema/index.js";
import { readCountryWork, readWorkRules } from "./work-rules-read.js";
import { rulesOn, type WorkRulesData } from "./work-rules.js";
import { readWorkedDays, type WorkedDays } from "./worked-days.js";

type Contract = WorkRulesData["contracts"][number];
type Run = ContractRun<Contract>;
interface DayMinutes {
  date: string;
  minutes: number;
}
type Choices = Awaited<ReturnType<typeof readChoices>>;
export interface CountedRun extends Run, Omit<Choices, "before"> {
  countFrom: string;
  /** What was saved last of the time before Waitron. */
  before: Choices["before"][number] | undefined;
}
/** One run's part of a month, from the day counting starts. */
export interface RunMonth extends OwedMonth {
  hours: ContractHours;
}
export interface Person {
  personId: string;
  runs: CountedRun[];
  worked: (DayMinutes & { startedAt: string; night: () => number })[];
  rota: DayMinutes[];
  leave: ApprovedDay[];
}
export interface Venue {
  bookings?: HolidayBooking[];
  closing?: ClosingPayroll;
  sources?: SavedPayroll["sources"];
  data: WorkRulesData;
  country: CountryWorkRules;
  publicHolidays: string[];
  holidayBounds: ReturnType<typeof businessDayBounds>[];
  /** When each closed month closed. */
  closedAt: ReadonlyMap<string, string>;
  /** The month after the last closed one. */
  oldestOpen: string | null;
  rotaUntil: string | null;
  today: string;
}

export const monthOf = (day: string) => day.slice(0, 7);
export const periodOf = (month: string): Period =>
  resolvePayPeriod({ frequency: "monthly", anchorDate: null }, `${month}-01`);
/** The closings that are exactly one calendar month, by month. */
export const closedMonths = (closures: Awaited<ReturnType<typeof readClosureDates>>) =>
  new Map(
    closures.flatMap((closure) => {
      const month = monthOf(closure.start);
      const { start, end } = periodOf(month);
      return closure.start === start && closure.end === end ? [[month, closure] as const] : [];
    }),
  );
const minutesIn = (days: readonly DayMinutes[], from: string, before: string) =>
  sum(days, ({ date, minutes }) => (from <= date && date < before ? minutes : 0));
const hasEnded = ({ ending }: Pick<Run, "ending">, today: string) =>
  ending !== null && ending < today;

/**
 * Whether a run has anything on this payroll or has ended with something left to settle:
 * hours owed, or holidays left or not known.
 */
export function hasToSettle(
  run: RunTotals,
  today: string,
  scope: "listed" | "outstanding" = "listed",
): boolean {
  const { extra, changes } = run.payroll;
  const onPayroll = [...Object.values(extra), ...Object.values(changes), run.payrollHolidayDays];
  if (
    scope === "listed" &&
    (run.payrollChanges?.length || onPayroll.some((amount) => amount !== 0))
  )
    return true;
  if (!hasEnded(run, today)) return false;
  // A run that ended before counting starts gave Waitron nothing to settle.
  if (run.countFrom > run.ending!) return false;
  const { owed, holidays } = run;
  return owed.totalMinutes > 0 || holidays.left > 0 || holidays.unknown !== null;
}

function inOrder<T extends Run>(runs: readonly T[], today: string): T[] {
  const running = (run: T) => !hasEnded(run, today) && run.startsOn <= today;
  return [
    ...runs.filter(running),
    ...runs.filter((run) => hasEnded(run, today)).reverse(),
    ...runs.filter((run) => !hasEnded(run, today) && !running(run)),
  ];
}

function firstClockIns(worked: ReadonlyMap<string, WorkedDays>) {
  const days = [...worked.values()].flatMap(({ firstClockIn }) => firstClockIn ?? []);
  const venue = days.length > 0 ? earliest(...days) : null;
  return (personId?: string): FirstClockIns => ({
    venue,
    person: personId === undefined ? null : (worked.get(personId)?.firstClockIn ?? null),
  });
}

/** The day a person's hours count from when nobody chose one. */
export async function defaultCountFrom(
  tx: Transaction,
  { personId, contractStart, now }: { personId: string; contractStart: string; now: Date },
): Promise<string> {
  const policy = await readPaidBreakPolicy(tx);
  const worked = await readWorkedDays(tx, policy, await readClosureDates(tx));
  const today = businessDayAt(await readVenueClock(tx), now);
  return defaultDay(contractStart, firstClockIns(worked)(personId), today);
}

export const givenMonth = (row: typeof payrollMonths.$inferSelect): GivenMonth => ({
  month: monthOf(row.month),
  extra: {
    partTimeMinutes: row.extraPartTimeMinutes,
    fullTimeMinutes: row.extraFullTimeMinutes,
  },
  changes: {
    partTimeMinutes: row.changesPartTimeMinutes,
    fullTimeMinutes: row.changesFullTimeMinutes,
  },
});

async function readChoices(
  tx: Transaction,
  personIds: readonly string[] | undefined,
  at: (instant: string) => string,
) {
  const rowsOf = async <
    T extends
      | typeof beforeWaitron
      | typeof payrollAdditions
      | typeof timeOffChoices
      | typeof balanceCorrections
      | typeof payrollMonths,
  >(
    table: T,
  ) => {
    const contracts = tx
      .select({ id: employments.id })
      .from(employments)
      .where(inArray(employments.personId, [...(personIds ?? [])]));
    const rows = await tx
      .select()
      .from(table)
      .where(personIds && inArray(table.employmentId, contracts))
      .orderBy(asc(table.createdAt), sql`rowid`);
    return rows.map((row) => {
      const instant = at(row.createdAt);
      return { ...row, at: instant, on: instant.slice(0, 10) };
    });
  };
  return {
    before: await rowsOf(beforeWaitron),
    payroll: await rowsOf(payrollAdditions),
    kept: await rowsOf(timeOffChoices),
    corrections: await rowsOf(balanceCorrections),
    given: await rowsOf(payrollMonths),
  };
}

/** The last day of the published weeks that follow each other from today. */
async function readRotaUntil(tx: Transaction, today: string): Promise<string | null> {
  const weeks = await tx
    .select({ start: rosterVersions.periodStart, end: rosterVersions.periodEnd })
    .from(rosterVersions)
    .where(and(eq(rosterVersions.status, "published"), gte(rosterVersions.periodEnd, today)))
    .orderBy(asc(rosterVersions.periodStart));
  let until: string | null = null;
  for (const { start, end } of weeks) {
    if (start > (until === null ? today : addDay(until, 1))) break;
    until = until === null ? end : latest(until, end);
  }
  return until;
}

/**
 * What is still on one person's rota, by day. The hours since an open clock-in are not among those
 * worked, so a shift being worked counts here until they clock out, less what was clocked in it before
 * a pause. One they already left counts nothing.
 */
function rotaLeft(
  shifts: readonly (Awaited<ReturnType<typeof publishedShifts>>[number]["shift"] & {
    personId: string;
  })[],
  worked: WorkedDays | undefined,
  { now, today, breakRule }: { now: Date; today: string } & Pick<WorkRulesData, "breakRule">,
): DayMinutes[] {
  const planned = plannedMinutes(
    shifts.map((shift) => ({ ...shift, shiftId: shift.id })),
    breakRule,
  );
  const yesterday = addDay(today, -1);
  const sessions = worked?.sessions.filter(({ workDate }) => workDate >= yesterday) ?? [];
  const compared = hoursDifferences({
    rota: shifts,
    sessions,
    open: worked?.open,
    now: now.getTime(),
  });
  /** By shift, whether it is being worked. */
  const left = new Map<unknown, boolean>();
  for (const { rota, adjoining = [], startedAt, endedAt } of Object.values(compared).flatMap(
    (day) => day.shifts,
  )) {
    if (endedAt === null)
      for (const shift of [rota, ...adjoining]) left.set(shift, startedAt !== null);
  }
  const clockedIn = (shift: Record<"startsAt" | "endsAt", string>) =>
    sum(sessions, ({ startedAt, endedAt, workedMinutes }) => {
      const from = Math.max(Date.parse(startedAt), Date.parse(shift.startsAt));
      const until = Math.min(Date.parse(endedAt), Date.parse(shift.endsAt));
      return Math.max(0, Math.min(workedMinutes, Math.floor((until - from) / 60_000)));
    });
  return shifts.flatMap((shift) => {
    const date = entryDate({ eventAt: shift.startsAt, offsetMinutes: shift.startsOffsetMinutes });
    const isWorked = left.get(shift);
    const isAhead = date >= today && Date.parse(shift.endsAt) > now.getTime();
    if (isWorked === undefined || !(isWorked || isAhead)) return [];
    return [{ date, minutes: Math.max(0, planned.get(shift.id)! - clockedIn(shift)) }];
  });
}

function runMonth(
  { data, country, publicHolidays, closedAt }: Venue,
  { personId, worked, rota, leave }: Person,
  { contracts, countFrom, given }: CountedRun,
  month: string,
  allowanceMonths: number,
): RunMonth {
  const { start, end } = periodOf(month);
  const period = { start: latest(start, countFrom), end };
  const parts = contractParts({ ...data, contracts }, personId, period);
  const hours = contractHours({ parts, leave, publicHolidays, country });
  return {
    month,
    closedAt: closedAt.get(month) ?? null,
    hours,
    parts: hours.parts.map(({ part, minutes }) => {
      const { employmentId, from, before, minutesPerWeek, rules } = part;
      const saved = given.find(
        (row) => row.employmentId === employmentId && row.month === start,
      )?.allowanceByDate;
      // An earlier first clock-in can extend the first part back to the start of the month.
      const dates = saved && Object.keys(saved).sort();
      const effective = dates?.filter((day) => day <= from).at(-1) ?? dates?.[0];
      return {
        employmentId,
        from,
        before,
        fullTime: rules.fullTime,
        minutesPerWeek,
        rules: rules.figures ?? country.noProfile,
        // A renewal changes the open months' share. Recalculate corrected hours against the
        // limit in force when payroll closed, including a limit of zero.
        allowanceMinutes:
          saved && effective
            ? saved[effective]!
            : yearLimits(rules, country, allowanceMonths).allowanceMinutes,
        workedMinutes: minutesIn(worked, from, before),
        rotaMinutes: minutesIn(rota, from, before),
        contractMinutes: minutes,
      };
    }),
  };
}

function runPayroll(
  {
    closedAt,
    oldestOpen,
    closing,
    sources,
  }: Pick<Venue, "closedAt" | "oldestOpen" | "closing" | "sources">,
  run: CountedRun,
  { paid }: HoursOwed,
  month: string,
): Pick<RunTotals, "payroll" | "payrollChanges"> {
  if (closedAt.has(month) && !closing) {
    const rows = run.given.map(givenMonth).filter((row) => row.month === month);
    return {
      payroll: {
        extra: totalHours(rows.map((row) => row.extra)),
        changes: totalHours(rows.map((row) => row.changes)),
      },
    };
  }
  const isClosed = (other: string) => closedAt.has(other);
  const carry = closing || month === oldestOpen;
  const carried: NonNullable<RunTotals["payrollChanges"]> = [];
  const { start, end } = periodOf(month);
  const parts = run.contracts.map(({ employmentId, startDate, endDate }) => {
    const own = (row: { employmentId: string }) => row.employmentId === employmentId;
    const earned = paid.filter(own);
    const given = run.given.filter(own).map(givenMonth);
    const part = payrollMonth({ month, isClosed, paid: earned, given });
    const { extra, changes } = part;
    if (
      closing &&
      ((startDate < end && (endDate ?? start) >= start) ||
        [...Object.values(extra), ...Object.values(changes)].some((n) => n !== 0))
    ) {
      closing.rows.push({
        employmentId,
        month: start,
        allowanceByDate: {},
        extraPartTimeMinutes: extra.partTimeMinutes,
        extraFullTimeMinutes: extra.fullTimeMinutes,
        changesPartTimeMinutes: changes.partTimeMinutes,
        changesFullTimeMinutes: changes.fullTimeMinutes,
      });
    }
    if (carry) {
      const prior = sources?.filter(own) ?? [];
      for (const change of payrollAdjustments(month, isClosed, earned, given, prior)) {
        closing?.sources.push({ employmentId, ...change });
        carried.push(change);
      }
    }
    return part;
  });
  const payrollChanges = combineChanges(carried);
  return {
    payroll: {
      extra: totalHours(parts.map((p) => p.extra)),
      changes: totalHours(carry ? parts.map((p) => p.changes) : []),
    },
    ...(payrollChanges.length && { payrollChanges }),
  };
}

function paidYear(
  venue: Venue,
  run: CountedRun,
  owed: HoursOwed,
  month: string,
  terms: ReturnType<typeof rulesOn>,
  current: RunTotals["payroll"],
): RunTotals["paidYear"] {
  const year = Number(month.slice(0, 4));
  const parts = contractParts(
    { ...venue.data, contracts: run.contracts },
    run.contracts[0]!.personId,
    {
      start: year + "-01-01",
      end: year + 1 + "-01-01",
    },
  ).filter((part) => part.rules.fullTime);
  if (!parts.length) return undefined;
  const fullTime = terms?.fullTime ? terms : parts.at(-1)!.rules;
  const limit = (fullTime.figures ?? venue.country.noProfile).maxPaidYearMinutes;
  if (limit === null) return undefined;
  const months = sum(parts, (part) => monthsInYear(year, part.from, part.before));
  let minutes = owed.overdueByYear.get(year) ?? 0;
  for (let n = 1; n <= 12; n++) {
    const key = `${year}-${String(n).padStart(2, "0")}`;
    const { extra, changes } =
      key === venue.closing?.month
        ? current
        : runPayroll(
            { closedAt: venue.closedAt, oldestOpen: venue.closing ? null : venue.oldestOpen },
            run,
            owed,
            key,
          ).payroll;
    minutes += extra.fullTimeMinutes + changes.fullTimeMinutes;
  }
  const source = fullTime.source("maxPaidYearMinutes");
  return {
    ...(source.kind === "person" && { custom: true }),
    ...(source.kind === "profile" && { profile: source.name }),
    year,
    minutes,
    limitMinutes: Math.round((limit * months) / 12),
  };
}

function runTotals(
  venue: Venue,
  person: Person,
  run: CountedRun,
  asked: string,
): { totals: RunTotals; month: RunMonth; counted: RunMonth[]; extraWorked: MonthlyExtras } {
  const { data, country, today } = venue;
  const { contracts, startsOn, ending, countFrom, before } = run;
  const rulesAt = (day: string) =>
    rulesOn({ ...data, contracts }, person.personId, dayInRun(run, day));
  const termsOn = (day: string) => {
    const terms = rulesAt(day);
    const { extraHours, makeUpMonths } = terms?.figures ?? country.noProfile;
    const { backMinutesPerHour } = extraHours;
    return { backMinutesPerHour, makeUpMonths };
  };
  /** By the contract the hours are stored under, which need not be the one in force on `day`. */
  const isFullTime = (employmentId: string, day: string) => {
    const contract = contracts.find((row) => row.employmentId === employmentId)!;
    const own = { startsOn: contract.startDate, ending: contract.endDate };
    const terms = rulesOn({ ...data, contracts: [contract] }, person.personId, dayInRun(own, day));
    return terms?.fullTime ?? false;
  };

  const months: RunMonth[] = [];
  const year = asked.slice(0, 4);
  const end = latest(monthOf(today), `${year}-12`);
  let month = earliest(monthOf(countFrom), `${year}-01`);
  const eligible = new Map<number, number>();
  for (; month <= end; month = monthOf(periodOf(month).end)) {
    const y = Number(month.slice(0, 4));
    if (!eligible.has(y)) {
      const parts = yearParts({ ...data, contracts }, person.personId, {
        start: y + "-01-01",
        end: y + 1 + "-01-01",
      });
      eligible.set(
        y,
        sum(parts, (part) =>
          hasAllowance(part.rules, country) ? monthsInYear(y, part.from, part.before) : 0,
        ),
      );
    }
    months.push(runMonth(venue, person, run, month, eligible.get(y)!));
  }
  const last = monthOf(earliest(today, ending ?? today));
  const counted = months.filter(({ month }) => monthOf(countFrom) <= month && month <= last);

  const extraWorked: MonthlyExtras = new Map();
  const input: HoursOwedInput = {
    today,
    ending,
    rotaUntil: venue.rotaUntil,
    before: before?.owedMinutes
      ? {
          employmentId: before.employmentId,
          minutes: before.owedMinutes,
          by: before.owedBy!,
          backMinutesPerHour: termsOn(countFrom).backMinutesPerHour,
          fullTime: isFullTime(before.employmentId, countFrom),
        }
      : null,
    months: counted,
    payroll: run.payroll.flatMap((row) => {
      const { id, employmentId, at, minutes: workedMinutes, answersQuestion, removedAt } = row;
      if (workedMinutes === null || removedAt !== null) return [];
      const { makeUpMonths } = termsOn(row.on);
      const fullTime = isFullTime(employmentId, row.on);
      const month = monthOf(row.month);
      const hours = { employmentId, fullTime, workedMinutes };
      return [{ id, at, month, ...hours, answersQuestion, makeUpMonths }];
    }),
    kept: run.kept.map(({ at, month }) => ({ at, month: monthOf(month) })),
    corrections: run.corrections.flatMap(
      ({ id, employmentId, at, on, side, takeBy: by, ...row }) => {
        if (side === "holidays") return [];
        const changeMinutes = row.toAmount - row.fromAmount;
        const correction = { id, employmentId, at, side, changeMinutes, by, month: monthOf(on) };
        return [{ ...correction, ...termsOn(on), fullTime: isFullTime(employmentId, on) }];
      },
    ),
  };
  const owed = hoursOwed(input, extraWorked);
  // Open months count only hours already worked. Payroll has yet to settle them.
  let short = sum(owed.makeUp, (entry) => entry.minutes);
  for (const { month, parts } of counted) {
    if (extraWorked.has(month)) continue;
    const worked = sum(parts, (part) => difference({ ...part, rotaMinutes: 0 }));
    const over = Math.max(0, worked - short);
    short = Math.max(0, short - worked);
    extraWorked.set(month, { over, counted: over });
  }
  return {
    extraWorked,
    counted,
    month: months.find(({ month }) => month === asked)!,
    totals: {
      employmentIds: contracts.map(({ employmentId }) => employmentId),
      startsOn,
      ending,
      countFrom,
      owed,
      ...runPayroll(venue, run, owed, asked),
      payrollHolidayDays: sum(run.payroll, (row) =>
        row.removedAt === null && monthOf(row.month) === asked ? (row.days ?? 0) : 0,
      ),
      ...runYear(venue, person, run, {
        extraWorked,
        asked,
        counted,
        months,
        rulesAt,
        allowanceMonths: eligible.get(Number(year))!,
      }),
    },
  };
}

function personMonth(
  venue: Venue,
  person: Pick<Person, "personId" | "worked" | "rota">,
  month: string,
  runs: readonly { totals: RunTotals; month: RunMonth }[],
): PersonMonth {
  const { start, end } = periodOf(month);
  const { worked, rota } = person;
  const both = [...worked, ...rota];
  const counted = runs.map((run) => run.month);
  const parts = counted.flatMap((run) => run.parts);
  const lines = counted.flatMap(({ hours }) => hours.parts);

  const leave = new Map<AbsenceKind, PersonMonth["leave"][number]>();
  for (const { kind, days, minutes } of lines.flatMap((line) => line.leave)) {
    const old = leave.get(kind) ?? { kind, days: 0, minutes: 0 };
    leave.set(kind, { kind, days: old.days + days, minutes: old.minutes + minutes });
  }
  const publicHolidays = {
    days: sum(lines, (line) => line.publicHolidayDays),
    minutes: sum(lines, (line) => line.publicHolidayMinutes),
  };
  const hasHours = ({ minutesPerWeek }: { minutesPerWeek: number }) => minutesPerWeek > 0;
  const inParts = (
    days: readonly DayMinutes[],
    list: readonly { from: string; before: string; minutesPerWeek: number }[],
  ) => sum(list.filter(hasHours), ({ from, before }) => minutesIn(days, from, before));
  const contracts = contractParts(venue.data, person.personId, { start, end });
  const workedUnderHours = inParts(worked, contracts);
  const rotaUnderHours = inParts(rota, contracts);
  const workedMinutes = minutesIn(worked, start, end);
  const rotaMinutes = minutesIn(rota, start, end);
  const payrollChanges = combineChanges(runs.flatMap(({ totals }) => totals.payrollChanges ?? []));
  return {
    month,
    nightWorkedMinutes: Math.round(
      sum(worked, (row) => (start <= row.date && row.date < end ? row.night() : 0)),
    ),
    rotaUntil:
      venue.closedAt.has(month) || !venue.rotaUntil || venue.rotaUntil < start
        ? null
        : earliest(venue.rotaUntil, addDay(end, -1)),
    ...(payrollChanges.length && { payrollChanges }),
    partTimePayrollMinutes: sum(runs, ({ totals }) => totals.payroll.extra.partTimeMinutes),
    payrollMinutes: sum(runs, ({ totals }) => {
      const { extra } = totals.payroll;
      return extra.partTimeMinutes + extra.fullTimeMinutes;
    }),
    payrollDays: sum(runs, ({ totals }) => totals.payrollHolidayDays),
    workedMinutes,
    // The record selects sessions by work date. Holiday rates follow the venue's day change.
    publicHolidayWorkedMinutes: sum(worked, ({ date, startedAt, minutes }) =>
      start <= date &&
      date < end &&
      venue.holidayBounds.some(({ startAt, endAt }) => startAt <= startedAt && startedAt < endAt)
        ? minutes
        : 0,
    ),
    rotaMinutes,
    contractMinutes:
      sum(lines, ({ minutes }) => minutes) +
      publicHolidays.minutes +
      sum([...leave.values()], ({ minutes }) => minutes),
    publicHolidays,
    leave: [...leave.values()],
    differenceMinutes: parts.some(hasHours) ? sum(parts, difference) : null,
    beforeCountFromMinutes: workedUnderHours + rotaUnderHours - inParts(both, parts),
    withoutHoursMinutes: workedMinutes - workedUnderHours,
    withoutHoursRotaMinutes: rotaMinutes - rotaUnderHours,
  };
}

/** The business day, then the instant for the order inside it. */
function dayAndInstant(clock: BusinessDayClock) {
  return (instant: string) => {
    const date = new Date(instant);
    return `${businessDayAt(clock, date)}T${date.toISOString()}`;
  };
}

/**
 * What each person worked in `month`, and the hours each run of their contracts is owed today.
 * Without `personIds`: whoever has a contract day or worked in the month; once it is closed, whoever
 * was listed at the close; and while it is open, whoever has something on its payroll or,
 * after counting started, left with hours owed or holidays left or not known.
 */
export async function readHoursTotals(
  tx: Transaction,
  input: {
    /** "2026-12" */
    month: string;
    personIds?: readonly string[];
    bookings?: HolidayBooking[];
    onClosingParts?: (parts: OwedMonth["parts"]) => void;
    includePayrollPrices?: boolean;
    includeRemovable?: boolean;
    paidYearMonth?: string;
    /** A choice on a future renewal would prevent the manager from cancelling it. */
    omitFutureRenewals?: boolean;
    now: Date;
    policy: PaidBreakPolicy | null;
  },
): Promise<PersonTotals[]> {
  return (await readHoursHistory(tx, input)).totals(input.month);
}

export async function previewHolidays(
  tx: Transaction,
  requests: readonly { personId: string; startsOn: string; endsOn: string }[],
  now: Date,
  today: string,
) {
  const month = monthOf(latest(today, ...requests.map((row) => row.endsOn)));
  const personIds = [...new Set(requests.map((row) => row.personId))];
  const policy = await readPaidBreakPolicy(tx);
  const { venue, persons } = await totalsData(tx, { month, personIds, now, policy }, true);
  const byId = new Map(persons.map((person) => [person.personId, person]));
  return requests.map((request) => holidayBalances(venue, byId.get(request.personId)!, request));
}

export async function readHoursHistory(
  tx: Transaction,
  input: Parameters<typeof readHoursTotals>[1] & {
    fromMonth?: string;
    closing?: ClosingPayroll;
    holidayChange?: HolidayChange;
  },
) {
  return (await totalsData(tx, input)).history;
}

function hasBooking(run: Run, bookings?: readonly HolidayBooking[]) {
  return bookings?.some(
    ({ startsOn, endsOn }) =>
      endsOn >= run.startsOn && (run.ending === null || startsOn <= run.ending),
  );
}

export async function readSeasonContracts(
  tx: Transaction,
  year: number,
  now: Date,
  periods: readonly { start: string; end: string }[],
) {
  const { venue, persons } = await totalsData(tx, {
    month: year + "-12",
    now,
    policy: await readPaidBreakPolicy(tx),
  });
  const { country, publicHolidays, data } = venue;
  const people = persons.flatMap((person) => {
    const { personId, leave } = person;
    const holidays = { used: 0, total: 0, carried: 0 };
    let missing: { unknown: number; countFrom: string } | undefined;
    const known: { since?: string } = {};
    const runs = person.runs.filter(
      ({ startsOn, ending, countFrom }) =>
        countFrom <= year + "-12-31" &&
        startsOn <= year + "-12-31" &&
        (!ending || ending >= year + "-01-01"),
    );
    if (!runs.length) return [];
    let contractMinutes = 0;
    let limitMinutes: number | null = null;
    let ordinaryMinutes = 0;
    let extraMinutes = 0;
    const partTime = new Map<string, number>();
    let paidOnly = true;
    const current: { balance?: Pick<HoursOwed, "totalMinutes" | "owed"> } = {};
    const contracts = runs.flatMap((run) => {
      const { contracts } = run;
      const annual = yearParts({ ...data, contracts }, personId, {
        start: year + "-01-01",
        end: year + 1 + "-01-01",
      });
      let runMinutes = 0;
      for (const { from, before, rules } of annual) {
        if (
          (rules.figures ?? country.noProfile).extraHours.kind !== "paid" ||
          hasAllowance(rules, country)
        )
          paidOnly = false;
        const months = monthsInYear(year, from, before);
        const minutes = ((hoursInYear(rules, country) ?? 0) * months) / 12;
        runMinutes += minutes;
        if (!rules.fullTime) {
          const share = (rules.figures ?? country.noProfile).maxAdditionalYearBasisPoints;
          if (share !== null) limitMinutes = (limitMinutes ?? 0) + (minutes * share) / 10000;
        }
      }
      const {
        totals: { year: annualHours, owed },
        extraWorked,
        counted,
      } = runTotals(venue, person, run, year + "-12");
      const before = Math.max(0, annualHours.beforeMinutes ?? 0);
      extraMinutes += before;
      ordinaryMinutes += annualHours.workedMinutes - annualHours.withoutHoursMinutes - before;
      for (const { month, parts } of counted) {
        if (!month.startsWith(year + "-")) continue;
        const minutes = sum(parts, (part) => (part.fullTime ? 0 : part.workedMinutes));
        if (minutes) partTime.set(month, (partTime.get(month) ?? 0) + minutes);
        const extras = extraWorked.get(month)!;
        extraMinutes += extras.counted;
        ordinaryMinutes -= extras.over;
      }
      if (run.startsOn <= venue.today && (!run.ending || run.ending >= venue.today)) {
        current.balance = { totalMinutes: owed.totalMinutes, owed: owed.owed };
      }
      const eligible = annual.filter(({ rules }) => rules.fullTime && hasAllowance(rules, country));
      const last = eligible.at(-1);
      if (last) {
        const months = sum(eligible, ({ from, before }) => monthsInYear(year, from, before));
        const { allowanceMinutes } = yearLimits(last.rules, country, months);
        if (allowanceMinutes) limitMinutes = (limitMinutes ?? 0) + allowanceMinutes;
      }
      const { result, brought } = holidayCalculation(venue, person, run, true).holidaysOf(year);
      if (result.unknown !== null) {
        missing = { unknown: result.unknown, countFrom: run.countFrom };
      }
      holidays.used += result.taken + result.booked;
      holidays.total += result.forYear + result.corrected;
      const carried = sum(brought, ({ days }) => Math.max(0, days ?? 0));
      holidays.carried += carried;
      const weeklyMinutes = contractedWeekMinutes(annual) ?? 0;
      if (annualHours.since) known.since = annualHours.since;
      contractMinutes += annualHours.since
        ? annualHours.contractMinutes
        : Math.max(0, runMinutes - unroundedMinutes(weeklyMinutes, carried, 0, country));
      const parts = periods.flatMap(({ start, end }) =>
        contractParts({ ...data, contracts }, personId, { start, end: addDay(end, 1) }),
      );
      if (!parts.length) return [];
      const hours = contractHours({ parts, country, publicHolidays, leave });
      const seasons = periods.map(({ start, end }) => {
        const lines = hours.parts.filter(({ part }) => part.from >= start && part.from <= end);
        // Until leave has dates, weight each contract by its days in this season.
        const days = sum(lines, ({ part }) => calendarDays(part));
        const weekly = sum(lines, ({ part }) => part.minutesPerWeek * calendarDays(part));
        return {
          minutes: sum(lines, (line) => line.minutes),
          perDay: days ? unroundedMinutes(weekly / days, 1, 0, country) : 0,
        };
      });
      return [{ personId, seasons, unbooked: Math.max(0, result.left) }];
    });
    return [
      {
        contracts,
        person: {
          personId,
          holidays: { ...holidays, ...missing },
          ...known,
          fullTimeMonths: fullTimeMonths(country, partTime),
          ordinaryMinutes,
          extraMinutes,
          balance: paidOnly && !current.balance?.totalMinutes ? null : (current.balance ?? null),
          contractMinutes: Math.round(contractMinutes),
          limitMinutes: limitMinutes === null ? null : Math.round(limitMinutes),
        },
      },
    ];
  });
  return {
    contracts: people.flatMap(({ contracts }) => contracts),
    people: people.map(({ person }) => person),
  };
}

async function totalsData(
  tx: Transaction,
  input: Parameters<typeof readHoursHistory>[1],
  holidaysOnly = false,
) {
  const { month, personIds, now, policy } = input;
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, now);
  const at = dayAndInstant(clock);
  const asked = periodOf(month);

  const data = await readWorkRules(tx, { personIds });
  const country = await readCountryWork(tx);
  const pay = input.includePayrollPrices ? await readContractPay(tx, { personIds }) : undefined;
  const closures = await readClosureDates(tx);
  const worked = await readWorkedDays(tx, policy, closures);
  const choices = await readChoices(tx, personIds, at);
  // With the day before and the day after: shifts that touch share one break.
  const window = {
    from: addDay(today, -1),
    to: addDay(periodOf(latest(month, monthOf(today))).end, 1),
  };
  const shifts = groupByPerson(
    (await publishedShifts(tx, window, null)).map(({ personId, shift }) => ({
      ...shift,
      personId,
    })),
  );

  const closedAt = new Map(
    [...closedMonths(closures)].map(([closed, closure]) => [closed, at(closure.closedAt)]),
  );
  if (input.closing) closedAt.set(month, at(now.toISOString()));
  const lastClosed = [...closedAt.keys()].sort().at(-1);

  const contracts = groupByPerson(data.contracts);
  const everybody = personIds ?? [...new Set([...contracts.keys(), ...worked.keys()])].sort();
  const firstOf = firstClockIns(worked);
  const firstMonth = latest(
    input.fromMonth ?? month,
    monthOf(
      earliest(
        asked.start,
        firstOf().venue ?? asked.start,
        ...data.contracts.map((c) => c.startDate),
      ),
    ),
  );
  const start = firstMonth + "-01";
  const withoutLeave = everybody.map((personId) => {
    const first = firstOf(personId);
    const days = worked.get(personId);
    const runs = runsOf(contracts.get(personId) ?? [])
      .filter(
        (run) =>
          run.startsOn <= today ||
          run.startsOn < asked.end ||
          hasBooking(run, input.holidayChange ? [input.holidayChange] : input.bookings),
      )
      .map((run) => {
        const ids = new Set(run.contracts.map(({ employmentId }) => employmentId));
        const isOwn = (row: { employmentId: string }) => ids.has(row.employmentId);
        const saved = choices.before.filter(isOwn);
        const { countFrom, isReplaced } = earlierFigures(run.startsOn, first, today, saved);
        return {
          ...run,
          countFrom,
          before: saved.at(-1),
          payroll: choices.payroll.filter(isOwn),
          kept: choices.kept.filter(isOwn),
          corrections: choices.corrections.filter((row) => isOwn(row) && !isReplaced(row)),
          given: choices.given.filter(isOwn),
        };
      });
    return {
      personId,
      runs: inOrder(runs, today),
      worked: (days?.sessions ?? []).map(
        ({ workDate: date, startedAt, endedAt, workedMinutes: minutes, pauses }) => {
          const night = () => {
            const rules = rulesOn(data, personId, businessDayAt(clock, new Date(startedAt)));
            const window = rules?.figures?.night ?? country.profileStart.night;
            return (
              nightMinutes({ startsAt: startedAt, endsAt: endedAt }, window, clock) -
              sum(pauses, ({ start, end }) =>
                nightMinutes(
                  { startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() },
                  window,
                  clock,
                ),
              )
            );
          };
          return { date, startedAt, minutes, night };
        },
      ),
      rota: rotaLeft(shifts.get(personId) ?? [], days, {
        now,
        today,
        breakRule: data.breakRule,
      }).filter(({ date }) => !closedAt.has(monthOf(date))),
    };
  });

  const starts = withoutLeave.flatMap(({ runs }) =>
    runs.map(({ countFrom, before }) => before?.countFrom ?? countFrom),
  );
  const years = {
    from: Number(
      earliest(addDay(start, -1), input.holidayChange?.startsOn ?? start, ...starts).slice(0, 4),
    ),
    to: Number(
      latest(
        month,
        today,
        input.holidayChange?.endsOn ?? today,
        ...(input.bookings ?? []).map((row) => row.endsOn),
      ).slice(0, 4),
    ),
  };
  const wholeYears = { start: `${years.from}-01-01`, end: `${years.to + 1}-01-01` };
  const leave = await readApprovedLeave(tx, wholeYears, personIds);
  const publicHolidays: string[] = [];
  // One read may not be longer than a year.
  for (let year = years.from; year <= years.to; year++) {
    const { facts } = await readHolidays(tx, `${year}-01-01`, `${year}-12-31`);
    publicHolidays.push(...facts.map(({ date }) => date));
  }
  const oldestOpen = lastClosed === undefined ? null : monthOf(periodOf(lastClosed).end);
  const saved = holidaysOnly
    ? new Map<string, SavedPayroll>()
    : await readSavedPayroll(tx, start, asked.start);
  const venue: Venue = {
    bookings: input.bookings,
    ...(input.closing && { closing: input.closing }),
    sources:
      !holidaysOnly &&
      (input.closing || (oldestOpen && firstMonth <= oldestOpen && oldestOpen <= month))
        ? await readPayrollSources(tx)
        : [],
    data,
    country,
    publicHolidays,
    holidayBounds: publicHolidays
      .filter((day) => day >= addDay(start, -1) && day < asked.end)
      .map((day) => businessDayBounds(clock, day)),
    closedAt,
    oldestOpen,
    rotaUntil: await readRotaUntil(tx, today),
    today,
  };
  const persons = withoutLeave.map((row) => ({ ...row, leave: leave.get(row.personId) ?? [] }));
  const history = {
    today,
    firstMonth,
    closedAt,
    everybody,
    holidayPreview: input.holidayChange && previewHoliday(venue, persons, input.holidayChange),
    saved,
    totals: (key: string) =>
      totalsForMonth(venue, persons, key, choices, input, pay, saved.get(key)),
  };
  return { venue, persons, history };
}

function totalsForMonth(
  venue: Venue,
  persons: Person[],
  month: string,
  choices: Choices,
  input: Parameters<typeof readHoursTotals>[1],
  pay: Awaited<ReturnType<typeof readContractPay>> | undefined,
  saved?: SavedPayroll,
) {
  const { personIds } = input;
  const { closedAt, today, data, country } = venue;
  const asked = periodOf(month);
  const year = Number(month.slice(0, 4));
  const people = persons.map((person): PersonTotals => {
    const runs = person.runs
      .filter(
        (run) =>
          run.startsOn <= today || run.startsOn < asked.end || hasBooking(run, input.bookings),
      )
      .map((run) => {
        const result = runTotals(venue, person, run, month);
        input.onClosingParts?.(result.month.parts);
        if (input.paidYearMonth) {
          const paidFor = (key: string) => {
            const day = dayInRun(run, earliest(today, addDay(periodOf(key).end, -1)));
            const terms = rulesOn({ ...data, contracts: run.contracts }, person.personId, day);
            if (key === input.paidYearMonth) {
              const { entries, mostMinutes } = result.totals.owed.forPayroll;
              result.totals.payrollFullTime = mostMinutes
                ? (entries?.[0]?.fullTime ?? true)
                : terms?.fullTime;
            }
            return paidYear(venue, run, result.totals.owed, key, terms, result.totals.payroll);
          };
          const paid = paidFor(input.paidYearMonth);
          if (paid) result.totals.paidYear = paid;
          if (month.slice(0, 4) !== input.paidYearMonth.slice(0, 4)) {
            const shown = paidFor(month);
            if (shown) result.totals.year.paid = shown;
          }
        }
        if (input.omitFutureRenewals)
          result.totals.employmentIds = run.contracts
            .filter(({ startDate }, index) => index === 0 || startDate <= today)
            .map(({ employmentId }) => employmentId);
        if (input.includeRemovable) {
          const rows = run.payroll.flatMap(
            ({ id, month, minutes, days, holidayYear, removedAt }) =>
              removedAt === null && !closedAt.has(monthOf(month))
                ? [{ id, month: monthOf(month), minutes, days, holidayYear }]
                : [],
          );
          if (rows.length) result.totals.removable = rows;
        }
        if (!pay || run.startsOn > today) return result;
        const terms = rulesOn(data, person.personId, dayInRun(run, today));
        if (!terms) return result;
        const wage = pay.get(terms.termsId);
        if (!wage) return result;
        const hour = extraHour(wage, terms, country);
        const day = holidayDayPay(wage, terms, country);
        result.totals.prices = {
          extraHourCents: hour === null ? null : roundCents(hour),
          holidayDayCents: day === null ? null : roundCents(day),
        };
        return result;
      });
    const hasContract = runs.some(
      ({ totals: { startsOn, ending } }) =>
        startsOn < asked.end && (ending === null || ending >= asked.start),
    );
    return {
      hasContract,
      personId: person.personId,
      month: personMonth(venue, person, month, runs),
      yearWorkedMinutes: minutesIn(person.worked, `${year}-01-01`, `${year + 1}-01-01`),
      runs: runs.map(({ totals }) => totals),
    };
  });
  if (saved)
    return closedPayrollTotals(people, saved, personIds, (personId) =>
      personMonth(venue, { personId, worked: [], rota: [] }, month, []),
    );
  if (personIds !== undefined) return people;
  if (venue.closing) {
    const { rows } = venue.closing;
    for (const run of people.flatMap((person) => person.runs)) {
      if (
        hasToSettle(run, today) &&
        !rows.some((row) => run.employmentIds.includes(row.employmentId))
      ) {
        rows.push({
          employmentId: run.employmentIds.at(-1)!,
          month: asked.start,
          allowanceByDate: {},
          extraPartTimeMinutes: 0,
          extraFullTimeMinutes: 0,
          changesPartTimeMinutes: 0,
          changesFullTimeMinutes: 0,
        });
      }
    }
    return people.filter(
      (p) =>
        p.hasContract || p.month.workedMinutes > 0 || p.runs.some((r) => hasToSettle(r, today)),
    );
  }
  const givenTo = new Set(
    choices.given.flatMap((row) => (monthOf(row.month) === month ? row.employmentId : [])),
  );
  return people.filter(({ hasContract, month: { workedMinutes }, runs }) => {
    if (hasContract || workedMinutes > 0) return true;
    if (closedAt.has(month))
      return runs.some(({ employmentIds }) => employmentIds.some((id) => givenTo.has(id)));
    return runs.some((run) => hasToSettle(run, today));
  });
}
