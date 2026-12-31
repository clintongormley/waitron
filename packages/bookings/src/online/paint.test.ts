import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  departments,
  newId,
  seasons,
  specialDayDates,
  specialDays,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedBusinessDay, seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { bookingPaintBlocks, bookingPaintDays } from "../schema/booking-paint.js";
import { bookingProfiles } from "../schema/booking-profiles.js";
import { bookings } from "../schema/bookings.js";
import { bookingSlot } from "../testing/booking-slot.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import {
  readSeasonPaint,
  readSpecialDayPaint,
  resolveBookingPaint,
  saveSeasonPaint,
  saveSpecialDayPaint,
  type BookingBlock,
} from "./paint.js";
import { STANDARD_PROFILE } from "./profile.js";
import { createProfile, deleteProfile, listProfiles, saveProfile } from "./profiles.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
const inTx = <T>(run: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, run);

const NOW = new Date("2027-01-04T12:00:00Z");
// Tuesdays: an ordinary one, the special day's two dates, and one in summer.
const [TUESDAY, PAINTED, OTHER, SUMMER] = ["2027-01-05", "2027-01-12", "2027-01-19", "2027-07-06"];

let room: string;
let bar: string;
let winter: string;
let special: string;
let paintedDate: string;
let otherDate: string;
let busy: string;

const block = (startsAt: string, endsAt: string, profileId = busy): BookingBlock => ({
  profileId,
  startsAt,
  endsAt,
});
const paintTuesday = (blocks: unknown, departmentId = room) =>
  inTx((tx) => saveSeasonPaint(tx, departmentId, winter, [{ weekday: 2, blocks }], NOW));
const paintDate = (blocks: unknown, dateId = paintedDate) =>
  inTx((tx) => saveSpecialDayPaint(tx, room, special, [{ dateId, blocks }]));
const resolved = async (...days: string[]) =>
  Object.fromEntries(await inTx((tx) => resolveBookingPaint(tx, room, days)));
const painted = (seasons: string[], specialDays: string[], ...dates: (string | undefined)[]) => ({
  code: "booking_profile.painted",
  params: { name: "Busy", seasons, specialDays, dates },
});
const invalid = (field: string) => ({ code: "management.request_invalid", params: { field } });

beforeEach(async () => {
  await seedVenue(suite.db, { name: "Casa Delgado", invoiceLocales: ["en-GB"] });
  await seedBusinessDay(suite.db, { dayCutover: "06:00" });
  const { db } = suite;
  [room, bar] = (
    await db
      .insert(departments)
      .values(["Room", "Bar"].map((name) => ({ name, tradingName: name })))
      .returning()
  ).map(({ id }) => id) as [string, string];
  await db.delete(seasons);
  [winter] = (
    await db
      .insert(seasons)
      .values([
        { name: "Winter", startsOn: "12-01" },
        { name: "Summer", startsOn: "06-01" },
      ])
      .returning()
  ).map(({ id }) => id) as [string];
  const [day] = await db
    .insert(specialDays)
    .values({ name: "Fair", repeatsYearly: false })
    .returning();
  special = day!.id;
  [paintedDate, otherDate] = (
    await db
      .insert(specialDayDates)
      .values([PAINTED, OTHER].map((date) => ({ specialDayId: special, date })))
      .returning()
  ).map(({ id }) => id) as [string, string];
  busy = (await inTx((tx) => createProfile(tx, room, { ...STANDARD_PROFILE, name: "Busy" }))).id;
});

describe("a season's week", () => {
  it("is read as it was saved, in the evening's order, and leaves the other days alone", async () => {
    const evening = [
      block("20:00", "23:30"),
      block("23:30", "01:00", room),
      block("01:00", "02:00"),
    ];
    await paintTuesday([evening[2], evening[0], evening[1]]);
    await inTx((tx) =>
      saveSeasonPaint(tx, room, winter, [{ weekday: 6, blocks: [block("13:00", "16:00")] }], NOW),
    );

    const { days } = await inTx((tx) => readSeasonPaint(tx, room, winter, NOW));
    expect(days.map(({ blocks }) => blocks)).toEqual([
      [],
      [],
      evening,
      [],
      [],
      [],
      [block("13:00", "16:00")],
    ]);
    // After midnight belongs to the evening before.
    expect(await resolved(TUESDAY, "2027-01-06", SUMMER)).toEqual({
      [TUESDAY]: evening,
      "2027-01-06": [],
      [SUMMER]: [],
    });
  });

  it("keeps no row for a day painted empty", async () => {
    await paintTuesday([block("13:00", "15:00")]);
    await paintTuesday([]);
    expect(await suite.db.select().from(bookingPaintDays)).toEqual([]);
    expect(await suite.db.select().from(bookingPaintBlocks)).toEqual([]);
  });

  it("can be painted with Standard before anybody has saved a profile", async () => {
    await paintTuesday([], bar);
    await inTx((tx) =>
      saveSpecialDayPaint(tx, bar, special, [{ dateId: paintedDate, blocks: [] }]),
    );
    const stored = await suite.db.select().from(bookingProfiles);
    expect(stored.map(({ departmentId }) => departmentId)).toEqual([room, room]);
    await paintTuesday([block("13:00", "15:00", bar)], bar);
    expect(await inTx((tx) => listProfiles(tx, bar))).toMatchObject([
      { id: bar, name: STANDARD_PROFILE.name },
    ]);
    expect(await resolved(TUESDAY)).toEqual({ [TUESDAY]: [] });
  });

  it.each<[string, [string, string][]]>([
    [
      "two blocks over each other",
      [
        ["13:00", "15:00"],
        ["14:45", "16:00"],
      ],
    ],
    [
      "two over each other after midnight",
      [
        ["23:00", "01:00"],
        ["00:45", "02:00"],
      ],
    ],
    ["a block across the changeover", [["05:00", "07:00"]]],
    ["a time off the quarter hour", [["13:10", "15:00"]]],
  ])("refuses %s, and keeps what was there", async (_what, times) => {
    const before = [block("20:00", "22:00")];
    await paintTuesday(before);
    await expect(paintTuesday(times.map(([from, to]) => block(from, to)))).rejects.toMatchObject(
      invalid("days.0.blocks"),
    );
    expect(await resolved(TUESDAY)).toEqual({ [TUESDAY]: before });
  });

  it("refuses a changeover off the quarter hour as a block's end", async () => {
    await seedBusinessDay(suite.db, { dayCutover: "05:50" });
    await expect(paintTuesday([block("22:00", "05:50")])).rejects.toMatchObject(
      invalid("days.0.blocks"),
    );
  });

  it("refuses an unknown department, even with nothing to paint", async () => {
    await expect(paintTuesday([], special)).rejects.toMatchObject({ code: "department.not_found" });
  });
});

describe("a special day's date", () => {
  const season = () => [block("13:00", "15:00")];

  it("follows its season until it is painted, and again once its paint is taken back", async () => {
    await paintTuesday(season());
    const own = [block("19:00", "21:00", room)];
    await paintDate(own);
    expect(await resolved(PAINTED, OTHER)).toEqual({ [PAINTED]: own, [OTHER]: season() });
    expect(await inTx((tx) => readSpecialDayPaint(tx, room, special))).toEqual({
      days: [
        { dateId: paintedDate, date: PAINTED, blocks: own, seasonBlocks: season() },
        { dateId: otherDate, date: OTHER, blocks: null, seasonBlocks: season() },
      ],
    });

    await paintDate(null);
    expect(await resolved(PAINTED)).toEqual({ [PAINTED]: season() });
  });

  it("takes nothing when painted empty, whatever its season gains", async () => {
    await paintDate([]);
    await paintTuesday(season());
    expect(await resolved(PAINTED, TUESDAY)).toEqual({ [PAINTED]: [], [TUESDAY]: season() });
  });

  it("refuses a date of another special day, and a date named twice", async () => {
    await expect(paintDate([], winter)).rejects.toMatchObject(invalid("days.0.dateId"));
    const days = [season(), []].map((blocks) => ({ dateId: paintedDate, blocks }));
    await expect(inTx((tx) => saveSpecialDayPaint(tx, room, special, days))).rejects.toMatchObject(
      invalid("days.1.dateId"),
    );
  });
});

it("refuses to delete a painted profile, saying where", async () => {
  await suite.db.insert(seasons).values({ name: "Autumn", startsOn: "09-01" });
  const autumn = (await suite.db.select().from(seasons)).find(({ name }) => name === "Autumn")!.id;
  const days = [1, 2].map((weekday) => ({ weekday, blocks: [block("13:00", "15:00")] }));
  for (const season of [winter, autumn])
    await inTx((tx) => saveSeasonPaint(tx, room, season, days, NOW));
  await paintDate([block("20:00", "22:00")], otherDate);
  await paintDate([block("13:00", "14:00"), block("20:00", "22:00")]);
  await expect(inTx((tx) => deleteProfile(tx, room, busy, NOW))).rejects.toMatchObject(
    painted(["Autumn", "Winter"], [], PAINTED, OTHER),
  );
});

it("deletes a profile painted only on past dates, which then take nothing", async () => {
  await paintTuesday([block("13:00", "15:00", room)]);
  await paintDate([block("20:00", "22:00"), block("13:00", "14:00", room)]);
  await paintDate([block("20:00", "22:00")], otherDate);
  const remove = (at: string) =>
    inTx((tx) => deleteProfile(tx, room, busy, new Date(`2027-01-${at}Z`)));
  // Until 06:00 in Madrid the business day is still the one before.
  await expect(remove("13T04:59:00")).rejects.toMatchObject(painted([], [], PAINTED, OTHER));
  await expect(remove("13T05:00:00")).rejects.toMatchObject(painted([], [], OTHER));
  expect(await resolved(PAINTED)).toEqual({
    [PAINTED]: [block("13:00", "14:00", room), block("20:00", "22:00")],
  });

  await remove("20T12:00:00");
  expect(await resolved(PAINTED, OTHER)).toEqual({
    [PAINTED]: [block("13:00", "14:00", room)],
    [OTHER]: [],
  });
});

it("refuses to delete a profile painted on a yearly special day, naming its next date or, with none known, the day", async () => {
  for (const [name, holidayName, ...dates] of [
    ["Christmas Eve", null, "2025-12-24"],
    // No holiday list has it.
    ["Patron", "Patron", "2025-04-03", "2025-04-04"],
  ] as const) {
    const specialDayId = newId();
    await suite.db.insert(specialDays).values({ id: specialDayId, name, repeatsYearly: true });
    const rows = dates.map((date) => ({ id: newId(), specialDayId, date, holidayName }));
    await suite.db.insert(specialDayDates).values(rows);
    const days = rows.map(({ id }) => ({ dateId: id, blocks: [block("20:00", "22:00")] }));
    await inTx((tx) => saveSpecialDayPaint(tx, room, specialDayId, days));
  }
  await expect(inTx((tx) => deleteProfile(tx, room, busy, NOW))).rejects.toMatchObject(
    painted([], ["Patron"], "2027-12-24"),
  );
});

it("changes no booking already made when a profile or the paint changes", async () => {
  await paintTuesday([block("20:00", "23:00")]);
  const personId = await seedPerson(suite.db, { displayName: "Ana" });
  await suite.db.insert(bookings).values({
    ...(await bookingSlot(suite.db, TUESDAY!, "20:30:00")),
    departmentId: room,
    partySize: 4,
    contactName: "Guest",
    createdBy: personId,
  });
  const rows = () => suite.db.all(sql`select * from bookings`);
  const before = rows();
  expect(before).toHaveLength(1);

  await inTx((tx) =>
    saveProfile(tx, room, busy, {
      ...STANDARD_PROFILE,
      name: "Busy",
      arrivals: { kind: "sittings", times: ["13:30"] },
      largestParty: 2,
    }),
  );
  await paintTuesday([]);
  expect(rows()).toEqual(before);
});

it.each([
  [
    "a season and a date",
    () => ({ weekday: 2, seasonId: winter, specialDayDateId: paintedDate }),
    /^CHECK .*_one_day_ck$/,
  ],
  ["a season without a weekday", () => ({ seasonId: winter }), /^CHECK .*_one_day_ck$/],
  ["an eighth weekday", () => ({ seasonId: winter, weekday: 7 }), /^CHECK .*_weekday_ck$/],
  ["the same weekday twice", () => ({ seasonId: winter, weekday: 2 }), /^UNIQUE .*\.weekday$/],
  ["the same date twice", () => ({ specialDayDateId: paintedDate }), /^UNIQUE .*_date_id$/],
])("the table refuses %s", async (what, day, refusal) => {
  const values = { departmentId: room, ...day() };
  if (what.endsWith("twice")) await suite.db.insert(bookingPaintDays).values(values);
  await expect(suite.db.insert(bookingPaintDays).values(values)).rejects.toThrow(refusal);
});
