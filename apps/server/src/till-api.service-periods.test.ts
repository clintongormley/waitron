import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { sql } from "drizzle-orm";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";
import { observedOrderWriteBody } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  invoiceSeries,
  kitchenCourses,
  products,
  parties,
  printJobs,
  sales,
  ticketItems,
  workingOrderLines,
  workingOrders,
  withTransaction,
  devices,
  floorZones,
  readVenueClock,
  type Transaction,
  nextInvoiceNumberOf,
} from "@waitron/db";
import { loginWithPin, persons, registerModulePermissions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { computeDailyClose } from "@waitron/reporting";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedActivityActor } from "@waitron/db/testing/seed.js";
import {
  setProductVariants,
  addMember,
  addProducts,
  addProductToMenu,
  requireMenuRoot,
  createMenu,
  createCategory,
  createProduct,
  createExtraList,
  writeProductModifiers,
  deactivateMenu,
} from "@waitron/menu";
import {
  setZoneSalePolicyOverride,
  closeStationForToday,
  configureZone,
  createServiceZone,
  departments,
  menuPeriods,
  replaceMenuWeek,
  replaceZoneClosedWeek,
  routingCellPeriods,
  routingCells,
  saveMenuPeriod,
  saveSpecialDay,
  setRoutingCell,
  stationServiceTimes,
  updateDepartment,
  updateMenuPeriod,
  VENUE_SERVICE_PERMISSIONS,
  type MenuSlot,
} from "@waitron/venue-service";
import { verifactuRecords } from "@waitron/fiscal-verifactu";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { createPrinter } from "@waitron/printing";
import { createStation } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { lateUnsentDishes } from "./working-order-late-send.js";
import { routingOnce, unsentDishLines } from "./working-order-kitchen-fire.js";
import { attachPrinterToStation } from "./station-printers.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { KITCHEN_LATE_SEND_WORDS } from "./i18n/kitchen-late-send.js";
import { createTable } from "./testing/live-table.js";
import { SESSION_COOKIE } from "./till-session.js";

import { publishWorkingMenu } from "./testing/publish-menu.js";
import {
  createBareDepartment,
  provisionSignedInTill,
  sendAsTill as rawSendAsTill,
  SIGNED_IN_TILL_LOCALE,
  type SignedInTill,
} from "./testing/signed-in-till.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";
import type { TradingContext } from "./trading-context.js";

registerModulePermissions(VENUE_SERVICE_PERMISSIONS);

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

/** Monday 5 October 2026 in Madrid, which is on UTC+2 that day. */
const MONDAY_10_00 = new Date("2026-10-05T08:00:00Z");
const MONDAY_12_30 = new Date("2026-10-05T10:30:00Z");
const MONDAY_13_00 = new Date("2026-10-05T11:00:00Z");

afterEach(() => {
  vi.useRealTimers();
});

const at = (instant: Date) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
};

let nifCounter = 0;
const nextNif = () => nifWithControlLetter(71_000_000 + ++nifCounter);

const MENUS = [
  "Breakfast menu",
  "Midday menu",
  "Drinks menu",
  "Coffee menu",
  "Deli takeaway",
] as const;
type MenuName = (typeof MENUS)[number];

interface Venue {
  cfg: TradingContext;
  app: Hono;
  cookie: string;
  personId: string;
  restaurant: string;
  deli: string;
  barZone: string;
  diningZone: string;
  terraceZone: string;
  deliCounterZone: string;
  menus: Record<MenuName, string>;
  versions: Record<MenuName, string>;
  toast: { breakfast: string; midday: string };
  sandwich: string;
}

const slot = (periodId: string, startsAt: string, endsAt: string): MenuSlot => ({
  periodId,
  startsAt,
  endsAt,
});

async function setupVenue(options: {
  timetable: boolean;
  simulatorCard?: boolean;
}): Promise<Venue> {
  return provisionSignedInTill(suite.db, {
    taxId: nextNif(),
    dayCutover: "05:00",
    simulatorCard: options.simulatorCard,
    seed: async (tx) => {
      const restaurant = await createBareDepartment(tx, "Restaurant", MONDAY_10_00);
      const deli = await createBareDepartment(tx, "Deli", MONDAY_10_00);
      const zone = async (name: string, departmentId: string) =>
        (await createServiceZone(tx, { name, departmentId, orderStart: "counter" })).id;
      const barZone = await zone("Bar", restaurant);
      const diningZone = await zone("Dining room", restaurant);
      const terraceZone = await zone("Terrace", restaurant);
      const deliCounterZone = await zone("Deli counter", deli);
      const menus = {} as Record<MenuName, string>;
      for (const name of MENUS) menus[name] = (await createMenu(tx, { name })).id;
      const product = (name: string, unitPrice: string) =>
        createProduct(tx, {
          categoryId: null,
          name,
          pricingUnit: "each",
          unitPrice,
        });
      const toast = await product("Toast", "3.00");
      const offer = async (menu: MenuName, productId: string, grossPrice?: string) =>
        (await addProductToMenu(tx, { menuId: menus[menu], productId, grossPrice })).id;
      const toastOffers = {
        breakfast: await offer("Breakfast menu", toast.id, "2.50"),
        midday: await offer("Midday menu", toast.id, "4.00"),
      };
      await offer("Coffee menu", (await product("Flat white", "1.60")).id);
      await offer("Drinks menu", (await product("Water", "2.00")).id);
      const sandwich = await offer("Deli takeaway", (await product("Sandwich", "6.50")).id);
      const versions = {} as Record<MenuName, string>;
      for (const name of MENUS) versions[name] = await publishWorkingMenu(tx, menus[name]);
      await offerMenuThroughZone(tx, deliCounterZone, menus["Deli takeaway"], {
        makeDefault: true,
      });
      if (options.timetable) {
        const period = async (name: string, menu: MenuName) =>
          (
            await saveMenuPeriod(tx, restaurant, {
              name,
              menuId: menus[menu],
              staffMenuIds: [menus["Drinks menu"], menus["Coffee menu"]],
            })
          ).id;
        const morningPeriodId = await period("Mornings", "Breakfast menu");
        const middayPeriodId = await period("Middays", "Midday menu");
        await replaceMenuWeek(
          tx,
          restaurant,
          [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
            weekday,
            slots: [
              slot(morningPeriodId, "09:00", "12:00"),
              slot(middayPeriodId, "12:00", "16:00"),
            ],
          })),
          MONDAY_10_00,
          1,
        );
      } else {
        await offerMenuThroughZone(tx, barZone, menus["Drinks menu"], { makeDefault: true });
        for (const menu of [menus["Breakfast menu"], menus["Midday menu"], menus["Coffee menu"]])
          await offerMenuThroughZone(tx, barZone, menu);
      }
      return {
        departmentId: restaurant,
        startingZoneId: barZone,
        restaurant,
        deli,
        barZone,
        diningZone,
        terraceZone,
        deliCounterZone,
        menus,
        versions,
        toast: toastOffers,
        sandwich,
      };
    },
  });
}

const park = (v: SignedInTill, zoneId: string, menuItemId: string, menuVersionId?: string) => {
  const id = randomUUID();
  return sendAsTill(v, "POST", "/api/working-orders", {
    dining: "eat_in",
    id,
    zoneId,
    lines: [
      { menuItemId, quantity: "1", ...(menuVersionId === undefined ? {} : { menuVersionId }) },
    ],
  }).then((answer) => ({ ...answer, id }));
};

const linesOf = (tx: Transaction, workingOrderId: string) =>
  tx
    .select({
      id: workingOrderLines.id,
      unitPriceGross: workingOrderLines.unitPriceGross,
      menuName: workingOrderLines.menuName,
      menuVersionId: workingOrderLines.menuVersionId,
      departmentId: workingOrderLines.offerDepartmentId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, workingOrderId))
    .orderBy(workingOrderLines.lineNo);

async function replacePeriodMembership(
  tx: Transaction,
  departmentId: string,
  menuIds: readonly string[],
) {
  const periods = await tx
    .select({ id: menuPeriods.id, menuId: menuPeriods.menuId })
    .from(menuPeriods)
    .where(eq(menuPeriods.departmentId, departmentId));
  for (const period of periods)
    await updateMenuPeriod(tx, period.id, {
      staffMenuIds: menuIds.filter((id) => id !== period.menuId),
    });
}

describe("the week a venue made by setup starts with", () => {
  it.each([
    ["Tuesday into Wednesday", "2026-10-06", "2026-10-07"],
    ["Sunday into Monday", "2026-10-11", "2026-10-12"],
  ])("sells from 10:00 until midnight, %s", async (_night, day, next) => {
    const v = await provisionSignedInTill(suite.db, {
      taxId: nextNif(),
      dayCutover: "04:00",
      seed: async (tx) => {
        const [zone] = await tx
          .select({ id: floorZones.id, departmentId: floorZones.departmentId })
          .from(floorZones)
          .where(eq(floorZones.isCounterDefault, true));
        const [period] = await tx
          .select({ menuId: menuPeriods.menuId })
          .from(menuPeriods)
          .where(eq(menuPeriods.departmentId, zone!.departmentId));
        const { menuId } = period!;
        const { id: productId } = await createProduct(tx, {
          categoryId: null,
          name: "Toast",
          pricingUnit: "each",
          unitPrice: "3.00",
        });
        const { id: menuItemId } = await addProductToMenu(tx, { menuId, productId });
        const versionId = await publishWorkingMenu(tx, menuId);
        const { departmentId } = zone!;
        return { departmentId, startingZoneId: zone!.id, menuId, versionId, menuItemId };
      },
    });
    const madrid = (date: string, time: string) => new Date(`${date}T${time}+02:00`);
    const order = () => park(v, v.startingZoneId, v.menuItemId, v.versionId);
    const readState = async () =>
      (await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.startingZoneId}`)).body;
    const soldOn = async (businessDay: string) =>
      (
        await withTransaction(suite.db, async (tx) =>
          computeDailyClose(tx, {
            nodeIds: [v.cfg.nodeId],
            ...(await readVenueClock(tx)),
            businessDay,
          }),
        )
      ).vat.grossTotal;

    at(madrid(day, "09:59:59"));
    expect(await readState()).toMatchObject({ service: { open: false, periodName: null } });
    expect(await order()).toMatchObject({
      status: 400,
      body: { error: { code: "menu_period.not_running" } },
    });

    let paidAtTheTable = "";
    for (const time of ["10:00:00", "23:59:59"]) {
      at(madrid(day, time));
      expect(await readState(), time).toMatchObject({
        defaultMenuId: v.menuId,
        service: { open: true, zoneOpen: true, periodName: "Abierto" },
        menus: [{ menuId: v.menuId, orderable: true, endedPeriodName: null }],
      });
      const held = await order();
      expect(held.status, time).toBe(200);
      paidAtTheTable = held.id;
      if (time === "10:00:00")
        expect((await payHeldCash(v, held.id, "3.00")).body).toMatchObject({
          invoice: { total: "3.00" },
        });
    }

    at(madrid(next, "00:00:00"));
    expect(await readState()).toMatchObject({
      service: { open: false, periodName: null },
      menus: [{ menuId: v.menuId, orderable: false, endedPeriodName: "Abierto" }],
    });
    expect(await order()).toMatchObject({
      status: 409,
      body: { error: { code: "menu_period.ended" } },
    });
    // The order opened before midnight is still paid, and its sale belongs to the day that opened it.
    expect((await payHeldCash(v, paidAtTheTable, "3.00")).body).toMatchObject({
      invoice: { total: "3.00" },
    });
    expect([await soldOn(day), await soldOn(next)]).toEqual(["6.00", "0.00"]);

    at(madrid(next, "10:00:00"));
    expect((await payHeldCash(v, (await order()).id, "3.00")).body).toMatchObject({
      invoice: { total: "3.00" },
    });
    expect([await soldOn(day), await soldOn(next)]).toEqual(["6.00", "3.00"]);
  });
});

describe("ordering uses period membership while browsing follows the timetable", () => {
  it("serves a set-menu copy on the till and keeps its published course when the product's course changes", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_13_00);
    const { daily, soup, starters, mains, versionId } = await withTransaction(
      suite.db,
      async (tx) => {
        const [{ id: starters }, { id: mains }] = await tx
          .insert(kitchenCourses)
          .values([
            { name: "Starters", displayOrder: 0 },
            { name: "Mains", displayOrder: 1 },
          ])
          .returning({ id: kitchenCourses.id });
        const { id: soup } = await createProduct(tx, {
          categoryId: null,
          name: "Cup of soup",
          pricingUnit: "each",
          unitPrice: "7.00",
        });
        await tx.update(products).set({ courseId: mains }).where(eq(products.id, soup));
        const { id: daily } = await createMenu(tx, {
          kind: "set_menu",
          name: "Daily menu",
          setPrice: "14.00",
        });
        await addProducts(tx, await requireMenuRoot(tx, daily), [soup]);
        const fullMenu = v.menus["Midday menu"];
        await addMember(tx, await requireMenuRoot(tx, fullMenu), {
          kind: "set_menu",
          menuId: daily,
        });
        return { daily, soup, starters, mains, versionId: await publishWorkingMenu(tx, fullMenu) };
      },
    );
    const route = `/api/service-zones/${v.diningZone}/offers`;
    const before = await sendAsTill(v, "GET", route);
    expect(before.status).toBe(200);
    expect(before.body.setMenus).toMatchObject([
      {
        menuId: daily,
        versionIds: [versionId],
        orderable: true,
        offers: [{ productId: soup, available: true, courseId: mains, countsAsCourseId: mains }],
      },
    ]);

    await withTransaction(suite.db, (tx) =>
      tx.update(products).set({ courseId: starters }).where(eq(products.id, soup)),
    );
    const after = await sendAsTill(v, "GET", route);
    expect(after.status).toBe(200);
    expect(after.body.setMenus).toMatchObject([
      {
        menuId: daily,
        versionIds: [versionId],
        offers: [{ productId: soup, available: true, courseId: starters, countsAsCourseId: mains }],
      },
    ]);
    expect(after.body.liveFields).not.toBe(before.body.liveFields);
  });

  it("keeps a stored Breakfast menu line at its published price after its period has ended", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_10_00);
    const parked = await park(v, v.diningZone, v.toast.breakfast, v.versions["Breakfast menu"]);
    expect(parked.status).toBe(200);
    at(MONDAY_13_00);
    const offers = await sendAsTill(v, "GET", `/api/service-zones/${v.diningZone}/offers`);
    expect(offers.body).toMatchObject({ defaultMenuId: v.menus["Midday menu"] });
    expect((await editMealLine(v, parked.id, { note: "No salt" })).status).toBe(200);
    const lines = await withTransaction(suite.db, (tx) => linesOf(tx, parked.id));
    expect(lines).toMatchObject([{ unitPriceGross: 250, menuName: "Breakfast menu" }]);
  });

  it("charges the counter main for shared dishes and the terrace price for a terrace-only dish", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_13_00);
    const menuId = v.menus["Breakfast menu"];
    const { periodId, extra } = await withTransaction(suite.db, async (tx) => {
      await configureZone(tx, {
        zoneId: v.barZone,
        departmentId: v.restaurant,
        orderStart: "counter",
      });
      const [period] = await tx
        .select()
        .from(menuPeriods)
        .where(eq(menuPeriods.menuId, v.menus["Midday menu"]));
      const product = await createProduct(tx, {
        categoryId: null,
        name: "Cake",
        pricingUnit: "each",
        unitPrice: "5.50",
      });
      const extra = await addProductToMenu(tx, { menuId, productId: product.id });
      await publishWorkingMenu(tx, menuId);
      await updateMenuPeriod(tx, period!.id, { zoneMenus: [{ zoneId: v.terraceZone, menuId }] });
      return { periodId: period!.id, extra };
    });
    for (const zoneId of [v.terraceZone, v.barZone]) {
      const stops = await sendAsTill(v, "GET", `/api/last-orders?zoneId=${zoneId}`);
      expect(stops.body).toMatchObject({
        dishes: expect.arrayContaining([
          expect.objectContaining({
            menuId,
            menuItemId: extra.id,
            stopsAt: "2026-10-05T14:00:00.000Z",
          }),
        ]),
      });
    }
    const check = async (item: string, menuName: string, unitPriceGross: number) => {
      const held = await park(v, v.barZone, item);
      expect(held.status).toBe(200);
      await withTransaction(suite.db, async (tx) => {
        await lateUnsentDishes(tx, held.id, await unsentDishLines(tx, held.id), "mark");
      });
      expect(await marksOf(held.id)).toMatchObject([{ latePeriodName: null }]);
      expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toMatchObject([
        { menuName, unitPriceGross },
      ]);
      return held.id;
    };
    await check(v.toast.breakfast, "Midday menu", 400);
    await check(extra.id, "Breakfast menu", 550);
    await withTransaction(suite.db, (tx) =>
      updateMenuPeriod(tx, periodId, {
        zoneMenus: [v.terraceZone, v.barZone].map((zoneId) => ({ zoneId, menuId })),
      }),
    );
    const id = await check(v.toast.midday, "Breakfast menu", 250);
    const saved = await withTransaction(suite.db, (tx) => linesOf(tx, id));
    const edit = await editMealLine(v, id, { menuItemId: v.toast.midday, note: "No butter" });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, id))).toEqual(saved);
  });

  it("parks a staff dish at the early Breakfast price only for this zone and service", async () => {
    const v = await setupVenue({ timetable: true });
    at(new Date("2026-10-05T08:40:00+02:00"));
    await withTransaction(suite.db, (tx) =>
      replacePeriodMembership(tx, v.restaurant, [
        v.menus["Breakfast menu"],
        v.menus["Midday menu"],
      ]),
    );
    const zoneId = v.barZone;
    const occurrenceKey = await closedServiceKey(v, zoneId);
    const save = async (closedOrder?: { zoneId: string; occurrenceKey: string }) => {
      const id = randomUUID();
      const result = await sendAsTill(v, "POST", "/api/working-orders", {
        dining: "eat_in",
        id,
        zoneId,
        closedOrder,
        lines: [{ menuItemId: v.toast.midday, quantity: "1" }],
      });
      return { ...result, lines: await withTransaction(suite.db, (tx) => linesOf(tx, id)) };
    };
    expect(await save({ zoneId, occurrenceKey })).toMatchObject({
      status: 200,
      lines: [{ menuName: "Breakfast menu", unitPriceGross: 250 }],
    });
    for (const choice of [
      undefined,
      { zoneId: randomUUID(), occurrenceKey },
      { zoneId, occurrenceKey: "stale" },
    ])
      expect(await save(choice)).toMatchObject({
        body: { error: { code: "menu_period.not_running" } },
        lines: [],
      });
    const menuId = v.menus["Midday menu"];
    const [period] = await suite.db
      .select()
      .from(menuPeriods)
      .where(eq(menuPeriods.menuId, v.menus["Breakfast menu"]));
    await withTransaction(suite.db, (tx) =>
      updateMenuPeriod(tx, period!.id, { staffMenuIds: [], zoneMenus: [{ zoneId, menuId }] }),
    );
    const lines = [{ menuName: "Midday menu", unitPriceGross: 400 }];
    expect(await save({ zoneId, occurrenceKey })).toMatchObject({ status: 200, lines });
  });

  it("charges the current main price even for a direct staff menu item", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_13_00);
    await withTransaction(suite.db, (tx) =>
      replacePeriodMembership(tx, v.restaurant, [
        v.menus["Breakfast menu"],
        v.menus["Midday menu"],
      ]),
    );
    const wrong = await park(v, v.barZone, v.toast.breakfast, v.versions["Midday menu"]);
    expect(wrong.body).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "menuVersionId" } },
    });
    const menuId = v.menus["Midday menu"];
    const liveVersionId = await withTransaction(suite.db, (tx) => publishWorkingMenu(tx, menuId));
    const stale = await park(v, v.barZone, v.toast.breakfast, v.versions["Breakfast menu"]);
    expect(stale).toMatchObject({
      status: 409,
      body: {
        error: { code: "menu.version_changed", params: { menus: [{ menuId, liveVersionId }] } },
      },
    });
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, stale.id))).toEqual([]);
    const held = await park(v, v.barZone, v.toast.breakfast);
    expect(held.status).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toMatchObject([
      { menuName: "Midday menu", menuVersionId: liveVersionId, unitPriceGross: 400 },
    ]);
  });

  it("uses the main price only for sizes published on the main menu", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_13_00);
    const lines = await withTransaction(suite.db, async (tx) => {
      const { id: productId } = await createProduct(tx, {
        name: "Tea",
        categoryId: null,
        pricingUnit: "each",
        unitPrice: "1.00",
      });
      const main = v.menus["Midday menu"];
      const staff = v.menus["Coffee menu"];
      const cup = {
        name: "Cup",
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: "3.00",
        available: true,
      };
      await addProductToMenu(tx, { menuId: main, productId });
      const [shared] = await setProductVariants(tx, productId, [cup], SIGNED_IN_TILL_LOCALE);
      await publishWorkingMenu(tx, main);
      const { id: menuItemId } = await addProductToMenu(tx, { menuId: staff, productId });
      const sizes = await setProductVariants(
        tx,
        productId,
        [
          { ...cup, id: shared!.id, unitPrice: "2.00" },
          { ...cup, name: "Pot", unitPrice: "5.00" },
        ],
        SIGNED_IN_TILL_LOCALE,
      );
      const menuVersionId = await publishWorkingMenu(tx, staff);
      return sizes.map(({ id: variantId }) => ({
        menuItemId,
        ...(variantId === shared!.id ? {} : { menuVersionId }),
        variantId,
        quantity: "1",
      }));
    });
    const id = randomUUID();
    const held = await sendAsTill(v, "POST", "/api/working-orders", {
      id,
      dining: "eat_in",
      zoneId: v.barZone,
      lines,
    });
    expect(held.status).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, id))).toMatchObject([
      { menuName: "Midday menu", unitPriceGross: 300 },
      { menuName: "Coffee menu", unitPriceGross: 500 },
    ]);
  });

  it("sells another department's menu in its own zones once it is in the department's periods, and only then", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_13_00);
    await withTransaction(suite.db, (tx) =>
      replacePeriodMembership(tx, v.restaurant, [
        v.menus["Breakfast menu"],
        v.menus["Midday menu"],
        v.menus["Drinks menu"],
        v.menus["Coffee menu"],
        v.menus["Deli takeaway"],
      ]),
    );
    const parked = await park(v, v.barZone, v.sandwich);
    expect(parked.status).toBe(200);
    const recorded = await withTransaction(suite.db, async (tx) => ({
      order: await tx
        .select({ departmentId: workingOrders.departmentId })
        .from(workingOrders)
        .where(eq(workingOrders.id, parked.id)),
      lines: await linesOf(tx, parked.id),
    }));
    expect(recorded.order).toEqual([{ departmentId: v.restaurant }]);
    expect(recorded.lines).toMatchObject([
      { departmentId: v.restaurant, menuName: "Deli takeaway" },
    ]);

    expect(await sendAsTill(v, "GET", `/api/service-zones/${v.deliCounterZone}/offers`)).toEqual({
      status: 403,
      body: { error: { code: "service_zone.not_allowed", params: { zoneId: v.deliCounterZone } } },
    });

    await withTransaction(suite.db, (tx) =>
      replacePeriodMembership(tx, v.restaurant, [
        v.menus["Breakfast menu"],
        v.menus["Midday menu"],
        v.menus["Drinks menu"],
        v.menus["Coffee menu"],
      ]),
    );
    const refused = await park(v, v.barZone, v.sandwich);
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      error: {
        code: "service_zone.offer_not_allowed",
        params: { zoneId: v.barZone, menuItemId: v.sandwich },
      },
    });
  });

  it("refuses a line asserting a menu removed from the department's periods, and leaves the lines already held as they were", async () => {
    const v = await setupVenue({ timetable: false });
    at(MONDAY_10_00);
    const offers = (await sendAsTill(v, "GET", `/api/service-zones/${v.diningZone}/offers`))
      .body as {
      menus: { id: string; versionId: string }[];
    };
    const breakfast = offers.menus.find((menu) => menu.id === v.menus["Breakfast menu"])!.versionId;
    const held = await park(v, v.diningZone, v.toast.breakfast, breakfast);
    expect(held.status).toBe(200);
    const before = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    expect(before).toMatchObject([
      { unitPriceGross: 250, menuName: "Breakfast menu", menuVersionId: breakfast },
    ]);

    await withTransaction(suite.db, (tx) =>
      replacePeriodMembership(tx, v.restaurant, [
        v.menus["Midday menu"],
        v.menus["Drinks menu"],
        v.menus["Coffee menu"],
      ]),
    );
    const order = (await sendAsTill(v, "GET", `/api/working-orders/${held.id}`)).body as {
      revision: number;
      lines: { workingOrderLineId: string; menuItemId: string; quantity: string }[];
    };
    const added = await sendAsTill(v, "PUT", `/api/working-orders/${held.id}`, {
      dining: "eat_in",
      revision: order.revision,
      lines: [
        ...order.lines.map(({ workingOrderLineId, menuItemId, quantity }) => ({
          workingOrderLineId,
          menuItemId,
          quantity,
        })),
        { menuItemId: v.toast.breakfast, quantity: "1", menuVersionId: breakfast },
      ],
    });
    expect(added).toEqual({
      status: 409,
      body: {
        error: {
          code: "menu.version_changed",
          params: { menus: [{ menuId: v.menus["Breakfast menu"], liveVersionId: null }] },
        },
      },
    });
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual(before);

    const paid = await payHeldCash(v, held.id, "2.50");
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({
      invoice: { total: "2.50", tender: { method: "cash", change: "2.50" } },
    });
    const [settled] = await suite.db
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, held.id));
    expect(settled).toEqual({ status: "settled" });
  });
});

async function mealVenue(weekdays: readonly number[] = [1], simulatorCard = false): Promise<Venue> {
  const v = await setupVenue({ timetable: true, simulatorCard });
  await withTransaction(suite.db, async (tx) => {
    const periods = await tx
      .select()
      .from(menuPeriods)
      .where(eq(menuPeriods.departmentId, v.restaurant));
    const lunch = periods.find((period) => period.menuId === v.menus["Midday menu"])!;
    const dinner = periods.find((period) => period.menuId === v.menus["Breakfast menu"])!;
    await updateMenuPeriod(tx, lunch.id, { name: "Lunch" });
    await updateMenuPeriod(tx, dinner.id, { name: "Dinner" });
    await replaceMenuWeek(
      tx,
      v.restaurant,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: weekdays.includes(weekday)
          ? [slot(lunch.id, "12:00", "14:00"), slot(dinner.id, "19:00", "23:00")]
          : [],
      })),
      MONDAY_10_00,
      1,
    );
  });
  return v;
}

const mondayAt = (time: string) => new Date(`2026-10-05T${time}:00+02:00`);

/** The refusal of a fresh dish whose menu sold in `periodName` earlier today, sent unconfirmed. */
const periodEnded = (v: Venue, menu: MenuName, periodName: string, menuItemId: string) => ({
  status: 409,
  body: {
    error: {
      code: "menu_period.ended",
      params: {
        departmentId: v.restaurant,
        menus: [{ menuId: v.menus[menu], periodName }],
        menuItemIds: [menuItemId],
        needsManager: false,
        stations: expect.any(Array),
        timeZone: "Europe/Madrid",
      },
    },
  },
});

async function closedServiceKey(v: Venue, zoneId: string) {
  const state = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${zoneId}`);
  return (state.body as { service: { closedOrder: { occurrenceKey: string } } }).service.closedOrder
    .occurrenceKey;
}

async function editMealLine(
  v: Venue,
  id: string,
  patch: { quantity?: string; note?: string; menuItemId?: string },
  closedOrder?: unknown,
) {
  const read = await sendAsTill(v, "GET", `/api/working-orders/${id}`);
  expect(read.status).toBe(200);
  const order = read.body as {
    revision: number;
    lines: {
      workingOrderLineId: string;
      menuItemId: string;
      quantity: string;
      note: string | null;
    }[];
  };
  return sendAsTill(v, "PUT", `/api/working-orders/${id}`, {
    dining: "eat_in",
    revision: order.revision,
    closedOrder,
    lines: order.lines.map(({ workingOrderLineId, menuItemId, quantity, note }) => ({
      workingOrderLineId,
      menuItemId,
      quantity,
      ...(note === null ? {} : { note }),
      ...patch,
    })),
  });
}

/**
 * Save the held order, all of one dish, as one row lowered to `count` with `note`, as plan A1208's
 * D8 has the till save a row: one line of several is sent at `count`; portions keep the first `count`
 * at 1 each and leave the rest out, which removes them.
 */
async function lowerMealRow(v: Venue, id: string, count: number, note: string) {
  const read = await sendAsTill(v, "GET", `/api/working-orders/${id}`);
  expect(read.status).toBe(200);
  const order = read.body as {
    revision: number;
    lines: { workingOrderLineId: string; menuItemId: string }[];
  };
  const one = order.lines.length === 1;
  return sendAsTill(v, "PUT", `/api/working-orders/${id}`, {
    dining: "eat_in",
    revision: order.revision,
    lines: order.lines.slice(0, one ? 1 : count).map(({ workingOrderLineId, menuItemId }) => ({
      workingOrderLineId,
      menuItemId,
      quantity: one ? String(count) : "1",
      note,
    })),
  });
}

const stationOf = async (lineId: string) =>
  (
    await suite.db
      .select({ stationId: ticketItems.stationId, firedAt: ticketItems.firedAt })
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, lineId))
  )[0];

const marksOf = (workingOrderId: string) =>
  suite.db
    .select({
      unitPriceGross: workingOrderLines.unitPriceGross,
      latePeriodName: workingOrderLines.latePeriodName,
      lateConfirmedBy: workingOrderLines.lateConfirmedBy,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, workingOrderId));

const latePeriodIdsOf = (workingOrderId: string) =>
  suite.db
    .select({
      latePeriodId: workingOrderLines.latePeriodId,
      parentLineId: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, workingOrderId));

async function lunchId(v: Venue) {
  const [period] = await suite.db
    .select({ id: menuPeriods.id })
    .from(menuPeriods)
    .where(and(eq(menuPeriods.departmentId, v.restaurant), eq(menuPeriods.name, "Lunch")));
  return period!.id;
}

/** A Spreads list offering Butter at 0.50 on the Midday Toast, published as `versionId`. */
async function butterOnMiddayToast(v: Venue) {
  const read = await sendAsTill(v, "GET", `/api/service-zones/${v.diningZone}/offers`);
  const dish = (read.body.offers as { id: string; productId: string }[]).find(
    (offer) => offer.id === v.toast.midday,
  )!;
  return withTransaction(suite.db, async (tx) => {
    const extra = await createProduct(tx, {
      categoryId: null,
      name: "Butter",
      pricingUnit: "each",
      unitPrice: "0.50",
    });
    const list = await createExtraList(
      tx,
      {
        name: "Spreads",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId: extra.id, maxQuantity: 1, preselected: false, price: "0.50" }],
      },
      SIGNED_IN_TILL_LOCALE,
    );
    await writeProductModifiers(tx, dish.productId, [{ kind: "extras", id: list.id }]);
    const versionId = await publishWorkingMenu(tx, v.menus["Midday menu"]);
    return { dish, extraId: extra.id, listId: list.id, versionId };
  });
}

/**
 * A table seated, with the Midday Toast saved on its draft as of `middayVersionId`, and how to
 * submit that draft.
 */
const savedTableDraft = async (v: Venue, middayVersionId = v.versions["Midday menu"]) => {
  await suite.db
    .update(floorZones)
    .set({ orderStart: "table" })
    .where(eq(floorZones.departmentId, v.restaurant));
  const { id: tableId } = await withTransaction(suite.db, (tx) =>
    createTable(tx, { label: "Late table", zoneId: v.diningZone }),
  );
  const seated = await sendAsTill(v, "POST", `/api/tables/${tableId}/seat`, { guestCount: 2 });
  expect(seated.status).toBe(200);
  const { partyId, tabId } = seated.body as { partyId: string; tabId: string };
  const saved = await sendAsTill(v, "PUT", `/api/parties/${partyId}/drafts`, {
    billId: tabId,
    draftId: null,
    revision: 0,
    lines: [
      {
        clientLineId: randomUUID(),
        menuItemId: v.toast.midday,
        quantity: "1",
        menuVersionId: middayVersionId,
      },
    ],
  });
  expect(saved.status).toBe(200);
  const { draft } = saved.body as {
    draft: { id: string; revision: number; lines: { id: string }[] };
  };
  const [party] = await suite.db
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return {
    partyId,
    tabId,
    submitUrl: `/api/parties/${partyId}/drafts/${draft.id}/submit`,
    submit: (submissionId: string) => ({
      dining: "eat_in",
      submissionId,
      draftRevision: draft.revision,
      expectedPartyRevision: party!.revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lineIds: draft.lines.map((line) => line.id), release: "fire" }],
    }),
  };
};

describe("service periods gate only added dishes and added stored quantities", () => {
  it("after Lunch ends, a fresh Lunch line and a stored increase are both refused and nothing changes", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    const before = await sendAsTill(v, "GET", `/api/working-orders/${held.id}`);
    at(mondayAt("14:05"));
    const lunchEnded = {
      status: 409,
      body: {
        error: {
          code: "menu_period.last_orders",
          params: { menuItemId: v.toast.midday },
        },
      },
    };
    expect(await park(v, v.diningZone, v.toast.midday)).toMatchObject(
      periodEnded(v, "Midday menu", "Lunch", v.toast.midday),
    );
    const otherRoot = await park(v, v.diningZone, v.toast.breakfast);
    expect(otherRoot).toMatchObject({
      status: 400,
      body: {
        error: { code: "menu_period.not_running", params: { menuId: v.menus["Breakfast menu"] } },
      },
    });
    expect(await editMealLine(v, held.id, { quantity: "2" })).toEqual(lunchEnded);
    expect(await sendAsTill(v, "GET", `/api/working-orders/${held.id}`)).toEqual(before);
    expect((await editMealLine(v, held.id, { note: "No salt" })).status).toBe(200);
  });

  it("a table draft saved during Lunch is refused at 14:05 and writes no line", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { tabId, submitUrl, submit } = await savedTableDraft(v);
    at(mondayAt("14:05"));
    const submitted = await sendAsTill(v, "POST", submitUrl, submit(randomUUID()));
    expect(submitted).toMatchObject(periodEnded(v, "Midday menu", "Lunch", v.toast.midday));
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, tabId))).toEqual([]);
  });

  it("a table draft saved during Lunch is sent at 14:05 when the till confirms its menu, marked and fired", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { tabId, submitUrl, submit } = await savedTableDraft(v);
    at(mondayAt("14:05"));
    const submitted = await sendAsTill(v, "POST", submitUrl, {
      ...submit(randomUUID()),
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(submitted.status).toBe(200);
    expect((submitted.body as { groups: { state: string }[] }).groups).toMatchObject([
      { state: "fired" },
    ]);
    expect(await marksOf(tabId)).toEqual([
      { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
    ]);
    expect(await latePeriodIdsOf(tabId)).toMatchObject([{ latePeriodId: await lunchId(v) }]);
  });

  it("a confirmed table draft submission replays its answer when retried without the confirmation", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { tabId, submitUrl, submit } = await savedTableDraft(v);
    at(mondayAt("14:05"));
    const body = submit(randomUUID());
    const submitted = await sendAsTill(v, "POST", submitUrl, {
      ...body,
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(submitted.status).toBe(200);
    expect(await sendAsTill(v, "POST", submitUrl, body)).toEqual(submitted);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, tabId))).toHaveLength(1);
  });

  it("a table's held group is sent at 14:05 when the till confirms its menu, marked and held", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { partyId, tabId } = await savedTableDraft(v);
    at(mondayAt("14:05"));
    const [party] = await suite.db
      .select({ revision: parties.revision })
      .from(parties)
      .where(eq(parties.id, partyId));
    const submitted = await sendAsTill(v, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: party!.revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: v.toast.midday, quantity: "1" }], release: "hold" }],
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(submitted.status).toBe(200);
    expect((submitted.body as { groups: { state: string }[] }).groups).toMatchObject([
      { state: "held" },
    ]);
    expect(await marksOf(tabId)).toEqual([
      { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
    ]);
  });

  it("a confirmed table group replays its answer when retried without the confirmation", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { partyId, tabId } = await savedTableDraft(v);
    at(mondayAt("14:05"));
    const [party] = await suite.db
      .select({ revision: parties.revision })
      .from(parties)
      .where(eq(parties.id, partyId));
    const body = {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: party!.revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: v.toast.midday, quantity: "1" }], release: "hold" }],
    };
    const url = `/api/parties/${partyId}/groups`;
    const submitted = await sendAsTill(v, "POST", url, {
      ...body,
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(submitted.status).toBe(200);
    expect(await sendAsTill(v, "POST", url, body)).toEqual(submitted);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, tabId))).toHaveLength(1);
  });

  it("a table draft sent during Lunch replays the same submission after Lunch ends", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { tabId, submitUrl, submit } = await savedTableDraft(v);
    const body = submit(randomUUID());
    at(mondayAt("13:55"));
    const submitted = await sendAsTill(v, "POST", submitUrl, body);
    expect(submitted.status).toBe(200);
    at(mondayAt("14:05"));
    expect(await sendAsTill(v, "POST", submitUrl, body)).toEqual(submitted);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, tabId))).toHaveLength(1);
    expect(await sendAsTill(v, "POST", submitUrl, submit(randomUUID()))).toMatchObject({
      status: 409,
      body: { error: { code: "draft.out_of_date" } },
    });
  });

  it.each([
    ["13:45", true, true, null],
    ["14:00", false, false, "Lunch"],
    ["14:05", false, false, "Lunch"],
  ] as const)(
    "polling reports whether each menu can be ordered and which period ended at %s",
    async (time, open, orderable, endedPeriodName) => {
      at(mondayAt("13:00"));
      const v = await mealVenue();
      at(mondayAt(time));
      const state = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.barZone}`);
      expect(state.status).toBe(200);
      const nextPeriod = { name: "Dinner", startsAt: "19:00", endsAt: "23:00" };
      expect(state.body).toMatchObject({
        service: { open, periodName: open ? "Lunch" : null, nextPeriod },
        menus: expect.arrayContaining([
          expect.objectContaining({
            menuId: v.menus["Midday menu"],
            versionId: v.versions["Midday menu"],
            orderable,
            endedPeriodName,
          }),
        ]),
      });
      const offers = await sendAsTill(v, "GET", `/api/service-zones/${v.barZone}/offers`);
      expect(offers.status).toBe(200);
      expect(offers.body).toMatchObject({
        service: { nextPeriod },
        menus: expect.arrayContaining([
          expect.objectContaining({ id: v.menus["Midday menu"], orderable, endedPeriodName }),
        ]),
      });
    },
  );

  it("reports the department's current and next periods while the zone is closed", async () => {
    at(MONDAY_13_00);
    const v = await mealVenue();
    await withTransaction(suite.db, (tx) =>
      replaceZoneClosedWeek(
        tx,
        v.barZone,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          ranges: weekday === 1 ? [{ startsAt: "12:00", endsAt: "23:00" }] : [],
        })),
        1,
        MONDAY_13_00,
      ),
    );
    for (const url of [
      `/api/menu-state?zoneId=${v.barZone}`,
      `/api/service-zones/${v.barZone}/offers`,
    ]) {
      const answer = await sendAsTill(v, "GET", url);
      expect(answer.status).toBe(200);
      expect(answer.body).toMatchObject({
        service: {
          open: true,
          zoneOpen: false,
          periodName: "Lunch",
          keepOpen: { running: true, endsAt: "14:00" },
          nextPeriod: { name: "Dinner", startsAt: "19:00", endsAt: "23:00" },
        },
      });
    }
  });

  it.each(["13:50", "17:00"])(
    "accepts Lunch only during its period at %s, preserving its published price",
    async (time) => {
      at(mondayAt(time));
      const v = await mealVenue();
      const held = await park(v, v.diningZone, v.toast.midday, v.versions["Midday menu"]);
      if (time === "17:00") {
        expect(held).toMatchObject(periodEnded(v, "Midday menu", "Lunch", v.toast.midday));
        expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual([]);
        return;
      }
      expect(held.status).toBe(200);
      expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toMatchObject([
        { unitPriceGross: 400, menuName: "Midday menu", menuVersionId: v.versions["Midday menu"] },
      ]);
    },
  );

  it("refuses a Dinner line before Dinner starts and writes no order", async () => {
    at(mondayAt("13:00"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.breakfast, v.versions["Breakfast menu"]);
    expect(held).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "menu_period.not_running",
          params: { departmentId: v.restaurant, menuId: v.menus["Breakfast menu"] },
        },
      },
    });
    expect(
      await suite.db
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.id, held.id)),
    ).toEqual([]);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual([]);
  });

  it.each([
    ["2026-10-05T13:00:00+02:00", "Breakfast menu", "breakfast", [0, 1, 2, 3, 4, 5, 6], false],
    ["2026-10-04T13:00:00+02:00", "Midday menu", "midday", [1, 2, 3, 4, 5, 6], false],
    ["2026-10-05T14:00:00+02:00", "Midday menu", "midday", [1], true],
    ["2026-10-05T17:00:00+02:00", "Midday menu", "midday", [1], true],
  ] as const)(
    "at %s refuses %s outside its own period",
    async (instant, menu, item, weekdays, endedToday) => {
      at(new Date(instant));
      const v = await mealVenue(weekdays);
      const held = await park(v, v.diningZone, v.toast[item], v.versions[menu]);
      expect(held).toMatchObject(
        endedToday
          ? periodEnded(v, menu, "Lunch", v.toast[item])
          : {
              status: 400,
              body: {
                error: {
                  code: "menu_period.not_running",
                  params: { departmentId: v.restaurant, menuId: v.menus[menu] },
                },
              },
            },
      );
      expect(
        await suite.db
          .select({ id: workingOrders.id })
          .from(workingOrders)
          .where(eq(workingOrders.id, held.id)),
      ).toEqual([]);
      expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual([]);
    },
  );

  it("accepts a stored Lunch quantity increase while Lunch runs, keeping its id and price", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    const before = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    at(mondayAt("13:55"));
    expect((await editMealLine(v, held.id, { quantity: "2" })).status).toBe(200);
    const after = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    expect(before).toHaveLength(1);
    const { id: keptId, ...stored } = before[0]!;
    // One line raised in place, or a portion and its copy: the stored line keeps its id and price,
    // and a copy carries the same price and Lunch context.
    expect(after.filter((line) => line.id === keptId)).toEqual(before);
    expect(after.filter((line) => line.id !== keptId)).toEqual(
      Array.from({ length: after.length - 1 }, () => ({ ...stored, id: expect.any(String) })),
    );
    const rows = await suite.db
      .select({ quantity: workingOrderLines.quantity })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, held.id));
    // Every line has its context: a copy without one would drop out of `linesOf`'s join.
    expect(after).toHaveLength(rows.length);
    expect(rows.reduce((sum, row) => sum + row.quantity, 0)).toBe(2000);
  });

  it.each(["14:00", "14:05", "19:05"])(
    "refuses a stored Lunch quantity increase at %s without changing the order",
    async (time) => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      const held = await park(v, v.diningZone, v.toast.midday);
      expect(held.status).toBe(200);
      const before = await sendAsTill(v, "GET", `/api/working-orders/${held.id}`);
      at(mondayAt(time));
      expect(await editMealLine(v, held.id, { quantity: "2" })).toEqual({
        status: 409,
        body: {
          error: {
            code: "menu_period.last_orders",
            params: { menuItemId: v.toast.midday },
          },
        },
      });
      expect(await sendAsTill(v, "GET", `/api/working-orders/${held.id}`)).toEqual(before);
    },
  );

  it("edits a stored Lunch note after Lunch ends, without repricing the dish", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    const before = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    at(mondayAt("15:00"));
    expect((await editMealLine(v, held.id, { note: "No salt" })).status).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual(before);
    const rows = await suite.db
      .select({ note: workingOrderLines.note })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, held.id));
    expect(rows).toEqual([{ note: "No salt" }]);
  });

  it("offers the last Dinner on a day off without opening the department", async () => {
    at(new Date("2026-10-04T13:00:00+02:00"));
    const v = await mealVenue();
    const poll = () => sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.barZone}`);
    const first = await poll();
    const expected = {
      service: {
        open: false,
        closedOrder: {
          mainMenuId: v.menus["Breakfast menu"],
          occurrenceKey: expect.stringContaining('"2026-09-28"'),
          menuIds: expect.arrayContaining([v.menus["Breakfast menu"]]),
        },
      },
    };
    expect((await sendAsTill(v, "GET", "/api/default-service-zone/offers")).body).toMatchObject(
      expected,
    );
    expect(first.body).toMatchObject(expected);
    expect(
      (await sendAsTill(v, "GET", `/api/service-zones/${v.barZone}/offers`)).body,
    ).toMatchObject(expected);
  });

  it("refuses a new line on a business day when no period has run", async () => {
    at(new Date("2026-10-04T13:00:00+02:00"));
    const v = await mealVenue();
    expect(await park(v, v.diningZone, v.toast.midday)).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "menu_period.not_running",
          params: { departmentId: v.restaurant, menuId: v.menus["Midday menu"] },
        },
      },
    });
  });

  it("uses one service resolution for repeated new lines", async () => {
    at(mondayAt("13:00"));
    const v = await mealVenue();
    const resolve = vi.spyOn(VENUE_SERVICE, "resolveDepartmentService");
    try {
      const id = randomUUID();
      expect(
        (
          await sendAsTill(v, "POST", "/api/working-orders", {
            dining: "eat_in",
            id,
            zoneId: v.diningZone,
            lines: [1, 2, 3].map(() => ({ menuItemId: v.toast.midday, quantity: "1" })),
          })
        ).status,
      ).toBe(200);
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(resolve.mock.calls[0]![1]).toBe(v.restaurant);
      expect(
        (await withTransaction(suite.db, (tx) => linesOf(tx, id))).map(
          (line) => line.unitPriceGross,
        ),
      ).toEqual([400, 400, 400]);
    } finally {
      resolve.mockRestore();
    }
  });

  it("refuses a future-period fresh line appended to a stored order without changing it", async () => {
    at(mondayAt("13:00"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    const before = await sendAsTill(v, "GET", `/api/working-orders/${held.id}`);
    const order = before.body as {
      revision: number;
      lines: { workingOrderLineId: string; menuItemId: string; quantity: string }[];
    };
    expect(
      await sendAsTill(v, "PUT", `/api/working-orders/${held.id}`, {
        dining: "eat_in",
        revision: order.revision,
        lines: [
          ...order.lines.map(({ workingOrderLineId, menuItemId, quantity }) => ({
            workingOrderLineId,
            menuItemId,
            quantity,
          })),
          { menuItemId: v.toast.breakfast, quantity: "1" },
        ],
      }),
    ).toEqual({
      status: 400,
      body: {
        error: {
          code: "menu_period.not_running",
          params: { departmentId: v.restaurant, menuId: v.menus["Breakfast menu"] },
        },
      },
    });
    expect(await sendAsTill(v, "GET", `/api/working-orders/${held.id}`)).toEqual(before);
  });

  it("refuses a future-period direct sale before storing an order", async () => {
    at(mondayAt("13:00"));
    const v = await mealVenue();
    const id = randomUUID();
    expect(
      await sendAsTill(v, "POST", `/api/working-orders/${id}/payments`, {
        dining: "eat_in",
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "5.00",
        basket: {
          zoneId: v.diningZone,
          lines: [{ menuItemId: v.toast.breakfast, quantity: "1" }],
        },
      }),
    ).toEqual({
      status: 400,
      body: {
        error: {
          code: "menu_period.not_running",
          params: { departmentId: v.restaurant, menuId: v.menus["Breakfast menu"] },
        },
      },
    });
    expect(
      await suite.db
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    ).toEqual([]);
  });

  it("keeps Lunch quantity decreases and notes editable when its timetable is cleared", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    expect((await editMealLine(v, held.id, { quantity: "2" })).status).toBe(200);
    const before = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    await withTransaction(suite.db, (tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots: [] })),
        MONDAY_10_00,
        1,
      ),
    );
    at(mondayAt("15:00"));
    expect((await lowerMealRow(v, held.id, 1, "No salt")).status).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual([before[0]]);
    expect(
      await suite.db
        .select({ quantity: workingOrderLines.quantity, note: workingOrderLines.note })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, held.id)),
    ).toEqual([{ quantity: 1000, note: "No salt" }]);
  });

  it.each(["13:00", "17:00"])("gates a period's staff menu at %s", async (time) => {
    at(mondayAt(time));
    const v = await mealVenue();
    const read = await sendAsTill(v, "GET", `/api/service-zones/${v.diningZone}/offers`);
    const offers = read.body.offers as { id: string; menuId: string }[];
    const water = offers.find((offer) => offer.menuId === v.menus["Drinks menu"])!;
    const held = await park(v, v.diningZone, water.id);
    if (time === "17:00") {
      expect(held).toMatchObject(periodEnded(v, "Drinks menu", "Lunch", water.id));
      expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toEqual([]);
      return;
    }
    expect(held.status).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toMatchObject([
      { menuName: "Drinks menu", unitPriceGross: 200 },
    ]);
  });

  it("accepts all period menus when the venue clock cannot be read", async () => {
    at(mondayAt("13:00"));
    const v = await mealVenue();
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Unreadable/Zone"}) where module = 'business_day'`,
    );
    const held = await park(v, v.diningZone, v.toast.breakfast);
    expect(held.status).toBe(200);
    expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toMatchObject([
      { menuName: "Breakfast menu", unitPriceGross: 250 },
    ]);
  });

  it.each(["fired", "adjusted"] as const)(
    "refuses more of a %s Lunch line after Lunch ends",
    async (kind) => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      let id: string;
      let path: string;
      if (kind === "fired") {
        await suite.db
          .update(floorZones)
          .set({ orderStart: "table" })
          .where(eq(floorZones.departmentId, v.restaurant));
        const { id: tableId } = await withTransaction(suite.db, (tx) =>
          createTable(tx, { label: "Fired meal table", zoneId: v.diningZone }),
        );
        const seated = await sendAsTill(v, "POST", `/api/tables/${tableId}/seat`, {
          guestCount: 2,
        });
        expect(seated.status).toBe(200);
        const { partyId, tabId, revision } = seated.body as {
          partyId: string;
          tabId: string;
          revision: number;
        };
        const saved = await sendAsTill(v, "PUT", `/api/parties/${partyId}/drafts`, {
          billId: tabId,
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: v.toast.midday, quantity: "1" }],
        });
        expect(saved.status).toBe(200);
        const { draft } = saved.body as {
          draft: { id: string; revision: number; lines: { id: string }[] };
        };
        const sent = await sendAsTill(
          v,
          "POST",
          `/api/parties/${partyId}/drafts/${draft.id}/submit`,
          {
            dining: "eat_in",
            submissionId: randomUUID(),
            draftRevision: draft.revision,
            expectedPartyRevision: revision,
            allergy: { party: { answer: "none", guests: [] }, ticks: [] },
            groups: [{ lineIds: draft.lines.map((line) => line.id), release: "fire" }],
          },
        );
        expect(sent.status).toBe(200);
        id = tabId;
        path = `/api/working-orders/${id}/lines`;
        expect(
          await suite.db
            .select({ sentAt: workingOrderLines.sentAt })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, id)),
        ).toEqual([{ sentAt: mondayAt("13:50").toISOString() }]);
      } else {
        const held = await park(v, v.diningZone, v.toast.midday);
        expect(held.status).toBe(200);
        id = held.id;
        await suite.db
          .update(workingOrderLines)
          .set({ listUnitPriceGross: 400 })
          .where(eq(workingOrderLines.workingOrderId, id));
        path = `/api/working-orders/${id}`;
      }
      const before = await sendAsTill(v, "GET", path);
      expect(before.status).toBe(200);
      at(mondayAt("14:05"));
      expect(
        await sendAsTill(v, "PUT", `/api/working-orders/${id}/lines/1`, {
          portionLineNos: [],
          revision: before.body.revision,
          quantity: "2",
        }),
      ).toEqual({
        status: 409,
        body: {
          error: {
            code: "menu_period.last_orders",
            params: { menuItemId: v.toast.midday },
          },
        },
      });
      expect(await sendAsTill(v, "GET", path)).toEqual(before);
    },
  );

  it.each(["lunch", "dinner"] as const)(
    "retains a %s draft after Lunch ends and gates its submission",
    async (meal) => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      await suite.db
        .update(floorZones)
        .set({ orderStart: "table" })
        .where(eq(floorZones.departmentId, v.restaurant));
      const { id: tableId } = await withTransaction(suite.db, (tx) =>
        createTable(tx, { label: "Meal table", zoneId: v.diningZone }),
      );
      const seated = await sendAsTill(v, "POST", `/api/tables/${tableId}/seat`, { guestCount: 2 });
      expect(seated.status).toBe(200);
      const { partyId, tabId } = seated.body as { partyId: string; tabId: string };
      const menuItemId = meal === "lunch" ? v.toast.midday : v.toast.breakfast;
      const saved = await sendAsTill(v, "PUT", `/api/parties/${partyId}/drafts`, {
        billId: tabId,
        draftId: null,
        revision: 0,
        lines: [{ menuItemId, quantity: "1" }],
      });
      expect(saved.status).toBe(200);
      const { draft } = saved.body as {
        draft: { id: string; revision: number; lines: { id: string }[] };
      };
      at(mondayAt("17:00"));
      const read = await sendAsTill(v, "GET", `/api/parties/${partyId}/drafts`);
      expect(read.status).toBe(200);
      expect(read.body).toEqual({ drafts: [draft], billEdits: [saved.body.edit] });
      expect(draft).toMatchObject({
        lines: [{ menuItemId, quantity: "1.000", unavailable: false }],
      });
      const [party] = await suite.db
        .select({ revision: parties.revision })
        .from(parties)
        .where(eq(parties.id, partyId));
      const submit = (closedOrder?: { zoneId: string; occurrenceKey: string }) =>
        sendAsTill(v, "POST", `/api/parties/${partyId}/drafts/${draft.id}/submit`, {
          closedOrder,
          dining: "eat_in",
          submissionId: randomUUID(),
          draftRevision: draft.revision,
          expectedPartyRevision: party!.revision,
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
          groups: [{ lineIds: draft.lines.map((line) => line.id), release: "fire" }],
        });
      const submitted = await submit();
      expect(submitted).toEqual(
        meal === "lunch"
          ? periodEnded(v, "Midday menu", "Lunch", menuItemId)
          : {
              status: 400,
              body: {
                error: {
                  code: "menu_period.not_running",
                  params: { departmentId: v.restaurant, menuId: v.menus["Breakfast menu"] },
                },
              },
            },
      );
      expect(await sendAsTill(v, "GET", `/api/parties/${partyId}/drafts`)).toEqual(read);
      expect(await withTransaction(suite.db, (tx) => linesOf(tx, tabId))).toEqual([]);
      if (meal === "dinner") {
        const zoneId = v.diningZone;
        const occurrenceKey = await closedServiceKey(v, zoneId);
        const closedOrder = { zoneId, occurrenceKey };
        const preview = `/api/parties/${partyId}/bills/${tabId}/draft-preview`;
        expect
          .soft(await sendAsTill(v, "GET", `${preview}?${new URLSearchParams(closedOrder)}`))
          .toMatchObject({ status: 200, body: { total: "2.50" } });
        expect
          .soft(await sendAsTill(v, "POST", preview, { lines: draft.lines, closedOrder }))
          .toMatchObject({ status: 200, body: { total: "2.50" } });
        expect(await submit({ zoneId, occurrenceKey: "stale" })).toEqual(submitted);
        expect((await submit(closedOrder)).status).toBe(200);
        expect(await withTransaction(suite.db, (tx) => linesOf(tx, tabId))).toMatchObject([
          { unitPriceGross: 250 },
        ]);
      }
    },
  );

  it("adds an extra to a stored Lunch dish after all its periods are cleared", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const { dish, extraId, listId } = await butterOnMiddayToast(v);
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    const before = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    await withTransaction(suite.db, (tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots: [] })),
        MONDAY_10_00,
        1,
      ),
    );
    at(mondayAt("15:00"));
    expect(
      (
        await sendAsTill(v, "PUT", `/api/working-orders/${held.id}/lines/1`, {
          portionLineNos: [],
          revision: 0,
          extras: [{ listId, picks: [{ productId: extraId, quantity: 1 }] }],
        })
      ).status,
    ).toBe(200);
    const after = await suite.db
      .select({
        id: workingOrderLines.id,
        parentLineId: workingOrderLines.parentLineId,
        productId: workingOrderLines.productId,
        unitPriceGross: workingOrderLines.unitPriceGross,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, held.id));
    expect(after).toEqual(
      expect.arrayContaining([
        { id: before[0]!.id, parentLineId: null, productId: dish.productId, unitPriceGross: 400 },
        {
          id: expect.any(String),
          parentLineId: before[0]!.id,
          productId: extraId,
          unitPriceGross: 50,
        },
      ]),
    );
    expect(after).toHaveLength(2);
  });

  it("checks a saved lunch dish alongside a fresh breakfast dish the next day", async () => {
    at(mondayAt("13:00"));
    const v = await setupVenue({ timetable: true });
    const held = await park(v, v.diningZone, v.toast.midday);
    const [line] = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    at(new Date("2026-10-06T10:00:00+02:00"));
    expect(
      await sendAsTill(v, "POST", "/api/dead-ends/sale", {
        workingOrderId: held.id,
        step: "place",
        lines: [
          { workingOrderLineId: line!.id, menuItemId: v.toast.midday, quantity: "1" },
          { menuItemId: v.toast.breakfast, quantity: "1" },
        ],
      }),
    ).toMatchObject({ status: 200, body: { sends: true, deadEnds: [] } });
  });

  it("previews routing of an unchanged stored line when its periods have been cleared", async () => {
    at(mondayAt("13:50"));
    const v = await mealVenue();
    const held = await park(v, v.diningZone, v.toast.midday);
    expect(held.status).toBe(200);
    const [line] = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    await withTransaction(suite.db, (tx) =>
      replaceMenuWeek(
        tx,
        v.restaurant,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots: [] })),
        MONDAY_10_00,
        1,
      ),
    );
    at(mondayAt("15:00"));
    const before = await sendAsTill(v, "GET", `/api/working-orders/${held.id}`);
    expect(
      await sendAsTill(v, "POST", "/api/dead-ends/sale", {
        workingOrderId: held.id,
        step: "edit",
        lines: [{ workingOrderLineId: line!.id, menuItemId: v.toast.midday, quantity: "1" }],
      }),
    ).toMatchObject({ status: 200, body: { sends: true, deadEnds: [] } });
    expect(await sendAsTill(v, "GET", `/api/working-orders/${held.id}`)).toEqual(before);
  });

  it("keeps the zone refusal for an item on no period's menu", async () => {
    at(mondayAt("13:00"));
    const v = await mealVenue();
    expect(await park(v, v.diningZone, v.sandwich)).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "service_zone.offer_not_allowed",
          params: { zoneId: v.diningZone, menuItemId: v.sandwich },
        },
      },
    });
  });
});

describe("a dish whose period ended earlier today", () => {
  const parkWith = (
    v: Venue,
    menuItemId: string,
    extra: Record<string, unknown>,
    id = randomUUID(),
  ) =>
    sendAsTill(v, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      zoneId: v.diningZone,
      lines: [{ menuItemId, quantity: "1" }],
      ...extra,
    }).then((answer) => ({ ...answer, id }));
  const orderRows = (id: string) =>
    suite.db.select({ id: workingOrders.id }).from(workingOrders).where(eq(workingOrders.id, id));

  it("prices a confirmed Lunch staff item from Lunch during Dinner", async () => {
    at(mondayAt("19:30"));
    const v = await mealVenue();
    const item = await withTransaction(suite.db, async (tx) => {
      const [dinner] = await tx
        .select()
        .from(menuPeriods)
        .where(eq(menuPeriods.menuId, v.menus["Breakfast menu"]));
      await updateMenuPeriod(tx, dinner!.id, { staffMenuIds: [] });
      const { id: productId } = await createProduct(tx, {
        name: "Cake",
        categoryId: null,
        pricingUnit: "each",
        unitPrice: "3.00",
      });
      const main = v.menus["Midday menu"];
      const staff = v.menus["Coffee menu"];
      await addProductToMenu(tx, { menuId: main, productId, grossPrice: "5.00" });
      const entry = await addProductToMenu(tx, { menuId: staff, productId });
      await publishWorkingMenu(tx, main);
      await publishWorkingMenu(tx, staff);
      return entry.id;
    });
    const state = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.barZone}`);
    expect(state.body.menus).toContainEqual(
      expect.objectContaining({
        menuId: v.menus["Coffee menu"],
        pricingMenuId: v.menus["Midday menu"],
      }),
    );
    const offers = await sendAsTill(v, "GET", `/api/service-zones/${v.barZone}/offers`);
    expect(offers.body.menus).toContainEqual(
      expect.objectContaining({
        id: v.menus["Coffee menu"],
        endedPeriodName: "Lunch",
        pricingMenuId: v.menus["Midday menu"],
      }),
    );
    const held = await parkWith(v, item, { lateSend: { menuIds: [v.menus["Coffee menu"]] } });
    expect(held.status).toBe(200);
    expect(await marksOf(held.id)).toEqual([
      { unitPriceGross: 500, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
    ]);
  });

  it("is refused unconfirmed at 14:05 and writes no order", async () => {
    at(mondayAt("14:05"));
    const v = await mealVenue();
    const held = await parkWith(v, v.toast.midday, {});
    expect(held).toMatchObject(periodEnded(v, "Midday menu", "Lunch", v.toast.midday));
    expect(await orderRows(held.id)).toEqual([]);
  });

  it("is parked at 14:05 when the till confirms its menu, priced as published and marked by the signed-in person", async () => {
    at(mondayAt("14:05"));
    const v = await mealVenue();
    const held = await parkWith(v, v.toast.midday, {
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(held.status).toBe(200);
    expect(await marksOf(held.id)).toEqual([
      { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
    ]);
  });

  it("is refused when the confirmation names another menu, naming the Midday menu, and writes no order", async () => {
    at(mondayAt("14:05"));
    const v = await mealVenue();
    const held = await parkWith(v, v.toast.midday, {
      lateSend: { menuIds: [v.menus["Drinks menu"]] },
    });
    expect(held).toMatchObject(periodEnded(v, "Midday menu", "Lunch", v.toast.midday));
    expect(await orderRows(held.id)).toEqual([]);
  });

  it("is refused not_running the next morning, even confirmed, and writes no order", async () => {
    at(new Date("2026-10-06T10:00:00+02:00"));
    const v = await mealVenue();
    const held = await parkWith(v, v.toast.midday, {
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(held).toMatchObject({
      status: 400,
      body: {
        error: {
          code: "menu_period.not_running",
          params: { departmentId: v.restaurant, menuId: v.menus["Midday menu"] },
        },
      },
    });
    expect(await orderRows(held.id)).toEqual([]);
  });

  it.each(["19:00", "19:30"])(
    "is parked at %s at its own 4.00, unmarked and unconfirmed, while Dinner sells the Toast",
    async (time) => {
      at(mondayAt(time));
      const v = await mealVenue();
      const held = await parkWith(v, v.toast.midday, {});
      expect(held.status).toBe(200);
      expect(await marksOf(held.id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
    },
  );

  it.each([
    ["null", null],
    ["an empty menu list", { menuIds: [] }],
    ["a menu id that is not a UUID", { menuIds: ["not-a-uuid"] }],
    ["an array", []],
  ] as const)("refuses a lateSend that is %s and writes no order", async (_shape, lateSend) => {
    at(mondayAt("14:05"));
    const v = await mealVenue();
    const held = await parkWith(v, v.toast.midday, { lateSend });
    expect(held).toMatchObject({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "lateSend" } } },
    });
    expect(await orderRows(held.id)).toEqual([]);
  });

  it("replays a retried confirmed park with the same body", async () => {
    at(mondayAt("14:05"));
    const v = await mealVenue();
    const body = { lateSend: { menuIds: [v.menus["Midday menu"]] } };
    const first = await parkWith(v, v.toast.midday, body);
    expect(first.status).toBe(200);
    const retried = await parkWith(v, v.toast.midday, body, first.id);
    expect(retried).toMatchObject({ status: 200, body: first.body });
    expect(retried.body).toEqual({
      id: first.id,
      orderNumber: expect.any(Number),
      serviceMode: "prepay",
      replayed: true,
    });
    expect(await marksOf(first.id)).toHaveLength(1);
  });

  it("accepts a confirmation at 19:00 when nothing is late, unmarked", async () => {
    at(mondayAt("19:00"));
    const v = await mealVenue();
    const held = await parkWith(v, v.toast.midday, {
      lateSend: { menuIds: [v.menus["Midday menu"]] },
    });
    expect(held.status).toBe(200);
    expect(await marksOf(held.id)).toEqual([
      { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
    ]);
  });

  describe("on a counter sale", () => {
    const counterVenue = async () => {
      at(mondayAt("14:05"));
      return mealVenue([1], true);
    };
    const routes = [
      ["cash", { method: "cash", tendered: "5.00" }],
      ["reader", { method: "card", entry: "reader", simulationOutcome: "captured" }],
    ] as const;
    const pay = (
      v: Venue,
      id: string,
      tender: (typeof routes)[number][1],
      lateSend?: unknown,
      closedOrder?: unknown,
    ) =>
      sendAsTill(v, "POST", `/api/working-orders/${id}/payments`, {
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        ...tender,
        basket: {
          zoneId: v.diningZone,
          lines: [{ menuItemId: v.toast.midday, quantity: "1" }],
          closedOrder,
          lateSend,
        },
      });
    const filingRows = async () => (await suite.db.select().from(verifactuRecords)).length;

    it.each(routes)("charges an early Lunch basket once by %s", async (_, tender) => {
      at(mondayAt("10:00"));
      const v = await mealVenue([1], true);
      const zoneId = v.diningZone;
      const occurrenceKey = await closedServiceKey(v, zoneId);
      const id = randomUUID();
      const paid = await pay(v, id, tender, undefined, { zoneId, occurrenceKey });
      expect(paid).toMatchObject({ status: 200, body: { invoice: { total: "4.00" } } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
      expect(await pay(v, id, tender)).toEqual(withoutRefundNeeds(paid));
    });

    it("refuses an unconfirmed cash sale at 14:05 and writes no order", async () => {
      const v = await counterVenue();
      const id = randomUUID();
      const filed = await filingRows();
      expect(await pay(v, id, routes[0][1])).toMatchObject(
        periodEnded(v, "Midday menu", "Lunch", v.toast.midday),
      );
      expect(await orderRows(id)).toEqual([]);
      expect(await filingRows()).toBe(filed);
    });

    it("takes a confirmed cash sale at 14:05 at its published 4.00, marked by the signed-in person", async () => {
      const v = await counterVenue();
      const id = randomUUID();
      const paid = await pay(v, id, routes[0][1], { menuIds: [v.menus["Midday menu"]] });
      expect(paid.status).toBe(200);
      expect(paid.body).toMatchObject({
        invoice: { total: "4.00", tender: { method: "cash", change: "1.00" } },
      });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
      ]);
    });

    it("refuses an unconfirmed simulator card pay at 14:05 and writes no order", async () => {
      const v = await counterVenue();
      const id = randomUUID();
      const filed = await filingRows();
      expect(await pay(v, id, routes[1][1])).toMatchObject(
        periodEnded(v, "Midday menu", "Lunch", v.toast.midday),
      );
      expect(await orderRows(id)).toEqual([]);
      expect(await filingRows()).toBe(filed);
    });

    it("takes a confirmed simulator card pay at 14:05 at its published 4.00, marked by the signed-in person", async () => {
      const v = await counterVenue();
      const id = randomUUID();
      const paid = await pay(v, id, routes[1][1], { menuIds: [v.menus["Midday menu"]] });
      expect(paid.status).toBe(200);
      expect(paid.body).toMatchObject({ outcome: "received", invoice: { total: "4.00" } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
      ]);
    });

    it.each(routes)(
      "refuses %s with a lateSend that is null and writes no order",
      async (_method, tender) => {
        const v = await counterVenue();
        const id = randomUUID();
        expect(await pay(v, id, tender, null)).toMatchObject({
          status: 400,
          body: { error: { code: "management.request_invalid", params: { field: "lateSend" } } },
        });
        expect(await orderRows(id)).toEqual([]);
      },
    );

    const managerCounterVenue = async () => {
      const v = await counterVenue();
      await withTransaction(suite.db, (tx) =>
        updateDepartment(tx, v.restaurant, { lateSendNeedsManager: true }),
      );
      const [manager] = await suite.db
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.displayName, "Administrator"));
      return { v, manager: manager!.id };
    };
    const footprint = async () => ({
      orders: (await suite.db.select().from(workingOrders)).length,
      sales: (await suite.db.select().from(sales)).length,
      payments: (await suite.db.select().from(payments)).length,
      nextInvoiceNumbers: await suite.db
        .select({ id: invoiceSeries.id, nextNumber: nextInvoiceNumberOf(invoiceSeries.id) })
        .from(invoiceSeries)
        .orderBy(invoiceSeries.id),
      records: await filingRows(),
    });

    it.each(routes)(
      "refuses %s with a wrong manager PIN and writes nothing",
      async (_method, tender) => {
        const { v, manager } = await managerCounterVenue();
        const before = await footprint();
        expect(
          await pay(v, randomUUID(), tender, {
            menuIds: [v.menus["Midday menu"]],
            override: { personId: manager, pin: "9999" },
          }),
        ).toMatchObject({ status: 401, body: { error: { code: "pin.invalid" } } });
        expect(await footprint()).toEqual(before);
      },
    );

    it.each(routes)(
      "refuses %s confirming another ended menu, even with the manager's PIN, and writes nothing",
      async (_method, tender) => {
        const { v, manager } = await managerCounterVenue();
        const before = await footprint();
        expect(
          await pay(v, randomUUID(), tender, {
            menuIds: [v.menus["Drinks menu"]],
            override: { personId: manager, pin: "1234" },
          }),
        ).toMatchObject({
          status: 409,
          body: {
            error: {
              code: "menu_period.ended",
              params: { menus: [{ menuId: v.menus["Midday menu"], periodName: "Lunch" }] },
            },
          },
        });
        expect(await footprint()).toEqual(before);
      },
    );

    it.each(routes)(
      "replays a confirmed %s sent again without lateSend, writing nothing more",
      async (_method, tender) => {
        const { v, manager } = await managerCounterVenue();
        const id = randomUUID();
        const before = await footprint();
        const first = await pay(v, id, tender, {
          menuIds: [v.menus["Midday menu"]],
          override: { personId: manager, pin: "1234" },
        });
        expect(first.status).toBe(200);
        const taken = await footprint();
        expect(taken.sales).toBe(before.sales + 1);
        expect(taken.records).toBeGreaterThan(before.records);
        expect(await pay(v, id, tender)).toEqual(withoutRefundNeeds(first));
        expect(await footprint()).toEqual(taken);
      },
    );
  });

  describe("an extra added to a stored dish", () => {
    /** The Midday Toast, as of `versionId`, sent from a table's draft at 13:50; its bill's id. */
    const sentToast = async (v: Venue, versionId: string) => {
      const { tabId, submitUrl, submit } = await savedTableDraft(v, versionId);
      const sent = await sendAsTill(v, "POST", submitUrl, submit(randomUUID()));
      expect(sent.status).toBe(200);
      return tabId;
    };
    const butterOnToast = async (sent: boolean) => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      const { extraId, listId, versionId } = await butterOnMiddayToast(v);
      let id: string;
      if (sent) id = await sentToast(v, versionId);
      else {
        const held = await park(v, v.diningZone, v.toast.midday);
        expect(held.status).toBe(200);
        id = held.id;
      }
      at(mondayAt("14:05"));
      const butter = [{ listId, picks: [{ productId: extraId, quantity: 1 }] }];
      return { v, id, butter };
    };
    const lateSend = (v: Venue) => ({ lateSend: { menuIds: [v.menus["Midday menu"]] } });
    const addButter = async (
      v: Venue,
      id: string,
      route: "order" | "line",
      butter: unknown,
      confirmation: Record<string, unknown>,
    ) => {
      const read = await sendAsTill(v, "GET", `/api/working-orders/${id}`);
      const order = read.body as {
        revision: number;
        lines: { workingOrderLineId: string; menuItemId: string; quantity: string }[];
      };
      return route === "line"
        ? sendAsTill(v, "PUT", `/api/working-orders/${id}/lines/1`, {
            portionLineNos: [],
            revision: order.revision,
            extras: butter,
            ...confirmation,
          })
        : sendAsTill(v, "PUT", `/api/working-orders/${id}`, {
            dining: "eat_in",
            revision: order.revision,
            lines: order.lines.map(({ workingOrderLineId, menuItemId, quantity }) => ({
              workingOrderLineId,
              menuItemId,
              quantity,
              extras: butter,
            })),
            ...confirmation,
          });
    };

    it.each(["order", "line"] as const)(
      "is refused through the %s edit at 14:05 on a sent dish unconfirmed, and marked by the signed-in person once confirmed",
      async (route) => {
        const { v, id, butter } = await butterOnToast(true);
        const before = await marksOf(id);
        expect(await addButter(v, id, route, butter, {})).toMatchObject(
          periodEnded(v, "Midday menu", "Lunch", v.toast.midday),
        );
        expect(await marksOf(id)).toEqual(before);
        expect((await addButter(v, id, route, butter, lateSend(v))).status).toBe(200);
        expect(await marksOf(id)).toEqual(
          expect.arrayContaining([
            { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
            { unitPriceGross: 50, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
          ]),
        );
        expect(await marksOf(id)).toHaveLength(2);
        expect(
          (await latePeriodIdsOf(id)).find((line) => line.parentLineId !== null),
        ).toMatchObject({
          latePeriodId: await lunchId(v),
        });
      },
    );

    it.each(["order", "line"] as const)(
      "is taken through the %s edit at 14:05 on a parked dish not yet sent, unconfirmed and unmarked",
      async (route) => {
        const { v, id, butter } = await butterOnToast(false);
        expect((await addButter(v, id, route, butter, {})).status).toBe(200);
        expect(await marksOf(id)).toEqual(
          expect.arrayContaining([
            { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
            { unitPriceGross: 50, latePeriodName: null, lateConfirmedBy: null },
          ]),
        );
        expect(await marksOf(id)).toHaveLength(2);
      },
    );
  });

  describe("when the restaurant asks for a manager", () => {
    const managerVenue = async (time: string) => {
      at(mondayAt(time));
      const v = await mealVenue();
      await withTransaction(suite.db, (tx) =>
        updateDepartment(tx, v.restaurant, { lateSendNeedsManager: true }),
      );
      const [manager] = await suite.db
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.displayName, "Administrator"));
      return { v, manager: manager!.id };
    };
    /** The same till signed in as `personId`, keeping its device cookie. */
    const signedInAs = async (v: Venue, personId: string, pin: string): Promise<Venue> => {
      const [, devicePart] = v.cookie.split("; ");
      const deviceId = devicePart!.split("=")[1]!.split(".")[0]!;
      const session = await withTransaction(suite.db, (tx) =>
        loginWithPin(tx, { deviceId, personId, pin }),
      );
      return { ...v, cookie: `${SESSION_COOKIE}=${session.token}; ${devicePart}` };
    };

    it("names needsManager in the refusal of an unconfirmed dish", async () => {
      const { v } = await managerVenue("14:05");
      const held = await parkWith(v, v.toast.midday, {});
      expect(held).toMatchObject({
        status: 409,
        body: { error: { code: "menu_period.ended", params: { needsManager: true } } },
      });
      expect(await orderRows(held.id)).toEqual([]);
    });

    it("refuses a staff confirmation with no manager override and writes no order", async () => {
      const { v } = await managerVenue("14:05");
      const held = await parkWith(v, v.toast.midday, {
        lateSend: { menuIds: [v.menus["Midday menu"]] },
      });
      expect(held).toMatchObject({
        status: 403,
        body: { error: { code: "authorization.not_permitted" } },
      });
      expect(await orderRows(held.id)).toEqual([]);
    });

    it("throttles wrong manager PINs for a late send on the same device", async () => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(0);
      onTestFinished(() => clock.mockRestore());
      const { v, manager } = await managerVenue("14:05");
      for (let i = 0; i < 4; i++) {
        const held = await parkWith(v, v.toast.midday, {
          lateSend: {
            menuIds: [v.menus["Midday menu"]],
            override: { personId: manager, pin: "9999" },
          },
        });
        expect(held.status).toBe(401);
        expect(held.body).toMatchObject({ error: { code: "pin.invalid" } });
        expect(await orderRows(held.id)).toEqual([]);
      }
      const held = await parkWith(v, v.toast.midday, {
        lateSend: {
          menuIds: [v.menus["Midday menu"]],
          override: { personId: manager, pin: "1234" },
        },
      });
      expect(held.status).toBe(429);
      expect(held.body).toMatchObject({ error: { code: "pin.throttled" } });
      expect(await orderRows(held.id)).toEqual([]);
    });

    it("parks with the manager's PIN, marked as confirmed by the manager", async () => {
      const { v, manager } = await managerVenue("14:05");
      const held = await parkWith(v, v.toast.midday, {
        lateSend: {
          menuIds: [v.menus["Midday menu"]],
          override: { personId: manager, pin: "1234" },
        },
      });
      expect(held.status).toBe(200);
      expect(await marksOf(held.id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: manager },
      ]);
    });

    it("parks for a signed-in manager with no override, marked as confirmed by the manager", async () => {
      const { v, manager } = await managerVenue("14:05");
      const asManager = await signedInAs(v, manager, "1234");
      const held = await parkWith(asManager, v.toast.midday, {
        lateSend: { menuIds: [v.menus["Midday menu"]] },
      });
      expect(held.status).toBe(200);
      expect(await marksOf(held.id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: manager },
      ]);
    });

    it("counts a wrong manager PIN sent when nothing is late, while still parking the order", async () => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(0);
      onTestFinished(() => clock.mockRestore());
      const { v, manager } = await managerVenue("19:00");
      for (let i = 0; i < 4; i++) {
        const held = await parkWith(v, v.toast.midday, {
          lateSend: {
            menuIds: [v.menus["Midday menu"]],
            override: { personId: manager, pin: "9999" },
          },
        });
        expect(held.status).toBe(200);
        expect(await marksOf(held.id)).toEqual([
          { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
        ]);
      }
      at(mondayAt("14:05"));
      const late = await parkWith(v, v.toast.midday, {
        lateSend: {
          menuIds: [v.menus["Midday menu"]],
          override: { personId: manager, pin: "1234" },
        },
      });
      expect(late.status).toBe(429);
      expect(late.body).toMatchObject({ error: { code: "pin.throttled" } });
      expect(await orderRows(late.id)).toEqual([]);
    });
  });

  describe("a held order's save", () => {
    /** A Lunch Toast parked at 13:50, then at 14:05 the save of `lines` beside the stored one. */
    const saveAfterLunch = async (
      storedQuantity: string,
      confirmed: boolean,
      managerPin?: string,
    ) => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      let override: { personId: string; pin: string } | undefined;
      if (managerPin !== undefined) {
        await withTransaction(suite.db, (tx) =>
          updateDepartment(tx, v.restaurant, { lateSendNeedsManager: true }),
        );
        const [manager] = await suite.db
          .select({ id: persons.id })
          .from(persons)
          .where(eq(persons.displayName, "Administrator"));
        override = { personId: manager!.id, pin: managerPin };
      }
      const held = await park(v, v.diningZone, v.toast.midday);
      expect(held.status).toBe(200);
      const before = await sendAsTill(v, "GET", `/api/working-orders/${held.id}`);
      const order = before.body as {
        revision: number;
        lines: { workingOrderLineId: string; menuItemId: string }[];
      };
      at(mondayAt("14:05"));
      const saved = await sendAsTill(v, "PUT", `/api/working-orders/${held.id}`, {
        dining: "eat_in",
        revision: order.revision,
        lines: [
          {
            workingOrderLineId: order.lines[0]!.workingOrderLineId,
            menuItemId: order.lines[0]!.menuItemId,
            quantity: storedQuantity,
          },
          { menuItemId: v.toast.midday, quantity: "1" },
        ],
        ...(confirmed ? { lateSend: { menuIds: [v.menus["Midday menu"]], override } } : {}),
      });
      return {
        v,
        held,
        before,
        saved,
        storedLineId: order.lines[0]!.workingOrderLineId,
        manager: override?.personId,
      };
    };
    const lineMarks = (workingOrderId: string) =>
      suite.db
        .select({
          id: workingOrderLines.id,
          quantity: workingOrderLines.quantity,
          latePeriodName: workingOrderLines.latePeriodName,
          lateConfirmedBy: workingOrderLines.lateConfirmedBy,
        })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, workingOrderId));

    it("at 14:05 with a fresh Lunch dish and a confirmation marks only the new line", async () => {
      const { v, held, saved, storedLineId } = await saveAfterLunch("1", true);
      expect(saved.status).toBe(200);
      const rows = await lineMarks(held.id);
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === storedLineId)).toEqual({
        id: storedLineId,
        quantity: 1000,
        latePeriodName: null,
        lateConfirmedBy: null,
      });
      expect(rows.find((row) => row.id !== storedLineId)).toMatchObject({
        quantity: 1000,
        latePeriodName: "Lunch",
        lateConfirmedBy: v.personId,
      });
    });

    it("at 14:05 with a fresh Lunch dish, where the restaurant asks for a manager, marks the new line confirmed by the manager whose PIN was sent", async () => {
      const { v, held, saved, storedLineId, manager } = await saveAfterLunch("1", true, "1234");
      expect(saved.status).toBe(200);
      expect(manager).not.toBe(v.personId);
      const rows = await lineMarks(held.id);
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === storedLineId)).toMatchObject({
        latePeriodName: null,
        lateConfirmedBy: null,
      });
      expect(rows.find((row) => row.id !== storedLineId)).toMatchObject({
        quantity: 1000,
        latePeriodName: "Lunch",
        lateConfirmedBy: manager,
      });
    });

    it("at 14:05 that also raises the stored Lunch line is refused last_orders even confirmed, and changes nothing", async () => {
      const { v, held, before, saved } = await saveAfterLunch("2", true);
      expect(saved).toEqual({
        status: 409,
        body: {
          error: {
            code: "menu_period.last_orders",
            params: { menuItemId: v.toast.midday },
          },
        },
      });
      expect(await sendAsTill(v, "GET", `/api/working-orders/${held.id}`)).toEqual(before);
      expect(await lineMarks(held.id)).toHaveLength(1);
    });
  });

  describe("a dish parked during its period and sent after it", () => {
    const lunchMark = `** ${KITCHEN_LATE_SEND_WORDS.es.mark.toLocaleUpperCase("es")} **`;
    const unaskedLunchMark = `** ${KITCHEN_LATE_SEND_WORDS.es.unaskedMark.toLocaleUpperCase("es")} **`;
    /** The Midday Toast parked at `parkedAt`, with every dish made at one station with its own printer. */
    const parkedAtLunch = async (
      parkedAt = "13:50",
      extra: (v: Venue) => Record<string, unknown> | Promise<Record<string, unknown>> = () => ({}),
      weekdays: readonly number[] = [1],
      payAfterSend = false,
    ) => {
      at(mondayAt(parkedAt));
      const v = await mealVenue(weekdays);
      const { printerId, stationId } = await withTransaction(suite.db, async (tx) => {
        if (payAfterSend)
          await setZoneSalePolicyOverride(tx, v.diningZone, "paidWhen", "ticket_then_pay");
        const stationId = (await createStation(tx, { name: "Kitchen" })).id;
        const printer = await createPrinter(tx, {
          name: "Kitchen printer",
          transport: "cloud_poll",
          pollId: randomUUID(),
        });
        await attachPrinterToStation(tx, { stationId, printerId: printer.id });
        await setRoutingCell(
          tx,
          { row: { kind: "all" }, zoneId: v.diningZone },
          { kind: "station", stationId },
        );
        return { printerId: printer.id, stationId };
      });
      const held = await parkWith(v, v.toast.midday, await extra(v));
      expect(held.status).toBe(200);
      const [line] = await suite.db
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, held.id));
      return { v, printerId, stationId, id: held.id, lineId: line!.id };
    };
    const place = async (v: Venue, id: string, extra: Record<string, unknown> = {}) =>
      sendAsTill(v, "POST", `/api/working-orders/${id}/place`, {
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, id)),
        ...extra,
      });
    const printed = async (printerId: string) =>
      (
        await suite.db
          .select({ payload: printJobs.payload })
          .from(printJobs)
          .where(eq(printJobs.printerId, printerId))
      ).map((job) => decodeTicket(job.payload));
    it.each(["13:00", "17:00", "round"])(
      "checks shared Drinks against the right service (%s)",
      async (time) => {
        let menuItemId = "";
        const { v, id, printerId, stationId } = await parkedAtLunch(
          time === "round" ? "13:00" : time,
          async (venue) => {
            const zoneId = venue.diningZone;
            const read = await sendAsTill(venue, "GET", `/api/service-zones/${zoneId}/offers`);
            const offers = read.body.offers as { id: string; menuId: string }[];
            const water = offers.find((offer) => offer.menuId === venue.menus["Drinks menu"])!;
            menuItemId = water.id;
            return {
              lines: [{ menuItemId: water.id, quantity: "1" }],
              ...(time === "17:00" && {
                closedOrder: { zoneId, occurrenceKey: await closedServiceKey(venue, zoneId) },
              }),
            };
          },
        );
        if (time === "round") expect((await place(v, id)).status).toBe(200);
        at(mondayAt("17:00"));
        const zoneId = v.diningZone;
        const closedOrder = { zoneId, occurrenceKey: await closedServiceKey(v, zoneId) };
        if (time === "round") {
          const [order] = await suite.db
            .select()
            .from(workingOrders)
            .where(eq(workingOrders.id, id));
          const result = await sendAsTill(v, "POST", `/api/working-orders/${id}/rounds`, {
            revision: order!.revision,
            expectedEdit: null,
            lines: [{ menuItemId, quantity: "1" }],
            submissionId: randomUUID(),
            closedOrder,
          });
          expect(result.status).toBe(200);
          expect(await marksOf(id)).toMatchObject([
            { latePeriodName: null },
            { latePeriodName: null },
          ]);
          expect(await printed(printerId)).toHaveLength(2);
          return;
        }
        const lunch = await lunchId(v);
        await withTransaction(suite.db, (tx) =>
          updateMenuPeriod(tx, lunch, {
            lastOrders: [{ kind: "station", stationId, minutes: 60 }],
          }),
        );
        if (time === "17:00")
          expect(await editMealLine(v, id, { quantity: "2" }, closedOrder)).toMatchObject({
            status: 409,
            body: { error: { code: "menu_period.last_orders" } },
          });
        expect(await place(v, id, { closedOrder })).toMatchObject({
          status: 409,
          body: {
            error: {
              code: "menu_period.ended",
              params: { stations: [{ stationId, stoppedAt: mondayAt("15:00").toISOString() }] },
            },
          },
        });
        expect(await printed(printerId)).toEqual([]);
      },
    );

    it("still asks Kitchen after Dinner ends even with the current closed-order choice", async () => {
      const { v, id, printerId, stationId } = await parkedAtLunch("22:30", (venue) => ({
        lines: [{ menuItemId: venue.toast.breakfast, quantity: "1" }],
      }));
      at(mondayAt("23:10"));
      const zoneId = v.diningZone;
      const occurrenceKey = await closedServiceKey(v, zoneId);
      const closedOrder = { zoneId, occurrenceKey };
      expect(await place(v, id, { closedOrder })).toMatchObject({
        status: 409,
        body: { error: { code: "menu_period.ended", params: { stations: [{ stationId }] } } },
      });
      expect(await printed(printerId)).toEqual([]);
      expect(
        await place(v, id, { closedOrder, lateSend: { menuIds: [v.menus["Breakfast menu"]] } }),
      ).toEqual({ status: 200, body: { id, status: "placed" } });
      expect(await printed(printerId)).toEqual([expect.stringContaining(lunchMark)]);
    });

    it.each(["pay", "place"])(
      "recalls early Lunch for %s without a late warning",
      async (action) => {
        const { v, id, printerId } = await parkedAtLunch("10:00", async (venue) => ({
          closedOrder: {
            zoneId: venue.diningZone,
            occurrenceKey: await closedServiceKey(venue, venue.diningZone),
          },
        }));
        const result = action === "pay" ? await payHeldCash(v, id, "4.00") : await place(v, id);
        expect(result.status).toBe(200);
        const tickets = await printed(printerId);
        expect(tickets).toHaveLength(1);
        expect(tickets[0]).not.toContain(unaskedLunchMark);
        expect(tickets[0]).not.toContain(lunchMark);
        expect(await marksOf(id)).toEqual([
          { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
        ]);
      },
    );

    it("places early Lunch once without a late mark only for the chosen service", async () => {
      let closedOrder: { zoneId: string; occurrenceKey: string } | undefined;
      const { v, id, printerId } = await parkedAtLunch("10:00", async (venue) => {
        const zoneId = venue.diningZone;
        const occurrenceKey = await closedServiceKey(venue, zoneId);
        closedOrder = { zoneId, occurrenceKey };
        expect(
          await sendAsTill(venue, "POST", "/api/dead-ends/sale", {
            step: "place",
            zoneId,
            closedOrder,
            lines: [{ menuItemId: venue.toast.midday, quantity: "1" }],
          }),
        ).toMatchObject({ status: 200, body: { sends: true, deadEnds: [] } });
        return { closedOrder };
      });
      expect(
        await place(v, id, { closedOrder: { zoneId: v.diningZone, occurrenceKey: "stale" } }),
      ).toMatchObject({ status: 409, body: { error: { code: "menu_period.ended" } } });
      expect(await printed(printerId)).toEqual([]);
      expect((await editMealLine(v, id, { quantity: "2" }, closedOrder)).status).toBe(200);
      expect(await place(v, id, { closedOrder })).toEqual({
        status: 200,
        body: { id, status: "placed" },
      });
      expect(await printed(printerId)).toHaveLength(1);
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
      const [order] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id));
      const send = (choice?: typeof closedOrder) =>
        sendAsTill(v, "POST", `/api/working-orders/${id}/rounds`, {
          revision: order!.revision,
          expectedEdit: null,
          lines: [{ menuItemId: v.toast.midday, quantity: "1" }],
          submissionId: randomUUID(),
          closedOrder: choice,
        });
      expect(await send()).toMatchObject({ body: { error: { code: "menu_period.not_running" } } });
      expect((await send(closedOrder)).status).toBe(200);
      expect(await printed(printerId)).toHaveLength(2);
    });
    const splitToastRoutes = async (v: Venue, stationId: string, printsFor: "lunch" | "base") => {
      const periodId = await lunchId(v);
      return withTransaction(suite.db, async (tx) => {
        const other = (await createStation(tx, { name: "Other kitchen" })).id;
        await setRoutingCell(
          tx,
          { row: { kind: "all" }, zoneId: v.diningZone },
          { kind: "station", stationId: printsFor === "base" ? stationId : other },
        );
        const [cell] = await tx
          .select({ id: routingCells.id })
          .from(routingCells)
          .where(eq(routingCells.zoneId, v.diningZone));
        await tx.insert(routingCellPeriods).values({
          cellId: cell!.id,
          periodId,
          stationId: printsFor === "lunch" ? stationId : other,
        });
        return other;
      });
    };
    const sentState = async (id: string) => ({
      order: (
        await suite.db
          .select({ status: workingOrders.status })
          .from(workingOrders)
          .where(eq(workingOrders.id, id))
      )[0],
      lines: await suite.db
        .select({ sentAt: workingOrderLines.sentAt })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    });

    it.each(["menu_period.ended", "product.unavailable"])(
      "rechecks a saved Counter addition on Send for %s",
      async (code) => {
        const { v, id, printerId } = await parkedAtLunch("13:50", undefined, [1], true);
        expect((await place(v, id)).status).toBe(200);
        const round = async (workingOrderLineId?: string) => {
          const [order] = await suite.db
            .select()
            .from(workingOrders)
            .where(eq(workingOrders.id, id));
          return sendAsTill(v, "POST", `/api/working-orders/${id}/rounds`, {
            submissionId: randomUUID(),
            revision: order!.revision,
            expectedEdit: null,
            saveOnly: workingOrderLineId === undefined,
            lines: [{ menuItemId: v.toast.midday, quantity: "1", workingOrderLineId }],
          });
        };
        expect((await round()).status).toBe(200);
        const [, addition] = await suite.db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, id))
          .orderBy(workingOrderLines.lineNo);
        if (code === "menu_period.ended") at(mondayAt("14:05"));
        else
          await suite.db
            .update(products)
            .set({ active: false })
            .where(eq(products.id, addition!.productId!));
        const before = await printed(printerId);
        expect(await round(addition!.id)).toMatchObject({ body: { error: { code } } });
        expect(
          await suite.db
            .select({ sentAt: workingOrderLines.sentAt })
            .from(workingOrderLines)
            .where(eq(workingOrderLines.id, addition!.id)),
        ).toEqual([{ sentAt: null }]);
        expect(await printed(printerId)).toEqual(before);
      },
    );

    it("is refused when placed unconfirmed at 14:05, naming its stored line, and nothing is sent", async () => {
      const { v, printerId, id, lineId } = await parkedAtLunch();
      at(mondayAt("14:05"));
      expect(await place(v, id)).toEqual({
        status: 409,
        body: {
          error: {
            code: "menu_period.ended",
            params: {
              departmentId: v.restaurant,
              menus: [{ menuId: v.menus["Midday menu"], periodName: "Lunch" }],
              menuItemIds: [v.toast.midday],
              needsManager: false,
              stations: expect.any(Array),
              timeZone: "Europe/Madrid",
              workingOrderLineIds: [lineId],
            },
          },
        },
      });
      expect(await sentState(id)).toEqual({ order: { status: "open" }, lines: [{ sentAt: null }] });
      expect(await printed(printerId)).toEqual([]);
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
    });

    it("is placed at 14:05 when the till confirms its menu, marked by the signed-in person, and its ticket carries the mark", async () => {
      const { v, printerId, stationId, id } = await parkedAtLunch();
      await splitToastRoutes(v, stationId, "lunch");
      at(mondayAt("14:05"));
      const placed = await place(v, id, { lateSend: { menuIds: [v.menus["Midday menu"]] } });
      expect(placed).toEqual({ status: 200, body: { id, status: "placed" } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
      ]);
      expect(await latePeriodIdsOf(id)).toMatchObject([{ latePeriodId: await lunchId(v) }]);
      expect(await printed(printerId)).toEqual([expect.stringContaining(`\n${lunchMark}\n`)]);
    });

    it("refuses a place whose lateSend is null and sends nothing", async () => {
      const { v, id } = await parkedAtLunch();
      at(mondayAt("14:05"));
      expect(await place(v, id, { lateSend: null })).toMatchObject({
        status: 400,
        body: { error: { code: "management.request_invalid", params: { field: "lateSend" } } },
      });
      expect(await sentState(id)).toEqual({ order: { status: "open" }, lines: [{ sentAt: null }] });
    });

    it("is placed at 19:30 without asking, unmarked, while Dinner sells the Toast", async () => {
      const { v, printerId, id } = await parkedAtLunch();
      at(mondayAt("19:30"));
      expect(await place(v, id)).toEqual({ status: 200, body: { id, status: "placed" } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
      expect(await printed(printerId)).toEqual([expect.not.stringContaining(lunchMark)]);
    });

    it("places the same product at two stations when one Toast was agreed for Lunch and one is ordered at Dinner", async () => {
      const { v, id, lineId, stationId } = await parkedAtLunch("14:05", (venue) => ({
        lateSend: { menuIds: [venue.menus["Midday menu"]] },
      }));
      const dinnerStation = await splitToastRoutes(v, stationId, "lunch");
      at(mondayAt("19:30"));
      const read = await sendAsTill(v, "GET", `/api/working-orders/${id}`);
      const revision = (read.body as { revision: number }).revision;
      const edited = await sendAsTill(v, "PUT", `/api/working-orders/${id}`, {
        dining: "eat_in",
        revision,
        lines: [
          { workingOrderLineId: lineId, menuItemId: v.toast.midday, quantity: "1" },
          { menuItemId: v.toast.breakfast, quantity: "1" },
        ],
      });
      expect(edited.status).toBe(200);
      expect(await place(v, id)).toEqual({ status: 200, body: { id, status: "placed" } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
        { unitPriceGross: 250, latePeriodName: null, lateConfirmedBy: null },
      ]);
      const tickets = await suite.db
        .select({
          unitPriceGross: workingOrderLines.unitPriceGross,
          stationId: ticketItems.stationId,
        })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, id));
      expect(tickets).toHaveLength(2);
      expect(tickets).toEqual(
        expect.arrayContaining([
          { unitPriceGross: 400, stationId },
          { unitPriceGross: 250, stationId: dinnerStation },
        ]),
      );
    });

    it("keeps the Lunch route for Butter when the parked Toast needs no preparation at Pay", async () => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      const { extraId, listId } = await butterOnMiddayToast(v);
      const periodId = await lunchId(v);
      await withTransaction(suite.db, async (tx) => {
        const stationId = (await createStation(tx, { name: "Bar" })).id;
        await setRoutingCell(
          tx,
          { row: { kind: "all" }, zoneId: v.diningZone },
          { kind: "station", stationId },
          [{ periodId, target: { kind: "no_preparation" } }],
        );
      });
      const line = {
        menuItemId: v.toast.midday,
        quantity: "1",
        extras: [{ listId, picks: [{ productId: extraId, quantity: 1 }] }],
      };
      const held = await parkWith(v, v.toast.midday, { lines: [line] });
      expect(held.status).toBe(200);
      const [dish] = await suite.db
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(
          and(
            eq(workingOrderLines.workingOrderId, held.id),
            sql`${workingOrderLines.parentLineId} is null`,
          ),
        );
      at(mondayAt("14:05"));
      expect(
        await sendAsTill(v, "POST", "/api/dead-ends/sale", {
          step: "pay",
          workingOrderId: held.id,
          lines: [{ ...line, workingOrderLineId: dish!.id }],
        }),
      ).toMatchObject({ status: 200, body: { sends: true, needsPreparation: false } });
    });

    it.each([false, true])(
      "checks a parked lunch at Pay with prior agreement: %s",
      async (agreed) => {
        const { v, stationId, id, lineId } = agreed
          ? await parkedAtLunch("14:05", (venue) => ({
              lateSend: { menuIds: [venue.menus["Midday menu"]] },
            }))
          : await parkedAtLunch();
        await splitToastRoutes(v, stationId, "lunch");
        const deviceId = v.cookie.split("; ")[1]!.split("=")[1]!.split(".")[0]!;
        await suite.db
          .update(devices)
          .set({ madeHereStationIds: [stationId] })
          .where(eq(devices.id, deviceId));
        at(mondayAt("14:05"));
        expect(
          await sendAsTill(v, "POST", "/api/dead-ends/sale", {
            step: "pay",
            workingOrderId: id,
            lines: [
              { workingOrderLineId: lineId, menuItemId: v.toast.midday, quantity: "1" },
              ...(!agreed ? [{ menuItemId: v.toast.midday, quantity: "1" }] : []),
            ],
          }),
        ).toMatchObject({ status: 200, body: { sends: true, needsPreparation: !agreed } });
      },
    );

    it("is sent when paid at 14:05 without asking, marked with no confirmer on the line, its ticket and its station's queue, never as agreed", async () => {
      const { v, printerId, stationId, id } = await parkedAtLunch();
      await splitToastRoutes(v, stationId, "base");
      at(mondayAt("14:05"));
      const paid = await payHeldCash(v, id, "4.00");
      expect(paid.status).toBe(200);
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: null },
      ]);
      expect(await latePeriodIdsOf(id)).toMatchObject([{ latePeriodId: null }]);
      expect(await printed(printerId)).toEqual([
        expect.stringContaining(`\n${unaskedLunchMark}\n`),
      ]);
      expect(await printed(printerId)).toEqual([expect.not.stringContaining(lunchMark)]);
      const queue = await sendAsTill(v, "GET", `/api/stations/${stationId}/queue`);
      expect(queue.status).toBe(200);
      expect(
        (queue.body as { items: { items: Record<string, unknown>[] }[] }).items.flatMap(
          (group) => group.items,
        ),
      ).toEqual([expect.objectContaining({ afterPeriod: "Lunch", afterPeriodUnasked: true })]);
    });

    const raiseMovedDish = async (v: Venue, id: string) => {
      const read = await sendAsTill(v, "GET", `/api/working-orders/${id}`);
      return sendAsTill(v, "PUT", `/api/working-orders/${id}/lines/1`, {
        portionLineNos: [],
        revision: (read.body as { revision: number }).revision,
        quantity: "2",
      });
    };
    const moveHeld = async (v: Venue, id: string, tableId: string) => {
      const moved = await sendAsTill(v, "POST", `/api/bills/${id}/move`, {
        to: { tableId },
        partyId: null,
        otherPartyId: null,
        expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, id))],
        submissionId: randomUUID(),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      return moved;
    };

    it("keeps the two areas' Lunch menus separate within one kitchen lookup", async () => {
      const now = mondayAt("13:20");
      at(now);
      const v = await mealVenue();
      const lunch = await lunchId(v);
      await withTransaction(suite.db, async (tx) => {
        const menuId = v.menus["Breakfast menu"];
        await updateMenuPeriod(tx, lunch, { zoneMenus: [{ zoneId: v.terraceZone, menuId }] });
        const routing = routingOnce(tx, now);
        const main = async (id: string) =>
          (await routing.departmentService(await VENUE_SERVICE.resolveZoneContext(tx, id)))
            .customerMenuId;
        expect(await main(v.diningZone)).toBe(v.menus["Midday menu"]);
        expect(await main(v.terraceZone)).toBe(menuId);
      });
    });

    it.each([
      ["13:50", null, false],
      ["13:50", "Lunch", true],
      ["13:50", null, "handoff"],
      ["14:05", "Lunch", false],
    ] as const)(
      "judges a terrace-only dish indoors at %s by its Lunch period (%s, early stop %s)",
      async (time, latePeriodName, early) => {
        at(mondayAt("13:20"));
        const v = await mealVenue();
        const lunch = await lunchId(v);
        const { item, table, base } = await withTransaction(suite.db, async (tx) => {
          const menuId = v.menus["Breakfast menu"];
          const product = await createProduct(tx, {
            categoryId: null,
            name: "Cake",
            pricingUnit: "each",
            unitPrice: "5.50",
          });
          const item = await addProductToMenu(tx, { menuId, productId: product.id });
          await publishWorkingMenu(tx, menuId);
          await updateMenuPeriod(tx, lunch, { zoneMenus: [{ zoneId: v.terraceZone, menuId }] });
          const zoneId = v.diningZone;
          await configureZone(tx, { zoneId, departmentId: v.restaurant, orderStart: "table" });
          const { id: stationId } = await createStation(tx, { name: "Kitchen" });
          const base =
            early === "handoff" ? (await createStation(tx, { name: "Bar" })).id : stationId;
          await setRoutingCell(
            tx,
            { row: { kind: "all" }, zoneId },
            { kind: "station", stationId: base },
            [{ periodId: lunch, target: { kind: "station", stationId } }],
          );
          if (early)
            await updateMenuPeriod(tx, lunch, {
              lastOrders: [{ kind: "station", stationId, minutes: -30 }],
            });
          return { item, base, table: await createTable(tx, { label: "Inside", zoneId }) };
        });
        const held = await park(v, v.terraceZone, item.id);
        expect(held.status, JSON.stringify(held.body)).toBe(200);
        at(mondayAt(time));
        await moveHeld(v, held.id, table.id);
        const [line] = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
        expect(await stationOf(line!.id)).toMatchObject({ stationId: base });
        expect(await marksOf(held.id)).toEqual([
          { unitPriceGross: 550, latePeriodName, lateConfirmedBy: null },
        ]);
        if (!early && latePeriodName === null)
          expect(await raiseMovedDish(v, held.id)).toMatchObject({
            status: 400,
            body: { error: { code: "service_zone.offer_not_allowed" } },
          });
      },
    );

    it.each([
      [true, false],
      [false, false],
      [true, true],
      [false, true],
      [true, "cutoff"],
    ] as const)(
      "moves a held Lunch dish without marking it late (from terrace %s, increase %s)",
      async (outside, increase) => {
        at(mondayAt(increase === "cutoff" ? "13:20" : "13:50"));
        const v = await mealVenue();
        const lunch = await lunchId(v);
        const zoneId = outside ? v.diningZone : v.terraceZone;
        const table = await withTransaction(suite.db, async (tx) => {
          await updateMenuPeriod(tx, lunch, {
            zoneMenus: [{ zoneId: v.terraceZone, menuId: v.menus["Breakfast menu"] }],
          });
          await configureZone(tx, { zoneId, departmentId: v.restaurant, orderStart: "table" });
          const { id: stationId } = await createStation(tx, { name: "Kitchen" });
          if (increase === "cutoff")
            await updateMenuPeriod(tx, lunch, {
              lastOrders: [{ kind: "station", stationId, minutes: -30 }],
            });
          for (const zoneId of [v.terraceZone, v.diningZone])
            await setRoutingCell(
              tx,
              { row: { kind: "all" }, zoneId },
              { kind: "station", stationId },
            );
          return createTable(tx, { label: "Destination", zoneId });
        });
        const held = await park(
          v,
          outside ? v.terraceZone : v.diningZone,
          outside ? v.toast.breakfast : v.toast.midday,
        );
        expect(held.status, JSON.stringify(held.body)).toBe(200);
        const moved = await moveHeld(v, held.id, table.id);
        expect((await sentState(held.id)).lines).toEqual([{ sentAt: expect.any(String) }]);
        expect(await marksOf(held.id)).toEqual([
          { unitPriceGross: outside ? 250 : 400, latePeriodName: null, lateConfirmedBy: null },
        ]);
        if (increase) {
          at(mondayAt("13:50"));
          const raised = await raiseMovedDish(v, held.id);
          if (increase === "cutoff") {
            expect(raised).toMatchObject({
              status: 409,
              body: { error: { code: "menu_period.last_orders" } },
            });
            expect(await marksOf(held.id)).toHaveLength(1);
            return;
          }
          expect(raised.status, JSON.stringify(raised.body)).toBe(200);
          expect((await marksOf(held.id)).map((line) => line.unitPriceGross).sort()).toEqual([
            250, 400,
          ]);
          return;
        }
        const { partyId } = moved.body as { partyId: string };
        const revision = async () =>
          (
            await suite.db
              .select({ revision: parties.revision })
              .from(parties)
              .where(eq(parties.id, partyId))
          )[0]!.revision;
        const added = await sendAsTill(v, "POST", `/api/parties/${partyId}/groups`, {
          expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, held.id)),
          expectedPartyRevision: await revision(),
          submissionId: randomUUID(),
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
          groups: [
            {
              lines: [{ menuItemId: outside ? v.toast.midday : v.toast.breakfast, quantity: "1" }],
              release: "hold",
            },
          ],
        });
        expect(added.status, JSON.stringify(added.body)).toBe(200);
        const [group] = (
          added.body as { groups: { id: string; state: string; lineIds: string[] }[] }
        ).groups;
        expect(group!.state).toBe("held");
        expect(await stationOf(group!.lineIds[0]!)).toMatchObject({ firedAt: null });
        const origin = outside ? v.terraceZone : v.diningZone;
        const back = await withTransaction(suite.db, async (tx) => {
          await configureZone(tx, {
            zoneId: origin,
            departmentId: v.restaurant,
            orderStart: "table",
          });
          return createTable(tx, { label: "Origin", zoneId: origin });
        });
        const returned = await sendAsTill(v, "POST", `/api/parties/${partyId}/move`, {
          toTableId: back.id,
          expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, held.id))],
          expectedPartyRevision: await revision(),
        });
        expect(returned.status, JSON.stringify(returned.body)).toBe(200);
        const fired = await sendAsTill(
          v,
          "POST",
          `/api/parties/${partyId}/groups/${group!.id}/fire`,
          {
            submissionId: randomUUID(),
            expectedPartyRevision: await revision(),
          },
        );
        expect(fired.status, JSON.stringify(fired.body)).toBe(200);
        expect(await stationOf(group!.lineIds[0]!)).toMatchObject({ firedAt: expect.any(String) });
        expect(await withTransaction(suite.db, (tx) => linesOf(tx, held.id))).toContainEqual(
          expect.objectContaining({ id: group!.lineIds[0], unitPriceGross: outside ? 400 : 250 }),
        );
        expect((await marksOf(held.id)).map((line) => line.unitPriceGross).sort()).toEqual([
          250, 400,
        ]);
      },
    );

    it.each(["open", "placed"] as const)(
      "is sent when its %s bill moves to a table at 14:05 without asking, marked with no confirmer",
      async (status) => {
        const { v, id } = await parkedAtLunch();
        if (status === "placed")
          await suite.db.update(workingOrders).set({ status }).where(eq(workingOrders.id, id));
        await suite.db
          .update(floorZones)
          .set({ orderStart: "table" })
          .where(eq(floorZones.departmentId, v.restaurant));
        const { id: tableId } = await withTransaction(suite.db, (tx) =>
          createTable(tx, { label: "Late arrival", zoneId: v.diningZone }),
        );
        at(mondayAt("14:05"));
        const moved = await sendAsTill(v, "POST", `/api/bills/${id}/move`, {
          to: { tableId },
          partyId: null,
          otherPartyId: null,
          expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, id))],
          submissionId: randomUUID(),
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        });
        expect(moved.status).toBe(200);
        expect(await sentState(id)).toEqual({
          order: { status },
          lines: [{ sentAt: expect.any(String) }],
        });
        expect(await marksOf(id)).toEqual([
          { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: null },
        ]);
      },
    );

    /** Gives Lunch the Deli takeaway menu in place of the Midday menu its dish was parked from. */
    const replaceLunchMenu = (v: Venue) =>
      withTransaction(suite.db, async (tx) => {
        const periods = await tx
          .select()
          .from(menuPeriods)
          .where(eq(menuPeriods.departmentId, v.restaurant));
        const lunch = periods.find((period) => period.menuId === v.menus["Midday menu"])!;
        await updateMenuPeriod(tx, lunch.id, { menuId: v.menus["Deli takeaway"] });
      });

    it("asks when placed at 14:05 after Lunch's menu was replaced, naming the dish's menu, and marks it once confirmed", async () => {
      const { v, printerId, id, lineId } = await parkedAtLunch();
      at(mondayAt("14:05"));
      await replaceLunchMenu(v);
      expect(await place(v, id)).toEqual({
        status: 409,
        body: {
          error: {
            code: "menu_period.ended",
            params: {
              departmentId: v.restaurant,
              menus: [{ menuId: v.menus["Midday menu"], periodName: "Midday menu" }],
              menuItemIds: [v.toast.midday],
              needsManager: false,
              stations: expect.any(Array),
              timeZone: "Europe/Madrid",
              workingOrderLineIds: [lineId],
            },
          },
        },
      });
      expect(await sentState(id)).toEqual({ order: { status: "open" }, lines: [{ sentAt: null }] });
      expect(await printed(printerId)).toEqual([]);
      const placed = await place(v, id, { lateSend: { menuIds: [v.menus["Midday menu"]] } });
      expect(placed).toEqual({ status: 200, body: { id, status: "placed" } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Midday menu", lateConfirmedBy: v.personId },
      ]);
      expect(await latePeriodIdsOf(id)).toMatchObject([{ latePeriodId: null }]);
    });

    it("is marked with no confirmer when paid at 14:05 after Lunch's menu was replaced", async () => {
      const { v, id } = await parkedAtLunch();
      at(mondayAt("14:05"));
      await replaceLunchMenu(v);
      const paid = await payHeldCash(v, id, "4.00");
      expect(paid.status).toBe(200);
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: "Midday menu", lateConfirmedBy: null },
      ]);
    });

    it("is placed at 19:30 without asking after Lunch's menu was replaced, while Dinner sells the Toast", async () => {
      const { v, id } = await parkedAtLunch();
      at(mondayAt("19:30"));
      await replaceLunchMenu(v);
      expect(await place(v, id)).toEqual({ status: 200, body: { id, status: "placed" } });
      expect(await marksOf(id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
    });

    it("is not judged late at 13:55 after its zone moved to a department not selling its menu, while its own Lunch runs", async () => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      const held = await park(v, v.terraceZone, v.toast.midday);
      expect(held.status).toBe(200);
      at(mondayAt("13:55"));
      await withTransaction(suite.db, async (tx) => {
        await configureZone(tx, { zoneId: v.terraceZone, departmentId: v.deli });
        await lateUnsentDishes(tx, held.id, await unsentDishLines(tx, held.id), "mark");
      });
      expect(await marksOf(held.id)).toEqual([
        { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
      ]);
    });

    it.each([
      ["its own department's Lunch", true, "Lunch"],
      ["its menu, its own department being gone,", false, "Midday menu"],
    ])(
      "is marked after %s at 14:05 when its zone moved to a department not selling its menu",
      async (_, ownActive, periodName) => {
        at(mondayAt("13:50"));
        const v = await mealVenue();
        const held = await park(v, v.terraceZone, v.toast.midday);
        expect(held.status).toBe(200);
        at(mondayAt("14:05"));
        await withTransaction(suite.db, async (tx) => {
          await configureZone(tx, { zoneId: v.terraceZone, departmentId: v.deli });
          if (!ownActive)
            await tx
              .update(departments)
              .set({ active: false })
              .where(eq(departments.id, v.restaurant));
          await lateUnsentDishes(tx, held.id, await unsentDishLines(tx, held.id), "mark");
        });
        expect(await marksOf(held.id)).toEqual([
          { unitPriceGross: 400, latePeriodName: periodName, lateConfirmedBy: null },
        ]);
      },
    );

    it("records the agreed period from the dish's original department after its zone moves", async () => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      const held = await park(v, v.terraceZone, v.toast.midday);
      expect(held.status).toBe(200);
      at(mondayAt("14:05"));
      await withTransaction(suite.db, async (tx) => {
        await configureZone(tx, { zoneId: v.terraceZone, departmentId: v.deli });
        await lateUnsentDishes(tx, held.id, await unsentDishLines(tx, held.id), {
          ask: { menuIds: new Set([v.menus["Midday menu"]]), confirm: async () => v.personId },
        });
      });
      expect(await latePeriodIdsOf(held.id)).toMatchObject([{ latePeriodId: await lunchId(v) }]);
    });

    it.each([
      ["before Tuesday's Lunch", [1, 2]],
      ["with no period on Tuesday", [1]],
    ])(
      "parked at Lunch on Monday is placed on Tuesday at 10:00 %s without asking, unmarked, and reaches its station",
      async (_, weekdays) => {
        const { v, printerId, id } = await parkedAtLunch(undefined, undefined, weekdays);
        at(new Date("2026-10-06T10:00:00+02:00"));
        // Only a box whose time is not confirmed still sends an order opened on an earlier day.
        v.cfg.clockUnconfirmed = () => true;
        expect(await place(v, id)).toEqual({ status: 200, body: { id, status: "placed" } });
        expect(await marksOf(id)).toEqual([
          { unitPriceGross: 400, latePeriodName: null, lateConfirmedBy: null },
        ]);
        expect((await sentState(id)).lines).toEqual([{ sentAt: expect.any(String) }]);
        expect(await printed(printerId)).toEqual([expect.not.stringContaining("**")]);
      },
    );

    it("marks the extras stored with a dish parked at 13:50 and placed confirmed at 14:05", async () => {
      at(mondayAt("13:50"));
      const v = await mealVenue();
      const { extraId, listId } = await butterOnMiddayToast(v);
      const held = await parkWith(v, v.toast.midday, {
        lines: [
          {
            menuItemId: v.toast.midday,
            quantity: "1",
            extras: [{ listId, picks: [{ productId: extraId, quantity: 1 }] }],
          },
        ],
      });
      expect(held.status).toBe(200);
      at(mondayAt("14:05"));
      const placed = await place(v, held.id, { lateSend: { menuIds: [v.menus["Midday menu"]] } });
      expect(placed).toEqual({ status: 200, body: { id: held.id, status: "placed" } });
      expect(await marksOf(held.id)).toEqual(
        expect.arrayContaining([
          { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
          { unitPriceGross: 50, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
        ]),
      );
      expect(await marksOf(held.id)).toHaveLength(2);
    });

    it("asks at Place for an extra added at 14:10 to a dish confirmed late at 14:05, and marks the extra once confirmed", async () => {
      at(mondayAt("14:05"));
      const v = await mealVenue();
      const { extraId, listId } = await butterOnMiddayToast(v);
      const lateSend = { lateSend: { menuIds: [v.menus["Midday menu"]] } };
      const held = await parkWith(v, v.toast.midday, lateSend);
      expect(held.status).toBe(200);
      at(mondayAt("14:10"));
      const read = await sendAsTill(v, "GET", `/api/working-orders/${held.id}`);
      const order = read.body as {
        revision: number;
        lines: { workingOrderLineId: string; menuItemId: string; quantity: string }[];
      };
      const dishId = order.lines[0]!.workingOrderLineId;
      const added = await sendAsTill(v, "PUT", `/api/working-orders/${held.id}`, {
        dining: "eat_in",
        revision: order.revision,
        lines: order.lines.map(({ workingOrderLineId, menuItemId, quantity }) => ({
          workingOrderLineId,
          menuItemId,
          quantity,
          extras: [{ listId, picks: [{ productId: extraId, quantity: 1 }] }],
        })),
      });
      expect(added.status).toBe(200);
      const asked = await place(v, held.id);
      expect(asked).toMatchObject({
        status: 409,
        body: {
          error: {
            code: "menu_period.ended",
            params: {
              menus: [{ menuId: v.menus["Midday menu"], periodName: "Lunch" }],
              workingOrderLineIds: [dishId],
            },
          },
        },
      });
      expect((await sentState(held.id)).lines).toEqual([{ sentAt: null }, { sentAt: null }]);
      const placed = await place(v, held.id, lateSend);
      expect(placed).toEqual({ status: 200, body: { id: held.id, status: "placed" } });
      expect(await marksOf(held.id)).toEqual(
        expect.arrayContaining([
          { unitPriceGross: 400, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
          { unitPriceGross: 50, latePeriodName: "Lunch", lateConfirmedBy: v.personId },
        ]),
      );
      expect(await marksOf(held.id)).toHaveLength(2);
    });
  });
});

describe("GET /api/menu-state", () => {
  const defaultMenu = async (v: Venue, query: string) => {
    const answer = await sendAsTill(v, "GET", `/api/menu-state${query}`);
    expect(answer.status).toBe(200);
    return answer.body.defaultMenuId;
  };

  it("distinguishes a first menu published elsewhere from no publication on all three reads", async () => {
    const till = await provisionSignedInTill(suite.db, {
      taxId: nextNif(),
      dayCutover: "05:00",
      seed: async (tx) => {
        const departmentId = await createBareDepartment(tx, "Bar", MONDAY_10_00);
        const { id: startingZoneId } = await createServiceZone(tx, {
          name: "Bar",
          departmentId,
          orderStart: "counter",
        });
        const { id: menuId } = await createMenu(tx, { name: "Lunch" });
        const product = await createProduct(tx, {
          categoryId: null,
          name: "Soup",
          pricingUnit: "each",
          unitPrice: "3.00",
        });
        await addProductToMenu(tx, { menuId, productId: product.id });
        return { departmentId, startingZoneId, menuId };
      },
    });
    const checkEmptyZone = async (hasPublishedMenu: boolean) => {
      for (const route of [
        "/api/default-service-zone/offers",
        `/api/service-zones/${till.startingZoneId}/offers`,
        `/api/menu-state?zoneId=${till.startingZoneId}`,
      ]) {
        const answer = await rawSendAsTill(till, "GET", route);
        expect(answer, route).toMatchObject({
          status: 200,
          body: { menus: [], service: { hasPublishedMenu } },
        });
      }
    };
    await checkEmptyZone(false);
    await withTransaction(suite.db, async (tx) => {
      const departmentId = await createBareDepartment(tx, "Dining", MONDAY_10_00);
      const zone = await createServiceZone(tx, { name: "Dining", departmentId });
      await publishWorkingMenu(tx, till.menuId);
      await offerMenuThroughZone(tx, zone.id, till.menuId, { makeDefault: true });
    });
    await checkEmptyZone(true);
  });

  it("names the zone's default menu at the moment it is read", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_10_00);
    expect(await defaultMenu(v, `?zoneId=${v.barZone}`)).toBe(v.menus["Breakfast menu"]);
    expect(await defaultMenu(v, `?zoneId=${v.diningZone}`)).toBe(v.menus["Breakfast menu"]);
    vi.setSystemTime(MONDAY_12_30);
    expect(await defaultMenu(v, `?zoneId=${v.barZone}`)).toBe(v.menus["Midday menu"]);
  });

  it("names the starting zone's default when no zone is asked for", async () => {
    const v = await setupVenue({ timetable: true });
    at(MONDAY_10_00);
    expect(await defaultMenu(v, "")).toBe(v.menus["Breakfast menu"]);
  });
});

describe("menu-state follows department service periods", () => {
  const setupPeriods = async () => {
    const v = await setupVenue({ timetable: true });
    await withTransaction(suite.db, async (tx) => {
      const lunch = await saveMenuPeriod(tx, v.restaurant, {
        name: "Lunch",
        menuId: v.menus["Midday menu"],
        staffMenuIds: [v.menus["Drinks menu"]],
      });
      const afternoon = await saveMenuPeriod(tx, v.restaurant, {
        name: "Afternoon",
        menuId: v.menus["Coffee menu"],
        staffMenuIds: [],
      });
      const night = await saveMenuPeriod(tx, v.restaurant, {
        name: "Night",
        menuId: v.menus["Breakfast menu"],
        staffMenuIds: [],
      });
      await replaceMenuWeek(
        tx,
        v.restaurant,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [
            slot(lunch.id, "12:00", "14:00"),
            slot(afternoon.id, "14:00", "19:00"),
            slot(night.id, "21:00", "03:00"),
          ],
        })),
        MONDAY_10_00,
        1,
      );
    });
    return v;
  };

  it.each([
    ["2026-10-09T11:59:00Z", "Lunch", "Midday menu"],
    ["2026-10-09T12:00:00Z", "Afternoon", "Coffee menu"],
    ["2026-10-10T00:30:00Z", "Night", "Breakfast menu"],
  ] as const)("reports the running department period at %s", async (instant, periodName, menu) => {
    const v = await setupPeriods();
    at(new Date(instant));
    for (const query of ["", `?zoneId=${v.barZone}`, `?zoneId=${v.diningZone}`]) {
      const answer = await sendAsTill(v, "GET", `/api/menu-state${query}`);
      expect(answer.status).toBe(200);
      expect(answer.body).toMatchObject({
        defaultMenuId: v.menus[menu],
        service: { open: true, periodName },
        menus: expect.arrayContaining([
          {
            menuId: v.menus[menu],
            versionId: v.versions[menu],
            pricingMenuId: v.menus[menu],
            orderable: true,
            endedPeriodName: null,
          },
        ]),
        unavailable: { products: [], optionLabels: [] },
      });
    }
  });

  it("reports a closed department without choosing an all-day default", async () => {
    const v = await setupPeriods();
    at(new Date("2026-10-09T18:00:00Z"));
    const answer = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.barZone}`);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      defaultMenuId: null,
      service: { open: false, zoneOpen: true, periodName: null, periodOccurrenceKey: null },
    });
    expect(answer.body.menus).toEqual([
      {
        menuId: v.menus["Coffee menu"],
        versionId: v.versions["Coffee menu"],
        orderable: false,
        endedPeriodName: "Afternoon",
        pricingMenuId: v.menus["Coffee menu"],
      },
      {
        menuId: v.menus["Midday menu"],
        versionId: v.versions["Midday menu"],
        orderable: false,
        endedPeriodName: "Lunch",
        pricingMenuId: v.menus["Midday menu"],
      },
      {
        menuId: v.menus["Breakfast menu"],
        versionId: v.versions["Breakfast menu"],
        orderable: false,
        endedPeriodName: null,
      },
      {
        menuId: v.menus["Drinks menu"],
        versionId: v.versions["Drinks menu"],
        orderable: false,
        endedPeriodName: "Lunch",
        pricingMenuId: v.menus["Midday menu"],
      },
    ]);
  });
  it.each([
    ["2026-10-09T11:59:00Z", "Midday menu", "Drinks menu", "Lunch"],
    ["2026-10-09T12:00:00Z", "Coffee menu", null, "Afternoon"],
  ] as const)(
    "never falls back to another period after %s loses its customer menu",
    async (instant, inactive, fallback, periodName) => {
      const v = await setupPeriods();
      await withTransaction(suite.db, (tx) => deactivateMenu(tx, v.menus[inactive]));
      at(new Date(instant));
      const answer = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.diningZone}`);
      expect(answer.status).toBe(200);
      expect(answer.body).toMatchObject({
        defaultMenuId: fallback === null ? null : v.menus[fallback],
        service: { open: true, periodName },
      });
    },
  );

  it("reports open service when the venue clock cannot be read", async () => {
    const v = await setupPeriods();
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"not/a-zone"}) where module = 'business_day'`,
    );
    at(new Date("2026-10-09T18:00:00Z"));
    const answer = await sendAsTill(v, "GET", `/api/menu-state?zoneId=${v.diningZone}`);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      defaultMenuId: null,
      service: { open: true, zoneOpen: true, periodName: null, periodOccurrenceKey: null },
    });
  });
});

describe("kitchen routing for current and confirmed late dishes", () => {
  /** Cocktails' Every zone cell: Upstairs bar; Lunch (12:00–14:00) → Downstairs bar; Afternoon
   * (14:00–19:00) has no line. Each station has its own printer. */
  async function cocktailVenue() {
    const v = await mealVenue();
    await suite.db
      .update(floorZones)
      .set({ orderStart: "table" })
      .where(eq(floorZones.departmentId, v.restaurant));
    const setup = await withTransaction(suite.db, async (tx) => {
      const periods = await tx
        .select()
        .from(menuPeriods)
        .where(eq(menuPeriods.departmentId, v.restaurant));
      const lunch = periods.find((period) => period.name === "Lunch")!;
      const dinner = periods.find((period) => period.name === "Dinner")!;
      const afternoon = (
        await saveMenuPeriod(tx, v.restaurant, {
          name: "Afternoon",
          menuId: v.menus["Drinks menu"],
          staffMenuIds: [],
        })
      ).id;
      await replaceMenuWeek(
        tx,
        v.restaurant,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots:
            weekday === 1
              ? [
                  slot(lunch.id, "12:00", "14:00"),
                  slot(afternoon, "14:00", "19:00"),
                  slot(dinner.id, "19:00", "23:00"),
                ]
              : [],
        })),
        MONDAY_10_00,
        1,
      );
      const cocktails = (await createCategory(tx, { name: "Cocktails" })).id;
      const mojito = await createProduct(tx, {
        categoryId: cocktails,
        name: "Mojito",
        pricingUnit: "each",
        unitPrice: "8.00",
      });
      const offer = (
        await addProductToMenu(tx, { menuId: v.menus["Midday menu"], productId: mojito.id })
      ).id;
      await publishWorkingMenu(tx, v.menus["Midday menu"]);
      const stationWithPrinter = async (name: string) => {
        const stationId = (await createStation(tx, { name })).id;
        const printerId = (
          await createPrinter(tx, {
            name: `${name} printer`,
            transport: "cloud_poll",
            pollId: randomUUID(),
          })
        ).id;
        await attachPrinterToStation(tx, { stationId, printerId });
        return { stationId, printerId };
      };
      const upstairs = await stationWithPrinter("Upstairs bar");
      const downstairs = await stationWithPrinter("Downstairs bar");
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: cocktails }, zoneId: null },
        { kind: "station", stationId: upstairs.stationId },
      );
      const [cell] = await tx
        .select({ id: routingCells.id })
        .from(routingCells)
        .where(eq(routingCells.categoryId, cocktails));
      await tx
        .insert(routingCellPeriods)
        .values({ cellId: cell!.id, periodId: lunch.id, stationId: downstairs.stationId });
      const table = await createTable(tx, { label: "Cocktail table", zoneId: v.diningZone });
      return { offer, mojito: mojito.id, upstairs, downstairs, lunch: lunch.id, tableId: table.id };
    });
    const seated = await sendAsTill(v, "POST", `/api/tables/${setup.tableId}/seat`, {
      guestCount: 2,
    });
    expect(seated.status).toBe(200);
    const { partyId, tabId } = seated.body as { partyId: string; tabId: string };
    return { v, ...setup, partyId, tabId };
  }

  const partyRevision = async (partyId: string) =>
    (
      await suite.db
        .select({ revision: parties.revision })
        .from(parties)
        .where(eq(parties.id, partyId))
    )[0]!.revision;

  const printed = async (printerId: string) =>
    (
      await suite.db
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.printerId, printerId))
    ).map((job) => decodeTicket(job.payload));

  it("makes a cocktail sent during Lunch Downstairs, and keeps one sent held in Lunch there when released after Lunch", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    const submit = async (release: "fire" | "hold") => {
      const answer = await sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(c.partyId),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        groups: [{ lines: [{ menuItemId: c.offer, quantity: "1" }], release }],
      });
      expect(answer.status).toBe(200);
      return (answer.body as { groups: { id: string; lineIds: string[] }[] }).groups[0]!;
    };

    const fired = await submit("fire");
    expect(await stationOf(fired.lineIds[0]!)).toMatchObject({
      stationId: c.downstairs.stationId,
    });

    expect(await printed(c.downstairs.printerId)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Cocktail table · ${kitchenTicketWords("es").order} 1 +13:00\nDownstairs bar\n${kitchenTicketWords("es").group} 1\nMojito × 1\n$`,
        ),
      ),
    ]);

    at(mondayAt("13:55"));
    const held = await submit("hold");
    expect(await stationOf(held.lineIds[0]!)).toEqual({
      stationId: c.downstairs.stationId,
      firedAt: null,
    });

    at(mondayAt("14:10"));
    const before = (await printed(c.downstairs.printerId)).length;
    const released = await sendAsTill(
      c.v,
      "POST",
      `/api/parties/${c.partyId}/groups/${held.id}/fire`,
      {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(c.partyId),
      },
    );
    expect(released.status).toBe(200);
    expect(await stationOf(held.lineIds[0]!)).toEqual({
      stationId: c.downstairs.stationId,
      firedAt: mondayAt("14:10").toISOString(),
    });
    expect((await printed(c.downstairs.printerId)).slice(before)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Cocktail table · ${kitchenTicketWords("es").order} 1 +14:10\nDownstairs bar\n${kitchenTicketWords("es").group} 2\nMojito × 1\n$`,
        ),
      ),
    ]);
    expect(await printed(c.upstairs.printerId)).toEqual([]);
  });

  it("makes a table's cocktail confirmed late at 14:05 at Lunch's Downstairs bar", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    at(mondayAt("14:05"));
    const answer = await sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(c.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: c.offer, quantity: "1" }], release: "fire" }],
      lateSend: { menuIds: [c.v.menus["Midday menu"]] },
    });
    expect(answer.status).toBe(200);
    const fired = (answer.body as { groups: { lineIds: string[] }[] }).groups[0]!;
    expect(await stationOf(fired.lineIds[0]!)).toMatchObject({ stationId: c.downstairs.stationId });
    expect(await marksOf(c.tabId)).toEqual([
      { unitPriceGross: 800, latePeriodName: "Lunch", lateConfirmedBy: c.v.personId },
    ]);
    expect(await printed(c.downstairs.printerId)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Cocktail table · ${kitchenTicketWords("es").order} 1 +14:05\nDownstairs bar\n${kitchenTicketWords("es").group} 1\n${lunchMark}\nMojito × 1\n$`,
        ),
      ),
    ]);
    expect(await printed(c.upstairs.printerId)).toEqual([]);
  });

  it("on a special day whose own hours run Dinner over Lunch's time, with no zone hours of its own, the stations' week and a sent cocktail both name the Upstairs bar", async () => {
    const date = "2026-10-12";
    at(new Date(`${date}T13:00:00+02:00`));
    const c = await cocktailVenue();
    const dinnerOffer = await withTransaction(suite.db, async (tx) => {
      const dinner = (
        await tx.select().from(menuPeriods).where(eq(menuPeriods.departmentId, c.v.restaurant))
      ).find((period) => period.name === "Dinner")!;
      const offer = (await addProductToMenu(tx, { menuId: dinner.menuId, productId: c.mojito })).id;
      await publishWorkingMenu(tx, dinner.menuId);
      await saveSpecialDay(
        tx,
        null,
        {
          name: "Early dinner",
          repeatsYearly: false,
          dates: [{ date, closedAllDay: false }],
          paint: [
            {
              departmentId: c.v.restaurant,
              date,
              ranges: [{ periodId: dinner.id, startsAt: "12:00", endsAt: "16:00" }],
            },
          ],
        },
        MONDAY_10_00,
        1,
      );
      const week = async (stationId: string) =>
        (await stationServiceTimes(tx, stationId, date, date)).days[0]!.departments;
      expect(await week(c.upstairs.stationId)).toEqual([
        {
          departmentId: c.v.restaurant,
          ranges: [
            { periodId: dinner.id, startsAt: "12:00", endsAt: "16:00" },
            { periodId: dinner.id, startsAt: "19:00", endsAt: "23:00" },
          ],
        },
      ]);
      expect(await week(c.downstairs.stationId)).toEqual([]);
      return offer;
    });

    const answer = await sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(c.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: dinnerOffer, quantity: "1" }], release: "fire" }],
    });
    expect(answer.status).toBe(200);
    const fired = (answer.body as { groups: { lineIds: string[] }[] }).groups[0]!;
    expect(await stationOf(fired.lineIds[0]!)).toMatchObject({ stationId: c.upstairs.stationId });
    expect(await printed(c.upstairs.printerId)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Cocktail table · ${kitchenTicketWords("es").order} 1 +13:00\nUpstairs bar\n${kitchenTicketWords("es").group} 1\nMojito × 1\n$`,
        ),
      ),
    ]);
    expect(await printed(c.downstairs.printerId)).toEqual([]);
  });

  /** The venue's tickets print in its Spanish locale; the mark's words come from the table. */
  const lunchMark = `\\*\\* ${KITCHEN_LATE_SEND_WORDS.es.mark.toLocaleUpperCase("es")} \\*\\*`;

  const lateGroup = async (
    c: Awaited<ReturnType<typeof cocktailVenue>>,
    release: "fire" | "hold",
  ) => {
    const answer = await sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(c.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: c.offer, quantity: "1" }], release }],
      lateSend: { menuIds: [c.v.menus["Midday menu"]] },
    });
    expect(answer.status).toBe(200);
    return (answer.body as { groups: { id: string; lineIds: string[] }[] }).groups[0]!;
  };

  it("prints the mark above a dish confirmed late on its station's ticket", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    at(mondayAt("14:05"));
    await lateGroup(c, "fire");
    expect(await printed(c.downstairs.printerId)).toEqual([
      expect.stringMatching(
        new RegExp(`\\n${kitchenTicketWords("es").group} 1\\n${lunchMark}\\nMojito × 1\\n$`),
      ),
    ]);
  });

  /** The Garnish category sends Mint Downstairs, or Upstairs under Lunch's rule. */
  const mintExtra = async (c: Awaited<ReturnType<typeof cocktailVenue>>) => {
    const read = await sendAsTill(c.v, "GET", `/api/service-zones/${c.v.diningZone}/offers`);
    const mojito = (read.body.offers as { id: string; productId: string }[]).find(
      (offer) => offer.id === c.offer,
    )!;
    return withTransaction(suite.db, async (tx) => {
      const garnish = (await createCategory(tx, { name: "Garnish" })).id;
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: garnish }, zoneId: null },
        { kind: "station", stationId: c.downstairs.stationId },
      );
      const [cell] = await tx
        .select({ id: routingCells.id })
        .from(routingCells)
        .where(eq(routingCells.categoryId, garnish));
      await tx.insert(routingCellPeriods).values({
        cellId: cell!.id,
        periodId: c.lunch,
        stationId: c.upstairs.stationId,
      });
      const mint = await createProduct(tx, {
        categoryId: garnish,
        name: "Mint",
        pricingUnit: "each",
        unitPrice: "0.50",
      });
      const list = await createExtraList(
        tx,
        {
          name: "Garnishes",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [{ productId: mint.id, maxQuantity: 1, preselected: false, price: "0.50" }],
        },
        SIGNED_IN_TILL_LOCALE,
      );
      await writeProductModifiers(tx, mojito.productId, [{ kind: "extras", id: list.id }]);
      await publishWorkingMenu(tx, c.v.menus["Midday menu"]);
      return { listId: list.id, mintId: mint.id };
    });
  };

  it("checks a late drink at Lunch's bar and its extra at the other bar", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    const { listId, mintId } = await mintExtra(c);
    const deviceId = c.v.cookie.split("; ")[1]!.split("=")[1]!.split(".")[0]!;
    await suite.db
      .update(devices)
      .set({ madeHereStationIds: [c.downstairs.stationId] })
      .where(eq(devices.id, deviceId));
    const held = await park(c.v, c.v.diningZone, c.offer);
    expect(held.status, JSON.stringify(held.body)).toBe(200);
    const [stored] = await withTransaction(suite.db, (tx) => linesOf(tx, held.id));
    at(mondayAt("14:05"));
    const ask = (withMint: boolean) =>
      sendAsTill(c.v, "POST", "/api/dead-ends/sale", {
        step: "place",
        zoneId: c.v.diningZone,
        lines: [
          {
            menuItemId: c.offer,
            quantity: "1",
            ...(withMint
              ? { extras: [{ listId, picks: [{ productId: mintId, quantity: 1 }] }] }
              : {}),
          },
        ],
      });
    expect(await ask(false)).toMatchObject({ status: 200, body: { needsPreparation: false } });
    expect(await ask(true)).toMatchObject({ status: 200, body: { needsPreparation: true } });
    expect(
      await sendAsTill(c.v, "POST", "/api/dead-ends/sale", {
        step: "place",
        workingOrderId: held.id,
        lines: [{ workingOrderLineId: stored!.id, menuItemId: c.offer, quantity: "1" }],
      }),
    ).toMatchObject({ status: 200, body: { needsPreparation: false } });
  });

  const lateMintGroup = async (
    c: Awaited<ReturnType<typeof cocktailVenue>>,
    { listId, mintId }: { listId: string; mintId: string },
  ) =>
    sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(c.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        {
          lines: [
            {
              menuItemId: c.offer,
              quantity: "1",
              extras: [{ listId, picks: [{ productId: mintId, quantity: 1 }] }],
            },
          ],
          release: "fire",
        },
      ],
      lateSend: { menuIds: [c.v.menus["Midday menu"]] },
    });

  it("prints the mark on the own station's ticket of an extra on a dish confirmed late", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    const { listId, mintId } = await mintExtra(c);
    at(mondayAt("14:05"));
    const answer = await lateMintGroup(c, { listId, mintId });
    expect(answer.status).toBe(200);
    expect(await printed(c.upstairs.printerId)).toEqual([
      expect.stringMatching(
        new RegExp(`\\n${kitchenTicketWords("es").group} 1\\n${lunchMark}\\nMint × 1\\n`),
      ),
    ]);
  });

  it("lists a dish confirmed late in its station's queue with afterPeriod, and an unmarked one without it", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    const onTime = await sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(c.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: c.offer, quantity: "1" }], release: "fire" }],
    });
    expect(onTime.status).toBe(200);
    at(mondayAt("14:05"));
    await lateGroup(c, "fire");
    const queueItems = async (stationId: string) => {
      const read = await sendAsTill(c.v, "GET", `/api/stations/${stationId}/queue`);
      expect(read.status).toBe(200);
      return (read.body as { items: { items: Record<string, unknown>[] }[] }).items.flatMap(
        (group) => group.items,
      );
    };
    const items = await queueItems(c.downstairs.stationId);
    expect(items).toHaveLength(2);
    const late = items.find((item) => item.afterPeriod === "Lunch");
    const unmarked = items.find((item) => !Object.hasOwn(item, "afterPeriod"));
    expect(late).toMatchObject({ name: "Mojito", afterPeriod: "Lunch" });
    expect(late).not.toHaveProperty("afterPeriodUnasked");
    expect(unmarked).toMatchObject({ name: "Mojito" });
    expect(unmarked).not.toHaveProperty("afterPeriod");
    expect(await queueItems(c.upstairs.stationId)).toEqual([]);
  });

  it("prints the mark on the FIRE paper of a dish confirmed late and sent on hold", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    at(mondayAt("14:05"));
    const held = await lateGroup(c, "hold");
    const before = (await printed(c.downstairs.printerId)).length;
    at(mondayAt("14:10"));
    const released = await sendAsTill(
      c.v,
      "POST",
      `/api/parties/${c.partyId}/groups/${held.id}/fire`,
      { submissionId: randomUUID(), expectedPartyRevision: await partyRevision(c.partyId) },
    );
    expect(released.status).toBe(200);
    expect((await printed(c.downstairs.printerId)).slice(before)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^Cocktail table · ${kitchenTicketWords("es").order} 1 +14:10\nDownstairs bar\n${kitchenTicketWords("es").group} 1\n${lunchMark}\nMojito × 1\n$`,
        ),
      ),
    ]);
  });

  const stationQueue = async (c: Awaited<ReturnType<typeof cocktailVenue>>, stationId: string) => {
    const read = await sendAsTill(c.v, "GET", `/api/stations/${stationId}/queue`);
    expect(read.status).toBe(200);
    return (read.body as { items: { items: Record<string, unknown>[] }[] }).items.flatMap(
      (group) => group.items,
    );
  };

  it("releases a dish confirmed late to the agreed station's replacement after it closes", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    at(mondayAt("14:05"));
    const held = await lateGroup(c, "hold");
    const releaseAt = mondayAt("14:10");
    const fallback = await withTransaction(suite.db, async (tx) => {
      const { id } = await createStation(tx, { name: "Service bar" });
      await closeStationForToday(
        tx,
        c.downstairs.stationId,
        id,
        releaseAt,
        await seedActivityActor(tx),
      );
      return id;
    });
    at(releaseAt);
    const released = await sendAsTill(
      c.v,
      "POST",
      `/api/parties/${c.partyId}/groups/${held.id}/fire`,
      { submissionId: randomUUID(), expectedPartyRevision: await partyRevision(c.partyId) },
    );
    expect(released.status).toBe(200);
    expect(await stationQueue(c, fallback)).toEqual([
      expect.objectContaining({
        name: "Mojito",
        afterPeriod: "Lunch",
        firedAt: expect.any(String),
      }),
    ]);
  });

  it("releases a held dish that needed no preparation under its agreed period", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    await withTransaction(suite.db, (tx) =>
      tx
        .update(routingCellPeriods)
        .set({ stationId: null, noPreparation: true })
        .where(eq(routingCellPeriods.periodId, c.lunch)),
    );
    at(mondayAt("14:05"));
    const held = await lateGroup(c, "hold");
    const lineId = held.lineIds[0]!;
    const sentAt = () =>
      suite.db
        .select({ sentAt: workingOrderLines.sentAt })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, lineId));
    expect(await sentAt()).toEqual([{ sentAt: null }]);
    expect(await stationOf(lineId)).toBeUndefined();

    at(mondayAt("14:10"));
    const released = await sendAsTill(
      c.v,
      "POST",
      `/api/parties/${c.partyId}/groups/${held.id}/fire`,
      { submissionId: randomUUID(), expectedPartyRevision: await partyRevision(c.partyId) },
    );
    expect(released.status).toBe(200);
    expect(await sentAt()).toEqual([{ sentAt: mondayAt("14:10").toISOString() }]);
    expect(await stationOf(lineId)).toBeUndefined();
  });

  it("lists an agreed late extra added to a sent dish in the extra's own station queue", async () => {
    at(mondayAt("13:00"));
    const c = await cocktailVenue();
    await withTransaction(suite.db, (tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "product", productId: c.mojito }, zoneId: null },
        { kind: "station", stationId: c.downstairs.stationId },
      ),
    );
    const { listId, mintId } = await mintExtra(c);
    const onTime = await sendAsTill(c.v, "POST", `/api/parties/${c.partyId}/groups`, {
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, c.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(c.partyId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: c.offer, quantity: "1" }], release: "fire" }],
    });
    expect(onTime.status).toBe(200);
    at(mondayAt("14:05"));
    const read = await sendAsTill(c.v, "GET", `/api/working-orders/${c.tabId}`);
    const revision = (read.body as { revision: number }).revision;
    const answer = await sendAsTill(c.v, "PUT", `/api/working-orders/${c.tabId}/lines/1`, {
      portionLineNos: [],
      revision,
      extras: [{ listId, picks: [{ productId: mintId, quantity: 1 }] }],
      lateSend: { menuIds: [c.v.menus["Midday menu"]] },
    });
    expect(answer.status).toBe(200);
    expect(await stationQueue(c, c.upstairs.stationId)).toEqual([
      expect.objectContaining({ name: "Mint", afterPeriod: "Lunch" }),
    ]);
  });
});

const sendAsTill: typeof rawSendAsTill = async (till, method, path, body) =>
  rawSendAsTill(
    till,
    method,
    path,
    (await observedDraftCommandBody(
      suite.db,
      method,
      path,
      await observedOrderWriteBody(suite.db, method, path, body),
    )) as object | undefined,
  );

async function payHeldCash(v: SignedInTill, id: string, applied: string) {
  const path = `/api/working-orders/${id}/payments`;
  const body = await observedPaymentBody(suite.db, path, {
    dining: "eat_in",
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "5.00",
    applied,
    tip: "0.00",
  });
  return sendAsTill(v, "POST", path, body as object);
}
