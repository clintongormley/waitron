import type { CalendarColour } from "@waitron/shared";
import { addDays } from "./hours-rules.js";

export interface Season {
  id: string;
  name: string;
  startsOn: string; // MM-DD
  colour: CalendarColour;
}

/** A season to save: with an `id` it changes that season, without one it adds a season. */
export interface SeasonEntry {
  id?: string;
  name: string;
  startsOn: string;
  colour: CalendarColour;
}

/** Only the seasons that change; a season named in neither list is left as it is. */
export interface SeasonChange {
  save: readonly SeasonEntry[];
  delete: readonly string[];
}

export const DEFAULT_SEASONS: readonly {
  name: string;
  startsOn: string;
  colour: CalendarColour;
}[] = [
  { name: "Spring", startsOn: "03-01", colour: "green" },
  { name: "Summer", startsOn: "06-01", colour: "amber" },
  { name: "Autumn", startsOn: "09-01", colour: "orange" },
  { name: "Winter", startsOn: "12-01", colour: "blue" },
];

const SEASON_START = /^(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;

/** A season start as a common year's MM-DD, never 02-29 (`seasons_starts_on_ck`), or null. */
export function parseSeasonStart(value: unknown): string | null {
  if (typeof value !== "string" || !SEASON_START.test(value) || value === "02-29") return null;
  const date = new Date(`2001-${value}T00:00:00Z`);
  return date.getUTCDate() === Number(value.slice(3)) ? value : null;
}

/** Seasons in start order, as a new array. */
export const byStart = <T extends { startsOn: string }>(seasons: readonly T[]): T[] =>
  [...seasons].sort((a, b) => (a.startsOn < b.startsOn ? -1 : Number(a.startsOn > b.startsOn)));

/** The season holding `businessDay`: the latest start on or before its MM-DD, wrapping from the
 *  year's last season into the first. Null when there are no seasons. */
export function seasonOn<T extends { startsOn: string }>(
  seasons: readonly T[],
  businessDay: string,
): T | null {
  return seasonOnSorted(byStart(seasons), businessDay);
}

/** `seasonOn` over seasons already sorted by start. */
export function seasonOnSorted<T extends { startsOn: string }>(
  sorted: readonly T[],
  businessDay: string,
): T | null {
  const monthDay = businessDay.slice(5);
  let held: T | null = sorted.at(-1) ?? null;
  for (const season of sorted) if (season.startsOn <= monthDay) held = season;
  return held;
}

/** The MM-DD before the next season's start, for showing a season's range. */
export function seasonLastDay(seasons: readonly { startsOn: string }[], startsOn: string): string {
  const sorted = byStart(seasons);
  const next = (sorted.find((season) => season.startsOn > startsOn) ?? sorted[0])?.startsOn;
  const [month, day] = (next ?? startsOn).split("-").map(Number);
  // A common year, so the day before 03-01 is 02-28: a season never starts on 02-29.
  const before = new Date(Date.UTC(2001, month! - 1, day! - 1));
  const mm = String(before.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(before.getUTCDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

/** The MM-DD before the next season's start in `year`, so 02-29 in a leap year; `seasons` sorted by start. */
export function lastDayIn(year: string, seasons: readonly Season[], startsOn: string): string {
  const next = seasons.find((season) => season.startsOn > startsOn) ?? seasons[0]!;
  return addDays(`${year}-${next.startsOn}`, -1).slice(5);
}
