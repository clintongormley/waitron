import { bookingParties } from "./party-bookings.js";
import { groupBy } from "./group-by.js";
import type { BookingRoom, CustomerBookings, RoomLayoutRead } from "@waitron/module";
import { and, asc, eq, inArray, isNull, isNotNull } from "drizzle-orm";
import {
  parties,
  partyTables,
  readVenueClock,
  diningTables,
  floorPlanTables,
  floorPlans,
  floorZones,
  tableInService,
  tableMerges,
  tableTypes,
  todayColumns,
  type Transaction,
} from "@waitron/db";
import { businessDayAt, compareLabels, type JoinPlace } from "@waitron/shared";
import { beside } from "./booking-room-beside.js";
import { layoutTables, followersOf, placedAsRead } from "./floor-plan.js";
import { placementOf } from "./floor-today-store.js";

import {
  readFloorLayouts,
  readDayPlan,
  resolveZoneClosedDays,
  serviceMomentAt,
  rangeSpanInDay,
  isLocalDate,
  localTimeOccurrences,
  addDays,
  clockChangesBetween,
  readPlannedServiceGuides,
  serviceDayContext,
} from "@waitron/venue-service";

export function bookingRoomFor(now: () => Date, customers?: CustomerBookings): BookingRoom {
  return {
    day: (tx, ask) => roomDay(tx, ask.departmentId, now(), ask.businessDay),
    async closedZones(tx, { departmentId, at }) {
      const read = await reader(tx, departmentId, now(), [at]);
      return read(at).shut;
    },
    async read(tx, ask) {
      const layoutOf = new Map<string, string>();
      const layouts = new Map<string, RoomLayoutRead>();
      const unplanned = await tx
        .select({ id: diningTables.id, zoneId: diningTables.zoneId })
        .from(diningTables)
        .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
        .where(
          and(
            eq(floorZones.departmentId, ask.departmentId),
            isNull(diningTables.planTableId),
            tableInService(diningTables.id),
          ),
        );
      const groups = groupBy([...ask.arrivals], ([, at]) => at.getTime());
      const read = await reader(
        tx,
        ask.departmentId,
        ask.now,
        [...groups.values()].map((group) => group[0]![1]),
      );
      for (const group of groups.values()) {
        const { key, build } = read(group[0]![1]);
        for (const [id] of group) layoutOf.set(id, key);
        if (layouts.has(key)) continue;
        const { layout, zones } = await build();
        const present = new Set(layout.tables.map((table) => table.id));
        for (const unit of layout.units) for (const id of unit.tableIds) present.add(id);
        // Zero seats preserve a staff choice without offering it to another booking.
        function retain(id: string, zoneId: string) {
          if (present.has(id)) return;
          present.add(id);
          layout.units.push({ tableIds: [id], zoneId, seats: 0, order: 0 });
        }
        for (const zone of zones)
          for (const table of zone.tables) for (const id of table.ids) retain(id, zone.id);
        for (const table of unplanned) retain(table.id, table.zoneId);
        layouts.set(key, layout);
      }
      return { layouts, layoutOf, inUse: await occupied(tx, ask.departmentId, customers) };
    },
    async arrival(tx, { date, time }) {
      if (!isLocalDate(date)) return null;
      const clock = await readVenueClock(tx);
      const [instant] = localTimeOccurrences(date, time, clock.timeZone);
      if (time.length === 8) instant?.setUTCSeconds(Number(time.slice(6)));
      return instant ? { instant, businessDay: businessDayAt(clock, instant) } : null;
    },
  };
}
export const bookingRoom = bookingRoomFor(() => new Date());

interface Row {
  ids: string[];
  name: string;
  seats: number | null;
  fixed: boolean;
  typeId: string | null;
  placement: JoinPlace | null;
}

async function plannedRows(tx: Transaction, zoneId: string, planId: string) {
  const masters = placedAsRead(await layoutTables(tx, zoneId, planId));
  const followers = await followersOf(
    tx,
    masters.map((t) => t.id),
  );
  const parts = groupBy(masters, (t) => t.partOf);
  const rows: Row[] = [];
  for (const t of masters) {
    if (!t.placement) continue;
    const members = parts.get(t.id) ?? [t];
    const ids = members.flatMap((m) => followers.get(m.id) ?? []);
    if (ids.length !== members.length) continue;
    rows.push({
      ids,
      name: t.label,
      seats: t.seats,
      fixed: t.fixed,
      typeId: t.typeId,
      placement: t.placement,
    });
  }
  return rows;
}

async function liveRows(tx: Transaction, zoneId: string) {
  const live = await tx
    .select({
      ...todayColumns,
      label: diningTables.label,
      typeId: floorPlanTables.typeId,
      mergeId: diningTables.mergeId,
      groupName: tableMerges.name,
      groupSeats: tableMerges.seats,
    })
    .from(diningTables)
    .leftJoin(floorPlanTables, eq(floorPlanTables.id, diningTables.planTableId))
    .leftJoin(tableMerges, eq(tableMerges.id, diningTables.mergeId))
    .where(
      and(
        eq(diningTables.zoneId, zoneId),
        eq(diningTables.onFloor, true),
        isNotNull(diningTables.todayX),
        eq(diningTables.takenOff, false),
      ),
    )
    .orderBy(asc(diningTables.label));
  const groups = groupBy(live, (t) => t.mergeId ?? t.tableId);
  const rows: Row[] = [];
  for (const members of groups.values()) {
    const first = members[0]!;
    rows.push({
      ids: members.map((m) => m.tableId),
      name: first.groupName ?? members.map((m) => m.name ?? m.label).join(" + "),
      seats: first.groupSeats ?? first.seats,
      fixed: first.fixed,
      typeId: first.typeId,
      placement: placementOf(first),
    });
  }
  return rows;
}

export async function roomAt(tx: Transaction, departmentId: string, now: Date, at: Date) {
  const read = await reader(tx, departmentId, now, [at]);
  return read(at).build();
}

async function reader(
  tx: Transaction,
  departmentId: string,
  now: Date,
  arrivals: Date[],
  diary = false,
) {
  const clock = await readVenueClock(tx);
  const byDay = groupBy(arrivals, (at) => businessDayAt(clock, at));
  const days = [...byDay.keys()];
  const plan = await readDayPlan(tx, days);
  // A department closing for the day does not cancel the terrace's own seasonal closure.
  const special = new Map(
    [...plan.special].map(([day, value]) => [day, value?.closedAllDay ? null : value] as const),
  );
  const areas = await tx
    .select({
      id: floorZones.id,
      name: floorZones.name,
      today: floorZones.todayBusinessDay,
      setId: floorZones.todaySetId,
      occurrence: floorZones.todayOccurrence,
    })
    .from(floorZones)
    .where(
      and(
        eq(floorZones.departmentId, departmentId),
        eq(floorZones.active, true),
        eq(floorZones.orderStart, "table"),
      ),
    )
    .orderBy(asc(floorZones.name));
  const ids = areas.map((z) => z.id);
  const closures = await resolveZoneClosedDays(tx, ids, days, clock, { ...plan, special });
  const types = await tx.select().from(tableTypes).where(eq(tableTypes.departmentId, departmentId));
  const loss = new Map(types.map((t) => [t.id, t.lostPerSide]));
  const plans = await tx
    .select({ id: floorPlans.id, setId: floorPlans.setId, zoneId: floorPlans.zoneId })
    .from(floorPlans)
    .where(inArray(floorPlans.zoneId, ids));
  const planOf = new Map(plans.map((row) => [row.setId + "/" + row.zoneId, row]));
  const layouts = new Map<string, Awaited<ReturnType<typeof readFloorLayouts>>>();
  for (const [day, times] of byDay) {
    layouts.set(
      day,
      await readFloorLayouts(
        tx,
        areas.map((area) => ({
          zoneId: area.id,
          recordedOccurrence: !diary && area.today === day ? area.occurrence : null,
        })),
        times[0]!,
        { clock, plan },
      ),
    );
  }
  const today = businessDayAt(clock, now);
  return (at: Date) => {
    const day = businessDayAt(clock, at);
    const moment = serviceMomentAt(at, clock);
    const minute = moment?.minute;
    const context = serviceDayContext(clock, day);
    // The diary includes earlier services even when the till has moved on to dinner.
    const states = layouts.get(day)!(moment);
    const shut: { id: string; name: string }[] = [];
    const sources = areas.flatMap((area) => {
      const zoneId = area.id;
      const closed = closures.get(zoneId)?.get(day) ?? [];
      if (
        !diary &&
        minute !== undefined &&
        closed.some((range) => {
          const { start, end } = rangeSpanInDay(range, context);
          return start <= minute && minute < end;
        })
      ) {
        shut.push({ id: zoneId, name: area.name });
        return [];
      }
      const { due } = states.get(zoneId)!;
      const live = day === today && area.today === day && area.setId === (due?.setId ?? null);
      return [{ area, live, plan: planOf.get(due.setId + "/" + zoneId) }];
    });
    const key = JSON.stringify(sources.map(({ area, live, plan }) => [area.id, live, plan?.id]));
    return { key, shut, build: () => buildRoom(tx, sources, loss) };
  };
}

async function buildRoom(
  tx: Transaction,
  sources: readonly {
    area: { id: string; name: string };
    live: boolean;
    plan: { id: string } | undefined;
  }[],
  loss: ReadonlyMap<string, number>,
) {
  const tables = [];
  const units = [];
  const zones = [];
  let order = 0;
  for (const { area, live, plan } of sources) {
    const zoneId = area.id;
    const entries = live
      ? await liveRows(tx, zoneId)
      : plan
        ? await plannedRows(tx, zoneId, plan.id)
        : [];
    entries.sort((a, b) => compareLabels(a.name, b.name));
    zones.push({
      id: area.id,
      name: area.name,
      tables: entries.map(({ ids, name, seats }) => ({ ids, name, seats })),
    });
    const places = new Map<string, JoinPlace>();
    for (const t of entries)
      if (t.ids.length === 1 && t.placement) places.set(t.ids[0]!, t.placement);
    for (const row of entries) {
      const { ids: tableIds, seats, typeId, placement } = row;
      if (!seats) continue;
      if (tableIds.length > 1) units.push({ tableIds, zoneId, seats, order: order++ });
      else if (typeId !== null)
        tables.push({
          id: tableIds[0]!,
          zoneId,
          seats,
          order: order++,
          moveable: !row.fixed,
          lostPerSide: loss.get(typeId)!,
          beside: placement ? beside(placement, places) : { across: [], down: [] },
        });
    }
  }
  return { layout: { tables, units }, zones };
}

export async function roomDay(
  tx: Transaction,
  departmentId: string,
  now: Date,
  businessDay: string,
) {
  const clock = await readVenueClock(tx);
  const { startAt, endAt, dayCutover } = serviceDayContext(clock, businessDay);
  const guides = await readPlannedServiceGuides(tx, [], {
    kind: "dates",
    dates: [businessDay],
    clock,
  });
  const ranges = guides.departmentRanges.get(departmentId)?.get(businessDay) ?? [];
  const boundary = (time: string, end: boolean) => {
    const wall = time.slice(0, 5);
    const date =
      wall < dayCutover || (end && wall === dayCutover) ? addDays(businessDay, 1) : businessDay;
    const instant =
      localTimeOccurrences(date, wall, clock.timeZone).at(end ? -1 : 0) ??
      clockChangesBetween(new Date(startAt), new Date(endAt), clock.timeZone)[0]!;
    return new Date(Math.min(instant.getTime(), Date.parse(endAt)));
  };
  type Zone = Awaited<ReturnType<typeof roomAt>>["zones"][number];
  const periods = ranges
    .map((range) => ({
      name: guides.periods.find((p) => p.id === range.periodId)!.name,
      zones: [] as Zone[],
      startsAt: boundary(range.startsAt, false),
      endsAt: boundary(range.endsAt, true),
    }))
    .filter((p) => p.startsAt < p.endsAt);
  const zones = new Map<string, Zone>();
  const starts = periods.length ? periods.map((p) => p.startsAt) : [new Date(startAt)];
  const read = await reader(tx, departmentId, now, starts, true);
  for (const [index, at] of starts.entries()) {
    const room = await read(at).build();
    const period = periods[index];
    if (period) period.zones = room.zones;
    for (const zone of room.zones) {
      const current = zones.get(zone.id);
      if (!current) zones.set(zone.id, { ...zone, tables: [...zone.tables] });
      else
        for (const row of zone.tables) {
          if (
            !current.tables.some(
              (t) => t.ids.length === row.ids.length && t.ids.every((id) => row.ids.includes(id)),
            )
          )
            current.tables.push(row);
        }
    }
  }
  for (const zone of zones.values()) zone.tables.sort((a, b) => compareLabels(a.name, b.name));
  return { periods, zones: [...zones.values()] };
}

async function occupied(tx: Transaction, departmentId: string, customers?: CustomerBookings) {
  const members = await tx
    .select({
      party: parties.id,
      opened: parties.openedAt,
      sat: parties.satDownAt,
      table: partyTables.tableId,
    })
    .from(partyTables)
    .innerJoin(parties, eq(parties.id, partyTables.partyId))
    .innerJoin(diningTables, eq(diningTables.id, partyTables.tableId))
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .where(
      and(
        eq(floorZones.departmentId, departmentId),
        eq(parties.state, "open"),
        isNull(partyTables.leftAt),
      ),
    )
    .orderBy(asc(diningTables.label));
  const groups = groupBy(members, (m) => m.party);
  const bookingOf = new Map<string, string>();
  if (customers && groups.size) {
    const owners = new Map(
      [...(await bookingParties(tx))].filter(([, party]) => groups.has(party)),
    );
    for (const booking of await customers.read(tx, [...owners.keys()])) {
      if (booking.status === "seated") bookingOf.set(owners.get(booking.tabId!)!, booking.id);
    }
  }
  return [...groups].map(([party, rows]) => ({
    tableIds: rows.map((r) => r.table),
    since: new Date(rows[0]!.sat ?? rows[0]!.opened),
    bookingId: bookingOf.get(party) ?? null,
  }));
}
