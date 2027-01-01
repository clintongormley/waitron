import { validNight, validNoticeDays, validStretch } from "./shown-rules.js";
import type { HoursOwed } from "./hours-owed.js";
import type { PersonLimit } from "./person-limits.js";
import type { CountryWorkRules, DaysOffPattern, RuleFigures, RuleKey } from "@waitron/country";
import { AppError } from "@waitron/shared";
import "./errors.js";

/** A key present differs from the profile, `null` meaning off; an absent key is the profile's. */
export type RuleDifferences = Partial<RuleFigures>;
export type RuleSource =
  | { kind: "profile"; name: string }
  | { kind: "person"; profileFigure: unknown; profileName: string | null }
  | { kind: "limit" }
  | { kind: "contract" };
export interface WorkRulesData {
  draftTimeOff?: Record<string, Pick<HoursOwed, "totalMinutes" | "owed">>;
  /** Yearly allowance left before counting the selected week, by Monday and person. */
  weekAllowanceMinutes?: Record<string, Record<string, number>>;
  /** Finished months already include the worked hours for the selected week. */
  yearExtra?: Record<
    string,
    {
      weekStart: string;
      months: { month: string; before: number; balance: number; planned: number }[];
      usedMinutes: number;
      limitMinutes: number | null;
      paid?: { minutes: number; limitMinutes: number };
    }
  >;
  paidYear?: WorkRulesData["partTimeYear"];
  partTimeYear?: Record<
    string,
    {
      weekStart: string;
      usedMinutes: number;
      maxMinutes: number;
      source: RuleSource;
    }
  >;
  partTimeMonths?: Record<
    string,
    { weekStart: string; month: string; minutes: number; fullTimeMinutes: number }[]
  >;
  limits: PersonLimit[];
  profiles: {
    id: string;
    name: string;
    versions: { startsOn: string; figures: RuleFigures }[];
  }[];
  contracts: {
    personId: string;
    employmentId: string;
    startDate: string;
    endDate: string | null;
    terms: {
      id: string;
      startsOn: string;
      fullTime: boolean;
      minutesPerWeek: number;
      profileId: string | null;
      differences: RuleDifferences;
    }[];
  }[];
  breakRule: CountryWorkRules["breakRule"];
}
export interface RulesOn {
  employmentId: string;
  termsId: string;
  fullTime: boolean;
  minutesPerWeek: number;
  /** `null` without a profile. */
  figures: RuleFigures | null;
  source(key: RuleKey): RuleSource;
}

const byStart = <T extends { startsOn: string }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => (a.startsOn < b.startsOn ? -1 : 1));

/** `null` when the person has no contract that day. */
export function rulesOn(
  data: WorkRulesData,
  personId: string,
  businessDay: string,
): RulesOn | null {
  const startedBy = (row: { startsOn: string }) => row.startsOn <= businessDay;
  const contract = data.contracts.find(
    ({ personId: person, startDate, endDate }) =>
      person === personId &&
      startDate <= businessDay &&
      (endDate === null || businessDay <= endDate),
  );
  const terms = contract && byStart(contract.terms).filter(startedBy).at(-1);
  if (contract === undefined || terms === undefined) return null;

  const { id, fullTime, minutesPerWeek, profileId, differences } = terms;
  const profile = data.profiles.find((candidate) => candidate.id === profileId);
  const versions = byStart(profile?.versions ?? []);
  // A contract may be older than its profile.
  const inherited = (versions.filter(startedBy).at(-1) ?? versions[0])?.figures ?? null;
  return {
    employmentId: contract.employmentId,
    termsId: id,
    fullTime,
    minutesPerWeek,
    figures: inherited && { ...inherited, ...differences },
    source(key) {
      const profileName = profile?.name ?? null;
      if (Object.hasOwn(differences, key)) {
        return { kind: "person", profileFigure: inherited?.[key] ?? null, profileName };
      }
      return profileName === null ? { kind: "contract" } : { kind: "profile", name: profileName };
    },
  };
}

type Parse<T> = (value: unknown, field: string) => T;
type Fields<T> = { [K in keyof T]-?: Parse<T[K]> };

function invalid(field: string): never {
  throw new AppError("work_rules.invalid", { field });
}

const count: Parse<number> = (value, field) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : invalid(field);

const countFromOne: Parse<number> = (value, field) => count(value, field) || invalid(field);

const upTo =
  (most: number): Parse<number> =>
  (value, field) => {
    const minutes = count(value, field);
    return minutes <= most ? minutes : invalid(field);
  };
const withinDay = upTo(1440);

const flag: Parse<boolean> = (value, field) =>
  typeof value === "boolean" ? value : invalid(field);

const orOff =
  <T>(parse: Parse<T>): Parse<T | null> =>
  (value, field) =>
    value === null ? null : parse(value, field);

const oneOf =
  <T extends string>(words: Record<T, true>): Parse<T> =>
  (value, field) =>
    typeof value === "string" && Object.hasOwn(words, value) ? (value as T) : invalid(field);

/** The fields present, each parsed; `prefix` goes before a field's name in a refusal. */
function parsePresent<T>(
  fields: Fields<T>,
  value: unknown,
  whole: string,
  prefix = "",
): Partial<T> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(whole);
  const parsed: Partial<T> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!Object.hasOwn(fields, key)) invalid(prefix + key);
    const known = key as keyof T;
    parsed[known] = fields[known](item, prefix + key);
  }
  return parsed;
}

function parseAll<T>(fields: Fields<T>, value: unknown, whole: string, prefix = ""): T {
  const parsed = parsePresent(fields, value, whole, prefix);
  const missing = Object.keys(fields).find((key) => !Object.hasOwn(parsed, key));
  if (missing !== undefined) invalid(prefix + missing);
  return parsed as T;
}

const group =
  <T>(fields: Fields<T>): Parse<T> =>
  (value, field) =>
    parseAll(fields, value, field, `${field}.`);

const parseNight = group({
  startMinute: withinDay,
  endMinute: withinDay,
  extraBasisPoints: orOff(count),
  warn: flag,
});

const FIGURES: Fields<RuleFigures> = {
  maxDayMinutes: orOff(withinDay),
  maxWeekMinutes: orOff(upTo(10080)),
  maxExtraWeekMinutes: orOff(count),
  fullTimeYearMinutes: orOff(countFromOne),
  minRestMinutes: orOff(withinDay),
  daysOff: orOff(
    oneOf<DaysOffPattern>({
      two_together: true,
      day_and_half: true,
      two_days: true,
      day_and_half_day: true,
    }),
  ),
  maxDaysInRow: orOff((value, field) =>
    countFromOne(value, field) <= 14 ? Number(value) : invalid(field),
  ),
  maxStretchMinutes: orOff((value, field) => {
    const minutes = count(value, field);
    return validStretch(minutes) ? minutes : invalid(field);
  }),
  split: group({
    allowed: flag,
    minPartMinutes: orOff(count),
    maxPartMinutes: orOff(count),
    minGapMinutes: orOff(count),
    maxGapMinutes: orOff(count),
  }),
  night(value, field) {
    const night = parseNight(value, field);
    if (!validNight(night)) invalid(field + ".endMinute");
    return night;
  },
  holidayExtraBasisPoints: orOff(count),
  noticeDays: orOff((value, field) =>
    typeof value === "number" && validNoticeDays(value) ? value : invalid(field),
  ),
  extraHours: group({
    kind: oneOf<RuleFigures["extraHours"]["kind"]>({ paid: true, time_off: true, either: true }),
    backMinutesPerHour: (value, field) =>
      count(value, field) >= 60 ? Number(value) : invalid(field),
    months: count,
  }),
  makeUpMonths: orOff(count),
  yearToleranceBasisPoints: orOff(count),
  allowanceEnabled: orOff(flag),
  maxPaidYearMinutes: orOff(count),
  maxAdditionalYearBasisPoints: orOff(count),
  holidayDays: count,
  publicHolidaysUseLeave: flag,
};

export function parseRuleFigures(value: unknown): RuleFigures {
  return parseAll(FIGURES, value, "figures");
}

export function parseRuleDifferences(value: unknown): RuleDifferences {
  return parsePresent(FIGURES, value, "differences");
}
