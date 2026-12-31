import { groupBy } from "./group-by.js";
import type { BookingRoom, CustomerBookings, RoomLayoutRead } from "@waitron/module";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import {
  parties,
  partyTables,
  workingOrders,
  readVenueClock,
  diningTables,
  floorPlanTables,
  floorZones,
  tableMerges,
  tableTypes,
  todayColumns,
  type Transaction,
} from "@waitron/db";
import { businessDayAt, compareLabels, type JoinPlace } from "@waitron/shared";
import { beside } from "./booking-room-beside.js";
import { zoneLayoutsOn } from "./floor-layout-due.js";
import { layoutTables, followersOf, placedAsRead } from "./floor-plan.js";
import { placementOf } from "./floor-today-store.js";
import { VENUE_SERVICE } from "./modules.js";
import {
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
    async read(tx, ask) {
      const layoutOf = new Map<string, string>();
      const layouts = new Map<string, RoomLayoutRead>();
      for (const [id, at] of ask.arrivals) {
        const key = at.toISOString();
        layoutOf.set(id, key);
        if (!layouts.has(key))
          layouts.set(key, (await roomAt(tx, ask.departmentId, ask.now, at)).layout);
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
  const clock = await readVenueClock(tx);
  const day = businessDayAt(clock, at);
  const today = day === businessDayAt(clock, now);
  const areas = await tx
    .select({ id: floorZones.id, name: floorZones.name })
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
  const closed = await VENUE_SERVICE.closedZoneIdsAt(tx, at, ids);
  const { states, rows } = await zoneLayoutsOn(tx, ids, at, day);
  const types = await tx.select().from(tableTypes).where(eq(tableTypes.departmentId, departmentId));
  const loss = new Map(types.map((t) => [t.id, t.lostPerSide]));
  const tables = [];
  const units = [];
  const zones = [];
  let order = 0;
  for (const area of areas) {
    const zoneId = area.id;
    if (closed.has(zoneId)) continue;
    const { recorded, due } = states.get(zoneId)!;
    const plan = rows.get(zoneId);
    const live =
      today &&
      recorded !== null &&
      recorded.setId === (due?.setId ?? null) &&
      recorded.revision === (due?.revision ?? 0);
    const entries = live
      ? await liveRows(tx, zoneId)
      : plan
        ? await plannedRows(tx, zoneId, plan.id)
        : [];
    entries.sort((a, b) => compareLabels(a.name, b.name));
    zones.push({ ...area, tables: entries.map(({ ids, name, seats }) => ({ ids, name, seats })) });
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
  const periods = ranges
    .map((range) => ({
      name: guides.periods.find((p) => p.id === range.periodId)!.name,
      startsAt: boundary(range.startsAt, false),
      endsAt: boundary(range.endsAt, true),
    }))
    .filter((p) => p.startsAt < p.endsAt);
  type Zone = Awaited<ReturnType<typeof roomAt>>["zones"][number];
  const zones = new Map<string, Zone>();
  for (const at of periods.length ? periods.map((p) => p.startsAt) : [new Date(startAt)]) {
    const room = await roomAt(tx, departmentId, now, at);
    for (const zone of room.zones) {
      const current = zones.get(zone.id);
      if (!current) zones.set(zone.id, zone);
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
    const bills = await tx
      .select({ id: workingOrders.id, party: workingOrders.partyId })
      .from(workingOrders)
      .where(inArray(workingOrders.partyId, [...groups.keys()]));
    const owners = new Map(bills.map((b) => [b.id, b.party!]));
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
