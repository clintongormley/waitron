import type { Transaction } from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import type { FloorBookingWindow } from "@waitron/venue-service";
import type { RoomPlans } from "./floor-revision.js";
import type { LayoutTable } from "./floor-plan.js";

export interface FloorBookingWarning {
  guestName: string;
  tableLabel: string;
  time: string;
  joined: boolean;
}

type Table = Pick<LayoutTable, "id" | "label" | "partOf"> & {
  placement: LayoutTable["placement"] | true;
};

export function placeOf<T extends Table>(table: T | undefined, layout: ReadonlyMap<string, T>) {
  const group = table?.partOf == null ? undefined : layout.get(table.partOf);
  if (group?.placement != null) return group;
  return table?.placement == null ? undefined : table;
}

function joinedIds(tables: readonly Table[]): Set<string> {
  return new Set(tables.flatMap(({ partOf }) => (partOf === null ? [] : [partOf])));
}

function affectedTables(
  followers: ReadonlyMap<string, string>,
  before: readonly Table[],
  after: readonly Table[],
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
  for (const booking of await bookingsForDay(tx, removals, ids, first.window)) {
    const change = changes.find(
      ({ affected, window }) =>
        affected.has(booking.tableId) && window.includes(booking.date, booking.time),
    );
    const place = change?.affected.get(booking.tableId);
    if (place !== undefined)
      warnings.push({ guestName: booking.guestName, time: booking.time, ...place });
  }
  return warnings;
}

export async function bookingsForDay(
  tx: Transaction,
  removals: readonly TableRemoval[],
  ids: readonly string[],
  {
    fromDate,
    throughDate,
    now,
  }: Pick<FloorBookingWindow, "fromDate" | "throughDate"> & {
    /** Null: everybody of those days, as `bookingsOnTables` says. */
    now: Date | null;
  },
) {
  const result = [];
  for (const removal of removals) {
    const rows = await removal.bookingsOnTables?.(tx, ids, fromDate, throughDate, now);
    if (rows) result.push(...rows);
  }
  return result;
}

export async function bookingsInWindow(
  tx: Transaction,
  removals: readonly TableRemoval[],
  ids: readonly string[],
  window: FloorBookingWindow,
) {
  return (await bookingsForDay(tx, removals, ids, window)).filter(({ date, time }) =>
    window.includes(date, time),
  );
}

// A live join and a saved group have different IDs. Compare their physical members.
export function changedLiveTables(
  followers: ReadonlyMap<string, string>,
  room: NonNullable<ReturnType<RoomPlans["get"]>>,
  saved: readonly LayoutTable[],
) {
  const members = (ids: string[]) => ids.sort().join(",");
  const before: Table[] = [];
  const after: Table[] = [];
  const ids = new Map<string, string>();
  const layout = new Map(saved.map((row) => [row.id, row]));
  const live = new Map(room.map((row) => [row.id, row]));
  for (const [master, id] of followers) {
    const row = live.get(id);
    const target = layout.get(master);
    if (!row || !target) continue;
    ids.set(id, id);
    const place = placeOf(target, layout);
    const oldGroup =
      row.joinId === null
        ? null
        : members(room.filter((r) => r.joinId === row.joinId).map((r) => r.id));
    const newGroup =
      place && place !== target
        ? members(
            saved.filter((r) => r.partOf === place.id).map((r) => followers.get(r.id) ?? r.id),
          )
        : null;
    before.push({
      id,
      label: row.name ?? row.label,
      partOf: oldGroup,
      placement: row.onFloor && !row.takenOff && row.x !== null ? true : null,
    });
    after.push({ id, label: target.label, partOf: newGroup, placement: place ? true : null });
    if (oldGroup && !row.takenOff)
      before.push({ id: oldGroup, label: row.groupName ?? "", placement: true, partOf: null });
    if (newGroup) after.push({ id: newGroup, label: place!.label, placement: true, partOf: null });
  }
  return affectedTables(ids, before, after);
}
