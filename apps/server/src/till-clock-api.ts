import "./errors.js";
import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import {
  deviceProfiles,
  devices,
  readVenueClock,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { canUseDeviceProfile } from "@waitron/identity";
import { AppError, deviceOrigin, isUuid } from "@waitron/shared";
import { createErrorBoundary } from "@waitron/server-kit";
import { offsetMinutes } from "@waitron/venue-service";
import { clockTipOptions, workingTipOptions, WorkforceBackend } from "@waitron/workforce";
import type { Logger } from "./logger.js";
import { deviceBindingColumns, deviceProfileJoin, toDeviceBinding } from "./device-session.js";
import {
  assertClockAccess,
  assertStillSignedIn,
  requireSession,
  SESSION_STATUS,
} from "./till-session.js";
import { readTillClockState, type TillClockState } from "./till-clock-state.js";
import { reconcileAttendanceBeforeClock } from "./attendance-discovery.js";

export interface TillClockApiDeps {
  db: Database;
  devMode?: boolean;
  deviceChooserEnabled?: boolean;
  cfg: { nodeId: string };
  now: () => Date;
}

const run = createErrorBoundary(
  {
    ...SESSION_STATUS,
    "session.not_open": 401,
    "device.unauthorized": 403,
    "device.forbidden_action": 403,
    "attendance.not_permitted": 403,
    "attendance.invalid": 400,
    "attendance.state_changed": 409,
    "attendance.already_open": 409,
    "attendance.no_open_entry": 409,
  },
  "workforce.failed",
);
const backend = new WorkforceBackend();
type ClockAction = "in" | "out" | "break-start" | "break-end" | "department";
type SignedIn = Awaited<ReturnType<typeof requireSession>>;

function invalid(): never {
  throw new AppError("attendance.invalid", { reason: "clock_request" });
}

async function clockRequest(c: Context, action: ClockAction) {
  const body: unknown = await c.req.json().catch(() => invalid());
  if (
    body === null ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(
      (k) =>
        k !== "expectedEntryId" &&
        !((action === "in" || action === "department") && k === "tipDepartment"),
    ) ||
    !Object.hasOwn(body, "expectedEntryId")
  )
    invalid();
  const value: unknown = (body as Record<string, unknown>).expectedEntryId;
  if (value !== null && (typeof value !== "string" || !isUuid(value))) invalid();
  const choice = (body as Record<string, unknown>).tipDepartment;
  if (choice !== undefined && choice !== null && (typeof choice !== "string" || !choice)) invalid();
  return { expectedEntryId: value, tipDepartment: choice };
}

async function admit(tx: Transaction, session: SignedIn): Promise<void> {
  await assertStillSignedIn(tx, session);
  const [current] = await tx
    .select(deviceBindingColumns)
    .from(devices)
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(eq(devices.id, session.deviceId));
  if (current === undefined) throw new AppError("device.unauthorized", {});
  await assertClockAccess(tx, toDeviceBinding(session.deviceId, current), session.visit);
  if (!session.visit && !(await canUseDeviceProfile(tx, current.deviceProfileId, session.personId)))
    throw new AppError("attendance.not_permitted", { personId: session.personId });
}

async function clockResponse(tx: Transaction, state: TillClockState, at: Date) {
  if (state.state !== "out")
    return state.shiftStart
      ? {
          ...state,
          ...(await workingTipOptions(tx, state.personId, state.shiftStart.eventAt, at)),
        }
      : state;
  const { tipDepartments, lastTipDepartment } = await clockTipOptions(
    tx,
    state.personId,
    at,
    await readVenueClock(tx),
  );
  return tipDepartments
    ? {
        ...state,
        tipDepartments,
        ...(lastTipDepartment !== undefined ? { lastTipDepartment } : {}),
      }
    : state;
}

export function mountTillClockApi(app: Hono, deps: TillClockApiDeps, log: Logger): void {
  app.get("/api/clock/state", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, {
        action: "clock-in",
        passive: true,
        allowVisit: true,
      });
      if (new URL(c.req.url).search !== "") invalid();
      const state = await withTransaction(deps.db, async (tx) => {
        await admit(tx, session);
        const at = deps.now();
        const read = await reconcileAttendanceBeforeClock(
          tx,
          { nodeId: deps.cfg.nodeId, personId: session.personId },
          at,
        );
        return clockResponse(
          tx,
          read ?? (await readTillClockState(tx, { personId: session.personId }, at)).state,
          at,
        );
      });
      return c.json(state);
    }),
  );

  for (const action of ["in", "out", "break-start", "break-end", "department"] as const) {
    app.post(`/api/clock/${action}`, (c) =>
      run(c, log, async () => {
        const session = await requireSession(deps, c, { action: "clock-in", allowVisit: true });
        const { expectedEntryId, tipDepartment } = await clockRequest(c, action);
        // Admission may change after authentication while this write waits for the venue lock.
        const result = await withTransaction(deps.db, async (tx) => {
          await admit(tx, session);
          const at = deps.now();
          const before =
            (await reconcileAttendanceBeforeClock(
              tx,
              { nodeId: deps.cfg.nodeId, personId: session.personId },
              at,
            )) ?? (await readTillClockState(tx, { personId: session.personId }, at)).state;
          if (before.lastEntryId !== expectedEntryId)
            // Commit reconciliation even when its new end makes the submitted action stale.
            return { error: new AppError("attendance.state_changed", {}) };
          return { state: await writeClock(tx, deps, session, action, before, at, tipDepartment) };
        });
        if (result.error !== undefined) throw result.error;
        return c.json(result.state);
      }),
    );
  }
}

async function writeClock(
  tx: Transaction,
  deps: TillClockApiDeps,
  session: SignedIn,
  action: ClockAction,
  before: TillClockState,
  at: Date,
  tipDepartment: string | null | undefined,
): Promise<TillClockState> {
  if (action === "department") {
    const options =
      before.shiftStart &&
      tipDepartment !== undefined &&
      (await workingTipOptions(tx, session.personId, before.shiftStart.eventAt, at, tipDepartment));
    if (!options) throw new AppError("attendance.state_changed", {});
    return { ...before, ...options };
  }
  const clock = await readVenueClock(tx);
  const input = {
    nodeId: deps.cfg.nodeId,
    personId: session.personId,
    recordedByPersonId: session.personId,
    at: at.toISOString(),
    offsetMinutes: offsetMinutes(at.getTime(), clock.timeZone),
    origin: deviceOrigin(session.deviceId),
  };
  if (action === "in")
    await backend.clockIn(tx, {
      ...input,
      clock,
      ...(tipDepartment !== undefined ? { tipDepartment } : {}),
    });
  else if (action === "break-start") await backend.breakStart(tx, input);
  else if (action === "break-end") await backend.breakEnd(tx, input);
  else {
    if (before.state === "on_break") await backend.breakEnd(tx, input);
    await backend.clockOut(tx, input);
  }
  return clockResponse(
    tx,
    (await readTillClockState(tx, { personId: session.personId }, at)).state,
    at,
  );
}
