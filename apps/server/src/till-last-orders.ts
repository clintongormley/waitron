import {
  billOrderedPeriods,
  kitchenStations,
  orderDraftLines,
  orderDrafts,
  partyFamilies,
  readVenueClock,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type { LastOrderRun } from "@waitron/module";
import type { LastOrdersState } from "@waitron/shared";
import { dishStopTimes, lastOrdersInstant, serviceMomentAt } from "@waitron/venue-service";
import { and, eq, inArray } from "drizzle-orm";
import { VENUE_SERVICE } from "./modules.js";

/** The runs the bill's table ordered during: its party family's, or a Counter bill's own. */
async function orderedDuring(
  tx: Transaction,
  billId: string,
  runs: readonly LastOrderRun[],
  minuteOf: (at: Date) => number | null,
): Promise<ReadonlySet<string>> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill === undefined) return new Set();
  const family =
    bill.partyId === null ? [] : (await partyFamilies(tx, [bill.partyId])).get(bill.partyId)!;
  const bills =
    family.length === 0
      ? [billId]
      : (
          await tx
            .select({ id: workingOrders.id })
            .from(workingOrders)
            .where(inArray(workingOrders.partyId, family))
        ).map(({ id }) => id);
  const keys = new Set(
    (
      await tx
        .select({ key: billOrderedPeriods.occurrenceKey })
        .from(billOrderedPeriods)
        .where(inArray(billOrderedPeriods.billId, bills))
    ).map(({ key }) => key),
  );
  if (family.length === 0) return keys;
  const unsent = await tx
    .select({ addedAt: orderDraftLines.addedAt })
    .from(orderDraftLines)
    .innerJoin(orderDrafts, eq(orderDrafts.id, orderDraftLines.draftId))
    .where(and(inArray(orderDrafts.partyId, family), eq(orderDrafts.state, "open")));
  // The timetable resolves whole minutes, as when the dishes are sent.
  for (const minute of new Set(unsent.map(({ addedAt }) => addedAt.slice(0, 16)))) {
    const added = minuteOf(new Date(`${minute}:00Z`));
    if (added === null) continue;
    for (const { start, end, occurrenceKey } of runs)
      if (start <= added && added < end) keys.add(occurrenceKey);
  }
  return keys;
}

export async function readLastOrders(
  tx: Transaction,
  zoneId: string,
  billId: string | null,
  at: Date,
): Promise<LastOrdersState> {
  const { departmentId, serviceMode } = await VENUE_SERVICE.resolveZoneContext(tx, zoneId);
  const clock = await readVenueClock(tx);
  const none: LastOrdersState = {
    stations: [],
    menus: [],
    dishes: [],
    now: at.toISOString(),
    timeZone: clock.timeZone,
  };
  const service = (
    await VENUE_SERVICE.resolveDepartmentService(tx, departmentId, at, {
      clock,
      zone: { zoneId, counter: serviceMode !== "table_tab" },
    })
  ).lastOrders;
  if (service === undefined || (await VENUE_SERVICE.closedZoneIdsAt(tx, at, [zoneId])).size > 0)
    return none;
  const { minute } = service;
  const today = serviceMomentAt(at, clock)?.businessDay;
  // Read from the venue's wall clock, not counted from `at`: the clocks may have gone forward or
  // back since the dish was added.
  const minuteOf = (added: Date) => {
    const moment = serviceMomentAt(added, clock);
    return moment !== null && moment.businessDay === today ? moment.minute : null;
  };
  const ordered =
    billId === null ? new Set() : await orderedDuring(tx, billId, service.runs, minuteOf);
  const periodOf = new Map<string, { periodName: string; ended: boolean }>();
  for (const { start, end, menuIds, periodName } of service.runs)
    if (start <= minute && minute < end)
      for (const menuId of menuIds) periodOf.set(menuId, { periodName, ended: false });
  for (const { end, occurrenceKey, menuIds, periodName } of service.runs)
    if (end <= minute && ordered.has(occurrenceKey))
      for (const menuId of menuIds)
        if (!periodOf.has(menuId)) periodOf.set(menuId, { periodName, ended: true });
  if (periodOf.size === 0) return none;

  const offers = await VENUE_SERVICE.listZoneOffers(tx, zoneId, { at, withDefault: false });
  const menuOfVersion = new Map(offers.menus.map(({ id, versionId }) => [versionId, id]));
  // A set menu's dish is judged as its full menu's, as the late checks judge it.
  const dishes = [
    ...offers.offers.map((offer) => ({ menuId: offer.menuId, offer, menuVersionId: undefined })),
    ...offers.setMenus.flatMap(({ versionIds, offers: setMenuOffers }) =>
      versionIds.flatMap((menuVersionId) => {
        const menuId = menuOfVersion.get(menuVersionId);
        return menuId === undefined
          ? []
          : setMenuOffers.map((offer) => ({ menuId, offer, menuVersionId }));
      }),
    ),
  ]
    .filter(({ menuId }) => periodOf.has(menuId))
    .map((dish) => ({ key: dish, menuId: dish.menuId, productId: dish.offer.productId }));
  const stops = await dishStopTimes(service, zoneId, dishes, () => VENUE_SERVICE.routingAt(tx, at));
  const answered = dishes.map(({ key: dish }) => {
    const { stopsAt, route, ownStop } = stops.get(dish)!;
    return {
      menuId: dish.menuId,
      menuItemId: dish.offer.id,
      ...(dish.menuVersionId === undefined ? {} : { menuVersionId: dish.menuVersionId }),
      stopsAt: stopsAt === null ? null : lastOrdersInstant(service, stopsAt),
      stationId: route?.kind === "station" ? route.stationId : null,
      ownStop,
      noPreparation: route?.kind === "no_preparation",
    };
  });
  const stationIds = [...new Set(answered.flatMap(({ stationId }) => stationId ?? []))];
  const stations =
    stationIds.length === 0
      ? []
      : await tx
          .select({ id: kitchenStations.id, name: kitchenStations.name })
          .from(kitchenStations)
          .where(inArray(kitchenStations.id, stationIds))
          .orderBy(kitchenStations.name, kitchenStations.id);
  const latest = new Map<string, string>();
  for (const { menuId, stopsAt } of answered) {
    const held = latest.get(menuId);
    if (stopsAt !== null && (held === undefined || stopsAt > held)) latest.set(menuId, stopsAt);
  }
  const menus = offers.menus.flatMap(({ id: menuId }) => {
    const period = periodOf.get(menuId);
    if (period === undefined) return [];
    const { periodName, ended } = period;
    return [{ menuId, periodName, ended, until: ended ? (latest.get(menuId) ?? null) : null }];
  });
  return { stations, menus, dishes: answered, now: at.toISOString(), timeZone: clock.timeZone };
}
