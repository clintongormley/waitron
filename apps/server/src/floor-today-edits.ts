import {
  type Transaction,
  diningTables,
  todaySet,
  tableMerges,
  floorResetTables,
  floorZones,
  readVenueClock,
} from "@waitron/db";
import { civilDateOf } from "@waitron/reporting";
import type { TableRemoval } from "@waitron/module";
import { floorBookingWindows } from "@waitron/venue-service";
import { groupStep, AppError, NEW_TABLE_SIZE } from "@waitron/shared";
import { and, eq, inArray, or } from "drizzle-orm";
import { tableNeedsMoving, markMoved } from "./floor-today-mark-moved.js";
import { leaveMerges } from "./floor-today-merges.js";
import { deliveryTablesMatching, foodOnItsWay } from "./delivery-release.js";
import {
  refuseDeliveryPending,
  placementOf,
  placementColumns,
  writeSavedJoin,
} from "./floor-today-store.js";
import { todayOf, refuseUnmovable, refuseUnfree, refuseNeedsMoving } from "./floor-today-table.js";
import { withMovedSlips } from "./moved-slips.js";
import type { TradingContext } from "./trading-context.js";
import "./errors.js";

/** Moves the table's top-left corner to `at`; a merge's members all move by the same distance. */
export async function moveToday(
  tx: Transaction,
  tableId: string,
  at: { x: number; y: number },
): Promise<void> {
  const today = await todayOf(tx, tableId);
  refuseUnmovable(today);
  const members = (today.merge?.members ?? [today.row]).filter((m) => m.x !== null);
  const { dx, dy } = groupStep(
    members.map((m) => ({ x: m.x!, y: m.y! })),
    { x: at.x - today.row.x!, y: at.y - today.row.y! },
  );
  for (const member of members) {
    await tx
      .update(diningTables)
      .set(todaySet({ x: member.x! + dx, y: member.y! + dy }))
      .where(eq(diningTables.id, member.tableId));
  }
}
/** Turns the table 15° clockwise about its centre: its corner, `x` and `y`, does not change. */
export async function rotateToday(tx: Transaction, tableId: string): Promise<void> {
  const today = await todayOf(tx, tableId);
  refuseUnmovable(today);
  if (today.merge !== null) throw new AppError("table.merged", { tableId });
  await tx
    .update(diningTables)
    .set(todaySet({ rotation: (today.row.rotation! + 15) % 360 }))
    .where(eq(diningTables.id, today.row.tableId));
}
/** Puts a spare on the map with its top-left corner at `at`; a table with a place is left alone. */
export async function placeSpareToday(
  tx: Transaction,
  tableId: string,
  at: { x: number; y: number },
): Promise<void> {
  const { row } = await todayOf(tx, tableId);
  if (row.takenOff) throw new AppError("table.taken_off", { tableId });
  if (row.x !== null) return;
  if (row.fixed) throw new AppError("table.fixed", { tableId });
  await tx
    .update(diningTables)
    .set(
      todaySet({
        x: at.x,
        y: at.y,
        width: NEW_TABLE_SIZE,
        height: NEW_TABLE_SIZE,
        shape: "rect",
        rotation: 0,
      }),
    )
    .where(eq(diningTables.id, row.tableId));
}
/** Takes a free table or joined group off the layout, keeping its places. */
export async function takeOffToday(
  tx: Transaction,
  tableId: string,
  removals: readonly TableRemoval[],
  now: Date,
): Promise<void> {
  const { row, merge, zoneId } = await todayOf(tx, tableId);
  const members = merge?.members ?? [row];
  if (members.every((member) => member.takenOff)) return;
  const ids = members.map((member) => member.tableId);
  await refuseUnfree(tx, ids);
  for (const id of ids) await refuseDeliveryPending(tx, id);
  await refuseBooked(tx, zoneId, ids, removals, now);
  await setTakenOff(tx, ids, now.toISOString());
}

async function refuseBooked(
  tx: Transaction,
  zoneId: string,
  ids: readonly string[],
  removals: readonly TableRemoval[],
  now: Date,
): Promise<void> {
  if (!removals.some((removal) => removal.bookingsOnTables !== undefined)) return;
  const [zone] = await tx
    .select({
      departmentId: floorZones.departmentId,
      setId: floorZones.todaySetId,
      occurrence: floorZones.todayOccurrence,
    })
    .from(floorZones)
    .where(eq(floorZones.id, zoneId));
  if (zone?.setId == null) return;
  const window = (
    await floorBookingWindows(tx, zone.departmentId, now, {
      setId: zone.setId,
      occurrence: zone.occurrence,
    })
  ).get(zone.setId);
  if (window === undefined) return;
  for (const removal of removals) {
    const bookings = await removal.bookingsOnTables?.(tx, ids, window.fromDate, window.throughDate);
    const booked = bookings?.find(({ date, time }) => window.includes(date, time));
    if (booked !== undefined)
      throw new AppError("table.booked", {
        tableId: booked.tableId,
        date: booked.date,
        time: booked.time,
        ...(booked.date === civilDateOf(now, (await readVenueClock(tx)).timeZone)
          ? { moveBookingId: booked.id }
          : {}),
      });
  }
}

export async function putBackToday(tx: Transaction, tableId: string): Promise<void> {
  const { row, merge } = await todayOf(tx, tableId);
  const ids = (merge?.members ?? [row]).map((member) => member.tableId);
  await setTakenOff(tx, ids, null);
}

async function setTakenOff(
  tx: Transaction,
  ids: string[],
  takenOffAt: string | null,
): Promise<void> {
  const takenOff = takenOffAt !== null;
  await tx
    .update(diningTables)
    .set(todaySet({ takenOff, takenOffAt }))
    .where(inArray(diningTables.id, ids));
  // When today's layout is still waiting for a table, applying it must keep today's choice.
  await tx
    .update(floorResetTables)
    .set({ takenOff })
    .where(and(inArray(floorResetTables.tableId, ids), eq(floorResetTables.pending, true)));
}
/** Today's seats for the table, or for its merge when it is in one. */
export async function seatsToday(tx: Transaction, tableId: string, seats: number): Promise<void> {
  const today = await todayOf(tx, tableId);
  if (today.row.takenOff) throw new AppError("table.taken_off", { tableId });
  if (today.merge !== null) {
    await tx.update(tableMerges).set({ seats }).where(eq(tableMerges.id, today.merge.joinId));
    return;
  }
  await tx
    .update(diningTables)
    .set(todaySet({ seats }))
    .where(eq(diningTables.id, today.row.tableId));
}
export async function backToSaved(
  tx: Transaction,
  cfg: TradingContext,
  removals: readonly TableRemoval[],
  tableId: string,
  now: Date,
): Promise<void> {
  const { merge } = await todayOf(tx, tableId);
  if (await tableNeedsMoving(tx, tableId)) return markMoved(tx, removals, tableId, now);
  const members = merge?.members.map((member) => member.tableId) ?? [tableId];
  if (merge !== null)
    await refuseNeedsMoving(
      tx,
      members.filter((id) => id !== tableId),
    );
  const rows = await tx
    .select()
    .from(floorResetTables)
    .where(inArray(floorResetTables.tableId, members));
  const byTable = new Map(rows.map((row) => [row.tableId, row]));
  const saved = members.map((id) => {
    const row = byTable.get(id);
    if (row === undefined || row.remove)
      throw new AppError("table.not_on_today_plan", { tableId: id });
    return row;
  });
  let restored = saved;
  if (merge !== null) {
    const spares = saved.filter((row) => row.x === null).map((row) => row.tableId!);
    await refuseUnfree(tx, spares);
    const deliverySpares = await deliveryTablesMatching(tx, spares, foodOnItsWay());
    // Keep the destination where the runner expects to find it.
    restored = saved.filter((row) => !deliverySpares.has(row.tableId!));
  }
  await withMovedSlips(tx, cfg, merge === null ? null : { tables: members }, async () => {
    await leaveMerges(tx, members);
    for (const row of restored) {
      await tx
        .update(diningTables)
        .set(
          todaySet({
            seats: row.seats,
            fixed: row.fixed,
            ...placementColumns(placementOf(row)),
            takenOff: false,
            takenOffAt: null,
          }),
        )
        .where(eq(diningTables.id, row.tableId!));
    }
    if (merge !== null) await restoreSavedJoins(tx, restored);
  });
}

async function restoreSavedJoins(
  tx: Transaction,
  restored: readonly (typeof floorResetTables.$inferSelect)[],
): Promise<void> {
  const parents = [
    ...new Set(
      restored.flatMap((row) => (row.partOfResetTableId === null ? [] : [row.partOfResetTableId])),
    ),
  ];
  if (parents.length === 0) return;
  const rows = await tx
    .select()
    .from(floorResetTables)
    .where(
      or(
        inArray(floorResetTables.id, parents),
        inArray(floorResetTables.partOfResetTableId, parents),
      ),
    );
  const restoredIds = new Set(restored.map((row) => row.id));
  for (const joined of rows) {
    if (!parents.includes(joined.id) || joined.x === null || joined.remove) continue;
    const parts = rows.filter((row) => row.partOfResetTableId === joined.id);
    if (parts.every((row) => restoredIds.has(row.id))) await writeSavedJoin(tx, joined, parts);
  }
}
