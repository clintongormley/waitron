import { readPaidBreakPolicy } from "@waitron/workforce";
import "./errors.js";
import { payrollDownload } from "./payroll-download.js";
import { readVenueLocale } from "./venue-locale.js";
import { renderWorkbook, workbookDownloadHeaders } from "./xlsx-workbook.js";
import { hoursTotals, hoursMonthClose } from "./hours-totals-api.js";
import { mountPersonTotals } from "./hours-totals-api-person.js";
import type { Context, Hono } from "hono";
import { readVenueClock, withTransaction, type Database, type Transaction } from "@waitron/db";
import { authorizeManager, holds, resolveManagementSession } from "@waitron/identity";
import { AppError, jobOrigin } from "@waitron/shared";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireBodyUuid,
  requireManagementSession,
} from "@waitron/server-kit";
import {
  approveAttendanceDays,
  executeAttendanceCommand,
  readAttendanceCommand,
  readAttendanceDay,
  readAttendanceManagerQueue,
  readAttendanceInbox,
  readPersonHours,
  readManagerHours,
  readNextMonthlyPayPeriod,
  readPayPeriodCloseGraceDays,
  readPayPeriodSettings,
  resolvePayPeriod,
  setPayPeriodCloseGraceDays,
} from "@waitron/workforce";
import {
  parseAttendanceCommand,
  parseAttendanceDayApprovals,
  parseAttendanceDayQuery,
} from "./attendance-request.js";
import type { Logger } from "./logger.js";
import type { ModuleTimeRecordExport } from "@waitron/module";
import { readAttendanceLookups } from "./attendance-lookups.js";
import { mountAttendanceExportApi } from "./attendance-export-api.js";
import { parseHoursQuery, parseOwnAttendanceCommand } from "./hours-request.js";
import { monthlyHoursCloseSchedule } from "./monthly-hours-close.js";
export interface ManagementAttendanceApiDeps {
  db: Database;
  cfg: { nodeId: string };
  now: () => Date;
  exporter?: ModuleTimeRecordExport;
}
const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "correction.not_permitted": 403,
    "attendance.not_permitted": 403,
    "attendance.state_changed": 409,
    "attendance.not_pending": 409,
    "correction.not_pending": 409,
    "attendance.already_open": 409,
    "attendance.no_open_entry": 409,
    "pay_period.invalid": 400,
  },
  "workforce.failed",
);
function noQuery(c: Context) {
  if (new URL(c.req.url).search)
    throw new AppError("management.request_invalid", { field: "query" });
}
function authorize(tx: Transaction, token: string, touch = true) {
  return authorizeManager(tx, {
    managementSessionId: token,
    permission: "workforce.correct",
    touch,
  });
}
export function mountManagementAttendanceApi(
  app: Hono,
  deps: ManagementAttendanceApiDeps,
  log: Logger,
): void {
  mountAttendanceExportApi(app, deps, log);
  mountPersonTotals(app, deps, log);
  app.get("/management-api/me/attendance/inbox", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await resolveManagementSession(tx, token);
          noQuery(c);
          return readAttendanceInbox(tx, viewer.personId);
        }),
      );
    }),
  );
  app.get("/management-api/me/attendance/hours", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await resolveManagementSession(tx, token);
          const scope = parseHoursQuery(new URL(c.req.url).searchParams, "own");
          const now = deps.now();
          const clock = await readVenueClock(tx);
          return readPersonHours(
            tx,
            { ...scope, personId: viewer.personId, clock, now },
            await readPaidBreakPolicy(tx),
          );
        }),
      );
    }),
  );
  app.get("/management-api/me/attendance/day", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await resolveManagementSession(tx, token);
          const scope = parseAttendanceDayQuery(new URL(c.req.url).searchParams, "worker");
          return readAttendanceDay(
            tx,
            { ...scope, personId: viewer.personId },
            await readPaidBreakPolicy(tx),
          );
        }),
      );
    }),
  );
  app.get("/management-api/me/attendance/commands/:commandId", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await resolveManagementSession(tx, token);
          noQuery(c);
          const commandId = requireBodyUuid(c.req.param("commandId"), "commandId").toLowerCase();
          return readAttendanceCommand(tx, { commandId, requestedByPersonId: viewer.personId });
        }),
      );
    }),
  );
  app.post("/management-api/me/attendance/commands", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      await withTransaction(deps.db, (tx) => resolveManagementSession(tx, token, { touch: false }));
      noQuery(c);
      const command = parseOwnAttendanceCommand(await readRawJsonBody<unknown>(c));
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await resolveManagementSession(tx, token);
          return executeAttendanceCommand(tx, {
            nodeId: deps.cfg.nodeId,
            requestedByPersonId: viewer.personId,
            authorizedByPersonId: viewer.personId,
            origin: jobOrigin("dashboard"),
            command,
            now: deps.now(),
          });
        }),
      );
    }),
  );
  app.get("/management-api/attendance/totals.xlsx", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      const query = new URL(c.req.url).searchParams;
      const locale = await readVenueLocale(deps.db);
      const { month, sheet } = await withTransaction(deps.db, (tx) =>
        payrollDownload(tx, token, query, deps.now(), locale),
      );
      return c.body(
        await renderWorkbook([sheet]),
        200,
        workbookDownloadHeaders(`payroll-${month}.xlsx`),
      );
    }),
  );
  app.get("/management-api/attendance/totals", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      const query = new URL(c.req.url).searchParams;
      return c.json(
        await withTransaction(deps.db, (tx) => hoursTotals(tx, token, query, deps.now())),
      );
    }),
  );
  app.get("/management-api/attendance/hours", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const { authority } = await authorize(tx, token);
          const scope = parseHoursQuery(new URL(c.req.url).searchParams, "manager");
          const now = deps.now();
          const clock = await readVenueClock(tx);
          const hours = await readManagerHours(
            tx,
            { ...scope, clock, now, canManageLeave: holds(authority, "schedule.manage") },
            await readPaidBreakPolicy(tx),
          );
          const settings = await readPayPeriodSettings(tx);
          if (settings.frequency !== "monthly") return hours;
          const period = resolvePayPeriod(settings, hours.period.start);
          if (period.start !== hours.period.start || period.end !== hours.period.end) return hours;
          return {
            ...hours,
            monthClose: await hoursMonthClose(
              tx,
              clock,
              period,
              hours.people[0]?.hours.closures ?? [],
              holds(authority, "system.manage"),
            ),
          };
        }),
      );
    }),
  );
  app.get("/management-api/attendance/month-close", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          await authorizeManager(tx, { managementSessionId, permission: "system.manage" });
          noQuery(c);
          if ((await readPayPeriodSettings(tx)).frequency !== "monthly") return null;
          const graceDays = await readPayPeriodCloseGraceDays(tx);
          const next = await readNextMonthlyPayPeriod(tx);
          if (!next) return { graceDays, holidayCoverageComplete: true };
          const { holidayCoverageComplete } = await monthlyHoursCloseSchedule(
            tx,
            await readVenueClock(tx),
            next.end,
            graceDays,
          );
          return { graceDays, holidayCoverageComplete };
        }),
      );
    }),
  );
  app.post("/management-api/attendance/month-close", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const auth = { managementSessionId, permission: "system.manage" } as const;
      await withTransaction(deps.db, (tx) => authorizeManager(tx, { ...auth, touch: false }));
      noQuery(c);
      const body = await readRawJsonBody<{ graceDays?: unknown } | null>(c);
      await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, auth);
        await setPayPeriodCloseGraceDays(tx, body?.graceDays, authorizedBy);
      });
      return c.body(null, 204);
    }),
  );
  app.get("/management-api/attendance/lookups", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await authorize(tx, token);
          noQuery(c);
          return readAttendanceLookups(tx, viewer.authorizedBy);
        }),
      );
    }),
  );
  app.get("/management-api/attendance/queue", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          await authorize(tx, token);
          noQuery(c);
          return readAttendanceManagerQueue(tx, {
            paidBreakPolicy: await readPaidBreakPolicy(tx),
          });
        }),
      );
    }),
  );
  app.post("/management-api/attendance/approve-days", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      await withTransaction(deps.db, (tx) => authorize(tx, token, false));
      noQuery(c);
      const days = parseAttendanceDayApprovals(await readRawJsonBody<unknown>(c));
      await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorize(tx, token);
        await approveAttendanceDays(tx, {
          days,
          actorPersonId: authorizedBy,
          nodeId: deps.cfg.nodeId,
          origin: jobOrigin("dashboard"),
          now: deps.now(),
        });
      });
      return c.body(null, 204);
    }),
  );
  app.get("/management-api/attendance/day", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          await authorize(tx, token);
          const scope = parseAttendanceDayQuery(new URL(c.req.url).searchParams, "manager");
          return readAttendanceDay(
            tx,
            { ...scope, personId: scope.personId!, manager: true },
            await readPaidBreakPolicy(tx),
          );
        }),
      );
    }),
  );
  app.get("/management-api/attendance/commands/:commandId", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await authorize(tx, token);
          noQuery(c);
          const commandId = requireBodyUuid(c.req.param("commandId"), "commandId").toLowerCase();
          return readAttendanceCommand(tx, { commandId, requestedByPersonId: viewer.authorizedBy });
        }),
      );
    }),
  );
  app.post("/management-api/attendance/commands", (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      // Authenticate before reading the body; recheck current authority in the human write.
      await withTransaction(deps.db, (tx) => authorize(tx, token, false));
      noQuery(c);
      const command = parseAttendanceCommand(await readRawJsonBody<unknown>(c), "manager");
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const viewer = await authorize(tx, token);
          return executeAttendanceCommand(tx, {
            nodeId: deps.cfg.nodeId,
            requestedByPersonId: viewer.authorizedBy,
            authorizedByPersonId: viewer.authorizedBy,
            origin: jobOrigin("dashboard"),
            command,
            now: deps.now(),
          });
        }),
      );
    }),
  );
}
