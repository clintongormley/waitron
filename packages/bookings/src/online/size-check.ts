import type { RoomLayout } from "../arrange/arrange-room.js";
import { overlap, type Occupation, type Stay } from "../arrange/room-clash.js";
import { upTo, type BookingProfile } from "./profile.js";

/** A booking where it sits; one on joined tables is one of these. */
export interface SeatedParty {
  party: number;
  zoneId: string;
  from: number;
  until: number;
}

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

/** Whether `booking` keeps to its zone's limit for its size beside the `others` already placed. */
export function withinSizeLimit(
  limit: number,
  booking: SeatedParty,
  others: readonly SeatedParty[],
): boolean {
  const alike = others.filter(
    (other) =>
      other.party === booking.party && other.zoneId === booking.zoneId && overlap(other, booking),
  );
  if (alike.length < limit) return true;
  // The count only rises when somebody arrives, so the busiest moment is an arrival. Everybody
  // counted at one before the stay is still there when it starts.
  return [booking, ...alike].every(
    ({ from }) => alike.filter((other) => other.from <= from && from < other.until).length < limit,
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
