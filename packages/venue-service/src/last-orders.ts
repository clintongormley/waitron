import type {
  LastOrderRun,
  LastOrderService,
  MakerOutcome,
  MakerResolver,
  PreparationRoute,
} from "@waitron/module";

export interface LastOrdersDecision {
  run: LastOrderRun;
  route: PreparationRoute;
  stopped: boolean;
}

function cutoff(run: LastOrderRun, maker: PreparationRoute): number {
  return (
    run.end +
    (run.offsets.find((offset) =>
      offset.kind === "no_preparation"
        ? maker.kind === "no_preparation"
        : maker.kind === "station" && maker.stationId === offset.stationId,
    )?.minutes ?? 0)
  );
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
): Promise<ReadonlyMap<Key, LastOrdersDecision>> {
  const decisions = new Map<Key, LastOrdersDecision>();
  if (service === undefined) return decisions;
  const { minute, runs } = service;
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
      const ownCutoff = cutoff(run, original.route);
      const otherCutoff = successor?.kind === "made" ? cutoff(run, successor.route) : -Infinity;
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
        if (known === undefined || cutoff(run, route) > cutoff(known.run, known.route))
          decisions.set(key, { run, route, stopped: true });
      }
    }
  }
  return decisions;
}

export interface DishStop {
  /** The service minute it stops at, or null when it does not stop before the day ends. */
  stopsAt: number | null;
  /** The station the stopped dish asks; null with no stop. */
  route: PreparationRoute | null;
}

type Routing = Pick<MakerResolver, "makers" | "productsSoldIn">;

function remembered(routing: () => Promise<Routing>): () => Promise<Routing> {
  let opened: Promise<Routing> | undefined;
  const answers = new Map<string, Promise<unknown>>();
  const once = <T>(key: unknown[], read: () => Promise<T>): Promise<T> => {
    const id = JSON.stringify(key);
    if (!answers.has(id)) answers.set(id, read());
    return answers.get(id) as Promise<T>;
  };
  return () =>
    (opened ??= routing().then((resolver) => ({
      makers: (zoneId, productIds, periodId) =>
        once(["makers", zoneId, productIds, periodId], () =>
          resolver.makers(zoneId, productIds, periodId),
        ),
      productsSoldIn: (menuIds) => once(["sold", menuIds], () => resolver.productsSoldIn(menuIds)),
    })));
}

/**
 * Each dish's first stop by {@link lastOrderDishes} itself, evaluated at every minute the rule can
 * change at: the end of each run started by the service's minute, and that end plus each offset.
 */
export async function dishStopTimes<Key>(
  service: LastOrderService | undefined,
  zoneId: string,
  dishes: Parameters<typeof lastOrderDishes<Key>>[2],
  routing: () => Promise<Routing>,
): Promise<ReadonlyMap<Key, DishStop>> {
  const stops = new Map<Key, DishStop>();
  if (service === undefined) return stops;
  const once = remembered(routing);
  const minutes = [
    ...new Set(
      service.runs
        .filter(({ start }) => start <= service.minute)
        .flatMap(({ end, offsets }) => [end, ...offsets.map(({ minutes }) => end + minutes)]),
    ),
  ].sort((a, b) => a - b);
  let pending = dishes;
  for (const minute of minutes) {
    if (pending.length === 0) break;
    const decisions = await lastOrderDishes({ ...service, minute }, zoneId, pending, once);
    for (const [key, { stopped, route }] of decisions)
      if (stopped) stops.set(key, { stopsAt: minute, route });
    pending = pending.filter(({ key }) => !stops.has(key));
  }
  for (const { key } of pending) stops.set(key, { stopsAt: null, route: null });
  return stops;
}
