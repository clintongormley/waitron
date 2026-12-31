import type { Hono } from "hono";
import type { Database } from "@waitron/db";
import { createErrorBoundary } from "@waitron/server-kit";
import { addDay, businessDayAt, businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import { TESTED_SYSTEM_DATE } from "../../../scripts/box/system/tested-date.mjs";
import { authorizeSystemManager } from "./box-health-api.js";
import { askHost, BOX_HOST_STATUS, type HostPlaces, personActor } from "./box-host-api.js";
import type { BoxHostRequests, PersonActor, SystemReading, SystemStep } from "./box-host-client.js";
import type { Logger } from "./logger.js";
import { createTtlCache } from "./ttl-cache.js";

const READING_MS = 3_000;
/** As long as a trial can take: a host that stays silent must not grey Box status for ever. */
const KEPT_MS = 10 * 60_000;

const STEPS = { copy: 1, fetch: 2, install: 3, key: 4 } as const satisfies Record<
  SystemStep,
  number
>;

/** What Box status shows of the box's own system; `date` is the day its fixes go up to. */
export type SystemRow = { date: string } & (
  | { state: "available" | "ready" | "restarting" | "checking" | "updated" }
  | { state: "preparing"; step: (typeof STEPS)[SystemStep] }
  | { state: "failed"; reason: string | null; wentBack: boolean }
);

/** `tested` is the day this Waitron was tested with; undefined when there is nothing to show. */
export function systemRow(
  reading: SystemReading,
  tested: string,
  now: Date,
  clock: BusinessDayClock,
): SystemRow | undefined {
  const { state, date: running, target } = reading;
  if (state === "preparing") return { state, date: reading.target, step: STEPS[reading.step] };
  if (state === "restarting" || state === "checking") return { state, date: reading.target };
  if (state === "updated" && target === running) {
    const nextDay = addDay(businessDayAt(clock, new Date(reading.at)), 1);
    if (now.toISOString() < businessDayBounds(clock, nextDay).endAt) return { state, date: target };
  }
  if (tested <= running) return undefined;
  if (target === tested) {
    if (state === "ready") return { state, date: tested };
    if (state === "failed")
      return { state, date: tested, reason: reading.reason, wentBack: reading.wentBack };
  }
  return { state: "available", date: tested };
}

const unsupported = async () =>
  ({ available: false, reason: "unsupported", detail: "unknown_request" }) as const;

export type BoxSystem = ReturnType<typeof boxSystem>;

/** The box's own system: one reading for every reader, and its two steps. */
export function boxSystem({
  host: { systemRead = unsupported, systemPrepare = unsupported, systemRestart = unsupported },
  places,
  now,
  venueClock,
  serving,
  tested = TESTED_SYSTEM_DATE,
}: {
  host: Pick<BoxHostRequests, "systemRead" | "systemPrepare" | "systemRestart">;
  places: HostPlaces;
  now: () => Date;
  venueClock: () => Promise<BusinessDayClock>;
  /** False on a spare or a replaced box, whose Box status offers neither step. */
  serving: () => boolean;
  tested?: string;
}) {
  const cache = createTtlCache<SystemReading | null>({ ttlMs: READING_MS, now });
  let known: { reading: SystemReading; at: number } | null = null;
  const read = async () => {
    if (!serving()) return null;
    return cache.get("system", async () => {
      const answer = await systemRead({ source: "server" });
      const at = now().getTime();
      if (answer.available) known = { reading: answer, at };
      else if (answer.reason === "unsupported" || (known && Math.abs(at - known.at) >= KEPT_MS))
        known = null;
      return known?.reading ?? null;
    });
  };
  const day = { date: tested };
  return {
    async row() {
      const reading = await read();
      return reading === null ? undefined : systemRow(reading, tested, now(), await venueClock());
    },
    async updateWaits() {
      const reading = await read();
      return reading !== null && tested > reading.date;
    },
    prepare: (actor: PersonActor) =>
      askHost(places, () => systemPrepare(day, actor), { busy: "box_host.busy" }).finally(
        cache.clear,
      ),
    restart: (actor: PersonActor) =>
      askHost(places, () => systemRestart(day, actor), {
        busy: "box_host.busy",
        upgrade_pending: "box_system.upgrade_pending",
      }).finally(cache.clear),
  };
}

/** `POST /api/box/system/prepare` and `POST /api/box/system/restart`, both `system.manage`. */
export function mountBoxSystemApi(
  app: Hono,
  { db, system }: { db: Database; system: Pick<BoxSystem, "prepare" | "restart"> },
  log: Logger,
): void {
  const run = createErrorBoundary(BOX_HOST_STATUS, "box-system-route.failed");
  for (const step of ["prepare", "restart"] as const)
    app.post(`/api/box/system/${step}`, (c) =>
      run(c, log, async () => {
        const actor = personActor(await authorizeSystemManager(db, c));
        return c.json(await system[step](actor), 200);
      }),
    );
}
