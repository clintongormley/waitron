import type { CountryWorkRules } from "@waitron/country";
import {
  hourlyWage,
  ordinaryHour,
  extraHour,
  roundCents,
  type CostLine as HourLine,
  type PayTerms,
} from "./work-cost.js";
import { rulesOn, type RulesOn, type WorkRulesData } from "./work-rules.js";

export type CostLine =
  | HourLine
  | { kind: "extra_paid"; minutes: number; hourCents: number | null; cents: number }
  | { kind: "extra_time_off"; minutes: number; cents: number }
  | {
      kind: "night" | "public_holiday";
      minutes: number;
      basisPoints: number | null;
      cents: number;
    };
type Reason = "no_contract" | "contract_ended" | "no_pay" | "no_hours";
export interface Cost {
  totalCents: number;
  lines: readonly CostLine[];
  leftOut: readonly { personId: string; reason: Reason }[];
}
export interface CostShift {
  shiftId: string;
  personId: string;
  area: string | null;
  businessDay: string;
  rotaDay?: string;
  startsAt: string;
  plannedMinutes: number;
  nightMinutes: number;
}
interface WeekInput {
  shifts: readonly CostShift[];
  contractMinutes: ReadonlyMap<string, number>;
  rules: WorkRulesData;
  pay: ReadonlyMap<string, PayTerms>;
  publicHolidays: ReadonlySet<string>;
  socialSecurityBasisPoints: number;
  country: CountryWorkRules;
  area: string | null;
}

function price(
  input: WeekInput,
  shift: CostShift,
  terms: RulesOn | null,
  extra: number,
): CostLine[] | Reason {
  const { country, rules } = input;
  const { personId, businessDay, plannedMinutes } = shift;
  if (!terms) {
    return rules.contracts.some(
      (c) => c.personId === personId && c.endDate !== null && c.endDate < businessDay,
    )
      ? "contract_ended"
      : "no_contract";
  }
  const pay = input.pay.get(terms.termsId);
  if (!pay) return "no_pay";
  const wage = hourlyWage(pay, terms, country);
  const ordinary = ordinaryHour(pay, terms, country);
  if (ordinary === null || wage === null) return "no_hours";
  const normal = plannedMinutes - extra;
  const lines: CostLine[] = [];
  if (normal > 0) {
    lines.push(
      { kind: "normal", minutes: normal, hourCents: roundCents(wage), cents: (normal * wage) / 60 },
      { kind: "holidays", cents: (normal * (ordinary - wage)) / 60 },
    );
  }
  const { figures } = terms;
  if (extra > 0) {
    const policy = (figures ?? country.noProfile).extraHours;
    if (policy.kind === "time_off") {
      lines.push({
        kind: "extra_time_off",
        minutes: extra,
        cents: (((extra / 60) * policy.backMinutesPerHour) / 60) * ordinary,
      });
    } else {
      const rate = extraHour(pay, terms, country)!;
      lines.push({
        kind: "extra_paid",
        minutes: extra,
        hourCents: roundCents(rate),
        cents: (extra * rate) / 60,
      });
    }
  }
  const night = figures?.night.extraBasisPoints;
  const minutes = Math.min(plannedMinutes, shift.nightMinutes);
  if (night && minutes > 0)
    lines.push({
      kind: "night",
      minutes,
      basisPoints: night,
      cents: (((minutes * wage) / 60) * night) / 10000,
    });
  const holiday = figures?.holidayExtraBasisPoints;
  if (holiday && input.publicHolidays.has(businessDay))
    lines.push({
      kind: "public_holiday",
      minutes: plannedMinutes,
      basisPoints: holiday,
      cents: (((plannedMinutes * wage) / 60) * holiday) / 10000,
    });
  const basisPoints = pay.socialSecurityBasisPoints ?? input.socialSecurityBasisPoints;
  const gross = lines.reduce((sum, line) => sum + line.cents, 0);
  lines.push({ kind: "social_security", basisPoints, cents: (gross * basisPoints) / 10000 });
  return lines;
}
const order: CostLine["kind"][] = [
  "normal",
  "holidays",
  "extra_paid",
  "extra_time_off",
  "night",
  "public_holiday",
  "social_security",
];

class Sum {
  private readonly lines = new Map<CostLine["kind"], CostLine>();
  private readonly missing = new Map<string, Reason>();
  private readonly people = new Set<string>();

  add(personId: string, parts: CostLine[] | Reason) {
    if (typeof parts === "string") {
      if (!this.missing.has(personId)) this.missing.set(personId, parts);
      return;
    }
    this.people.add(personId);
    for (const part of parts) {
      const line = this.lines.get(part.kind);
      if (!line) {
        this.lines.set(part.kind, { ...part });
        continue;
      }
      line.cents += part.cents;
      if ("minutes" in line && "minutes" in part) line.minutes += part.minutes;
      if ("hourCents" in line && "hourCents" in part && line.hourCents !== part.hourCents)
        line.hourCents = null;
      if ("basisPoints" in line && "basisPoints" in part && line.basisPoints !== part.basisPoints)
        line.basisPoints = null;
    }
  }

  cost(): Cost {
    const lines: CostLine[] = [];
    let total = 0;
    for (const kind of order) {
      const line = this.lines.get(kind);
      if (!line) continue;
      total += line.cents;
      const rounded = { ...line, cents: roundCents(line.cents) };
      if (this.people.size > 1 && (rounded.kind === "night" || rounded.kind === "public_holiday"))
        rounded.basisPoints = null;
      if (rounded.cents !== 0 || !lines.length) lines.push(rounded);
    }
    const totalCents = roundCents(total);
    const last = lines.at(-1);
    if (last) last.cents += totalCents - lines.reduce((sum, line) => sum + line.cents, 0);
    return {
      totalCents,
      lines: lines.filter((line) => line.cents !== 0),
      leftOut: Array.from(this.missing, ([personId, reason]) => ({ personId, reason })),
    };
  }
}

function sumFor(group: Map<string, Sum>, key: string) {
  let sum = group.get(key);
  if (!sum) {
    sum = new Sum();
    group.set(key, sum);
  }
  return sum;
}
function costs(group: Map<string, Sum>): Record<string, Cost> {
  return Object.fromEntries(Array.from(group, ([key, sum]) => [key, sum.cost()]));
}

export function weekCost(input: WeekInput) {
  const week = new Sum();
  const days = new Map<string, Sum>();
  const people = new Map<string, Sum>();
  const worked = new Map<string, number>();
  // A shift outside the chosen area still uses up the person's ordinary hours.
  for (const shift of [...input.shifts].sort(
    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
  )) {
    const { personId, plannedMinutes, businessDay } = shift;
    const contracted = input.contractMinutes.get(personId) ?? 0;
    const before = worked.get(personId) ?? 0;
    const normal =
      contracted === 0
        ? plannedMinutes
        : Math.min(plannedMinutes, Math.max(0, contracted - before));
    const terms = rulesOn(input.rules, personId, businessDay);
    if (terms) worked.set(personId, before + plannedMinutes);
    const parts = price(input, shift, terms, plannedMinutes - normal);
    sumFor(people, personId).add(personId, parts);
    if (input.area === null || input.area === shift.area) {
      week.add(personId, parts);
      sumFor(days, shift.rotaDay ?? businessDay).add(personId, parts);
    }
  }
  const total = week.cost();
  const daily = costs(days);
  const priced = Object.keys(daily)
    .sort()
    .filter((day) => daily[day]!.lines.length);
  const last = priced.at(-1);
  if (last) {
    const difference =
      total.totalCents - priced.reduce((sum, day) => sum + daily[day]!.totalCents, 0);
    const day = daily[last]!;
    day.totalCents += difference;
    day.lines.at(-1)!.cents += difference;
    day.lines = day.lines.filter((line) => line.cents !== 0);
  }
  return { week: total, days: daily, people: costs(people) };
}
