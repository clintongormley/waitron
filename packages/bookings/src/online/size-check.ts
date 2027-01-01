import type { RoomLayout } from "../arrange/arrange-room.js";
import { overlap, type Occupation, type Stay } from "../arrange/room-clash.js";
import { upTo, type BookingProfile } from "./profile.js";

/**
 * The zones that may take a party, each with the most bookings of that size at the same time,
 * Infinity for No limit; null: every zone, without limits.
 */
export function zoneLimits(
  { largestParty, zones }: Pick<BookingProfile, "largestParty" | "zones">,
  party: number,
): ReadonlyMap<string, number> | null {
  const limits = new Map<string, number>();
  if (largestParty !== null && party > largestParty) return limits;
  if (zones === null) return null;
  for (const { zoneId, sizes } of zones) {
    const limit = upTo(party, sizes)[party - 1] ?? Infinity;
    if (limit > 0) limits.set(zoneId, limit);
  }
  return limits;
}

/** By zone, the tables the profile leaves free for walk-ins. */
export function walkInTablesOf(
  profile: Pick<BookingProfile, "zones"> | null,
): ReadonlyMap<string, number> {
  return new Map(profile?.zones?.map(({ zoneId, walkInTables }) => [zoneId, walkInTables]));
}

/**
 * Whether a booking staying for `stay` keeps to its zone's `limit` for its size. `alike` are the
 * other bookings of that size in that zone; one on joined tables is there once.
 */
export function withinSizeLimit(limit: number, stay: Stay, alike: readonly Stay[]): boolean {
  const beside = alike.filter((other) => overlap(other, stay));
  if (beside.length < limit) return true;
  // The count only rises when somebody arrives, so the busiest moment is an arrival. Everybody
  // counted at one before the stay is still there when it starts.
  return [stay, ...beside].every(
    ({ from }) => beside.filter((other) => other.from <= from && from < other.until).length < limit,
  );
}

/**
 * For the tables a booking would take: whether `keep.tables` of the zone's tables would still stay
 * free throughout `stay`, beside the `others` already placed.
 */
export function keepsWalkInTables(
  keep: { zoneId: string; tables: number },
  { tables, units }: RoomLayout,
  stay: Stay,
  others: readonly Occupation[],
): (tableIds: readonly string[]) => boolean {
  const held = new Set(others.flatMap((other) => (overlap(other, stay) ? other.tableIds : [])));
  const inUnits = new Set(units.flatMap(({ tableIds }) => tableIds));
  // Without seats, a table cannot be used at that time.
  const usable = (place: { zoneId: string; seats: number }) =>
    place.zoneId === keep.zoneId && place.seats > 0;
  const free = [
    ...tables.filter((t) => usable(t) && !inUnits.has(t.id)).map(({ id }) => [id]),
    ...units.filter(usable).map(({ tableIds }) => tableIds),
  ].filter((ids) => !ids.some((id) => held.has(id)));
  return (tableIds) =>
    free.length - tableIds.length >= keep.tables ||
    free.filter((ids) => !ids.some((id) => tableIds.includes(id))).length >= keep.tables;
}
