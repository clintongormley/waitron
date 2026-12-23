import type {
  LastOrderRun,
  LastOrderService,
  MakerOutcome,
  MakerResolver,
  PreparationRoute,
} from "@waitron/module";
import { serviceMinuteInstant } from "./service-day.js";

export interface LastOrdersDecision {
  run: LastOrderRun;
  route: PreparationRoute;
  stopped: boolean;
}

function cutoff(dayEnd: number, run: LastOrderRun, maker: PreparationRoute): number {
  return Math.min(
    dayEnd,
    run.end +
      (run.offsets.find((offset) =>
        offset.kind === "no_preparation"
          ? maker.kind === "no_preparation"
          : maker.kind === "station" && maker.stationId === offset.stationId,
      )?.minutes ?? 0),
  );
}

/** The instant the venue's clock reads `minute` of `service`'s business day, as `minute` counts it. */
export function lastOrdersInstant(service: LastOrderService, minute: number): string {
  const { timeZone, businessDay, dayCutover, at } = service.clock;
  return serviceMinuteInstant(
    timeZone,
    businessDay,
    dayCutover,
    minute,
    new Date(at),
  ).toISOString();
}

/** The instant `route` stopped taking `run`'s orders; with no route, the run's end. */
export function stopInstant(
  service: LastOrderService,
  run: LastOrderRun,
  route: PreparationRoute | null,
): string {
  return lastOrdersInstant(service, route === null ? run.end : cutoff(service.dayEnd, run, route));
}

export async function lastOrderDishes<Key>(
  service: LastOrderService | undefined,
  zoneId: string,
  dishes: readonly {
    key: Key;
    menuId: string;
    productId: string;
    stationId?: string | null;
    sourceOnly?: true;
  }[],
  routing: () => Promise<Pick<MakerResolver, "makers" | "productsSoldIn">>,
  lastOrdersAt?: Date,
): Promise<ReadonlyMap<Key, LastOrdersDecision>> {
  const decisions = new Map<Key, LastOrdersDecision>();
  if (service === undefined) return decisions;
  const { minute, runs, dayEnd } = service;
  if (lastOrdersAt !== undefined) {
    // Collection uses the pickup period's station even when another station takes later orders.
    const run = runs.find(({ start, end }) => start <= minute && minute < end);
    if (!run) return decisions;
    const items = dishes.filter(({ menuId }) => run.menuIds.includes(menuId));
    const makers = await (
      await routing()
    ).makers(zoneId, [...new Set(items.map((item) => item.productId))], run.periodId);
    for (const { key, productId } of items) {
      const maker = makers.get(productId);
      if (maker?.kind !== "made") continue;
      const stopped = lastOrdersAt.getTime() >= Date.parse(stopInstant(service, run, maker.route));
      decisions.set(key, { run, route: maker.route, stopped });
    }
    return decisions;
  }
  const started = [...runs].reverse().filter((run) => run.start <= minute);
  if (
    !started.some(
      (run) => run.end <= minute || run.offsets.some(({ minutes }) => run.end + minutes <= minute),
    )
  )
    return decisions;
  const relevant = dishes.filter(({ menuId }) =>
    started.some((run) => run.menuIds.includes(menuId)),
  );
  if (relevant.length === 0) return decisions;

  const resolver = await routing();
  const productIds = [...new Set(relevant.map(({ productId }) => productId))];
  const routes = new Map<string | false, Awaited<ReturnType<MakerResolver["makers"]>>>();
  const routeFor = async (periodId: string | false) => {
    if (!routes.has(periodId))
      routes.set(
        periodId,
        await resolver.makers(
          zoneId,
          productIds,
          periodId === false ? { otherTimeIn: service.departmentId } : periodId,
        ),
      );
    return routes.get(periodId)!;
  };
  const sold = new Map<string, ReadonlySet<string>>();
  const soldIn = async (run: LastOrderRun) => {
    if (!sold.has(run.periodId)) sold.set(run.periodId, await resolver.productsSoldIn(run.menuIds));
    return sold.get(run.periodId)!;
  };
  const unavailable = new Set<Key>();
  for (const run of started) {
    const pending = relevant.filter(
      ({ key }) => !unavailable.has(key) && decisions.get(key)?.stopped !== false,
    );
    if (pending.length === 0) break;
    const own = await routeFor(run.periodId);
    const next = minute < run.end ? runs.find(({ start }) => start === run.end) : undefined;
    const alternative = await routeFor(
      minute >= run.end
        ? (runs.find(({ start, end }) => start <= minute && minute < end)?.periodId ?? false)
        : (next?.periodId ?? false),
    );
    const soldNext = next === undefined ? undefined : await soldIn(next);
    const soldHere = pending.some(
      ({ menuId, sourceOnly }) => sourceOnly !== true && !run.menuIds.includes(menuId),
    )
      ? await soldIn(run)
      : undefined;
    for (const { key, menuId, productId, stationId, sourceOnly } of pending) {
      if (!run.menuIds.includes(menuId) && (sourceOnly === true || !soldHere?.has(productId)))
        continue;
      const known = decisions.get(key);
      const original: MakerOutcome | undefined =
        stationId === undefined
          ? own.get(productId)
          : {
              kind: "made",
              route:
                stationId === null ? { kind: "no_preparation" } : { kind: "station", stationId },
            };
      const successor = stationId === undefined ? alternative.get(productId) : original;
      if (original?.kind !== "made") {
        if (minute < run.end) unavailable.add(key);
        continue;
      }
      const ownCutoff = cutoff(dayEnd, run, original.route);
      const otherCutoff =
        successor?.kind === "made" ? cutoff(dayEnd, run, successor.route) : -Infinity;
      if (minute < run.end && minute < ownCutoff) {
        decisions.set(key, { run, route: original.route, stopped: false });
      } else if (
        successor?.kind === "made" &&
        (minute < otherCutoff || soldNext?.has(productId) === true)
      ) {
        decisions.set(key, { run, route: successor.route, stopped: false });
      } else {
        const route =
          successor?.kind === "made" && otherCutoff > ownCutoff ? successor.route : original.route;
        if (
          known === undefined ||
          cutoff(dayEnd, run, route) > cutoff(dayEnd, known.run, known.route)
        )
          decisions.set(key, { run, route, stopped: true });
      }
    }
  }
  return decisions;
}

export interface DishStop {
  /** The service minute it stops at, at the latest the business day's end; null when no period's
   * routing makes it. */
  stopsAt: number | null;
  /** The station the stopped dish asks; null with no stop. */
  route: PreparationRoute | null;
  /** Whether `stopsAt` is `route`'s own last orders for the run the dish is judged by; false when
   * the dish stops then for another reason, as a later period that does not sell it starting. */
  ownStop: boolean;
}

type Routing = Pick<MakerResolver, "makers" | "productsSoldIn">;

/** Routing read once per period for every dish asked about: an outcome depends only on its own
 * product, so one read for the whole list answers every shorter list the rule asks. */
function remembered(
  routing: () => Promise<Routing>,
  productIds: readonly string[],
): () => Promise<Routing> {
  let opened: Promise<Routing> | undefined;
  const answers = new Map<string, Promise<unknown>>();
  const once = <T>(key: unknown[], read: () => Promise<T>): Promise<T> => {
    const id = JSON.stringify(key);
    if (!answers.has(id)) answers.set(id, read());
    return answers.get(id) as Promise<T>;
  };
  return () =>
    (opened ??= routing().then((resolver) => ({
      makers: (zoneId, _asked, periodId) =>
        once(["makers", zoneId, periodId], () => resolver.makers(zoneId, productIds, periodId)),
      productsSoldIn: (menuIds) => once(["sold", menuIds], () => resolver.productsSoldIn(menuIds)),
    })));
}

type Dishes<Key> = Parameters<typeof lastOrderDishes<Key>>[2];

/** The minutes the rule can change at: each run's start, its end, and its end plus each offset,
 * none past the business day's end. */
function boundaries(service: LastOrderService): number[] {
  return [
    ...new Set(
      service.runs.flatMap(({ start, end, offsets }) =>
        [start, end, ...offsets.map(({ minutes }) => end + minutes)].map((minute) =>
          Math.min(minute, service.dayEnd),
        ),
      ),
    ),
  ];
}

/** For each dish `current` has stopped: the minute from which it has stayed stopped, and the
 * station it asks now. */
async function stoppedSince<Key>(
  service: LastOrderService,
  zoneId: string,
  dishes: Dishes<Key>,
  current: ReadonlyMap<Key, LastOrdersDecision>,
  once: () => Promise<Routing>,
): Promise<Map<Key, DishStop>> {
  const stops = new Map<Key, DishStop>();
  const { minute: now } = service;
  let stopped = dishes.filter(({ key }) => current.get(key)?.stopped === true);
  const earlier = [now, ...boundaries(service).filter((minute) => minute < now)].sort(
    (a, b) => b - a,
  );
  for (const minute of earlier) {
    if (stopped.length === 0) break;
    const decisions =
      minute === now
        ? current
        : await lastOrderDishes({ ...service, minute }, zoneId, stopped, once);
    stopped = stopped.filter(({ key }) => decisions.get(key)?.stopped === true);
    for (const { key } of stopped) {
      const { run, route } = current.get(key)!;
      stops.set(key, {
        stopsAt: minute,
        route,
        ownStop: minute === cutoff(service.dayEnd, run, route),
      });
    }
  }
  return stops;
}

/**
 * Each dish's stop by {@link lastOrderDishes} itself, evaluated at the minutes the rule can change
 * at: a dish on sale now gets the first stop after now and the station it then asks; a dish
 * stopped now gets the minute from which it has stayed stopped, so an earlier block of the same
 * period never lends its stop to a later one, and the station it asks now.
 */
export async function dishStopTimes<Key>(
  service: LastOrderService | undefined,
  zoneId: string,
  dishes: Dishes<Key>,
  routing: () => Promise<Routing>,
): Promise<ReadonlyMap<Key, DishStop>> {
  if (service === undefined) return new Map();
  const once = remembered(routing, [...new Set(dishes.map(({ productId }) => productId))]);
  const { minute: now } = service;
  const decide = (minute: number, list: typeof dishes) =>
    lastOrderDishes({ ...service, minute }, zoneId, list, once);
  const current = await decide(now, dishes);
  const stops = await stoppedSince(service, zoneId, dishes, current, once);
  let pending = dishes.filter(({ key }) => current.get(key)?.stopped !== true);
  for (const minute of boundaries(service)
    .filter((m) => m > now)
    .sort((a, b) => a - b)) {
    if (pending.length === 0) break;
    for (const [key, { stopped: isStopped, run, route }] of await decide(minute, pending))
      if (isStopped)
        stops.set(key, {
          stopsAt: minute,
          route,
          ownStop: minute === cutoff(service.dayEnd, run, route),
        });
    pending = pending.filter(({ key }) => !stops.has(key));
  }
  for (const { key } of pending) stops.set(key, { stopsAt: null, route: null, ownStop: false });
  return stops;
}

/**
 * For each dish `decisions` has stopped, the instant it stopped at, as {@link dishStopTimes} gives
 * it to the till, when that is the station it asks stopping by its own last orders; null when it
 * stopped then for another reason. `decisions` is {@link lastOrderDishes}'s answer for the same
 * service and dishes.
 */
export async function stopInstants<Key>(
  service: LastOrderService,
  zoneId: string,
  dishes: Dishes<Key>,
  decisions: ReadonlyMap<Key, LastOrdersDecision>,
  routing: () => Promise<Routing>,
): Promise<ReadonlyMap<Key, string | null>> {
  const stopped = dishes.filter(({ key }) => decisions.get(key)?.stopped === true);
  if (stopped.length === 0) return new Map();
  const once = remembered(routing, [...new Set(stopped.map(({ productId }) => productId))]);
  const stops = await stoppedSince(service, zoneId, stopped, decisions, once);
  return new Map(
    [...stops].map(([key, { stopsAt, ownStop }]) => [
      key,
      ownStop ? lastOrdersInstant(service, stopsAt!) : null,
    ]),
  );
}
