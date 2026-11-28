import { readVenue, type Transaction } from "@waitron/db";
import { issueClockIn, type TrustedClock } from "@waitron/fiscal";
import { AppError, classifySavedTimeZone, localCalendarDate } from "@waitron/shared";
import type { MenuApiDeps } from "./menu-api-deps.js";
import "./errors.js";

/** The day a takeaway-rate write starts from: the venue's calendar day of the clock issue reads, in
 * the zone issue reads, worked out as `issueMoment` works out the issue day. Refused while the start
 * waits for its time, since an unconfirmed clock could date the row on the wrong day. */
export async function takeawayVatDay(
  tx: Transaction,
  deps: Pick<MenuApiDeps, "clock" | "clockUnconfirmed">,
): Promise<string> {
  if (deps.clockUnconfirmed()) throw new AppError("clock.unconfirmed", {});
  const zone = classifySavedTimeZone((await readVenue(tx)).timeZone);
  if (zone.kind !== "valid") throw new AppError("venue.time_zone_invalid", { reason: zone.kind });
  return dayIn(zone.timeZone, deps.clock);
}

/** {@link takeawayVatDay} for display only: answered while the time waits, and null while the saved
 * zone is broken, so the menu settings still load. */
export async function takeawayVatToday(
  tx: Transaction,
  clock: TrustedClock,
): Promise<string | null> {
  const zone = classifySavedTimeZone((await readVenue(tx)).timeZone);
  return zone.kind === "valid" ? dayIn(zone.timeZone, clock) : null;
}

function dayIn(zone: string, clock: TrustedClock): string {
  const reading = issueClockIn(zone, clock).now();
  return localCalendarDate(reading.instant, reading.offsetMinutes);
}
