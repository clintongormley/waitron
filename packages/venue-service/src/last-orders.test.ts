import {
  CORE_MIGRATIONS,
  kitchenStations,
  menuPeriods,
  menus,
  type Transaction,
  withTransaction,
} from "@waitron/db";
import { seedActivityActor, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { readBusinessDayScheduleRevision } from "./business-day-schedule.js";
import {
  dishStopTimes,
  lastOrderDishes,
  lastOrdersInstant,
  stopInstant,
  stopInstants,
} from "./last-orders.js";
import { replaceMenuWeek, resolveDepartmentService, updateMenuPeriod } from "./menu-timetable.js";
import type { MenuSlot } from "./menu-timetable-types.js";
import { collectionOffers, menuState, resolveZoneContext } from "./operations.js";
import { routingAt, setRoutingCell } from "./routing-store.js";
import { closeStationForToday } from "./station-times.js";
import { setMenuFixture } from "./testing/set-menu-fixtures.js";
import { assertZoneTakesNewOrders, replaceZoneClosedWeek } from "./zone-closed-times.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const week = <T>(entry: T) => Array.from({ length: 7 }, (_, weekday) => ({ weekday, ...entry }));

async function mealtimes(tx: Transaction) {
  const venue = await setMenuFixture(tx);
  await venue.place(venue.dinner);
  await venue.publish(venue.dinner);
  await venue.publish();
  const { departmentId } = await resolveZoneContext(tx, venue.zoneId);
  const periods = await tx
    .select()
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId));
  const lunch = periods.find(({ menuId }) => menuId === venue.lunch)!.id;
  const dinner = periods.find(({ menuId }) => menuId === venue.dinner)!.id;
  const [kitchen, bar] = await tx
    .insert(kitchenStations)
    .values([{ name: "Kitchen" }, { name: "Bar", isDefault: true }])
    .returning({ id: kitchenStations.id });
  const address = {
    row: { kind: "product" as const, productId: venue.sirloin },
    zoneId: venue.zoneId,
  };
  await setRoutingCell(tx, address, { kind: "station", stationId: bar!.id }, [
    { periodId: lunch, target: { kind: "station", stationId: kitchen!.id } },
  ]);
  let makersAsked = 0;
  return {
    ...venue,
    lunchMenu: venue.lunch,
    dinnerMenu: venue.dinner,
    get makersAsked() {
      return makersAsked;
    },
    departmentId,
    address,
    lunch,
    dinner,
    kitchen: kitchen!.id,
    bar: bar!.id,
    async open(slots: MenuSlot[]) {
      await replaceMenuWeek(
        tx,
        departmentId,
        week({ slots }),
        venue.midday,
        await readBusinessDayScheduleRevision(tx),
      );
    },
    async decide(at: Date, stationId?: string, routedAt = at) {
      const service = await resolveDepartmentService(tx, departmentId, at);
      const dish = { key: "sirloin", menuId: venue.lunch, productId: venue.sirloin, stationId };
      return (
        await lastOrderDishes(service.lastOrders, venue.zoneId, [dish], () =>
          routingAt(tx, routedAt),
        )
      ).get("sirloin");
    },
    /** Minutes from `at` to each dish's stop, read at `at`; the soup is a main Kitchen makes. */
    async stops(at: Date) {
      const service = await resolveDepartmentService(tx, departmentId, at);
      const dishes = [
        { key: "main", productId: venue.soup },
        { key: "dessert", productId: venue.sirloin },
        { key: "toast", productId: venue.bravas },
      ].map((dish) => ({ ...dish, menuId: venue.lunch }));
      const stops = await dishStopTimes(service.lastOrders, venue.zoneId, dishes, async () => {
        const resolver = await routingAt(tx, at);
        return {
          ...resolver,
          makers: (...asked: Parameters<typeof resolver.makers>) => {
            makersAsked += 1;
            return resolver.makers(...asked);
          },
        };
      });
      return Object.fromEntries(
        [...stops].map(([key, { stopsAt, route }]) => [
          key,
          { after: stopsAt === null ? null : stopsAt - service.lastOrders!.minute, route },
        ]),
      );
    },
  };
}

it("hands a dish to the contiguous period that offers it only in its set menu", async () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [
        { kind: "station", stationId: v.kitchen, minutes: -15 },
        { kind: "station", stationId: v.bar, minutes: -30 },
      ],
    });
    await v.open([
      { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
      { periodId: v.dinner, startsAt: "15:00", endsAt: "18:00" },
    ]);
    for (const time of ["14:50", "15:00"]) {
      const at = new Date(`2026-10-05T${time}:00+02:00`);
      expect(await v.decide(at), time).toMatchObject({
        stopped: false,
        route: { kind: "station", stationId: v.bar },
      });
      expect(await v.decide(at, v.kitchen), time).toMatchObject({
        stopped: false,
        route: { kind: "station", stationId: v.kitchen },
      });
    }
  }));

it("checks another ended period that sold the same dish", async () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: -15 }],
    });
    await updateMenuPeriod(tx, v.dinner, {
      lastOrders: [{ kind: "station", stationId: v.bar, minutes: 60 }],
    });
    await v.open([
      { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
      { periodId: v.dinner, startsAt: "15:00", endsAt: "16:00" },
    ]);
    expect(await v.decide(new Date("2026-10-05T16:10:00+02:00"))).toMatchObject({
      stopped: false,
      route: { kind: "station", stationId: v.bar },
    });
  }));

it("an unconfigured stand-in keeps taking orders until the period ends", async () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: -15 }],
    });
    const at = new Date("2026-10-05T14:50:00+02:00");
    await closeStationForToday(tx, v.kitchen, v.bar, at, await seedActivityActor(tx));
    expect(await v.decide(at)).toMatchObject({
      stopped: false,
      route: { kind: "station", stationId: v.bar },
    });
    expect(await v.decide(new Date("2026-10-05T15:00:00+02:00"))).toMatchObject({
      stopped: true,
      route: { kind: "station", stationId: v.bar },
    });
  }));

it("uses last orders at a period ending at changeover while the zone is closed", async () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await v.open([{ periodId: v.lunch, startsAt: "20:00", endsAt: "06:00" }]);
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [
        { kind: "station", stationId: v.kitchen, minutes: -15 },
        { kind: "station", stationId: v.bar, minutes: -15 },
      ],
    });
    await replaceZoneClosedWeek(
      tx,
      v.zoneId,
      week({ ranges: [{ startsAt: "05:30", endsAt: "06:00" }] }),
      await readBusinessDayScheduleRevision(tx),
    );
    const at = new Date("2026-10-06T05:45:00+02:00");
    await expect(assertZoneTakesNewOrders(tx, v.zoneId, at)).rejects.toMatchObject({
      code: "service_zone.closed",
    });
    expect(await v.decide(at)).toMatchObject({
      stopped: true,
      route: { kind: "station", stationId: v.kitchen },
    });
  }));

it("No preparation stops at its own cutoff", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    const route = { kind: "no_preparation" } as const;
    await setRoutingCell(tx, v.address, route, []);
    await updateMenuPeriod(tx, v.lunch, { lastOrders: [{ ...route, minutes: -15 }] });
    const at = new Date("2026-10-05T14:45:00+02:00");
    expect(await v.decide(at)).toMatchObject({ stopped: true, route });
  }));

const lunchOnly = (v: Awaited<ReturnType<typeof mealtimes>>) =>
  v.open([
    { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
    { periodId: v.dinner, startsAt: "20:00", endsAt: "23:00" },
  ]);
const kitchenMain = (tx: Transaction, v: Awaited<ReturnType<typeof mealtimes>>) =>
  setRoutingCell(
    tx,
    { row: { kind: "product", productId: v.soup }, zoneId: v.zoneId },
    { kind: "station", stationId: v.kitchen },
    [],
  );
const workedExample = (v: Awaited<ReturnType<typeof mealtimes>>, tx: Transaction) =>
  updateMenuPeriod(tx, v.lunch, {
    lastOrders: [
      { kind: "station", stationId: v.kitchen, minutes: -15 },
      { kind: "station", stationId: v.bar, minutes: 60 },
    ],
  });

it("names the period running at the minute asked, not when routing was read", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await workedExample(v, tx);
    await lunchOnly(v);
    const decided = await v.decide(
      new Date("2026-10-05T15:00:00+02:00"),
      undefined,
      new Date("2026-10-05T14:30:00+02:00"),
    );
    expect(decided).toMatchObject({ stopped: false, route: { kind: "station", stationId: v.bar } });
  }));

it("treats a run with no offsets as every station stopping at its end", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await updateMenuPeriod(tx, v.dinner, {
      lastOrders: [{ kind: "station", stationId: v.bar, minutes: 60 }],
    });
    await lunchOnly(v);
    expect(await v.decide(new Date("2026-10-05T14:59:00+02:00"))).toBeUndefined();
    expect(await v.decide(new Date("2026-10-05T15:00:00+02:00"))).toMatchObject({
      stopped: true,
      route: { kind: "station", stationId: v.kitchen },
    });
  }));

it("applies the rule, and lastOrdersFor answers it, when no period has last orders", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await lunchOnly(v);
    const at = new Date("2026-10-05T15:00:00+02:00");
    expect(await v.decide(at)).toMatchObject({
      stopped: true,
      route: { kind: "station", stationId: v.kitchen },
    });
    expect(await (await routingAt(tx, at)).lastOrdersFor(v.departmentId)).toMatchObject({
      departmentId: v.departmentId,
      runs: [
        { periodId: v.lunch, offsets: [] },
        { periodId: v.dinner, offsets: [] },
      ],
    });
  }));

it("counts only an active menu as selling a dish", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    const [{ menuId }] = (await tx
      .select({ menuId: menuPeriods.menuId })
      .from(menuPeriods)
      .where(eq(menuPeriods.id, v.dinner))) as [{ menuId: string }];
    const resolver = await routingAt(tx, new Date("2026-10-05T14:00:00+02:00"));
    expect((await resolver.productsSoldIn([menuId])).size).toBeGreaterThan(0);
    await tx.update(menus).set({ active: false }).where(eq(menus.id, menuId));
    expect(await resolver.productsSoldIn([menuId])).toEqual(new Set());
  }));

it("gives each dish of the worked example its stop and the station it then asks", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await workedExample(v, tx);
    await lunchOnly(v);
    await kitchenMain(tx, v);
    const kitchen = { kind: "station", stationId: v.kitchen };
    const bar = { kind: "station", stationId: v.bar };
    expect(await v.stops(new Date("2026-10-05T14:30:00+02:00"))).toEqual({
      main: { after: 15, route: kitchen },
      dessert: { after: 90, route: bar },
      toast: { after: 90, route: bar },
    });
    expect(v.makersAsked).toBe(2);
  }));

it("stops a dish the next period sells only when that period ends", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await workedExample(v, tx);
    await v.open([
      { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
      { periodId: v.dinner, startsAt: "15:00", endsAt: "18:00" },
    ]);
    expect((await v.stops(new Date("2026-10-05T14:30:00+02:00"))).toast).toEqual({
      after: 210,
      route: { kind: "station", stationId: v.bar },
    });
  }));

it("stops a dish at its stand-in's own offset, or at the end when it has none", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: -15 }],
    });
    await lunchOnly(v);
    await kitchenMain(tx, v);
    const at = new Date("2026-10-05T14:30:00+02:00");
    await closeStationForToday(tx, v.kitchen, v.bar, at, await seedActivityActor(tx));
    const bar = { kind: "station", stationId: v.bar };
    expect((await v.stops(at)).main).toEqual({ after: 30, route: bar });
    await workedExample(v, tx);
    expect((await v.stops(at)).main).toEqual({ after: 90, route: bar });
  }));

it("stops a No preparation dish at its own offset", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    const route = { kind: "no_preparation" } as const;
    await setRoutingCell(
      tx,
      { row: { kind: "product", productId: v.soup }, zoneId: v.zoneId },
      route,
      [],
    );
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [
        { ...route, minutes: -10 },
        { kind: "station", stationId: v.kitchen, minutes: -15 },
      ],
    });
    await lunchOnly(v);
    expect((await v.stops(new Date("2026-10-05T14:30:00+02:00"))).main).toEqual({
      after: 20,
      route,
    });
  }));

it("gives a later block of the same period its own stop, not an earlier block's", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: -15 }],
    });
    await v.open([
      { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
      { periodId: v.lunch, startsAt: "17:00", endsAt: "19:00" },
    ]);
    await kitchenMain(tx, v);
    const kitchen = { kind: "station", stationId: v.kitchen };
    expect((await v.stops(new Date("2026-10-05T18:00:00+02:00"))).main).toEqual({
      after: 45,
      route: kitchen,
    });
    expect((await v.stops(new Date("2026-10-05T18:50:00+02:00"))).main).toEqual({
      after: -5,
      route: kitchen,
    });
  }));

it("stops a dish when a later period that does not sell it starts before its stand-in's cutoff", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await workedExample(v, tx);
    const kitchen = { kind: "station", stationId: v.kitchen } as const;
    await setRoutingCell(tx, v.address, { kind: "station", stationId: v.bar }, [
      { periodId: v.lunch, target: kitchen },
      { periodId: v.dinner, target: kitchen },
    ]);
    await updateMenuPeriod(tx, v.dinner, { menuId: v.brunch });
    await v.open([
      { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
      { periodId: v.dinner, startsAt: "15:30", endsAt: "18:00" },
    ]);
    expect((await v.stops(new Date("2026-10-05T14:30:00+02:00"))).dessert).toEqual({
      after: 60,
      route: kitchen,
    });
    expect((await v.stops(new Date("2026-10-05T18:10:00+02:00"))).dessert).toEqual({
      after: -160,
      route: { kind: "station", stationId: v.bar },
    });
  }));

it("stops a dish whose station goes on past the changeover when the business day ends", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await seedBusinessDay(tx, { dayCutover: "05:00:00" });
    await workedExample(v, tx);
    await v.open([{ periodId: v.lunch, startsAt: "20:00", endsAt: "05:00" }]);
    expect((await v.stops(new Date("2026-10-06T04:55:00+02:00"))).dessert).toEqual({
      after: 5,
      route: { kind: "station", stationId: v.bar },
    });
  }));

it.each([
  ["an ordinary night", "2027-03-21T03:10:00+01:00", -15, "2027-03-21T00:45:00.000Z"],
  ["the night the clocks go forward", "2027-03-28T03:10:00+02:00", -15, "2027-03-28T00:45:00.000Z"],
  ["a minute the clocks skip", "2027-03-28T03:10:00+02:00", 30, "2027-03-28T01:00:00.000Z"],
] as const)("dates Kitchen's stop by the venue's clock on %s", (_, time, minutes, stopped) =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await seedBusinessDay(tx, { dayCutover: "05:00:00" });
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes }],
    });
    await v.open([{ periodId: v.lunch, startsAt: "20:00", endsAt: "02:00" }]);
    await kitchenMain(tx, v);
    const at = new Date(time);
    const service = (await resolveDepartmentService(tx, v.departmentId, at)).lastOrders!;
    const route = { kind: "station", stationId: v.kitchen } as const;
    expect(stopInstant(service, service.runs[0]!, route)).toBe(stopped);
    const main = { key: "main", menuId: service.runs[0]!.menuIds[0]!, productId: v.soup };
    const decisions = await lastOrderDishes(service, v.zoneId, [main], () => routingAt(tx, at));
    expect(decisions.get("main")).toMatchObject({ stopped: true, route });
    const stops = await dishStopTimes(service, v.zoneId, [main], () => routingAt(tx, at));
    expect(lastOrdersInstant(service, stops.get("main")!.stopsAt!)).toBe(stopped);
    expect(
      (await stopInstants(service, v.zoneId, [main], decisions, () => routingAt(tx, at))).get(
        "main",
      ),
    ).toBe(stopped);
  }),
);

it("dates a stop in the hour the clocks repeat by the pass the server is judging", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await seedBusinessDay(tx, { dayCutover: "05:00:00" });
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: 30 }],
    });
    await v.open([{ periodId: v.lunch, startsAt: "20:00", endsAt: "02:00" }]);
    await kitchenMain(tx, v);
    // Sunday 31 October 2027: Madrid's clocks go back from 03:00 to 02:00 at 01:00 UTC, so 02:10,
    // 02:30 and 02:40 each happen twice.
    for (const [time, stopped, stopsAt] of [
      ["2027-10-31T00:10:00Z", false, "2027-10-31T00:30:00.000Z"],
      ["2027-10-31T00:40:00Z", true, "2027-10-31T00:30:00.000Z"],
      ["2027-10-31T01:10:00Z", false, "2027-10-31T01:30:00.000Z"],
      ["2027-10-31T01:40:00Z", true, "2027-10-31T01:30:00.000Z"],
    ] as const) {
      const at = new Date(time);
      const service = (await resolveDepartmentService(tx, v.departmentId, at)).lastOrders!;
      const main = { key: "main", menuId: service.runs[0]!.menuIds[0]!, productId: v.soup };
      const decisions = await lastOrderDishes(service, v.zoneId, [main], () => routingAt(tx, at));
      expect(decisions.get("main")?.stopped ?? false, time).toBe(stopped);
      const stops = await dishStopTimes(service, v.zoneId, [main], () => routingAt(tx, at));
      const read = lastOrdersInstant(service, stops.get("main")!.stopsAt!);
      expect(read, time).toBe(stopsAt);
      expect(Date.parse(read) <= at.getTime(), time).toBe(stopped);
      if (stopped)
        expect(
          (await stopInstants(service, v.zoneId, [main], decisions, () => routingAt(tx, at))).get(
            "main",
          ),
          time,
        ).toBe(stopsAt);
    }
  }));

it("moves menu-state's last-orders revision when the clocks go back over a stop, and only then", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await seedBusinessDay(tx, { dayCutover: "05:00:00" });
    await updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: 30 }],
    });
    await v.open([{ periodId: v.lunch, startsAt: "20:00", endsAt: "02:00" }]);
    await kitchenMain(tx, v);
    const revision = async (time: string) =>
      (await menuState(tx, v.zoneId, new Date(time))).lastOrdersRevision;
    const first = await revision("2027-10-31T00:10:00Z");
    expect(await revision("2027-10-31T00:40:00Z")).toBe(first);
    const second = await revision("2027-10-31T01:10:00Z");
    expect(second).not.toBe(first);
    expect(await revision("2027-10-31T01:40:00Z")).toBe(second);
  }));

it("tells a station's own stop from a dish stopping because a later period does not sell it", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await workedExample(v, tx);
    const kitchen = { kind: "station", stationId: v.kitchen } as const;
    const bar = { kind: "station", stationId: v.bar } as const;
    await setRoutingCell(tx, v.address, bar, [
      { periodId: v.lunch, target: kitchen },
      { periodId: v.dinner, target: kitchen },
    ]);
    await updateMenuPeriod(tx, v.dinner, { menuId: v.brunch });
    await v.open([
      { periodId: v.lunch, startsAt: "12:00", endsAt: "15:00" },
      { periodId: v.dinner, startsAt: "15:30", endsAt: "18:00" },
    ]);
    await kitchenMain(tx, v);
    const read = async (time: string) => {
      const at = new Date(`2026-10-05T${time}:00+02:00`);
      const service = (await resolveDepartmentService(tx, v.departmentId, at)).lastOrders!;
      const menuId = service.runs[0]!.menuIds[0]!;
      const dishes = [
        { key: "main", menuId, productId: v.soup },
        { key: "dessert", menuId, productId: v.sirloin },
      ];
      const stops = await dishStopTimes(service, v.zoneId, dishes, () => routingAt(tx, at));
      const decisions = await lastOrderDishes(service, v.zoneId, dishes, () => routingAt(tx, at));
      const instants = await stopInstants(service, v.zoneId, dishes, decisions, () =>
        routingAt(tx, at),
      );
      return { stops: Object.fromEntries(stops), instants: Object.fromEntries(instants) };
    };
    expect((await read("14:30")).stops).toEqual({
      main: { stopsAt: 525, route: kitchen, ownStop: true },
      dessert: { stopsAt: 570, route: kitchen, ownStop: false },
    });
    // Bar, which Lunch's dessert asks once Dinner has ended, stops taking it at 16:00.
    expect(await read("18:10")).toEqual({
      stops: {
        main: { stopsAt: 525, route: kitchen, ownStop: true },
        dessert: { stopsAt: 570, route: bar, ownStop: false },
      },
      instants: { main: "2026-10-05T12:45:00.000Z", dessert: null },
    });
  }));

it("checks preparation against the pickup station even when the bar still takes orders", () =>
  withTransaction(suite.db, async (tx) => {
    const v = await mealtimes(tx);
    await workedExample(v, tx);
    await lunchOnly(v);
    await updateMenuPeriod(tx, v.lunch, {
      menuId: v.dinnerMenu,
      onlineMenu: { menuId: v.lunchMenu },
    });
    const at = (time: string) => new Date(`2026-10-05T${time}:00+02:00`);
    const wanted = at("14:55");
    const { service, offers } = await collectionOffers(tx, v.zoneId, wanted);
    expect(offers.defaultMenuId).toBe(v.lunchMenu);
    const dish = { key: "main", menuId: v.lunchMenu, productId: v.sirloin };
    const decide = async (start: string) =>
      (
        await lastOrderDishes(
          service.lastOrders,
          v.zoneId,
          [dish],
          () => routingAt(tx, wanted),
          at(start),
        )
      ).get("main");
    const route = { kind: "station", stationId: v.kitchen };
    expect(await decide("14:44")).toMatchObject({ stopped: false, route });
    expect(await decide("14:45")).toMatchObject({ stopped: true, route });
    expect(await decide("14:46")).toMatchObject({ stopped: true, route });
  }));

it("judges only a dish that is made or needs no preparation, against a period that sells it", async () => {
  const run = (periodId: string, start: number, end: number, minutes = 0) => {
    const offsets = [{ kind: "station" as const, stationId: "bar", minutes }];
    const names = { periodId, periodName: periodId, occurrenceKey: "", menuIds: [periodId] };
    return { ...names, start, end, offsets };
  };
  const runs = [run("lunch", 720, 900, -30), run("dinner", 900, 1080)];
  const clock = { timeZone: "UTC", businessDay: "2026-10-05", dayCutover: "00:00" };
  const bar = { kind: "station", stationId: "bar" } as const;
  const made = { kind: "made", route: bar } as const;
  const nobody = { kind: "no_station" } as const;
  const decide = async (
    minute: number,
    [lunch, dinner]: readonly (typeof made | typeof nobody)[],
    dish: { menuId?: string; stationId?: string | null } = {},
    pickup?: string,
  ) => {
    const at = "2026-10-05T12:00:00Z";
    const routing = async () => ({
      makers: async (_zone: string, _ids: readonly string[], period: unknown) =>
        new Map([["soup", (period === "lunch" ? lunch : period === "dinner" ? dinner : nobody)!]]),
      productsSoldIn: async () => new Set<string>(),
    });
    const service = { departmentId: "deli", minute, dayEnd: 1440, runs, clock: { ...clock, at } };
    const dishes = [{ key: "soup", menuId: "lunch", productId: "soup", ...dish }];
    const last = pickup === undefined ? undefined : new Date(pickup);
    const decisions = await lastOrderDishes(service, "counter", dishes, routing, last);
    const decision = decisions.get("soup");
    return decision && { route: decision.route, stopped: decision.stopped };
  };
  expect(await decide(880, [made, nobody])).toEqual({ route: bar, stopped: true });
  expect(await decide(880, [nobody, made])).toBeUndefined();
  expect(await decide(880, [made, made], { menuId: "dinner" })).toBeUndefined();
  const unprepared = { stationId: null };
  const route = { kind: "no_preparation" };
  expect(await decide(880, [made, made], unprepared)).toEqual({ route, stopped: false });
  expect(await decide(910, [made, made], unprepared)).toEqual({ route, stopped: true });

  const last = "2026-10-05T14:30:00Z";
  expect(await decide(840, [made, made], {}, last)).toEqual({ route: bar, stopped: true });
  expect(await decide(840, [nobody, made], {}, last)).toBeUndefined();
  expect(await decide(600, [made, made], {}, last)).toBeUndefined();
});
