import { readVenueClock, withTransaction } from "@waitron/db";
import { authorizeManager, holds, persons, resolveManagementSession } from "@waitron/identity";
import {
  readRawJsonBody,
  requireBodyUuid,
  requireManagementSession,
  requirePeriod,
  requireUuidParam,
} from "@waitron/server-kit";
import { addDay, AppError, businessDayAt } from "@waitron/shared";
import {
  absences,
  balanceCorrections,
  employments,
  payrollAdditions,
  readPayPeriodClosures,
  readNextMonthlyPayPeriod,
  readCountryWork,
  hasToSettle,
  timeOffChoices,
  type PersonHoursTotals,
  type RunHolidays,
  readHoursTotals,
  readHoursHistory,
  readPaidBreakPolicy,
  resolvePayPeriod,
} from "@waitron/workforce";
import { and, eq, gt, inArray } from "drizzle-orm";
import type { Context, Hono } from "hono";
import type { Logger } from "./logger.js";
import { run } from "./management-api-errors.js";
import type { ManagementAttendanceApiDeps } from "./management-attendance-api.js";
import { readDailyTips, tipTotals } from "./tip-shares.js";

function canCorrectYear(h: RunHolidays, year: number) {
  return year >= h.year - 1 || h.unknown === year || h.earlier.some((row) => row.year === year);
}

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
          const canAdd = !own && holds(authority, "schedule.manage");
          const today = businessDayAt(clock, now);
          const bookings = canAdd
            ? await tx
                .select({
                  absenceId: absences.id,
                  startsOn: absences.startsOn,
                  endsOn: absences.endsOn,
                })
                .from(absences)
                .where(
                  and(
                    eq(absences.personId, personId),
                    eq(absences.kind, "holiday"),
                    eq(absences.status, "approved"),
                    gt(absences.endsOn, today),
                  ),
                )
                .orderBy(absences.startsOn)
            : undefined;
          const next = canAdd ? await readNextMonthlyPayPeriod(tx) : null;
          const months = await readHoursHistory(tx, {
            paidYearMonth: next?.start.slice(0, 7) ?? month,
            month,
            personIds: [personId],
            bookings,
            omitFutureRenewals: canAdd,
            includeRemovable: canAdd,
            includePayrollPrices: canAdd && holds(authority, "staff_pay.manage"),
            now,
            policy,
          });
          const [totals] = months.totals(month);
          const { end } = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, businessDay);
          const visible = totals!.runs.filter(
            (run) =>
              (run.startsOn <= today && (run.ending === null || run.ending >= today)) ||
              (run.startsOn < end && (run.ending === null || run.ending >= businessDay)) ||
              run.holidays.bookings?.length ||
              run.removable ||
              hasToSettle(run, today),
          );
          // A change to days taken before Waitron can replace a correction in the sum, never in the history.
          const entry = balanceCorrections;
          const history = await tx
            .select({
              employmentId: entry.employmentId,
              id: entry.id,
              createdAt: entry.createdAt,
              by: persons.displayName,
              reason: entry.reason,
              side: entry.side,
              holidayYear: entry.holidayYear,
              fromAmount: entry.fromAmount,
              toAmount: entry.toAmount,
            })
            .from(entry)
            .leftJoin(persons, eq(persons.id, entry.createdByPersonId))
            .where(
              inArray(
                entry.employmentId,
                visible.flatMap((run) => run.employmentIds),
              ),
            )
            .orderBy(entry.createdAt, entry.id);
          const saved = months.saved.get(month);
          const frozen = saved?.people.find((p) => p.personId === personId);
          const runs = visible.map(({ owed, ...run }) => ({
            employmentIds: run.employmentIds,
            correctionDays:
              canAdd && run.startsOn <= today
                ? Object.fromEntries(
                    Object.entries(run.holidayCorrectionDays).filter(([year]) =>
                      canCorrectYear(run.holidays, Number(year)),
                    ),
                  )
                : undefined,
            corrections: history.flatMap(({ employmentId, createdAt, ...row }) =>
              run.employmentIds.includes(employmentId)
                ? [{ ...row, on: businessDayAt(clock, new Date(createdAt)) }]
                : [],
            ),
            payrollFullTime: run.payrollFullTime,
            paidYear: run.paidYear,
            prices: run.prices,
            removable: run.removable,
            startsOn: run.startsOn,
            ending: run.ending,
            countFrom: run.countFrom,
            payrollChanges: run.payrollChanges,
            payrollHolidayDays: run.payrollHolidayDays,
            year:
              saved &&
              !frozen?.runs.some((r) =>
                r.employmentIds.some((id) => run.employmentIds.includes(id)),
              )
                ? null
                : run.year,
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
          if (next) {
            result.payroll = {
              month: next.start.slice(0, 7),
              payableDuringContract: (await readCountryWork(tx)).leave.payableDuringContract,
            };
          }
          if (!own && (!holds(authority, "report.view") || !holds(authority, "report.export")))
            return result;
          if (saved)
            return {
              ...result,
              tips: frozen?.tips ?? 0,
            };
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
  app.delete("/management-api/attendance/totals/:personId/payroll/:id", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const found = await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId,
          permission: "schedule.manage",
        });
        const personId = requireUuidParam(c.req.param("personId"), "personId");
        const id = requireUuidParam(c.req.param("id"), "id");
        const [row] = await tx
          .select({ month: payrollAdditions.month, removedAt: payrollAdditions.removedAt })
          .from(payrollAdditions)
          .innerJoin(employments, eq(employments.id, payrollAdditions.employmentId))
          .where(and(eq(payrollAdditions.id, id), eq(employments.personId, personId)));
        if (!row) return false;
        const period = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, row.month);
        if ((await readPayPeriodClosures(tx, { period })).length)
          throw new AppError("hours_owed.month_closed", {});
        if (!row.removedAt)
          await tx
            .update(payrollAdditions)
            .set({ removedAt: deps.now().toISOString(), removedByPersonId: authorizedBy })
            .where(eq(payrollAdditions.id, id));
        return true;
      });
      return found ? c.body(null, 204) : c.notFound();
    }),
  );
  const save = (c: Context, action: "keep" | "payroll" | "corrections") =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const body =
        (await readRawJsonBody<{
          employmentId?: unknown;
          months?: unknown;
          reason?: unknown;
          corrections?: {
            id?: unknown;
            side?: unknown;
            to?: unknown;
            holidayYear?: unknown;
            takeBy?: unknown;
          }[];
          id?: unknown;
          month?: unknown;
          workedMinutes?: unknown;
          holidayDays?: unknown;
          answersQuestion?: unknown;
          seen?: { totalMinutes?: unknown; holidaysLeft?: unknown };
        }>(c)) ?? {};
      await withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorizeManager(tx, {
          managementSessionId,
          permission: "schedule.manage",
        });
        const personId = requireUuidParam(c.req.param("personId")!, "personId");
        const employmentId = requireBodyUuid(body.employmentId, "employmentId");
        const now = deps.now();
        const today = businessDayAt(await readVenueClock(tx), now);
        const month = today.slice(0, 7);
        const [person] = await readHoursTotals(tx, {
          month,
          personIds: [personId],
          omitFutureRenewals: true,
          now,
          policy: await readPaidBreakPolicy(tx),
        });
        const contract = person!.runs.find((row) => row.employmentIds.includes(employmentId));
        if (!contract || contract.startsOn > today)
          throw new AppError("management.request_invalid", { field: "employmentId" });
        const { owed, holidays, ending } = contract;
        const checkSeen = () => {
          if (
            body.seen?.totalMinutes !== owed.totalMinutes ||
            body.seen.holidaysLeft !== holidays.left
          )
            throw new AppError("hours_owed.changed", {});
        };
        if (action === "corrections") {
          const reason = typeof body.reason === "string" ? body.reason.trim() : "";
          if (!reason) throw new AppError("management.request_invalid", { field: "reason" });
          const invalid = new AppError("management.request_invalid", { field: "corrections" });
          const rows = body.corrections;
          if (
            !Array.isArray(rows) ||
            !rows.length ||
            rows.length > Object.keys(contract.holidayCorrectionDays).length
          )
            throw invalid;
          const ids = rows.map((row) => requireBodyUuid(row?.id, "id"));
          if (new Set(ids).size !== ids.length) throw invalid;
          const saved = await tx
            .select({ employmentId: balanceCorrections.employmentId })
            .from(balanceCorrections)
            .where(inArray(balanceCorrections.id, ids));
          if (saved.length) {
            if (
              saved.length !== ids.length ||
              saved.some((row) => row.employmentId !== employmentId)
            )
              throw invalid;
            return;
          }
          checkSeen();
          const years = new Set<number>();
          for (const [index, { side, to, holidayYear, takeBy }] of rows.entries()) {
            if (typeof to !== "number" || !Number.isSafeInteger(to)) throw invalid;
            const common = {
              id: ids[index]!,
              employmentId,
              reason,
              createdByPersonId: authorizedBy,
              createdAt: now.toISOString(),
              toAmount: to,
            };
            if (side === "holidays") {
              if (
                typeof holidayYear !== "number" ||
                !canCorrectYear(holidays, holidayYear) ||
                (holidayYear < holidays.year && to < 0) ||
                years.has(holidayYear) ||
                takeBy != null
              )
                throw invalid;
              years.add(holidayYear);
              const fromAmount = contract.holidayCorrectionDays[holidayYear];
              if (fromAmount === undefined) throw invalid;
              if (to !== fromAmount || holidays.unknown === holidayYear)
                await tx
                  .insert(balanceCorrections)
                  .values({ ...common, side, fromAmount, holidayYear });
            } else {
              const hoursSide = owed.totalMinutes < 0 ? "make_up" : "time_off";
              if (
                rows.length !== 1 ||
                holidayYear != null ||
                to < 0 ||
                side !== hoursSide ||
                (side === "make_up" && ending && ending < today)
              )
                throw invalid;
              const fromAmount = Math.abs(owed.totalMinutes);
              const needsDate =
                side === "time_off" && (!ending || ending >= today) && to > fromAmount;
              if (!needsDate && takeBy != null) throw invalid;
              if (to !== fromAmount)
                await tx.insert(balanceCorrections).values({
                  ...common,
                  side: hoursSide,
                  fromAmount,
                  takeBy: needsDate ? requirePeriod(takeBy, "takeBy") : null,
                });
            }
          }
          return;
        }
        if (action === "payroll") {
          const id = requireBodyUuid(body.id, "id");
          const [saved] = await tx
            .select()
            .from(payrollAdditions)
            .where(eq(payrollAdditions.id, id));
          if (saved) {
            if (saved.employmentId !== employmentId)
              throw new AppError("management.request_invalid", { field: "id" });
            return;
          }
          if (contract.ending && contract.ending < contract.countFrom)
            throw new AppError("management.request_invalid", { field: "employmentId" });
          const next = await readNextMonthlyPayPeriod(tx);
          if (!next || next.start.slice(0, 7) !== body.month) {
            if (typeof body.month === "string") {
              const period = resolvePayPeriod(
                { frequency: "monthly", anchorDate: null },
                requirePeriod(body.month + "-01", "month"),
              );
              if ((await readPayPeriodClosures(tx, { period })).length)
                throw new AppError("hours_owed.month_closed", {});
            }
            throw new AppError("management.request_invalid", { field: "month" });
          }
          checkSeen();
          const { workedMinutes, holidayDays, answersQuestion } = body;
          if (
            typeof workedMinutes !== "number" ||
            !Number.isSafeInteger(workedMinutes) ||
            workedMinutes < 0 ||
            workedMinutes > owed.forPayroll.mostMinutes ||
            typeof answersQuestion !== "boolean" ||
            (answersQuestion && (!workedMinutes || !owed.question))
          )
            throw new AppError("management.request_invalid", { field: "workedMinutes" });
          if (
            typeof holidayDays !== "number" ||
            !Number.isSafeInteger(holidayDays) ||
            holidayDays < 0 ||
            !(holidayDays || workedMinutes) ||
            (holidayDays > 0 &&
              (holidayDays > holidays.left ||
                ((!ending || ending >= today) &&
                  !(await readCountryWork(tx)).leave.payableDuringContract)))
          )
            throw new AppError("management.request_invalid", { field: "holidayDays" });
          const common = {
            employmentId,
            month: next.start,
            createdByPersonId: authorizedBy,
            createdAt: now.toISOString(),
          };
          if (workedMinutes)
            await tx
              .insert(payrollAdditions)
              .values({ ...common, id, kind: "hours", minutes: workedMinutes, answersQuestion });
          if (holidayDays)
            await tx.insert(payrollAdditions).values({
              ...common,
              id: workedMinutes ? undefined : id,
              kind: "holidays",
              days: holidayDays,
              holidayYear: holidays.year,
            });
          return;
        }
        const waiting = contract.owed.question?.months;
        const months = body.months;
        if (!Array.isArray(months) || !months.length || new Set(months).size !== months.length)
          throw new AppError("management.request_invalid", { field: "months" });
        if (
          !waiting ||
          months.length !== waiting.length ||
          !waiting.every((value) => months.includes(value))
        ) {
          const saved = await tx
            .select({ month: timeOffChoices.month })
            .from(timeOffChoices)
            .where(eq(timeOffChoices.employmentId, employmentId));
          const kept = new Set(saved.map(({ month }) => month.slice(0, 7)));
          if (months.every((value) => kept.has(value))) return;
          throw new AppError("management.request_invalid", { field: "months" });
        }
        await tx.insert(timeOffChoices).values(
          waiting.map((value) => ({
            employmentId,
            month: value + "-01",
            createdByPersonId: authorizedBy,
            createdAt: now.toISOString(),
          })),
        );
      });
      return c.body(null, 204);
    });
  app.post("/management-api/attendance/totals/:personId/corrections", (c) =>
    save(c, "corrections"),
  );
  app.post("/management-api/attendance/totals/:personId/keep", (c) => save(c, "keep"));
  app.post("/management-api/attendance/totals/:personId/payroll", (c) => save(c, "payroll"));
}
