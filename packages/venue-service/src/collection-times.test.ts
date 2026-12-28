import { seedTakeawayVatRate, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  CORE_MIGRATIONS,
  saveSettings,
  collectionSchedule,
  floorZones,
  kitchenStations,
  menuPeriods,
  products,
  withTransaction,
} from "@waitron/db";
import { addProducts, requireMenuRoot, updateProduct } from "@waitron/menu";
import { eq } from "drizzle-orm";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readCollectionManagement, saveCollectionSettings } from "./collection-management.js";
import { updateMenuPeriod } from "./menu-timetable.js";
import { setRoutingCell } from "./routing-store.js";
import { setMenuFixture } from "./testing/set-menu-fixtures.js";

import type { LastOrderService } from "@waitron/module";
import { expect, it } from "vitest";
import { collectionTimes, readCollectionTimes } from "./collection-times.js";
import { COLLECTION_PAUSE } from "./collection-settings.js";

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

it("allows preparation once per continuous service and restarts it after a gap or closure", () => {
  const run = service.runs[0]!;
  const runs = [
    { ...run, start: 480, end: 540 },
    { ...run, start: 540, end: 600, menuIds: ["second"] },
    { ...run, start: 615, end: 625, offsets: [] },
  ];
  const before = { ...service, runs, minute: 420, clock: { ...service.clock, at: time("11:00") } };
  const times = collectionTimes(before, {
    ...options,
    settings: { ...settings, preparationMinutes: 20 },
    closed: [{ startsAt: "13:10", endsAt: "13:20" }],
  });
  expect(times.map((t) => t.wantedAt)).toEqual(
    ["12:20", "12:30", "12:45", "13:00", "13:40", "13:45"].map(time),
  );
  expect(times[3]).toMatchObject({ menuId: "second", startsAt: time("12:40") });
});

it("keeps Now across a short closure even when no scheduled collection fits", () => {
  const runs = [{ ...service.runs[0]!, end: 1205, offsets: [] }];
  const closed = [{ startsAt: "23:45", endsAt: "23:50" }];
  const now = [{ now: true, wantedAt: time("23:58"), countedAt: time("00:00") }];
  expect(collectionTimes({ ...service, runs }, { ...options, closed })).toMatchObject(now);
  runs.push({ ...service.runs[0]!, start: 1230, end: 1260, offsets: [] });
  const counts = new Map([[time("00:45"), settings.limit]]);
  expect(collectionTimes({ ...service, runs }, { ...options, closed, counts })).toMatchObject(now);
});

it("offers nothing when reopening leaves no time before last orders", () => {
  const before = { ...service, minute: 1080, clock: { ...service.clock, at: time("22:00") } };
  const closed = [{ startsAt: "23:45", endsAt: "00:15" }];
  expect(collectionTimes(before, { ...options, closed }).map((t) => t.wantedAt)).toEqual([]);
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
    const read = (at: Date) => readCollectionTimes(tx, at, { live: false });
    expect((await readCollectionManagement(tx, v.midday)).periods).toEqual([
      { period: "Dinner", menu: "Dinner", startsAt: "20:00", endsAt: "23:00" },
    ]);
    const today = await read(v.midday);
    expect(today.times).toHaveLength(11);
    expect(today.times[0]).toMatchObject({
      menuId: v.dinner,
      wantedAt: "2026-10-05T18:15:00.000Z",
    });
    await v.publish();
    const late = await read(new Date("2026-10-05T21:15:00Z"));
    expect(late.times).toEqual([]);
    expect(late.reopensAt).toBe("2026-10-06T10:00:00.000Z");
    expect(late.menu?.menuId).toBe(v.lunch);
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
    const read = () => readCollectionTimes(tx, v.midday, { live: false });
    const off = { enabled: false, times: [], full: [], reopensAt: null };
    expect(await read()).toMatchObject(off);
    const configure = (expectedRevision: number, preparationMinutes: number, limit: number) =>
      saveCollectionSettings(tx, {
        personId: v.publisher,
        expectedRevision,
        doc: { enabled: true, zoneId: v.zoneId, intervalMinutes: 30, preparationMinutes, limit },
      });
    const justAfter = () => readCollectionTimes(tx, new Date("2026-10-05T18:01Z"), { live: false });
    await configure(0, 5, 1);
    await reserve("abandoned");
    await reserve("settled", true);
    expect((await justAfter()).times[0]).toMatchObject({
      now: true,
      countedAt: "2026-10-05T18:05:00.000Z",
    });
    await reserve("open");
    expect((await justAfter()).times[0]?.wantedAt).toBe("2026-10-05T18:30:00.000Z");
    await configure(1, 20, 2);
    const first = "2026-10-05T18:20:00.000Z";
    expect((await read()).times[0]?.wantedAt).toBe(first);
    await reserve("settled");
    const result = await read();
    expect(result).toMatchObject({ enabled: true, zoneId: v.zoneId, preparationMinutes: 20 });
    expect(result.full.map((t) => t.wantedAt)).toEqual([first]);
    expect(result.times).toHaveLength(5);
    expect(result.times[0]).toMatchObject({
      wantedAt: "2026-10-05T18:30:00.000Z",
      startsAt: "2026-10-05T18:10:00.000Z",
    });
    await tx.update(floorZones).set({ orderStart: "table" });
    expect(await read()).toMatchObject(off);
  }));

it("reports full times apart from the times still offered, leaving out closed and stopped ones", () => {
  const counts = new Map([
    [time("00:15"), 2],
    [time("00:00"), 2],
    [time("00:30"), 2],
  ]);
  const before = { ...service, minute: 1080, clock: { ...service.clock, at: time("22:00") } };
  const closed = [{ startsAt: "23:50", endsAt: "00:00" }];
  const full: ReturnType<typeof collectionTimes> = [];
  const times = collectionTimes(before, { ...options, closed, counts }, full);
  expect(times.map((t) => t.wantedAt)).toEqual([time("23:45")]);
  expect(full).toEqual([
    {
      now: false,
      menuId: "supper",
      wantedAt: time("00:15"),
      startsAt: time("00:00"),
      countedAt: time("00:15"),
    },
  ]);
});

it("rejects a pause end that cannot be represented as an instant", () => {
  expect(
    COLLECTION_PAUSE.parse({
      "01234567-0123-4567-8123-0123456789ab": { paused: true, until: 1.5 },
    }),
  ).toEqual({
    ok: false,
    field: "until",
  });
});

it("keeps the menu during a pause and looks past a closed night for the next opening", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await setMenuFixture(tx);
    await v.publish();
    await tx.update(floorZones).set({ orderStart: "counter" });
    await saveCollectionSettings(tx, {
      personId: v.publisher,
      expectedRevision: 0,
      doc: { enabled: true, zoneId: v.zoneId, ...settings },
    });
    const pause = async (expectedRevision: number, until: string | null) => {
      await saveSettings(tx, COLLECTION_PAUSE, {
        personId: v.publisher,
        expectedRevision,
        doc: {
          [v.departmentId]: { paused: true, until: until === null ? null : Date.parse(until) },
        },
      });
      return readCollectionTimes(tx, new Date("2026-10-05T11:00Z"), { live: true });
    };
    expect(await pause(0, null)).toMatchObject({
      times: [],
      menu: { menuId: v.lunch },
      pause: { opensAt: null },
    });
    expect((await pause(1, "2026-10-05T11:15Z")).pause?.opensAt).toBe("2026-10-05T11:15:00.000Z");
    expect((await pause(2, "2026-10-05T22:00Z")).pause?.opensAt).toBe("2026-10-06T10:00:00.000Z");
  }));

it("names the menu to read while collection is off, and offers no time", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await setMenuFixture(tx);
    await v.publish();
    await tx.update(floorZones).set({ orderStart: "counter" });
    const read = (at: string) =>
      readCollectionTimes(tx, new Date(`2026-10-${at}:00Z`), { live: true });
    const none = { enabled: false, times: [], full: [], reopensAt: null };
    expect(await read("05T11:00")).toMatchObject({ ...none, menu: null });
    await saveCollectionSettings(tx, {
      personId: v.publisher,
      expectedRevision: 0,
      doc: { enabled: false, zoneId: v.zoneId, ...settings },
    });
    for (const [at, menuId] of [
      ["05T09:00", v.lunch],
      ["05T11:00", v.lunch],
      ["05T13:00", v.dinner],
      ["05T21:00", v.lunch],
    ] as const)
      expect(await read(at), at).toMatchObject({ ...none, menu: { menuId } });
  }));

it("keeps a live time while any station making the menu's guest dishes still takes orders", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await setMenuFixture(tx);
    await v.place(v.dinner);
    // Neither has a station, so counting one would keep every dinner time to the end.
    const [bread, toast] = await tx
      .insert(products)
      .values([
        { name: "Bread", unitPrice: 100, ordering: "not_sold_separately" as const },
        { name: "Toast", unitPrice: 300 },
      ])
      .returning({ id: products.id });
    await seedTakeawayVatRate(tx, [bread!.id, toast!.id]);
    await addProducts(tx, await requireMenuRoot(tx, v.dinner), [bread!.id]);
    await addProducts(tx, await requireMenuRoot(tx, v.lunch), [toast!.id]);
    await v.publish();
    await v.publish(v.dinner);
    await tx.update(floorZones).set({ orderStart: "counter" });
    await saveCollectionSettings(tx, {
      personId: v.publisher,
      expectedRevision: 0,
      doc: { enabled: true, zoneId: v.zoneId, ...settings },
    });
    const [grill, bar] = await tx
      .insert(kitchenStations)
      .values([{ name: "Grill" }, { name: "Bar" }])
      .returning({ id: kitchenStations.id });
    const route = (productId: string, stationId: string) =>
      setRoutingCell(
        tx,
        { row: { kind: "product", productId }, zoneId: v.zoneId },
        { kind: "station", stationId },
      );
    await route(v.sirloin, grill!.id);
    await route(v.soup, bar!.id);
    const last = async () =>
      (await readCollectionTimes(tx, v.midday, { live: true })).times.at(-1)?.wantedAt;
    expect(await last()).toBe("2026-10-05T20:45:00.000Z");
    const [dinner] = await tx.select().from(menuPeriods).where(eq(menuPeriods.menuId, v.dinner));
    await updateMenuPeriod(tx, dinner!.id, {
      lastOrders: [
        { kind: "station", stationId: grill!.id, minutes: -60 },
        { kind: "station", stationId: bar!.id, minutes: -30 },
      ],
    });
    // No station makes the bravas, so they last until the period ends.
    expect(await last()).toBe("2026-10-05T20:45:00.000Z");
    // Its only size is sold out, so no guest can order it.
    await updateProduct(tx, v.largeBravas!, { available: false });
    expect(await last()).toBe("2026-10-05T20:30:00.000Z");
    await updateProduct(tx, v.largeBravas!, { available: true });
    await route(v.bravas, grill!.id);
    expect(await last()).toBe("2026-10-05T20:30:00.000Z");
    await updateProduct(tx, v.soup, { available: false });
    expect(await last()).toBe("2026-10-05T20:00:00.000Z");
    await updateProduct(tx, v.soup, { available: true });
    await updateProduct(tx, v.soup, { ordering: "staff_only" });
    await v.publish(v.dinner);
    expect(await last()).toBe("2026-10-05T20:00:00.000Z");
    for (const id of [v.sirloin, v.bravas]) await updateProduct(tx, id, { available: false });
    expect(await last()).toBe("2026-10-05T20:00:00.000Z");
    // Only the soup and toast can be made for the start of lunch; both are sold out today.
    const [lunch] = await tx.select().from(menuPeriods).where(eq(menuPeriods.menuId, v.lunch));
    await updateMenuPeriod(tx, lunch!.id, {
      lastOrders: [{ kind: "station", stationId: grill!.id, minutes: -200 }],
    });
    await updateProduct(tx, v.sirloin, { available: true });
    for (const id of [v.soup, toast!.id]) await updateProduct(tx, id, { available: false });
    const closed = new Date("2026-10-05T21:15:00Z");
    expect((await readCollectionTimes(tx, closed, { live: true })).reopensAt).toBe(
      "2026-10-06T10:00:00.000Z",
    );
  }));
