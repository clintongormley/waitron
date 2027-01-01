import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  staffRoles,
  readSettings,
  saveSettings,
  floorPlanSets,
  departments,
  departmentTransferDestinations,
  deviceApprovedProfiles,
  deviceProfiles,
  devices,
  floorZones,
  menuPeriods,
  routingCellPeriods,
  routingCells,
  removeIdsFromJson,
  openingHours,
  type Transaction,
} from "@waitron/db";
import {
  compareNamedLabels,
  createLabelComparator,
  type DeleteImpactItem,
  type DeleteTarget,
} from "@waitron/shared";

import { COLLECTION_SETTINGS } from "./collection-settings.js";

function targets(rows: DeleteTarget[]) {
  const compare = createLabelComparator();
  return [
    ...new Map(
      rows.map((row) => [
        row.id,
        { id: row.id, name: row.name, ...(row.deleted ? { deleted: true } : {}) },
      ]),
    ).values(),
  ].sort((a, b) => compare(a.name, b.name) || a.id.localeCompare(b.id));
}

export async function staffRoleRemovals(
  tx: Transaction,
  kind: "station" | "department",
  id: string,
): Promise<DeleteImpactItem[]> {
  const column =
    kind === "station" ? staffRoles.worksInStationIds : staffRoles.worksInDepartmentIds;
  const roles = await tx
    .select({ id: staffRoles.id, name: staffRoles.name })
    .from(staffRoles)
    .where(
      and(
        isNull(staffRoles.hiddenAt),
        sql`exists (select 1 from json_each(${column}) where value = ${id})`,
      ),
    );
  return roles.length ? [{ key: "staff_roles", count: roles.length, targets: targets(roles) }] : [];
}

async function settings(
  tx: Transaction,
  requestedZones: readonly string[],
  requestedDepartment: string | null,
) {
  const zones = await tx
    .select()
    .from(floorZones)
    .where(inArray(floorZones.id, [...requestedZones]));
  const zoneIds = zones.map((row) => row.id);
  const [department] = await tx
    .select()
    .from(departments)
    .where(eq(departments.id, requestedDepartment ?? ""));
  const departmentId = department?.id ?? null;
  const cells = await tx.select().from(routingCells).where(inArray(routingCells.zoneId, zoneIds));
  const periods = await tx
    .select()
    .from(routingCellPeriods)
    .where(
      or(
        inArray(
          routingCellPeriods.cellId,
          cells.map((row) => row.id),
        ),
        departmentId === null
          ? undefined
          : inArray(
              routingCellPeriods.periodId,
              tx
                .select({ id: menuPeriods.id })
                .from(menuPeriods)
                .where(eq(menuPeriods.departmentId, departmentId)),
            ),
      ),
    );
  const scopes = await tx
    .select()
    .from(deviceProfiles)
    .where(isNotNull(deviceProfiles.orderDepartmentId));
  const obsolete = scopes.filter(
    (profile) =>
      (profile.retiredAt !== null || profile.formFactor === "kds") &&
      (profile.orderDepartmentId === departmentId ||
        (profile.orderStartingZoneId !== null && zoneIds.includes(profile.orderStartingZoneId)) ||
        profile.orderZoneIds?.some((zoneId) => zoneIds.includes(zoneId))),
  );
  const obsoleteIds = obsolete.map((profile) => profile.id);
  const profileZones = scopes.flatMap((profile) =>
    (profile.orderZoneIds ?? [])
      .filter((zoneId) => obsoleteIds.includes(profile.id) || zoneIds.includes(zoneId))
      .map(() => profile),
  );
  const candidates = await tx
    .select({
      id: floorZones.id,
      name: floorZones.name,
      departmentId: floorZones.departmentId,
    })
    .from(floorZones)
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .where(and(eq(floorZones.active, true), eq(departments.active, true)))
    .then((rows) => rows.sort(compareNamedLabels));
  const surviving = candidates.filter(
    (row) => !zoneIds.includes(row.id) && row.departmentId !== departmentId,
  );
  const starts = scopes
    .filter(
      (profile) =>
        !obsoleteIds.includes(profile.id) &&
        profile.orderStartingZoneId !== null &&
        zoneIds.includes(profile.orderStartingZoneId),
    )
    .flatMap((profile) => {
      const permitted = surviving.find(
        (zone) =>
          zone.departmentId === profile.orderDepartmentId &&
          (profile.orderZoneIds === null || profile.orderZoneIds.includes(zone.id)),
      );
      return permitted === undefined ? [] : [{ profile, zoneId: permitted.id }];
    });
  const screenProfiles = await tx
    .select({
      id: deviceProfiles.id,
      name: deviceProfiles.name,
      retiredAt: deviceProfiles.retiredAt,
    })
    .from(deviceProfiles)
    .innerJoin(
      sql`json_tree(${deviceProfiles.kitchenViews}) as screen_zone`,
      and(
        sql`screen_zone.path glob '$.*.zoneIds'`,
        inArray(sql<string>`screen_zone.value`, zoneIds),
      ),
    );
  const sets = await tx
    .select()
    .from(floorPlanSets)
    .where(eq(floorPlanSets.departmentId, departmentId ?? ""));
  const desks = await tx
    .select()
    .from(departments)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, departments.transferDeskProfileId))
    .where(eq(departments.id, departmentId ?? ""));
  const routes = await tx
    .select()
    .from(departmentTransferDestinations)
    .where(
      or(
        eq(departmentTransferDestinations.sourceDepartmentId, departmentId ?? ""),
        eq(departmentTransferDestinations.destinationDepartmentId, departmentId ?? ""),
      ),
    );
  const counterparts = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(
      inArray(
        departments.id,
        routes.map((row) =>
          row.sourceDepartmentId === departmentId
            ? row.destinationDepartmentId
            : row.sourceDepartmentId,
        ),
      ),
    );
  const [departmentReplacement] = department?.isDefault
    ? await tx
        .select({ id: departments.id, name: departments.name })
        .from(departments)
        .where(eq(departments.active, true))
        .orderBy(asc(departments.name), asc(departments.id))
        .then((rows) => rows.filter((row) => row.id !== departmentId))
    : [];
  const oldCounter = zones.find((row) => row.isCounterDefault);
  const counterReplacement =
    oldCounter === undefined
      ? undefined
      : (surviving.find((row) => row.departmentId === oldCounter.departmentId) ?? surviving[0]);
  const deviceChoices = await tx
    .select({
      deviceId: devices.id,
      profileId: deviceApprovedProfiles.deviceProfileId,
      zoneId: sql<string>`chosen_zone.value`,
      name: devices.label,
      deletedAt: devices.deletedAt,
      active: devices.active,
    })
    .from(deviceApprovedProfiles)
    .innerJoin(devices, eq(devices.id, deviceApprovedProfiles.deviceId))
    .innerJoin(
      sql`json_each(${deviceApprovedProfiles.zoneIds}) as chosen_zone`,
      inArray(sql<string>`chosen_zone.value`, zoneIds),
    );
  const deviceStarts = await tx
    .select({
      deviceId: devices.id,
      profileId: deviceApprovedProfiles.deviceProfileId,
      zoneId: deviceApprovedProfiles.startingZoneId,
      name: devices.label,
      deletedAt: devices.deletedAt,
      active: devices.active,
    })
    .from(deviceApprovedProfiles)
    .innerJoin(devices, eq(devices.id, deviceApprovedProfiles.deviceId))
    .where(inArray(deviceApprovedProfiles.startingZoneId, zoneIds));
  const deviceZoneReferences = [
    ...new Map(
      [...deviceChoices, ...deviceStarts].map((row) => [
        JSON.stringify([row.deviceId, row.profileId, row.zoneId]),
        row,
      ]),
    ).values(),
  ];
  const liveProfile = (profile: typeof deviceProfiles.$inferSelect) =>
    profile.retiredAt === null && profile.formFactor !== "kds";
  const current = await readSettings(tx, COLLECTION_SETTINGS);
  const affected = Object.entries(current.doc).filter(
    ([id, choice]) =>
      id === departmentId || (choice.zoneId !== null && zoneIds.includes(choice.zoneId)),
  );
  const collection = affected.length ? current : null;
  const removes: DeleteImpactItem[] = [
    {
      key: "collection_off",
      count: affected.filter(([, choice]) => choice.enabled).length,
      targets: [],
    },
    { key: "routing_rules", count: cells.length, targets: [] },
    { key: "routing_periods", count: periods.length, targets: [] },
    {
      key: "profile_zones",
      count: profileZones.length,
      targets: targets(profileZones.filter(liveProfile)),
    },
    {
      key: "profile_starting_zones",
      count: starts.length,
      targets: targets(starts.map((row) => row.profile)),
    },
    {
      key: "screen_zones",
      count: screenProfiles.length + deviceZoneReferences.length,
      targets: targets([
        ...deviceZoneReferences
          .filter((row) => row.deletedAt === null)
          .map((row) => ({
            id: row.deviceId,
            name: row.name,
            ...(row.active ? {} : { deleted: true }),
          })),
        ...screenProfiles.filter((row) => row.retiredAt === null),
      ]),
    },
    { key: "floor_plan_sets", count: sets.length, targets: [] },
    {
      key: "transfer_desks",
      count: desks.length,
      targets: targets(desks.map((row) => row.device_profiles)),
    },
    { key: "transfer_routes", count: routes.length, targets: targets(counterparts) },
    {
      key: "default_department",
      count: department?.isDefault ? 1 : 0,
      targets: departmentReplacement === undefined ? [] : [departmentReplacement],
    },
    {
      key: "counter_default",
      count: oldCounter === undefined ? 0 : 1,
      targets:
        counterReplacement === undefined
          ? []
          : [{ id: counterReplacement.id, name: counterReplacement.name }],
    },
  ].filter((item) => item.count > 0);
  return {
    collection,
    zoneIds,
    departmentId,
    cells,
    periods,
    obsoleteIds,
    starts,
    departmentReplacement,
    oldDefault: department?.isDefault ?? false,
    counterReplacement,
    removes,
  };
}

export async function readServiceDeleteSettings(
  tx: Transaction,
  zoneIds: readonly string[],
  departmentId: string | null,
): Promise<DeleteImpactItem[]> {
  const selected = await settings(tx, zoneIds, departmentId);
  if (selected.departmentId === null && selected.zoneIds.length) {
    const periods = await tx
      .select({ id: menuPeriods.id, name: menuPeriods.name, zoneMenus: menuPeriods.zoneMenus })
      .from(menuPeriods);
    const affected = periods
      .filter(({ zoneMenus }) => zoneMenus.some(({ zoneId }) => selected.zoneIds.includes(zoneId)))
      .map(({ id, name }) => ({ id, name }));
    if (affected.length)
      selected.removes.push({
        key: "zone_menus",
        count: affected.length,
        targets: targets(affected),
      });
  }
  if (selected.departmentId !== null)
    selected.removes.push(...(await staffRoleRemovals(tx, "department", selected.departmentId)));
  return selected.removes;
}

export async function clearZoneMenus(tx: Transaction, zoneIds: readonly string[]): Promise<void> {
  const periods = await tx
    .select({ id: menuPeriods.id, zoneMenus: menuPeriods.zoneMenus })
    .from(menuPeriods);
  for (const period of periods) {
    const zoneMenus = period.zoneMenus.filter(({ zoneId }) => !zoneIds.includes(zoneId));
    if (zoneMenus.length !== period.zoneMenus.length)
      await tx.update(menuPeriods).set({ zoneMenus }).where(eq(menuPeriods.id, period.id));
  }
}

export async function clearServiceDeleteSettings(
  tx: Transaction,
  zoneIds: readonly string[],
  departmentId: string | null,
): Promise<void> {
  const selected = await settings(tx, zoneIds, departmentId);
  if (selected.collection) {
    const doc = { ...selected.collection.doc };
    for (const [id, choice] of Object.entries(doc)) {
      if (id === departmentId) delete doc[id];
      else if (choice.zoneId !== null && zoneIds.includes(choice.zoneId))
        doc[id] = { ...choice, enabled: false, zoneId: null };
    }
    await saveSettings(tx, COLLECTION_SETTINGS, {
      doc,
      expectedRevision: selected.collection.revision,
      personId: null,
    });
  }
  await tx.delete(routingCellPeriods).where(
    inArray(
      routingCellPeriods.id,
      selected.periods.map((row) => row.id),
    ),
  );
  await tx.delete(routingCells).where(
    inArray(
      routingCells.id,
      selected.cells.map((row) => row.id),
    ),
  );
  await tx.delete(openingHours).where(inArray(openingHours.zoneId, selected.zoneIds));
  for (const start of selected.starts)
    await tx
      .update(deviceProfiles)
      .set({ orderStartingZoneId: start.zoneId })
      .where(eq(deviceProfiles.id, start.profile.id));
  await tx
    .update(deviceProfiles)
    .set({ orderDepartmentId: null, orderStartingZoneId: null, orderZoneIds: null })
    .where(inArray(deviceProfiles.id, selected.obsoleteIds));
  if (selected.departmentId === null) await clearZoneMenus(tx, selected.zoneIds);
  await removeIdsFromJson(tx, deviceProfiles.orderZoneIds, selected.zoneIds);
  await removeIdsFromJson(tx, deviceApprovedProfiles.zoneIds, selected.zoneIds);
  await tx
    .update(deviceApprovedProfiles)
    .set({ startingZoneId: null })
    .where(inArray(deviceApprovedProfiles.startingZoneId, selected.zoneIds));
  await removeIdsFromJson(tx, deviceProfiles.kitchenViews, selected.zoneIds);
  await tx
    .update(floorZones)
    .set({
      isCounterDefault: false,
      paidWhen: null,
      collectionNumber: null,
      tablePayFirst: false,
    })
    .where(inArray(floorZones.id, selected.zoneIds));
  if (selected.departmentId !== null) {
    await tx.delete(openingHours).where(eq(openingHours.departmentId, selected.departmentId));
    await tx.delete(menuPeriods).where(eq(menuPeriods.departmentId, selected.departmentId));
    await tx
      .update(departments)
      .set({ transferDeskProfileId: null })
      .where(eq(departments.id, selected.departmentId));
    await tx
      .delete(departmentTransferDestinations)
      .where(
        or(
          eq(departmentTransferDestinations.sourceDepartmentId, selected.departmentId),
          eq(departmentTransferDestinations.destinationDepartmentId, selected.departmentId),
        ),
      );
    if (selected.oldDefault) {
      await tx
        .update(departments)
        .set({ isDefault: false })
        .where(eq(departments.id, selected.departmentId));
      if (selected.departmentReplacement !== undefined)
        await tx
          .update(departments)
          .set({ isDefault: true })
          .where(eq(departments.id, selected.departmentReplacement.id));
    }
  }
  if (selected.counterReplacement !== undefined)
    await tx
      .update(floorZones)
      .set({ isCounterDefault: true })
      .where(eq(floorZones.id, selected.counterReplacement.id));
}
