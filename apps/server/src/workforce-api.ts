import { optionalDeclineReason } from "./attendance-request.js";
// Loads the host registry for `management.request_invalid`, thrown by the screens below.
import "./errors.js";
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { and, eq, sql } from "drizzle-orm";
import { areaKey, listStaffingAreas, placeShift, readRotaRows } from "@waitron/staffing";
import { readHolidayFacts } from "@waitron/venue-service";
import { contractedWeekMinutes, earliest, latest } from "@waitron/workforce/contract-hours";
import { cutoverForBusinessDay, addDay, AppError, businessDayAt } from "@waitron/shared";
import { readVenueClock, withTransaction, type Database, type Transaction } from "@waitron/db";
import {
  authorizeManager,
  holds,
  persons,
  resolveManagementSession,
  type Permission,
} from "@waitron/identity";
import {
  WorkforceBackend,
  approvalCount,
  maySelfApproveAttendance,
  readAttendanceManagerQueue,
  readHoursTotals,
  readPaidBreakPolicy,
  decideSwap,
  listPendingSwaps,
  setAbsenceStatus,
  saveLeaveChange,
  listPendingAbsences,
  absences,
  readHoursHistory,
  contractParts,
  nightMinutes,
  plannedMinutes,
  readContractPay,
  readCountryWork,
  readSocialSecurity,
  rulesOn,
  weekCost,
  readWorkRules,
  readWeekRules,
  rosterVersions,
  validateRoster,
  type RosterBreach,
  type WorkRulesData,
} from "@waitron/workforce";
import { rosterWeeks, weekStartOf, type PlannedShift } from "@waitron/workforce/roster-validation";
import { createErrorBoundary } from "@waitron/server-kit";
import { readJsonBody } from "@waitron/server-kit";
import { requireManagementSession } from "@waitron/server-kit";
import { requireBodyUuid, requirePeriod, requireUuidParam } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { markAttendanceSourceChanged } from "./attendance-source-changes.js";

export interface WorkforceApiDeps {
  attendanceEnabled: boolean;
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
  "staffing_area.not_found": 400,
  "swap.not_found": 404,
  "swap.not_decidable": 409,
  "swap.started": 409,
  "swap.on_leave": 409,
  "swap.suspended": 409,
  "swap.shift_unavailable": 409,
  "absence.changed": 409,
  "absence.invalid": 400,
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

/** The breaches of the week `period` is in, and the rules they were found with: those of everybody
 * active, whom the Rota offers for a shift, and of anybody else with a shift in the weeks read. */
async function readRosterBreaches(
  tx: Transaction,
  period: string,
): Promise<{
  breaches: RosterBreach[];
  rules: WorkRulesData;
  around: PlannedShift[];
  today: string;
  clock: Awaited<ReturnType<typeof readVenueClock>>;
}> {
  const week = weekStartOf(period);
  const clock = await readVenueClock(tx);
  const shifts: PlannedShift[] = [];
  const around: PlannedShift[] = [];
  // A changed cutover can put a shift's business day outside its roster week.
  for (const monday of rosterWeeks(week)) {
    const roster = await backend.getRoster(tx, { period: monday });
    for (const {
      id: shiftId,
      announcedAt,
      personId,
      startsAt,
      endsAt,
      startsOffsetMinutes,
      endsOffsetMinutes,
    } of roster.shifts) {
      const shift = {
        announcedAt,
        shiftId,
        personId,
        startsAt,
        endsAt,
        startsOffsetMinutes,
        endsOffsetMinutes,
        businessDay: businessDayAt(clock, new Date(startsAt)),
      };
      shifts.push(shift);
      if (monday !== week) around.push(shift);
    }
  }
  const active = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.status, "active"));
  const personIds = [
    ...new Set([...active.map(({ id }) => id), ...shifts.map(({ personId }) => personId)]),
  ];
  const now = new Date();
  const data = await readWorkRules(tx, { personIds });
  const today = businessDayAt(clock, now);
  const year = week.slice(0, 4);
  const { byWeek } = await readRotaRows(
    tx,
    weekStartOf(latest(year + "-01-01", addDay(today, -1))),
    weekStartOf(year + "-12-31"),
  );
  const rules = await readWeekRules(tx, week, personIds, now, {
    data,
    selected: shifts.filter((s) => weekStartOf(s.businessDay) === week),
    shifts: [...byWeek.values()].flat().map(({ shiftId: id, ...shift }) => ({ ...shift, id })),
  });
  return {
    breaches: validateRoster(shifts, { data: rules, weeks: [week], clock, today }),
    rules,
    today,
    around,
    clock,
  };
}

async function readRosterCost(tx: Transaction, start: string, area: string | null) {
  if (area !== null && !(await listStaffingAreas(tx)).some((row) => areaKey(row.area) === area))
    throw new AppError("staffing_area.not_found", { area });
  const clock = await readVenueClock(tx);
  const { byWeek } = await readRotaRows(tx, start, start);
  const shifts = (byWeek.get(start) ?? []).map((row) =>
    placeShift(row, (day) => cutoverForBusinessDay(clock, day)),
  );
  const personIds = [...new Set(shifts.map((s) => s.personId))];
  const rules = await readWorkRules(tx, { personIds, includeLimits: false });
  const minutes = plannedMinutes(shifts, rules.breakRule);
  const period = { start, end: addDay(start, 7) };
  const last = addDay(start, 6);
  const holidays = await readHolidayFacts(tx, start, last);
  const publicHolidays = new Set(holidays.map((h) => h.date));
  for (const day of new Set(shifts.map((shift) => shift.businessDay))) {
    if (day >= start && day <= last) continue;
    if ((await readHolidayFacts(tx, day, day)).length) publicHolidays.add(day);
  }
  return weekCost({
    shifts: shifts.map((shift) => {
      const night = rulesOn(rules, shift.personId, shift.businessDay)?.figures?.night;
      return {
        ...shift,
        // The Rota shows overflow on the nearest day, but pay follows the actual business day.
        rotaDay: latest(start, earliest(last, shift.businessDay)),
        area: shift.area && areaKey(shift.area),
        plannedMinutes: minutes.get(shift.shiftId)!,
        nightMinutes: night?.extraBasisPoints ? nightMinutes(shift, night, clock) : 0,
      };
    }),
    contractMinutes: new Map(
      personIds.map((id) => [id, contractedWeekMinutes(contractParts(rules, id, period)) ?? 0]),
    ),
    rules,
    area,
    publicHolidays,
    country: await readCountryWork(tx),
    socialSecurityBasisPoints: await readSocialSecurity(tx),
    pay: await readContractPay(tx, { personIds }),
  });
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
      return c.json({
        version: snapshot.version,
        shifts: snapshot.shifts.map((shift) => ({ ...shift, announcedAt: undefined })),
      });
    }),
  );

  app.get("/management-api/roster/time-off", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const week = requirePeriod(c.req.query("week"), "week");
      const rows = await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
        const now = new Date();
        const today = businessDayAt(await readVenueClock(tx), now);
        const people = await readHoursTotals(tx, {
          month: today.slice(0, 7),
          now,
          policy: await readPaidBreakPolicy(tx),
        });
        const last = addDay(week, 6);
        return people.flatMap(({ personId, runs }) => {
          const run = runs.find(
            ({ startsOn, ending }) => startsOn <= last && (ending === null || ending >= week),
          );
          if (!run?.owed.totalMinutes) return [];
          const { totalMinutes, owed } = run.owed;
          return [{ personId, totalMinutes, owed }];
        });
      });
      return c.json(rows);
    }),
  );

  app.get("/management-api/roster/breaches", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const period = requirePeriod(c.req.query("period"), "period");
      const result = await gated(sessionId, SCHEDULE_PERMISSION, (tx) =>
        readRosterBreaches(tx, period),
      );
      return c.json(result);
    }),
  );

  app.get("/management-api/roster/cost", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const result = await withTransaction(deps.db, async (tx) => {
        const { authority } = await authorizeManager(tx, {
          managementSessionId,
          permission: SCHEDULE_PERMISSION,
        });
        if (!holds(authority, "staff_pay.manage"))
          throw new AppError("authorization.not_permitted", { permission: "staff_pay.manage" });
        return readRosterCost(
          tx,
          weekStartOf(requirePeriod(c.req.query("period"), "period")),
          c.req.query("area") ?? null,
        );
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
        await backend.publishRoster(tx, { versionId, publishedByPersonId: authorizedBy });
        for (const row of previous) await markAttendanceSourceChanged(tx, "rota", row.id);
        await markAttendanceSourceChanged(tx, "rota", versionId);
        return (await readRosterBreaches(tx, version.periodStart)).breaches;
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
      const rows = await gated(sessionId, SCHEDULE_PERMISSION, (tx) =>
        listPendingAbsences(tx, new Date()),
      );
      return c.json(rows);
    }),
  );

  app.get("/management-api/absences/:absenceId/change", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const absenceId = requireUuidParam(c.req.param("absenceId"), "AbsenceId");
      return c.json(
        await gated(sessionId, SCHEDULE_PERMISSION, async (tx) => {
          const [leave] = await tx
            .select({
              personId: absences.personId,
              displayName: persons.displayName,
              kind: absences.kind,
              startsOn: absences.startsOn,
              endsOn: absences.endsOn,
            })
            .from(absences)
            .innerJoin(persons, eq(persons.id, absences.personId))
            .where(and(eq(absences.id, absenceId), eq(absences.status, "approved")));
          if (!leave) throw new AppError("absence.not_found", { absenceId });
          const query = new URL(c.req.url).searchParams;
          if (!query.size) return leave;
          const lastDay =
            query.get("cancel") === "true" ? null : requirePeriod(query.get("lastDay"), "lastDay");
          if (
            query.size !== 1 ||
            (lastDay !== null && (lastDay < leave.startsOn || lastDay >= leave.endsOn))
          )
            throw new AppError("management.request_invalid", { field: "lastDay" });
          if (leave.kind !== "holiday") return leave;
          const now = new Date();
          const { holidayPreview } = await readHoursHistory(tx, {
            month: businessDayAt(await readVenueClock(tx), now).slice(0, 7),
            now,
            policy: await readPaidBreakPolicy(tx),
            personIds: [leave.personId],
            holidayChange: { absenceId, startsOn: leave.startsOn, endsOn: leave.endsOn, lastDay },
          });
          return { ...leave, preview: holidayPreview };
        }),
      );
    }),
  );

  app.post("/management-api/absences/:absenceId/change", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const absenceId = requireUuidParam(c.req.param("absenceId"), "AbsenceId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: SCHEDULE_PERMISSION,
        });
        await saveLeaveChange(tx, absenceId, {
          changedByPersonId: authorizedBy,
          changeId: requireBodyUuid(body.changeId, "changeId"),
          startsOn: requirePeriod(body.startsOn, "startsOn"),
          endsOn: requirePeriod(body.endsOn, "endsOn"),
          lastDay: body.lastDay === null ? null : requirePeriod(body.lastDay, "lastDay"),
        });
      });
      return c.body(null, 204);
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
}
