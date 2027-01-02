import { requestSwapAndNotify, offerSwapAndNotify } from "./shift-swap-email.js";
import type { WaitronModule } from "@waitron/module";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import {
  acceptSwap,
  createAbsence,
  listAbsencesForPerson,
  listOwnShifts,
  listSwapsForPerson,
  withdrawSwap,
  absenceKind,
} from "@waitron/workforce";
import { createErrorBoundary } from "@waitron/server-kit";
import { readJsonBody } from "@waitron/server-kit";
import {
  assertRequestDevice,
  assertStillSignedIn,
  requireSession,
  SESSION_STATUS,
} from "./till-session.js";
import {
  requireBodyUuid,
  requireEnum,
  requireNullableBodyUuid,
  requireNullableString,
  requirePeriod,
  requireUuidParam,
} from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { mountGatedWhileDiskFull } from "./disk-full-gate.js";
import type { DiskFullState } from "./disk-full-state.js";

export interface ScheduleApiDeps {
  db: Database;
  devMode?: boolean;
  deviceChooserEnabled?: boolean;
  describeShifts?: WaitronModule["describeShifts"];
  /** While the full-disk stop holds (`DiskFullState.full()`), every write here answers 507. */
  disk?: DiskFullState;
}

export async function listScheduleSwaps(
  tx: Transaction,
  personId: string,
  describe: ScheduleApiDeps["describeShifts"],
) {
  const rows = await listSwapsForPerson(tx, { personId });
  if (!describe) return rows;
  const all = rows.flatMap((row) => [
    row,
    ...(row.offers ?? []),
    ...(row.myOffer ? [row.myOffer] : []),
  ]);
  const shifts = all
    .filter((row) => !row.paused)
    .flatMap((row) => [
      [row.fromShiftId, row.fromShift] as const,
      [row.toShiftId, row.toShift] as const,
    ]);
  const ids = new Set(shifts.flatMap(([id, timing]) => (id && timing ? [id] : [])));
  const descriptions = await describe(tx, [...ids]);
  for (const [id, timing] of shifts) {
    if (id && timing) Object.assign(timing, { description: descriptions.get(id) ?? null });
  }
  return rows;
}

/** The surface's whole 4xx contract; a registered code absent here defaults to 400. */
const STATUS: Record<string, ContentfulStatusCode> = {
  ...SESSION_STATUS,
  "device.unauthorized": 401,
  "management.request_invalid": 400,
  "shared.invalid_id": 400,
  "absence.invalid": 400,
  "shift.not_found": 400,
  "swap.not_found": 404,
  "swap.not_permitted": 403,
  "swap.return_shift_not_owned": 400,
  "swap.not_acceptable": 409,
  "swap.started": 409,
  "swap.suspended": 409,
  "swap.shift_unavailable": 409,
  "absence.overlaps": 409,
};

const run = createErrorBoundary(STATUS, "schedule.failed");

/**
 * Mounts the STAFF-FACING schedule request routes. Every route takes the requester's `personId` from
 * `requireSession`, never from the request body: a staff member acts only as themselves.
 */
export function mountScheduleApi(root: Hono, deps: ScheduleApiDeps, log: Logger): void {
  const app = new Hono();
  const asStaff = <T>(
    session: Awaited<ReturnType<typeof requireSession>>,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T> =>
    withTransaction(deps.db, async (tx) => {
      if (session.visit) await assertStillSignedIn(tx, session);
      return fn(tx);
    });

  // The requester's OWN shifts over a half-open [from, to) local-date window.
  app.get("/api/schedule/shifts", (c) =>
    run(c, log, async () => {
      const { personId } = await requireSession(deps, c, { allowVisit: true });
      const from = requirePeriod(c.req.query("from"), "from");
      const to = requirePeriod(c.req.query("to"), "to");
      const rows = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        const shifts = await listOwnShifts(tx, { personId, from, to });
        const descriptions = await deps.describeShifts?.(
          tx,
          shifts.map((shift) => shift.id),
        );
        return shifts.map((shift) => ({
          ...shift,
          description: descriptions?.get(shift.id) ?? null,
        }));
      });
      return c.json(rows);
    }),
  );

  app.get("/api/schedule/swaps", (c) =>
    run(c, log, async () => {
      const { personId } = await requireSession(deps, c, { allowVisit: true });
      const rows = await deps.db.withWriteLock(() =>
        listScheduleSwaps(deps.db, personId, deps.describeShifts),
      );
      return c.json(rows);
    }),
  );

  // `toShiftId` null = a one-sided give-away.
  app.post("/api/schedule/swaps", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      const body = await readJsonBody<Record<string, unknown>>(c);
      const fromShiftId = requireBodyUuid(body.fromShiftId, "fromShiftId");
      const toPersonId = requireNullableBodyUuid(body.toPersonId, "toPersonId");
      const toShiftId = requireNullableBodyUuid(body.toShiftId, "toShiftId");
      const swapId = await asStaff(session, (tx) =>
        requestSwapAndNotify(tx, {
          requestedByPersonId: personId,
          fromShiftId,
          toPersonId,
          toShiftId,
        }),
      );
      return c.json({ swapId }, 201);
    }),
  );

  app.post("/api/schedule/swaps/:swapId/offer", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      const requestId = requireUuidParam(c.req.param("swapId"), "SwapId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const toShiftId = requireNullableBodyUuid(body.toShiftId, "toShiftId");
      const swapId = await asStaff(session, (tx) =>
        offerSwapAndNotify(tx, { requestId, personId, toShiftId }),
      );
      return c.json({ swapId }, 201);
    }),
  );

  app.post("/api/schedule/swaps/:swapId/withdraw", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      const swapId = requireUuidParam(c.req.param("swapId"), "SwapId");
      await asStaff(session, (tx) => withdrawSwap(tx, { swapId, personId }));
      return c.body(null, 204);
    }),
  );

  app.post("/api/schedule/swaps/:swapId/accept", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      const swapId = requireUuidParam(c.req.param("swapId"), "SwapId");
      await asStaff(session, (tx) => acceptSwap(tx, { swapId, acceptingPersonId: personId }));
      return c.body(null, 204);
    }),
  );

  app.get("/api/schedule/absences", (c) =>
    run(c, log, async () => {
      const { personId } = await requireSession(deps, c, { allowVisit: true });
      const rows = await deps.db.withWriteLock(() => listAbsencesForPerson(deps.db, { personId }));
      return c.json(rows);
    }),
  );

  app.post("/api/schedule/absences", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      const body = await readJsonBody<Record<string, unknown>>(c);
      const kind = requireEnum(body.kind, "kind", absenceKind.enumValues);
      const startsOn = requirePeriod(body.startsOn, "startsOn");
      const endsOn = requirePeriod(body.endsOn, "endsOn");
      const note = requireNullableString(body.note, "note");
      const absenceId = await asStaff(session, (tx) =>
        createAbsence(tx, { personId, kind, startsOn, endsOn, note }),
      );
      return c.json({ absenceId }, 201);
    }),
  );
  mountGatedWhileDiskFull(root, app, { disk: deps.disk, log, open: new Set() });
}
