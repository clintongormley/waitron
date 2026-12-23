import { and, count, eq, gte, isNull, ne } from "drizzle-orm";
import { collectionSchedule, workingOrders, type Transaction } from "@waitron/db";
import { isCollectionCounter } from "./collection-management.js";
import { readCollectionSettings } from "./collection-settings.js";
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
  routes: ReadonlyMap<string, readonly PreparationRoute[]>;
}

export function collectionTimes(
  service: LastOrderService,
  options: CollectionOptions,
): CollectionTime[] {
  const { settings, closed, counts, routes } = options;
  const at = Date.parse(service.clock.at);
  const ready = at + settings.preparationMinutes * 60000;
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
    open(at) && service.runs.some((run) => run.start <= service.minute && service.minute < run.end);
  const times: CollectionTime[] = [];
  for (const run of service.runs) {
    const menuId = run.menuIds[0];
    if (!menuId) continue;
    const start = instant(run.start);
    const end = instant(run.end);
    if (ready >= end) continue;
    const cutoff = Math.min(
      end,
      ...(routes.get(run.periodId) ?? []).map((route) =>
        Date.parse(stopInstant(service, run, route)),
      ),
    );
    const offer = (wanted: number, counted: number, now: boolean) => {
      const starts = wanted - settings.preparationMinutes * 60000;
      const countedAt = new Date(counted).toISOString();
      if (starts >= cutoff || !open(wanted) || (counts.get(countedAt) ?? 0) >= settings.limit)
        return;
      times.push({
        now,
        menuId,
        wantedAt: new Date(wanted).toISOString(),
        startsAt: new Date(starts).toISOString(),
        countedAt,
      });
    };
    if (start <= ready && openNow) {
      const nearest = Math.min(
        Math.round((ready - start) / step),
        Math.ceil((end - start) / step) - 1,
      );
      offer(ready, start + nearest * step, true);
    }
    for (let wanted = start; wanted < end; wanted += step) {
      if (wanted > ready || (wanted === ready && !openNow)) offer(wanted, wanted, false);
    }
  }
  return times;
}

export async function readCollectionTimes(
  tx: Transaction,
  at: Date,
  options: { productIds: readonly string[] },
) {
  const { doc: settings } = await readCollectionSettings(tx);
  const { zoneId } = settings;
  if (!settings.enabled || !zoneId || !(await isCollectionCounter(tx, zoneId))) return null;
  // Now can count against a slot just before the current time.
  const earliest = new Date(at.getTime() - settings.intervalMinutes * 60000).toISOString();
  const slots = await tx
    .select({ slot: collectionSchedule.countedAt, orders: count() })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(
      and(
        gte(collectionSchedule.countedAt, earliest),
        isNull(collectionSchedule.cancelledAt),
        ne(workingOrders.status, "abandoned"),
      ),
    )
    .groupBy(collectionSchedule.countedAt);
  const counts = new Map(slots.map(({ slot, orders }) => [slot, orders]));
  const read = async (when: Date) => {
    const { service, closed, endAt, menus } = await collectionDay(tx, zoneId, when);
    const routes = new Map<string, PreparationRoute[]>();
    if (service && options.productIds.length) {
      let resolver;
      for (const run of service.runs) {
        if (routes.has(run.periodId) || !run.offsets.some(({ minutes }) => minutes < 0)) continue;
        resolver ??= await routingAt(tx, when, { runningPeriod: async () => null });
        const makers = await resolver.makers(zoneId, options.productIds, run.periodId);
        routes.set(
          run.periodId,
          [...makers.values()].flatMap((maker) => (maker.kind === "made" ? [maker.route] : [])),
        );
      }
    }
    const times = service ? collectionTimes(service, { counts, routes, settings, closed }) : [];
    return { times, endAt, menus };
  };
  const { times, endAt, menus } = await read(at);
  let next = endAt;
  let reopensAt: string | null = null;
  if (!times.length) {
    for (let i = 0; i < 7 && next && !reopensAt; i++) {
      const later = await read(new Date(next));
      reopensAt = later.times[0]?.wantedAt ?? null;
      next = later.endAt;
    }
  }
  return { times, menus, reopensAt };
}
