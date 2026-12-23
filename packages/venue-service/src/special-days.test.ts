import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildMenuDocument, createMenu, menuDocumentHash, publishMenu } from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  dayCutoverChanges,
  specialDayDates,
  specialDays,
  withTransaction,
  type Database,
  type Transaction,
  openingHours,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { targetSeasons } from "./season-weeks.js";
import { replaceMenuWeek, resolveDepartmentService, saveMenuPeriod } from "./menu-timetable.js";
import { configureZone, createDepartment } from "./operations.js";
import {
  deleteSpecialDay,
  listSpecialDays,
  readSpecialDay,
  saveSpecialDay,
  type SpecialDayDetail,
} from "./special-days.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});
beforeEach(async () => {
  await seedPerson(suite.db, { id: "person-1", displayName: "Test person-1" });
});

let db: Database;
beforeAll(() => {
  db = suite.db;
});
const scoped = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(db, fn);
const AT = new Date("2030-10-07T10:00:00Z");

async function venue() {
  await seedVenue(db, {
    name: `Venue ${randomUUID()}`,
    invoiceLocales: ["es-ES"],
    timeZone: "Europe/Madrid",
    dayCutover: "06:00",
  });
  const zone = await seedZone(db, { name: "Dining room", displayOrder: 0 });
  return scoped(async (tx) => {
    const restaurant = (await createDepartment(tx, { name: "Restaurant", orderStart: "table" })).id;
    const bar = (await createDepartment(tx, { name: "Bar", orderStart: "counter" })).id;
    await configureZone(tx, { zoneId: zone!.id, departmentId: restaurant });
    const period = async (departmentId: string, name: string) => {
      const menuId = (await createMenu(tx, { name: `${name}` })).id;
      const { document } = await buildMenuDocument(tx, menuId);
      await publishMenu(tx, menuId, menuDocumentHash(document), "person-1");
      return (await saveMenuPeriod(tx, departmentId, { name, menuId, staffMenuIds: [] })).id;
    };
    return {
      restaurant,
      bar,
      sala: zone!.id,
      lunch: await period(restaurant, "Lunch"),
      dinner: await period(restaurant, "Dinner"),
      drinks: await period(bar, "Drinks"),
    };
  });
}
type Venue = Awaited<ReturnType<typeof venue>>;

const save = (id: string | null, input: unknown, at = AT, revision = 1) =>
  scoped((tx) => saveSpecialDay(tx, id, input, at, revision));
const read = (id: string) => scoped((tx) => readSpecialDay(tx, id, AT));
const refusal = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return {
      code: (error as { code?: string }).code,
      params: (error as { params?: object }).params,
    };
  }
  throw new Error("expected a refusal");
};

const december = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `2030-12-${String(from + i).padStart(2, "0")}`);
const dates = (days: readonly string[]) => days.map((date) => ({ date, closedAllDay: false }));

it("a closed department stretch on a date is a closed opening_hours row without a period", async () => {
  const v = await venue();
  const saved = await save(null, {
    name: "Afternoon closure",
    repeatsYearly: false,
    dates: dates(["2030-12-20"]),
    paint: [
      {
        departmentId: v.restaurant,
        date: "2030-12-20",
        ranges: [{ periodId: null, startsAt: "16:00", endsAt: "18:00" }],
      },
    ],
  });
  const [date] = await db
    .select()
    .from(specialDayDates)
    .where(eq(specialDayDates.specialDayId, saved.id));
  expect(
    await db
      .select({
        departmentId: openingHours.departmentId,
        zoneId: openingHours.zoneId,
        specialDayDateId: openingHours.specialDayDateId,
        kind: openingHours.kind,
        periodId: openingHours.periodId,
        startsAt: openingHours.startsAt,
        endsAt: openingHours.endsAt,
      })
      .from(openingHours),
  ).toEqual([
    {
      departmentId: v.restaurant,
      zoneId: null,
      specialDayDateId: date!.id,
      kind: "closed",
      periodId: null,
      startsAt: "16:00:00",
      endsAt: "18:00:00",
    },
  ]);
});

async function christmasDinners(v: Venue) {
  const days = december(14, 23);
  return save(null, {
    name: "Christmas company dinners",
    repeatsYearly: false,
    dates: dates(days),
    paint: days.flatMap((date, i) => [
      {
        departmentId: v.restaurant,
        date,
        ranges: [
          { periodId: v.dinner, startsAt: "19:00", endsAt: `2${i % 4}:00` },
          { periodId: null, startsAt: "23:00", endsAt: "23:30" },
        ],
      },
      {
        departmentId: v.bar,
        date,
        ranges: [{ periodId: v.drinks, startsAt: "18:00", endsAt: `0${i % 3}:30` }],
      },
    ]),
    zonePaint: [
      {
        zoneId: v.sala,
        date: days[0],
        ranges: [{ kind: "open", startsAt: "12:00", endsAt: "13:00" }],
      },
    ],
  });
}

const paintOf = (detail: SpecialDayDetail, departmentId: string) =>
  detail.paint.filter((entry) => entry.departmentId === departmentId);
const dateRows = (specialDayId: string) =>
  db
    .select({ id: specialDayDates.id, date: specialDayDates.date })
    .from(specialDayDates)
    .where(eq(specialDayDates.specialDayId, specialDayId));

describe("saveSpecialDay", () => {
  it("keeps every date row and paint the request did not edit", async () => {
    const v = await venue();
    const before = await christmasDinners(v);
    const rowsBefore = await dateRows(before.id);
    expect(rowsBefore).toHaveLength(10);
    const edited = [{ periodId: v.lunch, startsAt: "13:00", endsAt: "16:30" }];

    const after = await save(before.id, {
      name: "Christmas company dinners",
      repeatsYearly: false,
      dates: dates(december(14, 24)),
      paint: [{ departmentId: v.restaurant, date: "2030-12-20", ranges: edited }],
    });

    expect(paintOf(after, v.bar)).toEqual(paintOf(before, v.bar));
    expect(paintOf(after, v.bar)).toHaveLength(10);
    expect(paintOf(after, v.restaurant).filter((entry) => entry.date !== "2030-12-20")).toEqual(
      paintOf(before, v.restaurant).filter((entry) => entry.date !== "2030-12-20"),
    );
    expect(paintOf(after, v.restaurant).find((entry) => entry.date === "2030-12-20")).toEqual({
      departmentId: v.restaurant,
      date: "2030-12-20",
      ranges: edited,
    });
    expect(after.zonePaint).toEqual(before.zonePaint);
    const rowsAfter = await dateRows(before.id);
    expect(rowsAfter).toHaveLength(11);
    for (const row of rowsBefore) expect(rowsAfter).toContainEqual(row);
    expect(await read(before.id)).toEqual(after);
  });

  it("deletes a removed date with its paint, and changes a kept date's Closed tick", async () => {
    const v = await venue();
    const before = await christmasDinners(v);
    const removed = (await dateRows(before.id)).find((row) => row.date === "2030-12-14")!;
    const after = await save(before.id, {
      name: "Christmas company dinners",
      repeatsYearly: false,
      dates: [...dates(december(15, 23)).slice(1), { date: "2030-12-15", closedAllDay: true }],
    });
    expect(after.dates).toContainEqual({ date: "2030-12-15", closedAllDay: true });
    expect(after.dates.map((entry) => entry.date)).not.toContain("2030-12-14");
    expect(after.paint.some((entry) => entry.date === "2030-12-14")).toBe(false);
    expect(after.zonePaint).toEqual([]);
    expect(
      await db.select().from(openingHours).where(eq(openingHours.specialDayDateId, removed.id)),
    ).toEqual([]);
    expect(
      await db.select().from(openingHours).where(eq(openingHours.specialDayDateId, removed.id)),
    ).toEqual([]);
  });

  it("clears one department's paint on a date given empty ranges", async () => {
    const v = await venue();
    const before = await christmasDinners(v);
    const after = await save(before.id, {
      name: "Christmas company dinners",
      repeatsYearly: false,
      dates: dates(december(14, 23)),
      paint: [{ departmentId: v.bar, date: "2030-12-14", ranges: [] }],
    });
    expect(paintOf(after, v.bar).map((entry) => entry.date)).toEqual(december(15, 23));
    expect(paintOf(after, v.restaurant)).toEqual(paintOf(before, v.restaurant));
  });

  it("refuses a date another special day holds, naming it", async () => {
    const v = await venue();
    const other = await christmasDinners(v);
    expect(
      await refusal(
        save(null, {
          name: "Christmas Eve",
          repeatsYearly: false,
          dates: dates(["2030-12-18"]),
        }),
      ),
    ).toEqual({
      code: "special_day.date_taken",
      params: { date: "2030-12-18", specialDayId: other.id, name: "Christmas company dinners" },
    });
  });

  it("a repeating date collides with a one-off date only from its first year", async () => {
    await venue();
    const oneOff = await save(null, {
      name: "Dinner 2031",
      repeatsYearly: false,
      dates: dates(["2031-12-24"]),
    });
    expect(
      await refusal(
        save(null, { name: "Christmas Eve", repeatsYearly: true, dates: dates(["2030-12-24"]) }),
      ),
    ).toEqual({
      code: "special_day.date_taken",
      params: { date: "2031-12-24", specialDayId: oneOff.id, name: "Dinner 2031" },
    });
    const later = await save(null, {
      name: "Christmas Eve",
      repeatsYearly: true,
      dates: dates(["2032-12-24"]),
    });
    expect(later.dates).toEqual([{ date: "2032-12-24", closedAllDay: false }]);
  });

  it("turning a special day repeating rechecks its kept dates", async () => {
    await venue();
    const oneOff = await save(null, {
      name: "Dinner 2031",
      repeatsYearly: false,
      dates: dates(["2031-12-24"]),
    });
    const nochebuena = await save(null, {
      name: "Christmas Eve",
      repeatsYearly: false,
      dates: dates(["2030-12-24"]),
    });
    expect(
      await refusal(
        save(nochebuena.id, {
          name: "Christmas Eve",
          repeatsYearly: true,
          dates: dates(["2030-12-24"]),
        }),
      ),
    ).toEqual({
      code: "special_day.date_taken",
      params: { date: "2031-12-24", specialDayId: oneOff.id, name: "Dinner 2031" },
    });
  });

  it("names need not be unique", async () => {
    await venue();
    const first = await save(null, {
      name: "Viernes Santo",
      repeatsYearly: false,
      dates: dates(["2026-04-03"]),
    });
    const second = await save(null, {
      name: "Viernes Santo",
      repeatsYearly: false,
      dates: dates(["2027-03-26"]),
    });
    expect(second.id).not.toBe(first.id);
    expect(second.name).toBe(first.name);
  });

  it("refuses one date twice in the input, and two dates a repeating day lands on together", async () => {
    await venue();
    expect(
      await refusal(
        save(null, {
          name: "Twice",
          repeatsYearly: false,
          dates: dates(["2030-12-24", "2030-12-24"]),
        }),
      ),
    ).toEqual({
      code: "special_day.invalid",
      params: { field: "dates.1.date", reason: "overlap" },
    });
    expect(
      await refusal(
        save(null, {
          name: "Twice",
          repeatsYearly: true,
          dates: dates(["2030-12-24", "2031-12-24"]),
        }),
      ),
    ).toEqual({
      code: "special_day.invalid",
      params: { field: "dates.1.date", reason: "overlap" },
    });
  });

  it.each([
    [
      "overlap",
      [
        { periodId: null, startsAt: "12:00", endsAt: "14:00" },
        { periodId: null, startsAt: "13:00", endsAt: "15:00" },
      ],
    ],
    ["step", [{ periodId: null, startsAt: "12:10", endsAt: "14:00" }]],
    ["empty", [{ periodId: null, startsAt: "12:00", endsAt: "12:00" }]],
  ])("refuses paint ranges by shape: %s", async (reason, ranges) => {
    const v = await venue();
    expect(
      await refusal(
        save(null, {
          name: "Shape",
          repeatsYearly: false,
          dates: dates(["2030-12-24"]),
          paint: [{ departmentId: v.restaurant, date: "2030-12-24", ranges }],
        }),
      ),
    ).toEqual({ code: "special_day.invalid", params: { field: "paint.0.ranges", reason } });
  });

  it("refuses two paint entries for one department and date, and paint for a date it lacks", async () => {
    const v = await venue();
    const entry = {
      departmentId: v.restaurant,
      date: "2030-12-24",
      ranges: [{ periodId: null, startsAt: "12:00", endsAt: "14:00" }],
    };
    const input = { name: "Dup", repeatsYearly: false, dates: dates(["2030-12-24"]) };
    expect(await refusal(save(null, { ...input, paint: [entry, entry] }))).toEqual({
      code: "special_day.invalid",
      params: { field: "paint.1", reason: "overlap" },
    });
    expect(
      await refusal(save(null, { ...input, paint: [{ ...entry, date: "2030-12-25" }] })),
    ).toEqual({ code: "special_day.invalid", params: { field: "paint.0.date" } });
    const zone = { zoneId: v.sala, date: "2030-12-24", ranges: [] };
    expect(await refusal(save(null, { ...input, zonePaint: [zone, zone] }))).toEqual({
      code: "special_day.invalid",
      params: { field: "zonePaint.1", reason: "overlap" },
    });
  });

  it("refuses a period of another department", async () => {
    const v = await venue();
    expect(
      await refusal(
        save(null, {
          name: "Wrong period",
          repeatsYearly: false,
          dates: dates(["2030-12-24"]),
          paint: [
            {
              departmentId: v.restaurant,
              date: "2030-12-24",
              ranges: [{ periodId: v.drinks, startsAt: "12:00", endsAt: "14:00" }],
            },
          ],
        }),
      ),
    ).toEqual({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.0.periodId", departmentId: v.restaurant },
    });
  });

  it("names a refused range by its place in the request, not in changeover order", async () => {
    const v = await venue();
    const input = (date: string, ranges: unknown[]) => ({
      name: "Order",
      repeatsYearly: false,
      dates: dates([date]),
      paint: [{ departmentId: v.restaurant, date, ranges }],
    });
    expect(
      await refusal(
        save(
          null,
          input("2030-12-24", [
            { periodId: v.lunch, startsAt: "14:00", endsAt: "16:00" },
            { periodId: v.drinks, startsAt: "12:00", endsAt: "14:00" },
          ]),
        ),
      ),
    ).toEqual({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.1.periodId", departmentId: v.restaurant },
    });
    expect(
      await refusal(
        save(
          null,
          input("2026-03-28", [
            { periodId: v.dinner, startsAt: "05:00", endsAt: "05:30" },
            { periodId: v.dinner, startsAt: "02:15", endsAt: "04:00" },
          ]),
          new Date("2026-01-10"),
        ),
      ),
    ).toEqual({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.1.startsAt", reason: "clock_skips", date: "2026-03-28" },
    });
  });

  it("refuses a zone paint kind it does not know", async () => {
    const v = await venue();
    expect(
      await refusal(
        save(null, {
          name: "Kind",
          repeatsYearly: false,
          dates: dates(["2030-12-24"]),
          zonePaint: [
            {
              zoneId: v.sala,
              date: "2030-12-24",
              ranges: [{ kind: "shut", startsAt: "12:00", endsAt: "14:00" }],
            },
          ],
        }),
      ),
    ).toEqual({ code: "special_day.invalid", params: { field: "zonePaint.0.ranges.0.kind" } });
  });

  it.each([
    ["name", { name: "  " }],
    ["repeatsYearly", { repeatsYearly: "yes" }],
    ["dates.0.date", { dates: [{ date: "2030-02-30", closedAllDay: false }] }],
    ["dates.0.closedAllDay", { dates: [{ date: "2030-12-24" }] }],
    ["dates", { dates: "2030-12-24" }],
    ["dates.0", { dates: ["2030-12-24"] }],
    ["paint", { paint: {} }],
    ["paint.0.departmentId", { paint: [{ departmentId: "bar", date: "2030-12-24", ranges: [] }] }],
    [
      "paint.0.ranges.0.periodId",
      {
        paint: [
          {
            departmentId: randomUUID(),
            date: "2030-12-24",
            ranges: [{ periodId: "lunch", startsAt: "12:00", endsAt: "14:00" }],
          },
        ],
      },
    ],
    [
      "paint.0.ranges.0.startsAt",
      {
        paint: [
          {
            departmentId: randomUUID(),
            date: "2030-12-24",
            ranges: [{ periodId: null, startsAt: "noon", endsAt: "14:00" }],
          },
        ],
      },
    ],
  ])("refuses a malformed %s", async (field, change) => {
    await venue();
    expect(
      await refusal(
        save(null, {
          name: "Malformed",
          repeatsYearly: false,
          dates: dates(["2030-12-24"]),
          ...change,
        }),
      ),
    ).toEqual({ code: "special_day.invalid", params: { field } });
  });

  it("refuses an input that is not an object", async () => {
    await venue();
    expect(await refusal(save(null, ["Christmas Eve"]))).toEqual({
      code: "special_day.invalid",
      params: { field: "input" },
    });
  });

  it("refuses a one-off date a repeating special day reaches in a later year", async () => {
    await venue();
    const every = await save(null, {
      name: "Christmas Eve",
      repeatsYearly: true,
      dates: dates(["2030-12-24"]),
    });
    expect(
      await refusal(
        save(null, { name: "Dinner", repeatsYearly: false, dates: dates(["2033-12-24"]) }),
      ),
    ).toEqual({
      code: "special_day.date_taken",
      params: { date: "2033-12-24", specialDayId: every.id, name: "Christmas Eve" },
    });
  });

  it("saves and reads a special day with no dates, and clears a zone's paint given empty ranges", async () => {
    const v = await venue();
    expect(await save(null, { name: "No dates", repeatsYearly: false, dates: [] })).toMatchObject({
      name: "No dates",
      dates: [],
      paint: [],
      zonePaint: [],
    });
    const [season] = await scoped((tx) => targetSeasons(tx, undefined));
    const [week] = await db
      .insert(openingHours)
      .values({
        zoneId: v.sala,
        seasonId: season!.id,
        weekday: 2,
        kind: "closed",
        startsAt: "23:00:00",
        endsAt: "02:00:00",
      })
      .returning();
    const before = await christmasDinners(v);
    const after = await save(before.id, {
      name: "Christmas company dinners",
      repeatsYearly: false,
      dates: dates(december(14, 23)),
      zonePaint: [{ zoneId: v.sala, date: "2030-12-14", ranges: [] }],
    });
    expect(after.zonePaint).toEqual([]);
    expect(after.paint).toEqual(before.paint);
    expect(await db.select().from(openingHours).where(eq(openingHours.id, week!.id))).toEqual([
      week,
    ]);
  });

  it("stores touching paint of one period, or of Closed, as one range, and of two periods as two", async () => {
    const v = await venue();
    const saved = await save(null, {
      name: "Touching",
      repeatsYearly: false,
      dates: dates(["2030-12-24", "2030-12-25"]),
      paint: [
        {
          departmentId: v.restaurant,
          date: "2030-12-24",
          ranges: [
            { periodId: v.lunch, startsAt: "12:00", endsAt: "14:00" },
            { periodId: v.lunch, startsAt: "14:00", endsAt: "16:00" },
            { periodId: v.dinner, startsAt: "16:00", endsAt: "18:00" },
          ],
        },
        {
          departmentId: v.restaurant,
          date: "2030-12-25",
          ranges: [
            { periodId: null, startsAt: "12:00", endsAt: "14:00" },
            { periodId: null, startsAt: "14:00", endsAt: "16:00" },
          ],
        },
      ],
    });
    expect(saved.paint).toEqual([
      {
        departmentId: v.restaurant,
        date: "2030-12-24",
        ranges: [
          { periodId: v.lunch, startsAt: "12:00", endsAt: "16:00" },
          { periodId: v.dinner, startsAt: "16:00", endsAt: "18:00" },
        ],
      },
      {
        departmentId: v.restaurant,
        date: "2030-12-25",
        ranges: [{ periodId: null, startsAt: "12:00", endsAt: "16:00" }],
      },
    ]);
  });

  it("stores touching zone paint of one kind as one range, and of two kinds as two", async () => {
    const v = await venue();
    const saved = await save(null, {
      name: "Touching zone",
      repeatsYearly: false,
      dates: dates(["2030-12-24"]),
      zonePaint: [
        {
          zoneId: v.sala,
          date: "2030-12-24",
          ranges: [
            { kind: "closed", startsAt: "12:00", endsAt: "14:00" },
            { kind: "closed", startsAt: "14:00", endsAt: "16:00" },
            { kind: "open", startsAt: "16:00", endsAt: "18:00" },
          ],
        },
      ],
    });
    expect(saved.zonePaint).toEqual([
      {
        zoneId: v.sala,
        date: "2030-12-24",
        ranges: [
          { kind: "closed", startsAt: "12:00", endsAt: "16:00" },
          { kind: "open", startsAt: "16:00", endsAt: "18:00" },
        ],
      },
    ]);
  });

  it("saves without the clock-skip check when the venue's clock cannot be read", async () => {
    const v = await venue();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Mars/Base"}) where module = 'business_day'`,
    );
    const saved = await save(
      null,
      {
        name: "Clock change",
        repeatsYearly: false,
        dates: dates(["2026-03-28"]),
        paint: [
          {
            departmentId: v.restaurant,
            date: "2026-03-28",
            ranges: [{ periodId: v.dinner, startsAt: "02:15", endsAt: "04:00" }],
          },
        ],
      },
      new Date("2026-01-10"),
    );
    expect(saved.paint).toEqual([
      {
        departmentId: v.restaurant,
        date: "2026-03-28",
        ranges: [{ periodId: v.dinner, startsAt: "02:15", endsAt: "04:00" }],
      },
    ]);
  });

  it("a Closed range on a season week is still refused by the week's own parser", async () => {
    const v = await venue();
    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      slots: weekday === 2 ? [{ periodId: null, startsAt: "12:00", endsAt: "14:00" }] : [],
    }));
    expect(await refusal(scoped((tx) => replaceMenuWeek(tx, v.restaurant, week, AT, 1)))).toEqual({
      code: "menu_timetable.invalid",
      params: { field: "days.2.slots.0.periodId" },
    });
  });

  it.each([
    ["department", "department.not_found", { departmentId: "" }],
    ["zone", "service_zone.not_found", { zoneId: "" }],
  ])("refuses paint for a %s that does not exist, writing nothing", async (_kind, code, params) => {
    const v = await venue();
    const before = await christmasDinners(v);
    const missing = randomUUID();
    const ranges = [{ periodId: null, startsAt: "12:00", endsAt: "14:00" }];
    const zoneRanges = [{ kind: "closed", startsAt: "12:00", endsAt: "14:00" }];
    const input = {
      name: "Renamed",
      repeatsYearly: false,
      dates: dates(december(10, 12)),
      paint: [
        { departmentId: v.bar, date: "2030-12-10", ranges },
        ...("departmentId" in params
          ? [{ departmentId: missing, date: "2030-12-11", ranges }]
          : []),
      ],
      zonePaint:
        "zoneId" in params ? [{ zoneId: missing, date: "2030-12-11", ranges: zoneRanges }] : [],
    };
    const key = Object.keys(params)[0]!;
    expect(await refusal(save(before.id, input))).toEqual({
      code,
      params: { [key]: missing },
    });
    expect(await read(before.id)).toEqual(before);
  });

  it("refuses a stale clock revision, writing nothing", async () => {
    const v = await venue();
    const before = await christmasDinners(v);
    const input = { name: "Renamed", repeatsYearly: false, dates: dates(["2030-12-01"]) };
    expect(await refusal(save(before.id, input, AT, 2))).toEqual({
      code: "hours.clock_changed",
      params: {},
    });
    expect(await refusal(save(null, input, AT, 2))).toEqual({
      code: "hours.clock_changed",
      params: {},
    });
    expect(await read(before.id)).toEqual(before);
    expect(await db.select().from(specialDays)).toHaveLength(1);
  });

  it("refuses an id it does not hold", async () => {
    await venue();
    const missing = randomUUID();
    const input = { name: "Nope", repeatsYearly: false, dates: dates(["2030-12-01"]) };
    expect(await refusal(save(missing, input))).toEqual({
      code: "special_day.not_found",
      params: { specialDayId: missing },
    });
  });

  describe("clock skips (Europe/Madrid, changeover 06:00)", () => {
    const skipping = (date: string, repeatsYearly: boolean, v: Venue) => ({
      name: "Clock change",
      repeatsYearly,
      dates: dates([date]),
      paint: [
        {
          departmentId: v.restaurant,
          date,
          ranges: [{ periodId: v.dinner, startsAt: "02:15", endsAt: "04:00" }],
        },
      ],
    });

    it("refuses paint at 02:15 on business day 2026-03-28, which the clocks skip on 29 March", async () => {
      const v = await venue();
      expect(
        await refusal(save(null, skipping("2026-03-28", false, v), new Date("2026-01-10"))),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "paint.0.ranges.0.startsAt", reason: "clock_skips", date: "2026-03-28" },
      });
    });

    it("saves the same paint on business day 2026-03-29 (02:15 on 30 March exists)", async () => {
      const v = await venue();
      const saved = await save(null, skipping("2026-03-29", false, v), new Date("2026-01-10"));
      expect(saved.paint).toHaveLength(1);
    });

    it("saves a whole-day closure on a day whose 02:30 start the clocks skip, and closes that day", async () => {
      const v = await venue();
      await db
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2026-01-01", dayCutover: "02:30:00" });
      const at = new Date("2026-01-10T10:00:00Z");
      const whole = { startsAt: "02:30", endsAt: "02:30" };
      const slots = [{ periodId: v.dinner, ...whole }];
      await scoped((tx) =>
        replaceMenuWeek(
          tx,
          v.restaurant,
          [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots })),
          at,
          1,
        ),
      );
      const date = "2026-03-29";
      const paint = [{ departmentId: v.restaurant, date, ranges: [{ periodId: null, ...whole }] }];
      const saved = await save(
        null,
        { name: "Repairs", repeatsYearly: false, dates: dates([date]), paint },
        at,
      );
      expect((await scoped((tx) => readSpecialDay(tx, saved.id, at))).paint).toEqual(paint);
      for (const [instant, open] of [
        ["2026-03-29T01:29:59Z", true],
        ["2026-03-29T01:30:00Z", false],
        ["2026-03-29T12:00:00Z", false],
        ["2026-03-30T00:29:59Z", false],
        ["2026-03-30T00:30:00Z", true],
      ] as const)
        expect(
          (await scoped((tx) => resolveDepartmentService(tx, v.restaurant, new Date(instant))))
            .open,
          instant,
        ).toBe(open);
    });

    const painted = (v: Venue, ranges: unknown[]) => ({
      name: "Clock change",
      repeatsYearly: false,
      dates: dates(["2026-03-28"]),
      paint: [{ departmentId: v.restaurant, date: "2026-03-28", ranges }],
    });

    it("saves one period painted in two halves meeting at a skipped 02:30, as the one range it stores", async () => {
      const v = await venue();
      const joined = [{ periodId: v.dinner, startsAt: "22:00", endsAt: "05:00" }];
      const whole = await save(null, painted(v, joined), new Date("2026-01-10"));
      expect(whole.paint).toEqual([
        { departmentId: v.restaurant, date: "2026-03-28", ranges: joined },
      ]);
      const halves = await save(
        whole.id,
        painted(v, [
          { periodId: v.dinner, startsAt: "02:30", endsAt: "05:00" },
          { periodId: v.dinner, startsAt: "22:00", endsAt: "02:30" },
        ]),
        new Date("2026-01-10"),
      );
      expect(halves.paint).toEqual([
        { departmentId: v.restaurant, date: "2026-03-28", ranges: joined },
      ]);
    });

    it("refuses two periods meeting at a skipped 02:30", async () => {
      const v = await venue();
      expect(
        await refusal(
          save(
            null,
            painted(v, [
              { periodId: v.lunch, startsAt: "22:00", endsAt: "02:30" },
              { periodId: v.dinner, startsAt: "02:30", endsAt: "05:00" },
            ]),
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "paint.0.ranges.0.endsAt", reason: "clock_skips", date: "2026-03-28" },
      });
    });

    it("names the last half's end when a joined range ends at a skipped time", async () => {
      const v = await venue();
      expect(
        await refusal(
          save(
            null,
            painted(v, [
              { periodId: v.dinner, startsAt: "02:15", endsAt: "02:45" },
              { periodId: v.dinner, startsAt: "00:00", endsAt: "02:15" },
            ]),
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "paint.0.ranges.0.endsAt", reason: "clock_skips", date: "2026-03-28" },
      });
    });

    it("saves one zone kind painted in two halves meeting at a skipped 02:30", async () => {
      const v = await venue();
      const saved = await save(
        null,
        {
          name: "Clock change",
          repeatsYearly: false,
          dates: dates(["2026-03-28"]),
          zonePaint: [
            {
              zoneId: v.sala,
              date: "2026-03-28",
              ranges: [
                { kind: "open", startsAt: "22:00", endsAt: "02:30" },
                { kind: "open", startsAt: "02:30", endsAt: "05:00" },
              ],
            },
          ],
        },
        new Date("2026-01-10"),
      );
      expect(saved.zonePaint).toEqual([
        {
          zoneId: v.sala,
          date: "2026-03-28",
          ranges: [{ kind: "open", startsAt: "22:00", endsAt: "05:00" }],
        },
      ]);
    });

    it("refuses two zone kinds meeting at a skipped 02:30", async () => {
      const v = await venue();
      expect(
        await refusal(
          save(
            null,
            {
              name: "Clock change",
              repeatsYearly: false,
              dates: dates(["2026-03-28"]),
              zonePaint: [
                {
                  zoneId: v.sala,
                  date: "2026-03-28",
                  ranges: [
                    { kind: "open", startsAt: "22:00", endsAt: "02:30" },
                    { kind: "closed", startsAt: "02:30", endsAt: "05:00" },
                  ],
                },
              ],
            },
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "zonePaint.0.ranges.0.endsAt", reason: "clock_skips", date: "2026-03-28" },
      });
    });

    it("checks a repeating date at its next occurrence from `at`", async () => {
      const v = await venue();
      // Stored 2025-03-28 is fine (2025's change was on 30 March); its 2026 occurrence is not.
      expect(
        await refusal(save(null, skipping("2025-03-28", true, v), new Date("2026-01-10"))),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "paint.0.ranges.0.startsAt", reason: "clock_skips", date: "2026-03-28" },
      });
      expect(await db.select().from(specialDays)).toEqual([]);
      // After it, the next occurrence is 2027-03-28, whose night (28 → 29 March) skips nothing.
      const saved = await save(null, skipping("2025-03-28", true, v), new Date("2026-04-01"));
      expect(saved.paint).toHaveLength(1);
    });

    it("turning a day repeating rechecks the department paint the request leaves out", async () => {
      const v = await venue();
      const saved = await save(null, skipping("2025-03-28", false, v), new Date("2025-01-10"));
      const repeating = { name: saved.name, repeatsYearly: true, dates: saved.dates };
      expect(await refusal(save(saved.id, repeating, new Date("2026-01-10")))).toEqual({
        code: "special_day.invalid",
        params: {
          field: "paint",
          departmentId: v.restaurant,
          reason: "clock_skips",
          date: "2026-03-28",
        },
      });
      expect(await read(saved.id)).toEqual(saved);
      const replaced = [{ periodId: v.dinner, startsAt: "04:00", endsAt: "05:00" }];
      const accepted = await save(
        saved.id,
        {
          ...repeating,
          paint: [{ departmentId: v.restaurant, date: "2025-03-28", ranges: replaced }],
        },
        new Date("2026-01-10"),
      );
      expect(accepted.paint).toEqual([
        { departmentId: v.restaurant, date: "2025-03-28", ranges: replaced },
      ]);
    });

    it("turning a day repeating rechecks the zone paint the request leaves out", async () => {
      const v = await venue();
      const saved = await save(
        null,
        {
          name: "Clock change",
          repeatsYearly: false,
          dates: dates(["2025-03-28"]),
          zonePaint: [
            {
              zoneId: v.sala,
              date: "2025-03-28",
              ranges: [{ kind: "open", startsAt: "02:15", endsAt: "04:00" }],
            },
          ],
        },
        new Date("2025-01-10"),
      );
      expect(
        await refusal(
          save(
            saved.id,
            { name: saved.name, repeatsYearly: true, dates: saved.dates },
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "zonePaint", zoneId: v.sala, reason: "clock_skips", date: "2026-03-28" },
      });
      expect(await read(saved.id)).toEqual(saved);
    });

    // A save joins touching ranges before storing them, so stored halves are seeded directly.
    const storedInHalves = async (
      halves: (specialDayDateId: string) => (typeof openingHours.$inferInsert)[],
    ) => {
      const saved = await save(
        null,
        { name: "Clock change", repeatsYearly: false, dates: dates(["2025-03-28"]) },
        new Date("2025-01-10"),
      );
      const [date] = await db
        .select({ id: specialDayDates.id })
        .from(specialDayDates)
        .where(eq(specialDayDates.specialDayId, saved.id));
      await db.insert(openingHours).values(halves(date!.id));
      return read(saved.id);
    };

    it("turning a day repeating rechecks stored department halves as stored, not joined", async () => {
      const v = await venue();
      const saved = await storedInHalves((specialDayDateId) =>
        [
          ["22:00:00", "02:30:00"],
          ["02:30:00", "05:00:00"],
        ].map(([startsAt, endsAt]) => ({
          departmentId: v.restaurant,
          specialDayDateId,
          kind: "period" as const,
          periodId: v.dinner,
          startsAt: startsAt!,
          endsAt: endsAt!,
        })),
      );
      expect(saved.paint[0]!.ranges).toHaveLength(2);
      expect(
        await refusal(
          save(
            saved.id,
            { name: saved.name, repeatsYearly: true, dates: saved.dates },
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: {
          field: "paint",
          departmentId: v.restaurant,
          reason: "clock_skips",
          date: "2026-03-28",
        },
      });
      expect(await read(saved.id)).toEqual(saved);
    });

    it("turning a day repeating rechecks stored zone halves as stored, not joined", async () => {
      const v = await venue();
      const saved = await storedInHalves((specialDayDateId) =>
        [
          ["22:00:00", "02:30:00"],
          ["02:30:00", "05:00:00"],
        ].map(([startsAt, endsAt]) => ({
          zoneId: v.sala,
          specialDayDateId,
          kind: "open" as const,
          startsAt: startsAt!,
          endsAt: endsAt!,
        })),
      );
      expect(saved.zonePaint[0]!.ranges).toHaveLength(2);
      expect(
        await refusal(
          save(
            saved.id,
            { name: saved.name, repeatsYearly: true, dates: saved.dates },
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "zonePaint", zoneId: v.sala, reason: "clock_skips", date: "2026-03-28" },
      });
      expect(await read(saved.id)).toEqual(saved);
    });

    it("names submitted zone paint before the department paint the request leaves out", async () => {
      const v = await venue();
      const saved = await save(null, skipping("2025-03-28", false, v), new Date("2025-01-10"));
      expect(
        await refusal(
          save(
            saved.id,
            {
              name: saved.name,
              repeatsYearly: true,
              dates: saved.dates,
              zonePaint: [
                {
                  zoneId: v.sala,
                  date: "2025-03-28",
                  ranges: [{ kind: "open", startsAt: "02:15", endsAt: "04:00" }],
                },
              ],
            },
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: {
          field: "zonePaint.0.ranges.0.startsAt",
          reason: "clock_skips",
          date: "2026-03-28",
        },
      });
    });

    it("names department paint the request leaves out before its zone paint", async () => {
      const v = await venue();
      const saved = await save(
        null,
        {
          ...skipping("2025-03-28", false, v),
          zonePaint: [
            {
              zoneId: v.sala,
              date: "2025-03-28",
              ranges: [{ kind: "open", startsAt: "02:15", endsAt: "04:00" }],
            },
          ],
        },
        new Date("2025-01-10"),
      );
      expect(
        await refusal(
          save(
            saved.id,
            { name: saved.name, repeatsYearly: true, dates: saved.dates },
            new Date("2026-01-10"),
          ),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: {
          field: "paint",
          departmentId: v.restaurant,
          reason: "clock_skips",
          date: "2026-03-28",
        },
      });
    });

    it("renaming a yearly day a year later keeps paint the request leaves out unchecked", async () => {
      const v = await venue();
      const saved = await save(null, skipping("2025-03-28", true, v), new Date("2025-01-10"));
      const renamed = await save(
        saved.id,
        { name: "Renamed", repeatsYearly: true, dates: saved.dates },
        new Date("2026-01-10"),
      );
      expect(renamed.name).toBe("Renamed");
      expect(renamed.paint).toEqual(saved.paint);
    });
  });

  it("edits a whole-day closure, and switches it to and from Every year, while a later start waits and once it is in force", async () => {
    const v = await venue();
    const whole = (time: string) => ({ startsAt: time, endsAt: time });
    const days = ["2030-10-08", "2030-12-24"];
    const day = await save(null, {
      name: "Works",
      repeatsYearly: false,
      dates: dates(days),
      paint: days.map((date) => ({
        departmentId: v.restaurant,
        date,
        ranges: [{ periodId: null, ...whole("06:00") }],
      })),
      zonePaint: days.map((date) => ({
        zoneId: v.sala,
        date,
        ranges: [{ kind: "closed", ...whole("06:00") }],
      })),
    });
    await db
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: "2030-10-10", dayCutover: "08:00:00" });
    const edit = async (name: string, repeatsYearly: boolean, at: Date) => {
      const { paint, zonePaint } = await save(
        day.id,
        { name, repeatsYearly, dates: dates(days) },
        at,
      );
      const starts = paint.map(({ ranges }) => ranges[0]!.startsAt);
      expect(paint.map(({ ranges }) => ranges)).toEqual(
        starts.map((start) => [{ periodId: null, ...whole(start) }]),
      );
      expect(zonePaint.map(({ ranges }) => ranges)).toEqual(
        starts.map((start) => [{ kind: "closed", ...whole(start) }]),
      );
      return starts;
    };
    const own = ["06:00", "08:00"];
    expect(await edit("Repairs", false, AT)).toEqual(own);
    expect(await edit("Repairs", true, AT)).toEqual(["06:00", "06:00"]);
    expect(await edit("Repairs", false, AT)).toEqual(own);
    const after = new Date("2030-10-14T10:00:00Z");
    expect(await edit("Works", false, after)).toEqual(own);
    expect(await edit("Works", true, after)).toEqual(["08:00", "08:00"]);
    expect(await edit("Works", false, after)).toEqual(own);
  });

  describe("a retained changeover change (03:00 from 2031)", () => {
    const AFTER = new Date("2031-02-01T10:00:00Z");
    const withChange = async () => {
      const v = await venue();
      await db.insert(dayCutoverChanges).values({
        effectiveBusinessDay: "2031-01-01",
        dayCutover: "03:00:00",
      });
      return v;
    };
    const late = [{ startsAt: "22:00", endsAt: "04:30" }];

    it("turning a day repeating rechecks the department paint's order under every changeover", async () => {
      const v = await withChange();
      const saved = await save(
        null,
        {
          name: "Christmas Eve",
          repeatsYearly: false,
          dates: dates(["2030-12-24"]),
          paint: [
            {
              departmentId: v.restaurant,
              date: "2030-12-24",
              ranges: late.map((range) => ({ periodId: v.dinner, ...range })),
            },
          ],
        },
        AFTER,
      );
      expect(
        await refusal(
          save(saved.id, { name: saved.name, repeatsYearly: true, dates: saved.dates }, AFTER),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "paint", departmentId: v.restaurant, date: "2030-12-24", reason: "order" },
      });
      expect(await read(saved.id)).toEqual(saved);
    });

    it("turning a day repeating rechecks the zone paint's order under every changeover", async () => {
      const v = await withChange();
      const saved = await save(
        null,
        {
          name: "Christmas Eve",
          repeatsYearly: false,
          dates: dates(["2030-12-24"]),
          zonePaint: [
            {
              zoneId: v.sala,
              date: "2030-12-24",
              ranges: late.map((range) => ({ kind: "open", ...range })),
            },
          ],
        },
        AFTER,
      );
      expect(
        await refusal(
          save(saved.id, { name: saved.name, repeatsYearly: true, dates: saved.dates }, AFTER),
        ),
      ).toEqual({
        code: "special_day.invalid",
        params: { field: "zonePaint", zoneId: v.sala, date: "2030-12-24", reason: "order" },
      });
      expect(await read(saved.id)).toEqual(saved);
    });
  });
});

describe("deleteSpecialDay", () => {
  it("deletes the special day, its dates and every paint row", async () => {
    const v = await venue();
    const before = await christmasDinners(v);
    const ids = (await dateRows(before.id)).map((row) => row.id);
    await scoped((tx) => deleteSpecialDay(tx, before.id, AT, 1));
    expect(await refusal(read(before.id))).toEqual({
      code: "special_day.not_found",
      params: { specialDayId: before.id },
    });
    expect(await dateRows(before.id)).toEqual([]);
    expect(
      await db.select().from(openingHours).where(inArray(openingHours.specialDayDateId, ids)),
    ).toEqual([]);
    expect(
      await db.select().from(openingHours).where(inArray(openingHours.specialDayDateId, ids)),
    ).toEqual([]);
  });

  it("refuses a stale revision and an unknown id, deleting nothing", async () => {
    const v = await venue();
    const before = await christmasDinners(v);
    expect(await refusal(scoped((tx) => deleteSpecialDay(tx, before.id, AT, 2)))).toEqual({
      code: "hours.clock_changed",
      params: {},
    });
    const missing = randomUUID();
    expect(await refusal(scoped((tx) => deleteSpecialDay(tx, missing, AT, 1)))).toEqual({
      code: "special_day.not_found",
      params: { specialDayId: missing },
    });
    expect(await read(before.id)).toEqual(before);
  });
});

describe("listSpecialDays", () => {
  it("answers every day by name then id in one statement, with no latest date for a day without dates", async () => {
    await venue();
    const holy = await save(null, {
      name: "Semana Santa",
      repeatsYearly: false,
      dates: dates(["2030-12-03", "2030-12-05", "2030-12-04"]),
    });
    const empty = await save(null, { name: "Annual closure", repeatsYearly: false, dates: [] });
    const fairs = [
      await save(null, { name: "Fair", repeatsYearly: true, dates: dates(["2030-11-10"]) }),
      await save(null, { name: "Fair", repeatsYearly: false, dates: dates(["2030-11-20"]) }),
    ].sort((a, b) => (a.id < b.id ? -1 : 1));
    await scoped(async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        expect(await listSpecialDays(tx)).toEqual([
          { id: empty.id, name: "Annual closure", latestDate: null },
          ...fairs.map((fair) => ({ id: fair.id, name: "Fair", latestDate: fair.dates[0]!.date })),
          { id: holy.id, name: "Semana Santa", latestDate: "2030-12-05" },
        ]);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
