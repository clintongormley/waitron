import type { Transaction } from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import type { FloorBookingWindow } from "@waitron/venue-service";
import type { LayoutTable } from "./floor-plan.js";

export interface FloorBookingWarning {
  guestName: string;
  tableLabel: string;
  time: string;
  joined: boolean;
}

export function placeOf(table: LayoutTable | undefined, layout: ReadonlyMap<string, LayoutTable>) {
  const group = table?.partOf == null ? undefined : layout.get(table.partOf);
  if (group?.placement != null) return group;
  return table?.placement == null ? undefined : table;
}

function joinedIds(tables: readonly LayoutTable[]): Set<string> {
  return new Set(tables.flatMap(({ partOf }) => (partOf === null ? [] : [partOf])));
}

function affectedTables(
  followers: ReadonlyMap<string, string>,
  before: readonly LayoutTable[],
  after: readonly LayoutTable[],
) {
  const previous = new Map(before.map((table) => [table.id, table]));
  const current = new Map(after.map((table) => [table.id, table]));
  const previousGroups = joinedIds(before);
  const currentGroups = joinedIds(after);
  const affected = new Map<string, { tableLabel: string; joined: boolean }>();
  for (const [masterId, liveId] of followers) {
    const oldTable = previous.get(masterId);
    const newTable = current.get(masterId);
    const oldPlace = placeOf(oldTable, previous);
    const newPlace = placeOf(newTable, current);
    if (
      oldPlace?.id === newPlace?.id &&
      oldPlace?.label === newPlace?.label &&
      oldTable?.label === newTable?.label &&
      previousGroups.has(masterId) === currentGroups.has(masterId) &&
      JSON.stringify(oldPlace?.placement) === JSON.stringify(newPlace?.placement)
    )
      continue;
    if (oldPlace === undefined && newPlace === undefined) continue;
    const table = newPlace === undefined ? oldTable! : newTable!;
    const groups = newPlace === undefined ? previousGroups : currentGroups;
    affected.set(liveId, { tableLabel: table.label, joined: groups.has(masterId) });
  }
  return affected;
}

interface ComparedLayout {
  window: FloorBookingWindow;
  before: readonly LayoutTable[];
  after: readonly LayoutTable[];
}

export async function floorBookingWarnings(
  tx: Transaction,
  removals: readonly TableRemoval[],
  followers: ReadonlyMap<string, string>,
  layouts: readonly ComparedLayout[],
): Promise<FloorBookingWarning[]> {
  const changes = layouts
    .map(({ window, before, after }) => ({
      window,
      affected: affectedTables(followers, before, after),
    }))
    .filter(({ affected }) => affected.size > 0);
  const first = changes[0];
  if (first === undefined) return [];

  const warnings: FloorBookingWarning[] = [];
  const ids = [...new Set(changes.flatMap(({ affected }) => [...affected.keys()]))];
  // All windows cover the same business day, which can span two booking dates.
  for (const removal of removals) {
    const bookings = await removal.bookingsOnTables?.(
      tx,
      ids,
      first.window.fromDate,
      first.window.throughDate,
    );
    for (const booking of bookings ?? []) {
      const change = changes.find(
        ({ affected, window }) =>
          affected.has(booking.tableId) && window.includes(booking.date, booking.time),
      );
      const place = change?.affected.get(booking.tableId);
      if (place !== undefined)
        warnings.push({ guestName: booking.guestName, time: booking.time, ...place });
    }
  }
  return warnings;
}
