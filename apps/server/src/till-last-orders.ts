import {
  billOrderedPeriods,
  kitchenStations,
  orderDraftLines,
  orderDrafts,
  partyFamilies,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { AppError, type LastOrdersState } from "@waitron/shared";
import { dishStopTimes, resolveDepartmentService } from "@waitron/venue-service";
import { and, eq, inArray } from "drizzle-orm";
import { VENUE_SERVICE } from "./modules.js";

/** The runs the bill's table ordered during: its party family's, or a Counter bill's own. */
async function orderedDuring(
  tx: Transaction,
  billId: string,
  departmentId: string,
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
  // The timetable resolves whole minutes, as recordOrderedPeriods does when the dishes are sent.
  for (const minute of new Set(unsent.map(({ addedAt }) => addedAt.slice(0, 16)))) {
    const { periodOccurrenceKey } = await resolveDepartmentService(
      tx,
      departmentId,
      new Date(`${minute}:00Z`),
    );
    if (periodOccurrenceKey !== null) keys.add(periodOccurrenceKey);
  }
  return keys;
}

async function zoneTakesNewOrders(tx: Transaction, zoneId: string, at: Date): Promise<boolean> {
  try {
    await VENUE_SERVICE.assertZoneTakesNewOrders(tx, zoneId, at);
    return true;
  } catch (error) {
    if (error instanceof AppError && error.code === "service_zone.closed") return false;
    throw error;
  }
}

export async function readLastOrders(
  tx: Transaction,
  zoneId: string,
  billId: string | null,
  at: Date,
): Promise<LastOrdersState> {
  const none: LastOrdersState = { stations: [], menus: [], dishes: [], now: at.toISOString() };
  const { departmentId } = await VENUE_SERVICE.resolveZoneContext(tx, zoneId);
  const service = (await resolveDepartmentService(tx, departmentId, at, { lastOrders: "always" }))
    .lastOrders;
  if (service === undefined || !(await zoneTakesNewOrders(tx, zoneId, at))) return none;
  const { minute } = service;
  const ordered = billId === null ? new Set() : await orderedDuring(tx, billId, departmentId);
  const periodOf = new Map<string, { periodName: string; ended: boolean }>();
  for (const run of service.runs.filter(({ start, end }) => start <= minute && minute < end))
    for (const menuId of run.menuIds) periodOf.set(menuId, { ...run, ended: false });
  for (const run of service.runs.filter(({ end }) => end <= minute))
    if (ordered.has(run.occurrenceKey))
      for (const menuId of run.menuIds)
        if (!periodOf.has(menuId)) periodOf.set(menuId, { ...run, ended: true });
  if (periodOf.size === 0) return none;

  const offers = await VENUE_SERVICE.listZoneOffers(tx, zoneId, { at, withDefault: false });
  const dishes = offers.offers
    .filter(({ menuId }) => periodOf.has(menuId))
    .map((offer) => ({ key: offer, menuId: offer.menuId, productId: offer.productId }));
  const stops = await dishStopTimes(service, zoneId, dishes, () => VENUE_SERVICE.routingAt(tx, at));
  const minuteStart = Math.floor(at.getTime() / 60_000) * 60_000;
  const instantOf = (stop: number) =>
    new Date(minuteStart + (stop - minute) * 60_000).toISOString();
  const answered = dishes.map(({ key: offer }) => {
    const { stopsAt, route } = stops.get(offer)!;
    return {
      menuId: offer.menuId,
      menuItemId: offer.id,
      stopsAt: stopsAt === null ? null : instantOf(stopsAt),
      stationId: route?.kind === "station" ? route.stationId : null,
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
  const menus = offers.menus.flatMap(({ id: menuId }) => {
    const period = periodOf.get(menuId);
    if (period === undefined) return [];
    const stopped = answered.flatMap(({ menuId: of, stopsAt }) =>
      of === menuId && stopsAt !== null ? [stopsAt] : [],
    );
    return [
      {
        menuId,
        periodName: period.periodName,
        ended: period.ended,
        until: !period.ended || stopped.length === 0 ? null : stopped.sort().at(-1)!,
      },
    ];
  });
  return { stations, menus, dishes: answered, now: at.toISOString() };
}
