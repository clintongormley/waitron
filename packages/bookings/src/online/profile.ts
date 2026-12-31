import { AppError, isCalendarColour, type CalendarColour } from "@waitron/shared";
import { isRecord } from "@waitron/venue-service";
import { passes, whole, wrongField, type Check, type Checks } from "./checks.js";
import "../errors.js";

/** null: No limit, 0: None. */
export type SizeLimit = number | null;

export interface BookingProfile {
  id: string;
  departmentId: string;
  name: string;
  colour: string;
  arrivals:
    | { kind: "any"; everyMinutes: 15 | 30 | 60; keptMinutes: number; guestsPerTime: number | null }
    | { kind: "sittings"; times: readonly string[] };
  /** null: the most any table or join takes. */
  largestParty: number | null;
  /** Zones guests can book; null: all, without limits; empty: none. `sizes[i]` is the limit for i + 1 guests. */
  zones: readonly { zoneId: string; sizes: readonly SizeLimit[]; walkInTables: number }[] | null;
  accept:
    | { kind: "never" }
    | { kind: "always" }
    | { kind: "sometimes"; partiesOver: number | null; lessThanHours: number | null };
}

/** A profile as a person saves it; without a colour, the writer picks or keeps one. */
export type BookingProfileInput = Omit<BookingProfile, "id" | "departmentId" | "colour"> & {
  colour?: CalendarColour;
};

export const STANDARD_PROFILE = {
  name: "Standard",
  arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null },
  largestParty: null,
  zones: null,
  accept: { kind: "never" },
} as const satisfies BookingProfileInput;

export const MAX_PARTY = 20;
const oneOf =
  (...allowed: readonly unknown[]): Check =>
  (value) =>
    allowed.includes(value);
const anyOf =
  (...checks: readonly Check[]): Check =>
  (value) =>
    checks.some((check) => check(value));
const orNull = (check: Check) => anyOf(oneOf(null), check);
const distinct = (values: readonly unknown[]) => new Set(values).size === values.length;
const quarterHour: Check = (value) =>
  typeof value === "string" && /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(value);

const zone = passes({
  zoneId: (value) => typeof value === "string",
  sizes: (value) =>
    Array.isArray(value) && value.length <= MAX_PARTY && value.every(orNull(whole(0, MAX_PARTY))),
  walkInTables: whole(0, 99),
});

const FIELDS: Checks = {
  name: (value) => typeof value === "string" && value.trim() !== "" && value.trim().length <= 60,
  colour: anyOf(oneOf(undefined), isCalendarColour),
  arrivals: anyOf(
    passes({
      kind: oneOf("any"),
      everyMinutes: oneOf(15, 30, 60),
      keptMinutes: oneOf(60, 75, 90, 105, 120, 135, 150, 165, 180),
      guestsPerTime: orNull(whole(1, 999)),
    }),
    passes({
      kind: oneOf("sittings"),
      times: (value) =>
        Array.isArray(value) && value.length > 0 && value.every(quarterHour) && distinct(value),
    }),
  ),
  largestParty: orNull(whole(1, MAX_PARTY)),
  zones: orNull(
    (value) =>
      Array.isArray(value) && value.every(zone) && distinct(value.map(({ zoneId }) => zoneId)),
  ),
  accept: anyOf(
    passes({ kind: oneOf("never", "always") }),
    passes({
      kind: oneOf("sometimes"),
      partiesOver: orNull(whole(1, 999)),
      lessThanHours: orNull(whole(1, 720)),
    }),
  ),
};

export function upTo(
  largestParty: number | null,
  sizes: readonly SizeLimit[],
): readonly SizeLimit[] {
  if (largestParty === null) return sizes;
  const next = sizes.at(-1) === 0 ? 0 : null;
  return Array.from({ length: largestParty }, (_, i) => (i < sizes.length ? sizes[i]! : next));
}

export function parseBookingProfile(value: unknown): BookingProfileInput {
  const wrong = isRecord(value) ? wrongField(value, FIELDS) : "body";
  if (wrong !== undefined) throw new AppError("booking_profile.invalid", { field: wrong });
  const input = value as BookingProfileInput;
  const { arrivals, largestParty } = input;
  const zones =
    input.zones?.map((entry) => ({ ...entry, sizes: upTo(largestParty, entry.sizes) })) ?? null;
  return {
    ...input,
    name: input.name.trim(),
    arrivals:
      arrivals.kind === "sittings" ? { ...arrivals, times: [...arrivals.times].sort() } : arrivals,
    zones,
  };
}
