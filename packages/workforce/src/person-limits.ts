import { AppError } from "@waitron/shared";
import { rangeSpan } from "@waitron/venue-service/service-range";
import "./errors.js";
import { isRecordDate } from "./record-dates.js";

export const LIMIT_KINDS = ["cannot", "works_only", "prefers_not", "prefers"] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];
export interface LimitValues {
  kind: LimitKind;
  /** 0 is Sunday. At least one, in order, each once. */
  weekdays: number[];
  /** `HH:MM`, counted within one business day; both null for all day. */
  startsAt: string | null;
  endsAt: string | null;
  /** Business days, both inclusive; null while open. */
  fromDate: string | null;
  untilDate: string | null;
}
export interface PersonLimit extends LimitValues {
  id: string;
  personId: string;
}

/** Its last day has passed. */
export function isExpired(limit: LimitValues, today: string): boolean {
  return limit.untilDate !== null && limit.untilDate < today;
}

export function invalidLimit(field: string): never {
  throw new AppError("person_limit.invalid", { field });
}

const isTime = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):(00|15|30|45)$/.test(value);
const isWeekday = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 6;

/**
 * `dayCutover` is the changeover in force: a pair of times stays inside one business day. It is null
 * for an import, since a changeover moved later may cut a limit the venue already holds.
 */
export function parseLimit(value: unknown, dayCutover: string | null): LimitValues {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalidLimit("limits");
  const { kind, weekdays, startsAt, endsAt, fromDate, untilDate } = value as Record<
    string,
    unknown
  >;
  if (!LIMIT_KINDS.includes(kind as LimitKind)) invalidLimit("kind");
  if (
    !Array.isArray(weekdays) ||
    !weekdays.length ||
    !weekdays.every(isWeekday) ||
    new Set(weekdays).size !== weekdays.length
  )
    invalidLimit("weekdays");
  if (startsAt !== null && !isTime(startsAt)) invalidLimit("startsAt");
  if (endsAt !== null && !isTime(endsAt)) invalidLimit("endsAt");
  if (startsAt === null && endsAt !== null) invalidLimit("startsAt");
  if (startsAt !== null) {
    if (endsAt === null || endsAt === startsAt) invalidLimit("endsAt");
    if (dayCutover !== null) {
      const { start, end } = rangeSpan({ startsAt, endsAt }, dayCutover);
      if (end <= start) invalidLimit("endsAt");
    }
  }
  if (fromDate !== null && !isRecordDate(fromDate)) invalidLimit("fromDate");
  if (untilDate !== null && !isRecordDate(untilDate)) invalidLimit("untilDate");
  if (fromDate !== null && untilDate !== null && untilDate < fromDate) invalidLimit("untilDate");
  return {
    kind: kind as LimitKind,
    weekdays: [...weekdays].sort((a, b) => a - b),
    startsAt,
    endsAt,
    fromDate,
    untilDate,
  };
}
