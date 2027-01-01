import { contractText, nightText, stretchText } from "@waitron/workforce/dashboard/shift-warnings";
import { daysOffText, daysInRowText } from "@waitron/workforce/dashboard/day-warnings";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatDayLength, formatWeekday, keepTimesTogether } from "@waitron/shared";
import { limitSentence } from "@waitron/workforce/dashboard/limit-text";
import { offsetMinutes } from "@waitron/venue-service/hours-occurrences";
import { wall, type Slot } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import { annualExtra, businessDayNow, fullMonthText } from "./rota-format.js";
import { slotInstants } from "./rota-model.js";
import { dateLabel } from "./format.js";
import { rosterWeeks, validateRoster, weekStartOf } from "@waitron/workforce/roster-validation";
import type { PlannedShift, RosterBreach } from "@waitron/workforce/roster-validation";
import { rulesOn, type WorkRulesData } from "@waitron/workforce/work-rules";
import { t, tf } from "./strings.js";
export type RotaRules = WorkRulesData & { clock: import("@waitron/shared").BusinessDayClock };
export function breachTone(breach: RosterBreach) {
  return breach.kind === "limit" && breach.preference ? "warning" : "danger";
}
export function rulesFirst(breaches: readonly RosterBreach[]) {
  return [...breaches].sort(
    (a, b) => Number(breachTone(a) === "warning") - Number(breachTone(b) === "warning"),
  );
}

export function rotaBreachText(week: RotaWeek, breach: RosterBreach, short = false) {
  return breach.kind === "outside_contract"
    ? contractText(breach, businessDayNow(week), currentLocale())
    : breachText(breach, short, short ? undefined : week.week);
}
export function breachText(
  breach: Exclude<RosterBreach, { kind: "outside_contract" }>,
  short = false,
  week?: string,
): string {
  if (breach.kind === "full_time_month") return fullMonthText(breach);
  if (breach.kind === "limit") return limitSentence(breach.limits);
  if (breach.kind === "exceeds_weekly_max") {
    const over = formatDayLength(breach.plannedMinutes - breach.maxMinutes);
    if (short) return tf("staffing.breach.over", { over });
    if (breach.allowance) {
      const { minutes, limitMinutes, source } = breach.allowance;
      return tf("staffing.breach.allowance", {
        extraMinutes: annualExtra(formatDayLength(minutes)),
        maxMinutes: formatDayLength(limitMinutes),
        source: source.kind === "profile" ? source.name : t("staffing.breach.custom"),
      });
    }
    if (breach.source.kind === "contract") {
      const extra = breach.extraMinutes ?? 0;
      return tf(extra ? "staffing.breach.contract_extra" : "staffing.breach.contract", {
        over,
        contract: formatDayLength(breach.maxMinutes - extra),
        extra: formatDayLength(extra),
      });
    }
  }
  const source =
    breach.source.kind === "profile" ? breach.source.name : t("staffing.breach.custom");
  if (breach.kind === "short_notice") {
    const { days, published, leastDays } = breach;
    const count = days === 0 ? "same" : days === 1 ? "one" : "many";
    const when = tf(`staffing.notice.${published ? "published" : "draft"}_${count}`, {
      days: String(days),
    });
    const minimum = tf(
      leastDays === 1 ? "staffing.notice.minimum_one" : "staffing.notice.minimum",
      {
        source,
        leastDays: String(leastDays),
      },
    );
    return `${when} ${minimum}`;
  }
  if (breach.kind === "split_gap_too_short" && breach.gapMinutes < 0)
    return tf("staffing.breach.split_gap_overlap", {
      source,
      overlapMinutes: formatDayLength(-breach.gapMinutes),
      requiredMinutes: formatDayLength(breach.requiredMinutes),
    });
  if (breach.kind === "stretch_too_long")
    return stretchText(breach.minutes, breach.mostMinutes, source, currentLocale());
  if (breach.kind === "night")
    return keepTimesTogether(
      nightText(breach.minutes, breach.startMinute, breach.endMinute, source, currentLocale()),
    );
  if (breach.kind === "days_off") return daysOffText(breach.pattern, source, currentLocale());
  if (breach.kind === "days_in_row")
    return daysInRowText(breach.days, breach.mostDays, source, currentLocale());
  if (breach.kind === "rest_too_short") {
    const start = wall(breach.startsAt, breach.startsOffsetMinutes);
    return tf(
      breach.restMinutes < 0 ? "staffing.breach.rest_overlap" : "staffing.breach.rest_too_short",
      {
        source,
        day:
          week && weekStartOf(start.date) !== week
            ? dateLabel(start.date)
            : formatWeekday(start.date, currentLocale(), "short"),
        time: start.time,
        restMinutes: formatDayLength(Math.abs(breach.restMinutes)),
        requiredMinutes: formatDayLength(breach.requiredMinutes),
      },
    );
  }
  const values: Record<string, string> = { source };
  if (breach.kind === "exceeds_daily_max")
    values.day = formatWeekday(breach.businessDay, currentLocale(), "short");
  if (values.day && t("staffing.breach.exceeds_daily_max").includes("{day}."))
    values.day = values.day.replace(/\.$/, "");
  for (const [key, value] of Object.entries(breach)) {
    if (typeof value === "number" && key.endsWith("Minutes")) values[key] = formatDayLength(value);
    else if (typeof value === "string") values[key] = value;
  }
  if (breach.kind === "part_time_year") values.extraMinutes = annualExtra(values.extraMinutes!);
  return tf(`staffing.breach.${breach.kind}`, values);
}
export function shiftBreaches(breaches: readonly RosterBreach[], shiftId: string): RosterBreach[] {
  return breaches.filter((b) => "shiftId" in b && b.shiftId === shiftId);
}

/** Whether somebody with a shift in the week has a contract on one of its days. */
export function anyoneUnderContract(week: RotaWeek, rules: WorkRulesData): boolean {
  const people = new Set(week.shifts.map(({ personId }) => personId));
  return [...people].some((personId) =>
    week.days.some(({ businessDay }) => rulesOn(rules, personId, businessDay) !== null),
  );
}

function candidateShift(week: RotaWeek, slot: Slot, personId: string): PlannedShift | null {
  const at = slotInstants(week, slot);
  if (!at) return null;
  const { start, end } = at;
  return {
    shiftId: "candidate",
    announcedAt: null,
    personId,
    businessDay: slot.businessDay,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    startsOffsetMinutes: offsetMinutes(start.getTime(), week.timeZone),
    endsOffsetMinutes: offsetMinutes(end.getTime(), week.timeZone),
  };
}

/** Each warning with the key that tells whether a candidate added it. A split shift not allowed is
 * numbered within its person's day: a candidate can take over the start of an existing part. */
function keyed(breaches: readonly RosterBreach[]): { breach: RosterBreach; key: string }[] {
  const splits = new Map<string, number>();
  return breaches.map((breach) => {
    if (breach.kind === "days_in_row")
      return { breach, key: JSON.stringify({ ...breach, shiftId: undefined }) };
    if (breach.kind !== "split_not_allowed") return { breach, key: JSON.stringify(breach) };
    const day = JSON.stringify([breach.personId, breach.businessDay]);
    const number = (splits.get(day) ?? 0) + 1;
    splits.set(day, number);
    return { breach, key: JSON.stringify({ ...breach, shiftId: number }) };
  });
}

/** The week's warnings before any candidate, which `candidateWarnings` leaves out. */
export function rosterBaseline(
  week: RotaWeek,
  rules: RotaRules,
  around: readonly PlannedShift[] = [],
): ReadonlySet<string> {
  const shifts = around.length ? [...around, ...week.shifts] : week.shifts;
  const breaches = validateRoster(shifts, {
    data: rules,
    clock: rules.clock,
    weeks: rosterWeeks(week.week),
  });
  return new Set(keyed(breaches).map(({ key }) => key));
}

/** What filling `slot` with the person would add to their warnings; `baseline` is
 *  `rosterBaseline` of the same week and rules, worked out here when not given. */
export function candidateWarnings(
  week: RotaWeek,
  slot: Slot,
  personId: string,
  rules: RotaRules | null,
  baseline?: ReadonlySet<string>,
  around: readonly PlannedShift[] = [],
  today?: string,
): RosterBreach[] {
  if (!rules) return [];
  const candidate = candidateShift(week, slot, personId);
  if (!candidate) return [];
  const before = baseline ?? rosterBaseline(week, rules, around);
  const shifts = [...around, ...week.shifts].filter((s) => s.personId === personId);
  shifts.push(candidate);
  const sentences = new Set<string>();
  return keyed(
    validateRoster(shifts, {
      data: rules,
      clock: rules.clock,
      today,
      weeks: rosterWeeks(week.week),
    }),
  )
    .filter(({ key, breach }) => {
      if (breach.kind === "short_notice") return breach.shiftId === candidate.shiftId;
      if (before.has(key)) return false;
      if (breach.kind !== "days_in_row") return true;
      const sentence = breachText(breach);
      if (sentences.has(sentence)) return false;
      sentences.add(sentence);
      return true;
    })
    .map(({ breach }) => breach);
}
