import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  setEquipmentNotNeeded,
  recordActivity,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
// The registry of `clock.check_expired`, which this file throws.
import "@waitron/fiscal";
import { authorizeManager } from "@waitron/identity";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireManagementSession,
} from "@waitron/server-kit";
import { AppError, diskFullIn, isReleaseVersion } from "@waitron/shared";
import {
  wallMovedAgainstSteady,
  type ClockSetRefusal,
  type clockCorrection,
} from "./clock-correction.js";
import { equipmentPresent, displayNameOf, type BoxHealth } from "./box-health.js";
import {
  upgradeSettingsEdit,
  type BoxHostClient,
  type UpgradeSettingsAnswer,
} from "./box-host-client.js";
import { clockChallenges } from "./clock-challenges.js";
import { clockUnusableAt } from "./clock-unusable.js";
import "./errors.js";
import type { FreedSpace } from "./free-space-now.js";
import type { Logger } from "./logger.js";
import { requestFromBox } from "./request-from-box.js";
import {
  confirmByPerson,
  PERSON_CONFIRMATION_EVENTS,
  type ChainHeads,
  type StartClockState,
} from "./start-clock-check.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";

export interface BoxHealthApiDeps {
  db: Database;
  readHealth: () => Promise<BoxHealth>;
  upgradeSettings?: Pick<
    BoxHostClient,
    "readUpgradeSettings" | "saveUpgradeSettings" | "setUpgradePermission"
  > & { nodeId: string; clear(): void };
  freeSpace: (personId: string) => Promise<FreedSpace>;
  /** Stops this server process; Docker starts it again. */
  restart: () => void;
  endSafeMode?: (turnOn: unknown) => Promise<void>;
  /** With a correction and a seat that records a step, mounts `POST /api/box/clock-challenge`,
   * `POST /api/box/clock-set` and `POST /api/box/clock-confirm`. */
  clockSet: {
    backend: FiscalBackend;
    clock: TrustedClock;
    /** Times each challenge; never stepped by a change of the wall clock. */
    steady: () => number;
    requestFromBox?: (c: Context) => boolean;
    devMode: boolean;
    correction?: Pick<ReturnType<typeof clockCorrection>, "inTurn" | "set" | "steps">;
    /** The start's clock check; without it no confirmation is admitted. */
    start?: {
      state: Pick<StartClockState, "status" | "confirm" | "heldConfirmation">;
      heads(tx: Transaction): Promise<ChainHeads>;
    };
  };
}

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "clock.check_expired": 400,
  "clock.set_refused": 409,
  "clock.set_failed": 502,
  "clock.unusable": 409,
  "management.request_invalid": 400,
  "alert.not_found": 404,
  "upgrade.settings_stale": 409,
  "upgrade.settings_busy": 409,
  "upgrade.settings_unavailable": 503,
  "upgrade.request_not_recorded": 500,
};

/** When a full disk refuses the transaction (its last-seen stamp or its change-log drain), the same
 * checks run again as reads only, so a full disk does not refuse a manager on the routes that call
 * this. */
export async function authorizeSystemManager(db: Database, c: Context): Promise<string> {
  return authorizeOnAnyDisk(db, c, "system.manage");
}

async function authorizeOnAnyDisk(
  db: Database,
  c: Context,
  permission: "system.manage" | "node.manage",
): Promise<string> {
  const sessionId = requireManagementSession(c);
  const check = (tx: Database | Transaction, touch: false | undefined) =>
    authorizeManager(tx, { managementSessionId: sessionId, permission, touch });
  try {
    return (await withTransaction(db, (tx) => check(tx, undefined))).authorizedBy;
  } catch (error) {
    if (!diskFullIn(error)) throw error;
    return (await check(db, false)).authorizedBy;
  }
}

/** Dates beyond this are not times `Date` can hold. */
const LATEST_DATE_MS = 8.64e15;

export function clockSetBody(body: unknown): { challengeId: string; deviceAt: number } {
  const fields =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as { challengeId?: unknown; deviceAt?: unknown })
      : {};
  const { challengeId, deviceAt } = fields;
  if (typeof challengeId !== "string" || challengeId === "")
    throw new AppError("management.request_invalid", { field: "challengeId" });
  if (
    typeof deviceAt !== "number" ||
    !Number.isSafeInteger(deviceAt) ||
    Math.abs(deviceAt) > LATEST_DATE_MS
  )
    throw new AppError("management.request_invalid", { field: "deviceAt" });
  return { challengeId, deviceAt };
}

/** `{ challengeId, asShown: true }`: confirm the box's time as it stands. */
function clockConfirmBody(body: unknown): { challengeId: string } {
  const fields =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as { challengeId?: unknown; asShown?: unknown })
      : {};
  const { challengeId, asShown } = fields;
  if (typeof challengeId !== "string" || challengeId === "")
    throw new AppError("management.request_invalid", { field: "challengeId" });
  if (asShown !== true) throw new AppError("management.request_invalid", { field: "asShown" });
  return { challengeId };
}

export async function requiredNameOf(tx: Transaction, personId: string): Promise<string> {
  const name = await displayNameOf(tx, personId);
  if (name === null) throw new Error(`no person ${personId}`);
  return name;
}

function upgradeSettingsResponse(c: Context, answer: UpgradeSettingsAnswer | undefined) {
  if (answer?.ok) return c.json(answer.settings, 200);
  switch (answer?.reason) {
    case "invalid":
      throw new AppError("management.request_invalid", { field: "settings" });
    case "stale":
      throw new AppError("upgrade.settings_stale", {});
    case "busy":
      throw new AppError("upgrade.settings_busy", {});
    default:
      throw new AppError("upgrade.settings_unavailable", {});
  }
}

export function mountBoxHealthApi(app: Hono, deps: BoxHealthApiDeps, log: Logger): void {
  const readRun = createErrorBoundary(STATUS, "box-health.failed");
  const freeRun = createErrorBoundary(STATUS, "box-free-space.failed");
  app.get("/api/box/health", (c) =>
    readRun(c, log, async () => {
      await authorizeSystemManager(deps.db, c);
      return c.json(await deps.readHealth(), 200);
    }),
  );
  app.post("/api/box/equipment", (c) =>
    readRun(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const { kind, notNeeded } = (await readRawJsonBody<Record<string, unknown>>(c)) ?? {};
      return withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId,
          permission: "system.manage",
        });
        if (kind !== "printers" && kind !== "readers")
          throw new AppError("management.request_invalid", { field: "kind" });
        if (typeof notNeeded !== "boolean")
          throw new AppError("management.request_invalid", { field: "notNeeded" });
        if (await equipmentPresent(tx, kind))
          return c.json(
            { error: { code: "management.request_invalid", params: { field: "kind" } } },
            409,
          );
        await setEquipmentNotNeeded(tx, kind, notNeeded, authorizedBy);
        return c.json({}, 200);
      });
    }),
  );
  app.post("/api/box/free-space", (c) =>
    freeRun(c, log, async () => {
      const personId = await authorizeSystemManager(deps.db, c);
      return c.json(await deps.freeSpace(personId), 200);
    }),
  );
  const restartRun = createErrorBoundary(STATUS, "box-restart.failed");
  const requestRestart = (c: Context, endSafeMode?: BoxHealthApiDeps["endSafeMode"]) =>
    restartRun(c, log, async () => {
      const outgoing = outgoingOf(c);
      if (outgoing === undefined) throw new Error("Missing response lifecycle");
      const personId = await authorizeOnAnyDisk(
        deps.db,
        c,
        endSafeMode ? "node.manage" : "system.manage",
      );
      if (endSafeMode) {
        const body = await readRawJsonBody<{ turnOn?: unknown }>(c);
        await endSafeMode(body?.turnOn);
      }
      log("info", "box.restart_requested", { personId });
      restartAfterResponse(outgoing, deps.restart, log);
      return c.json({}, 202);
    });
  app.post("/api/box/restart", (c) => requestRestart(c));
  const { endSafeMode } = deps;
  if (endSafeMode) app.post("/api/box/end-safe-mode", (c) => requestRestart(c, endSafeMode));
  const settingsRun = createErrorBoundary(STATUS, "upgrade-settings.failed");
  app.get("/api/box/upgrade-settings", (c) =>
    settingsRun(c, log, async () => {
      await authorizeSystemManager(deps.db, c);
      return upgradeSettingsResponse(c, await deps.upgradeSettings?.readUpgradeSettings?.());
    }),
  );
  app.post("/api/box/upgrade-settings", (c) =>
    settingsRun(c, log, async () => {
      await authorizeSystemManager(deps.db, c);
      const edit = upgradeSettingsEdit(await readRawJsonBody<unknown>(c));
      if (edit === null) throw new AppError("management.request_invalid", { field: "settings" });
      const answer = await deps.upgradeSettings?.saveUpgradeSettings?.(edit);
      if (answer?.ok) deps.upgradeSettings?.clear();
      return upgradeSettingsResponse(c, answer);
    }),
  );
  app.post("/api/box/upgrade-permission", (c) =>
    settingsRun(c, log, async () => {
      const personId = await authorizeSystemManager(deps.db, c);
      const { version, allow } = (await readRawJsonBody<Record<string, unknown>>(c)) ?? {};
      if (
        typeof version !== "string" ||
        !isReleaseVersion(version) ||
        version.includes("-") ||
        typeof allow !== "boolean"
      )
        throw new AppError("management.request_invalid", { field: "permission" });
      const host = deps.upgradeSettings;
      if (!host?.setUpgradePermission) throw new AppError("upgrade.settings_unavailable", {});
      // The host cannot roll back with SQLite. Record the request before granting permission,
      // but never let a failed activity write prevent or obscure a withdrawal.
      const record = (kind: "upgrade.allow_requested" | "upgrade.withdrawn") =>
        withTransaction(deps.db, (tx) =>
          recordActivity(tx, { kind, subjectId: host.nodeId, personId, data: { version } }),
        );
      if (allow) {
        try {
          await record("upgrade.allow_requested");
        } catch (error) {
          if (diskFullIn(error)) throw new AppError("storage.disk_full", {});
          throw new AppError("upgrade.request_not_recorded", {});
        }
      }
      const result = await host.setUpgradePermission(version, personId, allow);
      host.clear();
      if (result === "unavailable") throw new AppError("upgrade.settings_unavailable", {});
      if (!allow && result === "saved") {
        try {
          await record("upgrade.withdrawn");
        } catch {
          log("error", "upgrade.withdrawal_log_failed", { version, personId });
        }
      }
      return c.json({ result }, 200);
    }),
  );
  const clockSet = deps.clockSet;
  const correction = clockSet.correction;
  const backend = clockSet.backend;
  if (correction === undefined || backend.confirmClockStep === undefined) return;
  const challenges = clockChallenges({
    steady: clockSet.steady,
    wall: () => clockSet.clock.now().instant.getTime(),
  });
  // An administrator sets the box's clock against a clock that is not the box's.
  const refuseOnTheBox = (c: Context) => {
    if (!clockSet.devMode && (clockSet.requestFromBox ?? requestFromBox)(c))
      throw new AppError("clock.set_refused", { reason: "same_machine" });
  };
  const authorizeAdmin = (tx: Transaction, sessionId: string) =>
    authorizeManager(tx, { managementSessionId: sessionId, permission: "node.manage" });
  const challengeRun = createErrorBoundary(STATUS, "box-clock-challenge.failed");
  app.post("/api/box/clock-challenge", (c) =>
    challengeRun(c, log, async () => {
      refuseOnTheBox(c);
      const sessionId = requireManagementSession(c);
      await withTransaction(deps.db, (tx) => authorizeAdmin(tx, sessionId));
      const { challengeId, boxAt } = challenges.issue(sessionId);
      return c.json({ challengeId, boxAt: new Date(boxAt).toISOString() }, 200);
    }),
  );
  const setRun = createErrorBoundary(STATUS, "box-clock-set.failed");
  app.post("/api/box/clock-set", (c) =>
    setRun(c, log, async () => {
      refuseOnTheBox(c);
      const sessionId = requireManagementSession(c);
      const { authorizedBy, personName } = await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeAdmin(tx, sessionId);
        return { authorizedBy, personName: await requiredNameOf(tx, authorizedBy) };
      });
      const { challengeId, deviceAt } = clockSetBody(await readRawJsonBody<unknown>(c));
      const stepsSeen = correction.steps();
      const reading = clockSet.clock.now();
      const steadyMs = clockSet.steady();
      const challenge = challenges.take(sessionId, challengeId);
      if (challenge === null) throw new AppError("clock.check_expired", {});
      // The device read its clock at the round trip's midpoint, give or take half of it.
      const halfMs = challenge.elapsedMs / 2;
      const boxAtMs = reading.instant.getTime() - halfMs;
      const startWaits = clockSet.start?.state.status === "waiting";
      const answer = await correction.set({
        reason: startWaits ? "start" : "unusable",
        source: "admin",
        offsetMs: Math.round(deviceAt - boxAtMs),
        measuredAt: { wallMs: boxAtMs, monoMs: steadyMs - halfMs },
        stepsSeen,
        // What set the clock is the administrator's device alone, which travels as `admin`.
        witnesses: [],
        admin: {
          personId: authorizedBy,
          personName,
          reading: {
            boxAt: new Date(Math.round(boxAtMs)).toISOString(),
            witnessAt: new Date(deviceAt).toISOString(),
            uncertaintyMs: Math.ceil(halfMs),
          },
        },
        requester: { source: "admin", person: authorizedBy },
      });
      if (!answer.set) throw setRefusal(answer.reason);
      return c.json(
        {
          confirmationId: answer.confirmationId,
          stepMs: answer.stepMs,
          confirmedAt: answer.confirmedAt,
        },
        200,
      );
    }),
  );
  const confirmRun = createErrorBoundary(STATUS, "box-clock-confirm.failed");
  app.post("/api/box/clock-confirm", (c) =>
    confirmRun(c, log, async () => {
      refuseOnTheBox(c);
      const sessionId = requireManagementSession(c);
      const { authorizedBy } = await withTransaction(deps.db, (tx) =>
        authorizeAdmin(tx, sessionId),
      );
      const { challengeId } = clockConfirmBody(await readRawJsonBody<unknown>(c));
      const stepsSeen = correction.steps();
      const reading = clockSet.clock.now();
      const steadyMs = clockSet.steady();
      const challenge = challenges.take(sessionId, challengeId);
      if (challenge === null) throw new AppError("clock.check_expired", {});
      const refuse = (reason: "stale" | "stopped" | "not_stopped") =>
        new AppError("clock.set_refused", { reason });
      const start = clockSet.start;
      // It sets nothing, so it writes no row (plan A1420 D3). Taken around the whole transaction,
      // never inside it: a set in the turn waits for the write lock a transaction holds.
      const confirmed = await correction.inTurn(() =>
        withTransaction(deps.db, async (tx) => {
          const now = clockSet.clock.now();
          const nowReading = { wallMs: now.instant.getTime(), monoMs: clockSet.steady() };
          if (
            correction.steps() !== stepsSeen ||
            wallMovedAgainstSteady(
              { wallMs: reading.instant.getTime(), monoMs: steadyMs },
              nowReading,
            ) ||
            // What was confirmed is the time the challenge showed.
            wallMovedAgainstSteady(challenge.issuedAt, nowReading)
          )
            throw refuse("stale");
          if (clockUnusableAt(backend, now)) throw refuse("stopped");
          if (start === undefined || start.state.status !== "waiting") throw refuse("not_stopped");
          const heads = await start.heads(tx);
          const done = confirmByPerson(start.state, heads);
          return { now, heads, done };
        }),
      );
      log("info", PERSON_CONFIRMATION_EVENTS[confirmed.done], {
        source: "admin",
        person: authorizedBy,
        boxAt: confirmed.now.instant.toISOString(),
        heads: confirmed.heads,
      });
      return c.json(
        { confirmationId: null, stepMs: 0, confirmedAt: confirmed.now.instant.toISOString() },
        200,
      );
    }),
  );
}

function setRefusal(reason: ClockSetRefusal): Error {
  if (reason === "refused" || reason === "unverified")
    return new AppError("clock.set_failed", { reason });
  // Only a till's admission check answers these, and an administrator's set passes none.
  if (reason === "not_admitted" || reason === "not_start_up")
    return new Error(`an administrator's set was refused ${reason}`);
  return new AppError("clock.set_refused", { reason });
}
