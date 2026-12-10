import { and, eq, isNull, not, notInArray } from "drizzle-orm";
import {
  diningTables,
  needsMoving,
  tableInService,
  type Transaction,
  withTransaction,
} from "@waitron/db";
import { authorize, listActivePersonsWithPermission, type PinThrottle } from "@waitron/identity";
import { readJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { invalid } from "./bill-allocation.js";
import { bookingTableOffLayout } from "./booking-floor-layout.js";
import { requireTargetTable } from "./floor-today-api.js";
import { refuseTakenOff, refuseUnfree, todayOf } from "./floor-today-table.js";
import type { Logger } from "./logger.js";
import { holderOf, holdersOf } from "./parties.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run } from "./till-api-errors.js";
import { recheckFireSession } from "./till-order-commands.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { checkZones, inScope, readZoneScope } from "./zone-access.js";

function bookingTime(value: unknown): string {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw invalid("time");
  return value;
}

async function sourceGroup(tx: Transaction, sourceId: string, takeOff: boolean) {
  if (!takeOff) return [sourceId];
  const { merge } = await todayOf(tx, sourceId);
  return merge?.members.map(({ tableId }) => tableId) ?? [sourceId];
}

async function checkDestination(
  tx: Transaction,
  sourceIds: string[],
  targetId: string,
): Promise<void> {
  if (sourceIds.includes(targetId)) throw invalid("targetId");
  await refuseTakenOff(tx, [targetId]);
  const [active] = await tx
    .select({ id: diningTables.id })
    .from(diningTables)
    .where(and(eq(diningTables.id, targetId), tableInService(diningTables.id)));
  if (active === undefined) throw new AppError("table.not_on_today_plan", { tableId: targetId });
  await refuseUnfree(tx, [targetId]);
}

async function freeDestinations(tx: Transaction, profileId: string, sourceIds: string[]) {
  const scope = await readZoneScope(tx, profileId);
  const tables = await tx
    .select({ id: diningTables.id, zoneId: diningTables.zoneId })
    .from(diningTables)
    .where(
      and(
        notInArray(diningTables.id, sourceIds),
        tableInService(diningTables.id),
        eq(diningTables.takenOff, false),
        isNull(diningTables.needsClearingSince),
        not(needsMoving(diningTables.id)),
      ),
    );
  const visible = tables.filter(({ zoneId }) => inScope(scope, zoneId)).map(({ id }) => id);
  const held = await holdersOf(tx, visible);
  return visible.filter((id) => !held.has(id));
}

export function mountFloorBookingMoveApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
  catchUpFloor: (tx: Transaction) => Promise<unknown>,
): void {
  const relocation = deps.floorAnnotators?.find((annotator) => annotator.relocation)?.relocation;
  app.get("/api/tables/booking-warnings", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const rows = (c.req.queries("row") ?? []).map((row) => {
        const [id, ...minute] = row.split(":");
        return { tableId: requireTargetTable(id, "tableId"), time: bookingTime(minute.join(":")) };
      });
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const current = await recheckFireSession(tx, session);
          await checkZones(tx, current, rows);
          await catchUpFloor(tx);
          const warnings = [];
          const now = deps.clock.now().instant;
          if (relocation !== undefined)
            for (const row of rows) {
              if ((await holderOf(tx, row.tableId)) === null) continue;
              const booking = await relocation.read(tx, now, row.tableId, row.time);
              if (booking !== null)
                warnings.push({ ...row, name: booking.name, partySize: booking.partySize });
            }
          return warnings;
        }),
      );
    });
  });
  app.get("/api/tables/:id/move-booking", (c) => {
    c.header("Cache-Control", "no-store");
    return run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const sourceId = requireTargetTable(c.req.param("id"), "sourceId");
      const time = bookingTime(c.req.query("time"));
      const takeOff = c.req.query("takeOff") === "true";
      const bookingId = takeOff
        ? requireBodyUuid(c.req.query("bookingId"), "bookingId").toLowerCase()
        : undefined;
      const target = c.req.query("targetId");
      const targetId = target === undefined ? undefined : requireTargetTable(target, "targetId");
      const details = await withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        await checkZones(tx, current, [
          { tableId: sourceId },
          ...(targetId === undefined ? [] : [{ tableId: targetId }]),
        ]);
        await catchUpFloor(tx);
        if (relocation === undefined || (!takeOff && (await holderOf(tx, sourceId)) === null))
          return null;
        const now = deps.clock.now().instant;
        const booking = await relocation.read(tx, now, sourceId, time, bookingId);
        if (booking === null) return null;
        const sourceIds = await sourceGroup(tx, sourceId, takeOff);
        if (targetId !== undefined) {
          await checkDestination(tx, sourceIds, targetId);
          await relocation.checkDestination(tx, now, targetId, time);
        }
        const authorizers = await listActivePersonsWithPermission(tx, "booking.manage");
        if (targetId !== undefined) return { booking, authorizers };
        const choices = await freeDestinations(tx, current.device.deviceProfileId, sourceIds);
        const destinationBookings = await relocation.destinationBookings(
          tx,
          now,
          choices,
          takeOff ? time : undefined,
        );
        return { booking, authorizers, destinationBookings };
      });
      return c.json(details);
    });
  });
  app.post("/api/tables/:id/move-booking", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const sourceId = requireTargetTable(c.req.param("id"), "sourceId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const id = requireBodyUuid(body.bookingId, "bookingId").toLowerCase();
      const targetId = requireTargetTable(body.targetId, "targetId");
      const time = bookingTime(body.time);
      const takeOff = body.takeOff === true;
      const override = parseOverrideField(body.override);
      const authz = { sessionId: session.sessionId, permission: "booking.manage" };
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await overrideToCheck(deps.db, authz, override);
      await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withTransaction(deps.db, async (tx) => {
          const current = await recheckFireSession(tx, session);
          await checkZones(tx, current, [{ tableId: sourceId }, { tableId: targetId }]);
          await authorize(tx, { ...authz, override: withCheck(override, checked) }, attempts);
          await catchUpFloor(tx);
          if (relocation === undefined || (!takeOff && (await holderOf(tx, sourceId)) === null))
            throw new AppError("booking.invalid_transition", { bookingId: id });
          await checkDestination(tx, await sourceGroup(tx, sourceId, takeOff), targetId);
          await relocation.move(
            tx,
            deps.clock.now().instant,
            { id, sourceId, targetId, time, takeOff },
            bookingTableOffLayout,
          );
        }),
      );
      return c.body(null, 204);
    }),
  );
}
