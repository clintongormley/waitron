import { accountantTips } from "./accountant-tips.js";
import { unzipSync } from "fflate";
import { sheetNamed, worksheetRows } from "./testing/xlsx-rows.js";
import { WORKFORCE_ES_MIGRATIONS } from "@waitron/workforce-es";
import { preparePersonalData } from "@waitron/module";
import { ALL_MODULES } from "./modules.js";
import { personalDataServerParts } from "./personal-data-export-api.js";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";
import { mountReportApi } from "./report-api.js";
import { attendanceEntry } from "@waitron/workforce/test/attendance-questions.js";
import { jobOrigin } from "@waitron/shared";
import * as workforce from "@waitron/workforce";
import { expect, it, vi } from "vitest";
import {
  menus,
  menuPeriods,
  openingHours,
  seasons,
  specialDays,
  specialDayDates,
  roles,
  workingOrderLines,
  lineServiceCancellations,
  saleLineDishes,
  orderEvents,
  billKeptTips,
  CORE_MIGRATIONS,
  departments,
  refunds,
  withTransaction,
} from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedVenueWithSeries,
  seedOpenOrder,
  seedSale,
  seedBillPayment,
  seedTender,
} from "@waitron/reporting/test/fixtures.js";
import { computeDailyClose } from "@waitron/reporting";
import { WORKFORCE_MIGRATIONS, saveTipChoice } from "@waitron/workforce";
import { seedAttendanceDay, appendChainEntries } from "@waitron/workforce/test/fixtures.js";
import * as tips from "./tip-shares.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS, WORKFORCE_ES_MIGRATIONS],
});

it("returns the payment tip and kept excess to their separate trading days' lists and hours", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const { orderId } = await seedOpenOrder(db, venue, 1);
  const ana = await seedPerson(db, { displayName: "Ana" });
  const marc = await seedPerson(db, { displayName: "Marc" });
  const sofia = await seedPerson(db, { displayName: "Sofia" });
  const [dept] = await db
    .insert(departments)
    .values({ name: "Deli", tradingName: "Main" })
    .returning();
  await db.insert(departments).values({ name: "Old bar", tradingName: "Old", active: false });
  const first = "2026-08-04",
    second = "2026-08-05",
    returned = "2026-08-06";
  const billPaymentId = await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    {
      method: "card",
      applied: "10.00",
      tip: "9.00",
      state: "received",
      at: "2026-08-05T02:59:00.000Z",
    },
  );
  await db
    .insert(billKeptTips)
    .values({ billPaymentId, keptBy: ana, keptAt: "2026-08-05T03:00:00.000Z", amount: 300 });
  await db.insert(refunds).values({
    billPaymentId,
    nodeId: venue.nodeId,
    method: "card",
    manual: true,
    submissionId: crypto.randomUUID(),
    fingerprint: "fixture",
    appliedAmount: 0,
    tipAmount: 900,
    keptTipAmount: 300,
    reason: "Return",
    authorizedBy: ana,
    requestedBy: ana,
    source: "device",
    deviceId: venue.deviceId,
    state: "completed",
    completedAt: "2026-08-06T12:00:00.000Z",
  });
  const firstDay = {
    businessDay: first,
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [],
  };
  expect(await tips.namedTipShares(db, firstDay)).toBeUndefined();
  expect(await accountantTips(db, firstDay, first, "en")).toBeUndefined();
  await shift(venue.nodeId, ana, first, "12:00");
  await shift(venue.nodeId, marc, first, "11:00");
  await shift(venue.nodeId, marc, second, "13:00");
  await withTransaction(db, async (tx) => {
    expect(await tips.namedTipShares(tx, firstDay)).toMatchObject({
      multipleDepartments: false,
      unchosen: [{ department: "Deli", from: null }],
      rows: [{ personId: null, cents: 600 }],
    });
    const unshared = await accountantTips(tx, firstDay, first, "en");
    expect(unshared?.rows.at(-1)?.at(-1)).toMatchObject({
      number: (await computeDailyClose(tx, firstDay)).cash.tipTotal,
    });
    expect(unshared?.rows[1]).toEqual([
      first,
      first,
      "Not shared out",
      null,
      null,
      { number: "6.00" },
    ]);
    await saveTipChoice(tx, dept!.id, second, { method: "hours", from: second, personIds: [ana] });
    expect(await tips.namedTipShares(tx, firstDay)).toMatchObject({
      unchosen: [{ department: "Deli", from: second, editable: true }],
    });
    await saveTipChoice(tx, dept!.id, first, {
      method: "hours",
      from: first,
      personIds: [ana, marc, sofia],
    });
    await saveTipChoice(tx, dept!.id, second, { method: "equal", from: second, personIds: [marc] });
    const read = (businessDay: string, to = businessDay) =>
      tips.readDailyTips(
        tx,
        { businessDay, timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
        null,
        to,
      );
    try {
      vi.setSystemTime(new Date("2026-08-06T12:01:00Z"));
      expect(
        tips
          .tipTotals(await read(first, returned))
          .map((row) => row.cents)
          .sort(),
      ).toEqual([400, 500]);
      expect(await read(returned)).toEqual([]);
      const sheet = await accountantTips(tx, firstDay, returned, "en");
      expect(sheet?.rows.slice(-2).map((row) => row.slice(0, 3))).toEqual([
        [second, second, "Marc"],
        [first, second, { text: "Total", bold: true }],
      ]);
      vi.setSystemTime(new Date("2026-08-05T02:59:59Z"));
      expect(await read(first)).toEqual([]);
      expect(await tips.namedTipShares(tx, firstDay)).toBe("running");
      vi.setSystemTime(new Date("2026-08-03T12:00:00Z"));
      expect(
        await tips.namedTipShares(tx, { ...firstDay, businessDay: "2026-08-03" }),
      ).toBeUndefined();
      vi.setSystemTime(new Date("2026-08-05T03:00:00Z"));
      expect(await tips.namedTipShares(tx, firstDay, second)).toMatchObject({
        counted: { from: first, to: first },
        rows: expect.arrayContaining([expect.objectContaining({ cents: 400 })]),
      });
      expect((await read(first, second)).map((row) => row.businessDay)).toEqual([first]);
    } finally {
      vi.useRealTimers();
    }
    expect((await read(first)).map((r) => Object.fromEntries(r.shares))).toEqual([
      { [ana]: 400, [marc]: 200 },
    ]);
    expect((await read(second)).map((r) => Object.fromEntries(r.shares))).toEqual([
      { [marc]: 300 },
    ]);
    using history = vi.spyOn(workforce, "readTipHistory");
    using hours = vi.spyOn(workforce, "readTipMinutes");
    const period = await read(first, returned);
    expect(hours).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
    expect(period.map((row) => row.businessDay).sort()).toEqual([
      first,
      second,
      returned,
      returned,
    ]);
    const rows = await read(returned);
    expect(rows.map((r) => [r.choice?.from, Object.fromEntries(r.shares)])).toEqual(
      expect.arrayContaining([
        [first, { [ana]: -400, [marc]: -200 }],
        [second, { [marc]: -300 }],
      ]),
    );
    expect(rows).toHaveLength(2);
    const totals = (data: typeof period) =>
      tips.tipTotals(data).map(({ personId, cents, minutes }) => [personId, cents, minutes]);
    expect(totals(period)).toEqual(
      expect.arrayContaining([
        [ana, 0, 120],
        [marc, 0, 240],
      ]),
    );
    expect(totals(rows)).toEqual(
      expect.arrayContaining([
        [ana, -400, 0],
        [marc, -500, 0],
      ]),
    );
    expect(totals(await read(first, second))).toEqual(
      expect.arrayContaining([
        [ana, 400, 120],
        [marc, 500, 240],
      ]),
    );
    expect(
      (
        await computeDailyClose(tx, {
          businessDay: returned,
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          cutoverChanges: [],
        })
      ).cash.tipTotal,
    ).toBe("-9.00");
  });

  const parts = personalDataServerParts(ALL_MODULES, db).filter(({ part }) =>
    part.files.includes("tips.json"),
  );
  const download = async (personId: string) => {
    const build = await db.withWriteLock(() =>
      preparePersonalData(db, parts, {
        personId,
        language: "en",
        at: new Date("2026-08-07T12:00:00Z"),
        timeZone: "Europe/Madrid",
      }),
    );
    return build();
  };
  expect(JSON.parse(String((await download(ana))[0]!.content)).assignments).toEqual([
    { from: first + "T10:00:00.000Z", departments: ["Deli"] },
  ]);
  for (const entry of await db.select().from(workforce.timeEntries)) {
    if (entry.entryKind !== "in") continue;
    await db.insert(workforce.tipAssignments).values({
      entryId: entry.id,
      changes: [
        {
          at: 0,
          departments: entry.personId === ana ? null : [dept!.id],
          by: entry.personId,
          recordedAt: entry.eventAt,
        },
      ],
    });
  }
  const [file] = await download(ana);
  expect(file?.name).toBe("tips.json");
  expect(JSON.parse(String(file!.content))).toEqual({
    assignments: [{ from: first + "T10:00:00.000Z", departments: ["Deli"] }],
    memberships: [{ department: "Deli", from: first, endsBefore: second }],
    shares: [
      { department: "Deli", businessDay: first, cents: 400 },
      { department: "Deli", businessDay: returned, cents: -400 },
    ],
  });
  expect(await download(await seedPerson(db))).toEqual([]);

  registerModulePermissions(workforce.WORKFORCE_PERMISSIONS);
  const day = {
    businessDay: first,
    startAt: first + "T03:00:00.000Z",
    endAt: second + "T03:00:00.000Z",
  };
  const missingPerson = await seedPerson(db, { displayName: "Sam" });
  await withTransaction(db, async (tx) => {
    await workforce.upsertAttendanceQuestion(
      tx,
      {
        personId: missingPerson,
        day,
        shiftKey: "missing",
        kind: "missing-times",
        missingKinds: ["in", "out"],
        openEntryId: null,
        automaticEntryId: null,
        evidenceKeys: [],
      },
      new Date(day.endAt),
      await seedAttendanceDay(tx, day),
    );
    expect(await tips.namedTipShares(tx, firstDay)).not.toHaveProperty("firstMissing");
  });
  const app = new Hono();
  mountReportApi(app, { db, cfg: venue, venueLocale: "es-ES", workforceEnabled: true }, () => {});
  mountManagementAttendanceApi(app, { db, cfg: venue, now: () => new Date() }, () => {});
  for (const role of ["manager", "supervisor"] as const) {
    const [person] = await seedPersons(db, { displayName: role, role });
    const signIn = () =>
      withTransaction(db, (tx) => {
        return startManagementSession(tx, { method: "password", personId: person!.id });
      });
    vi.setSystemTime(new Date("2026-08-06T12:01:00Z"));
    try {
      const session = await signIn();
      const totals = await app.request("/management-api/attendance/totals?month=2026-08", {
        headers: { cookie: MANAGEMENT_COOKIE + "=" + session.token },
      });
      expect(totals.status).toBe(200);
      if (role === "supervisor") expect(await totals.text()).not.toContain('"tips"');
      else
        expect(await totals.json()).toMatchObject({
          people: expect.arrayContaining([expect.objectContaining({ personId: marc, tips: 500 })]),
        });
    } finally {
      vi.useRealTimers();
    }
    const session = await signIn();
    const report = async (query: string) => {
      const res = await app.request("/management-api/reports/" + query, {
        headers: { cookie: MANAGEMENT_COOKIE + "=" + session.token },
      });
      expect(res.status).toBe(200);
      return res.json();
    };
    for (const [query, cents, minutes] of [
      ["daily-close?businessDay=" + first, 200, 60],
      ["period?from=" + first + "&to=" + second, 500, 240],
    ] as const) {
      const body = await report(query);
      if (role === "supervisor") expect(body).not.toHaveProperty("tipShares");
      else
        expect(body).toMatchObject({
          tipShares: {
            missingTimes: 1,
            firstMissing: { personId: missingPerson, date: first },
            unchosen: [],
            rows: expect.arrayContaining([
              expect.objectContaining({ name: "Marc", cents, minutes, department: "Deli" }),
            ]),
          },
        });
    }
    expect(await report("daily-close?businessDay=2026-08-03")).not.toHaveProperty("tipShares");
    if (role === "supervisor") {
      await db
        .update(roles)
        .set({ permissions: ["report.view", "report.export"] })
        .where(eq(roles.builtInKey, role));
      for (const q of [
        "daily-close?businessDay=" + first,
        "period?from=" + first + "&to=" + second,
      ]) {
        const { tipShares } = await report(q);
        expect(tipShares.missingTimes).toBe(1);
        expect(tipShares).not.toHaveProperty("firstMissing");
      }
    }
    if (role === "manager") {
      const daily = "daily-close?businessDay=" + first;
      const written = async () => {
        const res = await app.request("/management-api/reports/" + daily + "&download=true", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + session.token, "Accept-Language": "en" },
        });
        expect(res.status).toBe(200);
        return res.text();
      };
      const workbook = async (from: string, to: string) => {
        const res = await app.request(
          `/management-api/reports/accountant-export?from=${from}&to=${to}`,
          { method: "POST", headers: { cookie: MANAGEMENT_COOKIE + "=" + session.token } },
        );
        expect(res.status).toBe(200);
        return sheetNamed(unzipSync(new Uint8Array(await res.arrayBuffer())), "Propinas");
      };
      expect(await workbook("2026-08-03", "2026-08-03")).toBeUndefined();
      const before = await workbook(first, second);
      expect(before).toBeDefined();
      expect(worksheetRows(before!).slice(1)).toEqual([
        [first, first, "Ana", "Por horas", "2.00", "4.00"],
        [first, first, "Marc", "Por horas", "1.00", "2.00"],
        [second, second, "Marc", "A partes iguales", "3.00", "3.00"],
        [first, second, "Total", "", "", "9.00"],
      ]);
      const original = await written();
      expect(original).toContain("Tips  €6.00");
      await shift(venue.nodeId, sofia, first, "11:30");
      expect(await report(daily)).toMatchObject({
        tipShares: {
          rows: expect.arrayContaining([expect.objectContaining({ name: "Sofia", cents: 200 })]),
        },
      });
      expect(await written()).toBe(original);
      expect(worksheetRows((await workbook(first, second))!)).toContainEqual([
        first,
        first,
        "Sofia",
        "Por horas",
        "1.50",
        "2.00",
      ]);
      expect(worksheetRows((await workbook(returned, returned))!).at(-1)).toEqual([
        returned,
        returned,
        "Total",
        "",
        "",
        "-9.00",
      ]);
      expect(JSON.parse(String((await download(sofia))[0]!.content)).shares).toEqual([
        { department: "Deli", businessDay: first, cents: 200 },
        { department: "Deli", businessDay: returned, cents: -200 },
      ]);
    }
  }
});

async function shift(nodeId: string, personId: string, day: string, until: string, from = "10:00") {
  for (const [entryKind, hour] of [
    ["in", from],
    ["out", until],
  ] as const)
    await appendChainEntries(suite.db, nodeId, [
      {
        origin: jobOrigin("dashboard"),
        recordedByPersonId: personId,
        eventOffsetMinutes: 120,
        extension: { ...attendanceEntry().extension!, authorKind: "worker" },
        personId,
        entryKind,
        eventAt: day + "T" + hour + ":00.000Z",
      },
    ]);
}

it.each(["weekly", "special", "archived"])(
  "limits shared work to deli service even when the other department took no tips: %s",
  async (mode) => {
    const { db } = suite;
    const venue = await seedVenueWithSeries(db);
    const cook = await seedPerson(db, { displayName: "Cook" });
    const clerk = await seedPerson(db, { displayName: "Clerk" });
    const day = "2026-08-04";
    const at = day + "T11:00:00.000Z";
    const [deli, restaurant] = await db
      .insert(departments)
      .values(["Deli", "Restaurant"].map((name) => ({ name, tradingName: name })))
      .returning();
    const departmentId = deli!.id;
    const [menu] = await db.insert(menus).values({ name: "Lunch" }).returning();
    const [period] = await db
      .insert(menuPeriods)
      .values({ name: "Lunch", departmentId, menuId: menu!.id })
      .returning();
    const [season] = await db
      .insert(seasons)
      .values({ name: "Year", startsOn: "01-01" })
      .returning();
    await db.insert(openingHours).values({
      departmentId,
      seasonId: season!.id,
      weekday: 2,
      kind: "period",
      periodId: period!.id,
      startsAt: "12:00",
      endsAt: "16:00",
    });
    for (const person of [cook, clerk]) await shift(venue.nodeId, person, day, "18:00");
    const { orderId } = await seedOpenOrder(db, venue, 1);
    await seedSale(db, venue, {
      invoiceNumber: 1,
      issuedAt: at,
      workingOrderId: orderId,
      receipt: {
        receiptDepartmentId: departmentId,
        receiptTradingName: "Deli",
        receiptPrintsTradingName: false,
      },
      total: "10.00",
      lines: [{ vatRate: "10.00", lineTotal: "10.00" }],
    });
    await seedBillPayment(
      db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "card", applied: "10.00", tip: "18.00", state: "received", at },
    );
    await withTransaction(db, async (tx) => {
      await saveTipChoice(tx, departmentId, day, {
        method: "hours",
        from: day,
        personIds: [cook, clerk],
      });
      const clock = {
        businessDay: day,
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        cutoverChanges: [],
      };
      const read = async () => tips.tipTotals(await tips.readDailyTips(tx, clock, null));
      expect((await read()).find((row) => row.personId === cook)?.minutes).toBe(480);
      await saveTipChoice(tx, restaurant!.id, day, {
        method: "hours",
        from: day,
        personIds: [cook],
      });
      if (mode === "special") {
        await tx.delete(openingHours);
        const [holiday] = await tx
          .insert(specialDays)
          .values({ name: "Holiday", repeatsYearly: true })
          .returning();
        const [date] = await tx
          .insert(specialDayDates)
          .values({ specialDayId: holiday!.id, date: "2026-12-25" })
          .returning();
        await tx.insert(openingHours).values({
          departmentId,
          specialDayDateId: date!.id,
          kind: "closed",
          startsAt: "12:00",
          endsAt: "16:00",
        });
        expect((await read()).find((r) => r.personId === cook)?.minutes).toBe(480);
        await tx.update(specialDayDates).set({ date: "2025-08-04" });
        expect((await read()).find((r) => r.personId === cook)).toBeUndefined();
        await tx.update(specialDayDates).set({ date: "2026-12-25" });
        await tips.saveTipOpenings(tx, clock, day);
        await tx.insert(openingHours).values({
          departmentId,
          seasonId: season!.id,
          weekday: 2,
          kind: "period",
          periodId: period!.id,
          startsAt: "12:00",
          endsAt: "16:00",
        });
        expect((await read()).find((r) => r.personId === cook)?.minutes).toBe(480);
        return;
      }
      if (mode === "archived") {
        await tx
          .update(departments)
          .set({ active: false })
          .where(eq(departments.id, restaurant!.id));
        await tips.saveTipOpenings(tx, clock, day);
        expect((await read()).find((r) => r.personId === cook)?.minutes).toBe(480);
        const entry = (await tx.select().from(workforce.timeEntries)).find(
          (e) => e.personId === cook && e.entryKind === "in",
        )!;
        await tx.insert(workforce.tipAssignments).values({
          entryId: entry.id,
          changes: [
            { at: 0, departments: [departmentId, restaurant!.id], by: cook, recordedAt: at },
          ],
        });
        expect((await read()).find((r) => r.personId === cook)?.minutes).toBe(480);
        return;
      }
      expect(await read()).toEqual(
        expect.arrayContaining([
          { departmentId, personId: cook, minutes: 240, cents: 600 },
          { departmentId, personId: clerk, minutes: 480, cents: 1200 },
        ]),
      );
      await tips.saveTipOpenings(tx, clock, day);
      await tx.update(departments).set({ active: false }).where(eq(departments.id, restaurant!.id));
      await tx.delete(openingHours).where(eq(openingHours.departmentId, departmentId));
      await tips.saveTipOpenings(tx, clock, day);
      expect((await read()).find((row) => row.personId === cook)).toMatchObject({
        minutes: 240,
        cents: 600,
      });
    });
  },
);

it("shares the restaurant's 60 and deli's 24 using the cook's eight and four hours", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const day = "2026-08-04",
    at = day + "T11:00:00.000Z";
  const ana = await seedPerson(db, { displayName: "Ana" }),
    cook = await seedPerson(db, { displayName: "Lucia" }),
    marc = await seedPerson(db, { displayName: "Marc" }),
    sofia = await seedPerson(db, { displayName: "Sofia" });
  await shift(venue.nodeId, ana, day, "18:00");
  await shift(venue.nodeId, cook, day, "20:00", "12:00");
  await shift(venue.nodeId, marc, day, "12:00", "08:00");
  await shift(venue.nodeId, marc, day, "20:00", "16:00");
  await shift(venue.nodeId, sofia, day, "16:00", "08:00");
  const [season] = await db.insert(seasons).values({ name: "Year", startsOn: "01-01" }).returning();
  const [menu] = await db.insert(menus).values({ name: "Lunch" }).returning();
  for (const entry of await db
    .select()
    .from(workforce.timeEntries)
    .where(eq(workforce.timeEntries.personId, marc))) {
    if (entry.entryKind !== "in") continue;
    await db.insert(workforce.tipAssignments).values({
      entryId: entry.id,
      changes: [
        {
          at: 0,
          departments: [entry.eventAt.includes("T08:") ? "deli" : "restaurant"],
          recordedAt: entry.eventAt,
          by: marc,
        },
      ],
    });
  }
  for (const [id, n, tip, startsAt, endsAt, person] of [
    ["restaurant", 1, "60.00", "12:00", "00:00", ana],
    ["deli", 2, "24.00", "10:00", "18:00", sofia],
  ] as const) {
    await db.insert(departments).values({ id, name: id, tradingName: id });
    const [period] = await db
      .insert(menuPeriods)
      .values({ departmentId: id, menuId: menu!.id, name: id })
      .returning();
    await db.insert(openingHours).values({
      departmentId: id,
      seasonId: season!.id,
      weekday: 2,
      kind: "period",
      periodId: period!.id,
      startsAt,
      endsAt,
    });
    const { orderId } = await seedOpenOrder(db, venue, n);
    await seedSale(db, venue, {
      invoiceNumber: n,
      issuedAt: at,
      workingOrderId: orderId,
      receipt: { receiptDepartmentId: id, receiptTradingName: id, receiptPrintsTradingName: false },
      total: "10.00",
      lines: [{ vatRate: "10.00", lineTotal: "10.00" }],
    });
    await seedBillPayment(
      db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "card", applied: "10.00", tip, state: "received", at },
    );
    await withTransaction(db, (tx) =>
      saveTipChoice(tx, id, day, { method: "hours", from: day, personIds: [cook, marc, person] }),
    );
  }
  const totals = tips.tipTotals(
    await tips.readDailyTips(
      db,
      { businessDay: day, timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      null,
    ),
  );
  expect(totals.reduce((sum, row) => sum + row.cents, 0)).toBe(8400);
  expect(totals).toEqual(
    expect.arrayContaining([
      { personId: cook, departmentId: "restaurant", minutes: 480, cents: 2400 },
      { personId: cook, departmentId: "deli", minutes: 240, cents: 600 },
    ]),
  );
});

it.each([false, true])("only service here counts (bar: %s)", async (multiple) => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const ana = await seedPerson(db, { displayName: "Ana" });
  const marc = await seedPerson(db, { displayName: "Marc" });
  const [dept] = await db
    .insert(departments)
    .values({ name: "Deli", tradingName: "Main" })
    .returning();
  const [bar] = multiple
    ? await db.insert(departments).values({ name: "Bar", tradingName: "Bar" }).returning()
    : [];
  const receipt = (department: NonNullable<typeof dept>) => ({
    receiptDepartmentId: department.id,
    receiptTradingName: department.tradingName,
    receiptPrintsTradingName: false,
  });
  const day = "2026-08-04",
    at = day + "T11:00:00.000Z";
  for (const person of [ana, marc]) await shift(venue.nodeId, person, day, "12:00");
  const { orderId } = await seedOpenOrder(db, venue, 1);
  const dish = {
    workingOrderId: orderId,
    name: "Bread",
    descriptions: { "es-ES": "Bread" },
    quantity: 1000,
    unitPriceGross: 100,
    lineTotal: 0,
  };
  const [removed] = await db
    .insert(workingOrderLines)
    .values([
      { ...dish, lineNo: 1, creditedTo: marc },
      { ...dish, lineNo: 2, creditedTo: ana },
      { ...dish, lineNo: 3, lineTotal: 100 },
    ])
    .returning();
  const saleLineId = crypto.randomUUID();
  await seedSale(db, venue, {
    invoiceNumber: 1,
    ...(bar && { receipt: receipt(dept!) }),
    issuedAt: at,
    workingOrderId: orderId,
    total: "1.00",
    lines: [
      { id: saleLineId, vatRate: "10.00", lineTotal: "0.00" },
      { vatRate: "10.00", lineTotal: "1.00" },
    ],
  });
  const lineId = removed!.id;
  await db.insert(saleLineDishes).values({ saleLineId, dishLineId: lineId });
  await db
    .insert(lineServiceCancellations)
    .values({ lineId, quantity: 1000, cancelledAt: at, wasStarted: false, actorId: ana });
  await db.insert(orderEvents).values({
    lineId,
    kind: "dish.cancelled",
    fromOrderId: orderId,
    detail: { voidedQuantity: 1 },
  });
  await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { method: "card", applied: "1.00", tip: "0.00", state: "received", at },
  );
  const other = await seedOpenOrder(db, venue, 2);
  await seedBillPayment(
    db,
    { workingOrderId: other.orderId, deviceId: venue.deviceId },
    { method: "card", applied: "10.00", tip: "6.00", state: "received", at },
  );
  if (bar) {
    const third = await seedOpenOrder(db, venue, 3);
    await db.insert(workingOrderLines).values({
      ...dish,
      workingOrderId: third.orderId,
      lineNo: 1,
      creditedTo: marc,
      lineTotal: 1000,
    });
    await seedBillPayment(
      db,
      { workingOrderId: third.orderId, deviceId: venue.deviceId },
      { method: "card", applied: "10.00", tip: "0.00", state: "received", at },
    );
    for (const [order, department, invoiceNumber] of [
      [other, dept, 2],
      [third, bar, 3],
    ] as const)
      await seedSale(db, venue, {
        invoiceNumber,
        issuedAt: at,
        workingOrderId: order.orderId,
        receipt: receipt(department!),
        total: "10.00",
        lines: [{ vatRate: "10.00", lineTotal: "10.00" }],
      });
  }
  await withTransaction(db, async (tx) => {
    await saveTipChoice(tx, dept!.id, day, { method: "own", from: day, personIds: [ana, marc] });
    const rows = await tips.readDailyTips(
      tx,
      { businessDay: day, timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      null,
    );
    if (multiple) {
      const sheet = await accountantTips(
        tx,
        { businessDay: day, timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
        day,
        "en",
      );
      expect(sheet?.rows).toEqual([
        [
          "First day",
          "Last day",
          "Name",
          "Department",
          "How tips are shared",
          "Hours in the department",
          "Tips (EUR)",
        ],
        [day, day, "Ana", "Deli", "Each waiter keeps their own", null, { number: "6.00" }],
        [day, day, { text: "Total", bold: true }, null, null, null, { number: "6.00", bold: true }],
      ]);
    }
    expect(tips.tipTotals(rows)).toEqual([
      { departmentId: dept!.id, personId: ana, cents: 600, minutes: null },
    ]);
  });
});

it.each([
  { separate: false, together: false, own: true },
  { separate: true, together: false, own: true },
  { separate: true, together: true, own: true },
  { separate: false, together: false },
  { separate: false, together: false, returned: "2026-08-03" },
  { separate: true, together: false },
  { separate: true, together: true },
])(
  "reverses a two-euro pool split three ways (own $own, separate payments $separate, same return day $together, left on $returned)",
  async ({ separate, together, own, returned }) => {
    const { db } = suite;
    const venue = await seedVenueWithSeries(db);
    const { orderId } = await seedOpenOrder(db, venue, 1);
    const [dept] = await db
      .insert(departments)
      .values({ name: "Deli", tradingName: "Main" })
      .returning();
    const first = "2026-08-04",
      second = "2026-08-05",
      last = "2026-08-06";
    const personIds: string[] = [];
    for (const displayName of ["Ana", "Marc", "Sofia", ...(returned ? ["Ben"] : [])]) {
      const id = await seedPerson(db, { displayName });
      personIds.push(id);
      await shift(venue.nodeId, id, (displayName !== "Ben" && returned) || first, "12:00");
    }
    if (returned) {
      const settledAt = returned + "T12:00:00.000Z";
      const sale = { invoiceNumber: 1, issuedAt: settledAt, total: "0.00", lines: [] };
      const ref = { saleId: await seedSale(db, venue, sale) };
      await seedTender(db, ref, { method: "card", amount: "2.00", tipAmount: "2.00", settledAt });
      db.run(sql`insert into returned_rows select id, ${first + "T12:00:00.000Z"} from tenders`);
    }
    const [tender] = db.all<object>(sql`select id as tenderId, sale_id as saleId from tenders`);
    if (own) {
      const served = separate ? (await seedOpenOrder(db, venue, 2)).orderId : orderId;
      await db.insert(workingOrderLines).values(
        personIds.map((creditedTo, i) => ({
          workingOrderId: served,
          lineNo: i + 1,
          creditedTo,
          name: "Bread",
          descriptions: { "es-ES": "Bread" },
          quantity: 1000,
          unitPriceGross: 100,
          lineTotal: 100,
        })),
      );
      if (separate)
        await seedBillPayment(
          db,
          { workingOrderId: served, deviceId: venue.deviceId },
          {
            method: "card",
            applied: "3.00",
            tip: "0.00",
            state: "received",
            at: first + "T12:00:00.000Z",
          },
        );
    }
    const pay = () =>
      seedBillPayment(
        db,
        { workingOrderId: orderId, deviceId: venue.deviceId },
        {
          method: "card",
          applied: "10.00",
          tip: separate ? "1.00" : "2.00",
          state: "received",
          at: first + "T12:00:00.000Z",
        },
      );
    const payment = returned ? null : await pay();
    for (const [day, billPaymentId] of [
      [together ? last : second, payment],
      [last, separate ? await pay() : payment],
    ] as const)
      await db.insert(refunds).values({
        billPaymentId,
        ...tender,
        nodeId: venue.nodeId,
        method: "card",
        manual: true,
        submissionId: crypto.randomUUID(),
        fingerprint: "fixture",
        appliedAmount: 0,
        tipAmount: 100,
        reason: "Return",
        authorizedBy: personIds[0]!,
        requestedBy: personIds[0]!,
        source: "device",
        deviceId: venue.deviceId,
        state: "completed",
        completedAt: day + "T12:00:00.000Z",
      });
    await withTransaction(db, async (tx) => {
      await saveTipChoice(tx, dept!.id, first, {
        method: own ? "own" : returned ? "hours" : "equal",
        from: returned ?? first,
        personIds,
      });
      const read = async (businessDay: string, to = businessDay) =>
        tips
          .tipTotals(
            await tips.readDailyTips(
              tx,
              { businessDay, timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
              null,
              to,
            ),
          )
          .map((row) => row.cents);
      expect(await read(first)).toEqual([67, 67, 66]);
      if (together) expect(await read(last)).toEqual([-67, -67, -66]);
      else {
        expect(await read(second)).toEqual([-34, -33, -33]);
        expect(await read(last)).toEqual([-33, -34, -33]);
      }
      expect(await read(first, last)).toEqual([0, 0, 0]);
    });
  },
);

it("keeps the departments and their hours distinct after one closes", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  const ana = await seedPerson(db, { displayName: "Ana" });
  const day = "2026-08-04";
  const input = {
    businessDay: day,
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [],
  };
  await shift(venue.nodeId, ana, day, "12:00");
  const ids: string[] = [];
  for (const [index, name] of ["Restaurant", "Deli"].entries()) {
    const [dept] = await db.insert(departments).values({ name, tradingName: name }).returning();
    ids.push(dept!.id);
    const { orderId } = await seedOpenOrder(db, venue, index + 1);
    const at = day + "T1" + (index + 1) + ":00:00.000Z";
    await seedBillPayment(
      db,
      { workingOrderId: orderId, deviceId: venue.deviceId },
      { method: "card", applied: "10.00", tip: index ? "3.00" : "5.00", state: "received", at },
    );
    await seedSale(db, venue, {
      invoiceNumber: index + 1,
      issuedAt: at,
      workingOrderId: orderId,
      receipt: {
        receiptDepartmentId: dept!.id,
        receiptTradingName: name,
        receiptPrintsTradingName: false,
      },
      total: "10.00",
      lines: [{ vatRate: "10.00", lineTotal: "10.00" }],
    });
  }
  const read = () => accountantTips(db, input, day, "en");
  const share = (id: string) =>
    withTransaction(db, (tx) =>
      saveTipChoice(tx, id, day, { method: "hours", from: day, personIds: [ana] }),
    );
  await share(ids[1]!);
  expect((await read())?.rows.slice(1, 3).map((row) => row[2])).toEqual(["Ana", "Not shared out"]);
  await share(ids[0]!);
  const before = await read();
  await db.update(departments).set({ active: false }).where(eq(departments.name, "Deli"));
  const after = await read();
  expect(after).toEqual(before);
  expect(after?.rows.slice(1, 3)).toEqual([
    [day, day, "Ana", "Deli", "By hours", { number: "2.00" }, { number: "3.00" }],
    [day, day, "Ana", "Restaurant", "By hours", { number: "2.00" }, { number: "5.00" }],
  ]);
});

it("recomputes the accountant's two euros after a late shift and department correction", async () => {
  const { db } = suite;
  const venue = await seedVenueWithSeries(db);
  registerModulePermissions(workforce.WORKFORCE_PERMISSIONS);
  const [manager, worker] = await seedPersons(db, [
    { displayName: "Manager", role: "manager" },
    { displayName: "Sofia" },
  ]);
  const personId = worker!.id;
  await shift(venue.nodeId, personId, "2026-08-03", "12:00");
  const day = "2026-08-04";
  const at = day + "T11:00:00.000Z";
  const clock = {
    businessDay: day,
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [],
  };
  for (const id of ["Deli", "Bar"]) {
    await db.insert(departments).values({ id, name: id, tradingName: id });
    await withTransaction(db, (tx) =>
      saveTipChoice(tx, id, day, { method: "hours", from: day, personIds: [personId] }),
    );
  }
  const { orderId } = await seedOpenOrder(db, venue, 1);
  await seedSale(db, venue, {
    invoiceNumber: 1,
    issuedAt: at,
    workingOrderId: orderId,
    receipt: {
      receiptDepartmentId: "Deli",
      receiptTradingName: "Deli",
      receiptPrintsTradingName: false,
    },
    total: "10.00",
    lines: [{ vatRate: "10.00", lineTotal: "10.00" }],
  });
  await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: venue.deviceId },
    { method: "card", applied: "10.00", tip: "2.00", state: "received", at },
  );
  const read = async () => (await accountantTips(db, clock, day, "en"))!.rows[1];
  const view = () =>
    withTransaction(db, (tx) =>
      workforce.readAttendanceDay(tx, { personId, date: day, manager: true }),
    );
  const send = async (actor: string, payload: workforce.AttendanceCommandPayload) => {
    const expectedRevision = (await view()).revision;
    return withTransaction(db, (tx) =>
      workforce.executeAttendanceCommand(tx, {
        nodeId: venue.nodeId,
        requestedByPersonId: actor,
        authorizedByPersonId: actor,
        origin: jobOrigin("dashboard"),
        now: new Date("2026-08-06T09:00:00Z"),
        command: { ...payload, commandId: crypto.randomUUID(), expectedRevision },
      }),
    );
  };
  const proposal = await send(manager!.id, {
    action: "propose",
    personId,
    date: day,
    reason: "Missed shift",
    changes: [
      { target: { missingKind: "in" }, at: day + "T10:00:00Z", offsetMinutes: 120 },
      { target: { missingKind: "out" }, at: day + "T12:00:00Z", offsetMinutes: 120 },
    ],
  });
  const unshared = [day, day, "Not shared out", "Deli", null, null, { number: "2.00" }];
  expect(await read()).toEqual(unshared);
  await send(personId, { action: "accept", itemId: proposal.commandId });
  expect(await read()).toEqual([
    day,
    day,
    "Sofia",
    "Deli",
    "By hours",
    { number: "2.00" },
    { number: "2.00" },
  ]);
  const [added] = (await view()).tipShifts!;
  expect(added!.changes).toEqual([{ at: 0, departments: expect.arrayContaining(["Bar", "Deli"]) }]);
  await send(manager!.id, {
    action: "propose",
    personId,
    date: day,
    reason: "",
    changes: [],
    tipEdits: [{ entryId: added!.entryId, changes: [{ at: 0, departments: ["Bar"] }] }],
  });
  expect(await read()).toEqual(unshared);
});
