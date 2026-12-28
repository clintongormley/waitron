import { and, count, eq, gte, isNull, ne } from "drizzle-orm";
import { collectionSchedule, workingOrders, type Transaction } from "@waitron/db";
import { documentOffers, documentSetMenuOffers, readLiveState } from "@waitron/menu";
import { collectionCounters } from "./collection-management.js";
import { collectionChoice, collectionPause } from "./collection-settings.js";
import { routingAt } from "./routing-store.js";
import { collectionDay } from "./operations.js";
import type { LastOrderService, PreparationRoute } from "@waitron/module";
import type { ClosedRange } from "./service-day.js";
import { lastOrdersInstant, stopInstant } from "./last-orders.js";
import { rangeSpanInDay } from "./service-range.js";

export interface CollectionTime {
  now: boolean;
  menuId: string;
  wantedAt: string;
  startsAt: string;
  countedAt: string;
}

export interface CollectionOptions {
  settings: { preparationMinutes: number; intervalMinutes: number; limit: number };
  closed: readonly ClosedRange[];
  counts: ReadonlyMap<string, number>;
  /** Times are offered until the last route stops; null, for no station, stops as its period ends. */
  routes: ReadonlyMap<string, readonly (PreparationRoute | null)[]>;
}

export interface CollectionDay {
  pause?: Awaited<ReturnType<typeof collectionPause>>;
  enabled: boolean;
  /** Null also when the saved area no longer takes collections. */
  zoneId: string | null;
  preparationMinutes: number;
  times: CollectionTime[];
  full: CollectionTime[];
  /** The menu running now, else the next to run; it can be a later day's, so not in `menus`. */
  menu: CollectionMenu | null;
  menus: CollectionMenu[];
  reopensAt: string | null;
}
type CollectionMenu = Awaited<ReturnType<typeof collectionDay>>["menus"][number];

export function collectionTimes(
  service: LastOrderService,
  options: CollectionOptions,
  full: CollectionTime[] = [],
): CollectionTime[] {
  const { settings, closed, counts, routes } = options;
  const at = Date.parse(service.clock.at);
  const preparation = settings.preparationMinutes * 60000;
  const ready = at + preparation;
  if (!Number.isSafeInteger(settings.intervalMinutes) || settings.intervalMinutes < 1)
    throw new RangeError("Invalid collection interval");
  const step = settings.intervalMinutes * 60000;
  const instant = (minute: number) => Date.parse(lastOrdersInstant(service, minute));
  const closures = closed.map((range) => {
    const { start, end } = rangeSpanInDay(range, {
      dayCutover: service.clock.dayCutover,
      endMinute: service.dayEnd,
    });
    return { start: instant(start), end: instant(Math.min(end, service.dayEnd)) };
  });
  const open = (when: number) => !closures.some(({ start, end }) => start <= when && when < end);
  const openNow =
    open(at) &&
    service.runs.some(
      (run) => run.menuIds.length && run.start <= service.minute && service.minute < run.end,
    );
  const times: CollectionTime[] = [];
  const runs = service.runs.map((run) => ({
    run,
    start: instant(run.start),
    end: instant(run.end),
  }));
  const slots: number[] = [];
  let opening = 0;
  const periods = runs.map(({ run, start, end }, index) => {
    if (runs[index - 1]?.end !== start) opening = start;
    const first = opening + preparation;
    const regular: number[] = [];
    for (let slot = start; slot < end; slot += step) if (open(slot)) regular.push(slot);
    const candidates = new Set([
      ...regular,
      first,
      ...closures.map((range) => range.end + preparation),
    ]);
    const offered = [...candidates]
      .filter(
        (slot) =>
          slot >= start &&
          slot < end &&
          slot >= first &&
          !closures.some((range) => range.start <= slot && slot < range.end + preparation),
      )
      .sort((a, b) => a - b);
    if (run.menuIds.length) slots.push(...(offered.length ? offered : regular));
    return { run, start, end, offered };
  });
  if (!slots.length) return [];
  const nearest = (when: number) =>
    slots.reduce((best, slot) => (Math.abs(slot - when) <= Math.abs(best - when) ? slot : best));
  const booked = new Map<number, number>();
  const from = instant(0);
  const until = instant(service.dayEnd);
  for (const [saved, orders] of counts) {
    const when = Date.parse(saved);
    if (when < from || when >= until) continue;
    const slot = nearest(when);
    booked.set(slot, (booked.get(slot) ?? 0) + orders);
  }
  for (const { run, start, end, offered } of periods) {
    const menuId = run.menuIds[0];
    if (!menuId) continue;
    if (ready >= end) continue;
    const stops = (routes.get(run.periodId) ?? []).map((route) =>
      Date.parse(stopInstant(service, run, route)),
    );
    const cutoff = stops.length ? Math.min(end, Math.max(...stops)) : end;
    const offer = (wanted: number, counted: number, now: boolean) => {
      const starts = wanted - preparation;
      const countedAt = new Date(counted).toISOString();
      if (starts >= cutoff || !open(wanted)) return;
      ((booked.get(counted) ?? 0) >= settings.limit ? full : times).push({
        now,
        menuId,
        wantedAt: new Date(wanted).toISOString(),
        startsAt: new Date(starts).toISOString(),
        countedAt,
      });
    };
    if (start <= ready && openNow) offer(ready, nearest(ready), true);
    for (const wanted of offered) {
      if (wanted > ready || (wanted === ready && !openNow)) offer(wanted, wanted, false);
    }
  }
  return times;
}

/**
 * With `live`, leaves out the times past last orders for every dish on their menu that a guest may
 * order; today, dishes inactive or sold out, whole or in every size, are skipped while any other is
 * left. Without `live`, a disabled or paused counter returns no menus.
 */
export async function readCollectionTimes(
  tx: Transaction,
  at: Date,
  { live, departmentId }: { live: boolean; departmentId?: string },
): Promise<CollectionDay> {
  const { doc: settings, departmentId: owner } = await collectionChoice(tx, departmentId);
  const { zoneId, preparationMinutes } = settings;
  const counter =
    zoneId !== null &&
    (await collectionCounters(tx)).find((c) => c.id === zoneId && owner === c.departmentId);
  const enabled = settings.enabled && !!counter;
  const full: CollectionTime[] = [];
  const pause = enabled && counter ? await collectionPause(tx, at, counter.departmentId) : null;
  if (pause?.opensAt) {
    // At its end the same pause is expired in this transaction. Service may still be closed.
    const after = await readCollectionTimes(tx, new Date(pause.opensAt), {
      live: true,
      departmentId: counter.departmentId,
    });
    if (!after.times.length) pause.opensAt = after.reopensAt;
  }
  const base = {
    ...(pause ? { pause } : {}),
    enabled,
    zoneId: counter ? zoneId : null,
    preparationMinutes,
    full,
  };
  if (!zoneId || !counter || ((!enabled || pause) && !live))
    return { ...base, times: [], menu: null, menus: [], reopensAt: null };
  const today = await collectionDay(tx, zoneId, at);
  const earliest = today.service ? lastOrdersInstant(today.service, 0) : at.toISOString();
  const slots = await tx
    .select({ slot: collectionSchedule.countedAt, orders: count() })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(
      and(
        eq(workingOrders.departmentId, counter.departmentId),
        gte(collectionSchedule.countedAt, earliest),
        isNull(collectionSchedule.cancelledAt),
        ne(workingOrders.status, "abandoned"),
      ),
    )
    .groupBy(collectionSchedule.countedAt);
  const counts = new Map(slots.map(({ slot, orders }) => [slot, orders]));
  const read = async (when: Date, day = today) => {
    const { service, closed, endAt, menus } = day;
    const online = service?.runs.filter((run) => run.menuIds.length) ?? [];
    const current = service && online.find(({ end }) => end > service.minute);
    const menu = menus.find(({ menuId }) => menuId === current?.menuIds[0]) ?? null;
    if (!service || !enabled || pause) return { times: [], endAt, menus, menu };
    const routes = new Map<string, (PreparationRoute | null)[]>();
    if (live) {
      let resolver;
      let soldOut: Set<string> | undefined;
      for (const run of online) {
        if (routes.has(run.periodId) || !run.offsets.some(({ minutes }) => minutes < 0)) continue;
        resolver ??= await routingAt(tx, when, { runningPeriod: async () => null });
        const documents = day === today ? menus.map(({ document }) => document) : [];
        soldOut ??= new Set((await readLiveState(tx, documents, true)).unavailable.products);
        const productIds = guestProductIds(menus, run.menuIds[0], soldOut);
        const makers = await resolver.makers(zoneId, productIds, run.periodId);
        const distinct = new Map<string | undefined, PreparationRoute | null>();
        for (const maker of makers.values()) {
          const route = maker.kind === "made" ? maker.route : null;
          distinct.set(route?.kind === "station" ? route.stationId : route?.kind, route);
        }
        routes.set(run.periodId, [...distinct.values()]);
      }
    }
    const inputs = { counts, routes, settings, closed };
    const times = collectionTimes(service, inputs, day === today ? full : []);
    return { times, endAt, menus, menu };
  };
  const { times, endAt, menus, ...first } = await read(at);
  let { menu } = first;
  let next = endAt;
  let reopensAt: string | null = null;
  if (!times.length && (live || !full.length)) {
    for (let i = 0; i < 7 && next && !(enabled && !pause ? reopensAt : menu); i++) {
      const when = new Date(next);
      const day = await collectionDay(tx, zoneId, when);
      const later = await read(when, day);
      const first = later.times[0];
      if (first && day.service) {
        const service = day.service;
        const run = service.runs.find(
          ({ end }) => lastOrdersInstant(service, end) > first.wantedAt,
        )!;
        const start = lastOrdersInstant(service, run.start);
        reopensAt = first.startsAt < start ? start : first.startsAt;
      }
      menu ??= later.menu;
      next = later.endAt;
    }
  }
  return { ...base, times, menu, menus, reopensAt };
}

function guestProductIds(
  menus: CollectionMenu[],
  menuId: string | undefined,
  soldOut: Set<string>,
) {
  const offers = menus
    .filter((menu) => menu.menuId === menuId)
    .flatMap(({ document }) => [
      ...documentOffers(document).filter(({ ordering }) => ordering !== "not_sold_separately"),
      ...documentSetMenuOffers(document),
    ])
    .filter(({ ordering }) => ordering !== "staff_only");
  const left = offers.filter(
    ({ productId, variants }) =>
      !soldOut.has(productId) && !(variants.length && variants.every(({ id }) => soldOut.has(id))),
  );
  return (left.length ? left : offers).map(({ productId }) => productId);
}
