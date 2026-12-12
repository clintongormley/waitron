import { afterEach, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { workingOrderLines, devices, withTransaction, type Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  addProductToMenu,
  createCategory,
  createMenu,
  createProduct,
  updateCategory,
} from "@waitron/menu";
import { newRowId, type LastOrdersState } from "@waitron/shared";
import {
  createServiceZone,
  readBusinessDayScheduleRevision,
  replaceMenuWeek,
  replaceZoneClosedWeek,
  saveMenuPeriod,
  setRoutingCell,
  updateMenuPeriod,
} from "@waitron/venue-service";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { createStation, updateStation } from "./kitchen.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import {
  createBareDepartment,
  provisionSignedInTill,
  sendAsTill,
} from "./testing/signed-in-till.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

afterEach(() => {
  vi.useRealTimers();
});

const OPERATOR = "cccccccc-0000-4000-8000-0000000000f1";

const at = (time: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`2026-10-05T${time}:00+02:00`));
};
const atInstant = (iso: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
};
const instant = (time: string) => new Date(`2026-10-05T${time}:00+02:00`).toISOString();

let nifCounter = 0;

/**
 * Lunch sells the Lunch menu 12:00–15:00 every day, with Kitchen stopping 15 minutes before its end
 * and Bar an hour after. The Steak is made by Kitchen; the Flan by Kitchen during Lunch and by Bar
 * at any other time.
 */
async function lunchVenue(
  { startsAt, endsAt, from } = {
    startsAt: "12:00",
    endsAt: "15:00",
    from: "2026-10-05T10:00:00+02:00",
  },
) {
  return provisionSignedInTill(suite.db, {
    taxId: nifWithControlLetter(73_000_000 + ++nifCounter),
    dayCutover: "05:00",
    seed: async (tx) => {
      const effective = new Date(from);
      const restaurant = await createBareDepartment(tx, "Restaurant", effective);
      const zoneId = (
        await createServiceZone(tx, {
          name: "Dining room",
          departmentId: restaurant,
          orderStart: "table",
        })
      ).id;
      const menu = (await createMenu(tx, { name: "Lunch" })).id;
      const product = async (name: string) =>
        (
          await createProduct(tx, {
            categoryId: null,
            name,
            pricingUnit: "each",
            unitPrice: "6.00",
          })
        ).id;
      const flanId = await product("Flan");
      const steakId = await product("Steak");
      const steak = (await addProductToMenu(tx, { menuId: menu, productId: steakId })).id;
      const flan = (await addProductToMenu(tx, { menuId: menu, productId: flanId })).id;
      await publishWorkingMenu(tx, menu);
      const lunch = (
        await saveMenuPeriod(tx, restaurant, {
          name: "Lunch",
          menuId: menu,
          staffMenuIds: [],
        })
      ).id;
      await replaceMenuWeek(
        tx,
        restaurant,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [{ periodId: lunch, startsAt, endsAt }],
        })),
        effective,
        1,
      );
      const kitchen = (await createStation(tx, { name: "Kitchen", isDefault: true })).id;
      const bar = (await createStation(tx, { name: "Bar" })).id;
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: flanId }, zoneId },
        { kind: "station", stationId: bar },
        [{ periodId: lunch, target: { kind: "station", stationId: kitchen } }],
      );
      await updateMenuPeriod(tx, lunch, {
        lastOrders: [
          { kind: "station", stationId: kitchen, minutes: -15 },
          { kind: "station", stationId: bar, minutes: 60 },
        ],
      });
      const tables: string[] = [];
      for (const label of ["1", "2", "3", "4"])
        tables.push((await createTable(tx, { label, zoneId })).id);
      return {
        departmentId: restaurant,
        startingZoneId: zoneId,
        zoneId,
        lunch,
        menu,
        steak,
        steakId,
        flan,
        flanId,
        kitchen,
        bar,
        tables,
      };
    },
  });
}

type Venue = Awaited<ReturnType<typeof lunchVenue>>;

const origin = (v: Venue) => ({
  ...v.cfg,
  origin: { source: "readiness_test" as const, deviceId: null },
});

async function read(v: Venue, billId?: string): Promise<LastOrdersState> {
  const query = billId === undefined ? "" : `&billId=${billId}`;
  const answer = await sendAsTill(v, "GET", `/api/last-orders?zoneId=${v.zoneId}${query}`);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return answer.body as unknown as LastOrdersState;
}

const seat = (v: Venue, table: number, ordering: boolean) =>
  withTransaction(suite.db, (tx) =>
    openPartyTab(tx, origin(v), {
      tableId: v.tables[table]!,
      ...(ordering ? { lines: [{ menuItemId: v.steak, quantity: "1" }] } : {}),
    }),
  );

const nothing = (now: string, timeZone = "Europe/Madrid") => ({
  stations: [],
  menus: [],
  dishes: [],
  now: instant(now),
  timeZone,
});

const dishes = (v: Venue, steakStops: string, flanStops: string, flanAsks = v.bar) => [
  {
    menuId: v.menu,
    menuItemId: v.steak,
    stopsAt: instant(steakStops),
    stationId: v.kitchen,
    ownStop: true,
    noPreparation: false,
  },
  {
    menuId: v.menu,
    menuItemId: v.flan,
    stopsAt: instant(flanStops),
    stationId: flanAsks,
    ownStop: true,
    noPreparation: false,
  },
];

it("gives each dish its stop and station while Lunch runs, read at 14:30", async () => {
  at("14:30");
  const v = await lunchVenue();
  const answer = await read(v);
  expect(answer).toEqual({
    stations: [
      { id: v.bar, name: "Bar" },
      { id: v.kitchen, name: "Kitchen" },
    ],
    menus: [{ menuId: v.menu, periodName: "Lunch", ended: false, until: null }],
    dishes: expect.arrayContaining(dishes(v, "14:45", "16:00")),
    now: instant("14:30"),
    timeZone: "Europe/Madrid",
  });
  expect(answer.dishes).toHaveLength(2);
  // The Counter's unsaved basket sends an id with no bill behind it.
  expect(await read(v, newRowId())).toEqual(answer);
});

it("gives a set menu's dish the stop and station the same dish has a la carte", async () => {
  at("14:30");
  const v = await lunchVenue();
  const daily = await withTransaction(suite.db, (tx) => setMenuOnFullMenu(tx, v.menu, v.flanId));
  const answer = await read(v);
  expect(answer.dishes).toEqual(
    expect.arrayContaining([
      ...dishes(v, "14:45", "16:00"),
      {
        menuId: v.menu,
        menuItemId: daily.menuItemId,
        menuVersionId: daily.versionId,
        stopsAt: instant("16:00"),
        stationId: v.bar,
        ownStop: true,
        noPreparation: false,
      },
    ]),
  );
  expect(answer.dishes).toHaveLength(3);
});

it("gives Lunch's menus at 15:20 to a bill whose party, joined or not, ordered during Lunch, and to no other", async () => {
  at("14:30");
  const v = await lunchVenue();
  const lunchBill = await seat(v, 0, true);
  at("15:10");
  const lateBill = await seat(v, 1, false);
  at("15:20");
  const answer = await read(v, lunchBill.tabId);
  const lunchMenus = [
    { menuId: v.menu, periodName: "Lunch", ended: true, until: instant("16:00") },
  ];
  expect(answer).toMatchObject({ menus: lunchMenus, now: instant("15:20") });
  expect(answer.dishes).toEqual(expect.arrayContaining(dishes(v, "14:45", "16:00")));
  expect(await read(v, lateBill.tabId)).toEqual(nothing("15:20"));
  expect(await read(v)).toEqual(nothing("15:20"));
  expect(await read(v, newRowId())).toEqual(nothing("15:20"));
  await withTransaction(suite.db, (tx) =>
    combineParties(tx, origin(v), {
      from: lunchBill.partyId,
      into: lateBill.partyId,
      tables: "join",
      operatorId: OPERATOR,
    }),
  );
  expect((await read(v, lateBill.tabId)).menus).toEqual(lunchMenus);
});

it.each([
  ["14:58", true],
  ["15:02", false],
] as const)("counts an unsent dish added at %s: %s", async (added, counts) => {
  at("14:50");
  const v = await lunchVenue();
  const party = await seat(v, 0, false);
  at(added);
  await withTransaction(suite.db, (tx) =>
    saveDraftForTest(tx, party.partyId, OPERATOR, {
      billId: party.tabId,
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: v.steak, quantity: "1" }],
    }),
  );
  at("15:20");
  expect((await read(v, party.tabId)).menus).toEqual(
    counts ? [{ menuId: v.menu, periodName: "Lunch", ended: true, until: instant("16:00") }] : [],
  );
});

it("counts an unsent dish added before the clocks go forward, read after they have", async () => {
  atInstant("2027-03-27T23:00:00+01:00");
  const v = await lunchVenue({
    startsAt: "22:00",
    endsAt: "02:00",
    from: "2027-03-27T10:00:00+01:00",
  });
  const party = await seat(v, 0, false);
  atInstant("2027-03-28T01:50:00+01:00");
  await withTransaction(suite.db, (tx) =>
    saveDraftForTest(tx, party.partyId, OPERATOR, {
      billId: party.tabId,
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: v.steak, quantity: "1" }],
    }),
  );
  // 30 minutes later, though the clocks read 90 minutes later.
  atInstant("2027-03-28T03:20:00+02:00");
  expect((await read(v, party.tabId)).menus).toEqual([
    { menuId: v.menu, periodName: "Lunch", ended: true, until: expect.any(String) },
  ]);
});

it("does not count an unsent dish added on an earlier day", async () => {
  atInstant("2026-10-05T14:00:00+02:00");
  const v = await lunchVenue();
  const party = await seat(v, 0, false);
  atInstant("2026-10-05T14:30:00+02:00");
  await withTransaction(suite.db, (tx) =>
    saveDraftForTest(tx, party.partyId, OPERATOR, {
      billId: party.tabId,
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: v.steak, quantity: "1" }],
    }),
  );
  atInstant("2026-10-06T15:30:00+02:00");
  expect((await read(v, party.tabId)).menus).toEqual([]);
});

it.each([false, true])("checks Flan across Kitchen last orders, set menu %s", async (setMenu) => {
  at("14:30");
  const v = await lunchVenue();
  const deviceId = v.cookie.split("; ")[1]!.split("=")[1]!.split(".")[0]!;
  await suite.db
    .update(devices)
    .set({ madeHereStationIds: [v.kitchen] })
    .where(eq(devices.id, deviceId));
  const daily = setMenu
    ? await withTransaction(suite.db, (tx) => setMenuOnFullMenu(tx, v.menu, v.flanId))
    : undefined;
  const ask = () =>
    sendAsTill(v, "POST", "/api/dead-ends/sale", {
      zoneId: v.zoneId,
      step: "place",
      lines: [
        daily
          ? {
              menuItemId: daily.menuItemId,
              menuVersionId: daily.versionId,
              setMenuId: daily.menuId,
              quantity: "1",
            }
          : { menuItemId: v.flan, quantity: "1" },
      ],
    });
  expect(await ask()).toMatchObject({ status: 200, body: { needsPreparation: false } });
  at("14:50");
  expect(await ask()).toMatchObject({ status: 200, body: { needsPreparation: true } });
});

it("uses the saved department for Flan after a move to a counter with earlier last orders", async () => {
  at("14:30");
  const v = await lunchVenue();
  const id = newRowId();
  expect(
    await sendAsTill(v, "POST", "/api/working-orders", {
      id,
      dining: "eat_in",
      zoneId: v.zoneId,
      lines: [{ menuItemId: v.flan, quantity: "1" }],
    }),
  ).toMatchObject({ status: 200 });
  const [dish] = await withTransaction(suite.db, async (tx) => {
    const from = new Date("2026-10-05T10:00:00+02:00");
    const original = await createBareDepartment(tx, "Terrace", from);
    const period = await saveMenuPeriod(tx, original, {
      name: "Lunch",
      menuId: v.menu,
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      original,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [{ periodId: period.id, startsAt: "12:00", endsAt: "15:00" }],
      })),
      from,
      1,
    );
    return tx
      .update(workingOrderLines)
      .set({ offerDepartmentId: original })
      .where(eq(workingOrderLines.workingOrderId, id))
      .returning({ id: workingOrderLines.id });
  });
  const deviceId = v.cookie.split("; ")[1]!.split("=")[1]!.split(".")[0]!;
  await suite.db
    .update(devices)
    .set({ madeHereStationIds: [v.kitchen] })
    .where(eq(devices.id, deviceId));
  at("14:50");
  expect(
    await sendAsTill(v, "POST", "/api/dead-ends/sale", {
      workingOrderId: id,
      step: "place",
      lines: [{ workingOrderLineId: dish!.id, menuItemId: v.flan, quantity: "1" }],
    }),
  ).toMatchObject({ status: 200, body: { sends: true, needsPreparation: false } });
});

it("stops every dish at Lunch's end when no station has last orders", async () => {
  at("14:30");
  const v = await lunchVenue();
  await withTransaction(suite.db, (tx) => updateMenuPeriod(tx, v.lunch, { lastOrders: [] }));
  const answer = await read(v);
  expect(answer.dishes).toEqual(expect.arrayContaining(dishes(v, "15:00", "15:00", v.kitchen)));
  expect(answer.stations).toEqual([{ id: v.kitchen, name: "Kitchen" }]);
});

it.each([
  [
    "the zone is closed",
    "Europe/Madrid",
    async (v: Venue) =>
      withTransaction(suite.db, async (tx) =>
        replaceZoneClosedWeek(
          tx,
          v.zoneId,
          [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
            weekday,
            ranges: [{ startsAt: "14:00", endsAt: "15:00" }],
          })),
          await readBusinessDayScheduleRevision(tx),
        ),
      ),
  ],
  [
    "the venue's clock cannot be read",
    "Nowhere/Never",
    async () =>
      suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${"Nowhere/Never"}) where module = 'business_day'`,
      ),
  ],
] as const)("answers no dishes while %s, in the venue's time zone", async (_, timeZone, stop) => {
  at("14:30");
  const v = await lunchVenue();
  await stop(v);
  expect(await read(v)).toEqual(nothing("14:30", timeZone));
});

it("moves menu-state's last-orders revision when a period's last orders, the Routes, the category tree or a station's name change, not as time passes", async () => {
  at("14:30");
  const v = await lunchVenue();
  const revision = async () => {
    const answer = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.zoneId}`);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return (answer.body as { lastOrdersRevision?: unknown }).lastOrdersRevision;
  };
  let last = await revision();
  expect(last).toEqual(expect.any(String));
  at("14:31");
  expect(await revision()).toBe(last);
  const moves = async (change: (tx: Transaction) => Promise<unknown>) => {
    await withTransaction(suite.db, change);
    const next = await revision();
    expect(next).not.toBe(last);
    last = next;
  };
  await moves((tx) =>
    updateMenuPeriod(tx, v.lunch, {
      lastOrders: [{ kind: "station", stationId: v.kitchen, minutes: -30 }],
    }),
  );
  const steakCell = { row: { kind: "product" as const, productId: v.steakId }, zoneId: v.zoneId };
  await moves((tx) => setRoutingCell(tx, steakCell, { kind: "station", stationId: v.bar }));
  await moves((tx) =>
    setRoutingCell(tx, steakCell, { kind: "station", stationId: v.bar }, [
      { periodId: v.lunch, target: { kind: "station", stationId: v.kitchen } },
    ]),
  );
  const [desserts, sweets] = await withTransaction(suite.db, async (tx) => [
    (await createCategory(tx, { name: "Desserts" })).id,
    (await createCategory(tx, { name: "Sweets" })).id,
  ]);
  last = await revision();
  await moves((tx) => updateCategory(tx, sweets!, { parentId: desserts! }));
  await moves((tx) => updateStation(tx, v.bar, { name: "Terrace bar" }));
});
