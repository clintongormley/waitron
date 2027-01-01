import { DEMO_JOB_ROLE_NAMES } from "@waitron/provisioning";
import { afterEach, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readVenueClock, withTransaction } from "@waitron/db";
import { addDay, jobOrigin } from "@waitron/shared";
import { copyPreviousWeek, readRotaWeek } from "@waitron/staffing";
import {
  closePayPeriod,
  readHoursTotals,
  recordPayrollMonth,
  rulesOn,
  readContractPay,
  readAttendanceManagerQueue,
  validateRoster,
  readWorkRules,
  readChain,
  verifyChain,
} from "@waitron/workforce";
import { sql } from "drizzle-orm";
import { CASA_DELGADO_ES } from "./testing/data.js";
import { getCountryPack } from "@waitron/country-packs";
import { seedDemoRestaurant } from "./seed.js";
import { createDemoVenueProvisioner } from "./testing/provision-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60000,
});
afterEach(() => vi.useRealTimers());

const localeFor = (today: string) => (today === "2027-01-03" ? "es" : "en");
async function demo(today: string, country: "ES" | "GB" = "ES", dataSet = CASA_DELGADO_ES) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(today + "T12:00:00Z") });
  const venue = await createDemoVenueProvisioner(() => suite.db, {
    country,
    nifBase: country === "GB" ? 101000000 : 94000000,
    nifFormat: "calculated",
    invoiceLocale: country === "GB" ? "en-GB" : "es-ES",
  })();
  const identity = getCountryPack("ES")!.demo!;
  await seedDemoRestaurant(suite.db, {
    venue,
    locale: localeFor(today),
    salesDays: 0,
    departmentTradingNames: identity.departmentTradingNames,
    dataSet,
  });
  return venue;
}

for (const [today, start, draft] of [
  ["2026-12-31", "2026-10-01", "2027-01-04"],
  ["2027-03-17", "2027-01-01", "2027-03-22"],
  ["2027-08-01", "2027-06-01", "2027-08-02"],
  ["2027-01-03", "2026-11-01", "2027-01-04"],
  ["2027-03-15", "2027-01-01", "2027-03-22"],
  ["2027-12-30", "2027-10-01", "2028-01-03"],
] as const) {
  it(
    "seeds contracts, leave, published weeks and a draft on " + today,
    async () => {
      const venue = await demo(today);
      const { profiles, contracts } = await readWorkRules(suite.db);
      expect(profiles.map((p) => p.name).sort()).toEqual(
        localeFor(today) === "en"
          ? ["Floor", "Kitchen"]
          : CASA_DELGADO_ES.work!.profiles.map((p) => p.name.es).sort(),
      );
      expect(contracts).toHaveLength(4);
      const people = suite.db.all<{ id: string; email: string }>(sql`select id,email from persons`);
      const ids = CASA_DELGADO_ES.staff.map(
        ({ email }) => people.find((p) => p.email === email)!.id,
      );
      expect(
        ids.map((id) => contracts.find((c) => c.personId === id)?.terms[0]?.minutesPerWeek),
      ).toEqual([1800, 2400, 1800, 2400, undefined]);
      const published = await withTransaction(suite.db, (tx) =>
        readRotaWeek(tx, addDay(draft, -7)),
      );
      expect(published.shifts.filter((s) => s.businessDay === today)).toHaveLength(0);
      expect
        .soft(
          published.days
            .flatMap((d) => d.areas.flatMap((a) => a.match.slots))
            .filter((s) => s.status.kind === "unfilled"),
        )
        .toHaveLength(0);
      expect
        .soft(
          validateRoster(published.shifts, {
            data: await readWorkRules(suite.db),
            weeks: [addDay(draft, -7)],
            clock: await withTransaction(suite.db, readVenueClock),
          }),
        )
        .toEqual([]);
      if (today === "2027-03-15")
        expect(new Set(published.shifts.map((s) => s.businessDay)).size).toBe(6);
      if (today === "2027-01-03" || today === "2026-12-31") {
        expect(
          published.shifts.filter((s) => s.businessDay === "2027-01-01").map((s) => s.personId),
        ).toEqual([ids[4]]);
      }
      if (today === "2027-01-03") {
        const december = published.shifts.filter((s) => s.businessDay < "2027-01-01");
        expect(
          ids
            .slice(0, 4)
            .map((id) =>
              december
                .filter((s) => s.personId === id)
                .map((s) => (Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 60000),
            ),
        ).toEqual([
          [360, 360],
          [495, 495, 495, 495],
          [360, 360, 360],
          [495, 495, 495, 495],
        ]);
      }
      const pay = await readContractPay(suite.db);
      expect
        .soft(
          ids
            .slice(0, 4)
            .map((id) => pay.get(contracts.find((c) => c.personId === id)!.terms[0]!.id)),
        )
        .toMatchObject([
          { unit: "month", amountCents: 210000, paymentsPerYear: 12 },
          { unit: "hour", amountCents: 1100 },
          { unit: "hour", amountCents: 1200, extraHourCents: 1500 },
          { unit: "month", amountCents: 165000, paymentsPerYear: 14 },
        ]);
      const queue = await withTransaction(suite.db, (tx) => readAttendanceManagerQueue(tx));
      expect.soft(queue.finishedDays).toHaveLength(0);
      expect(contracts.every((c) => c.startDate === start)).toBe(true);
      expect(
        suite.db.all(
          sql`select person_id, status, julianday(ends_on)-julianday(starts_on)+1 days from absences where substr(starts_on,1,7)=${today.slice(0, 7)}`,
        ),
      ).toEqual([{ person_id: ids[2], status: "approved", days: 2 }]);
      expect(
        suite.db.all(sql`select period_start from roster_versions where status='draft'`),
      ).toEqual([{ period_start: draft }]);
      expect(
        suite.db.all(
          sql`select max(period_end) as last from roster_versions where status='published'`,
        ),
      ).toEqual([{ last: new Date(Date.parse(draft) - 86400000).toISOString().slice(0, 10) }]);
      const week = await withTransaction(suite.db, (tx) => readRotaWeek(tx, draft));
      const jobs = ["Manager on duty", "Waiter", "Waiter", "Kitchen", "Kitchen"] as const;
      for (const [index, job] of jobs.entries()) {
        const name = localeFor(today) === "es" ? DEMO_JOB_ROLE_NAMES[job].es : job;
        const role = week.staffRoles.find((r) => r.name === name)!;
        const assignments = week.shifts.filter((s) => s.personId === ids[index]);
        expect(new Set(assignments.map((s) => [s.area?.kind, s.staffRoleId].join("/")))).toEqual(
          new Set([(job === "Kitchen" ? "station" : "department") + "/" + role.id]),
        );
      }
      if (today === "2027-03-17") {
        const leaveWeek = await withTransaction(suite.db, (tx) => readRotaWeek(tx, "2027-03-01"));
        expect(
          leaveWeek.shifts.filter(
            (s) => s.personId === ids[2] && ["2027-03-02", "2027-03-03"].includes(s.businessDay),
          ),
        ).toHaveLength(0);
      }
      const data = await readWorkRules(suite.db);
      expect.soft(data.limits).toHaveLength(2);
      const warnings = validateRoster(week.shifts, {
        data,
        weeks: [draft],
        clock: await withTransaction(suite.db, readVenueClock),
      });
      expect(warnings).toHaveLength(3);
      expect(warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "limit",
            personId: ids[0],
            preference: true,
            limits: [expect.objectContaining({ kind: "prefers_not", weekdays: [0] })],
          }),
          expect.objectContaining({
            kind: "limit",
            personId: ids[2],
            preference: false,
            limits: [expect.objectContaining({ kind: "cannot", weekdays: [2] })],
          }),
          expect.objectContaining({
            kind: "exceeds_weekly_max",
            personId: ids[3],
            maxMinutes: 2400,
            plannedMinutes: 2760,
          }),
        ]),
      );
      expect(
        week.shifts.some((s) => s.personId === ids[0] && new Date(s.businessDay).getUTCDay() === 0),
      ).toBe(true);
      expect(
        week.shifts.some((s) => s.personId === ids[2] && new Date(s.businessDay).getUTCDay() === 2),
      ).toBe(true);
      const slots = week.days.flatMap((d) => d.areas.flatMap((a) => a.match.slots));
      expect(slots.filter((s) => s.status.kind === "unfilled")).toHaveLength(1);
      const chain = await readChain(suite.db, { nodeId: venue.nodeId });
      expect(chain.length).toBeGreaterThan(0);
      expect(verifyChain(chain)).toEqual({ ok: true });
      expect(chain.every((e) => e.eventAt < today)).toBe(true);
      expect(new Set(chain.map((e) => e.personId))).toEqual(new Set(ids));

      const end = today.slice(0, 7) + "-01";
      const previous = addDay(end, -1).slice(0, 7);
      const figures = ids.slice(0, 4).map((id) => rulesOn(data, id, start)?.figures);
      expect(figures.map((row) => row?.maxWeekMinutes)).toEqual([null, null, null, 2400]);
      expect
        .soft(figures.map((f) => f?.extraHours.kind))
        .toEqual(["either", "either", "paid", "time_off"]);
      expect.soft(figures[3]?.night.extraBasisPoints).toBe(2500);
      const totals = await withTransaction(suite.db, async (tx) => {
        const clock = await readVenueClock(tx);
        const middle = previous + "-01";
        for (const period of [
          { start, end: middle },
          { start: middle, end },
        ]) {
          await closePayPeriod(tx, {
            period,
            clock,
            nodeId: venue.nodeId,
            now: new Date().toISOString(),
            origin: jobOrigin("dashboard"),
            paidBreakPolicy: null,
            afterClose: recordPayrollMonth,
          });
        }
        return readHoursTotals(tx, { month: previous, now: new Date(), policy: null });
      });
      const staff = ids.map((id) => totals.find((p) => p.personId === id)!);
      expect
        .soft(staff.slice(0, 4).map((p) => p.runs[0]!.holidays.unknown))
        .toEqual([null, null, null, null]);
      if (today === "2027-01-03") {
        const next = addDay(draft, 7);
        const copied = await withTransaction(suite.db, (tx) => copyPreviousWeek(tx, next, ids[0]!));
        expect.soft(copied.leftOut).toEqual([]);
        const after = await withTransaction(suite.db, (tx) => readRotaWeek(tx, next));
        expect.soft(new Set(after.shifts.map((s) => s.personId))).toEqual(new Set(ids));
      }
      expect.soft(staff.map((p) => p.month.differenceMinutes)).toEqual([-360, 210, 240, 300, null]);
      expect.soft(staff[0]!.runs[0]!.owed.makeUp).toMatchObject([{ minutes: 360 }]);
      const javier = staff[1]!.runs[0]!.owed;
      if (today === "2026-12-31") {
        expect.soft(javier).toMatchObject({
          totalMinutes: 210,
          monthEnd: { month: "2026-12", differenceMinutes: -309, totalMinutes: -99 },
          question: null,
        });
      } else {
        expect.soft(javier.question).toMatchObject({ minutes: 210 });
      }
      expect.soft(staff[2]!.month.payrollMinutes).toBe(240);
      expect.soft(staff[3]!.runs[0]!.owed).toMatchObject({ totalMinutes: 300, question: null });
    },
    30000,
  );
}
it("borrowing a menu does not borrow its country's work data", async () => {
  const venue = await demo("2027-03-15", "GB");
  expect((await readWorkRules(suite.db)).contracts).toEqual([]);
  expect(await readChain(suite.db, { nodeId: venue.nodeId })).toEqual([]);
}, 30000);

it("a menu without work still creates the staff but no rota or clock entries", async () => {
  const dataSet = { ...CASA_DELGADO_ES };
  delete dataSet.work;
  const venue = await demo("2027-03-15", "ES", dataSet);
  expect(
    suite.db.all(sql`select id from persons where email like '%@demo.waitron.local'`),
  ).toHaveLength(5);
  expect((await readWorkRules(suite.db)).contracts).toEqual([]);
  expect(suite.db.all(sql`select id from roster_versions`)).toEqual([]);
  expect(await readChain(suite.db, { nodeId: venue.nodeId })).toEqual([]);
}, 30000);
