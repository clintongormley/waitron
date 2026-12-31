import { encodePathSegment, navigationGuardFor } from "@waitron/ui";

/** The Calendar's address; every address below starts with it. */
export const openingHoursPath = "/opening-hours";

export const openingHoursPathFields = {
  view: "view",
  season: "season",
  department: "department",
  station: "station",
  show: "show",
  zone: "zone",
  paint: "paint",
  "special-day": "special-day",
  date: "date",
  occurrence: "occurrence",
  to: "to",
  dates: "dates",
  year: "year",
  month: "month",
  week: "week",
  "edit-season": "edit-season",
} as const;

/** Written with the URL controller's own encoder, so the screen reads back what was written. */
const pairsPath = (pairs: readonly (readonly [string, string])[]) =>
  [openingHoursPath, ...pairs.flat().map(encodePathSegment)].join("/");

const path = (parts: readonly (readonly [string, string | null | undefined])[]) =>
  pairsPath(parts.filter((part): part is readonly [string, string] => !!part[1]));

/** The Opening hours address of the season painter; an empty part is left out. */
export function seasonPainterPath(address: {
  seasonId?: string;
  departmentId?: string;
  zoneId?: string;
  month?: string | null;
  paint?: string;
}): string {
  return path([
    ["view", "season"],
    ["season", address.seasonId],
    ["department", address.departmentId],
    ["zone", address.zoneId],
    ["month", address.month],
    ["paint", address.paint],
  ]);
}

/** The Opening hours address of the special-day painter; an empty part is left out. */
export function specialDayPainterPath(address: {
  specialDayId: string | null;
  departmentId?: string;
  occurrence?: string;
  date?: string | null;
  /** A new day's last date; left out when it is `date`. */
  to?: string | null;
  dates?: readonly string[] | null;
  month?: string | null;
}): string {
  return path([
    ["view", "special-day"],
    ["special-day", address.specialDayId],
    ["occurrence", address.occurrence],
    ["department", address.departmentId],
    ["date", address.dates ? null : address.date],
    ["to", address.dates || address.to === address.date ? null : address.to],
    ["dates", address.dates?.join(",")],
    ["month", address.month],
  ]);
}

/** A module's Calendar view with its `<key>/<value>` pairs, empty values kept; a `view` pair is
 * left out, because it would name a second view. */
export function calendarViewPath(view: string, params: Readonly<Record<string, string>>): string {
  return pairsPath([["view", view], ...Object.entries(params).filter(([key]) => key !== "view")]);
}

/** Opening hours' month, or its year when no month is given. */
export function hoursPath(month?: string | null): string {
  return path([
    ["view", month ? "month" : "year"],
    ["month", month],
  ]);
}

export const periodsPath = "/periods";

export function painterOrigin(current: URL) {
  const destination = current.searchParams.get("back");
  if (!destination?.startsWith("/")) return undefined;
  const back = URL.parse(destination, current);
  if (!back || back.origin !== current.origin || back.searchParams.has("back")) return undefined;
  return back;
}

/** Painters can replace each other while keeping the address of the view underneath. */
export function closeLinkedPainter(current: URL, replace: (destination: URL) => void): boolean {
  const back = painterOrigin(current);
  if (!back) return false;
  const guard = navigationGuardFor(window);
  if (guard && guard.position.index > 0) history.back();
  else replace(back);
  return true;
}

export function keepPainterOrigin(destination: URL, origin: URL): URL {
  destination.searchParams.set(
    "back",
    origin.searchParams.get("back") ?? `${origin.pathname}${origin.search}${origin.hash}`,
  );
  return destination;
}

/** Only Calendar can show the notice. Close can also return to Periods. */
export function calendarReturn(baseHref?: string) {
  const current = new URL(navigationGuardFor(window)?.href ?? location.href);
  const back = painterOrigin(current);
  return back && /^\/opening-hours\/view\/(year|month|week)(?:\/|$)/.test(back.pathname)
    ? back
    : new URL(baseHref ?? hoursPath(), current);
}
