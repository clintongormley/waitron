import { readBusinessDayScheduleRevision } from "@waitron/venue-service";

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  tableTypes,
  categories,
  deviceProfiles,
  floorZones,
  diningTables,
  kitchenStations,
  type Transaction,
} from "@waitron/db";
import {
  seedTableTypes,
  createServiceZone,
  departments,
  createFloorPlanSet,
  menuPeriods,
  saveMenuPeriod,
  updateMenuPeriod,
  replaceMenuWeek,
  setRoutingCell,
  setProfileServiceScope,
  STARTER_OPEN_PERIOD_NAMES,
  type LastOrderAdjustment,
} from "@waitron/venue-service";
import type { CountryDemoIdentity, DemoPlainText } from "@waitron/country";
import { starterName } from "@waitron/country-packs";
import { DEMO_PROFILE_NAMES } from "@waitron/provisioning";
import { saveLayout } from "../../src/floor-plan.js";
import { floorPlanSetsFor } from "../../src/floor-plan-sets.js";
import { seedBookingHours } from "./seed-booking-hours.js";
import type { SeedLocale } from "./locale.js";
import { demoPlainText, type DemoDataSet } from "./data-set.js";

export interface SeedFloorInput {
  locale: SeedLocale;
  departmentTradingNames: CountryDemoIdentity["departmentTradingNames"];
  dataSet: DemoDataSet;
  menuIds?: { restaurant: string; lunch: string; deli: string; drinks: string };
  /** From `seedMenus`: the deli counter routes these categories to this station. */
  deliListed?: { stationId: string; categoryIds: readonly string[] };
}

export async function seedFloor(
  tx: Transaction,
  { locale, departmentTradingNames, dataSet, menuIds, deliListed }: SeedFloorInput,
): Promise<void> {
  const plain = (text: DemoPlainText) => demoPlainText(text, dataSet, locale);

  const { rows: defaults } = await tx.execute<{ department_id: string; zone_id: string }>(sql`
    select department_id, id as zone_id from floor_zones
    where is_counter_default
    limit 1`);
  const defaultPolicy = defaults[0];
  if (defaultPolicy === undefined) {
    throw new Error("seedFloor: the venue has no default service zone");
  }

  const { floor } = dataSet;
  const restaurantName = plain(floor.departmentNames.restaurant);
  await tx.execute(sql`
    update departments
    set name = ${restaurantName}, trading_name = ${departmentTradingNames.restaurant}
    where id = ${defaultPolicy.department_id}`);
  const [deliRow] = await tx
    .insert(departments)
    .values({
      name: plain(floor.departmentNames.deli),
      tradingName: departmentTradingNames.deli,
      active: true,
      dining: "takeaway",
    })
    .returning({ id: departments.id });
  const deliDepartmentId = deliRow?.id;
  if (deliDepartmentId === undefined)
    throw new Error("seedFloor: failed to create deli department");

  await seedTableTypes(tx, deliDepartmentId, locale);
  const restaurantId = defaultPolicy.department_id;
  const types = new Map(
    (await tx.select().from(tableTypes).where(eq(tableTypes.departmentId, restaurantId))).map(
      (t) => [t.seats, t.id],
    ),
  );
  const missing = [...new Set(floor.tables.map((t) => t.capacity))].filter(
    (seats) => !types.has(seats),
  );
  if (missing.length) {
    for (const type of await seedTableTypes(tx, restaurantId, locale, missing))
      types.set(type.seats, type.id);
  }
  const zoneIds = new Map<string, string>();
  for (const zone of floor.zones) {
    const zoneId =
      zone.key === "bar"
        ? defaultPolicy.zone_id
        : (
            await createServiceZone(tx, {
              departmentId: defaultPolicy.department_id,
              name: plain(zone.name),
              orderStart: zone.orderStart,
            })
          ).id;
    if (zone.key === "bar") {
      await tx
        .update(floorZones)
        .set({ name: plain(zone.name), orderStart: zone.orderStart })
        .where(eq(floorZones.id, zoneId));
    }
    zoneIds.set(zone.key, zoneId);
  }

  const barSeating = await createServiceZone(tx, {
    departmentId: defaultPolicy.department_id,
    name: plain(floor.barSeatingZone),
    orderStart: "table",
  });
  const upstairsBarZone = await createServiceZone(tx, {
    departmentId: defaultPolicy.department_id,
    name: plain(floor.upstairsBarZone),
    orderStart: "counter",
  });

  let lunchLastOrders: LastOrderAdjustment[] = [];
  if (menuIds !== undefined) {
    const downstairsBarZoneId = zoneIds.get("bar");
    if (downstairsBarZoneId === undefined) throw new Error("seedFloor: no downstairs bar zone");
    const prepStations = await tx
      .select({ id: kitchenStations.id, name: kitchenStations.name })
      .from(kitchenStations)
      .where(
        and(
          inArray(kitchenStations.name, [
            plain(dataSet.stations.kitchen),
            plain(dataSet.stations.downstairsBar),
            plain(dataSet.stations.upstairsBar),
          ]),
        ),
      );
    const downstairsStationId = prepStations.find(
      (station) => station.name === plain(dataSet.stations.downstairsBar),
    )?.id;
    const upstairsStationId = prepStations.find(
      (station) => station.name === plain(dataSet.stations.upstairsBar),
    )?.id;
    const kitchenStationId = prepStations.find(
      (station) => station.name === plain(dataSet.stations.kitchen),
    )?.id;
    if (
      kitchenStationId === undefined ||
      downstairsStationId === undefined ||
      upstairsStationId === undefined
    ) {
      throw new Error("seedFloor: the kitchen and bar preparation stations were not created");
    }
    lunchLastOrders = [
      { kind: "station", stationId: kitchenStationId, minutes: -30 },
      { kind: "station", stationId: downstairsStationId, minutes: 60 },
      { kind: "station", stationId: upstairsStationId, minutes: 60 },
    ];
    const barCategories = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(
        inArray(
          categories.name,
          dataSet.menus.restaurant.categories
            .filter((category) => category.station === "bar")
            .map((category) => plain(category.categoryName ?? category.name)),
        ),
      );
    for (const category of barCategories) {
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: category.id }, zoneId: upstairsBarZone.id },
        { kind: "station", stationId: downstairsStationId },
      );
    }
  }

  const deliCounterZone = await createServiceZone(tx, {
    departmentId: deliDepartmentId,
    name: plain(floor.deliCounterZone),
    orderStart: "counter",
  });
  const starters = await tx
    .select({ id: deviceProfiles.id, starter: deviceProfiles.starter })
    .from(deviceProfiles)
    .where(and(isNull(deviceProfiles.retiredAt), isNotNull(deviceProfiles.starter)));
  for (const { id, starter } of starters) {
    const deli = starter === "counter";
    const startingZoneId = deli ? deliCounterZone.id : zoneIds.get("dining");
    if (startingZoneId === undefined) throw new Error("seedFloor: no dining room zone");
    await setProfileServiceScope(tx, id, {
      departmentId: deli ? deliDepartmentId : defaultPolicy.department_id,
      allowedZoneIds: null,
      startingZoneId,
    });
    if (deli)
      await tx
        .update(deviceProfiles)
        .set({ name: starterName(DEMO_PROFILE_NAMES, "Deli till", locale) })
        .where(eq(deviceProfiles.id, id));
  }

  for (const categoryId of deliListed?.categoryIds ?? [])
    await setRoutingCell(
      tx,
      { row: { kind: "category", categoryId }, zoneId: deliCounterZone.id },
      { kind: "station", stationId: deliListed!.stationId },
    );
  if (menuIds !== undefined) {
    const restaurantId = defaultPolicy.department_id;
    const [existing] = await tx
      .select({ id: menuPeriods.id })
      .from(menuPeriods)
      .where(
        and(
          eq(menuPeriods.departmentId, restaurantId),
          inArray(menuPeriods.name, [...STARTER_OPEN_PERIOD_NAMES]),
        ),
      );
    const names = dataSet.restaurantPeriodNames;
    const barPeriod = { name: plain(names.bar), menuId: menuIds.drinks, staffMenuIds: [] };
    const bar = existing ?? (await saveMenuPeriod(tx, restaurantId, barPeriod));
    if (existing !== undefined) await updateMenuPeriod(tx, existing.id, barPeriod);
    const lunch = await saveMenuPeriod(tx, restaurantId, {
      name: plain(names.lunch),
      menuId: menuIds.restaurant,
      staffMenuIds: [menuIds.lunch],
      lastOrders: lunchLastOrders,
    });
    const dinner = await saveMenuPeriod(tx, restaurantId, {
      name: plain(names.dinner),
      menuId: menuIds.restaurant,
      staffMenuIds: [],
    });
    const deli = await saveMenuPeriod(tx, deliDepartmentId, {
      name: plain(dataSet.deliPeriodName),
      menuId: menuIds.deli,
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      restaurantId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [
          { periodId: bar.id, startsAt: "09:00", endsAt: "13:00" },
          { periodId: lunch.id, startsAt: "13:00", endsAt: "16:00" },
          { periodId: bar.id, startsAt: "16:00", endsAt: "20:00" },
          { periodId: dinner.id, startsAt: "20:00", endsAt: "23:00" },
          { periodId: bar.id, startsAt: "23:00", endsAt: "00:00" },
        ],
      })),
      new Date(),
      await readBusinessDayScheduleRevision(tx),
    );
    await replaceMenuWeek(
      tx,
      deliDepartmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: weekday === 0 ? [] : [{ periodId: deli.id, startsAt: "09:00", endsAt: "18:00" }],
      })),
      new Date(),
      await readBusinessDayScheduleRevision(tx),
    );
    const { quiet, busy } = dataSet.bookingProfileNames;
    const profileNames = { quiet: plain(quiet), busy: plain(busy) };
    await seedBookingHours(tx, restaurantId, zoneIds, profileNames);
  }

  for (const table of floor.tables) {
    if (!zoneIds.has(table.zoneKey)) {
      throw new Error(`seedFloor: no zone seeded for key "${table.zoneKey}"`);
    }
  }
  for (const zoneId of [
    ...zoneIds.values(),
    barSeating.id,
    upstairsBarZone.id,
    deliCounterZone.id,
  ]) {
    const [existing] = await tx
      .select({ label: diningTables.label })
      .from(diningTables)
      .where(eq(diningTables.zoneId, zoneId))
      .orderBy(diningTables.label)
      .limit(1);
    if (existing !== undefined) {
      throw new Error(
        `seedFloor: zone ${zoneId} holds table "${existing.label}", which the seed did not create`,
      );
    }
  }
  const setName = plain(dataSet.floor.setName);
  const setOf = new Map<string, string>();
  for (const departmentId of [defaultPolicy.department_id, deliDepartmentId]) {
    setOf.set(
      departmentId,
      await createFloorPlanSet(tx, floorPlanSetsFor(), { departmentId, name: setName }),
    );
  }
  for (const [zoneKey, zoneId] of zoneIds) {
    const layout = {
      setId: setOf.get(defaultPolicy.department_id)!,
      zoneId: zoneKey === "bar" ? barSeating.id : zoneId,
    };
    const tables = floor.tables.filter((table) => table.zoneKey === zoneKey);
    if (tables.length === 0) continue;
    await saveLayout(tx, [], layout, {
      revision: 0,
      tables: tables.map((table) => ({
        key: plain(table.label),
        label: plain(table.label),
        typeId: types.get(table.capacity)!,
        seats: table.capacity,
        fixed: table.fixed,
        placement: table.placement,
        partKeys: [],
      })),
    });
  }
}
