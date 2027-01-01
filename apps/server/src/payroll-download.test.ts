import { payrollDetails } from "./hours-totals-api.js";
import { payrollWords } from "./i18n/payroll.js";
import { tipSheetWords } from "./i18n/accountant-export-tips.js";
import { unzipSync } from "fflate";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { persons, startManagementSession } from "@waitron/identity";
import { mountReportApi } from "./report-api.js";
import { Hono } from "hono";
import * as shares from "./tip-shares.js";
import { beforeEach, expect, it, vi, onTestFinished } from "vitest";
import { eq } from "drizzle-orm";
import { activityLog, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { jobOrigin } from "@waitron/shared";
import {
  beforeWaitron,
  closePayPeriod,
  recordPayrollMonth,
  timeEntries,
  ruleProfiles,
  ruleProfileVersions,
  readCountryWork,
  employments,
  employmentTerms,
  payrollAdditions,
  WorkforceBackend,
} from "@waitron/workforce";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";
import { createClockVenue, type ClockVenue } from "./testing/clock-venue.js";
import { sessionHolding } from "./testing/session-holding.js";
import { sheetNamed, worksheetRows, worksheetText } from "./testing/xlsx-rows.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const backend = new WorkforceBackend();
let venue: ClockVenue, app: Hono, now: Date;
beforeEach(async () => {
  now = new Date("2026-12-30T12:00:00Z");
  venue = await createClockVenue(suite.db, () => now);
  app = new Hono();
  mountManagementAttendanceApi(app, { db: suite.db, cfg: venue.cfg, now: () => now }, () => {});
});

function download(cookie: string, month = "2026-12") {
  return app.request("/management-api/attendance/totals.xlsx?month=" + month, {
    headers: { cookie },
  });
}
async function shift(personId: string, day: string, end: string) {
  const common = { ...venue.cfg, personId, origin: jobOrigin("dashboard"), offsetMinutes: 60 };
  await withTransaction(suite.db, async (tx) => {
    await backend.clockIn(tx, { ...common, at: day + "T08:00:00Z" });
    await backend.clockOut(tx, { ...common, at: day + "T" + end + ":00Z" });
  });
}

it("exports 12 h 20 as decimal hours without tips and records the requester and month", async () => {
  await shift(venue.personId, "2026-12-09", "20:20");
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const response = await download(manager.cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-disposition")).toContain("2026-12.xlsx");
  const xml = worksheetText(new Uint8Array(await response.arrayBuffer()));
  expect(xml).toContain('<c r="B3" t="n" s="1"><v>12.33</v>');
  const rows = worksheetRows(xml);
  expect(rows[1]).toHaveLength(15);
  expect(rows[2]).toHaveLength(15);
  expect(rows[2]!.slice(0, 4)).toEqual(["Anna", "12.33", "", ""]);
  expect(
    await suite.db
      .select()
      .from(activityLog)
      .where(eq(activityLog.kind, "payroll_export.downloaded")),
  ).toMatchObject([
    { personId: manager.personId, subjectKind: "report", data: { month: "2026-12" } },
  ]);
});

it.each(["supervisor", "manager"] as const)(
  "exports only the payroll columns a %s may download",
  async (role) => {
    await shift(venue.personId, "2026-12-09", "16:00");
    const session = await withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, { displayName: role, role });
      return startManagementSession(tx, { method: "password", personId: person!.id });
    });
    const response = await download(MANAGEMENT_COOKIE + "=" + session.token);
    expect(response.status).toBe(200);
    const rows = worksheetRows(worksheetText(new Uint8Array(await response.arrayBuffer())));
    expect(rows[2]!.slice(0, 2)).toEqual(["Anna", "8.00"]);
    expect(rows[1]!.slice(15)).toEqual(role === "manager" ? [tipSheetWords.es.amount] : []);
    expect(rows[2]!.slice(15)).toEqual(role === "manager" ? ["0.00"] : []);
  },
);

it("refuses a reports-only session and rejects multiple months", async () => {
  const reports = await sessionHolding(suite.db, ["report.view", "report.export"]);
  expect((await download(reports.cookie)).status).toBe(403);
  const manager = await sessionHolding(suite.db, ["workforce.correct"]);
  expect((await download(manager.cookie, "2027-01")).status).toBe(400);
  expect((await download(manager.cookie, "2026-12&month=2026-11")).status).toBe(400);
});

it("keeps a leaver's hours and holiday days separate from a new contract without counting work or tips twice", async () => {
  const { personId } = venue;
  const [first, next] = await suite.db
    .insert(employments)
    .values([
      { personId, startDate: "2026-12-01", endDate: "2026-12-10" },
      { personId, startDate: "2026-12-20" },
    ])
    .returning();
  const { profileStart } = await readCountryWork(suite.db);
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Time off", nameFolded: "time off" })
    .returning();
  await suite.db
    .insert(ruleProfileVersions)
    .values({ profileId: profile!.id, startsOn: "2026-12-01", figures: profileStart });
  await suite.db.insert(employmentTerms).values([
    {
      employmentId: first!.id,
      profileId: profile!.id,
      payUnit: "hour",
      payAmount: 1739,
      startsOn: "2026-12-01",
      fullTime: false,
      minutesPerWeek: 1680,
    },
    { employmentId: next!.id, startsOn: "2026-12-20", fullTime: true, minutesPerWeek: 2400 },
  ]);
  await shift(personId, "2026-12-10", "16:00");
  const entry = {
    employmentId: first!.id,
    month: "2026-12-01",
    createdAt: "2026-12-11T12:00:00.000Z",
  };
  await suite.db.insert(payrollAdditions).values([
    { ...entry, kind: "hours", minutes: 150 },
    { ...entry, kind: "holidays", days: 3, holidayYear: 2026 },
  ]);
  const [admin] = await suite.db
    .select()
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: admin!.id }),
  );
  const cookie = MANAGEMENT_COOKIE + "=" + session.token;
  for (const date of ["2026-12-30", "2027-01-04", "2027-01-06"]) {
    if (date === "2027-01-06") await closeMonth("2026-12-01", "2027-01-01", "2027-01-05");
    now = new Date(date + "T12:00:00Z");
    const response = await download(cookie);
    expect(response.status).toBe(200);
    const xml = worksheetText(new Uint8Array(await response.arrayBuffer()));
    const rows = worksheetRows(xml);
    expect(xml).toContain('<c r="J4" t="n" s="0">');
    expect(rows).toHaveLength(4);
    expect(rows.flat().join(" ")).not.toMatch(/€|17[.,]39|1739/);
    expect(rows[1]).toHaveLength(16);
    const w = payrollWords.es;
    if (date === "2026-12-30")
      expect(rows[1]).toEqual([
        w.name,
        w.worked,
        w.contract,
        w.forecast,
        w.year,
        w.part,
        w.full,
        w.changes + " · " + w.part,
        w.changes + " · " + w.full,
        w.days,
        w.owed + " · 30 dic 2026",
        w.makeUp + " · 30 dic 2026",
        w.left + " · 30 dic 2026",
        w.night,
        w.public,
        tipSheetWords.es.amount,
      ]);
    const title = rows[0]![0]!;
    expect(title).toContain("2026");
    if (date === "2027-01-06") expect(title).not.toContain("2027");
    else expect(title).toContain(date.endsWith("30") ? "30" : "2027");
    expect(rows[2]![1]).toBe("8.00");
    expect(rows[2]![15]).toBe("0.00");
    expect(rows[3]!.slice(0, 4)).toEqual(["Anna · " + w.ended + " 10 dic 2026", "", "", ""]);
    expect(rows[3]!.slice(5, 10)).toEqual(["2.50", "0.00", "0.00", "0.00", "3"]);
    expect(rows[3]![15]).toBeFalsy();
  }
});

it("names the unknown holiday year beside the current allowance in the accountant's payroll sheet", async () => {
  now = new Date("2027-01-20T12:00:00Z");
  const [job] = await suite.db
    .insert(employments)
    .values({ personId: venue.personId, startDate: "2026-01-01" })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: job!.id,
    startsOn: "2026-01-01",
    fullTime: true,
    minutesPerWeek: 2400,
  });
  await suite.db.insert(beforeWaitron).values({
    employmentId: job!.id,
    countFrom: "2026-11-01",
    createdAt: "2026-11-01T10:00:00.000Z",
  });
  mountReportApi(
    app,
    { db: suite.db, cfg: venue.cfg, venueLocale: "en-GB", workforceEnabled: true, now: () => now },
    () => {},
  );
  const { cookie } = await sessionHolding(suite.db, ["report.export", "schedule.manage"]);
  const response = await app.request(
    "/management-api/reports/accountant-export?from=2027-01-01&to=2027-01-20",
    { method: "POST", headers: { cookie } },
  );
  const sheet = sheetNamed(unzipSync(new Uint8Array(await response.arrayBuffer())), "Payroll");
  const rows = worksheetRows(sheet!);
  expect(rows[0]![14]).toBe("Holidays left");
  expect(rows[1]![14]).toBe("30 · Days left of 2026 not known");
});

it("includes each month touched by the accountant range only for a Totals reader", async () => {
  mountReportApi(
    app,
    { db: suite.db, cfg: venue.cfg, venueLocale: "en-GB", workforceEnabled: true, now: () => now },
    () => {},
  );
  await suite.db.insert(employments).values({ personId: venue.personId, startDate: "2026-10-01" });
  await shift(venue.personId, "2026-12-09", "16:00");
  async function accountant(permissions: string[]) {
    const { cookie } = await sessionHolding(suite.db, ["report.export", ...permissions]);
    const response = await app.request(
      "/management-api/reports/accountant-export?from=2016-10-31&to=2027-02-01",
      { method: "POST", headers: { cookie } },
    );
    expect(response.status).toBe(200);
    return sheetNamed(unzipSync(new Uint8Array(await response.arrayBuffer())), "Payroll");
  }
  expect(await accountant([])).toBeUndefined();
  const sheet = await accountant(["schedule.manage"]);
  expect(sheet).toBeDefined();
  const rows = worksheetRows(sheet!);
  expect(rows[0]).toHaveLength(17);
  expect(rows[0]!.slice(11, 15)).toEqual([
    "Balances on",
    "Time off owed",
    "Hours to make up",
    "Holidays left",
  ]);
  expect(rows[0]![4]).toBe("Difference at month end, with the rota");
  expect(rows[1]!.slice(2, 5)).toEqual(["0.00", "", ""]);
  expect(rows[3]![2]).toBe("8.00");
  expect(rows[3]!.slice(11, 14)).toEqual(["30 Dec 2026", "", ""]);
  expect(rows.slice(1).map((row) => row.slice(0, 2))).toEqual([
    ["October 2026, still open on 30 Dec 2026", "Anna"],
    ["November 2026, still open on 30 Dec 2026", "Anna"],
    ["December 2026, still open on 30 Dec 2026", "Anna"],
  ]);
});

async function closeMonth(start: string, end: string, day: string) {
  await withTransaction(suite.db, (tx) =>
    closePayPeriod(tx, {
      nodeId: venue.cfg.nodeId,
      origin: jobOrigin("dashboard"),
      paidBreakPolicy: null,
      period: { start, end },
      clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      now: day + "T09:00:00.000Z",
      afterClose: recordPayrollMonth,
      payrollDetails,
    }),
  );
}

it("shows a short November as positive hours to make up beside empty time off", async () => {
  const { personId } = venue;
  const [contract] = await suite.db
    .insert(employments)
    .values({ personId, startDate: "2026-11-30" })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: contract!.id,
    startsOn: "2026-11-30",
    fullTime: true,
    minutesPerWeek: 3360,
  });
  await shift(personId, "2026-11-30", "10:00");
  const [other] = await seedPersons(suite.db, { displayName: "Ben" });
  const [second] = await suite.db
    .insert(employments)
    .values({ personId: other!.id, startDate: "2026-12-01" })
    .returning();
  await suite.db.insert(beforeWaitron).values({
    employmentId: second!.id,
    countFrom: "2026-12-01",
    owedMinutes: 150,
    owedBy: "2027-01-31",
    createdAt: "2026-12-02T10:00:00.000Z",
  });
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  const response = await download(cookie);
  const rows = worksheetRows(worksheetText(new Uint8Array(await response.arrayBuffer())));
  expect(rows[2]!.slice(10, 12)).toEqual(["", "6.00"]);
  expect(rows[3]!.slice(10, 12)).toEqual(["2.50", ""]);
});

async function closeNovember() {
  const { personId } = venue;
  const [contract] = await suite.db
    .insert(employments)
    .values({ personId, startDate: "2026-11-30" })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: contract!.id,
    startsOn: "2026-11-30",
    fullTime: false,
    minutesPerWeek: 1680,
  });
  await shift(personId, "2026-11-30", "16:00");
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
}

async function approveLaterExit(time: string) {
  const { personId, cfg } = venue;
  const [owner] = await suite.db
    .select()
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  await withTransaction(suite.db, async (tx) => {
    const [out] = await tx.select().from(timeEntries).where(eq(timeEntries.entryKind, "out"));
    const correctionId = await backend.requestCorrection(tx, {
      nodeId: cfg.nodeId,
      origin: jobOrigin("dashboard"),
      correctsEntryId: out!.id,
      actorPersonId: personId,
      at: "2026-11-30T" + time + ":00.000Z",
      offsetMinutes: 60,
      reason: "Left later",
    });
    await backend.approveCorrection(tx, {
      nodeId: cfg.nodeId,
      correctionId,
      approverPersonId: owner!.id,
    });
  });
}

it("keeps the closed hours in both payroll downloads after a later clock-out", async () => {
  mountReportApi(
    app,
    { db: suite.db, cfg: venue.cfg, venueLocale: "en-GB", workforceEnabled: true, now: () => now },
    () => {},
  );
  await closeNovember();
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage", "report.export"]);
  async function files() {
    const monthly = await download(cookie, "2026-11");
    const report = await app.request(
      "/management-api/reports/accountant-export?from=2026-11-01&to=2026-11-30",
      { method: "POST", headers: { cookie } },
    );
    expect(monthly.status).toBe(200);
    expect(report.status).toBe(200);
    return [
      worksheetRows(worksheetText(new Uint8Array(await monthly.arrayBuffer())))[2]!,
      worksheetRows(
        sheetNamed(unzipSync(new Uint8Array(await report.arrayBuffer())), "Payroll")!,
      )[1]!.slice(1),
    ];
  }
  const before = await files();
  for (const row of before) expect(row.slice(1, 4)).toEqual(["8.00", "4.00", "4.00"]);
  await approveLaterExit("17:00");
  expect(await files()).toEqual(before);
});

it("identifies the month behind the extra hour on the next payroll in Totals and the person's window", async () => {
  await closeNovember();
  await approveLaterExit("17:00");
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  const file = await download(cookie);
  expect(worksheetRows(worksheetText(new Uint8Array(await file.arrayBuffer())))[2]![7]).toBe(
    "1.00",
  );
  async function totals(suffix: string) {
    const response = await app.request(
      "/management-api/attendance/totals" + suffix + "?month=2026-12",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    return response.json();
  }
  const list = await totals("");
  const person = await totals("/" + venue.personId);
  const changes = [{ month: "2026-11", minutes: 60, partTime: true }];
  expect.soft(list.people[0].payrollChanges).toEqual(changes);
  expect(person.runs[0].payrollChanges).toEqual(changes);
});

it("keeps the closed year and extra hours beside a new contract's live balances", async () => {
  await closeNovember();
  const { personId } = venue;
  await suite.db
    .update(employments)
    .set({ endDate: "2026-12-10" })
    .where(eq(employments.personId, personId));
  const [next] = await suite.db
    .insert(employments)
    .values({ personId, startDate: "2026-12-20" })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: next!.id,
    startsOn: "2026-12-20",
    fullTime: false,
    minutesPerWeek: 1680,
  });
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  const response = await app.request("/management-api/attendance/totals?month=2026-11", {
    headers: { cookie },
  });
  expect(await response.json()).toMatchObject({
    people: [{ personId, balance: { yearMinutes: 240, payrollExtraMinutes: 240 } }],
  });
});

it("keeps the paid part-time hours in November and puts the correction on December alone", async () => {
  await closeNovember();
  await approveLaterExit("16:30");
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  async function columns(month: string) {
    const response = await download(cookie, month);
    expect(response.status).toBe(200);
    return worksheetRows(worksheetText(new Uint8Array(await response.arrayBuffer())))[2]!.slice(
      5,
      9,
    );
  }
  expect(await columns("2026-11")).toEqual(["4.00", "0.00", "0.00", "0.00"]);
  expect(await columns("2026-12")).toEqual(["0.00", "0.00", "0.50", "0.00"]);
});

it("separates part-time and full-time hours even on one person's row", async () => {
  const [other] = await seedPersons(suite.db, { displayName: "Aaron" });
  const day = "2026-12-09",
    second = "2026-12-10";
  const [both, full] = await suite.db
    .insert(employments)
    .values([
      { personId: venue.personId, startDate: day, endDate: second },
      { personId: other!.id, startDate: day, endDate: day },
    ])
    .returning();
  await suite.db.insert(employmentTerms).values([
    { employmentId: both!.id, startsOn: day, fullTime: false, minutesPerWeek: 1680 },
    { employmentId: both!.id, startsOn: second, fullTime: true, minutesPerWeek: 2520 },
    { employmentId: full!.id, startsOn: day, fullTime: true, minutesPerWeek: 2520 },
  ]);
  await shift(venue.personId, day, "16:00");
  await shift(venue.personId, second, "15:00");
  await shift(other!.id, day, "18:00");
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  const response = await download(cookie);
  expect(response.status).toBe(200);
  const rows = worksheetRows(worksheetText(new Uint8Array(await response.arrayBuffer())));
  expect(rows.find((r) => r[0] === "Anna")?.slice(5, 7)).toEqual(["4.00", "1.00"]);
  expect(rows.slice(2).map((row) => row[0])).toEqual(["Aaron", "Anna"]);
  expect(rows.find((r) => r[0] === "Aaron")?.slice(5, 7)).toEqual(["0.00", "4.00"]);
});

it("matches the monthly files for a night shift before a future contract and a closed month", async () => {
  mountReportApi(
    app,
    { db: suite.db, cfg: venue.cfg, venueLocale: "en-GB", workforceEnabled: true, now: () => now },
    () => {},
  );
  await suite.db.insert(employments).values({ personId: venue.personId, startDate: "2026-12-31" });
  const day = "2026-11-02";
  await shift(venue.personId, day, "23:00");
  const tips = vi
    .spyOn(shares, "readDailyTips")
    .mockImplementation(async (_tx, input, _policy, to) =>
      input.businessDay <= day && day <= (to ?? input.businessDay)
        ? [
            {
              businessDay: day,
              day,
              departmentId: null,
              history: undefined,
              choice: null,
              minutes: new Map(),
              shares: new Map([[venue.personId, 345]]),
            },
          ]
        : [],
    );
  onTestFinished(() => tips.mockRestore());
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
  tips.mockResolvedValue([]);
  const { cookie } = await sessionHolding(suite.db, [
    "schedule.manage",
    "report.export",
    "report.view",
  ]);
  for (const suffix of ["", "/" + venue.personId]) {
    const result = await app.request(
      "/management-api/attendance/totals" + suffix + "?month=2026-11",
      { headers: { cookie } },
    );
    const data = await result.json();
    expect.soft(suffix ? data.tips : data.people[0].tips).toBe(345);
  }
  const response = await app.request(
    "/management-api/reports/accountant-export?from=2026-11-21&to=2026-12-04",
    { method: "POST", headers: { cookie } },
  );
  const sheet = sheetNamed(unzipSync(new Uint8Array(await response.arrayBuffer())), "Payroll")!;
  const rows = worksheetRows(sheet);
  expect(rows[1]![0]).toBe("November 2026");
  expect(rows[1]!.slice(15)).toEqual(["2.00", "15.00", "3.45"]);
  expect(rows[2]!.slice(15)).toEqual(["0.00", "0.00", "0.00"]);
  for (const [index, month] of ["2026-11", "2026-12"].entries()) {
    const single = await download(cookie, month);
    const monthly = worksheetRows(worksheetText(new Uint8Array(await single.arrayBuffer())));
    const row = rows[index + 1]!;
    const day = index === 0 ? "4 Dec 2026" : "30 Dec 2026";
    expect(row[11]).toBe(day);
    expect(monthly[1]![10]).toBe(
      payrollWords.es.owed + " · " + (index === 0 ? "4 dic 2026" : "30 dic 2026"),
    );
    expect([...row.slice(1, 11), ...row.slice(12)]).toEqual(monthly[2]);
  }
});

it("keeps a settled former contract off the file at close", async () => {
  const { personId } = venue;
  await suite.db.insert(employments).values([
    { personId, startDate: "2026-11-01", endDate: "2026-11-03" },
    { personId, startDate: "2026-11-12" },
  ]);
  await shift(personId, "2026-11-30", "16:00");
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  async function rows() {
    const file = await download(cookie, "2026-11");
    return worksheetRows(worksheetText(new Uint8Array(await file.arrayBuffer()))).slice(2);
  }
  expect(await rows()).toHaveLength(1);
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
  expect(await rows()).toHaveLength(1);
});

it("keeps the list year difference blank but the year card live for a contract entered after the close", async () => {
  const { personId } = venue;
  await shift(personId, "2026-11-30", "16:00");
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
  const [contract] = await suite.db
    .insert(employments)
    .values({ personId, startDate: "2026-11-30" })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: contract!.id,
    startsOn: "2026-11-30",
    fullTime: false,
    minutesPerWeek: 1680,
  });
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  async function totals(suffix: string) {
    return (
      await app.request("/management-api/attendance/totals" + suffix + "?month=2026-11", {
        headers: { cookie },
      })
    ).json();
  }
  expect.soft((await totals("")).people[0].balance.yearMinutes).toBeNull();
  expect((await totals("/" + personId)).runs[0].year.workedMinutes).toBe(480);
});

it("keeps the unknown holiday year on the payroll file after closing", async () => {
  const [job] = await suite.db
    .insert(employments)
    .values({ personId: venue.personId, startDate: "2026-01-01" })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: job!.id,
    startsOn: "2026-01-01",
    fullTime: true,
    minutesPerWeek: 2400,
  });
  await suite.db.insert(beforeWaitron).values({
    employmentId: job!.id,
    countFrom: "2026-11-01",
    createdAt: "2026-11-01T10:00:00.000Z",
  });
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  async function cell() {
    const file = await download(cookie, "2026-11");
    return worksheetRows(worksheetText(new Uint8Array(await file.arrayBuffer())))[2]![12];
  }
  const before = await cell();
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
  expect.soft(before).toContain("2026");
  expect(await cell()).toBe(before);
});

it("keeps a person absent at close out of that month's figures in their window", async () => {
  const { personId } = venue;
  await shift(personId, "2026-10-30", "10:00");
  await closeMonth("2026-11-01", "2026-12-01", "2026-12-04");
  await shift(personId, "2026-11-30", "16:00");
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  const response = await app.request(
    "/management-api/attendance/totals/" + personId + "?month=2026-11",
    { headers: { cookie } },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    month: { workedMinutes: 0 },
    yearWorkedMinutes: 600,
  });
});

it("shows December work in the live year card when looking at closed November", async () => {
  await closeNovember();
  await shift(venue.personId, "2026-12-09", "10:00");
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct"]);
  const response = await app.request(
    "/management-api/attendance/totals/" + venue.personId + "?month=2026-11",
    { headers: { cookie } },
  );
  expect(await response.json()).toMatchObject({
    month: { workedMinutes: 480 },
    runs: [{ year: { workedMinutes: 600 } }],
  });
});
