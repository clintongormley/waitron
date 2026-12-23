import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { CORE_MIGRATIONS, collectionSchedule, floorZones, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readCollectionManagement, saveCollectionSettings } from "./collection-management.js";
import { setMenuFixture } from "./testing/set-menu-fixtures.js";

import type { LastOrderService } from "@waitron/module";
import { expect, it } from "vitest";
import { collectionTimes, readCollectionTimes } from "./collection-times.js";

const time = (hhmm: string) => `2026-12-${hhmm.startsWith("00") ? "24" : "23"}T${hhmm}:00.000Z`;
const kitchen = { kind: "station", stationId: "kitchen" } as const;
const service: LastOrderService = {
  departmentId: "deli",
  minute: 1183,
  dayEnd: 1440,
  clock: { timeZone: "UTC", businessDay: "2026-12-23", dayCutover: "04:00", at: time("23:43") },
  runs: [
    {
      periodId: "night",
      occurrenceKey: "night-23",
      periodName: "Night",
      menuIds: ["supper"],
      start: 1170,
      end: 1245,
      offsets: [{ ...kitchen, minutes: -30 }],
    },
  ],
};
const settings = { preparationMinutes: 15, intervalMinutes: 15, limit: 2 };
const options = {
  settings,
  closed: [],
  counts: new Map<string, number>(),
  routes: new Map([["night", [kitchen]]]),
};

it("starts Now immediately and stops offering times when preparation would start at last orders", () => {
  const times = collectionTimes(service, options);
  expect(times.map((t) => t.wantedAt)).toEqual([time("23:58"), time("00:00"), time("00:15")]);
  expect(times[0]).toMatchObject({
    menuId: "supper",
    startsAt: time("23:43"),
    countedAt: time("00:00"),
    now: true,
  });
  expect(times[2]).toMatchObject({ startsAt: time("00:00"), countedAt: time("00:15"), now: false });
});

it("does not shift Now to a later slot when the closest time is full", () => {
  const counts = new Map([
    [time("00:00"), 2],
    [time("00:15"), 1],
  ]);
  expect(collectionTimes(service, { ...options, counts }).map((t) => t.wantedAt)).toEqual([
    time("00:15"),
  ]);
});

it("counts earlier bookings once against the nearest current times on their business day", () => {
  const counts = new Map([
    [time("23:55"), 1],
    [time("00:04"), 1],
    [time("00:12"), 1],
    ["2026-12-24T23:59:00.000Z", 2],
  ]);
  expect(
    collectionTimes(service, { ...options, counts, routes: new Map() }).map((t) => t.wantedAt),
  ).toEqual([time("00:15"), time("00:30")]);
});

it("counts Now against the nearest slot even when the next menu starts there", () => {
  const run = service.runs[0]!;
  const runs = [
    { ...run, end: 1200, offsets: [] },
    { ...run, start: 1200, periodId: "late" },
  ];
  expect(collectionTimes({ ...service, runs }, options)[0]).toMatchObject({
    now: true,
    countedAt: time("00:00"),
  });
});

it("offers later times before opening, skipping the counter's closure", () => {
  const before = { ...service, minute: 1080, clock: { ...service.clock, at: time("22:00") } };
  const closed = [{ startsAt: "23:45", endsAt: "00:15" }];
  expect(collectionTimes(before, { ...options, closed }).map((t) => t.wantedAt)).toEqual([
    time("23:30"),
    time("00:15"),
  ]);
});

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("lists only published menus today and gives tomorrow's opening as a label after service", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await setMenuFixture(tx);
    await tx.update(floorZones).set({ orderStart: "counter" });
    await saveCollectionSettings(tx, {
      personId: v.publisher,
      expectedRevision: 0,
      doc: { enabled: true, zoneId: v.zoneId, ...settings },
    });
    const read = (at: Date) => readCollectionTimes(tx, at, { productIds: [] });
    expect((await readCollectionManagement(tx, v.midday)).periods).toEqual([
      { menu: "Dinner", startsAt: "20:00", endsAt: "23:00" },
    ]);
    const today = await read(v.midday);
    expect(today?.times).toHaveLength(12);
    expect(today?.times[0]).toMatchObject({
      menuId: v.dinner,
      wantedAt: "2026-10-05T18:00:00.000Z",
    });
    await v.publish();
    const late = await read(new Date("2026-10-05T21:15:00Z"));
    expect(late?.times).toEqual([]);
    expect(late?.reopensAt).toBe("2026-10-06T10:00:00.000Z");
  }));

it("uses the pickup menu when immediate preparation crosses into the next period", () => {
  const first = service.runs[0]!;
  const runs = [
    { ...first, end: 1185, offsets: [] },
    { ...first, start: 1185, periodId: "late", menuIds: ["late-menu"] },
  ];
  const times = collectionTimes({ ...service, runs }, options);
  expect(times[0]).toMatchObject({ now: true, menuId: "late-menu", wantedAt: time("23:58") });
});

it("refuses a negative interval before stepping through the day", () => {
  expect(() =>
    collectionTimes(
      { ...service, runs: [] },
      { ...options, settings: { ...settings, intervalMinutes: -1 } },
    ),
  ).toThrow(RangeError);
});

it("offers the saved counter's interval and limit only while collection is on", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await setMenuFixture(tx);
    const [zone] = await tx.update(floorZones).set({ orderStart: "counter" }).returning();
    const slot = "2026-10-05T18:00:00.000Z";
    const prepareAt = "2026-10-05T17:42:00.000Z";
    const reserve = async (state: "open" | "settled" | "abandoned", cancelled = false) => {
      const order = await seedWorkingOrder(tx, {
        source: "customer",
        status: state,
        zoneId: v.zoneId,
        departmentId: zone!.departmentId,
        serviceMode: "prepay",
        dining: "takeaway",
        settledAt: state === "settled" ? prepareAt : null,
      });
      await tx.insert(collectionSchedule).values({
        orderId: order.id,
        countedAt: slot,
        prepareAt,
        wantedAt: state === "open" ? "2026-10-05T18:02:00.000Z" : slot,
        cancelledAt: cancelled ? prepareAt : null,
        name: "Sam",
        email: "sam@example.org",
        language: "en",
      });
    };
    const read = () => readCollectionTimes(tx, v.midday, { productIds: [] });
    expect(await read()).toBeNull();
    const configure = (expectedRevision: number, preparationMinutes: number, limit: number) =>
      saveCollectionSettings(tx, {
        personId: v.publisher,
        expectedRevision,
        doc: { enabled: true, zoneId: v.zoneId, intervalMinutes: 30, preparationMinutes, limit },
      });
    const justAfter = () =>
      readCollectionTimes(tx, new Date("2026-10-05T18:01Z"), { productIds: [] });
    await configure(0, 5, 1);
    await reserve("abandoned");
    await reserve("settled", true);
    expect((await justAfter())?.times[0]).toMatchObject({ now: true, countedAt: slot });
    await reserve("open");
    expect((await justAfter())?.times[0]?.wantedAt).toBe("2026-10-05T18:30:00.000Z");
    await configure(1, 20, 2);
    expect((await read())?.times[0]?.wantedAt).toBe(slot);
    await reserve("settled");
    const result = await read();
    expect(result?.times).toHaveLength(5);
    expect(result?.times[0]).toMatchObject({
      wantedAt: "2026-10-05T18:30:00.000Z",
      startsAt: "2026-10-05T18:10:00.000Z",
    });
    await tx.update(floorZones).set({ orderStart: "table" });
    expect(await read()).toBeNull();
  }));
