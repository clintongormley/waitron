import { CORE_MIGRATIONS, personStaffRoles, staffRoles, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seasons, specialDayDates, specialDays } from "@waitron/venue-service";
import {
  absences,
  beforeWaitron,
  readCountryWork,
  ruleProfiles,
  ruleProfileVersions,
  employments,
  employmentTerms,
  setBreakRule,
  WORKFORCE_MIGRATIONS,
} from "@waitron/workforce";
import { expect, it } from "vitest";
import { seedVenueWithStaff } from "../test/seed.js";
import { saveSeasonStaffing, saveSpecialDayStaffing } from "./paint.js";
import { readStaffingYear } from "./year.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const read = (year: number) =>
  withTransaction(suite.db, (tx) => readStaffingYear(tx, year, new Date("2026-12-24T12:00:00Z")));

it("counts today through December with special hours and a full closure", async () => {
  const venue = await seedVenueWithStaff(suite.db);
  const role = await withTransaction(suite.db, async (tx) => {
    const [role] = await tx.insert(staffRoles).values({ name: "Chef" }).returning();
    const area = { kind: "station", id: venue.stationId } as const;
    const block = { staffRoleId: role!.id, headcount: 2, startsAt: "12:00", endsAt: "16:00" };
    await saveSeasonStaffing(tx, venue.seasonId, [
      { area, weekday: 4, blocks: [block] },
      { area, weekday: 5, blocks: [block] },
    ]);
    const [special] = await tx.insert(specialDays).values({ name: "Closing early" }).returning();
    const [date] = await tx
      .insert(specialDayDates)
      .values({ specialDayId: special!.id, date: "2026-12-31" })
      .returning();
    await tx
      .insert(specialDayDates)
      .values({ specialDayId: special!.id, date: "2026-12-25", closedAllDay: true });
    await saveSpecialDayStaffing(tx, special!.id, [
      { area, dateId: date!.id, blocks: [{ ...block, headcount: 1, endsAt: "14:00" }] },
    ]);
    return role!.id;
  });
  expect((await read(2026)).seasons).toMatchObject([
    { start: "2026-12-24", end: "2026-12-31", required: { [role]: 600 } },
  ]);
});

it("splits a season at New Year and changes season on Tuesday 1 June", async () => {
  await seedVenueWithStaff(suite.db);
  await withTransaction(suite.db, async (tx) => {
    await tx.insert(seasons).values({ name: "Winter", startsOn: "11-01" });
  });
  expect((await read(2027)).seasons).toMatchObject([
    { name: "Winter", start: "2027-01-01", end: "2027-05-31" },
    { name: "Summer", start: "2027-06-01", end: "2027-10-31" },
    { name: "Winter", start: "2027-11-01", end: "2027-12-31" },
  ]);
  expect((await read(2025)).seasons).toEqual([]);
  expect((await read(2027)).seasons.map((s) => s.painted)).toEqual([false, false, false]);
});

it("deducts a break only for the position that continues into the touching block", async () => {
  const v = await seedVenueWithStaff(suite.db);
  const role = await withTransaction(suite.db, async (tx) => {
    await setBreakRule(tx, { minutes: 15, overMinutes: 360, counts: false });
    const [role] = await tx.insert(staffRoles).values({ name: "Server" }).returning();
    await saveSeasonStaffing(tx, v.seasonId, [
      {
        area: { kind: "department", id: v.departmentId },
        weekday: 5,
        blocks: [
          { staffRoleId: role!.id, headcount: 2, startsAt: "12:00", endsAt: "16:00" },
          { staffRoleId: role!.id, headcount: 1, startsAt: "16:00", endsAt: "20:00" },
        ],
      },
    ]);
    return role!.id;
  });
  expect((await read(2026)).seasons[0]!.required[role]).toBe(705);
  await withTransaction(suite.db, (tx) =>
    saveSeasonStaffing(tx, v.seasonId, [
      {
        area: { kind: "department", id: v.departmentId },
        weekday: 5,
        blocks: [
          ["09:00", "12:00"],
          ["10:00", "11:00"],
          ["12:00", "16:00"],
        ].map(([startsAt, endsAt]) => ({
          staffRoleId: role,
          headcount: 1,
          startsAt: startsAt!,
          endsAt: endsAt!,
        })),
      },
    ]),
  );
  expect((await read(2026)).seasons[0]!.required[role]).toBe(465);
});

it("splits a May hire by day and uses the same hours only once across two roles", async () => {
  const v = await seedVenueWithStaff(suite.db);
  const [chef, server] = await withTransaction(suite.db, async (tx) => {
    await tx.insert(seasons).values({ name: "Spring", startsOn: "03-01" });
    const roles = await tx
      .insert(staffRoles)
      .values([{ name: "Chef" }, { name: "Server" }])
      .returning();
    await tx
      .insert(personStaffRoles)
      .values(roles.map(({ id }) => ({ personId: v.ana, staffRoleId: id })));
    const [job] = await tx
      .insert(employments)
      .values({
        personId: v.ana,
        startDate: "2027-05-29",
        endDate: "2027-06-02",
      })
      .returning();
    await tx.insert(employmentTerms).values({
      employmentId: job!.id,
      startsOn: job!.startDate,
      fullTime: false,
      minutesPerWeek: 1680,
    });
    const [special] = await tx.insert(specialDays).values({ name: "Opening" }).returning();
    const [date] = await tx
      .insert(specialDayDates)
      .values({ specialDayId: special!.id, date: "2027-06-01" })
      .returning();
    await saveSpecialDayStaffing(tx, special!.id, [
      {
        area: { kind: "station", id: v.stationId },
        dateId: date!.id,
        blocks: roles.map(({ id }, index) => ({
          staffRoleId: id,
          headcount: 1,
          startsAt: "12:00",
          endsAt: index ? "18:00" : "14:00",
        })),
      },
    ]);
    return roles.map(({ id }) => id);
  });
  const result = await read(2027);
  expect(
    result.seasons.map((s) => Object.values(s.contracted ?? {}).reduce((a, b) => a + b, 0)),
  ).toEqual([0, 720, 480]);
  expect(result.hasContracts).toBe(true);
  expect(result.seasons[2]!.contracted).toEqual({ [chef!]: 120, [server!]: 360 });
});

it("deducts booked days once and puts unbooked leave in the season with more spare hours", async () => {
  const v = await seedVenueWithStaff(suite.db);
  const { role, employmentId, profileId } = await withTransaction(suite.db, async (tx) => {
    await tx.insert(seasons).values({ name: "Winter", startsOn: "01-01" });
    const [chef] = await tx.insert(staffRoles).values({ name: "Chef" }).returning();
    const staffRoleId = chef!.id;
    await tx.insert(personStaffRoles).values({ personId: v.ana, staffRoleId });
    const startsOn = "2027-01-01";
    const [job] = await tx
      .insert(employments)
      .values({ personId: v.ana, startDate: startsOn })
      .returning();
    const [profile] = await tx
      .insert(ruleProfiles)
      .values({ name: "Kitchen", nameFolded: "kitchen" })
      .returning();
    const profileId = profile!.id;
    const figures = { ...(await readCountryWork(tx)).profileStart, holidayDays: 12 };
    await tx.insert(ruleProfileVersions).values({ profileId, startsOn, figures });
    await tx.insert(employmentTerms).values({
      employmentId: job!.id,
      startsOn,
      profileId,
      fullTime: false,
      minutesPerWeek: 1680,
    });
    await tx.insert(absences).values({
      personId: v.ana,
      kind: "holiday",
      startsOn: "2027-06-08",
      endsOn: "2027-06-09",
      status: "approved",
    });
    await saveSeasonStaffing(tx, v.seasonId, [
      {
        area: { kind: "station", id: v.stationId },
        weekday: 2,
        blocks: [{ staffRoleId, headcount: 2, startsAt: "12:00", endsAt: "18:00" }],
      },
    ]);
    return { role: staffRoleId, employmentId: job!.id, profileId };
  });
  const result = await read(2027);
  expect(result.seasons.map((s) => s.painted)).toEqual([false, true]);
  expect(result.seasons.map((s) => s.contracted[role])).toEqual([141 * 240, 212 * 240]);

  const later = await read(2029);
  expect(later.seasons.map((s) => s.contracted[role])).toEqual([139 * 240, 214 * 240]);
  await suite.db.insert(employmentTerms).values({
    employmentId,
    profileId,
    startsOn: "2027-06-01",
    fullTime: false,
    minutesPerWeek: 840,
  });
  const shorterSummer = await read(2027);
  expect(shorterSummer.seasons.map((s) => s.contracted[role])).toEqual([141 * 240, 212 * 120]);
});

it("can move a shared cook to service when the other cook only doubles as a porter", async () => {
  const v = await seedVenueWithStaff(suite.db);
  const [cook, server] = await withTransaction(suite.db, async (tx) => {
    const roles = await tx
      .insert(staffRoles)
      .values([{ name: "Cook" }, { name: "Server" }, { name: "Porter" }])
      .returning();
    const startsOn = "2026-12-31";
    const [first, second] = [v.ana, v.marc].sort();
    for (const [personId, other] of [
      [first!, roles[1]!],
      [second!, roles[2]!],
    ] as const) {
      await tx
        .insert(personStaffRoles)
        .values([roles[0]!, other].map((r) => ({ personId, staffRoleId: r.id })));
      const [job] = await tx
        .insert(employments)
        .values({ personId, startDate: startsOn })
        .returning();
      await tx
        .insert(employmentTerms)
        .values({ employmentId: job!.id, startsOn, fullTime: false, minutesPerWeek: 1680 });
    }
    await saveSeasonStaffing(tx, v.seasonId, [
      {
        area: { kind: "station", id: v.stationId },
        weekday: 4,
        blocks: roles.slice(0, 2).map((r, i) => ({
          staffRoleId: r.id,
          headcount: 1,
          startsAt: i ? "13:00" : "12:00",
          endsAt: i ? "15:00" : "14:00",
        })),
      },
    ]);
    return roles.map((r) => r.id);
  });
  expect((await read(2026)).seasons[0]!.contracted).toEqual({ [cook!]: 240, [server!]: 240 });
});

it("keeps all four hours for the only porter when a colleague can cover both other roles", async () => {
  const v = await seedVenueWithStaff(suite.db);
  const porter = await withTransaction(suite.db, async (tx) => {
    const roles = await tx
      .insert(staffRoles)
      .values([{ name: "Bar" }, { name: "Chef" }, { name: "Porter" }])
      .returning();
    const startsOn = "2026-12-31";
    for (const [index, personId] of [v.ana, v.marc].sort().entries()) {
      await tx
        .insert(personStaffRoles)
        .values(roles.slice(0, 3 - index).map((r) => ({ personId, staffRoleId: r.id })));
      const [job] = await tx
        .insert(employments)
        .values({ personId, startDate: startsOn })
        .returning();
      await tx
        .insert(employmentTerms)
        .values({ employmentId: job!.id, startsOn, fullTime: false, minutesPerWeek: 1680 });
    }
    await saveSeasonStaffing(tx, v.seasonId, [
      {
        area: { kind: "station", id: v.stationId },
        weekday: 4,
        blocks: roles.map((r, i) => ({
          staffRoleId: r.id,
          headcount: 1,
          startsAt: "12:00",
          endsAt: ["12:30", "13:00", "15:00"][i]!,
        })),
      },
    ]);
    return roles[2]!.id;
  });
  expect((await read(2026)).seasons[0]!.contracted[porter]).toBe(240);
});

it.each([
  { example: "summer", winterEnd: "16:00", summerEnd: "15:00", expected: [36240, 46560] },
  { example: "split", winterEnd: "15:45", summerEnd: "15:45", expected: [34650, 48150] },
  { example: "shared", winterEnd: "15:15", summerEnd: "15:30", expected: [67680, 97920] },
])(
  "places 80 h of leave per person without taking needed hours ($example)",
  async ({ example, winterEnd, summerEnd, expected }) => {
    const shared = example === "shared";
    const v = await seedVenueWithStaff(suite.db);
    const cook = await withTransaction(suite.db, async (tx) => {
      const [winter] = await tx
        .insert(seasons)
        .values({ name: "Winter", startsOn: "01-01" })
        .returning();
      const roles = await tx
        .insert(staffRoles)
        .values([{ name: "Cook" }, { name: "Waiter" }])
        .returning();
      const startsOn = "2027-01-01";
      const [profile] = await tx
        .insert(ruleProfiles)
        .values({ name: "Team", nameFolded: "team" })
        .returning();
      const profileId = profile!.id;
      await tx.insert(ruleProfileVersions).values({
        profileId,
        startsOn,
        figures: { ...(await readCountryWork(tx)).profileStart, holidayDays: 20 },
      });
      for (const [i, personId] of [v.ana, v.marc].entries()) {
        await tx
          .insert(personStaffRoles)
          .values({ personId, staffRoleId: roles[shared ? 0 : i]!.id });
        const [job] = await tx
          .insert(employments)
          .values({ personId, startDate: startsOn })
          .returning();
        await tx.insert(employmentTerms).values({
          employmentId: job!.id,
          startsOn,
          profileId,
          fullTime: false,
          minutesPerWeek: 1680,
        });
      }
      for (const season of [winter!.id, v.seasonId]) {
        const summer = season === v.seasonId;
        await saveSeasonStaffing(
          tx,
          season,
          Array.from({ length: 7 }, (_, i) => ({
            area: { kind: "station" as const, id: v.stationId },
            weekday: i,
            blocks: roles.slice(0, summer || shared ? 2 : 1).map((r, index) => ({
              staffRoleId: shared ? roles[0]!.id : r.id,
              headcount: 1,
              startsAt: "12:00",
              endsAt: index ? "16:00" : summer ? summerEnd : winterEnd,
            })),
          })),
        );
      }
      return roles[0]!.id;
    });
    const result = await read(2027);
    expect(result.seasons.map((s) => s.contracted[cook])).toEqual(expected);
  },
);

it("keeps the last business day on screen after midnight on New Year’s Eve", async () => {
  await seedVenueWithStaff(suite.db);
  const result = await withTransaction(suite.db, (tx) =>
    readStaffingYear(tx, 2026, new Date("2027-01-01T00:30:00Z")),
  );
  expect(result.today).toBe("2026-12-31");
  expect(result.seasons[0]?.start).toBe("2026-12-31");
});

it("keeps the original carry after leave is taken and shows people in a past year without seasons", async () => {
  const { ana } = await seedVenueWithStaff(suite.db);
  const startsOn = "2025-01-01";
  const [job] = await suite.db
    .insert(employments)
    .values({ personId: ana, startDate: startsOn })
    .returning();
  const employmentId = job!.id;
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Kitchen", nameFolded: "kitchen" })
    .returning();
  const profileId = profile!.id;
  const country = await withTransaction(suite.db, readCountryWork);
  await suite.db.insert(ruleProfileVersions).values({
    profileId,
    startsOn,
    figures: {
      ...country.profileStart,
      holidayDays: 12,
      fullTimeYearMinutes: 1800 * 60,
      maxAdditionalYearBasisPoints: 2000,
    },
  });
  await suite.db
    .insert(employmentTerms)
    .values({ employmentId, startsOn, profileId, fullTime: false, minutesPerWeek: 1680 });
  await suite.db.insert(beforeWaitron).values({ employmentId, countFrom: startsOn });
  await suite.db.insert(absences).values(
    ["2025-06-02", "2026-06-02", "2026-12-29"].map((day) => ({
      personId: ana,
      kind: "holiday" as const,
      startsOn: day,
      endsOn: day,
      status: "approved" as const,
    })),
  );
  expect(await read(2025)).toMatchObject({
    today: "2026-12-24",
    seasons: [],
    people: [
      {
        personId: ana,
        name: expect.stringMatching(/^Ana /),
        holidays: { used: 1, total: 12, carried: 0 },
      },
    ],
  });
  expect((await read(2026)).people).toMatchObject([
    {
      personId: ana,
      holidays: { used: 2, total: 12, carried: 11 },
      contractMinutes: (1260 - 11 * 4) * 60,
      limitMinutes: 252 * 60,
    },
  ]);
  expect((await read(2027)).people).toMatchObject([
    { personId: ana, holidays: { used: 0, total: 12, carried: 0 } },
  ]);
});

it("prorates the full-time allowance and the part-time contract limit from July", async () => {
  const { ana, marc } = await seedVenueWithStaff(suite.db);
  const startsOn = "2027-07-01";
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Service", nameFolded: "service" })
    .returning();
  const profileId = profile!.id;
  const { profileStart } = await withTransaction(suite.db, readCountryWork);
  const figures = {
    ...profileStart,
    fullTimeYearMinutes: 1800 * 60,
    yearToleranceBasisPoints: 1000,
    maxAdditionalYearBasisPoints: 2000,
  };
  await suite.db.insert(ruleProfileVersions).values([
    { profileId, startsOn, figures },
    { profileId, startsOn: "2027-09-10", figures: { ...figures, minRestMinutes: 780 } },
  ]);
  for (const personId of [ana, marc]) {
    const [job] = await suite.db
      .insert(employments)
      .values({ personId, startDate: startsOn })
      .returning();
    await suite.db.insert(employmentTerms).values({
      employmentId: job!.id,
      startsOn,
      profileId,
      fullTime: personId === ana,
      minutesPerWeek: personId === ana ? 2400 : 1800,
    });
  }
  expect((await read(2027)).people).toMatchObject([
    { personId: ana, contractMinutes: 900 * 60, limitMinutes: 90 * 60 },
    { personId: marc, contractMinutes: 675 * 60, limitMinutes: 135 * 60 },
  ]);

  const [spring] = await suite.db
    .insert(employments)
    .values({
      personId: ana,
      startDate: "2027-03-01",
      endDate: "2027-04-30",
    })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: spring!.id,
    startsOn: "2027-03-01",
    profileId,
    fullTime: true,
    minutesPerWeek: 2400,
  });
  expect((await read(2027)).people[0]).toMatchObject({
    personId: ana,
    contractMinutes: 1200 * 60,
    limitMinutes: 120 * 60,
  });
});

it("keeps the earlier full-time allowance after switching to part time", async () => {
  const { ana } = await seedVenueWithStaff(suite.db);
  const startsOn = "2026-01-01";
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Bar", nameFolded: "bar" })
    .returning();
  const { profileStart } = await withTransaction(suite.db, readCountryWork);
  const figures = {
    ...profileStart,
    fullTimeYearMinutes: 1800 * 60,
    yearToleranceBasisPoints: 1000,
    maxAdditionalYearBasisPoints: 2000,
  };
  await suite.db.insert(ruleProfileVersions).values({ profileId: profile!.id, startsOn, figures });
  const [job] = await suite.db
    .insert(employments)
    .values({ personId: ana, startDate: startsOn })
    .returning();
  const terms = { employmentId: job!.id, profileId: profile!.id };
  await suite.db.insert(employmentTerms).values([
    { ...terms, startsOn, fullTime: true, minutesPerWeek: 2400 },
    { ...terms, startsOn: "2026-07-01", fullTime: false, minutesPerWeek: 1800 },
  ]);
  await suite.db.insert(beforeWaitron).values({ employmentId: job!.id, countFrom: startsOn });
  expect((await read(2026)).people[0]).toMatchObject({
    contractMinutes: (900 + 675) * 60,
    limitMinutes: (90 + 135) * 60,
  });
});

it("keeps the original deadline for time brought forward and distinguishes paid extras", async () => {
  const { ana, marc } = await seedVenueWithStaff(suite.db);
  const startsOn = "2026-01-01";
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Bar", nameFolded: "bar" })
    .returning();
  const { profileStart } = await withTransaction(suite.db, readCountryWork);
  await suite.db
    .insert(ruleProfileVersions)
    .values({ profileId: profile!.id, startsOn, figures: profileStart });
  for (const personId of [ana, marc]) {
    const [job] = await suite.db
      .insert(employments)
      .values({ personId, startDate: startsOn })
      .returning();
    const employmentId = job!.id;
    await suite.db.insert(employmentTerms).values({
      employmentId,
      startsOn,
      profileId: personId === ana ? profile!.id : null,
      fullTime: true,
      minutesPerWeek: 2400,
    });
    await suite.db.insert(beforeWaitron).values({
      employmentId,
      countFrom: personId === ana ? "2026-12-01" : "2026-01-08",
      workedMinutes: personId === ana ? 600 : 2500,
      ...(personId === ana && { owedMinutes: 120, owedBy: "2027-01-31" }),
    });
  }
  expect((await read(2026)).people).toMatchObject([
    {
      personId: ana,
      ordinaryMinutes: 600,
      extraMinutes: 0,
      balance: { totalMinutes: 120, owed: [{ minutes: 120, by: "2027-01-31" }] },
    },
    { personId: marc, ordinaryMinutes: 2400, extraMinutes: 100, balance: null },
  ]);
});
