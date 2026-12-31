import { readVenueClock, withTransaction } from "@waitron/db";
import { holds, persons, resolveManagementSession } from "@waitron/identity";
import { requireManagementSession, requirePeriod, requireUuidParam } from "@waitron/server-kit";
import { addDay, AppError, businessDayAt } from "@waitron/shared";
import {
  hasToSettle,
  type PersonHoursTotals,
  readHoursTotals,
  readPaidBreakPolicy,
  resolvePayPeriod,
} from "@waitron/workforce";
import { eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import type { Logger } from "./logger.js";
import { run } from "./management-api-errors.js";
import type { ManagementAttendanceApiDeps } from "./management-attendance-api.js";
import { readDailyTips, tipTotals } from "./tip-shares.js";

export function mountPersonTotals(app: Hono, deps: ManagementAttendanceApiDeps, log: Logger) {
  const read = (c: Context, own: boolean) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const { personId: viewer, authority } = await resolveManagementSession(tx, token);
          if (
            !own &&
            !holds(authority, "workforce.correct") &&
            !holds(authority, "schedule.manage")
          )
            throw new AppError("authorization.not_permitted", { permission: "workforce.correct" });
          const personId = own ? viewer : requireUuidParam(c.req.param("personId")!, "personId");
          const query = new URL(c.req.url).searchParams;
          const month = query.get("month");
          if (query.size !== 1 || !month)
            throw new AppError("management.request_invalid", { field: "query" });
          const businessDay = requirePeriod(month + "-01", "month");
          const [person] = await tx
            .select({ displayName: persons.displayName, status: persons.status })
            .from(persons)
            .where(eq(persons.id, personId));
          if (!person) throw new AppError("person.not_found", { personId });
          const policy = await readPaidBreakPolicy(tx);
          const clock = await readVenueClock(tx);
          const now = deps.now();
          const [totals] = await readHoursTotals(tx, {
            month,
            personIds: [personId],
            now,
            policy,
          });
          const today = businessDayAt(clock, now);
          const { end } = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, businessDay);
          const visible = totals!.runs.filter(
            (run) =>
              (run.startsOn <= today && (run.ending === null || run.ending >= today)) ||
              (run.startsOn < end && (run.ending === null || run.ending >= businessDay)) ||
              hasToSettle(run, today),
          );
          const runs = visible.map(({ owed, ...run }) => ({
            employmentIds: run.employmentIds,
            startsOn: run.startsOn,
            ending: run.ending,
            countFrom: run.countFrom,
            payrollHolidayDays: run.payrollHolidayDays,
            year: run.year,
            holidays: run.holidays,
            owed: {
              totalMinutes: owed.totalMinutes,
              owed: owed.owed,
              makeUp: owed.makeUp,
              lines: owed.lines,
              monthEnd: owed.monthEnd,
              question: owed.question,
              forPayroll: owed.forPayroll,
            },
          }));
          const result: PersonHoursTotals = {
            displayName: person.displayName,
            canOpenContract:
              !own && person.status !== "suspended" && holds(authority, "schedule.manage"),
            ...totals!,
            today,
            runs,
          };
          if (!own && (!holds(authority, "report.view") || !holds(authority, "report.export")))
            return result;
          const daily = await readDailyTips(tx, { ...clock, businessDay }, policy, addDay(end, -1));
          const tips = tipTotals(daily)
            .filter((row) => row.personId === personId)
            .reduce((sum, row) => sum + row.cents, 0);
          return { ...result, tips };
        }),
      );
    });
  app.get("/management-api/me/attendance/totals", (c) => read(c, true));
  app.get("/management-api/attendance/totals/:personId", (c) => read(c, false));
}
