import { and, asc, eq, getTableColumns, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import {
  diningTables,
  floorPlanPlacements,
  floorPlans,
  floorPlanTables,
  tableTypes,
  floorResetTables,
  floorZones,
  insertInChunks,
  shortNameColumns,
  newId,
  statementChunks,
  type Transaction,
} from "@waitron/db";
import type { FloorPlanSetSummary, TableRemoval } from "@waitron/module";
import { floorBookingWindows, type FloorBookingWindow } from "@waitron/venue-service";
import { floorBookingWarnings, type FloorBookingWarning } from "./floor-booking-warnings.js";
import { AppError, shortNameKey } from "@waitron/shared";
import type { Placement } from "./floor-reset-plan.js";
import { placedIdsAsRead } from "./floor-plan-sets.js";
import { placementOf, resetZone, spareLabels } from "./floor-today-store.js";
import { VENUE_SERVICE } from "./modules.js";
import { refusedByAModule, removeLiveTables, tablesTied } from "./table-removal.js";
import { resolveShortNames } from "./table-short-names.js";
import "./errors.js";

export interface PlanTable {
  id: string;
  liveTableId: string | null;
  label: string;
  shortName: string | null;
  typeId?: string;
  seats: number | null;
  fixed: boolean;
  placement: Placement | null;
  /** The size the table last had on the plan, kept by the save while it is off the plan. */
  keptSize: { width: number; height: number } | null;
  /** A joined table's parts, in label order; empty for any other table. */
  partIds: string[];
}

export interface LayoutRef {
  setId: string;
  zoneId: string;
}

export interface ZonePlan {
  zoneId: string;
  setId: string;
  setName: string;
  departmentId: string;
  /** 0 when the set has no layout of the zone yet. */
  revision: number;
  savedAt: string | null;
  tables: PlanTable[];
}

export interface ZonePlanSave {
  /** The copy's revision; 0 when the set had no layout of the zone. */
  revision: number;
  tables: {
    id?: string;
    key: string;
    label: string;
    shortName?: string;
    typeId?: string;
    seats: number | null;
    fixed: boolean;
    placement: Placement | null;
    /** The save keys of a joined table's parts. */
    partKeys: string[];
  }[];
}

export async function requireZone(tx: Transaction, zoneId: string): Promise<void> {
  const [zone] = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(and(eq(floorZones.id, zoneId), eq(floorZones.active, true)));
  if (zone === undefined) throw new AppError("zone.not_found", { zoneId });
}

export async function planOf(tx: Transaction, at: LayoutRef) {
  const [plan] = await tx
    .select({ id: floorPlans.id, revision: floorPlans.revision, savedAt: floorPlans.savedAt })
    .from(floorPlans)
    .where(and(eq(floorPlans.zoneId, at.zoneId), eq(floorPlans.setId, at.setId)));
  return plan;
}

/** The set, refused when it is unknown or its department does not hold the zone. */
async function requireSetOf(tx: Transaction, at: LayoutRef): Promise<FloorPlanSetSummary> {
  const [set] = await VENUE_SERVICE.readFloorPlanSets(tx, { setIds: [at.setId] });
  if (set === undefined) throw new AppError("floor_plan_set.not_found", { setId: at.setId });
  if (!set.zoneIds.includes(at.zoneId))
    throw new AppError("floor_plan_set.invalid", { field: "zoneId" });
  return set;
}

type MasterRow = typeof floorPlanTables.$inferSelect;

export type LayoutTable = MasterRow & {
  /** Where the layout puts the table; null when it leaves the table off. */
  placement: Placement | null;
  /** The size the table keeps in this layout while it is off it. */
  keptSize: { width: number; height: number } | null;
  /** The joined table this table is a part of. */
  partOf: string | null;
};

/**
 * The zone's tables, in label order, each with its place and kept size in layout `planId`; with no
 * layout, every table is off.
 */
export async function layoutTables(
  tx: Transaction,
  zoneId: string,
  planId: string | null,
): Promise<LayoutTable[]> {
  const inLayout = (column: SQLiteColumn): SQL => (planId === null ? sql`0` : eq(column, planId));
  const rows = await tx
    .select({
      ...getTableColumns(floorPlanTables),
      partOf: floorPlanTables.partOfTableId,
      placedX: floorPlanPlacements.x,
      placedY: floorPlanPlacements.y,
      placedWidth: floorPlanPlacements.width,
      placedHeight: floorPlanPlacements.height,
      placedShape: floorPlanPlacements.shape,
      placedRotation: floorPlanPlacements.rotation,
      keptWidth: floorPlanPlacements.width,
      keptHeight: floorPlanPlacements.height,
    })
    .from(floorPlanTables)
    .leftJoin(
      floorPlanPlacements,
      and(
        inLayout(floorPlanPlacements.planId),
        eq(floorPlanPlacements.planTableId, floorPlanTables.id),
      ),
    )
    .where(eq(floorPlanTables.zoneId, zoneId))
    .orderBy(asc(floorPlanTables.label));
  return rows.map(
    ({
      placedX,
      placedY,
      placedWidth,
      placedHeight,
      placedShape,
      placedRotation,
      keptWidth,
      keptHeight,
      ...row
    }) => ({
      ...row,
      placement: placementOf({
        x: placedX,
        y: placedY,
        width: placedWidth,
        height: placedHeight,
        shape: placedShape,
        rotation: placedRotation,
      }),
      keptSize:
        placedX !== null || keptWidth === null || keptHeight === null
          ? null
          : { width: keptWidth, height: keptHeight },
    }),
  );
}

/** Each master table's live table, for the masters that have one. */
export async function followersOf(
  tx: Transaction,
  masterIds: string[],
): Promise<Map<string, string>> {
  if (masterIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: diningTables.id, planTableId: diningTables.planTableId })
    .from(diningTables)
    .where(inArray(diningTables.planTableId, masterIds));
  return new Map(rows.map((row) => [row.planTableId!, row.id]));
}

async function planTables(tx: Transaction, masters: LayoutTable[]): Promise<PlanTable[]> {
  const followers = await followersOf(
    tx,
    masters.map((m) => m.id),
  );
  const byJoined = new Map<string, string[]>();
  for (const m of masters) {
    if (m.partOf === null) continue;
    const parts = byJoined.get(m.partOf);
    if (parts === undefined) byJoined.set(m.partOf, [m.id]);
    else parts.push(m.id);
  }
  return placedAsRead(masters).map((master) => ({
    id: master.id,
    liveTableId: followers.get(master.id) ?? null,
    label: master.label,
    shortName: master.shortName,
    ...(master.typeId === null ? {} : { typeId: master.typeId }),
    seats: master.seats,
    fixed: master.fixed,
    placement: master.placement,
    keptSize: master.keptSize,
    partIds: byJoined.get(master.id) ?? [],
  }));
}

/** The layout's tables with each place as the layout reads it (`placedIdsAsRead`). */
export function placedAsRead(masters: readonly LayoutTable[]): LayoutTable[] {
  const placed = placedIdsAsRead(
    masters.map((m) => ({ id: m.id, placed: m.placement !== null, partOf: m.partOf })),
  );
  return masters.map((master) =>
    master.placement === null || placed.has(master.id) ? master : { ...master, placement: null },
  );
}

/** A set's layout of a zone; with no layout row yet, the zone's tables all off, at revision 0. */
export async function readLayout(tx: Transaction, at: LayoutRef): Promise<ZonePlan> {
  await requireZone(tx, at.zoneId);
  const set = await requireSetOf(tx, at);
  const plan = await planOf(tx, at);
  return {
    zoneId: at.zoneId,
    setId: at.setId,
    setName: set.name,
    departmentId: set.departmentId,
    revision: plan?.revision ?? 0,
    savedAt: plan?.savedAt ?? null,
    tables: await planTables(tx, await layoutTables(tx, at.zoneId, plan?.id ?? null)),
  };
}

function invalid(field: string): AppError {
  return new AppError("floor_plan.invalid", { field });
}

function wholeIn(value: unknown, low: number, high: number): boolean {
  return Number.isInteger(value) && (value as number) >= low && (value as number) <= high;
}

/** The ranges `floor_plan_placements`' checks hold. */
function checkPlacement(placement: Placement, at: string): void {
  const ranges: [keyof Placement, number, number][] = [
    ["x", 0, 999],
    ["y", 0, 999],
    ["width", 1, 99],
    ["height", 1, 99],
  ];
  for (const [name, low, high] of ranges) {
    if (!wholeIn(placement[name], low, high)) throw invalid(`${at}.placement.${name}`);
  }
  if (placement.shape !== "rect" && placement.shape !== "round") {
    throw invalid(`${at}.placement.shape`);
  }
  if (!wholeIn(placement.rotation, 0, 345) || placement.rotation % 15 !== 0) {
    throw invalid(`${at}.placement.rotation`);
  }
}

function checkEntries(input: ZonePlanSave): void {
  const keys = new Set<string>();
  const ids = new Set<string>();
  input.tables.forEach((table, index) => {
    const at = `tables.${index}`;
    if (keys.has(table.key)) throw invalid(`${at}.key`);
    keys.add(table.key);
    if (typeof table.label !== "string" || table.label.trim() === "") throw invalid(`${at}.label`);
    if (table.seats !== null && !wholeIn(table.seats, 0, 999)) throw invalid(`${at}.seats`);
    if (table.placement !== null) checkPlacement(table.placement, at);
    const ref = table.id;
    if (ref !== undefined) {
      if (ids.has(ref)) throw invalid(`${at}.id`);
      ids.add(ref);
    }
  });
  checkParts(input.tables);
}

function checkParts(tables: ZonePlanSave["tables"]): void {
  const byKey = new Map(tables.map((table) => [table.key, table]));
  const claimed = new Set<string>();
  tables.forEach((table, index) => {
    if (table.partKeys.length === 0) return;
    const at = `tables.${index}.partKeys`;
    // An entry with no partKeys is a plain table, so a joined table stripped of every part
    // saves as a plain one; the editor refuses that before sending.
    if (table.partKeys.length < 2) throw invalid(at);
    for (const key of table.partKeys) {
      const part = byKey.get(key);
      if (part === undefined) throw invalid(at);
      if (part.placement !== null && table.placement !== null) throw invalid(at);
      if (part.partKeys.length > 0) throw invalid(at);
      if (claimed.has(key)) throw invalid(at);
      claimed.add(key);
    }
    if (table.seats === null || table.seats < 1) throw invalid(`tables.${index}.seats`);
  });
}

/**
 * Other zones' tables, read once for a save's checks: their labels, and the short names they hold
 * by key, each mapped to its holder's full name. A table with no short name is shown by its full
 * name, so that name is held too. Plan tables come first, so a name both hold is named by the
 * plan's table.
 */
async function otherZonesTaken(
  tx: Transaction,
  zoneId: string,
): Promise<{ labels: Set<string>; shortNames: Map<string, string> }> {
  const masters = await tx
    .select({ label: floorPlanTables.label, shortName: floorPlanTables.shortName })
    .from(floorPlanTables)
    .where(ne(floorPlanTables.zoneId, zoneId));
  const live = await tx
    .select({ label: diningTables.label, shortName: diningTables.shortName })
    .from(diningTables)
    .where(ne(diningTables.zoneId, zoneId));
  const labels = new Set<string>();
  const shortNames = new Map<string, string>();
  for (const { label, shortName } of [...masters, ...live]) {
    labels.add(label);
    const key = shortNameKey(shortName ?? label);
    if (!shortNames.has(key)) shortNames.set(key, label);
  }
  return { labels, shortNames };
}

type CheckedTable = Omit<ZonePlanSave["tables"][number], "shortName"> & {
  shortName: string | null;
};

/** What a passed check read, for the save to reuse. */
interface CheckedZonePlanSave {
  plan: Awaited<ReturnType<typeof planOf>>;
  /** The plan's tables, by label. */
  masters: LayoutTable[];
  followers: ReadonlyMap<string, string>;
  /** The save's tables, each with its resolved short name. */
  tables: CheckedTable[];
  /** The saved set's department. */
  departmentId: string;
}

/** Checks a save of a set's layout without writing it. */
export async function checkLayoutSave(
  tx: Transaction,
  removals: readonly TableRemoval[],
  at: LayoutRef,
  input: ZonePlanSave,
  now: Date = new Date(),
): Promise<void> {
  await checkSave(tx, removals, at, input, now);
}

async function checkSave(
  tx: Transaction,
  removals: readonly TableRemoval[],
  at: LayoutRef,
  input: ZonePlanSave,
  now: Date,
): Promise<CheckedZonePlanSave> {
  const { zoneId } = at;
  await requireZone(tx, zoneId);
  const { departmentId } = await requireSetOf(tx, at);
  const plan = await planOf(tx, at);
  const revision = plan?.revision ?? 0;
  if (input.revision !== revision) {
    throw new AppError("floor_plan.out_of_date", { zoneId, revision });
  }
  // A set's layout shares the zone's tables, so it holds them all even before its first save.
  const masters = await layoutTables(tx, zoneId, plan?.id ?? null);
  const masterById = new Map(masters.map((m) => [m.id, m]));
  const followers = await followersOf(tx, [
    ...new Set([...masterById.keys(), ...input.tables.flatMap((t) => t.id ?? [])]),
  ]);
  checkEntries(input);
  const types = new Map(
    (
      await tx
        .select({ id: tableTypes.id, seats: tableTypes.seats })
        .from(tableTypes)
        .where(eq(tableTypes.departmentId, departmentId))
    ).map((t) => [t.id, t.seats]),
  );
  const tables = input.tables.map((table, index) => {
    const typeId =
      table.typeId ??
      (table.partKeys.length || table.id === undefined ? null : masterById.get(table.id)?.typeId);
    if (typeId === null || typeId === undefined) return table;
    const seats = types.get(typeId);
    if (seats === undefined) throw new AppError("table_type.not_found", { typeId });
    if (table.partKeys.length > 0) throw invalid(`tables.${index}.typeId`);
    return { ...table, typeId, seats };
  });
  for (const table of tables) {
    if (table.id !== undefined && !masterById.has(table.id)) {
      throw new AppError("table.not_found", { tableId: table.id });
    }
  }

  const taken = await otherZonesTaken(tx, zoneId);
  const seen = new Set<string>();
  for (const table of tables) {
    const label = table.label.trim();
    if (seen.has(label) || taken.labels.has(label))
      throw new AppError("table.label_taken", { label });
    seen.add(label);
  }
  const shortNames = resolveShortNames(
    tables.map((table) => {
      const master = table.id === undefined ? undefined : masterById.get(table.id);
      return {
        label: table.label,
        ...(table.shortName === undefined ? {} : { shortName: table.shortName }),
        ...(master === undefined
          ? {}
          : { stored: { label: master.label, shortName: master.shortName } }),
      };
    }),
    taken.shortNames,
  );
  // A table left with no short name is shown by its full name, so one this save adds or renames
  // may not read as another zone's table. A table it leaves as stored is never refused here.
  tables.forEach((table, index) => {
    if (shortNames[index] !== null) return;
    const label = table.label.trim();
    const master = table.id === undefined ? undefined : masterById.get(table.id);
    if (master !== undefined && master.label === label) return;
    const takenBy = taken.shortNames.get(shortNameKey(label));
    if (takenBy !== undefined) throw new AppError("table.label_taken", { label, takenBy });
  });

  const kept = new Set(tables.map((t) => t.id));
  const liveIds = masters.flatMap((m) => (kept.has(m.id) ? [] : (followers.get(m.id) ?? [])));
  const refusals = await refusedByAModule(tx, removals, liveIds, now);
  for (const liveId of liveIds) {
    const refusal = refusals.get(liveId);
    if (refusal !== undefined) throw refusal;
  }
  return {
    plan,
    masters,
    followers,
    tables: tables.map((table, index) => ({ ...table, shortName: shortNames[index]! })),
    departmentId,
  };
}

function masterColumns(table: CheckedTable) {
  return {
    typeId: table.typeId ?? null,
    shortName: table.shortName,
    seats: table.seats,
    fixed: table.fixed,
  };
}

/** A zone's first save builds today's plan at once, from the layout due now. */
async function firstSaveReset(
  tx: Transaction,
  removals: readonly TableRemoval[],
  zoneId: string,
  now: Date,
): Promise<void> {
  const [today] = await tx
    .select({ businessDay: floorZones.todayBusinessDay })
    .from(floorZones)
    .where(eq(floorZones.id, zoneId));
  if (today?.businessDay == null) await resetZone(tx, removals, zoneId, now, "due");
}

export interface SavedLayout {
  revision: number;
  ids: Record<string, string>;
  bookingWarnings?: FloorBookingWarning[];
}

/**
 * Writes a checked save to a set's layout. A save that changes the zone's shared tables moves
 * the revision of every layout of the zone in the set's department, writing the missing ones,
 * so an editor open on another set cannot save a stale table list over it. A zone's first save
 * builds today's plan.
 */
export async function saveLayout(
  tx: Transaction,
  removals: readonly TableRemoval[],
  at: LayoutRef,
  input: ZonePlanSave,
  now: Date = new Date(),
): Promise<SavedLayout> {
  const checked = await checkSave(tx, removals, at, input, now);
  const shared = changedShared(checked.masters, checked.tables);
  const warningLayouts: { ref: LayoutRef; window: FloorBookingWindow; before: LayoutTable[] }[] =
    [];
  if (
    checked.followers.size > 0 &&
    removals.some((removal) => removal.bookingsOnTables !== undefined)
  ) {
    const windows = await floorBookingWindows(tx, checked.departmentId, now);
    for (const [setId, window] of windows) {
      if (setId !== at.setId && !shared) continue;
      const ref = { ...at, setId };
      const before =
        setId === at.setId
          ? checked.masters
          : await layoutTables(tx, at.zoneId, (await planOf(tx, ref))?.id ?? null);
      warningLayouts.push({ ref, window, before });
    }
  }
  const saved = await writeSave(tx, at, checked, now, removals);
  if (shared) await bumpLayoutRevisions(tx, checked.departmentId, at.zoneId, now, at.setId);
  await firstSaveReset(tx, removals, at.zoneId, now);
  // The first reset creates its own tables. Only reserve names still free after it runs.
  const tables = checked.tables;
  if (tables.some((table) => table.id === undefined)) {
    const { zoneId } = at;
    const live = await tx
      .select({ label: diningTables.label, shortName: diningTables.shortName })
      .from(diningTables)
      .where(eq(diningTables.zoneId, zoneId));
    const labels = new Set(live.map((row) => row.label));
    const names = new Set(live.map((row) => shortNameKey(row.shortName ?? row.label)));
    const working = tables.flatMap((table) => {
      if (table.id !== undefined || table.partKeys.length > 0) return [];
      const label = table.label.trim();
      if (labels.has(label) || names.has(shortNameKey(table.shortName ?? label))) return [];
      return [
        { zoneId, label, planTableId: saved.ids[table.key]!, ...shortNameColumns(table.shortName) },
      ];
    });
    await insertInChunks(tx, diningTables, working);
  }
  const answer: SavedLayout = { revision: saved.revision, ids: saved.ids };
  const layouts = [];
  for (const { ref, before, window } of warningLayouts) {
    const after = await layoutTables(tx, at.zoneId, (await planOf(tx, ref))?.id ?? null);
    layouts.push({ window, before, after });
  }
  const bookingWarnings = await floorBookingWarnings(tx, removals, checked.followers, layouts);
  if (bookingWarnings.length > 0) answer.bookingWarnings = bookingWarnings;
  return answer;
}

async function writeSave(
  tx: Transaction,
  at: LayoutRef,
  checked: CheckedZonePlanSave,
  now: Date,
  removals: readonly TableRemoval[],
): Promise<{ revision: number; ids: Record<string, string> }> {
  const { zoneId, setId } = at;
  const { masters, tables } = checked;
  const savedAt = now.toISOString();
  let plan = checked.plan;
  if (plan === undefined) {
    [plan] = await tx
      .insert(floorPlans)
      .values({ zoneId, setId, revision: 0, savedAt })
      .returning({ id: floorPlans.id, revision: floorPlans.revision, savedAt: floorPlans.savedAt });
  }
  const planId = plan!.id;

  const kept = new Set(tables.flatMap((t) => (t.id === undefined ? [] : [t.id])));
  const deleted = masters.filter((m) => !kept.has(m.id)).map((m) => m.id);
  // A deleted table may stand in another set's layout of the zone too.
  await tx
    .delete(floorPlanPlacements)
    .where(
      or(eq(floorPlanPlacements.planId, planId), inArray(floorPlanPlacements.planTableId, deleted)),
    );
  const masterOf = new Map(masters.map((m) => [m.id, m]));
  if (deleted.length > 0) {
    const hidden = await tx
      .select({ id: diningTables.id })
      .from(diningTables)
      .where(and(inArray(diningTables.planTableId, deleted), eq(diningTables.onFloor, false)));
    const ids = hidden.map((t) => t.id);
    const tied = await tablesTied(tx, ids);
    await removeLiveTables(
      tx,
      removals,
      ids.filter((id) => !tied.has(id)),
      now,
    );
    await tx
      .update(floorPlanTables)
      .set({ partOfTableId: null })
      .where(inArray(floorPlanTables.partOfTableId, deleted));
    await tx
      .update(diningTables)
      .set({ planTableId: null })
      .where(inArray(diningTables.planTableId, deleted));
    await tx
      .update(floorResetTables)
      .set({ planTableId: null })
      .where(inArray(floorResetTables.planTableId, deleted));
    await tx.delete(floorPlanTables).where(inArray(floorPlanTables.id, deleted));
  }

  // Each renamed table first steps aside under a spare name, so a swap or a rename onto a name
  // another row is giving up never meets the unique (zone_id, label) key halfway.
  const spare = spareLabels(
    tables.flatMap((t) =>
      t.id !== undefined && masterOf.get(t.id)!.label !== t.label.trim() ? [t.id] : [],
    ),
    new Set([...masters.map((m) => m.label), ...tables.map((t) => t.label.trim())]),
  );
  for (const [id, label] of spare) {
    await tx.update(floorPlanTables).set({ label }).where(eq(floorPlanTables.id, id));
  }
  // A Map, because a draft key is any string: on a plain object `__proto__` sets the prototype.
  const ids = new Map<string, string>();
  const created: (typeof floorPlanTables.$inferInsert)[] = [];
  for (const table of tables) {
    const id = table.id ?? newId();
    ids.set(table.key, id);
    if (table.id === undefined) {
      created.push({ id, zoneId, label: table.label.trim(), ...masterColumns(table) });
    }
  }
  if (created.length > 0) await tx.insert(floorPlanTables).values(created);
  for (const table of tables) {
    if (table.id === undefined) continue;
    const next = { label: table.label.trim(), ...masterColumns(table) };
    const current = masterOf.get(table.id)!;
    if ((Object.keys(next) as (keyof typeof next)[]).every((k) => current[k] === next[k])) continue;
    await tx.update(floorPlanTables).set(next).where(eq(floorPlanTables.id, table.id));
  }
  const placements = tables.flatMap((table) => {
    const previous = table.id === undefined ? undefined : masterOf.get(table.id);
    const size = table.placement ?? previous?.placement ?? previous?.keptSize;
    if (size === undefined || size === null) return [];
    return [
      {
        planId,
        planTableId: ids.get(table.key)!,
        width: size.width,
        height: size.height,
        x: table.placement?.x ?? null,
        y: table.placement?.y ?? null,
        shape: table.placement?.shape ?? null,
        rotation: table.placement?.rotation ?? null,
      },
    ];
  });
  if (placements.length > 0) await tx.insert(floorPlanPlacements).values(placements);
  const partOf = new Map(
    tables.flatMap((table) => table.partKeys.map((key) => [ids.get(key)!, ids.get(table.key)!])),
  );
  const membership = tables.map((table) => {
    const id = ids.get(table.key)!;
    return { id, parent: partOf.get(id) ?? null };
  });
  for (const rows of statementChunks(floorPlanTables, membership)) {
    await tx
      .update(floorPlanTables)
      .set({
        partOfTableId: sql`case ${floorPlanTables.id} ${sql.join(
          rows.map((row) => sql`when ${row.id} then ${row.parent}`),
          sql` `,
        )} end`,
      })
      .where(
        inArray(
          floorPlanTables.id,
          rows.map((row) => row.id),
        ),
      );
  }

  const revision = plan!.revision + 1;
  await tx.update(floorPlans).set({ revision, savedAt }).where(eq(floorPlans.id, planId));

  return { revision, ids: Object.fromEntries(ids) };
}

/**
 * Whether the save added, deleted or renamed a table, or changed its short name, seats,
 * "Moveable" or parts.
 */
function changedShared(masters: LayoutTable[], tables: CheckedTable[]): boolean {
  if (tables.length !== masters.length || tables.some((t) => t.id === undefined)) return true;
  const masterOf = new Map(masters.map((m) => [m.id, m]));
  for (const table of tables) {
    const master = masterOf.get(table.id!)!;
    if (
      master.label !== table.label.trim() ||
      master.shortName !== table.shortName ||
      master.typeId !== (table.typeId ?? null) ||
      master.seats !== table.seats ||
      master.fixed !== table.fixed
    ) {
      return true;
    }
  }
  const parentOf = new Map(
    tables.flatMap((table) => table.partKeys.map((key) => [key, table.id!] as const)),
  );
  return tables.some(
    (table) => masterOf.get(table.id!)!.partOf !== (parentOf.get(table.key) ?? null),
  );
}

export async function bumpLayoutRevisions(
  tx: Transaction,
  departmentId: string,
  zoneId: string,
  now: Date,
  savedSet?: string,
) {
  const sets = await VENUE_SERVICE.readFloorPlanSets(tx, {
    departmentId: departmentId,
  });
  const others = sets.map((s) => s.setId).filter((id) => id !== savedSet);
  if (others.length > 0) {
    const existing = await tx
      .select({ setId: floorPlans.setId })
      .from(floorPlans)
      .where(and(eq(floorPlans.zoneId, zoneId), inArray(floorPlans.setId, others)));
    await tx
      .update(floorPlans)
      .set({ revision: sql`${floorPlans.revision} + 1` })
      .where(and(eq(floorPlans.zoneId, zoneId), inArray(floorPlans.setId, others)));
    const held = new Set(existing.map((row) => row.setId));
    const missing = others.filter((id) => !held.has(id));
    if (missing.length > 0) {
      await tx.insert(floorPlans).values(
        missing.map((setId) => ({
          zoneId: zoneId,
          setId,
          revision: 1,
          savedAt: now.toISOString(),
        })),
      );
    }
  }
}
