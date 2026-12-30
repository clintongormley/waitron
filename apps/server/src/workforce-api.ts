import { optionalDeclineReason } from "./attendance-request.js";
import type { ModuleTimeRecordExport } from "@waitron/module";
// Loads the host registry for `management.request_invalid`, thrown by the screens below.
import "./errors.js";
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import {
  authorizeManager,
  holds,
  resolveManagementSession,
  type Permission,
} from "@waitron/identity";
import {
  WorkforceBackend,
  approvalCount,
  maySelfApproveAttendance,
  readAttendanceManagerQueue,
  decideSwap,
  listPendingSwaps,
  setAbsenceStatus,
  listPendingAbsences,
  rosterVersions,
  validateRoster,
  type PlannedShift,
} from "@waitron/workforce";
import { resolveWorkTimeRuleset, WORK_TIME_RULES_NOT_FOUND } from "@waitron/workforce-es";
import { createErrorBoundary } from "@waitron/server-kit";
import { readJsonBody } from "@waitron/server-kit";
import { requireManagementSession } from "@waitron/server-kit";
import { requireBodyUuid, requirePeriod, requireUuidParam } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { markAttendanceSourceChanged } from "./attendance-source-changes.js";

export interface WorkforceApiDeps {
  attendanceEnabled: boolean;
  exporter?: ModuleTimeRecordExport;
  resolveRules?: typeof resolveWorkTimeRuleset;
  db: Database;
  // The chain a clock event or correction would be appended under. No handler below reads it yet:
  // it is plumbed ahead of a clock-in route.
  cfg: { nodeId: string };
}

const SCHEDULE_PERMISSION: Permission = "schedule.manage";

// ±14h — the wall-offset domain the `shifts_*_offset_ck` check constraints enforce
// (`packages/workforce/src/schema/shifts.ts`); an offset outside it is refused by that CHECK at the
// database, screened here to a 400 instead.
const MAX_OFFSET_MINUTES = 840;

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "shared.invalid_id": 400,
  "roster.not_found": 404,
  "roster.draft_exists": 409,
  "roster.not_draft": 409,
  "roster.already_published": 409,
  "roster.period_already_published": 409,
  "shift.not_found": 404,
  "shift.invalid": 400,
  [WORK_TIME_RULES_NOT_FOUND]: 409,
  "swap.not_found": 404,
  "swap.not_decidable": 409,
  "swap.started": 409,
  "swap.on_leave": 409,
  "swap.suspended": 409,
  "swap.shift_unavailable": 409,
  "absence.shifts_changed": 409,
  "absence.not_found": 404,
};

const run = createErrorBoundary(STATUS, "workforce.failed");
const backend = new WorkforceBackend();

/** Refuses an unparseable time with a 400 naming the field; the backend's `shift.invalid` names none. */
function requireTimestamp(v: unknown, field: string): string {
  if (typeof v !== "string" || Number.isNaN(Date.parse(v)))
    throw new AppError("management.request_invalid", { field });
  return v;
}
/** Screen a body offset as an integer inside the `±MAX_OFFSET_MINUTES` wall-offset domain. A bare
 * integer check admits an out-of-domain value, which then violates `shifts_*_offset_ck`; range-checked
 * here to a 400 `management.request_invalid` naming the field. */
function requireOffsetMinutes(v: unknown, field: string): number {
  if (
    typeof v !== "number" ||
    !Number.isInteger(v) ||
    v < -MAX_OFFSET_MINUTES ||
    v > MAX_OFFSET_MINUTES
  )
    throw new AppError("management.request_invalid", { field });
  return v;
}
/** Screen a body `decision` as exactly "approved" or "rejected" — any other value (a valid-looking
 * status like "requested"/"accepted" included) is a 400 `management.request_invalid` naming the field,
 * never a downstream enum 500. */
function requireDecision(v: unknown): "approved" | "rejected" {
  if (v !== "approved" && v !== "rejected")
    throw new AppError("management.request_invalid", { field: "decision" });
  return v;
}

export function mountWorkforceApi(app: Hono, deps: WorkforceApiDeps, log: Logger): void {
  const gated = <T>(
    sessionId: string,
    permission: Permission,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<T> =>
    withTransaction(deps.db, async (tx) => {
      await authorizeManager(tx, { managementSessionId: sessionId, permission });
      return fn(tx);
    });

  app.get("/management-api/roster", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const period = requirePeriod(c.req.query("period"), "period");
      const snapshot = await gated(sessionId, SCHEDULE_PERMISSION, (tx) =>
        backend.getRoster(tx, { period }),
      );
      return c.json(snapshot);
    }),
  );

  app.get("/management-api/roster/breaches", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const period = requirePeriod(c.req.query("period"), "period");
      const result = await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
        const ruleset = await (deps.resolveRules ?? resolveWorkTimeRuleset)(tx);
        const date = new Date(`${period}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
        const dayAt = (days: number) =>
          new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10);
        const start = dayAt(0),
          end = dayAt(7);
        const all: PlannedShift[] = [];
        for (const offset of [-7, 0, 7]) {
          const week = dayAt(offset);
          const roster = await backend.getRoster(tx, { period: week });
          for (const shift of roster.shifts)
            all.push({
              shiftId: shift.id,
              personId: shift.personId,
              startsAt: shift.startsAt,
              endsAt: shift.endsAt,
              startsOffsetMinutes: shift.startsOffsetMinutes,
              endsOffsetMinutes: shift.endsOffsetMinutes,
            });
        }
        const inWeek = new Set(
          all
            .filter((shift) => {
              const day = new Date(Date.parse(shift.startsAt) + shift.startsOffsetMinutes * 60_000)
                .toISOString()
                .slice(0, 10);
              return day >= start && day < end;
            })
            .map((shift) => shift.shiftId),
        );
        const breaches = validateRoster(all, ruleset).filter((breach) => {
          switch (breach.kind) {
            case "rest_too_short":
              return inWeek.has(breach.shiftId) || inWeek.has(breach.previousShiftId);
            case "split_segment_too_short":
            case "split_segment_too_long":
            case "split_gap_too_short":
            case "break_owed":
            case "night_work":
              return inWeek.has(breach.shiftId);
            case "exceeds_daily_max":
              return breach.workDate >= start && breach.workDate < end;
            case "exceeds_weekly_max":
            case "weekly_rest_insufficient":
              return breach.weekStart === start;
            case "overtime_cap_exceeded":
              return false;
          }
        });
        return { breaches, ruleset };
      });
      return c.json(result);
    }),
  );

  app.post("/management-api/roster", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<{ period?: unknown }>(c);
      const period = requirePeriod(body.period, "period");
      const versionId = await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
        const id = await backend.createRosterVersion(tx, { period });
        await markAttendanceSourceChanged(tx, "rota", id);
        return id;
      });
      return c.json({ versionId }, 201);
    }),
  );

  app.post("/management-api/roster/:versionId/shifts", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const versionId = requireUuidParam(c.req.param("versionId"), "RosterVersionId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const personId = requireBodyUuid(body.personId, "personId");
      const startsAt = requireTimestamp(body.startsAt, "startsAt");
      const endsAt = requireTimestamp(body.endsAt, "endsAt");
      const startsOffsetMinutes = requireOffsetMinutes(
        body.startsOffsetMinutes,
        "startsOffsetMinutes",
      );
      const endsOffsetMinutes = requireOffsetMinutes(body.endsOffsetMinutes, "endsOffsetMinutes");
      const shiftId = await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
        const id = await backend.addShift(tx, {
          versionId,
          personId,
          startsAt,
          startsOffsetMinutes,
          endsAt,
          endsOffsetMinutes,
        });
        await markAttendanceSourceChanged(tx, "shift", id);
        return id;
      });
      return c.json({ shiftId }, 201);
    }),
  );

  app.patch("/management-api/roster/shifts/:shiftId", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const shiftId = requireUuidParam(c.req.param("shiftId"), "ShiftId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const patch: import("@waitron/workforce").UpdateShiftInput = {
        shiftId,
      };
      if (body.personId !== undefined) patch.personId = requireBodyUuid(body.personId, "personId");
      if (body.startsAt !== undefined) patch.startsAt = requireTimestamp(body.startsAt, "startsAt");
      if (body.endsAt !== undefined) patch.endsAt = requireTimestamp(body.endsAt, "endsAt");
      if (body.startsOffsetMinutes !== undefined)
        patch.startsOffsetMinutes = requireOffsetMinutes(
          body.startsOffsetMinutes,
          "startsOffsetMinutes",
        );
      if (body.endsOffsetMinutes !== undefined)
        patch.endsOffsetMinutes = requireOffsetMinutes(body.endsOffsetMinutes, "endsOffsetMinutes");
      await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
        await markAttendanceSourceChanged(tx, "shift", shiftId);
        await backend.updateShift(tx, patch);
        await markAttendanceSourceChanged(tx, "shift", shiftId);
      });
      return c.body(null, 204);
    }),
  );

  app.delete("/management-api/roster/shifts/:shiftId", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const shiftId = requireUuidParam(c.req.param("shiftId"), "ShiftId");
      await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
        await markAttendanceSourceChanged(tx, "shift", shiftId);
        await backend.removeShift(tx, { shiftId });
        await markAttendanceSourceChanged(tx, "shift", shiftId);
      });
      return c.body(null, 204);
    }),
  );

  app.post("/management-api/roster/:versionId/publish", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const versionId = requireUuidParam(c.req.param("versionId"), "RosterVersionId");
      // Composed inline rather than via `gated`, because it needs authorizeManager's returned
      // `authorizedBy` for `publishedByPersonId`.
      const breaches = await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: SCHEDULE_PERMISSION,
        });
        const version = await backend.getRosterVersion(tx, {
          versionId,
        });
        const ruleset = await (deps.resolveRules ?? resolveWorkTimeRuleset)(tx).catch(
          (error: unknown) => {
            if (error instanceof AppError && error.code === WORK_TIME_RULES_NOT_FOUND)
              return undefined;
            throw error;
          },
        );
        const previous = await tx
          .select({ id: rosterVersions.id })
          .from(rosterVersions)
          .where(
            and(
              eq(rosterVersions.periodStart, version.periodStart),
              eq(rosterVersions.periodEnd, version.periodEnd),
              eq(rosterVersions.status, "published"),
            ),
          );
        for (const row of previous) await markAttendanceSourceChanged(tx, "rota", row.id);
        await markAttendanceSourceChanged(tx, "rota", versionId);
        const breaches = await backend.publishRoster(tx, {
          versionId,
          publishedByPersonId: authorizedBy,
          ruleset,
        });
        for (const row of previous) await markAttendanceSourceChanged(tx, "rota", row.id);
        await markAttendanceSourceChanged(tx, "rota", versionId);
        return breaches;
      });
      return c.json({ breaches });
    }),
  );

  // Compare versions only on the same snapshot reader. A clock-out closes a day,
  // so only commits change this list. Swap expiry still depends on the clock.
  let waiting:
    | {
        reader: Transaction;
        version: number;
        queue: Awaited<ReturnType<typeof readAttendanceManagerQueue>>;
      }
    | undefined;
  async function waitingHours(reader: Transaction) {
    const version = reader.all<{ data_version: number }>(sql`pragma data_version`)[0]!.data_version;
    if (waiting?.reader === reader && waiting.version === version) return waiting.queue;
    const queue = await readAttendanceManagerQueue(reader);
    waiting = { reader, version, queue };
    return queue;
  }

  app.get("/management-api/approvals/count", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      const count = await deps.db.withReadTransaction(async (tx) => {
        const { personId, authority } = await resolveManagementSession(tx, token, { touch: false });
        const schedule = holds(authority, SCHEDULE_PERMISSION);
        const hours = deps.attendanceEnabled && holds(authority, "workforce.correct");
        if (!schedule && !hours)
          throw new AppError("authorization.not_permitted", { permission: SCHEDULE_PERMISSION });
        let total = 0;
        if (schedule) {
          total += (await listPendingSwaps(tx)).filter((swap) => !swap.paused).length;
          total += (await listPendingAbsences(tx)).length;
        }
        if (hours) {
          const viewer = { personId, canSelfApprove: await maySelfApproveAttendance(tx, personId) };
          const queue = await waitingHours(tx);
          total += approvalCount(personId, { viewer }, queue);
        }
        return total;
      });
      return c.json({ count });
    }),
  );

  // The taxpayer's accepted swaps awaiting a manager decision (approvals screen).
  app.get("/management-api/swaps", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await gated(sessionId, SCHEDULE_PERMISSION, (tx) => listPendingSwaps(tx));
      return c.json(rows);
    }),
  );

  // Composed inline (not via `gated`) because it needs authorizeManager's returned `authorizedBy` for
  // `decidedByPersonId` — the same reason the publish route composes inline.
  app.post("/management-api/swaps/:swapId/decide", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const swapId = requireUuidParam(c.req.param("swapId"), "SwapId");
      const body = await readJsonBody<{ reason?: unknown; decision?: unknown }>(c);
      const decision = requireDecision(body.decision);
      await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: SCHEDULE_PERMISSION,
        });
        await decideSwap(tx, {
          swapId,
          decision,
          declineReason: optionalDeclineReason(body.reason),
          decidedByPersonId: authorizedBy,
        });
      });
      return c.body(null, 204);
    }),
  );

  // The taxpayer's requested absences awaiting a manager decision.
  app.get("/management-api/absences", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await gated(sessionId, SCHEDULE_PERMISSION, (tx) => listPendingAbsences(tx));
      return c.json(rows);
    }),
  );

  app.post("/management-api/absences/:absenceId/decide", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const absenceId = requireUuidParam(c.req.param("absenceId"), "AbsenceId");
      const body = await readJsonBody<{ reason?: unknown; decision?: unknown; preview?: unknown }>(
        c,
      );
      const decision = requireDecision(body.decision);
      await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: SCHEDULE_PERMISSION,
        });
        await setAbsenceStatus(tx, {
          absenceId,
          preview: body.preview,
          beforeRemoval: (id) => markAttendanceSourceChanged(tx, "shift", id),
          status: decision,
          declineReason: optionalDeclineReason(body.reason),
          decidedByPersonId: authorizedBy,
        });
      });
      return c.body(null, 204);
    }),
  );

  // The venue's planned-vs-actual comparison over a half-open [from, to) local window.
  app.get("/management-api/planned-vs-actual", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const from = requirePeriod(c.req.query("from"), "from");
      const to = requirePeriod(c.req.query("to"), "to");
      const rows = await gated(sessionId, SCHEDULE_PERMISSION, async (tx) =>
        backend.getPlannedVsActual(
          tx,
          { period: { start: from, end: to } },
          (await deps.exporter?.paidBreakPolicy?.(tx)) ?? null,
        ),
      );
      return c.json(rows);
    }),
  );
}

export { WORK_TIME_RULES_NOT_FOUND };
