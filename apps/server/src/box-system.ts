import type { Hono } from "hono";
import type { Database } from "@waitron/db";
import { createErrorBoundary } from "@waitron/server-kit";
import { addDay, businessDayAt, businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import { authorizeSystemManager } from "./box-health-api.js";
import { askHost, BOX_HOST_STATUS, type HostPlaces, personActor } from "./box-host-api.js";
import type { BoxHostRequests, PersonActor, SystemReading } from "./box-host-client.js";
import type { Logger } from "./logger.js";
import { createTtlCache } from "./ttl-cache.js";

/** Longer than one reading may take, so at most one is open at a time. */
const READING_MS = 3_000;

const STEPS = { copy: 1, fetch: 2, install: 3, key: 4 } as const;

/** What Box status shows of the box's own system; `date` is the day its fixes go up to. */
export type SystemRow = { date: string } & (
  | { state: "available" | "ready" | "restarting" | "checking" | "updated" }
  | { state: "preparing"; step?: (typeof STEPS)[keyof typeof STEPS] }
  | { state: "failed"; reason: string | null; wentBack: boolean }
);

/** `tested` is the day this Waitron was tested with; undefined when there is nothing to show. */
export function systemRow(
  { date: running, state, step, target, reason, wentBack, at }: SystemReading,
  tested: string,
  now: Date,
  clock: BusinessDayClock,
): SystemRow | undefined {
  if (target !== null) {
    if (state === "preparing")
      return { state, date: target, ...(step === null ? {} : { step: STEPS[step] }) };
    if (state === "restarting" || state === "checking") return { state, date: target };
    if (state === "updated" && target === running && at !== null) {
      const nextDay = addDay(businessDayAt(clock, new Date(at)), 1);
      if (now.toISOString() < businessDayBounds(clock, nextDay).endAt)
        return { state, date: target };
    }
  }
  if (tested <= running) return undefined;
  if (target === tested && state === "ready") return { state, date: tested };
  if (target === tested && state === "failed") return { state, date: tested, reason, wentBack };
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
  tested,
}: {
  host: Pick<BoxHostRequests, "systemRead" | "systemPrepare" | "systemRestart">;
  places: HostPlaces;
  now: () => Date;
  venueClock: () => Promise<BusinessDayClock>;
  /** False on a spare or a replaced box, which refuses both steps. */
  serving: () => boolean;
  tested: string;
}) {
  const cache = createTtlCache<SystemReading | null>({ ttlMs: READING_MS, now });
  const read = async () => {
    if (!serving()) return null;
    return cache.get("system", async () => {
      const answer = await systemRead({ source: "server" });
      return answer.available ? answer : null;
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
