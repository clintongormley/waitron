import { collectionTimes } from "./collection-times.js";
import {
  clearServiceDeleteSettings,
  readServiceDeleteSettings,
} from "./service-delete-settings.js";
import { COLLECTION_SETTINGS, collectionChoice } from "./collection-settings.js";
import { readCollectionManagement, saveCollectionSettings } from "./collection-management.js";
import { VENUE_SERVICE } from "./service.js";
import { stampFixtureLineContexts } from "./testing/zone-menus.js";
import { VENUE_SERVICE_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";
import { departments, replaceTransferredSettings, readSettings, VENUE_SETTINGS } from "@waitron/db";
import { seedPerson, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  addProductToMenu,
  addSetMenuDishes,
  addMember,
  requireMenuRoot,
  buildMenuDocument,
  createMenu,
  deleteMenu,
  createProduct,
  menuDocumentHash,
  NO_LIVE_FIELDS,
  publishMenu,
  queueMenuPublication,
} from "@waitron/menu";
import {
  CORE_MIGRATIONS,
  readVenueClock,
  openingHours,
  menus,
  categories,
  floorZones,
  kitchenStations,
  kitchenCourses,
  menuPeriods,
  products,
  routingCellPeriods,
  routingCells,
  specialDayDates,
  withTransaction,
  workingOrderLines,
  type Database,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { serviceMomentAt } from "./service-day.js";
import * as calendar from "./day-resolver.js";
import { occurrenceKey } from "./floor-layout-due.js";
import { addDays } from "./hours-rules.js";
import { CALENDAR_COLOURS } from "./hours-types.js";
import { localTimeOccurrences } from "./hours-occurrences.js";
import {
  departmentDay,
  serviceForDay,
  replaceDeletedPeriodMenus,
  placeOpenPeriod,
  readOpeningHoursModel,
  readMenuDeletePeriods,
  replaceMenuWeek,
  resolveDefaultMenu,
  resolveDepartmentService,
  saveMenuPeriod,
  updateMenuPeriod,
} from "./menu-timetable.js";
import type { MenuSlot, MenuWeekDay } from "./menu-timetable-types.js";
import { deletePeriod } from "./period-delete.js";
import { readSeasons } from "./seasons.js";
import type { PaintRange } from "./day-paint.js";
import { deleteSpecialDay, saveSpecialDay } from "./special-days.js";
import { replaceZoneClosedWeek } from "./zone-closed-times.js";
import {
  configureZone,
  createDepartment,
  listDepartments,
  listZoneOffers,
  collectionOffers,
  collectionDay,
  menuState,
  listVenueReadiness,
  resolveZoneContext,
  recordOrderServiceContext,
} from "./operations.js";
import { offerMenuThroughZone } from "./testing/zone-menus.js";
import { clockChangeAfter, minutesAfter } from "./testing/clock-change.js";
import { starterSeasonName, type StarterSeason } from "./testing/starter-seasons.js";
import { STARTER_PERIOD_NAMES } from "./starter-content.js";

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
afterEach(() => {
  vi.restoreAllMocks();
});

const scoped = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(db, fn);
const ZONE = "Europe/Madrid";
/** Wednesday 7 October 2026, 12:00 in Madrid: the writers' "now". */
const AT = new Date("2026-10-07T10:00:00Z");
const MONDAY = "2026-10-12";
const TUESDAY = "2026-10-13";
const SATURDAY = "2026-10-17";
const CHRISTMAS = "2026-12-25";

/** The instant the venue's clock shows `time` on `date`; the later one with `occurrence` 1. */
const madrid = (date: string, time: string, occurrence = 0): Date => {
  const instant = localTimeOccurrences(date, time, ZONE)[occurrence];
  if (instant === undefined) throw new Error(`${date} ${time} does not occur ${occurrence}`);
  return instant;
};

async function publish(tx: Transaction, menuId: string): Promise<string> {
  const { document } = await buildMenuDocument(tx, menuId);
  return (await publishMenu(tx, menuId, menuDocumentHash(document), "person-1")).versionId;
}

const MENU_NAMES = [
  "Breakfast",
  "Lunch",
  "Dinner",
  "Drinks",
  "Coffee",
  "Cocktails",
  "Nightcaps",
  "Christmas brunch",
  "Deli takeaway",
] as const;
type MenuName = (typeof MENU_NAMES)[number];

const slot = (periodId: string, startsAt: string, endsAt: string): MenuSlot => ({
  periodId,
  startsAt,
  endsAt,
});
const weekOf = (fill: (weekday: number) => MenuSlot[]): MenuWeekDay[] =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots: fill(weekday) }));

describe("deleting a period menu", () => {
  async function collect(
    tx: Transaction,
    v: { bar: string; restaurant: string; counter: string },
    where = "bar",
  ) {
    await configureZone(tx, { zoneId: v.bar, departmentId: v.restaurant, orderStart: "counter" });
    const zoneId = where === "deli" ? v.counter : v.bar;
    await saveCollectionSettings(tx, {
      doc: { ...(await collectionChoice(tx)).doc, enabled: where !== "off", zoneId },
      expectedRevision: 0,
      personId: "person-1",
    });
  }

  it("reserves each collection address for one department regardless of capitals", async () => {
    const v = await venue();
    await scoped(async (tx) => {
      const defaults = (await collectionChoice(tx)).doc;
      const save = (id: string, address: string, expectedRevision: number) =>
        saveCollectionSettings(
          tx,
          { doc: { ...defaults, address }, expectedRevision, personId: "person-1" },
          id,
        );
      await save(v.deli, "Deli", 0);
      await save(v.deli, "deli", 1);
      await expect(save(v.restaurant, "DELI", 2)).rejects.toMatchObject({
        code: "settings.invalid",
        params: { field: "address" },
      });
      await expect(save(v.restaurant, "eat/in", 2)).rejects.toMatchObject({
        code: "settings.invalid",
        params: { field: "address" },
      });
      await save(v.restaurant, "Eat-In", 2);
      expect((await readCollectionManagement(tx, AT, v.restaurant)).doc.address).toBe("eat-in");
      expect((await readCollectionManagement(tx, AT, v.deli)).doc.address).toBe("deli");
    });
  });

  it("saves distinct links for names that give the same address when the second counter opens", async () => {
    const v = await venue();
    await scoped(async (tx) => {
      await tx.update(departments).set({ name: "R\u00e9d Door" }).where(eq(departments.id, v.deli));
      await tx
        .update(departments)
        .set({ name: "Red Door!" })
        .where(eq(departments.id, v.restaurant));
      await collect(tx, v, "deli");
      const { doc } = await collectionChoice(tx, v.deli);
      expect(doc.address).toBeUndefined();
      const saved = await saveCollectionSettings(
        tx,
        {
          doc: { ...doc, zoneId: v.bar },
          personId: "person-1",
          expectedRevision: 1,
        },
        v.restaurant,
      );
      const result = await readSettings(tx, COLLECTION_SETTINGS);
      expect(result.revision).toBe(2);
      expect(saved.doc.address).toBe(result.doc[v.restaurant]!.address);
      expect(
        Object.values(result.doc)
          .map((entry) => entry.address)
          .sort(),
      ).toEqual(["red-door", "red-door-2"]);
    });
  });

  it("gives imported counters links even when a department name contains only emoji", async () => {
    const v = await venue();
    await scoped(async (tx) => {
      await configureZone(tx, { zoneId: v.bar, departmentId: v.restaurant, orderStart: "counter" });
      await tx.update(departments).set({ name: "🍲" }).where(eq(departments.id, v.deli));
      const defaults = (await collectionChoice(tx)).doc;
      const incoming = {
        [v.deli]: { ...defaults, enabled: true, zoneId: v.counter },
        [v.restaurant]: { ...defaults, enabled: true, zoneId: v.bar },
      };
      await replaceTransferredSettings(
        tx,
        [COLLECTION_SETTINGS],
        new Map([["collection", incoming]]),
      );
      await VENUE_SERVICE_CONFIGURATION_TRANSFER.afterImport(tx);
      expect((await collectionChoice(tx, v.deli)).doc.address).toMatch(/^[0-9]+$/);
      expect((await collectionChoice(tx, v.restaurant)).doc.address).toBe("restaurant");
    });
  });

  it("keeps each department's counter and refuses a counter across departments", async () => {
    const v = await venue();
    await scoped(async (tx) => {
      await collect(tx, v, "deli");
      const deli = await collectionChoice(tx, v.deli);
      const save = (zoneId: string) =>
        saveCollectionSettings(
          tx,
          {
            doc: { ...deli.doc, zoneId, limit: 3 },
            expectedRevision: 1,
            personId: "person-1",
          },
          v.restaurant,
        );
      await expect(save(v.counter)).rejects.toMatchObject({
        code: "settings.invalid",
        params: { field: "zoneId" },
      });
      await save(v.bar);
      expect((await collectionChoice(tx, v.deli)).doc).toEqual({ ...deli.doc, address: "deli" });
      expect((await collectionChoice(tx, v.restaurant)).doc).toMatchObject({
        zoneId: v.bar,
        limit: 3,
      });
      expect((await readOpeningHoursModel(tx, AT)).collectionDepartmentIds).toEqual(
        expect.arrayContaining([v.deli, v.restaurant]),
      );
      await expect(readCollectionManagement(tx, AT)).rejects.toMatchObject({
        code: "settings.invalid",
        params: { field: "departmentId" },
      });
      await clearServiceDeleteSettings(tx, [v.counter], v.deli);
      expect((await readSettings(tx, COLLECTION_SETTINGS)).doc).toEqual({
        [v.restaurant]: { ...deli.doc, address: "restaurant", zoneId: v.bar, limit: 3 },
      });
    });
  });

  it("uses a moved counter only after the new department selects it", async () => {
    const v = await venue();
    const { mornings, supper } = v.periods!;
    const menuId = v.menus.Dinner;
    await scoped(async (tx) => {
      await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId } });
      await updateMenuPeriod(tx, supper, { onlineMenu: { menuId } });
      await collect(tx, v, "deli");
      const impacts = () => readMenuDeletePeriods(tx, menuId);
      expect(await impacts()).toEqual([
        expect.objectContaining({ id: supper, replacement: "starting" }),
      ]);
      await configureZone(tx, {
        zoneId: v.counter,
        departmentId: v.restaurant,
        orderStart: "counter",
      });
      expect((await readOpeningHoursModel(tx, AT)).collectionDepartmentIds).toEqual([]);
      expect(await readCollectionManagement(tx, AT, v.deli)).toMatchObject({
        doc: { enabled: false, zoneId: null },
      });
      const settings = await collectionChoice(tx, v.deli);
      await saveCollectionSettings(
        tx,
        { doc: settings.doc, expectedRevision: settings.revision, personId: "person-1" },
        v.restaurant,
      );
      expect((await readOpeningHoursModel(tx, AT)).collectionDepartmentId).toBe(v.restaurant);
      expect(await impacts()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: mornings, replacement: "online" }),
          expect.objectContaining({ id: supper, replacement: "starting_online" }),
        ]),
      );
    });
  });

  it("uses the customer menu after deleting a hidden online choice and moving collection", async () => {
    const v = await timed();
    const { mornings, supper } = v.periods;
    const menuId = v.menus.Dinner;
    await scoped(async (tx) => {
      await collect(tx, v, "deli");
      for (const id of [mornings, supper])
        await updateMenuPeriod(tx, id, { onlineMenu: { menuId } });
      await replaceDeletedPeriodMenus(tx, menuId, { [supper]: v.menus.Lunch });
      await deleteMenu(tx, menuId, "person-1");
      await configureZone(tx, {
        zoneId: v.counter,
        departmentId: v.restaurant,
        orderStart: "counter",
      });
      const day = await collectionDay(tx, v.counter, madrid(MONDAY, "08:00"));
      expect(day.periods).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            periodId: mornings,
            startsAt: "09:00",
            menuId: v.menus.Breakfast,
          }),
          expect.objectContaining({ periodId: supper, menuId: v.menus.Lunch }),
        ]),
      );
    });
  });

  it("replaces a fixed online menu only in the roles that used it", async () => {
    const v = await venue();
    const { Breakfast, Lunch, Dinner } = v.menus;
    const { mornings, noon, supper } = v.periods!;
    await scoped(async (tx) => {
      await collect(tx, v);
      const onlineMenu = { menuId: Lunch };
      await updateMenuPeriod(tx, mornings, { onlineMenu });
      await updateMenuPeriod(tx, noon, { onlineMenu });
      await updateMenuPeriod(tx, supper, { onlineMenu, staffMenuIds: [Lunch] });
      expect(await readMenuDeletePeriods(tx, Lunch)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: mornings, replacement: "online", removesStaffMenu: false }),
          expect.objectContaining({ id: noon, replacement: "starting_online" }),
          expect.objectContaining({ id: supper, replacement: "online", removesStaffMenu: true }),
        ]),
      );
      await expect(
        replaceDeletedPeriodMenus(tx, Lunch, { [noon]: Dinner, [supper]: Breakfast }),
      ).rejects.toMatchObject({
        code: "menu_period.delete_replacement",
        params: { periodId: mornings },
      });
      await replaceDeletedPeriodMenus(tx, Lunch, {
        [mornings]: Dinner,
        [noon]: Dinner,
        [supper]: Breakfast,
      });
      for (const [id, menuId, replacement] of [
        [mornings, Breakfast, Dinner],
        [noon, Dinner, Dinner],
        [supper, Dinner, Breakfast],
      ] as const) {
        const [stored] = await tx.select().from(menuPeriods).where(eq(menuPeriods.id, id));
        expect(stored).toMatchObject({
          menuId,
          staffMenuIds: [],
          onlineMenu: { menuId: replacement },
        });
      }
    });
  });

  it("promotes a staff choice and removes the retired menu from other periods", async () => {
    const v = await venue();
    const { Breakfast, Lunch, Dinner } = v.menus;
    const { mornings, supper } = v.periods!;
    await scoped(async (tx) => {
      const lastOrders = [{ kind: "no_preparation" as const, minutes: 30 }];
      await updateMenuPeriod(tx, mornings, { staffMenuIds: [Lunch, Dinner], lastOrders });
      await updateMenuPeriod(tx, supper, { staffMenuIds: [Breakfast] });
      await expect(
        replaceDeletedPeriodMenus(tx, Breakfast, { [mornings]: Lunch, [supper]: Lunch }),
      ).rejects.toMatchObject({
        code: "menu_period.delete_replacement",
        params: { periodId: supper },
      });
      await replaceDeletedPeriodMenus(tx, Breakfast, { [mornings]: Lunch });
      expect(await tx.select().from(menuPeriods).where(eq(menuPeriods.id, mornings))).toEqual([
        expect.objectContaining({
          name: "Mornings",
          menuId: Lunch,
          staffMenuIds: [Dinner],
          lastOrders,
        }),
      ]);
      expect(await tx.select().from(menuPeriods).where(eq(menuPeriods.id, supper))).toEqual([
        expect.objectContaining({ name: "Supper", menuId: Dinner, staffMenuIds: [] }),
      ]);
    });
  });

  it("refuses replacing a starting menu with itself", async () => {
    const v = await venue();
    const periodId = v.periods!.mornings;
    await scoped(async (tx) => {
      await expect(
        replaceDeletedPeriodMenus(tx, v.menus.Breakfast, {
          [periodId]: v.menus.Breakfast,
        }),
      ).rejects.toMatchObject({ code: "menu_period.delete_replacement", params: { periodId } });
    });
  });

  it("only enables collection on a counter and keeps the latest saved choices", async () => {
    const v = await venue();
    await scoped(async (tx) => {
      const doc = {
        enabled: true,
        zoneId: v.counter,
        preparationMinutes: 20,
        intervalMinutes: 10,
        limit: 4,
      };
      const save = (changes: Partial<typeof doc>) =>
        saveCollectionSettings(tx, {
          doc: { ...doc, ...changes },
          expectedRevision: 0,
          personId: "person-1",
        });
      expect(await collectionChoice(tx)).toMatchObject({
        revision: 0,
        doc: { enabled: false },
      });
      for (const changes of [
        { zoneId: v.diningRoom },
        { zoneId: "missing" },
        { preparationMinutes: -1 },
        { intervalMinutes: 0 },
        { limit: 1.5 },
      ]) {
        await expect(save(changes)).rejects.toMatchObject({
          code: "settings.invalid",
          params: { field: Object.keys(changes)[0] },
        });
      }
      await save({});
      await expect(save({ limit: 9 })).rejects.toMatchObject({ code: "settings.out_of_date" });
      expect(await collectionChoice(tx)).toMatchObject({ revision: 1, doc });
      expect((await readOpeningHoursModel(tx, AT)).collectionDepartmentId).toBe(v.deli);
    });
  });

  it.each(["off", "deli", "bar"])(
    "protects fixed and inherited online sales with collection at %s",
    async (where) => {
      const v = await venue({ unpublished: ["Dinner"] });
      const { Breakfast, Lunch, Dinner } = v.menus;
      const { mornings, noon } = v.periods!;
      await scoped(async (tx) => {
        const tea = await createProduct(tx, {
          name: "Tea",
          categoryId: null,
          unitId: null,
          unitPrice: "2.00",
        });
        for (const menuId of [Breakfast, Lunch]) {
          await addProductToMenu(tx, { menuId, productId: tea.id });
          await publish(tx, menuId);
        }
        await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: Lunch } });
        await updateMenuPeriod(tx, noon, { staffMenuIds: [Breakfast] });
        await collect(tx, v, where);
        if (where !== "bar") {
          const impacts = await readMenuDeletePeriods(tx, Lunch);
          expect(impacts).toEqual([
            expect.objectContaining({
              id: noon,
              requiresSellable: false,
              choices: expect.arrayContaining([expect.objectContaining({ id: Dinner })]),
            }),
          ]);
          await replaceDeletedPeriodMenus(tx, Lunch, { [noon]: Dinner });
          return;
        }
        const impacts = await readMenuDeletePeriods(tx, Lunch);
        for (const id of [mornings, noon]) {
          expect(impacts.find((period) => period.id === id)).toMatchObject({
            requiresSellable: true,
            choices: [{ id: Breakfast }],
          });
        }
        await expect(
          replaceDeletedPeriodMenus(tx, Lunch, { [mornings]: Dinner, [noon]: Dinner }),
        ).rejects.toMatchObject({ code: "menu_period.delete_replacement" });
        await updateMenuPeriod(tx, noon, { onlineMenu: { menuId: null } });
        await replaceDeletedPeriodMenus(tx, Lunch, { [mornings]: Breakfast, [noon]: Dinner });
      });
    },
  );

  it("requires a sellable staff choice if the starting menu is still a draft", async () => {
    const v = await venue({ unpublished: ["Breakfast", "Dinner"] });
    const { Lunch, Dinner } = v.menus;
    const periodId = v.periods!.mornings;
    await scoped(async (tx) => {
      const drink = await createProduct(tx, {
        name: "Tea",
        categoryId: null,
        unitId: null,
        unitPrice: "2.00",
      });
      await addProductToMenu(tx, { menuId: Lunch, productId: drink.id });
      await publish(tx, Lunch);
      await updateMenuPeriod(tx, v.periods!.noon, { menuId: Dinner });
      await updateMenuPeriod(tx, periodId, { staffMenuIds: [Lunch] });
      expect(await readMenuDeletePeriods(tx, Lunch)).toMatchObject([
        { id: periodId, requiresSellable: true, choices: [] },
      ]);
      for (const replacements of [{}, { [periodId]: Dinner }]) {
        await expect(replaceDeletedPeriodMenus(tx, Lunch, replacements)).rejects.toMatchObject({
          code: "menu_period.delete_replacement",
          params: { periodId },
        });
      }
    });
  });

  it("can preserve service with a replacement that sells only a set menu", async () => {
    const v = await venue();
    const { Breakfast, Lunch } = v.menus;
    const periodId = v.periods!.mornings;
    await scoped(async (tx) => {
      const [course] = await tx
        .insert(kitchenCourses)
        .values({ name: "Soup course" })
        .returning({ id: kitchenCourses.id });
      const [dish] = await tx
        .insert(products)
        .values({
          name: "Soup",
          unitPrice: 400,
          courseId: course!.id,
        })
        .returning({ id: products.id });
      const set = await createMenu(tx, {
        name: "Lunch set",
        kind: "set_menu",
        setPrice: "8.00",
      });
      await addSetMenuDishes(tx, set.id, [{ productId: dish!.id, excludedVariantIds: [] }]);
      await addMember(tx, await requireMenuRoot(tx, Lunch), { kind: "set_menu", menuId: set.id });
      await publish(tx, Lunch);
      await addProductToMenu(tx, { menuId: Breakfast, productId: dish!.id });
      await publish(tx, Breakfast);
      await collect(tx, v);
      await updateMenuPeriod(tx, v.periods!.supper, {
        staffMenuIds: [Breakfast],
        onlineMenu: { menuId: Breakfast },
      });
      expect(await readMenuDeletePeriods(tx, Breakfast)).toContainEqual(
        expect.objectContaining({ id: v.periods!.supper, replacement: "staff_online" }),
      );
      await replaceDeletedPeriodMenus(tx, Breakfast, {
        [periodId]: Lunch,
        [v.periods!.supper]: Lunch,
      });
      const [evening] = await tx
        .select()
        .from(menuPeriods)
        .where(eq(menuPeriods.id, v.periods!.supper));
      expect(evening).toMatchObject({ staffMenuIds: [Lunch], onlineMenu: { menuId: Lunch } });
      const [stored] = await tx.select().from(menuPeriods).where(eq(menuPeriods.id, periodId));
      expect(stored?.menuId).toBe(Lunch);
    });
  });
});

describe("Always fixture periods", () => {
  it("keeps the previous customer menu and staff menus when the fixture selects another default", async () => {
    const v = await venue({ timetable: false });
    const [staffMenu, previousDefault] = [v.menus.Breakfast, v.menus.Drinks].sort() as [
      string,
      string,
    ];
    await scoped(async (tx) => {
      await offerMenuThroughZone(tx, v.diningRoom, previousDefault);
      await offerMenuThroughZone(tx, v.diningRoom, staffMenu, { displayOrder: 9 });
      await offerMenuThroughZone(tx, v.diningRoom, v.menus.Coffee, { makeDefault: true });
    });
    const offers = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(MONDAY, "15:00") }));
    expect(offers.defaultMenuId).toBe(v.menus.Coffee);
    expect(
      offers.menus.map((menu) => ({
        id: menu.id,
        audience: menu.audience,
        orderable: menu.orderable,
      })),
    ).toEqual([
      { id: v.menus.Coffee, audience: "customer", orderable: true },
      { id: previousDefault, audience: "staff", orderable: true },
      { id: staffMenu, audience: "staff", orderable: true },
    ]);
    expect(
      (
        await db
          .select({ ids: menuPeriods.staffMenuIds })
          .from(menuPeriods)
          .where(eq(menuPeriods.departmentId, v.restaurant))
      ).flatMap((row) => row.ids),
    ).toEqual([previousDefault, staffMenu]);
  });

  it("keeps two menus orderable on both sides of midnight and both touching ranges", async () => {
    const v = await venue({ timetable: false });
    await scoped(async (tx) => {
      await offerMenuThroughZone(tx, v.diningRoom, v.menus.Breakfast, { makeDefault: true });
      await offerMenuThroughZone(tx, v.diningRoom, v.menus.Drinks);
    });
    for (const time of ["03:00", "06:00", "15:00", "18:00"])
      for (const zoneId of [v.diningRoom, v.bar]) {
        const offers = await scoped((tx) =>
          listZoneOffers(tx, zoneId, { at: madrid(MONDAY, time) }),
        );
        expect(offers.defaultMenuId).toBe(v.menus.Breakfast);
        expect(offers.service).toEqual({
          open: true,
          zoneOpen: true,
          closedZoneName: null,
          periodName: "Always",
          periodOccurrenceKey: expect.any(String),
          nextPeriod: null,
          keepOpen: {
            periodId: expect.any(String),
            periodName: "Always",
            endsAt: "06:00",
            running: true,
          },
        });
        expect(
          offers.menus.map((menu) => ({
            id: menu.id,
            audience: menu.audience,
            orderable: menu.orderable,
          })),
        ).toEqual([
          { id: v.menus.Breakfast, audience: "customer", orderable: true },
          { id: v.menus.Drinks, audience: "staff", orderable: true },
        ]);
      }
  });
});

describe("service-period writers", () => {
  it("returns only the new period id and updates without a response body", async () => {
    const v = await venue({ timetable: false });
    const created = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: "Lunch",
        menuId: v.menus.Lunch,
        staffMenuIds: [],
      }),
    );
    expect(created).toEqual({ id: expect.any(String) });
    await expect(
      scoped((tx) => updateMenuPeriod(tx, created.id, { name: "Afternoon" })),
    ).resolves.toBeUndefined();
    expect(
      await db
        .select({ name: menuPeriods.name })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, created.id)),
    ).toEqual([{ name: "Afternoon" }]);
  });

  it("resolves an end equal to the changeover at the actual following boundary", async () => {
    expect(localTimeOccurrences("2026-03-28", "02:30", ZONE)).toHaveLength(1);
    expect(localTimeOccurrences("2026-03-29", "02:30", ZONE)).toEqual([]);
    const v = await venue();
    await seedBusinessDay(db, { dayCutover: "02:30:00" });
    await saveDay(v, "2026-03-28", {
      paint: [
        { periodId: null, startsAt: "02:30", endsAt: "21:00" },
        slot(v.periods!.supper, "21:00", "02:30"),
      ],
    });
    const stored = await db
      .select({ startsAt: openingHours.startsAt, endsAt: openingHours.endsAt })
      .from(openingHours)

      .where(
        and(isNotNull(openingHours.specialDayDateId), eq(openingHours.periodId, v.periods!.supper)),
      );
    expect(stored).toEqual([{ startsAt: "21:00:00", endsAt: "02:30:00" }]);
    const running = await scoped((tx) =>
      resolveDepartmentService(tx, v.restaurant, new Date("2026-03-29T01:10:00Z")),
    );
    expect(running).toMatchObject({ open: true, periodId: v.periods!.supper });
    expect(running.orderableMenuIds).toContain(running.customerMenuId);
    expect(
      (
        await scoped((tx) =>
          resolveDepartmentService(tx, v.restaurant, new Date("2026-03-29T01:30:00Z")),
        )
      ).periodId,
    ).not.toBe(v.periods!.supper);
  });

  it("checks a start equal to the changeover on the business date", async () => {
    const v = await venue();
    await seedBusinessDay(db, { dayCutover: "02:30:00" });
    await saveDay(v, "2026-03-28", { paint: [slot(v.periods!.mornings, "02:30", "21:00")] });
    await expect(
      saveDay(v, "2026-03-29", { paint: [slot(v.periods!.mornings, "02:30", "21:00")] }),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.0.startsAt", reason: "clock_skips", date: "2026-03-29" },
    });
    expect(await paintedRanges(v.periods!.mornings)).toEqual([
      { date: "2026-03-28", startsAt: "02:30:00", endsAt: "21:00:00" },
    ]);
  });

  it("always creates a new period even if an untyped caller sends an existing id", async () => {
    const v = await venue({ timetable: false });
    const original = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: "Lunch",
        menuId: v.menus.Lunch,
        staffMenuIds: [],
      }),
    );
    const created = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        id: original.id,
        name: "Afternoon",
        menuId: v.menus.Coffee,
        staffMenuIds: [],
      } as never),
    );
    expect(created.id).not.toBe(original.id);
    expect(
      await db
        .select({ id: menuPeriods.id, name: menuPeriods.name, menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.departmentId, v.restaurant))
        .orderBy(menuPeriods.name),
    ).toEqual([
      { id: created.id, name: "Afternoon", menuId: v.menus.Coffee },
      { id: original.id, name: "Lunch", menuId: v.menus.Lunch },
    ]);
  });

  it("refuses explicit null fields rather than treating them as omitted", async () => {
    const v = await venue({ timetable: false });
    const { id } = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: "Lunch",
        menuId: v.menus.Drinks,
        staffMenuIds: [],
      }),
    );
    for (const field of ["colour", "staffMenuIds"] as const) {
      await expect(
        scoped((tx) => updateMenuPeriod(tx, id, { [field]: null } as never)),
      ).rejects.toMatchObject({ code: "menu_period.invalid", params: { field } });
    }
  });

  it("uses the venue's changeover and refuses a range crossing the end of its business day", async () => {
    const v = await venue();
    await seedBusinessDay(db, { dayCutover: "08:00:00" });
    await expect(
      scoped((tx) =>
        replaceMenuWeek(
          tx,
          v.restaurant,
          weekOf((day) => (day === 1 ? [slot(v.periods!.mornings, "07:00", "09:00")] : [])),
          AT,
          1,
        ),
      ),
    ).rejects.toMatchObject({
      code: "menu_timetable.invalid",
      params: { field: "days.1.slots", reason: "order" },
    });
  });

  it("refuses off-step week and special-date ranges", async () => {
    const v = await venue();
    await expect(
      scoped((tx) =>
        replaceMenuWeek(
          tx,
          v.restaurant,
          weekOf((day) => (day === 1 ? [slot(v.periods!.mornings, "12:10", "14:00")] : [])),
          AT,
          1,
        ),
      ),
    ).rejects.toMatchObject({
      code: "menu_timetable.invalid",
      params: { field: "days.1.slots", reason: "step" },
    });
    await expect(
      saveDay(v, CHRISTMAS, { paint: [slot(v.periods!.mornings, "12:00", "14:10")] }),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges", reason: "step" },
    });
  });

  it("checks skipped times on the calendar date that owns each business-day endpoint", async () => {
    const v = await venue();
    await seedBusinessDay(db, { dayCutover: "06:00:00" });
    await expect(
      saveDay(v, "2026-03-28", { paint: [slot(v.periods!.supper, "21:00", "02:30")] }),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.0.endsAt", reason: "clock_skips", date: "2026-03-28" },
    });
    await saveDay(v, "2026-03-29", { paint: [slot(v.periods!.supper, "06:00", "02:30")] });
    expect(await paintedRanges(v.periods!.supper)).toEqual([
      { date: "2026-03-29", startsAt: "06:00:00", endsAt: "02:30:00" },
    ]);
  });

  it("keeps set menus out of both period pickers and refuses them in period writes", async () => {
    const v = await venue({ timetable: false });
    const [setMenu] = await db
      .insert(menus)
      .values({
        name: "Daily special",
        kind: "set_menu",
        setPrice: 1400,
      })
      .returning({ id: menus.id });
    const setMenuId = setMenu!.id;
    const refusal = { code: "set_menu.wrong_place", params: { menuId: setMenuId } };
    const at = new Date("2026-11-18T12:00:00Z");
    const model = await scoped((tx) => readOpeningHoursModel(tx, at));
    expect(model.menus.map((menu) => menu.id)).toContain(v.menus.Lunch);
    expect(model.menus.map((menu) => menu.id)).not.toContain(setMenuId);

    const lunch = { name: "Lunch", menuId: v.menus.Lunch, staffMenuIds: [v.menus.Drinks] };
    await expect(
      scoped((tx) => saveMenuPeriod(tx, v.restaurant, { ...lunch, menuId: setMenuId })),
    ).rejects.toMatchObject(refusal);
    await expect(
      scoped((tx) => saveMenuPeriod(tx, v.restaurant, { ...lunch, staffMenuIds: [setMenuId] })),
    ).rejects.toMatchObject(refusal);

    const { id } = await scoped((tx) => saveMenuPeriod(tx, v.restaurant, lunch));
    await expect(
      scoped((tx) => updateMenuPeriod(tx, id, { menuId: setMenuId })),
    ).rejects.toMatchObject(refusal);
    await expect(
      scoped((tx) => updateMenuPeriod(tx, id, { staffMenuIds: [setMenuId] })),
    ).rejects.toMatchObject(refusal);
    const [period] = await db.select().from(menuPeriods).where(eq(menuPeriods.id, id));
    expect(period).toMatchObject({ menuId: v.menus.Lunch, staffMenuIds: [v.menus.Drinks] });
  });

  it.each([null, "beige", 1])("refuses an explicit invalid colour %s", async (colour) => {
    const v = await venue({ timetable: false });
    await expect(
      scoped((tx) =>
        saveMenuPeriod(tx, v.restaurant, {
          name: "Lunch",
          menuId: v.menus.Drinks,
          staffMenuIds: [],
          colour: colour as never,
        }),
      ),
    ).rejects.toMatchObject({ code: "menu_period.invalid", params: { field: "colour" } });
  });

  it("refuses changing the customer menu to a retained staff menu and leaves the period untouched", async () => {
    const v = await venue({ timetable: false });
    const { id } = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: "Lunch",
        menuId: v.menus.Drinks,
        staffMenuIds: [v.menus.Coffee],
        colour: "blue",
      }),
    );
    await expect(
      scoped((tx) => updateMenuPeriod(tx, id, { menuId: v.menus.Coffee })),
    ).rejects.toMatchObject({ code: "menu_period.invalid", params: { field: "staffMenuIds" } });
    expect(
      await db
        .select({ menuId: menuPeriods.menuId, colour: menuPeriods.colour })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, id)),
    ).toEqual([{ menuId: v.menus.Drinks, colour: "blue" }]);
  });

  it("saves an active customer menu outside the old list, trims the name and keeps staff-menu order", async () => {
    const v = await venue({ timetable: false });
    const period = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: " Lunch ",
        menuId: v.menus["Deli takeaway"],
        staffMenuIds: [v.menus.Coffee, v.menus.Drinks],
      }),
    );
    expect(
      await db
        .select({ name: menuPeriods.name, colour: menuPeriods.colour, menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, period.id)),
    ).toEqual([{ name: "Lunch", colour: "blue", menuId: v.menus["Deli takeaway"] }]);
    const staff = async () =>
      (
        await db
          .select({ ids: menuPeriods.staffMenuIds })
          .from(menuPeriods)
          .where(eq(menuPeriods.id, period.id))
      ).flatMap((row) => row.ids.map((menuId, position) => ({ menuId, position })));
    expect(await staff()).toEqual([
      { menuId: v.menus.Coffee, position: 0 },
      { menuId: v.menus.Drinks, position: 1 },
    ]);
    await scoped((tx) =>
      updateMenuPeriod(tx, period.id, {
        staffMenuIds: [v.menus.Drinks, v.menus.Coffee],
        colour: "purple",
      }),
    );
    await scoped((tx) => updateMenuPeriod(tx, period.id, { name: " Afternoon " }));
    expect(await staff()).toEqual([
      { menuId: v.menus.Drinks, position: 0 },
      { menuId: v.menus.Coffee, position: 1 },
    ]);
    expect(
      await db
        .select({ name: menuPeriods.name, colour: menuPeriods.colour, menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, period.id)),
    ).toEqual([{ name: "Afternoon", colour: "purple", menuId: v.menus["Deli takeaway"] }]);
    await scoped((tx) => updateMenuPeriod(tx, period.id, { staffMenuIds: [] }));
    expect(await staff()).toEqual([]);
  });

  it("saves and updates a period in a newer calendar colour", async () => {
    const v = await venue({ timetable: false });
    const { id } = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: "Lunch",
        menuId: v.menus.Drinks,
        staffMenuIds: [],
        colour: "indigo",
      }),
    );
    const colour = async () =>
      (
        await db
          .select({ colour: menuPeriods.colour })
          .from(menuPeriods)
          .where(eq(menuPeriods.id, id))
      )[0]!.colour;
    expect(await colour()).toBe("indigo");
    await scoped((tx) => updateMenuPeriod(tx, id, { colour: "brown" }));
    expect(await colour()).toBe("brown");
  });

  it("lets the colour CHECK take every calendar colour and refuses an unknown one", async () => {
    const v = await venue({ timetable: false });
    const insert = (colour: string) =>
      db.insert(menuPeriods).values({
        departmentId: v.restaurant,
        name: `Period ${colour}`,
        menuId: v.menus.Drinks,
        colour: colour as never,
      });
    for (const colour of CALENDAR_COLOURS) await insert(colour);
    await expect(insert("beige")).rejects.toThrow(
      "CHECK constraint failed: menu_periods_colour_ck",
    );
  });

  it("suggests the first unused colour in the period's own department", async () => {
    const v = await venue({ timetable: false });
    const input = { menuId: v.menus.Drinks, staffMenuIds: [] };
    await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, { ...input, name: "Bar", colour: "blue" }),
    );
    const { id } = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, { ...input, name: "Lunch" }),
    );
    const [row] = await db
      .select({ colour: menuPeriods.colour })
      .from(menuPeriods)
      .where(eq(menuPeriods.id, id));
    expect(row?.colour).toBe("green");
  });

  it.each(["customer", "staff"] as const)(
    "refuses an inactive %s menu without writing a period",
    async (kind) => {
      const v = await venue({ timetable: false });
      await db.update(menus).set({ active: false }).where(eq(menus.id, v.menus.Coffee));
      await expect(
        scoped((tx) =>
          saveMenuPeriod(tx, v.restaurant, {
            name: "Lunch",
            menuId: kind === "customer" ? v.menus.Coffee : v.menus.Drinks,
            staffMenuIds: kind === "staff" ? [v.menus.Coffee] : [],
          }),
        ),
      ).rejects.toMatchObject({
        code: "menu.not_found",
        params: { menuId: v.menus.Coffee },
      });
      expect(
        await db.select().from(menuPeriods).where(eq(menuPeriods.departmentId, v.restaurant)),
      ).toEqual([]);
    },
  );

  it.each(["customer", "duplicate"] as const)(
    "refuses a %s entry among staff menus",
    async (kind) => {
      const v = await venue({ timetable: false });
      await expect(
        scoped((tx) =>
          saveMenuPeriod(tx, v.restaurant, {
            name: "Lunch",
            menuId: v.menus.Drinks,
            staffMenuIds: kind === "customer" ? [v.menus.Drinks] : [v.menus.Coffee, v.menus.Coffee],
          }),
        ),
      ).rejects.toMatchObject({ code: "menu_period.invalid", params: { field: "staffMenuIds" } });
      expect(
        await db.select().from(menuPeriods).where(eq(menuPeriods.departmentId, v.restaurant)),
      ).toEqual([]);
    },
  );
});

/** A second call in one case reuses the venue's row and names its station, zones and departments
 * apart. */
async function venue(options: { timetable?: boolean; unpublished?: MenuName[] } = {}) {
  const existing = await readSettings(db, VENUE_SETTINGS);
  if (existing.revision === 0)
    await seedVenue(db, {
      name: `Venue ${randomUUID()}`,
      invoiceLocales: ["es-ES"],
      timeZone: ZONE,
    });
  const suffix = existing.revision === 0 ? "" : ` ${randomUUID()}`;
  const fixtureId = randomUUID();
  const cfg = {};
  await db
    .insert(kitchenStations)
    .values({ name: `Kitchen${suffix}`, isDefault: existing.revision === 0 });
  const zone = async (name: string, departmentId: string) =>
    (
      await db
        .insert(floorZones)
        .values({ orderStart: "table", name: `${name}${suffix}`, departmentId })
        .returning({ id: floorZones.id })
    )[0]!.id;
  return scoped(async (tx) => {
    const restaurant = (await createDepartment(tx, { name: `Restaurant${suffix}` })).id;
    const deli = (await createDepartment(tx, { name: `Deli${suffix}` })).id;
    const bar = await zone("Bar", restaurant);
    const diningRoom = await zone("Dining room", restaurant);
    const terrace = await zone("Terrace", restaurant);
    const counter = await zone("Deli counter", deli);
    for (const zoneId of [bar, diningRoom, terrace])
      await configureZone(tx, { zoneId, departmentId: restaurant });
    await configureZone(tx, { zoneId: counter, departmentId: deli, orderStart: "counter" });
    const menuRows = {} as Record<MenuName, string>;
    for (const name of MENU_NAMES) {
      menuRows[name] = (
        await createMenu(tx, {
          name: (await tx.select().from(menus)).some((menu) => menu.name === name)
            ? `${name} ${fixtureId}`
            : name,
        })
      ).id;
      if (!options.unpublished?.includes(name)) await publish(tx, menuRows[name]);
    }
    const v = { cfg, restaurant, deli, bar, diningRoom, terrace, counter, menus: menuRows };
    if (options.timetable === false) return { ...v, periods: null };
    const period = async (departmentId: string, name: string, menu: MenuName) =>
      (await saveMenuPeriod(tx, departmentId, { name, menuId: menuRows[menu], staffMenuIds: [] }))
        .id;
    const periods = {
      mornings: await period(restaurant, "Mornings", "Breakfast"),
      noon: await period(restaurant, "Noon", "Lunch"),
      supper: await period(restaurant, "Supper", "Dinner"),
      lateNight: await period(restaurant, "Late night", "Nightcaps"),
      brunch: await period(restaurant, "Festive brunch", "Christmas brunch"),
      deliMidday: await period(deli, "Deli noon", "Deli takeaway"),
    };
    await replaceMenuWeek(tx, restaurant, restaurantWeek(periods), AT, 1);
    await replaceMenuWeek(
      tx,
      deli,
      weekOf(() => [slot(periods.deliMidday, "12:00", "15:00")]),
      AT,
      1,
    );
    return { ...v, periods };
  });
}

type Periods = Record<"mornings" | "noon" | "supper" | "lateNight", string>;

/**
 * Monday to Friday Mornings 09:00–12:00, Noon 12:00–16:00 and Supper 18:00–20:00, plus
 * Late night 22:00–02:00 on Friday; Saturday and Sunday Noon 13:00–17:00 alone.
 */
function restaurantWeek(p: Periods, change: (weekday: number) => MenuSlot[] | null = () => null) {
  return weekOf(
    (weekday) =>
      change(weekday) ??
      (weekday === 0 || weekday === 6
        ? [slot(p.noon, "13:00", "17:00")]
        : [
            slot(p.mornings, "09:00", "12:00"),
            slot(p.noon, "12:00", "16:00"),
            slot(p.supper, "18:00", "20:00"),
            ...(weekday === 5 ? [slot(p.lateNight, "22:00", "02:00")] : []),
          ]),
  );
}

type Venue = Awaited<ReturnType<typeof venue>>;
type Timed = Venue & { periods: NonNullable<Venue["periods"]> };
const timed = async (options: { unpublished?: MenuName[] } = {}) => (await venue(options)) as Timed;

const resolve = (zoneId: string, at: Date) =>
  scoped(async (tx) => {
    const zone = await resolveZoneContext(tx, zoneId);
    return resolveDepartmentService(tx, zone.departmentId, at);
  });
/** The default and the period in force, the two fields the cases below vary. */
const choice = async (zoneId: string, at: Date) => {
  const { customerMenuId: defaultMenuId, periodId } = await resolve(zoneId, at);
  return { defaultMenuId, periodId };
};

/** The special-day paint ranges that place `periodId`, by date. */
const paintedRanges = (periodId: string) =>
  db
    .select({
      date: specialDayDates.date,
      startsAt: openingHours.startsAt,
      endsAt: openingHours.endsAt,
    })
    .from(openingHours)

    .innerJoin(specialDayDates, eq(specialDayDates.id, openingHours.specialDayDateId))
    .where(eq(openingHours.periodId, periodId))
    .orderBy(specialDayDates.date, openingHours.startsAt);
/** Saves a special day on `date`, painting the restaurant's day with `paint` (none clears it). */
const saveDay = (
  v: Venue,
  date: string,
  options: { id?: string; closedAllDay?: boolean; paint?: PaintRange[] } = {},
) =>
  scoped((tx) =>
    saveSpecialDay(
      tx,
      options.id ?? null,
      {
        name: `Special ${date}`,
        repeatsYearly: false,
        dates: [{ date, closedAllDay: options.closedAllDay ?? false }],
        paint: [{ departmentId: v.restaurant, date, ranges: options.paint ?? [] }],
      },
      AT,
      1,
    ),
  );

const invalid = (field: string, extra: Record<string, string> = {}) => ({
  code: "menu_timetable.invalid",
  params: { field, ...extra },
});

describe("the menu a zone starts on", () => {
  it("offers the next service before and between meals, then the last, only when closed", async () => {
    const v = await timed();
    await scoped((tx) =>
      updateMenuPeriod(tx, v.periods.mornings, { staffMenuIds: [v.menus.Drinks] }),
    );
    const at = (time: string) =>
      scoped((tx) => VENUE_SERVICE.closedOrderMenus(tx, v.bar, madrid(MONDAY, time)));
    expect((await at("08:40"))?.menuIds).toEqual([v.menus.Breakfast, v.menus.Drinks]);
    expect(await at("09:00")).toBeUndefined();
    expect((await at("16:00"))?.menuIds).toEqual([v.menus.Dinner]);
    expect((await at("20:00"))?.menuIds).toEqual([v.menus.Dinner]);
  });

  it("refreshes the last service a minute after a day-off poll", async () => {
    const v = await timed();
    const previous = new Map();
    const read = (time: string) =>
      scoped((tx) => VENUE_SERVICE.closedOrderMenus(tx, v.bar, madrid(MONDAY, time), previous));
    const change = (start: string) =>
      scoped((tx) =>
        replaceMenuWeek(
          tx,
          v.restaurant,
          weekOf((day) => (day === 0 ? [slot(v.periods.noon, start, "17:00")] : [])),
          AT,
          1,
        ),
      );
    await change("13:00");
    const zoneMenus = [{ zoneId: v.bar, menuId: v.menus.Coffee }];
    await scoped((tx) => updateMenuPeriod(tx, v.periods.noon, { zoneMenus }));
    expect((await read("10:00"))?.menuIds[0]).toBe(v.menus.Coffee);
    expect((await read("10:00"))?.occurrenceKey).toContain('"13:00"');
    await change("13:30");
    expect((await read("10:01"))?.occurrenceKey).toContain('"13:30"');
  });

  it("shares a day-off lookup across the department's tills, including a week without service", async () => {
    const v = await timed();
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => []),
        AT,
        1,
      ),
    );
    const days = vi.spyOn(calendar, "resolveDepartmentDays");
    const previous = new Map();
    const read = (zone: string, date: string) =>
      scoped((tx) => VENUE_SERVICE.closedOrderMenus(tx, zone, madrid(date, "10:00"), previous));
    const searches = () => days.mock.calls.filter(([, , dates]) => dates.length > 1).length;
    expect(await read(v.bar, MONDAY)).toBeUndefined();
    const first = searches();
    expect(first).toBeGreaterThan(0);
    expect(await read(v.diningRoom, MONDAY)).toBeUndefined();
    expect(searches()).toBe(first);
    await read(v.bar, TUESDAY);
    expect(searches()).toBeGreaterThan(first);
  });

  it("follows the week's named periods, start included and end excluded, closing in a gap", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    const offers = await scoped((tx) =>
      listZoneOffers(tx, v.diningRoom, { at: madrid(MONDAY, "10:00") }),
    );
    expect(offers.defaultMenuId).toBe(menuRows.Breakfast);
    expect(offers.service).toEqual({
      open: true,
      zoneOpen: true,
      closedZoneName: null,
      periodName: "Mornings",
      periodOccurrenceKey: expect.any(String),
      nextPeriod: { name: "Noon", startsAt: "12:00", endsAt: "16:00" },
      keepOpen: {
        periodId: periods.mornings,
        periodName: "Mornings",
        endsAt: "12:00",
        running: true,
      },
    });
    expect(offers.menus.filter((menu) => menu.orderable).map((menu) => menu.id)).toEqual([
      menuRows.Breakfast,
    ]);
    expect(await choice(v.diningRoom, madrid(MONDAY, "12:00"))).toEqual({
      defaultMenuId: menuRows.Lunch,
      periodId: periods.noon,
    });
    expect(await choice(v.diningRoom, madrid(MONDAY, "11:59"))).toEqual({
      defaultMenuId: menuRows.Breakfast,
      periodId: periods.mornings,
    });
    for (const time of ["16:00", "17:00"])
      expect(await choice(v.diningRoom, madrid(MONDAY, time))).toEqual({
        defaultMenuId: null,
        periodId: null,
      });
  });

  it("uses the department's customer menu in every zone, with the same ordered staff menus", async () => {
    const v = await timed();
    await scoped((tx) =>
      updateMenuPeriod(tx, v.periods.mornings, {
        staffMenuIds: [v.menus.Coffee, v.menus.Drinks],
      }),
    );
    for (const zoneId of [v.bar, v.diningRoom, v.terrace]) {
      const offers = await scoped((tx) =>
        listZoneOffers(tx, zoneId, { at: madrid(MONDAY, "10:00") }),
      );
      expect(offers.defaultMenuId).toBe(v.menus.Breakfast);
      expect(offers.menus.filter((menu) => menu.orderable).map((menu) => menu.id)).toEqual([
        v.menus.Breakfast,
        v.menus.Coffee,
        v.menus.Drinks,
      ]);
    }
  });

  it("keeps a department's period menu on every day the period runs, after only Monday's slots were edited", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    await scoped(async (tx) => {
      await replaceMenuWeek(
        tx,
        v.restaurant,
        restaurantWeek(periods, (weekday) =>
          weekday === 1
            ? [
                slot(periods.mornings, "08:30", "12:00"),
                slot(periods.noon, "12:00", "16:00"),
                slot(periods.supper, "18:00", "20:00"),
              ]
            : null,
        ),
        AT,
        1,
      );
    });
    expect(await choice(v.bar, madrid(TUESDAY, "10:00"))).toEqual({
      defaultMenuId: menuRows.Breakfast,
      periodId: periods.mornings,
    });
    expect(await choice(v.bar, madrid(MONDAY, "08:45"))).toEqual({
      defaultMenuId: menuRows.Breakfast,
      periodId: periods.mornings,
    });
  });

  it("closes every zone in a department between periods while keeping its published menus", async () => {
    const v = await timed();
    for (const zoneId of [v.bar, v.diningRoom, v.terrace]) {
      const offers = await scoped((tx) =>
        listZoneOffers(tx, zoneId, { at: madrid(MONDAY, "17:00") }),
      );
      expect(offers.defaultMenuId).toBeNull();
      expect(offers.service.open).toBe(false);
      expect(offers.menus).toHaveLength(5);
      expect(offers.menus.every((menu) => !menu.orderable && !menu.isDefault)).toBe(true);
    }
  });

  it("reads the weekend's own slots, and a Friday slot past midnight on Saturday until it ends", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    expect(await choice(v.diningRoom, madrid(SATURDAY, "10:00"))).toEqual({
      defaultMenuId: null,
      periodId: null,
    });
    expect(await choice(v.diningRoom, madrid(SATURDAY, "13:00"))).toEqual({
      defaultMenuId: menuRows.Lunch,
      periodId: periods.noon,
    });
    expect(await choice(v.diningRoom, madrid(SATURDAY, "01:00"))).toEqual({
      defaultMenuId: menuRows.Nightcaps,
      periodId: periods.lateNight,
    });
    expect(await choice(v.diningRoom, madrid(SATURDAY, "02:00"))).toEqual({
      defaultMenuId: null,
      periodId: null,
    });
  });

  it("follows the clock's own reading on a day it changes", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    const forward = clockChangeAfter(ZONE, "2027-01-01T00:00:00Z", "forward");
    const backward = clockChangeAfter(ZONE, "2027-07-01T00:00:00Z", "backward");
    const precedingBusinessDay = (slots: MenuSlot[]) =>
      restaurantWeek(periods, (weekday) =>
        weekday === 6 ? [slot(periods.noon, "13:00", "17:00"), ...slots] : null,
      );
    const skipped = minutesAfter(forward.before, 16);
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        precedingBusinessDay([slot(periods.lateNight, skipped, "04:00")]),
        AT,
        1,
      ),
    );
    expect(await choice(v.diningRoom, forward.instant)).toEqual({
      defaultMenuId: menuRows.Nightcaps,
      periodId: periods.lateNight,
    });
    expect(await choice(v.diningRoom, new Date(forward.instant.getTime() - 60_000))).toEqual({
      defaultMenuId: null,
      periodId: null,
    });

    const boundary = minutesAfter(backward.after, 30);
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        precedingBusinessDay([
          slot(periods.lateNight, "00:30", boundary),
          slot(periods.mornings, boundary, "05:00"),
        ]),
        AT,
        1,
      ),
    );
    for (const occurrence of [0, 1]) {
      const at = (time: string) => madrid(backward.date, time, occurrence);
      expect((await resolve(v.diningRoom, at(backward.after))).periodId).toBe(periods.lateNight);
      expect((await resolve(v.diningRoom, at(minutesAfter(boundary, -1)))).periodId).toBe(
        periods.lateNight,
      );
      expect((await resolve(v.diningRoom, at(boundary))).periodId).toBe(periods.mornings);
      expect((await resolve(v.diningRoom, at(minutesAfter(boundary, 15)))).periodId).toBe(
        periods.mornings,
      );
    }
  });

  it("applies no slot when the venue's clock cannot be read", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      await tx.execute(
        sql`update settings set doc = json_set(doc, '$.timeZone', 'Mars/Base') where module = 'business_day'`,
      );
    });
    for (const zoneId of [v.diningRoom, v.bar])
      expect(await choice(zoneId, madrid(MONDAY, "10:00"))).toEqual({
        defaultMenuId: null,
        periodId: null,
      });
  });

  it("is refused for a zone of an inactive department", async () => {
    const v = await timed();
    await scoped((tx) =>
      (async () => {
        await tx.execute(
          sql`update floor_zones set active = false where id in (select id as zone_id from floor_zones where department_id = ${v.deli})`,
        );
        await tx.execute(sql`update departments set active = false where id = ${v.deli}`);
      })(),
    );
    await expect(resolve(v.counter, madrid(MONDAY, "12:30"))).rejects.toMatchObject({
      code: "service_zone.not_found",
      params: { zoneId: v.counter },
    });
  });

  it("leaves an inactive menu out of the list while a period still names it as the default", async () => {
    const v = await timed();
    await scoped((tx) =>
      tx.update(menus).set({ active: false }).where(eq(menus.id, v.menus.Breakfast)),
    );
    const resolved = await resolve(v.diningRoom, madrid(MONDAY, "10:00"));
    expect(resolved.orderableMenuIds).toEqual([v.menus.Breakfast]);
    expect(resolved.customerMenuId).toBe(v.menus.Breakfast);
    const offers = await scoped((tx) =>
      listZoneOffers(tx, v.diningRoom, { at: madrid(MONDAY, "10:00") }),
    );
    expect(offers.defaultMenuId).toBeNull();
    expect(offers.menus.every((menu) => !menu.orderable && !menu.isDefault)).toBe(true);
  });
});

describe("a special date's menu timetable", () => {
  it("replaces the department's week that date, an empty one closing the department all day", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    const christmas = await saveDay(v, CHRISTMAS, {
      paint: [
        { periodId: null, startsAt: "06:00", endsAt: "11:00" },
        slot(periods.brunch, "11:00", "15:00"),
        { periodId: null, startsAt: "15:00", endsAt: "06:00" },
      ],
    });
    const at = (time: string) => madrid(CHRISTMAS, time);
    expect(await choice(v.diningRoom, at("10:00"))).toEqual({
      defaultMenuId: null,
      periodId: null,
    });
    expect(await choice(v.diningRoom, at("12:00"))).toEqual({
      defaultMenuId: menuRows["Christmas brunch"],
      periodId: periods.brunch,
    });
    expect(await choice(v.diningRoom, at("16:00"))).toEqual({
      defaultMenuId: null,
      periodId: null,
    });
    expect((await resolve(v.diningRoom, madrid("2026-12-26", "01:00"))).periodId).toBeNull();
    // Deli has no timetable of its own that date, so it follows its week.
    expect(await choice(v.counter, at("12:00"))).toEqual({
      defaultMenuId: menuRows["Deli takeaway"],
      periodId: periods.deliMidday,
    });

    await saveDay(v, CHRISTMAS, {
      id: christmas.id,
      paint: [
        { periodId: null, startsAt: "06:00", endsAt: "09:00" },
        slot(periods.mornings, "09:00", "11:00"),
        { periodId: null, startsAt: "11:00", endsAt: "06:00" },
      ],
    });
    expect(await choice(v.bar, at("10:00"))).toEqual({
      defaultMenuId: menuRows.Breakfast,
      periodId: periods.mornings,
    });

    await saveDay(v, CHRISTMAS, {
      id: christmas.id,
      paint: [{ periodId: null, startsAt: "06:00", endsAt: "06:00" }],
    });
    for (const time of ["10:00", "12:00"])
      expect(await choice(v.diningRoom, at(time))).toEqual({
        defaultMenuId: null,
        periodId: null,
      });
  });

  it("refuses a slot opening or closing at a minute the clock skips that date, writing nothing", async () => {
    const v = await timed();
    const forward = clockChangeAfter(ZONE, "2027-01-01T00:00:00Z", "forward");
    const skipped = minutesAfter(forward.before, 16);
    const date = addDays(forward.date, -1);
    await expect(
      saveDay(v, date, { paint: [slot(v.periods.mornings, "00:30", skipped)] }),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.0.endsAt", reason: "clock_skips", date },
    });
    await expect(
      saveDay(v, date, {
        paint: [
          slot(v.periods.lateNight, "00:00", "00:30"),
          slot(v.periods.mornings, skipped, "05:00"),
        ],
      }),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges.1.startsAt", reason: "clock_skips", date },
    });
    expect(await db.select().from(specialDayDates).where(eq(specialDayDates.date, date))).toEqual(
      [],
    );
  });

  it("refuses a department that does not exist", async () => {
    const v = await timed();
    const departmentId = randomUUID();
    await expect(saveDay({ ...v, restaurant: departmentId }, CHRISTMAS)).rejects.toMatchObject({
      code: "department.not_found",
      params: { departmentId },
    });
  });
});

describe("the timetable's writers", () => {
  it("checks structural ranges but skips clock-gap checks when the clock cannot be read", async () => {
    const v = await timed();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Mars/Base"}) where module = 'business_day'`,
    );
    const date = await saveDay(v, "2027-03-27", {
      paint: [slot(v.periods.mornings, "00:30", "02:30")],
    });
    expect(await paintedRanges(v.periods.mornings)).toEqual([
      { date: "2027-03-27", startsAt: "00:30:00", endsAt: "02:30:00" },
    ]);
    await expect(
      saveDay(v, "2027-03-27", {
        id: date.id,
        paint: [slot(v.periods.mornings, "01:00", "12:00")],
      }),
    ).rejects.toMatchObject({
      code: "special_day.invalid",
      params: { field: "paint.0.ranges", reason: "order" },
    });
  });

  it("refuse a period, menu or slot from another department, and an unknown period", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    const absentMenu = randomUUID();
    await scoped((tx) =>
      updateMenuPeriod(tx, periods.supper, { name: "Dinners", menuId: menuRows.Dinner }),
    );
    expect(
      await scoped((tx) => updateMenuPeriod(tx, periods.supper, { menuId: menuRows.Cocktails })),
    ).toBeUndefined();
    expect(
      await db
        .select({ name: menuPeriods.name, menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, periods.supper)),
    ).toEqual([{ name: "Dinners", menuId: menuRows.Cocktails }]);
    expect(
      await scoped((tx) => updateMenuPeriod(tx, periods.supper, { name: "Late supper" })),
    ).toBeUndefined();
    expect(
      await db
        .select({ name: menuPeriods.name, menuId: menuPeriods.menuId })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, periods.supper)),
    ).toEqual([{ name: "Late supper", menuId: menuRows.Cocktails }]);
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    const restaurant = model.departments.find((entry) => entry.id === v.restaurant)!;
    expect(restaurant.periods.find((period) => period.id === periods.supper)).toMatchObject({
      name: "Late supper",
      menuId: menuRows.Cocktails,
    });
    // A partial update is still checked like a whole one.
    await expect(
      scoped((tx) => updateMenuPeriod(tx, periods.supper, { menuId: absentMenu })),
    ).rejects.toMatchObject({
      code: "menu.not_found",
      params: { menuId: absentMenu },
    });
    await expect(
      scoped((tx) => updateMenuPeriod(tx, periods.supper, { name: "  " })),
    ).rejects.toMatchObject(invalid("name"));
  });

  it("names another department's period by the row as sent, not its place by time", async () => {
    const v = await timed();
    const week = weekOf((weekday) =>
      weekday === 2
        ? [
            slot(v.periods.deliMidday, "18:00", "20:00"),
            slot(v.periods.supper.toUpperCase(), "12:00", "14:00"),
          ]
        : [],
    );
    await expect(
      scoped((tx) => replaceMenuWeek(tx, v.restaurant, week, AT, 1)),
    ).rejects.toMatchObject(invalid("days.2.slots.0.periodId"));
  });

  it("changes a period's menus without a department membership list and preserves other periods", async () => {
    const v = await timed();
    await scoped((tx) =>
      updateMenuPeriod(tx, v.periods.mornings, {
        menuId: v.menus.Coffee,
        staffMenuIds: [v.menus.Drinks],
      }),
    );
    for (const zoneId of [v.bar, v.diningRoom, v.terrace])
      expect(await choice(zoneId, madrid(MONDAY, "10:00"))).toEqual({
        defaultMenuId: v.menus.Coffee,
        periodId: v.periods.mornings,
      });
    expect(await choice(v.bar, madrid(MONDAY, "12:30"))).toEqual({
      defaultMenuId: v.menus.Lunch,
      periodId: v.periods.noon,
    });
  });

  it("keeps each business day independent of neighbouring special dates", async () => {
    const v = await timed();
    const { periods } = v;
    const fridayTail = (endsAt: string) =>
      restaurantWeek(periods, (weekday) =>
        weekday === 5
          ? [slot(periods.mornings, "09:00", "12:00"), slot(periods.lateNight, "22:00", endsAt)]
          : null,
      );
    // Saturday 3 October is past at AT: its clash with the Friday before is history.
    await saveDay(v, "2026-10-03", { paint: [slot(periods.mornings, "01:00", "03:00")] });
    await scoped((tx) => replaceMenuWeek(tx, v.restaurant, fridayTail("03:00"), AT, 1));
    await scoped((tx) => replaceMenuWeek(tx, v.restaurant, fridayTail("02:00"), AT, 1));
    // Tuesday 6 October is yesterday at AT, so it is read, but its pair with Monday is past.
    await saveDay(v, "2026-10-06", { paint: [slot(periods.mornings, "01:00", "03:00")] });
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        restaurantWeek(periods, (weekday) =>
          weekday === 1 ? [slot(periods.lateNight, "22:00", "03:00")] : null,
        ),
        AT,
        1,
      ),
    );
    await scoped((tx) => replaceMenuWeek(tx, v.restaurant, fridayTail("02:00"), AT, 1));

    await saveDay(v, "2026-10-24", { paint: [slot(periods.mornings, "02:30", "05:00")] });
    await scoped((tx) => replaceMenuWeek(tx, v.restaurant, fridayTail("03:00"), AT, 1));
    // The replacement week was written.
    expect((await resolve(v.diningRoom, madrid("2026-10-31", "02:30"))).periodId).toBe(
      periods.lateNight,
    );
    await expect(
      scoped((tx) => replaceMenuWeek(tx, v.restaurant, weekOf(() => []).slice(1), AT, 1)),
    ).rejects.toMatchObject(invalid("days"));
    await expect(
      scoped((tx) =>
        replaceMenuWeek(
          tx,
          v.restaurant,
          weekOf(() => []),
          AT,
          1,
        ),
      ),
    ).resolves.toBeUndefined();
    await expect(
      scoped((tx) =>
        replaceMenuWeek(
          tx,
          randomUUID(),
          weekOf(() => []),
          AT,
          1,
        ),
      ),
    ).rejects.toMatchObject({ code: "department.not_found" });
  });

  it("deleting a painted period removes its staff menus", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    await scoped((tx) =>
      updateMenuPeriod(tx, periods.supper, { staffMenuIds: [menuRows.Cocktails] }),
    );
    expect(
      (
        await db
          .select({ ids: menuPeriods.staffMenuIds })
          .from(menuPeriods)
          .where(eq(menuPeriods.id, periods.supper))
      ).flatMap((row) => row.ids.map((menuId) => ({ menuId }))),
    ).toEqual([{ menuId: menuRows.Cocktails }]);
    await scoped((tx) => deletePeriod(tx, periods.supper, null, AT, 1));
    expect(await db.select().from(menuPeriods).where(eq(menuPeriods.id, periods.supper))).toEqual(
      [],
    );
  });
});

describe("the opening-hours model's seasons", () => {
  it("lists the seasons, every season's week, and the current season's week by business day", async () => {
    const v = await venue({ timetable: false });
    const seasons = await scoped(async (tx) => {
      const dinner = (
        await saveMenuPeriod(tx, v.restaurant, {
          name: "Dinner",
          menuId: v.menus.Dinner,
          staffMenuIds: [],
        })
      ).id;
      await replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => []),
        AT,
        1,
      );
      const winter = (await readSeasons(tx)).find(
        (season) => season.name === starterSeasonName("Winter", "es"),
      )!;
      await replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((weekday) => (weekday === 5 ? [slot(dinner, "20:00", "23:00")] : [])),
        AT,
        1,
        { seasonId: winter.id },
      );
      await replaceZoneClosedWeek(
        tx,
        v.diningRoom,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          ranges: weekday === 5 ? [{ startsAt: "16:00", endsAt: "18:00" }] : [],
        })),
        1,
        AT,
        { seasonId: winter.id },
      );
      return { dinner, all: await readSeasons(tx) };
    });
    const id = (name: StarterSeason) =>
      seasons.all.find((season) => season.name === starterSeasonName(name, "es"))!.id;
    const empty = <K extends string>(key: K) =>
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, [key]: [] }));
    const dinnerFriday = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      slots: weekday === 5 ? [slot(seasons.dinner, "20:00", "23:00")] : [],
    }));
    const closedFriday = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      ranges: weekday === 5 ? [{ startsAt: "16:00", endsAt: "18:00" }] : [],
    }));

    const december = await scoped((tx) => readOpeningHoursModel(tx, madrid("2026-12-04", "12:00")));
    expect(december.seasons).toEqual([
      {
        id: id("Spring"),
        name: starterSeasonName("Spring", "es"),
        startsOn: "03-01",
        colour: "green",
      },
      {
        id: id("Summer"),
        name: starterSeasonName("Summer", "es"),
        startsOn: "06-01",
        colour: "amber",
      },
      {
        id: id("Autumn"),
        name: starterSeasonName("Autumn", "es"),
        startsOn: "09-01",
        colour: "orange",
      },
      {
        id: id("Winter"),
        name: starterSeasonName("Winter", "es"),
        startsOn: "12-01",
        colour: "blue",
      },
    ]);
    expect(december.currentSeasonId).toBe(id("Winter"));
    const restaurant = december.departments.find((department) => department.id === v.restaurant)!;
    expect(restaurant.seasonWeeks).toEqual([
      { seasonId: id("Spring"), week: empty("slots") },
      { seasonId: id("Summer"), week: empty("slots") },
      { seasonId: id("Autumn"), week: empty("slots") },
      { seasonId: id("Winter"), week: dinnerFriday },
    ]);
    expect(
      restaurant.seasonWeeks.find((entry) => entry.seasonId === december.currentSeasonId)!.week,
    ).toEqual(dinnerFriday);
    expect(
      restaurant.seasonWeeks.flatMap(({ week }) =>
        week
          .filter(({ slots }) => slots.some(({ periodId }) => periodId === seasons.dinner))
          .map(({ weekday }) => weekday),
      ),
    ).toEqual([5]);
    const diningRoom = restaurant.zones.find((zone) => zone.id === v.diningRoom)!;
    expect(diningRoom.seasonWeeks).toEqual([
      { seasonId: id("Spring"), week: empty("ranges") },
      { seasonId: id("Summer"), week: empty("ranges") },
      { seasonId: id("Autumn"), week: empty("ranges") },
      { seasonId: id("Winter"), week: closedFriday },
    ]);
    expect(
      diningRoom.seasonWeeks.find((entry) => entry.seasonId === december.currentSeasonId)!.week,
    ).toEqual(closedFriday);

    const july = await scoped((tx) => readOpeningHoursModel(tx, madrid("2026-07-03", "12:00")));
    expect(july.currentSeasonId).toBe(id("Summer"));
    const summer = july.departments.find((department) => department.id === v.restaurant)!;
    expect(
      summer.seasonWeeks.find((entry) => entry.seasonId === july.currentSeasonId)!.week[5],
    ).toEqual({ weekday: 5, slots: [] });
    expect(
      summer.zones
        .find((zone) => zone.id === v.diningRoom)!
        .seasonWeeks.find((entry) => entry.seasonId === july.currentSeasonId)!.week[5],
    ).toEqual({
      weekday: 5,
      ranges: [],
    });
    expect(summer.seasonWeeks).toEqual(restaurant.seasonWeeks);
  });

  it("before the day's changeover, takes the season of the business day still running", async () => {
    const v = await venue({ timetable: false });
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => []),
        AT,
        1,
      ),
    );
    const ids = await scoped((tx) => readSeasons(tx));
    const model = await scoped((tx) => readOpeningHoursModel(tx, madrid("2026-12-01", "03:00")));
    expect(model.currentSeasonId).toBe(
      ids.find((season) => season.name === starterSeasonName("Autumn", "es"))!.id,
    );
  });

  it("when the clock cannot be read, has no current season and still lists the first season's week", async () => {
    const v = await venue({ timetable: false });
    const spring = await scoped(async (tx) => {
      const dinner = (
        await saveMenuPeriod(tx, v.restaurant, {
          name: "Dinner",
          menuId: v.menus.Dinner,
          staffMenuIds: [],
        })
      ).id;
      await replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => []),
        AT,
        1,
      );
      const first = (await readSeasons(tx))[0]!;
      await replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((weekday) => (weekday === 2 ? [slot(dinner, "20:00", "23:00")] : [])),
        AT,
        1,
        { seasonId: first.id },
      );
      await tx.execute(
        sql`update settings set doc = json_set(doc, '$.timeZone', 'Mars/Base') where module = 'business_day'`,
      );
      return { dinner, first };
    });
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(spring.first.name).toBe(starterSeasonName("Spring", "es"));
    expect(model.currentSeasonId).toBeNull();
    const restaurant = model.departments.find((department) => department.id === v.restaurant)!;
    expect(restaurant.seasonWeeks[0]!.seasonId).toBe(spring.first.id);
    expect(restaurant.seasonWeeks[0]!.week[2]).toEqual({
      weekday: 2,
      slots: [slot(spring.dinner, "20:00", "23:00")],
    });
  });

  it("gives a venue with no seasons no season weeks", async () => {
    const v = await venue({ timetable: false });
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(model.seasons).toEqual([]);
    expect(model.currentSeasonId).toBeNull();
    const restaurant = model.departments.find((department) => department.id === v.restaurant)!;
    expect(restaurant.seasonWeeks).toEqual([]);
    expect(restaurant.zones.find((zone) => zone.id === v.diningRoom)!.seasonWeeks).toEqual([]);
  });
});

describe("a period no longer placed anywhere but a past special day", () => {
  it("a period painted only on a past special day has no weekly paint and is deleted with its special-day paint", async () => {
    const v = await timed();
    const { periods } = v;
    await saveDay(v, "2025-12-25", {
      paint: [slot(periods.brunch, "11:00", "15:00")],
    });
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    const restaurant = model.departments.find((department) => department.id === v.restaurant)!;
    expect(
      restaurant.seasonWeeks.flatMap(({ week }) =>
        week.flatMap(({ slots }) => slots.filter(({ periodId }) => periodId === periods.brunch)),
      ),
    ).toEqual([]);

    await scoped((tx) => deletePeriod(tx, periods.brunch, null, AT, 1));
    expect(await db.select().from(menuPeriods).where(eq(menuPeriods.id, periods.brunch))).toEqual(
      [],
    );
  });
});

describe("a zone moved to another department", () => {
  it("uses the new department's current period and preserves the other zone's menus", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      await configureZone(tx, { zoneId: v.bar, departmentId: v.deli });
    });
    const at = madrid(MONDAY, "13:00");
    const moved = await scoped((tx) => listZoneOffers(tx, v.bar, { at }));
    expect(moved.defaultMenuId).toBe(v.menus["Deli takeaway"]);
    expect(moved.menus.map((menu) => menu.id)).toEqual([v.menus["Deli takeaway"]]);
    const other = await scoped((tx) => listZoneOffers(tx, v.terrace, { at }));
    expect(other.defaultMenuId).toBe(v.menus.Lunch);
    expect(other.menus.filter((menu) => menu.orderable).map((menu) => menu.id)).toEqual([
      v.menus.Lunch,
    ]);
  });

  it("keeps period membership when a zone is configured again within its department", async () => {
    const v = await timed();
    const before = await scoped((tx) => readOpeningHoursModel(tx, AT));
    await scoped((tx) => configureZone(tx, { zoneId: v.bar, departmentId: v.restaurant }));
    expect(await scoped((tx) => readOpeningHoursModel(tx, AT))).toEqual(before);
    expect(await choice(v.bar, madrid(MONDAY, "10:00"))).toEqual({
      defaultMenuId: v.menus.Breakfast,
      periodId: v.periods.mornings,
    });
  });
});

/** Adds Tortilla to Breakfast, republishes it, and records one Dining room order line from it. */
async function recordedLine(v: Timed) {
  const nodeId = await seedNode(db);
  await db.execute(sql`
    insert into units (id, seed_key, staff_name, staff_abbreviation, name, abbreviation, precision, hardware_unit)
    values (${randomUUID()}, 'each', 'Each', 'ea', '{"en":"each"}', '{"en":"ea"}', 0, null)`);
  return scoped(async (tx) => {
    const product = await createProduct(tx, {
      categoryId: null,
      name: "Tortilla",
      pricingUnit: "each",
      unitPrice: "0.00",
    });
    const offer = await addProductToMenu(tx, {
      menuId: v.menus.Breakfast,
      productId: product.id,
      grossPrice: "4.50",
    });
    await publish(tx, v.menus.Breakfast);
    const orderId = randomUUID();
    await tx.execute(sql`
      insert into working_orders (id, source, node_id, order_number, opened_at, dining)
      values (${orderId}, 'dashboard', ${nodeId}, 1, ${AT.toISOString()}, 'eat_in')`);
    await recordOrderServiceContext(tx, orderId, v.diningRoom);
    const lineId = randomUUID();
    await tx.insert(workingOrderLines).values({
      id: lineId,
      workingOrderId: orderId,
      lineNo: 1,
      productId: product.id,
      name: "Tortilla",
      descriptions: { "es-ES": "Tortilla" },
      quantity: 1000,
      unitPriceGross: 450,
      lineTotal: 450,
      category: "Uncategorised",
    });
    await stampFixtureLineContexts(
      tx,
      orderId,
      [{ workingOrderLineId: lineId, menuItemId: offer.id }],
      await listZoneOffers(tx, v.diningRoom),
    );
  });
}

const lineContexts = () =>
  db.execute(sql`select * from working_order_lines where menu_item_id is not null order by id`);

/** The restaurant's painted day rows and ranges a special day holds on `date`. */
const paintOn = async (_v: Venue, date: string) => {
  const onDate = eq(specialDayDates.date, date);
  const days = await db
    .select({ id: openingHours.id })
    .from(openingHours)
    .innerJoin(specialDayDates, eq(specialDayDates.id, openingHours.specialDayDateId))
    .where(onDate);
  const ranges = await db
    .select({
      periodId: openingHours.periodId,
      startsAt: openingHours.startsAt,
      endsAt: openingHours.endsAt,
    })
    .from(openingHours)

    .innerJoin(specialDayDates, eq(specialDayDates.id, openingHours.specialDayDateId))
    .where(onDate);
  return { days: days.length, ranges };
};

describe("a special day cleared or deleted", () => {
  it("lets clearing and deleting a date restore the week independently of its neighbour", async () => {
    const v = await timed();
    const { periods } = v;
    await recordedLine(v);
    const recorded = await lineContexts();
    expect(recorded.rows).toHaveLength(1);
    const christmas = await saveDay(v, CHRISTMAS, {
      paint: [
        slot(periods.mornings, "09:00", "11:00"),
        { periodId: null, startsAt: "11:00", endsAt: "12:00" },
      ],
    });
    await saveDay(v, "2026-12-26", { paint: [slot(periods.mornings, "01:00", "03:00")] });
    const neighbour = await paintOn(v, "2026-12-26");
    expect(neighbour.ranges).toHaveLength(1);
    // The week runs Mornings until 12:00; the painted date closes at 11:00.
    expect(await choice(v.diningRoom, madrid(CHRISTMAS, "11:30"))).toEqual({
      defaultMenuId: null,
      periodId: null,
    });

    await saveDay(v, CHRISTMAS, { id: christmas.id });
    expect(await paintOn(v, CHRISTMAS)).toEqual({ days: 0, ranges: [] });
    expect(await choice(v.diningRoom, madrid(CHRISTMAS, "11:30"))).toEqual({
      defaultMenuId: v.menus.Breakfast,
      periodId: periods.mornings,
    });

    await scoped((tx) => deleteSpecialDay(tx, christmas.id, AT, 1));
    expect(await paintOn(v, CHRISTMAS)).toEqual({ days: 0, ranges: [] });
    expect(
      await db.select().from(specialDayDates).where(eq(specialDayDates.specialDayId, christmas.id)),
    ).toEqual([]);
    for (const time of ["10:00", "11:30"])
      expect(await choice(v.diningRoom, madrid(CHRISTMAS, time))).toEqual({
        defaultMenuId: v.menus.Breakfast,
        periodId: periods.mornings,
      });
    expect(await paintOn(v, "2026-12-26")).toEqual(neighbour);
    expect((await lineContexts()).rows).toEqual(recorded.rows);
  });
});

describe("the offers a zone lists at an instant", () => {
  it("marks the running period's default, falling back within its menus", async () => {
    const v = await timed();
    const at = madrid(MONDAY, "10:00");
    const offers = await scoped((tx) => listZoneOffers(tx, v.bar, { at }));
    expect(Object.keys(offers).sort()).toEqual([
      "defaultMenuId",
      "liveFields",
      "menus",
      "offers",
      "service",
      "setMenus",
    ]);
    expect(offers.setMenus).toEqual([]);
    expect(offers.defaultMenuId).toBe(v.menus.Breakfast);
    expect(offers.menus.filter((menu) => menu.isDefault).map((menu) => menu.id)).toEqual([
      v.menus.Breakfast,
    ]);
    const without = await scoped((tx) => listZoneOffers(tx, v.bar, { at, withDefault: false }));
    expect(without.defaultMenuId).toBeNull();
    expect(without.menus.some((menu) => menu.isDefault)).toBe(false);
    expect(without.menus.map((menu) => menu.id)).toEqual(offers.menus.map((menu) => menu.id));

    const unpublished = await timed({ unpublished: ["Breakfast"] });
    await scoped((tx) =>
      updateMenuPeriod(tx, unpublished.periods.mornings, {
        staffMenuIds: [unpublished.menus.Drinks],
      }),
    );
    const fallback = await scoped((tx) => listZoneOffers(tx, unpublished.bar, { at }));
    expect(fallback.defaultMenuId).toBe(unpublished.menus.Drinks);
  });

  it("uses the area’s Lunch menu for late orders and cutoffs while Dinner inherits", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const clock = await readVenueClock(tx);
      const at = madrid(MONDAY, "19:00");
      const moment = serviceMomentAt(at, clock);
      const day = await departmentDay(tx, v.restaurant, moment, clock);
      const terrace = v.menus["Christmas brunch"];
      const lunch = day.periods.find((p) => p.id === v.periods.noon)!;
      const zoneMenus = [
        { zoneId: v.terrace, menuId: terrace },
        { zoneId: v.bar, menuId: terrace },
      ];
      const periods = day.periods.map((p) => (p === lunch ? { ...p, zoneMenus } : p));
      day.staff.push({ periodId: lunch.id, menuId: v.menus.Drinks });
      const service = (zoneId: string, counter = false, time = at) =>
        serviceForDay(
          v.restaurant,
          time,
          clock,
          serviceMomentAt(time, clock),
          { ...day, periods },
          false,
          { zoneId, counter },
        );
      const noon = service(v.bar, true, madrid(MONDAY, "13:00"));
      expect(noon.customerMenuId).toBe(terrace);
      expect(noon.orderableMenuIds).toEqual([terrace, v.menus.Lunch, v.menus.Drinks]);
      for (const [result, ids] of [
        [service(v.terrace), [terrace, v.menus.Drinks]],
        [service(v.diningRoom), [v.menus.Lunch, v.menus.Drinks]],
        [service(v.bar, true), [terrace, v.menus.Lunch, v.menus.Drinks]],
        [service(v.diningRoom, true), [v.menus.Lunch, terrace, v.menus.Drinks]],
      ] as const) {
        expect(result.customerMenuId).toBe(v.menus.Dinner);
        expect(result.lastOrders?.runs.find((run) => run.periodId === lunch.id)?.menuIds).toEqual(
          ids,
        );
        expect(
          result.endedMenus.find((entry) => entry.menuId === v.menus.Drinks)?.sourceMenuIds,
        ).toEqual(ids);
      }
    });
  });

  it("keeps menu choices across service switches and drops only moved or deleted zones", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const zoneMenus = [v.bar, v.terrace].map((zoneId) => ({ zoneId, menuId: v.menus.Coffee }));
      await updateMenuPeriod(tx, v.periods.noon, { zoneMenus });
      const choices = async () =>
        (await tx.select().from(menuPeriods).where(eq(menuPeriods.id, v.periods.noon)))[0]!
          .zoneMenus;
      await updateMenuPeriod(tx, v.periods.lateNight, { zoneMenus });
      expect(await readServiceDeleteSettings(tx, [v.terrace], v.restaurant)).not.toContainEqual(
        expect.objectContaining({ key: "zone_menus" }),
      );
      expect(await readServiceDeleteSettings(tx, [v.terrace], null)).toContainEqual({
        key: "zone_menus",
        count: 2,
        targets: [
          { id: v.periods.lateNight, name: "Late night" },
          { id: v.periods.noon, name: "Noon" },
        ],
      });
      for (const orderStart of ["counter", "table"] as const) {
        await configureZone(tx, { zoneId: v.bar, departmentId: v.restaurant, orderStart });
        expect(await choices()).toEqual(zoneMenus);
      }
      await configureZone(tx, { zoneId: v.bar, departmentId: v.deli });
      expect.soft(await choices()).toEqual([zoneMenus[1]]);
      await clearServiceDeleteSettings(tx, [v.terrace], null);
      expect(await choices()).toEqual([]);
    });
  });

  it("does not offer a zone main as a replacement staff menu", async () => {
    const v = await venue({ unpublished: ["Breakfast"] });
    const { Lunch, Coffee, Dinner } = v.menus;
    await scoped(async (tx) => {
      const tea = await createProduct(tx, {
        name: "Tea",
        categoryId: null,
        unitId: null,
        unitPrice: "2.00",
      });
      for (const menuId of [Lunch, Coffee, Dinner]) {
        await addProductToMenu(tx, { menuId, productId: tea.id });
        await publish(tx, menuId);
      }
      await updateMenuPeriod(tx, v.periods!.mornings, {
        staffMenuIds: [Lunch],
        zoneMenus: [{ zoneId: v.bar, menuId: Coffee }],
      });
      const impact = (await readMenuDeletePeriods(tx, Lunch)).find(
        (p) => p.id === v.periods!.mornings,
      );
      expect(impact).toMatchObject({ replacement: "staff", choices: [{ id: Dinner }] });
    });
  });

  it("can replace the department default with a zone's menu without storing a duplicate", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const menuId = v.menus.Coffee;
      await updateMenuPeriod(tx, v.periods.noon, { zoneMenus: [{ zoneId: v.bar, menuId }] });
      await replaceDeletedPeriodMenus(tx, v.menus.Lunch, { [v.periods.noon]: menuId });
      const [stored] = await tx
        .select()
        .from(menuPeriods)
        .where(eq(menuPeriods.id, v.periods.noon));
      expect(stored).toMatchObject({ menuId, zoneMenus: [] });
    });
  });

  it("names zones losing a deleted menu and restores only their department default", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const menuId = v.menus.Coffee;
      const kept = { zoneId: v.bar, menuId: v.menus.Dinner };
      await updateMenuPeriod(tx, v.periods.noon, {
        zoneMenus: [{ zoneId: v.terrace, menuId }, kept],
      });
      expect(await readMenuDeletePeriods(tx, menuId)).toContainEqual(
        expect.objectContaining({
          id: v.periods.noon,
          zones: [{ id: v.terrace, name: expect.stringMatching(/^Terrace/) }],
          replacement: null,
        }),
      );
      await replaceDeletedPeriodMenus(tx, menuId, {});
      const at = madrid(MONDAY, "13:00");
      expect(await VENUE_SERVICE.resolveZoneMainMenu(tx, v.terrace, at)).toBe(v.menus.Lunch);
      expect(await VENUE_SERVICE.resolveZoneMainMenu(tx, v.bar, at)).toBe(kept.menuId);
    });
  });

  it("lists and polls the table's own main and all counter mains at the counter's price", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const { Coffee, Lunch, Drinks } = v.menus;
      const at = madrid(MONDAY, "13:00");
      await configureZone(tx, { zoneId: v.bar, departmentId: v.restaurant, orderStart: "counter" });
      const terrace = { zoneId: v.terrace, menuId: Coffee };
      await updateMenuPeriod(tx, v.periods.noon, { zoneMenus: [terrace], staffMenuIds: [Drinks] });
      for (const [zoneId, mains] of [
        [v.terrace, [Coffee]],
        [v.diningRoom, [Lunch]],
        [v.bar, [Lunch, Coffee]],
      ] as const) {
        const { lastOrders: stops } = await VENUE_SERVICE.resolveDepartmentService(
          tx,
          v.restaurant,
          at,
          { zone: { zoneId, counter: zoneId === v.bar } },
        );
        expect(stops?.runs.find((run) => run.periodId === v.periods.noon)?.menuIds).toEqual([
          ...mains,
          Drinks,
        ]);
      }
      const check = async (zoneId: string, main: string, ids: string[]) => {
        const offers = await listZoneOffers(tx, zoneId, { at });
        expect(offers.defaultMenuId).toBe(main);
        expect(
          offers.menus
            .filter((m) => m.orderable)
            .map((m) => m.id)
            .sort(),
        ).toEqual([...ids].sort());
        const poll = await menuState(tx, zoneId, at);
        expect(
          poll.menus
            .filter((m) => m.orderable)
            .map((m) => [m.menuId, m.pricingMenuId])
            .sort(),
        ).toEqual(ids.map((id) => [id, main]).sort());
        return offers.menus.map((m) => m.id);
      };
      expect(await check(v.terrace, Coffee, [Coffee, Drinks])).not.toContain(Lunch);
      expect(await check(v.diningRoom, Lunch, [Lunch, Drinks])).not.toContain(Coffee);
      await check(v.bar, Lunch, [Coffee, Lunch, Drinks]);
      await updateMenuPeriod(tx, v.periods.noon, {
        zoneMenus: [terrace, { zoneId: v.bar, menuId: Coffee }],
      });
      await check(v.bar, Coffee, [Coffee, Lunch, Drinks]);
    });
  });

  it("reads a saved terrace choice for the next and current service only in that zone", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const menuId = v.menus["Christmas brunch"];
      await updateMenuPeriod(tx, v.periods.noon, {
        zoneMenus: [v.terrace, v.bar].map((zoneId) => ({ zoneId, menuId })),
      });
      const model = await readOpeningHoursModel(tx, AT);
      const noon = model.departments
        .flatMap((d) => d.periods)
        .find((p) => p.id === v.periods.noon)!;
      expect.soft(noon.zoneMenus?.map((z) => z.zoneId)).toEqual([v.bar, v.terrace]);
      for (const [name, first, second] of [
        ["Upstairs", v.terrace, v.bar],
        ["Bar", v.bar, v.terrace],
      ] as const) {
        await tx.update(floorZones).set({ name }).where(eq(floorZones.id, v.bar));
        const preview = (await readMenuDeletePeriods(tx, menuId)).find((p) => p.id === noon.id)!;
        expect.soft(preview.zones?.map((z) => z.id)).toEqual([first, second]);
      }
      const at = madrid(MONDAY, "13:00");
      expect(await VENUE_SERVICE.resolveZoneMainMenu(tx, v.terrace, at)).toBe(menuId);
      expect(await VENUE_SERVICE.resolveZoneMainMenu(tx, v.diningRoom, at)).toBe(v.menus.Lunch);
      expect(
        await VENUE_SERVICE.resolveNextDepartmentMenu(
          tx,
          v.restaurant,
          madrid(MONDAY, "11:59"),
          v.terrace,
        ),
      ).toMatchObject({ menuId });
    });
  });

  it("returns the zone's customer menu only during the running period", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const main = (time: string) =>
        VENUE_SERVICE.resolveZoneMainMenu(tx, v.diningRoom, madrid(MONDAY, time));
      expect(await main("13:00")).toBe(v.menus.Lunch);
      expect(await main("17:00")).toBeNull();
      expect(await main("19:00")).toBe(v.menus.Dinner);
    });
  });

  it("finds the next main menu between services in venue time", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const { departmentId } = await VENUE_SERVICE.resolveZoneContext(tx, v.diningRoom);
      expect(
        await VENUE_SERVICE.resolveNextDepartmentMenu(tx, departmentId, madrid(MONDAY, "17:00")),
      ).toEqual({
        menuId: v.menus.Dinner,
        opensAt: "2026-10-12T16:00:00.000Z",
      });
    });
  });

  it("keeps the customer menu when staff can open only their own menu", async () => {
    const v = await timed({ unpublished: ["Lunch"] });
    const at = madrid(MONDAY, "13:00");
    await scoped(async (tx) => {
      await updateMenuPeriod(tx, v.periods.noon, { staffMenuIds: [v.menus.Drinks] });
      const offers = await listZoneOffers(tx, v.bar, { at });
      expect(offers.defaultMenuId).toBe(v.menus.Drinks);
      expect(await VENUE_SERVICE.resolveZoneMainMenu(tx, v.bar, at)).toBe(v.menus.Lunch);
    });
  });

  it("resolves the default among the menus a caller already found served", async () => {
    const v = await timed();
    const at = madrid(MONDAY, "10:00");
    const served = (ids: string[]) => scoped((tx) => resolveDefaultMenu(tx, v.bar, at, ids));
    expect(await served([v.menus.Breakfast, v.menus.Coffee])).toBe(v.menus.Breakfast);
    expect(await served([v.menus.Drinks, v.menus.Breakfast])).toBe(v.menus.Breakfast);
    expect(await served([])).toBeNull();
  });
});

describe("statements", () => {
  it("pricing skips zone closed times and reports neutral zone state", async () => {
    const v = await timed();
    await scoped(async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        const offers = await listZoneOffers(tx, v.bar, { withDefault: false });
        expect(offers.service.zoneOpen).toBe(true);
        expect(
          spy.mock.calls
            .map(([query]) => (query as unknown as { sql: string }).sql)
            .filter((text) => /"opening_hours"/.test(text)),
        ).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    });
  });

  const sessionOf = (tx: Transaction) =>
    (tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }).session;
  const statementsOf = async <T>(fn: (tx: Transaction) => Promise<T>) =>
    scoped(async (tx) => {
      const prepared = vi.spyOn(sessionOf(tx), "prepareQuery");
      await fn(tx);
      const texts = prepared.mock.calls.map(([query]) => (query as unknown as { sql: string }).sql);
      prepared.mockRestore();
      return texts;
    });

  it("reads the live versions for a day of collection menus together", async () => {
    const v = await timed();
    const statements = await statementsOf(async (tx) => {
      const day = await collectionDay(tx, v.diningRoom, madrid(MONDAY, "08:00"));
      expect(day.menus.length).toBeGreaterThan(1);
    });
    expect(statements.filter((text) => text.includes('from "menu_releases"'))).toHaveLength(1);
  });

  it("reads Opening hours without extra queries per department", async () => {
    const v = await timed();
    const reads = (count: number) =>
      statementsOf(async (tx) => {
        const model = await readOpeningHoursModel(tx, AT);
        expect(model.departments).toHaveLength(count);
      });
    const both = await reads(2);
    await db.run(sql`update departments set active = false where id = ${v.deli}`);
    expect(both).toHaveLength((await reads(1)).length);
    expect(both.filter((text) => text.includes('from "menu_periods"'))).toHaveLength(1);
  });

  it("moves a zone to its new department without accessing retired zone menu tables", async () => {
    const v = await timed();
    const before = await scoped((tx) => readOpeningHoursModel(tx, AT));
    const statements = await statementsOf((tx) =>
      configureZone(tx, { zoneId: v.bar, departmentId: v.deli }),
    );
    expect(statements.filter((text) => /"zone_(all_day|period)_menus"/.test(text))).toEqual([]);
    const moved = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(MONDAY, "13:00") }));
    expect(moved.menus.map((menu) => ({ id: menu.id, orderable: menu.orderable }))).toEqual([
      { id: v.menus["Deli takeaway"], orderable: true },
    ]);
    expect(moved.defaultMenuId).toBe(v.menus["Deli takeaway"]);
    const after = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(after.departments.map((department) => ({ ...department, zones: [] }))).toEqual(
      before.departments.map((department) => ({ ...department, zones: [] })),
    );
    expect(before.departments.find((d) => d.id === v.restaurant)!.zones.map((z) => z.id)).toEqual([
      v.bar,
      v.diningRoom,
      v.terrace,
    ]);
    expect(after.departments.find((d) => d.id === v.restaurant)!.zones.map((z) => z.id)).toEqual([
      v.diningRoom,
      v.terrace,
    ]);
    expect(after.departments.find((d) => d.id === v.deli)!.zones.map((z) => z.id)).toEqual([
      v.bar,
      v.counter,
    ]);
    const unchanged = await scoped((tx) =>
      listZoneOffers(tx, v.diningRoom, { at: madrid(MONDAY, "13:00") }),
    );
    expect(unchanged.defaultMenuId).toBe(v.menus.Lunch);
  });

  /** Twenty one-hour slots over Sunday and Monday, alternating the five Restaurant periods. */
  const twentySlots = (p: Timed["periods"]) => {
    const ids = [p.mornings, p.noon, p.supper, p.lateNight, p.brunch];
    const hours = (from: number) =>
      Array.from({ length: 10 }, (_, index) => {
        const hour = String(from + index).padStart(2, "0");
        const next = String(from + index + 1).padStart(2, "0");
        return slot(ids[index % 5]!, `${hour}:00`, `${next}:00`);
      });
    return weekOf((weekday) => (weekday === 0 ? hours(1) : weekday === 1 ? hours(8) : []));
  };

  it("resolves service in the same number of statements however many slots and staff menus there are", async () => {
    const v = await timed();
    const at = madrid(MONDAY, "10:00");
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((weekday) => (weekday === 1 ? [slot(v.periods.mornings, "09:00", "12:00")] : [])),
        AT,
        1,
      ),
    );
    const few = await statementsOf((tx) => resolveDepartmentService(tx, v.restaurant, at));
    await scoped(async (tx) => {
      await replaceMenuWeek(tx, v.restaurant, twentySlots(v.periods), AT, 1);
      await updateMenuPeriod(tx, v.periods.supper, {
        staffMenuIds: [v.menus.Coffee, v.menus.Cocktails, v.menus.Drinks],
      });
    });
    const many = await statementsOf((tx) => resolveDepartmentService(tx, v.restaurant, at));
    expect(many).toHaveLength(few.length);
    const service = await scoped((tx) => resolveDepartmentService(tx, v.restaurant, at));
    expect(service.periodId).toBe(v.periods.supper);
    expect(service.orderableMenuIds).toEqual([
      v.menus.Dinner,
      v.menus.Coffee,
      v.menus.Cocktails,
      v.menus.Drinks,
    ]);
  });

  it("prices every period menu without reading ranges, dates or the venue clock", async () => {
    const plain = await timed();
    const busy = await timed();
    await scoped(async (tx) => {
      for (const v of [plain, busy])
        await updateMenuPeriod(tx, v.periods.mornings, { staffMenuIds: [v.menus.Drinks] });
      await replaceMenuWeek(
        tx,
        plain.restaurant,
        weekOf(() => []),
        AT,
        1,
      );
      await replaceMenuWeek(tx, busy.restaurant, twentySlots(busy.periods), AT, 1);
    });
    const read = (v: Timed) =>
      statementsOf((tx) =>
        listZoneOffers(tx, v.bar, { menuItemIds: [randomUUID()], withDefault: false }),
      );
    const none = await read(plain);
    const lots = await read(busy);
    const v = busy;
    expect(lots).toHaveLength(none.length);
    const runningPeriodReads = /"settings"/;
    expect(lots.filter((text) => runningPeriodReads.test(text))).toEqual([]);
    const priced = await scoped((tx) => listZoneOffers(tx, v.bar, { withDefault: false }));
    expect(priced.defaultMenuId).toBeNull();
    expect(priced.service).toEqual({
      open: true,
      zoneOpen: true,
      closedZoneName: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: null,
      keepOpen: null,
    });
    expect(priced.menus.map((menu) => menu.id).sort()).toEqual(
      [
        v.menus.Breakfast,
        v.menus.Lunch,
        v.menus.Dinner,
        v.menus.Nightcaps,
        v.menus["Christmas brunch"],
        v.menus.Drinks,
      ].sort(),
    );
    expect(priced.menus.every((menu) => menu.orderable && !menu.isDefault)).toBe(true);
    const withDefault = await statementsOf((tx) => listZoneOffers(tx, v.bar));
    expect(withDefault.some((text) => runningPeriodReads.test(text))).toBe(true);
  });
});

describe("the editor's model", () => {
  it("lists a venue with no periods and no seasons, and no department season weeks", async () => {
    await venue({ timetable: false });
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(model.seasons).toEqual([]);
    for (const department of model.departments) {
      expect(department.periods).toEqual([]);
      expect(department.seasonWeeks).toEqual([]);
    }
  });

  it("names every menu with whether it is active, for a venue viewer who cannot read the menus", async () => {
    const v = await venue({ timetable: false });
    await scoped((tx) =>
      tx.update(menus).set({ active: false }).where(eq(menus.id, v.menus.Dinner)),
    );
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(model.menus.map((menu) => menu.name).sort()).toEqual(Object.keys(v.menus).sort());
    expect(model.menus.find((menu) => menu.id === v.menus.Dinner)).toEqual({
      id: v.menus.Dinner,
      name: "Dinner",
      active: false,
      includes: [],
    });
    expect(model.menus.filter((menu) => !menu.active)).toHaveLength(1);
  });

  it("lists every department, its periods with their days and its season weeks", async () => {
    const v = await timed();
    const { menus: menuRows, periods } = v;
    await scoped(async (tx) => {
      await (async () => {
        await tx.execute(
          sql`update floor_zones set active = false where id in (select id as zone_id from floor_zones where department_id = ${v.deli})`,
        );
        await tx.execute(sql`update departments set active = false where id = ${v.deli}`);
      })();
    });
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    const seasonIds = (await scoped((tx) => readSeasons(tx))).map((season) => season.id);
    const inEverySeason = <T>(week: T) => seasonIds.map((seasonId) => ({ seasonId, week }));

    expect(model.dayCutover).toBe("06:00");
    expect(model.departments.map((department) => department.id)).toEqual(
      (await scoped((tx) => listDepartments(tx))).map((department) => department.id),
    );
    const restaurant = model.departments.find((department) => department.id === v.restaurant)!;
    expect(restaurant).toEqual({
      id: v.restaurant,
      name: "Restaurant",
      active: true,
      runningPeriodId: periods.noon,
      runningPeriodEndsAt: "16:00",
      zones: [
        {
          id: v.bar,
          name: "Bar",
          seasonWeeks: inEverySeason(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
          ),
        },
        {
          id: v.diningRoom,
          name: "Dining room",
          seasonWeeks: inEverySeason(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
          ),
        },
        {
          id: v.terrace,
          name: "Terrace",
          seasonWeeks: inEverySeason(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
          ),
        },
      ],
      periods: [
        {
          id: periods.brunch,
          name: "Festive brunch",
          menuId: menuRows["Christmas brunch"],
          colour: "teal",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
        {
          id: periods.lateNight,
          name: "Late night",
          menuId: menuRows.Nightcaps,
          colour: "amber",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
        {
          id: periods.mornings,
          name: "Mornings",
          menuId: menuRows.Breakfast,
          colour: "blue",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
        {
          id: periods.noon,
          name: "Noon",
          menuId: menuRows.Lunch,
          colour: "green",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
        {
          id: periods.supper,
          name: "Supper",
          menuId: menuRows.Dinner,
          colour: "purple",
          staffMenuIds: [],
          floorPlanSetId: null,
        },
      ],
      seasonWeeks: inEverySeason(restaurantWeek(periods)),
    });
    expect(model.departments.find((department) => department.id === v.deli)).toBeUndefined();
    expect(
      await db.select().from(menuPeriods).where(eq(menuPeriods.id, periods.deliMidday)),
    ).toContainEqual(expect.objectContaining({ id: periods.deliMidday, departmentId: v.deli }));
  });
});

describe("the venue's clock", () => {
  const clockReads = async (fn: (tx: Transaction) => Promise<unknown>) =>
    scoped(async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const prepared = vi.spyOn(session, "prepareQuery");
      await fn(tx);
      const reads = prepared.mock.calls.filter(([query]) =>
        /from "settings"/.test((query as unknown as { sql: string }).sql),
      ).length;
      prepared.mockRestore();
      return reads;
    });

  it("is read once when ranges need it", async () => {
    const v = await timed();
    const { periods } = v;
    expect(
      await clockReads((tx) => replaceMenuWeek(tx, v.restaurant, restaurantWeek(periods), AT, 1)),
    ).toBe(1);
  });
});

describe("department service periods", () => {
  const FRIDAY = "2026-10-16";
  const serviceVenue = async () => {
    const v = await venue({ timetable: false });
    await seedBusinessDay(db, { dayCutover: "06:00:00" });
    return scoped(async (tx) => {
      const lunch = (
        await saveMenuPeriod(tx, v.restaurant, {
          name: "Lunch",
          colour: "blue",
          menuId: v.menus.Lunch,
          staffMenuIds: [v.menus.Drinks, v.menus.Coffee],
        })
      ).id;
      const afternoon = (
        await saveMenuPeriod(tx, v.restaurant, {
          name: "Afternoon",
          colour: "amber",
          menuId: v.menus.Coffee,
          staffMenuIds: [],
        })
      ).id;
      const night = (
        await saveMenuPeriod(tx, v.restaurant, {
          name: "Night",
          colour: "grey",
          menuId: v.menus.Dinner,
          staffMenuIds: [],
        })
      ).id;
      await replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((weekday) =>
          weekday === 5
            ? [
                slot(lunch, "12:00", "14:00"),
                slot(afternoon, "14:00", "19:00"),
                slot(night, "21:00", "03:00"),
              ]
            : [],
        ),
        AT,
        1,
      );
      return { ...v, lunch, afternoon, night };
    });
  };
  type ServiceVenue = Awaited<ReturnType<typeof serviceVenue>>;
  const endedLunch = ({ menus, lunch }: ServiceVenue) =>
    [menus.Lunch, menus.Drinks].map((menuId) => ({
      menuId,
      periodId: lunch,
      periodName: "Lunch",
      sourceMenuIds: [menus.Lunch, menus.Drinks, menus.Coffee],
    }));
  const endedAfternoon = ({ menus, afternoon }: ServiceVenue) => ({
    menuId: menus.Coffee,
    periodId: afternoon,
    periodName: "Afternoon",
    sourceMenuIds: [menus.Coffee],
  });
  const endedNight = ({ menus, night }: ServiceVenue) => ({
    menuId: menus.Dinner,
    periodId: night,
    periodName: "Night",
    sourceMenuIds: [menus.Dinner],
  });
  const read = (v: ServiceVenue, date: string, time: string) =>
    scoped((tx) => resolveDepartmentService(tx, v.restaurant, madrid(date, time)));

  it("keys the running period's occurrence as the floor layout rule does", async () => {
    const v = await serviceVenue();
    expect((await read(v, FRIDAY, "13:00")).periodOccurrenceKey).toBe(
      occurrenceKey(v.restaurant, FRIDAY, {
        periodId: v.lunch,
        startsAt: "12:00",
        endsAt: "14:00",
      }),
    );
  });

  it("reports the first run before the department opens", async () => {
    const v = await serviceVenue();
    expect(await read(v, FRIDAY, "11:59")).toMatchObject({
      nextPeriod: { name: "Lunch", startsAt: "12:00", endsAt: "14:00" },
    });
  });

  it("follows the current business day through midnight and leaves tomorrow out", async () => {
    const v = await serviceVenue();
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((weekday) =>
          weekday === 5
            ? [
                slot(v.afternoon, "14:00", "19:00"),
                slot(v.night, "01:00", "02:00"),
                slot(v.night, "02:00", "03:00"),
              ]
            : weekday === 6
              ? [slot(v.lunch, "12:00", "14:00")]
              : [],
        ),
        AT,
        1,
      ),
    );
    expect(await read(v, FRIDAY, "18:00")).toMatchObject({
      nextPeriod: { name: "Night", startsAt: "01:00", endsAt: "03:00" },
    });
    for (const time of ["01:00", "03:00"]) {
      expect(await read(v, SATURDAY, time)).toMatchObject({ nextPeriod: null });
    }
    expect(await read(v, SATURDAY, "06:00")).toMatchObject({
      nextPeriod: { name: "Lunch", startsAt: "12:00", endsAt: "14:00" },
    });
  });

  it("offers the running merged run or the run that ended last today", async () => {
    const v = await serviceVenue();
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((weekday) =>
          weekday === 5
            ? [
                slot(v.lunch, "12:00", "13:00"),
                slot(v.lunch, "13:00", "14:00"),
                slot(v.lunch, "18:00", "19:00"),
              ]
            : [],
        ),
        AT,
        1,
      ),
    );
    expect(await read(v, FRIDAY, "11:59")).toMatchObject({ keepOpen: null });
    expect(await read(v, FRIDAY, "13:50")).toMatchObject({
      keepOpen: {
        periodId: v.lunch,
        periodName: "Lunch",
        endsAt: "14:00",
        running: true,
      },
    });
    expect(await read(v, FRIDAY, "15:10")).toMatchObject({
      keepOpen: {
        periodId: v.lunch,
        periodName: "Lunch",
        endsAt: "14:00",
        running: false,
      },
    });
    expect(await read(v, FRIDAY, "18:30")).toMatchObject({
      keepOpen: {
        periodId: v.lunch,
        periodName: "Lunch",
        endsAt: "19:00",
        running: true,
      },
    });
  });

  it("shows no period or zone closing information when the venue clock cannot be read", async () => {
    const v = await serviceVenue();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"not/a-zone"}) where module = 'business_day'`,
    );
    expect(await read(v, FRIDAY, "14:15")).toMatchObject({ open: true });
  });

  it("keeps all period menus once while marking the running customer and staff menus orderable", async () => {
    const v = await serviceVenue();
    await timed();
    const result = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(FRIDAY, "13:59") }));
    expect(result.service).toEqual({
      open: true,
      zoneOpen: true,
      closedZoneName: null,
      periodName: "Lunch",
      periodOccurrenceKey: expect.any(String),
      nextPeriod: { name: "Afternoon", startsAt: "14:00", endsAt: "19:00" },
      keepOpen: {
        periodId: v.lunch,
        periodName: "Lunch",
        endsAt: "14:00",
        running: true,
      },
    });
    expect(result.defaultMenuId).toBe(v.menus.Lunch);
    expect(
      result.menus
        .map(({ id, audience, orderable, isDefault }) => ({
          id,
          audience,
          orderable,
          isDefault,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual(
      [
        { id: v.menus.Lunch, audience: "customer", orderable: true, isDefault: true },
        { id: v.menus.Drinks, audience: "staff", orderable: true, isDefault: false },
        { id: v.menus.Coffee, audience: "staff", orderable: true, isDefault: false },
        { id: v.menus.Dinner, audience: "customer", orderable: false, isDefault: false },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    const afternoon = await scoped((tx) =>
      listZoneOffers(tx, v.bar, { at: madrid(FRIDAY, "14:00") }),
    );
    expect(afternoon.service).toEqual({
      open: true,
      zoneOpen: true,
      closedZoneName: null,
      periodName: "Afternoon",
      periodOccurrenceKey: expect.any(String),
      nextPeriod: { name: "Night", startsAt: "21:00", endsAt: "03:00" },
      keepOpen: {
        periodId: v.afternoon,
        periodName: "Afternoon",
        endsAt: "19:00",
        running: true,
      },
    });
    expect(afternoon.menus.find((menu) => menu.id === v.menus.Coffee)).toMatchObject({
      audience: "customer",
      orderable: true,
      isDefault: true,
    });
    expect(afternoon.menus.filter((menu) => menu.orderable).map((menu) => menu.id)).toEqual([
      v.menus.Coffee,
    ]);
  });

  it("falls back only to a served menu of the running period when its customer menu is unpublished", async () => {
    const v = await timed({ unpublished: ["Breakfast"] });
    await scoped((tx) =>
      updateMenuPeriod(tx, v.periods.mornings, { staffMenuIds: [v.menus.Drinks] }),
    );
    const result = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(MONDAY, "10:00") }));
    expect(result.defaultMenuId).toBe(v.menus.Drinks);
    expect(result.menus.filter((menu) => menu.isDefault).map((menu) => menu.id)).toEqual([
      v.menus.Drinks,
    ]);
    expect(result.menus.find((menu) => menu.id === v.menus.Lunch)).toMatchObject({
      isDefault: false,
      orderable: false,
    });
    await scoped((tx) => updateMenuPeriod(tx, v.periods.mornings, { staffMenuIds: [] }));
    const unserved = await scoped((tx) =>
      listZoneOffers(tx, v.bar, { at: madrid(MONDAY, "10:00") }),
    );
    expect(unserved.service.open).toBe(true);
    expect(unserved.defaultMenuId).toBeNull();
    expect(unserved.menus).toHaveLength(4);
    expect(unserved.menus.every((menu) => !menu.orderable && !menu.isDefault)).toBe(true);
  });

  it("refuses an asserted menu version outside the period membership while retaining closed-period versions", async () => {
    const v = await serviceVenue();
    const running = await scoped((tx) =>
      listZoneOffers(tx, v.bar, { at: madrid(FRIDAY, "13:59") }),
    );
    const lunch = running.menus.find((menu) => menu.id === v.menus.Lunch)!;
    const asserted = [{ menuId: lunch.id, versionId: lunch.versionId }];
    const closed = await scoped((tx) =>
      listZoneOffers(tx, v.bar, {
        at: madrid(FRIDAY, "20:00"),
        asserted,
        withDefault: false,
      }),
    );
    expect(closed.menus.find((menu) => menu.id === lunch.id)).toMatchObject({
      versionId: lunch.versionId,
      orderable: true,
    });
    await scoped((tx) =>
      updateMenuPeriod(tx, v.lunch, {
        menuId: v.menus.Coffee,
        staffMenuIds: [v.menus.Drinks],
      }),
    );
    await expect(
      scoped((tx) => listZoneOffers(tx, v.bar, { asserted, withDefault: false })),
    ).rejects.toMatchObject({
      code: "menu.version_changed",
    });
  });

  it("offers no department-list menus without periods", async () => {
    const v = await venue({ timetable: false });
    const result = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(FRIDAY, "13:59") }));
    expect(result).toEqual({
      defaultMenuId: null,
      service: {
        open: false,
        zoneOpen: true,
        closedZoneName: null,
        periodName: null,
        periodOccurrenceKey: null,
        nextPeriod: null,
        keepOpen: null,
      },
      menus: [],
      offers: [],
      setMenus: [],
      liveFields: NO_LIVE_FIELDS,
    });
  });

  it("keeps period menus for a stored basket when closed, with none orderable and no default", async () => {
    const v = await serviceVenue();
    const result = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(FRIDAY, "20:00") }));
    expect(result.service).toEqual({
      open: false,
      zoneOpen: true,
      closedZoneName: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: { name: "Night", startsAt: "21:00", endsAt: "03:00" },
      keepOpen: {
        periodId: v.afternoon,
        periodName: "Afternoon",
        endsAt: "19:00",
        running: false,
      },
    });
    expect(result.defaultMenuId).toBeNull();
    expect(result.menus.map((menu) => menu.id).sort()).toEqual(
      [v.menus.Lunch, v.menus.Drinks, v.menus.Coffee, v.menus.Dinner].sort(),
    );
    expect(result.menus.every((menu) => !menu.orderable && !menu.isDefault)).toBe(true);
  });

  it("marks every period menu orderable when the venue clock cannot be read", async () => {
    const v = await serviceVenue();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Unreadable/Clock"}) where module = 'business_day'`,
    );
    const result = await scoped((tx) => listZoneOffers(tx, v.bar, { at: madrid(FRIDAY, "20:00") }));
    expect(
      await scoped((tx) => VENUE_SERVICE.resolveZoneMainMenu(tx, v.bar, madrid(FRIDAY, "20:00"))),
    ).toBeNull();
    expect(result.service).toEqual({
      open: true,
      zoneOpen: true,
      closedZoneName: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: null,
      keepOpen: null,
    });
    expect(result.menus).toHaveLength(4);
    expect(result.menus.every((menu) => menu.orderable)).toBe(true);
    expect(result.defaultMenuId).toBeNull();
  });

  it("reports active departments with no normal-week range even if they have period menus", async () => {
    const v = await serviceVenue();
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => []),
        AT,
        1,
      ),
    );
    const issues = await scoped((tx) => listVenueReadiness(tx));
    expect(issues.filter((issue) => issue.code === "department.no_periods")).toEqual([
      { code: "department.no_periods", departmentId: v.deli, departmentName: "Deli" },
      { code: "department.no_periods", departmentId: v.restaurant, departmentName: "Restaurant" },
    ]);
    expect(issues.some((issue) => (issue.code as string) === "zone.menu_missing")).toBe(false);
    await scoped((tx) =>
      (async () => {
        await tx.execute(
          sql`update floor_zones set active = false where id in (select id as zone_id from floor_zones where department_id = ${v.deli})`,
        );
        await tx.execute(sql`update departments set active = false where id = ${v.deli}`);
      })(),
    );
    const after = await scoped((tx) => listVenueReadiness(tx));
    expect(after.filter((issue) => issue.code === "department.no_periods")).toEqual([
      { code: "department.no_periods", departmentId: v.restaurant, departmentName: "Restaurant" },
    ]);
  });

  it("readiness judges distinct published period menus and ignores the retired department list", async () => {
    const v = await serviceVenue();
    const issues = await scoped((tx) => listVenueReadiness(tx));
    expect(issues.filter((issue) => issue.code === "department.no_periods")).toEqual([
      { code: "department.no_periods", departmentId: v.deli, departmentName: "Deli" },
    ]);
    const bar = issues.filter((issue) => "zoneId" in issue && issue.zoneId === v.bar);
    expect(bar).toHaveLength(4);
    expect(bar.every((issue) => issue.code === "zone.menu_empty")).toBe(true);
    expect(
      bar.flatMap((issue) => (issue.code === "zone.menu_empty" ? [issue.menuId] : [])).sort(),
    ).toEqual([v.menus.Lunch, v.menus.Coffee, v.menus.Dinner, v.menus.Drinks].sort());
  });

  it("reads opening hours with period colours, ordered staff menus and all seven days", async () => {
    const v = await serviceVenue();
    await db.update(menuPeriods).set({ colour: "blue" }).where(eq(menuPeriods.id, v.lunch));
    await scoped((tx) =>
      (async () => {
        await tx.execute(
          sql`update floor_zones set active = false where id in (select id as zone_id from floor_zones where department_id = ${v.deli})`,
        );
        await tx.execute(sql`update departments set active = false where id = ${v.deli}`);
      })(),
    );
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    const seasonIds = (await scoped((tx) => readSeasons(tx))).map((season) => season.id);
    const inEverySeason = <T>(week: T) => seasonIds.map((seasonId) => ({ seasonId, week }));
    expect(model.dayCutover).toBe("06:00");
    expect(model.departments.map((department) => department.id)).toEqual([v.restaurant]);
    expect(model.departments.find((department) => department.id === v.restaurant)).toEqual({
      id: v.restaurant,
      name: "Restaurant",
      active: true,
      runningPeriodId: null,
      zones: [
        {
          id: v.bar,
          name: "Bar",
          seasonWeeks: inEverySeason(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
          ),
        },
        {
          id: v.diningRoom,
          name: "Dining room",
          seasonWeeks: inEverySeason(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
          ),
        },
        {
          id: v.terrace,
          name: "Terrace",
          seasonWeeks: inEverySeason(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges: [] })),
          ),
        },
      ],
      periods: [
        {
          id: v.afternoon,
          name: "Afternoon",
          colour: "amber",
          menuId: v.menus.Coffee,
          staffMenuIds: [],
          floorPlanSetId: null,
        },
        {
          id: v.lunch,
          name: "Lunch",
          colour: "blue",
          menuId: v.menus.Lunch,
          staffMenuIds: [v.menus.Drinks, v.menus.Coffee],
          floorPlanSetId: null,
        },
        {
          id: v.night,
          name: "Night",
          colour: "grey",
          menuId: v.menus.Dinner,
          staffMenuIds: [],
          floorPlanSetId: null,
        },
      ],
      seasonWeeks: inEverySeason(
        weekOf((weekday) =>
          weekday === 5
            ? [
                slot(v.lunch, "12:00", "14:00"),
                slot(v.afternoon, "14:00", "19:00"),
                slot(v.night, "21:00", "03:00"),
              ]
            : [],
        ),
      ),
    });
    expect(model.departments.find((department) => department.id === v.deli)).toBeUndefined();
  });

  it("shows each department's running period at a weekly boundary and on a special day", async () => {
    const v = await timed();
    await saveDay(v, CHRISTMAS, { paint: [slot(v.periods.brunch, "11:00", "15:00")] });
    for (const [at, restaurant, deli] of [
      [madrid(MONDAY, "11:59"), v.periods.mornings, null],
      [madrid(MONDAY, "12:00"), v.periods.noon, v.periods.deliMidday],
      [madrid(CHRISTMAS, "12:00"), v.periods.brunch, v.periods.deliMidday],
    ] as const) {
      await scoped(async (tx) => {
        const model = await readOpeningHoursModel(tx, at);
        for (const [id, periodId] of [
          [v.restaurant, restaurant],
          [v.deli, deli],
        ] as const) {
          expect((await resolveDepartmentService(tx, id, at)).periodId).toBe(periodId);
          expect(model.departments.find((department) => department.id === id)).toMatchObject({
            runningPeriodId: periodId,
          });
        }
      });
    }
  });

  it("reports the actual end of the current service and drops it during the gap", async () => {
    const v = await timed();
    await saveDay(v, CHRISTMAS, { paint: [slot(v.periods.brunch, "11:00", "14:30")] });
    const ends = async (date: string, time: string) => {
      const model = await scoped((tx) => readOpeningHoursModel(tx, madrid(date, time)));
      return model.departments.find(({ id }) => id === v.restaurant)?.runningPeriodEndsAt;
    };
    expect(await ends(MONDAY, "12:00")).toBe("16:00");
    expect(await ends(CHRISTMAS, "12:00")).toBe("14:30");
    expect(await ends(MONDAY, "16:00")).toBeUndefined();
  });

  it("gives the opening-hours editor the venue clock for special-date notes", async () => {
    const v = await serviceVenue();
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(model).toMatchObject({ timeZone: "Europe/Madrid", clockReadable: true });
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"unreadable"}) where module = 'business_day'`,
    );
    expect(await scoped((tx) => readOpeningHoursModel(tx, AT))).toMatchObject({
      timeZone: "unreadable",
      clockReadable: false,
      departments: expect.arrayContaining([expect.objectContaining({ runningPeriodId: null })]),
    });
    const service = await scoped((tx) => resolveDepartmentService(tx, v.restaurant, AT));
    expect(service).toMatchObject({ open: true });
    expect(service.lastOrders).toBeUndefined();
  });

  it("names direct menu inclusions without treating nested inclusions as direct", async () => {
    const v = await serviceVenue();
    await scoped(async (tx) => {
      const lunch = await requireMenuRoot(tx, v.menus.Lunch);
      const drinks = await requireMenuRoot(tx, v.menus.Drinks);
      const coffee = await requireMenuRoot(tx, v.menus.Coffee);
      await addMember(tx, lunch, { kind: "section", sectionId: drinks });
      await addMember(tx, drinks, { kind: "section", sectionId: coffee });
    });
    await db.update(menus).set({ active: false }).where(eq(menus.id, v.menus.Dinner));
    const model = await scoped((tx) => readOpeningHoursModel(tx, AT));
    expect(model.menus.find((menu) => menu.id === v.menus.Lunch)).toEqual({
      id: v.menus.Lunch,
      name: "Lunch",
      active: true,
      includes: ["Drinks"],
    });
    expect(model.menus.find((menu) => menu.id === v.menus.Drinks)?.includes).toEqual(["Coffee"]);
    expect(model.menus.find((menu) => menu.id === v.menus.Dinner)).toEqual({
      id: v.menus.Dinner,
      name: "Dinner",
      active: false,
      includes: [],
    });
  });

  it.each([
    ["13:59", true],
    ["14:00", false],
    ["11:59", false],
  ] as const)("at %s Lunch's menus are orderable: %s", async (time, select) => {
    const v = await serviceVenue();
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((day) => (day === 5 ? [slot(v.lunch, "12:00", "14:00")] : [])),
        AT,
        1,
      ),
    );
    const service = await read(v, FRIDAY, time);
    const menuRows = [v.menus.Lunch, v.menus.Drinks, v.menus.Coffee];
    expect(service.orderableMenuIds).toEqual(select ? menuRows : []);
    expect(service.open).toBe(time >= "12:00" && time < "14:00");
  });

  it("keeps a period's menus orderable through a repeated wall minute until its end", async () => {
    const v = await serviceVenue();
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf((day) => (day === 6 ? [slot(v.night, "21:00", "03:00")] : [])),
        AT,
        1,
      ),
    );
    const repeated = localTimeOccurrences("2026-10-25", "02:20", ZONE);
    expect(repeated).toHaveLength(2);
    for (const instant of repeated) {
      expect(
        await scoped((tx) => resolveDepartmentService(tx, v.restaurant, instant)),
      ).toMatchObject({ orderableMenuIds: [v.menus.Dinner] });
      const service = await scoped((tx) => resolveDepartmentService(tx, v.restaurant, instant));
      expect(service.endedMenus.map((entry) => entry.menuId)).not.toContain(v.menus.Dinner);
    }
    expect(await read(v, "2026-10-25", "03:00")).toMatchObject({ orderableMenuIds: [] });
    expect((await read(v, "2026-10-25", "03:00")).endedMenus).toEqual([endedNight(v)]);
  });

  it("unions a shared staff menu without reviving its ended selling root", async () => {
    const v = await serviceVenue();
    expect(await read(v, FRIDAY, "14:00")).toMatchObject({
      orderableMenuIds: [v.menus.Coffee],
    });
  });

  it("names each ended menu's period, the one that ended last when two share a menu", async () => {
    const v = await serviceVenue();
    expect((await read(v, FRIDAY, "20:00")).endedMenus).toEqual([
      ...endedLunch(v),
      endedAfternoon(v),
    ]);
  });

  it("orders the current customer and staff menus and switches at the exact boundary", async () => {
    const v = await serviceVenue();
    expect(await read(v, FRIDAY, "13:59")).toEqual({
      keepOpen: {
        periodId: v.lunch,
        periodName: "Lunch",
        endsAt: "14:00",
        running: true,
      },
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: true,
      periodId: v.lunch,
      periodName: "Lunch",
      periodOccurrenceKey: expect.any(String),
      nextPeriod: { name: "Afternoon", startsAt: "14:00", endsAt: "19:00" },
      customerMenuId: v.menus.Lunch,
      orderableMenuIds: [v.menus.Lunch, v.menus.Drinks, v.menus.Coffee],
      endedMenus: [],
    });
    expect(await read(v, FRIDAY, "14:00")).toEqual({
      keepOpen: {
        periodId: v.afternoon,
        periodName: "Afternoon",
        endsAt: "19:00",
        running: true,
      },
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: true,
      periodId: v.afternoon,
      periodName: "Afternoon",
      periodOccurrenceKey: expect.any(String),
      nextPeriod: { name: "Night", startsAt: "21:00", endsAt: "03:00" },
      customerMenuId: v.menus.Coffee,
      orderableMenuIds: [v.menus.Coffee],
      endedMenus: [...endedLunch(v)],
    });
  });

  it("uses Friday's overnight period on Saturday morning until its exclusive end", async () => {
    const v = await serviceVenue();
    expect(await read(v, SATURDAY, "02:30")).toEqual({
      keepOpen: {
        periodId: v.night,
        periodName: "Night",
        endsAt: "03:00",
        running: true,
      },
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: true,
      periodId: v.night,
      periodName: "Night",
      periodOccurrenceKey: expect.any(String),
      nextPeriod: null,
      customerMenuId: v.menus.Dinner,
      orderableMenuIds: [v.menus.Dinner],
      endedMenus: [...endedLunch(v), endedAfternoon(v)],
    });
    expect(await read(v, SATURDAY, "03:00")).toEqual({
      keepOpen: {
        periodId: v.night,
        periodName: "Night",
        endsAt: "03:00",
        running: false,
      },
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: false,
      periodId: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: null,
      customerMenuId: null,
      orderableMenuIds: [],
      endedMenus: [...endedLunch(v), endedAfternoon(v), endedNight(v)],
    });
    expect(await read(v, SATURDAY, "06:10")).toEqual({
      keepOpen: null,
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: false,
      periodId: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: null,
      customerMenuId: null,
      orderableMenuIds: [],
      endedMenus: [],
    });
  });

  it("closes in a gap and lists only the menus that ended in the current business day", async () => {
    const v = await serviceVenue();
    expect(await read(v, FRIDAY, "20:00")).toEqual({
      keepOpen: {
        periodId: v.afternoon,
        periodName: "Afternoon",
        endsAt: "19:00",
        running: false,
      },
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: false,
      periodId: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: { name: "Night", startsAt: "21:00", endsAt: "03:00" },
      customerMenuId: null,
      orderableMenuIds: [],
      endedMenus: [...endedLunch(v), endedAfternoon(v)],
    });
    expect(await read(v, "2026-10-18", "06:10")).toEqual({
      keepOpen: null,
      departmentId: v.restaurant,
      lastOrders: expect.any(Object),
      open: false,
      periodId: null,
      periodName: null,
      periodOccurrenceKey: null,
      nextPeriod: null,
      customerMenuId: null,
      orderableMenuIds: [],
      endedMenus: [],
    });
  });

  it("replaces the business day's week with special-date ranges, including its next morning", async () => {
    const v = await serviceVenue();
    await saveDay(v, FRIDAY, {
      paint: [
        { periodId: null, startsAt: "06:00", endsAt: "13:00" },
        slot(v.lunch, "13:00", "03:00"),
      ],
    });
    expect(await read(v, FRIDAY, "12:30")).toMatchObject({
      open: false,
      orderableMenuIds: [],
      endedMenus: [],
    });
    expect(await read(v, FRIDAY, "15:00")).toMatchObject({
      open: true,
      periodId: v.lunch,
      orderableMenuIds: [v.menus.Lunch, v.menus.Drinks, v.menus.Coffee],
    });
    expect(await read(v, SATURDAY, "02:30")).toMatchObject({ open: true, periodId: v.lunch });
    expect((await read(v, SATURDAY, "06:10")).endedMenus).toEqual([]);
  });

  it("distinguishes an empty special-date row from following the normal week", async () => {
    const v = await serviceVenue();
    const date = await saveDay(v, FRIDAY);
    expect(await read(v, FRIDAY, "13:00")).toMatchObject({ open: true, periodId: v.lunch });
    await saveDay(v, FRIDAY, {
      id: date.id,
      paint: [{ periodId: null, startsAt: "06:00", endsAt: "06:00" }],
    });
    expect(await read(v, FRIDAY, "13:00")).toMatchObject({
      open: false,
      orderableMenuIds: [],
      endedMenus: [],
    });
    await saveDay(v, FRIDAY, { id: date.id });
    expect(await read(v, FRIDAY, "13:00")).toMatchObject({ open: true, periodId: v.lunch });
  });

  it("a whole-venue closure overrides both special-date ranges and the week", async () => {
    const v = await serviceVenue();
    const date = await saveDay(v, FRIDAY, {
      closedAllDay: true,
      paint: [
        { periodId: null, startsAt: "06:00", endsAt: "12:00" },
        slot(v.lunch, "12:00", "16:00"),
        { periodId: null, startsAt: "16:00", endsAt: "06:00" },
      ],
    });
    expect(await read(v, FRIDAY, "13:00")).toMatchObject({
      open: false,
      orderableMenuIds: [],
      endedMenus: [],
    });
    await saveDay(v, FRIDAY, { id: date.id, closedAllDay: true });
    expect(await read(v, FRIDAY, "13:00")).toMatchObject({ open: false, orderableMenuIds: [] });
    expect((await read(v, SATURDAY, "06:10")).endedMenus).toEqual([]);
  });

  it("fails open with each distinct period menu when the clock cannot be read", async () => {
    const v = await serviceVenue();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"not/a-zone"}) where module = 'business_day'`,
    );
    const service = await scoped((tx) => resolveDepartmentService(tx, v.restaurant, AT));
    expect(service).toMatchObject({
      departmentId: v.restaurant,
      open: true,
      periodId: null,
      periodName: null,
      periodOccurrenceKey: null,
      customerMenuId: null,
      endedMenus: [],
      nextPeriod: null,
    });
    expect(new Set(service.orderableMenuIds)).toEqual(
      new Set([v.menus.Lunch, v.menus.Drinks, v.menus.Coffee, v.menus.Dinner]),
    );
    expect(service.orderableMenuIds).toHaveLength(4);
  });

  it("reports an empty department closed", async () => {
    const v = await serviceVenue();
    expect(await scoped((tx) => resolveDepartmentService(tx, v.deli, AT))).toEqual({
      keepOpen: null,
      nextPeriod: null,
      departmentId: v.deli,
      lastOrders: expect.any(Object),
      open: false,
      periodId: null,
      periodName: null,
      periodOccurrenceKey: null,
      customerMenuId: null,
      orderableMenuIds: [],
      endedMenus: [],
    });
  });
});

describe("the routing that names a period", () => {
  it("deleting a period takes only its routing lines", async () => {
    const v = await timed();
    const { periods } = v;
    const [kitchen] = await db
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(sql`true`);
    const [cocktails] = await db
      .insert(categories)
      .values({ name: "Cocktails" })
      .returning({ id: categories.id });
    const mojito = await scoped((tx) =>
      createProduct(tx, {
        categoryId: cocktails!.id,
        name: "Mojito",
        pricingUnit: "each",
        unitPrice: "9.00",
      }),
    );
    const cell = async (values: Partial<typeof routingCells.$inferInsert>) =>
      (
        await db
          .insert(routingCells)
          .values({ stationId: kitchen!.id, ...values })
          .returning({ id: routingCells.id })
      )[0]!.id;
    const line = (cellId: string, periodId: string, noPreparation = false) =>
      db
        .insert(routingCellPeriods)
        .values({ cellId, periodId, stationId: noPreparation ? null : kitchen!.id, noPreparation });
    const cocktailsEverywhere = await cell({ categoryId: cocktails!.id });
    await line(cocktailsEverywhere, periods.supper);
    await line(cocktailsEverywhere, periods.noon, true);
    await line(await cell({ productId: mojito!.id, zoneId: v.terrace }), periods.supper, true);
    await line(await cell({ categoryId: cocktails!.id, zoneId: v.diningRoom }), periods.supper);
    await line(await cell({ zoneId: v.diningRoom }), periods.supper);
    await line(await cell({ noCategory: true }), periods.mornings);
    await cell({ categoryId: cocktails!.id, zoneId: v.bar });

    await scoped(async (tx) => {
      await replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => [slot(periods.noon, "12:00", "16:00")]),
        AT,
        1,
      );
      await deletePeriod(tx, periods.supper, null, AT, 1);
    });
    expect(
      await db
        .select({ periodId: routingCellPeriods.periodId })
        .from(routingCellPeriods)
        .where(eq(routingCellPeriods.cellId, cocktailsEverywhere)),
    ).toEqual([{ periodId: periods.noon }]);
    expect(await db.select().from(routingCells)).toHaveLength(6);
    expect(
      await db.select({ periodId: routingCellPeriods.periodId }).from(routingCellPeriods),
    ).toEqual(expect.arrayContaining([{ periodId: periods.noon }, { periodId: periods.mornings }]));
    expect(await db.select().from(routingCellPeriods)).toHaveLength(2);
  });
});

describe("a service period occurrence", () => {
  async function occurrenceVenue() {
    const v = await venue({ timetable: false });
    await seedBusinessDay(db, { dayCutover: "06:00:00" });
    const period = await scoped((tx) =>
      saveMenuPeriod(tx, v.restaurant, {
        name: "Same name",
        menuId: v.menus.Lunch,
        staffMenuIds: [],
      }),
    );
    await scoped((tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        weekOf(() => [
          slot(period.id, "12:00", "14:00"),
          slot(period.id, "18:00", "20:00"),
          slot(period.id, "22:00", "02:00"),
        ]),
        AT,
        1,
      ),
    );
    return { ...v, periodId: period.id };
  }

  it("distinguishes repeated days and runs and shares the authoritative key across zone offers and polls", async () => {
    const v = await occurrenceVenue();
    const key = (date: string, time: string) =>
      scoped((tx) => resolveDepartmentService(tx, v.restaurant, madrid(date, time)));
    const lunch = await key(MONDAY, "13:00");
    expect(lunch.periodOccurrenceKey).toBe(
      JSON.stringify([v.restaurant, MONDAY, v.periodId, "12:00"]),
    );
    expect((await key(MONDAY, "13:30")).periodOccurrenceKey).toBe(lunch.periodOccurrenceKey);
    expect((await key(MONDAY, "18:30")).periodOccurrenceKey).toBe(
      JSON.stringify([v.restaurant, MONDAY, v.periodId, "18:00"]),
    );
    expect((await key(TUESDAY, "13:00")).periodOccurrenceKey).toBe(
      JSON.stringify([v.restaurant, TUESDAY, v.periodId, "12:00"]),
    );
    expect((await key(TUESDAY, "01:00")).periodOccurrenceKey).toBe(
      JSON.stringify([v.restaurant, MONDAY, v.periodId, "22:00"]),
    );
    for (const zoneId of [v.diningRoom, v.bar]) {
      const offers = await scoped((tx) =>
        listZoneOffers(tx, zoneId, { at: madrid(MONDAY, "13:00") }),
      );
      const poll = await scoped((tx) => menuState(tx, zoneId, madrid(MONDAY, "13:00")));
      expect(offers.service.periodOccurrenceKey).toBe(lunch.periodOccurrenceKey);
      expect(poll.service.periodOccurrenceKey).toBe(lunch.periodOccurrenceKey);
      expect(offers.defaultMenuId).toBe(v.menus.Lunch);
      expect(offers.menus.find((menu) => menu.id === v.menus.Lunch)).toMatchObject({
        isDefault: true,
        orderable: true,
        endedPeriodName: null,
      });
    }
    expect((await key(MONDAY, "16:00")).periodOccurrenceKey).toBeNull();
  });

  it("uses the actual special-day range and returns null without a readable clock or running period", async () => {
    const v = await occurrenceVenue();
    await saveDay(v, CHRISTMAS, { paint: [slot(v.periodId, "11:00", "16:00")] });
    expect(
      (await scoped((tx) => resolveDepartmentService(tx, v.restaurant, madrid(CHRISTMAS, "13:00"))))
        .periodOccurrenceKey,
    ).toBe(JSON.stringify([v.restaurant, CHRISTMAS, v.periodId, "11:00"]));
    expect(
      (await scoped((tx) => resolveDepartmentService(tx, v.deli, madrid(CHRISTMAS, "13:00"))))
        .periodOccurrenceKey,
    ).toBeNull();
    expect(
      (await scoped((tx) => menuState(tx, randomUUID(), madrid(CHRISTMAS, "13:00")))).service
        .periodOccurrenceKey,
    ).toBeNull();
    await db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"not/a-zone"}) where module = 'business_day'`,
    );
    const service = await scoped((tx) => resolveDepartmentService(tx, v.restaurant, AT));
    expect(service.periodOccurrenceKey).toBeNull();
    expect(service.open).toBe(true);
    expect(service.orderableMenuIds).toEqual([v.menus.Lunch]);
  });

  it("leaves pricing-only offers without an occurrence or a venue clock read", async () => {
    const v = await occurrenceVenue();
    const read = (withDefault: boolean) =>
      scoped(async (tx) => {
        const session = (
          tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
        ).session;
        const prepared = vi.spyOn(session, "prepareQuery");
        try {
          const offers = await listZoneOffers(tx, v.diningRoom, {
            at: madrid(MONDAY, "13:00"),
            ...(withDefault ? {} : { withDefault: false as const }),
          });
          const clockReads = prepared.mock.calls.filter(([query]) =>
            /from "settings"/.test((query as unknown as { sql: string }).sql),
          ).length;
          return { offers, clockReads };
        } finally {
          prepared.mockRestore();
        }
      });
    expect((await read(true)).clockReads).toBeGreaterThan(0);
    const pricing = await read(false);
    expect(pricing.clockReads).toBe(0);
    expect(pricing.offers.service.periodOccurrenceKey).toBeNull();
    expect(pricing.offers.defaultMenuId).toBeNull();
    expect(pricing.offers.menus.find((menu) => menu.id === v.menus.Lunch)).toMatchObject({
      orderable: true,
      endedPeriodName: null,
    });
  });
});

describe("placeOpenPeriod", () => {
  it("names the period in the venue's staff language when no language is passed", async () => {
    await seedTaxpayer(db);
    const v = await venue({ timetable: false });
    await scoped((tx) => placeOpenPeriod(tx, v.restaurant, v.menus.Lunch));
    expect(
      await db
        .select({ name: menuPeriods.name })
        .from(menuPeriods)
        .where(eq(menuPeriods.departmentId, v.restaurant)),
    ).toEqual([{ name: STARTER_PERIOD_NAMES.Open.es }]);
  });
});

it("keeps an online-only menu out of the till and the table’s default", async () => {
  const v = await timed();
  await scoped(async (tx) => {
    await updateMenuPeriod(tx, v.periods.mornings, { onlineMenu: { menuId: v.menus.Lunch } });
    const offers = await listZoneOffers(tx, v.diningRoom, { at: madrid(MONDAY, "10:00") });
    expect(offers.defaultMenuId).toBe(v.menus.Breakfast);
    expect(offers.menus.filter((menu) => menu.orderable).map((menu) => menu.id)).toEqual([
      v.menus.Breakfast,
    ]);
  });
});

it("keeps a fixed online menu across customer edits and distinguishes off from inheritance", async () => {
  const v = await venue();
  const { mornings } = v.periods!;
  const { Breakfast, Lunch } = v.menus;
  await scoped(async (tx) => {
    const read = async () =>
      (await readOpeningHoursModel(tx, AT)).departments
        .find((d) => d.id === v.restaurant)!
        .periods.find((p) => p.id === mornings)!;
    await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: Breakfast } });
    await updateMenuPeriod(tx, mornings, { menuId: Lunch });
    expect(await read()).toMatchObject({ menuId: Lunch, onlineMenu: { menuId: Breakfast } });
    await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: null } });
    expect((await read()).onlineMenu).toEqual({ menuId: null });
    await updateMenuPeriod(tx, mornings, { onlineMenu: null });
    expect((await read()).onlineMenu).toBeUndefined();
    expect(
      await tx
        .select({ onlineMenu: menuPeriods.onlineMenu })
        .from(menuPeriods)
        .where(eq(menuPeriods.id, mornings)),
    ).toEqual([{ onlineMenu: null }]);
    await expect(
      updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: randomUUID() } }),
    ).rejects.toMatchObject({ code: "menu.not_found" });
  });
});

it("uses only the online menu for collection offers and last orders", async () => {
  const v = await timed();
  const { Breakfast, Lunch, Dinner } = v.menus;
  const { mornings } = v.periods;
  await scoped(async (tx) => {
    const read = () => collectionOffers(tx, v.diningRoom, madrid(MONDAY, "10:00"));
    await updateMenuPeriod(tx, mornings, { staffMenuIds: [Dinner] });
    expect((await read()).offers.menus.map((m) => m.id)).toEqual([Breakfast]);
    const offsets = [{ kind: "no_preparation" as const, minutes: 25 }];
    await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: Lunch }, lastOrders: offsets });
    const { service, offers } = await read();
    expect(offers.defaultMenuId).toBe(Lunch);
    expect(offers.menus.map((m) => m.id)).toEqual([Lunch]);
    expect(service.orderableMenuIds).toEqual([Lunch]);
    expect(service.lastOrders?.runs.find((run) => run.periodId === mornings)).toMatchObject({
      menuIds: [Lunch],
      offsets,
    });
    await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: null } });
    const off = await read();
    expect(off.offers.menus).toEqual([]);
    expect(off.service.orderableMenuIds).toEqual([]);
    expect(off.service.lastOrders?.runs.some((run) => run.periodId === mornings)).toBe(false);
  });
});

it("lists published collection periods for the whole day before opening", async () => {
  const v = await timed({ unpublished: ["Nightcaps"] });
  const { mornings, noon, supper } = v.periods;
  const { Dinner, Lunch, Nightcaps } = v.menus;
  await scoped(async (tx) => {
    await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId: Dinner }, staffMenuIds: [Lunch] });
    await updateMenuPeriod(tx, supper, { onlineMenu: { menuId: null } });
    const read = (at = "08:00") => collectionDay(tx, v.diningRoom, madrid(MONDAY, at));
    const day = await read();
    expect(day.periods).toEqual([
      { periodId: mornings, startsAt: "09:00", endsAt: "12:00", menuId: Dinner },
      { periodId: noon, startsAt: "12:00", endsAt: "16:00", menuId: Lunch },
    ]);
    expect(day.menus.map((menu) => menu.menuId)).toEqual([Dinner, Lunch]);
    for (const menuId of [Nightcaps, null]) {
      await updateMenuPeriod(tx, mornings, { onlineMenu: { menuId } });
      const { service, closed, periods } = await read("11:40");
      expect(periods).toEqual([day.periods[1]]);
      const times = collectionTimes(service!, {
        settings: { preparationMinutes: 20, intervalMinutes: 15, limit: 1 },
        closed,
        counts: new Map(),
        routes: new Map(),
      });
      expect(times[0]).toMatchObject({
        now: false,
        wantedAt: madrid(MONDAY, "12:00").toISOString(),
      });
    }
  });
});

it("shows only the counter's open hours under the period name in collection settings", async () => {
  const v = await timed();
  await scoped(async (tx) => {
    await saveCollectionSettings(tx, {
      doc: { ...(await collectionChoice(tx)).doc, enabled: true, zoneId: v.counter },
      expectedRevision: 0,
      personId: "person-1",
    });
    await replaceZoneClosedWeek(
      tx,
      v.counter,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges:
          weekday === 1
            ? [{ startsAt: "12:00", endsAt: "15:00" }]
            : [{ startsAt: "13:00", endsAt: "13:30" }],
      })),
      1,
      AT,
    );
    const hours = async (date: string) =>
      (await readCollectionManagement(tx, madrid(date, "08:00"), v.deli)).periods;
    expect.soft(await hours(MONDAY)).toEqual([]);
    expect.soft(await hours("2026-10-13")).toEqual([
      { period: "Deli noon", menu: "Deli takeaway", startsAt: "12:00", endsAt: "13:00" },
      { period: "Deli noon", menu: "Deli takeaway", startsAt: "13:30", endsAt: "15:00" },
    ]);
    await replaceMenuWeek(
      tx,
      v.deli,
      weekOf(() => []),
      AT,
      1,
    );
    expect(await hours("2026-10-13")).toEqual([]);
  });
});

it("reports the counter's closed times alongside its collection hours", async () => {
  const v = await timed();
  await scoped(async (tx) => {
    const closed = [{ startsAt: "13:00", endsAt: "13:30" }];
    await replaceZoneClosedWeek(
      tx,
      v.counter,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: weekday === 1 ? closed : [],
      })),
      1,
      AT,
    );
    const day = await collectionDay(tx, v.counter, madrid(MONDAY, "08:00"));
    expect(day.businessDay).toBe(MONDAY);
    expect(day.closed).toEqual(closed);
    expect(day.periods).toEqual([
      {
        periodId: v.periods.deliMidday,
        startsAt: "12:00",
        endsAt: "15:00",
        menuId: v.menus["Deli takeaway"],
      },
    ]);
  });
});

it("reports the first sale instant and venue zone until the queued release takes effect", async () => {
  const v = await venue({ unpublished: ["Dinner", "Lunch"] });
  await scoped(async (tx) => {
    const id = v.menus.Dinner;
    const { document } = await buildMenuDocument(tx, id);
    const start = madrid("2027-06-01", "00:30");
    await queueMenuPublication(tx, id, menuDocumentHash(document), start, "person-1", { at: AT });
    const before = await readOpeningHoursModel(tx, AT);
    expect(before.menus.find((m) => m.id === id)).toMatchObject({
      firstSale: { at: start.toISOString(), timeZone: ZONE },
    });
    expect(before.menus.find((m) => m.id === v.menus.Lunch)).toMatchObject({ firstSale: null });
    const due = await readOpeningHoursModel(tx, start);
    expect(due.menus.find((m) => m.id === id)).not.toHaveProperty("firstSale");
    await tx.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"unreadable"}) where module = 'business_day'`,
    );
    const unreadable = await readOpeningHoursModel(tx, AT);
    expect(unreadable.clockReadable).toBe(false);
    expect(unreadable.menus.find((m) => m.id === id)).not.toHaveProperty("firstSale");
  });
});
