import { Hono } from "hono";
import * as packs from "@waitron/country-packs";
import { beforeEach, expect, it, vi } from "vitest";
import { registerModulePermissions } from "@waitron/identity";
import { eq } from "drizzle-orm";
import {
  absences,
  balanceCorrections,
  beforeWaitron,
  employmentTerms,
  payrollAdditions,
  recordPayrollMonth,
  timeOffChoices,
} from "@waitron/workforce";
import { seedPerson } from "@waitron/workforce/test/fixtures.js";
import {
  at,
  close,
  closeMonth,
  counted,
  hire,
  nodeId,
  suite,
  totals,
  work,
} from "@waitron/workforce/test/hours-fixtures.js";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";
import { ALL_MODULES } from "./modules.js";
import { sessionHolding } from "./testing/session-holding.js";

let now: Date;
let app: Hono;
beforeEach(() => {
  now = at("2026-12-28");
  registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
  app = new Hono();
  mountManagementAttendanceApi(app, { db: suite.db, cfg: { nodeId }, now: () => now }, () => {});
});

async function listed(cookie: string, person: string, month = "2026-12") {
  const response = await app.request("/management-api/attendance/totals?month=" + month, {
    headers: { cookie },
  });
  const { people } = (await response.json()) as import("@waitron/workforce").HoursTotals;
  return people.find((row) => row.personId === person)?.balance;
}

function keep(cookie: string, personId: string, employmentId: string, months = ["2026-11"]) {
  return app.request("/management-api/attendance/totals/" + personId + "/keep", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ employmentId, months }),
  });
}

async function novemberOvertime() {
  const person = await seedPerson(suite.db, "Javier");
  const employmentId = await hire(person, {
    from: "2026-11-01",
    hours: "40",
    extra: "either",
    figures: { allowanceEnabled: false },
  });
  await work(person, "2026-11-01", "168:16");
  await close("2026-11");
  return { person, employmentId };
}

it("only a schedule manager can keep the requested person's waiting hours as time off", async () => {
  const { person, employmentId: contract } = await novemberOvertime();
  await work(person, "2026-12-01", "155:45");
  const balance = async () => (await totals(person, "2026-12", now)).runs[0]!.owed;
  expect(await balance()).toMatchObject({ totalMinutes: 210, question: { months: ["2026-11"] } });
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  expect(await listed(manager.cookie, person)).toMatchObject({ payChoice: true });
  expect((await keep(reader.cookie, person, contract)).status).toBe(403);
  expect((await keep(manager.cookie, reader.personId, contract)).status).toBe(400);
  expect((await keep(manager.cookie, person, contract, ["2026-12"])).status).toBe(400);
  expect(await suite.db.select().from(timeOffChoices)).toEqual([]);
  expect((await keep(manager.cookie, person, contract)).status).toBe(204);
  expect((await keep(manager.cookie, person, contract)).status).toBe(204);
  expect((await keep(manager.cookie, person, contract, [])).status).toBe(400);
  expect((await keep(manager.cookie, person, contract, ["2026-11", "2026-12"])).status).toBe(400);
  expect(await balance()).toMatchObject({ totalMinutes: 210, question: null });
  expect(await listed(manager.cookie, person)).not.toHaveProperty("payChoice");
  expect(await suite.db.select().from(timeOffChoices)).toMatchObject([
    {
      employmentId: contract,
      month: "2026-11-01",
      createdByPersonId: manager.personId,
      createdAt: now.toISOString(),
    },
  ]);
});

it("keeps a future renewal out of payroll and time-off choices until it starts", async () => {
  const person = await seedPerson(suite.db, "Javier");
  const current = await hire(person, {
    from: "2026-11-01",
    to: "2026-12-31",
    hours: "40",
    extra: "either",
    figures: { allowanceEnabled: false },
  });
  const renewal = await hire(person, { from: "2027-01-01", hours: "30" });
  await work(person, "2026-11-01", "168:16");
  await close("2026-11");
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  const windowIds = async () => {
    const response = await app.request(
      "/management-api/attendance/totals/" + person + "?month=2026-12",
      {
        headers: { cookie },
      },
    );
    const { runs } = (await response.json()) as import("@waitron/workforce").PersonHoursTotals;
    return runs[0]!.employmentIds;
  };
  const expectFutureRefused = async (id: string) => {
    const refused = await keep(cookie, person, id);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "employmentId" } },
    });
  };
  now = at("2026-10-31");
  expect(await windowIds()).toEqual([current]);
  await expectFutureRefused(current);
  now = at("2026-12-28");
  expect(await windowIds()).toEqual([current]);
  await expectFutureRefused(renewal);
  expect((await keep(cookie, person, current)).status).toBe(204);
  now = at("2027-01-01");
  expect(await windowIds()).toEqual([current, renewal]);
});

it("Remove restores the person's hours only for a schedule manager before the month closes", async () => {
  const { person, employmentId } = await novemberOvertime();
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const [hours, days] = await suite.db
    .insert(payrollAdditions)
    .values([
      { employmentId, month: "2026-12-01", kind: "hours", minutes: 210, answersQuestion: true },
      { employmentId, month: "2026-12-01", kind: "holidays", days: 1, holidayYear: 2026 },
    ])
    .returning();
  const remove = (cookie: string, who: string, id: string) =>
    app.request("/management-api/attendance/totals/" + who + "/payroll/" + id, {
      method: "DELETE",
      headers: { cookie },
    });
  const balance = async () => (await totals(person, "2026-12", now)).runs[0]!.owed;
  expect((await remove(reader.cookie, person, hours!.id)).status).toBe(403);
  expect((await remove(manager.cookie, reader.personId, hours!.id)).status).toBe(404);
  expect((await balance()).totalMinutes).toBe(0);
  expect((await remove(manager.cookie, person, hours!.id)).status).toBe(204);
  const removedAt = now.toISOString();
  now = at("2026-12-29");
  const second = await sessionHolding(suite.db, ["schedule.manage"]);
  expect((await remove(second.cookie, person, hours!.id)).status).toBe(204);
  expect(await balance()).toMatchObject({ totalMinutes: 210, question: { months: ["2026-11"] } });
  await close("2026-12");
  const refused = await remove(manager.cookie, person, days!.id);
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: { code: "hours_owed.month_closed" } });
  expect(await suite.db.select().from(payrollAdditions)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: hours!.id,
        removedByPersonId: manager.personId,
        removedAt,
      }),
      expect.objectContaining({ id: days!.id, removedAt: null }),
    ]),
  );
});

function add(cookie: string, person: string, body: object) {
  return app.request("/management-api/attendance/totals/" + person + "/payroll", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

it("puts a leaver's hours and days on the oldest open payroll once, even after a retry", async () => {
  const person = await seedPerson(suite.db, "Hugo");
  const employmentId = await hire(person, {
    from: "2026-11-01",
    to: "2026-12-20",
    hours: "40",
    extra: "either",
    figures: { holidayDays: 22, allowanceEnabled: false },
  });
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  await work(person, "2026-11-01", "167:16");
  await close("2026-11");
  await work(person, "2026-12-01", "100:57");
  const balance = async () => (await totals(person, "2026-12", now)).runs[0]!;
  expect(await balance()).toMatchObject({ owed: { totalMinutes: 150 }, holidays: { left: 3 } });
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  const body = {
    id: crypto.randomUUID(),
    employmentId,
    month: "2026-12",
    workedMinutes: 150,
    holidayDays: 3,
    answersQuestion: false,
    seen: { totalMinutes: 150, holidaysLeft: 3 },
  };
  const former = await seedPerson(suite.db, "Former");
  const old = await hire(former, { from: "2026-09-01", to: "2026-10-31", hours: "40" });
  const early = await add(manager.cookie, former, {
    ...body,
    employmentId: old,
    workedMinutes: 0,
    holidayDays: 1,
    seen: { totalMinutes: 0, holidaysLeft: 5 },
  });
  expect(early.status).toBe(400);
  expect(await listed(manager.cookie, person)).toMatchObject({
    endedDue: ["2026-12-20"],
    ended: true,
  });
  expect((await add(reader.cookie, person, body)).status).toBe(403);
  expect((await add(manager.cookie, reader.personId, body)).status).toBe(400);
  const stale = await add(manager.cookie, person, {
    ...body,
    seen: { ...body.seen, holidaysLeft: 4 },
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: { code: "hours_owed.changed" } });
  for (const change of [
    { answersQuestion: true },
    { month: "2027-01" },
    { holidayDays: 4 },
    { workedMinutes: 151 },
    { workedMinutes: 0, holidayDays: 0 },
    { holidayDays: 1.5 },
  ]) {
    expect((await add(manager.cookie, person, { ...body, ...change })).status).toBe(400);
  }
  expect(await suite.db.select().from(payrollAdditions)).toEqual([]);
  expect((await add(manager.cookie, person, body)).status).toBe(204);
  expect((await add(manager.cookie, person, body)).status).toBe(204);
  expect(await balance()).toMatchObject({ owed: { totalMinutes: 0 }, holidays: { left: 0 } });
  expect(await listed(manager.cookie, person)).not.toHaveProperty("endedDue");
  const common = {
    employmentId,
    month: "2026-12-01",
    createdByPersonId: manager.personId,
    createdAt: now.toISOString(),
  };
  expect(await suite.db.select().from(payrollAdditions)).toMatchObject([
    { ...common, id: body.id, kind: "hours", minutes: 150 },
    { ...common, kind: "holidays", holidayYear: 2026, days: 3 },
  ]);
  now = at("2027-01-04");
  const url = "/management-api/attendance/totals/" + person;
  const headers = { cookie: manager.cookie };
  const january = async () => (await app.request(url + "?month=2027-01", { headers })).json();
  const days = (await suite.db.select().from(payrollAdditions)).find((row) => row.days === 3)!;
  expect(await january()).toMatchObject({
    runs: [
      {
        removable: [
          { id: body.id, minutes: 150, days: null, month: "2026-12" },
          { id: days.id, minutes: null, days: 3, month: "2026-12", holidayYear: 2026 },
        ],
      },
    ],
  });
  expect(
    (await app.request(url + "/payroll/" + days.id, { method: "DELETE", headers })).status,
  ).toBe(204);
  expect(await january()).toMatchObject({
    runs: [
      {
        removable: [{ id: body.id }],
        owed: { totalMinutes: 0 },
        holidays: { left: 3 },
      },
    ],
  });
  const next = await hire(person, { from: "2027-01-01", hours: "30" });
  const reused = await add(manager.cookie, person, { ...body, employmentId: next });
  expect(reused.status).toBe(400);
  expect(await reused.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "id" } },
  });
});

it("refuses holidays during employment and a second manager's stale answer", async () => {
  const { person, employmentId } = await novemberOvertime();
  const first = await sessionHolding(suite.db, ["schedule.manage"]);
  const second = await sessionHolding(suite.db, ["schedule.manage"]);
  const body = {
    id: crypto.randomUUID(),
    employmentId,
    month: "2026-12",
    workedMinutes: 60,
    holidayDays: 0,
    answersQuestion: true,
    seen: { totalMinutes: 210, holidaysLeft: 5 },
  };
  expect((await add(first.cookie, person, { ...body, holidayDays: 1 })).status).toBe(400);
  const responses = await Promise.all(
    [first, second].map(({ cookie }) => add(cookie, person, { ...body, id: crypto.randomUUID() })),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([204, 409]);
  expect(await responses.find((r) => r.status === 409)!.json()).toMatchObject({
    error: { code: "hours_owed.changed" },
  });
  expect((await totals(person, "2026-12", now)).runs[0]!.owed).toMatchObject({
    totalMinutes: 150,
    question: null,
  });
});

it("offers December payroll on 4 January until December closes, only to schedule managers", async () => {
  now = at("2027-01-04");
  const { person, employmentId } = await novemberOvertime();
  await work(person, "2026-12-01", "155:45");
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  const read = async (cookie: string, route = "attendance/totals/" + person, month = "2027-01") => {
    const response = await app.request("/management-api/" + route + "?month=" + month, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  expect(await read(manager.cookie)).toMatchObject({
    payroll: { month: "2026-12", payableDuringContract: false },
  });
  expect(await read(manager.cookie)).toHaveProperty("runs.0.correctionDays.2027");
  expect(await read(reader.cookie)).not.toHaveProperty("runs.0.correctionDays");
  expect(await read(reader.cookie)).not.toHaveProperty("payroll");
  expect(await read(manager.cookie, "me/attendance/totals")).not.toHaveProperty("payroll");
  const id = crypto.randomUUID();
  const body = {
    id,
    employmentId,
    month: "2026-12",
    workedMinutes: 60,
    holidayDays: 0,
    answersQuestion: true,
    seen: { totalMinutes: 210, holidaysLeft: 35 },
  };
  const saved = await add(manager.cookie, person, body);
  expect(saved.status).toBe(204);
  expect(await suite.db.select().from(payrollAdditions)).toMatchObject([
    { id, month: "2026-12-01" },
  ]);
  expect(await read(manager.cookie)).toMatchObject({
    runs: [{ paidYear: { year: 2026, minutes: 60, limitMinutes: 800 } }],
  });
  expect(await read(reader.cookie)).not.toHaveProperty("runs.0.removable");
  await closeMonth("2026-12", { afterClose: recordPayrollMonth });
  expect((await totals(person, "2026-12", now)).month.payrollMinutes).toBe(60);
  expect((await add(manager.cookie, person, body)).status).toBe(204);
  const late = await add(manager.cookie, person, { ...body, id: crypto.randomUUID() });
  expect(await late.json()).toMatchObject({ error: { code: "hours_owed.month_closed" } });
  expect(late.status).toBe(409);
  expect(await read(manager.cookie)).not.toHaveProperty("runs.0.removable");
  expect(await read(manager.cookie)).toMatchObject({
    payroll: { month: "2027-01" },
    runs: [{ paidYear: { year: 2027, minutes: 0, limitMinutes: 4800 } }],
  });
  expect(await read(manager.cookie, undefined, "2026-12")).toMatchObject({
    payroll: { month: "2027-01" },
    runs: [
      {
        paidYear: { year: 2027, minutes: 0 },
        year: { paid: { year: 2026, minutes: 60, limitMinutes: 800 } },
      },
    ],
  });
});

it("shows only pay managers the last terms of an ended contract separately from today's pay", async () => {
  const person = await seedPerson(suite.db, "Hugo");
  const old = await hire(person, { from: "2026-11-01", to: "2026-12-10", hours: "30" });
  const current = await hire(person, { from: "2026-12-20", hours: "0" });
  await suite.db
    .update(employmentTerms)
    .set({ payUnit: "hour", payAmount: 1200, extraHourPay: 1450 })
    .where(eq(employmentTerms.employmentId, old));
  await suite.db
    .update(employmentTerms)
    .set({ payUnit: "hour", payAmount: 1800, extraHourPay: 2200 })
    .where(eq(employmentTerms.employmentId, current));
  const read = async (permissions: string[]) => {
    const { cookie } = await sessionHolding(suite.db, permissions);
    const response = await app.request(
      "/management-api/attendance/totals/" + person + "?month=2026-12",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    return response.text();
  };
  expect(await read(["schedule.manage"])).not.toMatch(
    /prices|extraHourCents|holidayDayCents|payAmount|amountCents/,
  );
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  expect(await listed(manager.cookie, person)).not.toHaveProperty("endedDue");
  await work(person, "2026-11-01", "8:00");
  const row = await listed(manager.cookie, person);
  expect(row).toMatchObject({ endedDue: ["2026-12-10"] });
  expect(row).not.toHaveProperty("ended");
  const body = await read(["schedule.manage", "staff_pay.manage"]);
  expect(JSON.parse(body).runs).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        employmentIds: [old],
        prices: { extraHourCents: 1450, holidayDayCents: 5143 },
      }),
      expect.objectContaining({
        employmentIds: [current],
        prices: { extraHourCents: 2200, holidayDayCents: null },
      }),
    ]),
  );
});

it("offers and pays holidays during employment when the country allows it", async () => {
  const { person, employmentId } = await novemberOvertime();
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  const pack = packs.getCountryPack("ES")!;
  const lookup = vi.spyOn(packs, "getCountryPack").mockReturnValue({
    ...pack,
    work: { ...pack.work!, leave: { ...pack.work!.leave, payableDuringContract: true } },
  });
  try {
    const response = await app.request(
      "/management-api/attendance/totals/" + person + "?month=2026-12",
      { headers: { cookie } },
    );
    expect(await response.json()).toMatchObject({ payroll: { payableDuringContract: true } });
    const body = {
      id: crypto.randomUUID(),
      employmentId,
      month: "2026-12",
      workedMinutes: 0,
      holidayDays: 1,
      answersQuestion: false,
      seen: { totalMinutes: 210, holidaysLeft: 5 },
    };
    expect((await add(cookie, person, body)).status).toBe(204);
    expect((await add(cookie, person, body)).status).toBe(204);
    expect(await suite.db.select().from(payrollAdditions)).toMatchObject([
      { id: body.id, kind: "holidays", days: 1 },
    ]);
  } finally {
    lookup.mockRestore();
  }
});

it("lists carried hours on the oldest open payroll even before the first contract day", async () => {
  now = at("2026-12-03");
  await close("2026-10");
  const { personId, employmentId } = await counted(
    { from: "2026-12-01", extra: "either" },
    { owedMinutes: 300, owedBy: "2027-03-31" },
  );
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  const november = () => listed(cookie, personId, "2026-11");
  expect(await november()).toBeUndefined();
  const { holidays } = (await totals(personId, "2026-12", now)).runs[0]!;
  const response = await add(cookie, personId, {
    id: crypto.randomUUID(),
    employmentId,
    month: "2026-11",
    workedMinutes: 300,
    holidayDays: 0,
    answersQuestion: false,
    seen: { totalMinutes: 300, holidaysLeft: holidays.left },
  });
  expect(response.status).toBe(204);
  expect(await november()).toMatchObject({ payrollExtraMinutes: 300 });
  await closeMonth("2026-11", { afterClose: recordPayrollMonth });
  now = at("2026-12-05");
  expect(await november()).toMatchObject({ payrollExtraMinutes: 300 });
});

function correct(cookie: string, person: string, body: unknown) {
  return app.request("/management-api/attendance/totals/" + person + "/corrections", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

it("only a schedule manager can correct the balance seen, with a reason and a date for extra time", async () => {
  const { personId, employmentId } = await counted(
    { from: "2026-12-01" },
    { owedMinutes: 540, owedBy: "2027-03-31" },
  );
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const row = { id: crypto.randomUUID(), side: "time_off", to: 720, takeBy: "2027-04-30" };
  const body = {
    employmentId,
    reason: "Missed shift",
    seen: { totalMinutes: 540, holidaysLeft: 3 },
    corrections: [row],
  };
  const save = (changes = {}) => correct(manager.cookie, personId, { ...body, ...changes });
  expect((await correct(reader.cookie, personId, body)).status).toBe(403);
  expect((await correct(manager.cookie, reader.personId, body)).status).toBe(400);
  expect(await (await save({ reason: "  " })).json()).toMatchObject({
    error: { params: { field: "reason" } },
  });
  expect((await save({ corrections: [{ ...row, takeBy: null }] })).status).toBe(400);
  expect((await save({ corrections: [{ ...row, to: 480 }] })).status).toBe(400);
  expect((await save()).status).toBe(204);
  expect((await save()).status).toBe(204);
  expect((await save({ corrections: [{ ...row, id: crypto.randomUUID() }] })).status).toBe(409);
  expect((await totals(personId, "2026-12", now)).runs[0]!.owed.totalMinutes).toBe(720);
  expect(await suite.db.select().from(balanceCorrections)).toMatchObject([
    {
      id: row.id,
      employmentId,
      side: row.side,
      fromAmount: 540,
      toAmount: 720,
      takeBy: row.takeBy,
      reason: body.reason,
      createdByPersonId: manager.personId,
    },
  ]);
});

it("corrects two years together, confirming an unknown year even at the same amount", async () => {
  now = at("2027-01-20");
  const { personId, employmentId } = await counted(
    { from: "2026-01-01" },
    { countFrom: "2026-11-01" },
  );
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  const run = async () => (await totals(personId, "2027-01", now)).runs[0]!;
  const before = await run();
  expect(before.holidays).toMatchObject({ unknown: 2026, left: 30 });
  const first = { id: crypto.randomUUID(), side: "holidays", holidayYear: 2026, to: 30 };
  const second = { id: crypto.randomUUID(), side: "holidays", holidayYear: 2027, to: 35 };
  const save = (last = second, holidaysLeft = 30) =>
    correct(cookie, personId, {
      employmentId,
      reason: "Leave record checked",
      seen: { totalMinutes: before.owed.totalMinutes, holidaysLeft },
      corrections: [first, last],
    });
  expect(
    (
      await correct(cookie, personId, {
        employmentId,
        reason: "Reconciled leave",
        seen: { totalMinutes: before.owed.totalMinutes, holidaysLeft: 30 },
        corrections: [{ ...first, to: -1 }],
      })
    ).status,
  ).toBe(400);
  expect((await save({ ...second, id: first.id })).status).toBe(400);
  expect((await save(second, 29)).status).toBe(409);
  expect((await save({ ...second, holidayYear: 2028 })).status).toBe(400);
  expect((await save({ ...second, holidayYear: 2026 })).status).toBe(400);
  expect(await suite.db.select().from(balanceCorrections)).toEqual([]);
  expect((await save()).status).toBe(204);
  expect((await run()).holidays).toMatchObject({
    unknown: null,
    left: 65,
    earlier: [{ year: 2026, days: 30 }],
  });
  expect(await suite.db.select().from(balanceCorrections)).toHaveLength(2);
});

it("reduces hours to make up to four and then zero without deleting the first correction", async () => {
  const { personId, employmentId } = await counted({ from: "2026-11-01" });
  await work(personId, "2026-11-01", "158:46");
  await close("2026-11");
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  const save = (totalMinutes: number, to: number) =>
    correct(cookie, personId, {
      employmentId,
      reason: "Checked rota",
      seen: { totalMinutes, holidaysLeft: 5 },
      corrections: [{ id: crypto.randomUUID(), side: "make_up", to }],
    });
  const balance = async () => (await totals(personId, "2026-12", now)).runs[0]!.owed.totalMinutes;
  expect(await balance()).toBe(-360);
  expect((await save(-360, 240)).status).toBe(204);
  expect(await balance()).toBe(-240);
  expect((await save(-240, 0)).status).toBe(204);
  expect(await balance()).toBe(0);
  expect(await suite.db.select().from(balanceCorrections)).toHaveLength(2);
});

it("keeps the author and reason in history when earlier holiday days replace a correction", async () => {
  const countFrom = "2026-11-01";
  const { personId, employmentId } = await counted(
    { from: "2026-01-01" },
    { countFrom, holidayDays: 20, createdAt: at("2026-12-10").toISOString() },
  );
  const manager = await sessionHolding(suite.db, ["schedule.manage"], { displayName: "Jo" });
  const row = {
    employmentId,
    side: "holidays" as const,
    holidayYear: 2026,
    fromAmount: 10,
    toAmount: 12,
    createdAt: at("2026-12-11").toISOString(),
    reason: "Two days worked",
    createdByPersonId: manager.personId,
  };
  const id = crypto.randomUUID();
  const other = await counted({ from: "2026-01-01" });
  await suite.db.insert(balanceCorrections).values([
    { ...row, id },
    { ...row, employmentId: other.employmentId, reason: "Private" },
  ]);
  await suite.db.insert(beforeWaitron).values({
    employmentId,
    countFrom,
    holidayDays: 22,
    createdAt: at("2026-12-13").toISOString(),
  });
  const response = await app.request(
    "/management-api/attendance/totals/" + personId + "?month=2026-12",
    {
      headers: { cookie: manager.cookie },
    },
  );
  const { runs } = (await response.json()) as import("@waitron/workforce").PersonHoursTotals;
  expect(runs[0]!.holidays.left).toBe(8);
  expect(runs[0]!.corrections).toEqual([
    {
      id,
      on: "2026-12-11",
      by: "Jo",
      reason: row.reason,
      holidayYear: 2026,
      fromAmount: 10,
      toAmount: 12,
      side: "holidays",
    },
  ]);
});

it.each([false, true])(
  "offers an older holiday year only while it has days left or is unknown (unknown %s)",
  async (unknown) => {
    const { personId, employmentId } = await counted(
      { from: "2024-06-01" },
      unknown ? { countFrom: "2024-11-01" } : {},
    );
    const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
    const read = async () => {
      const response = await app.request(
        "/management-api/attendance/totals/" + personId + "?month=2026-12",
        { headers: { cookie } },
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as import("@waitron/workforce").PersonHoursTotals).runs[0]!;
    };
    const before = await read();
    expect(before.holidays.unknown).toBe(unknown ? 2024 : null);
    expect(Object.keys(before.correctionDays!)).toEqual(["2024", "2025", "2026"]);
    const save = (run: typeof before, to: number) =>
      correct(cookie, personId, {
        employmentId,
        reason: "Leave checked",
        seen: { totalMinutes: run.owed.totalMinutes, holidaysLeft: run.holidays.left },
        corrections: [{ id: crypto.randomUUID(), side: "holidays", holidayYear: 2024, to }],
      });
    expect((await save(before, 0)).status).toBe(204);
    const after = await read();
    expect(after.correctionDays).toEqual({ 2025: 30, 2026: 30 });
    expect((await save(after, 2)).status).toBe(400);
  },
);

it("adds time off after the contract ended without a deadline", async () => {
  const { personId, employmentId } = await counted({ from: "2026-12-01", to: "2026-12-20" });
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const read = async () => (await totals(personId, "2026-12", now)).runs[0]!;
  const { owed, holidays } = await read();
  const response = await correct(manager.cookie, personId, {
    employmentId,
    reason: "Last shift",
    seen: { totalMinutes: owed.totalMinutes, holidaysLeft: holidays.left },
    corrections: [{ id: crypto.randomUUID(), side: "time_off", to: 120 }],
  });
  expect(response.status).toBe(204);
  expect((await read()).owed.totalMinutes).toBe(120);
});

it("splits future holiday days by year and gives only rota managers the full booking to change", async () => {
  const { personId } = await counted({
    from: "2026-01-01",
    figures: { publicHolidaysUseLeave: false },
  });
  const holiday = { personId, kind: "holiday", status: "approved" } as const;
  const [across, later] = await suite.db
    .insert(absences)
    .values([
      { ...holiday, startsOn: "2026-12-27", endsOn: "2027-01-03" },
      { ...holiday, startsOn: "2027-01-11", endsOn: "2027-01-12" },
      { ...holiday, startsOn: "2026-12-20", endsOn: "2026-12-21" },
      { ...holiday, status: "requested", startsOn: "2027-01-14", endsOn: "2027-01-15" },
    ])
    .returning({ absenceId: absences.id, startsOn: absences.startsOn, endsOn: absences.endsOn });
  async function read(cookie: string) {
    const response = await app.request(
      "/management-api/attendance/totals/" + personId + "?month=2026-12",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as import("@waitron/workforce").PersonHoursTotals).runs[0]!
      .holidays;
  }
  const manager = await sessionHolding(suite.db, ["schedule.manage"]);
  const reader = await sessionHolding(suite.db, ["workforce.correct"]);
  expect(await read(reader.cookie)).not.toHaveProperty("bookings");
  const holidays = await read(manager.cookie);
  expect(holidays.booked).toBe(3);
  expect(holidays.bookings).toEqual([
    { ...across, from: "2026-12-29", through: "2026-12-31", days: 3 },
    { ...across, from: "2027-01-01", through: "2027-01-03", days: 2 },
    { ...later, from: "2027-01-11", through: "2027-01-12", days: 2 },
  ]);
});

it("shows a later contract's booked holiday on its own card in today's totals", async () => {
  const { personId } = await counted({ from: "2026-01-01", to: "2026-12-31" });
  await hire(personId, { from: "2027-01-11", hours: "40" });
  const dates = { startsOn: "2027-01-18", endsOn: "2027-01-20" };
  await suite.db
    .insert(absences)
    .values({ ...dates, personId, kind: "holiday", status: "approved" });
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
  const response = await app.request(
    "/management-api/attendance/totals/" + personId + "?month=2026-12",
    { headers: { cookie } },
  );
  expect(await response.json()).toMatchObject({
    runs: [
      { holidays: { bookings: [] } },
      { startsOn: "2027-01-11", holidays: { year: 2027, bookings: [{ ...dates, days: 3 }] } },
    ],
  });
});

it.each([
  ["2026-01-01", "37:30", true, 4800, 4800],
  ["2026-07-01", "40", true, 4800, 2400],
  ["2026-07-16", "40", true, 4800, 2206],
  ["2026-07-01", "40", true, 3600, 1800],
  ["2026-01-01", "40", true, null, null],
  ["2026-01-01", "30", false, 4800, null],
] as const)(
  "shares the paid limit from %s at %s fullTime=%s limit=%s",
  async (from, hours, fullTime, maxPaidYearMinutes, limitMinutes) => {
    const { personId, employmentId } = await counted({
      from,
      hours,
      figures: { maxPaidYearMinutes },
    });
    await suite.db
      .update(employmentTerms)
      .set({ fullTime })
      .where(eq(employmentTerms.employmentId, employmentId));
    const { cookie } = await sessionHolding(suite.db, ["schedule.manage"]);
    const response = await app.request(
      "/management-api/attendance/totals/" + personId + "?month=2026-12",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    const { runs } = (await response.json()) as import("@waitron/workforce").PersonHoursTotals;
    expect(runs[0]?.payrollFullTime).toBe(fullTime);
    expect(runs[0]?.paidYear ?? null).toEqual(
      limitMinutes === null
        ? null
        : { year: 2026, limitMinutes, minutes: 0, profile: expect.stringMatching(/^Profile /) },
    );
  },
);
