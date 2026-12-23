import { decimal } from "@waitron/shared";
import { menuItems } from "@waitron/menu";
import { and, eq } from "drizzle-orm";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  type Transaction,
  menuPeriods,
  collectionSchedule,
  saveSettings,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createMenu, setTakeawayVatRate, updateProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  COLLECTION_SETTINGS,
  updateMenuPeriod,
  replaceZoneClosedWeek,
  readBusinessDayScheduleRevision,
  readCollectionTimes,
  replaceMenuWeek,
  resolveZoneContext,
  saveMenuPeriod,
  setRoutingCell,
} from "@waitron/venue-service";
import { provisionBillVenue } from "./testing/bill-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { collectionPricing } from "./collection-pricing.js";
import {
  checkCollectionAt,
  checkCollectionOrder,
  createCollectionOrder,
} from "./collection-order.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { parseSetMenuWireLines } from "./set-menu-wire-lines.js";
import { issueMoment } from "./issue-moment.js";
import { priceStoredOrderForIssuance } from "./stored-order-lines.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function lunch() {
  const venue = await provisionBillVenue(suite.db);
  return withTransaction(suite.db, async (tx) => {
    const { zoneId, menuId } = await offerProducts(tx);
    const { departmentId } = await resolveZoneContext(tx, zoneId);
    const inPerson = await createMenu(tx, { name: "In person" });
    const [always] = await tx
      .select()
      .from(menuPeriods)
      .where(and(eq(menuPeriods.departmentId, departmentId), eq(menuPeriods.menuId, menuId)));
    await updateMenuPeriod(tx, always!.id, { menuId: inPerson.id, staffMenuIds: [] });
    const period = await saveMenuPeriod(tx, departmentId, {
      name: "Lunch",
      menuId: inPerson.id,
      onlineMenu: { menuId },
      staffMenuIds: [],
      lastOrders: [{ kind: "no_preparation", minutes: -15 }],
    });
    const at = (time: string) => new Date(`2026-10-05T${time}:00+02:00`);
    const wantedAt = at("14:55");
    await replaceMenuWeek(
      tx,
      departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        slots: [{ periodId: period.id, startsAt: "12:00", endsAt: "15:00" }],
      })),
      wantedAt,
      await readBusinessDayScheduleRevision(tx),
    );
    const read = (tx: Transaction, wanted: Date, current = at("08:00"), preparationMinutes = 11) =>
      collectionPricing(tx, zoneId, { wantedAt: wanted, preparationMinutes, now: false }, current);
    const guest = { name: "Sam", email: "sam@example.org", language: "en" };
    return { venue, zoneId, menuId, period, read, at, wantedAt, guest };
  });
}

it("charges the online Lunch set price and takeaway rate when ordered before opening", async () => {
  const { venue, zoneId, menuId, read, wantedAt, guest } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    const steak = (await read(tx, wantedAt))!.offers.offers.find(
      (offer) => offer.id === venue.offerFor("Steak"),
    )!;
    await setTakeawayVatRate(tx, steak.productId, "21.00");
    const set = await setMenuOnFullMenu(tx, menuId, steak.productId);
    const id = randomUUID();
    await createCollectionOrder(
      tx,
      venue.cfg,
      id,
      zoneId,
      parseSetMenuWireLines([
        {
          menuItemId: set.menuItemId,
          menuVersionId: set.versionId,
          setMenuId: set.menuId,
          quantity: "1",
        },
      ]),
      { ...(await read(tx, wantedAt))!, countedAt: wantedAt.toISOString() },
      guest,
    );
    const { gross } = await priceStoredOrderForIssuance(tx, id);
    expect(gross.total).toBe("14.00");
    expect(issueMoment(venue.clock, gross, venue.backend).priced.vatBreakdown).toEqual([
      { rate: "21.00", base: "11.57", tax: "2.43" },
    ]);
  });
});

it("prices an online-only dish at pickup but refuses preparation at last orders", async () => {
  const { venue, zoneId, menuId, period, read, at, wantedAt, guest } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    expect(await read(tx, new Date("2026-10-06T14:55:00+02:00"))).toBeNull();
    expect(await read(tx, at("11:55"))).toBeNull();
    expect(await read(tx, wantedAt, at("14:45"))).toBeNull();
    await updateMenuPeriod(tx, period.id, { onlineMenu: { menuId: null } });
    expect(await read(tx, wantedAt)).toBeNull();
    await updateMenuPeriod(tx, period.id, { onlineMenu: null });
    expect(await read(tx, wantedAt)).toBeNull();
    await updateMenuPeriod(tx, period.id, { onlineMenu: { menuId } });
    await replaceZoneClosedWeek(
      tx,
      zoneId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        ranges: [{ startsAt: "13:00", endsAt: "13:30" }],
      })),
      await readBusinessDayScheduleRevision(tx),
      wantedAt,
    );
    expect(await read(tx, at("13:15"))).toBeNull();
    const snapshot = (await read(tx, wantedAt))!;
    const menuItemId = venue.offerFor("Steak");
    const steak = snapshot.offers.offers.find((offer) => offer.id === menuItemId)!;
    await setRoutingCell(
      tx,
      { row: { kind: "product", productId: steak.productId }, zoneId },
      { kind: "no_preparation" },
    );
    const id = randomUUID();
    const place = (pricing: typeof snapshot, orderId = id) =>
      createCollectionOrder(
        tx,
        venue.cfg,
        orderId,
        zoneId,
        [{ menuItemId, quantity: "1" }],
        { ...pricing, countedAt: wantedAt.toISOString() },
        guest,
      );
    await expect(place((await read(tx, wantedAt, at("08:00"), 10))!)).rejects.toMatchObject({
      code: "menu_period.last_orders",
    });
    expect(await tx.select().from(workingOrders)).toEqual([]);
    expect(await place(snapshot)).toMatchObject({ gross: { total: "25.00" }, collection: guest });
    expect(await tx.select().from(collectionSchedule)).toEqual([
      {
        orderId: id,
        ...guest,
        wantedAt: "2026-10-05T12:55:00.000Z",
        countedAt: "2026-10-05T12:55:00.000Z",
        prepareAt: "2026-10-05T12:44:00.000Z",
        releasedAt: null,
        cancelledAt: null,
      },
    ]);
    expect(await tx.select().from(workingOrders)).toMatchObject([
      { id, source: "customer", deviceId: null, dining: "takeaway" },
    ]);
    const earlier = (await read(tx, at("13:35"), at("08:00"), 20))!;
    expect((await place(earlier, randomUUID())).gross.total).toBe("25.00");
  });
});

it("reports the same collection differences on preview and send, saving only a clean send", async () => {
  const { venue, zoneId, read, at, wantedAt, guest } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    const { offers } = (await read(tx, wantedAt))!;
    const menuVersionId = offers.menus[0]!.versionId;
    const dish = (key: string) => ({
      key,
      kind: "dish",
      quantity: 1,
      menuItemId: venue.offerFor(key),
      variantId: null as string | null,
      options: [],
      extras: [],
    });
    const steak = dish("Steak");
    const cake = dish("Tarta");
    await updateProduct(tx, offers.offers.find((o) => o.id === cake.menuItemId)!.productId, {
      available: false,
    });
    await setRoutingCell(
      tx,
      {
        row: {
          kind: "product",
          productId: offers.offers.find((o) => o.id === steak.menuItemId)!.productId,
        },
        zoneId,
      },
      { kind: "no_preparation" },
    );
    const request = {
      zoneId,
      wantedAt,
      preparationMinutes: 11,
      now: false,
      basket: { menuVersionId, dishes: [steak], expectedTotal: "25.00" },
    };
    const send = { orderId: randomUUID(), guest, countedAt: wantedAt.toISOString() };
    const check = (input: typeof request, place?: typeof send) =>
      checkCollectionOrder(tx, venue.cfg, input, at("08:00"), place);
    const changed = {
      ...request,
      preparationMinutes: 10,
      basket: {
        ...request.basket,
        dishes: [
          cake,
          { ...dish("Tarta"), key: "missing", menuItemId: randomUUID() },
          { ...dish("Octopus"), variantId: randomUUID() },
          steak,
        ],
      },
    };
    const preview = await check(changed);
    expect(preview.quote.differences).toEqual([
      { key: "Tarta", what: "sold_out", now: null },
      { key: "missing", what: "not_on_menu", now: null },
      { key: "Octopus", what: "choice", now: null },
      { key: "Steak", what: "time_closed", now: null },
    ]);
    expect(await check(changed, send)).toEqual(preview);
    expect(
      (await check({ ...request, wantedAt: at("11:30") }, send)).quote.differences,
    ).toMatchObject([{ what: "time_closed" }]);
    expect(
      (
        await check(
          { ...request, basket: { ...request.basket, menuVersionId: randomUUID() } },
          send,
        )
      ).quote.differences,
    ).toMatchObject([{ what: "not_on_menu" }]);
    expect(
      (await check({ ...request, basket: { ...request.basket, expectedTotal: "20.00" } }, send))
        .quote.differences,
    ).toEqual([{ key: null, what: "price", now: "25.00" }]);
    expect(await check(request)).toMatchObject({
      quote: { total: "25.00", differences: [] },
      order: null,
    });
    expect(await tx.select().from(workingOrders)).toEqual([]);
    expect(await tx.select().from(collectionSchedule)).toEqual([]);
    expect(await check(request, send)).toMatchObject({
      order: { collection: guest, gross: { total: "25.00" } },
    });
    expect(await tx.select().from(collectionSchedule)).toMatchObject([{ orderId: send.orderId }]);
  });
});

it("quotes and returns the saved set price for both a separate steak and an explicit set", async () => {
  const { venue, zoneId, menuId, read, at, wantedAt, guest } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    const menuItemId = venue.offerFor("Steak");
    const steak = (await read(tx, wantedAt))!.offers.offers.find((o) => o.id === menuItemId)!;
    const set = await setMenuOnFullMenu(tx, menuId, steak.productId);
    const pick = { menuItemId, variantId: null, options: [], extras: [] };
    for (const dish of [
      { key: "steak", kind: "dish", quantity: 1, ...pick },
      {
        key: "set",
        kind: "set_menu",
        setMenuId: set.menuId,
        picks: [{ ...pick, menuItemId: set.menuItemId }],
      },
    ]) {
      const input = {
        zoneId,
        wantedAt,
        preparationMinutes: 11,
        now: false,
        basket: { menuVersionId: set.versionId, dishes: [dish], expectedTotal: "14.00" },
      };
      const sendOrder = { orderId: randomUUID(), guest, countedAt: wantedAt.toISOString() };
      const check = (send?: typeof sendOrder) =>
        checkCollectionOrder(tx, venue.cfg, input, at("08:00"), send);
      expect((await check()).quote).toMatchObject({
        total: "14.00",
        lines: [{ price: "14.00" }],
        differences: [],
      });
      const { orderId } = sendOrder;
      const { order } = await check(sendOrder);
      expect(order?.gross.total).toBe("14.00");
      expect(order).not.toHaveProperty("lineRows");
      expect((await priceStoredOrderForIssuance(tx, orderId)).gross.total).toBe("14.00");
    }
  });
});

it("applies the simplified invoice limit to both checks before writing", async () => {
  const { venue, zoneId, menuId, at, wantedAt, guest } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    const menuItemId = venue.offerFor("Steak");
    const cfg = { ...venue.cfg, simplifiedInvoiceLimit: decimal("3000.00") };
    const dishes = [
      {
        key: "steak",
        kind: "dish",
        quantity: 1,
        menuItemId,
        variantId: null,
        options: [],
        extras: [],
      },
    ];
    for (const cents of [300001, 300000]) {
      await tx.update(menuItems).set({ grossPrice: cents }).where(eq(menuItems.id, menuItemId));
      const menuVersionId = await publishWorkingMenu(tx, menuId);
      const expectedTotal = cents === 300001 ? "3000.01" : "3000.00";
      const input = {
        zoneId,
        wantedAt,
        preparationMinutes: 11,
        now: false,
        basket: { menuVersionId, dishes, expectedTotal },
      };
      const sendOrder = { orderId: randomUUID(), guest, countedAt: wantedAt.toISOString() };
      for (const send of [undefined, sendOrder]) {
        const result = checkCollectionOrder(tx, cfg, input, at("08:00"), send);
        if (cents === 300001) {
          await expect(result).rejects.toMatchObject({
            code: "sale.total_exceeds_simplified_limit",
          });
          expect(await tx.select().from(workingOrders)).toEqual([]);
        } else {
          const { quote, order } = await result;
          expect(quote).toMatchObject({ total: "3000.00", differences: [] });
          if (send) {
            expect(order?.gross.total).toBe("3000.00");
            expect((await priceStoredOrderForIssuance(tx, send.orderId)).gross.total).toBe(
              "3000.00",
            );
          }
        }
      }
    }
  });
});

it("prices what remains of a basket when its time is full or closed, or a dish is refused", async () => {
  const { venue, zoneId, read, at, wantedAt, guest } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    const now = at("08:00");
    const { offers } = (await read(tx, wantedAt))!;
    const dish = (key: string, name: string) => ({
      key,
      kind: "dish",
      quantity: 1,
      menuItemId: venue.offerFor(name),
      variantId: null,
      options: [],
      extras: [],
    });
    const steak = dish("steak", "Steak");
    const cake = dish("cake", "Tarta");
    await updateProduct(tx, offers.offers.find((o) => o.id === cake.menuItemId)!.productId, {
      available: false,
    });
    await saveSettings(tx, COLLECTION_SETTINGS, {
      personId: null,
      expectedRevision: 0,
      doc: { enabled: true, zoneId, preparationMinutes: 11, intervalMinutes: 15, limit: 1 },
    });
    const place = async (wantedAt: string | null, dishes: object[], expectedTotal: string) => {
      const day = (await readCollectionTimes(tx, now, { productIds: [] }))!;
      const basket = { menuVersionId: offers.menus[0]!.versionId, dishes, expectedTotal };
      const send = { orderId: randomUUID(), guest };
      const input = { wantedAt, basket };
      const checked = await checkCollectionAt(tx, venue.cfg, day, input, now);
      const sent = await checkCollectionAt(tx, venue.cfg, day, input, now, send);
      expect(sent.quote).toEqual(checked.quote);
      return sent;
    };
    const slot = at("13:00").toISOString();
    expect(await place(slot, [steak], "25.00")).toMatchObject({
      quote: { total: "25.00", differences: [] },
      order: { gross: { total: "25.00" } },
    });
    expect(await tx.select().from(collectionSchedule)).toMatchObject([
      { wantedAt: slot, countedAt: slot },
    ]);

    const remains = { total: "25.00", lines: [{ key: "steak", price: "25.00" }], warnings: [] };
    const soldOut = { key: "cake", what: "sold_out", now: null };
    const price = { key: null, what: "price", now: "25.00" };
    for (const [wanted, what] of [
      [slot, "time_full"],
      [at("11:00").toISOString(), "time_closed"],
      [null, "time_closed"],
    ] as const) {
      const time = { key: null, what, now: null };
      expect(await place(wanted, [cake, steak], "31.00"), what).toEqual({
        quote: { ...remains, differences: [time, soldOut] },
        order: null,
      });
      expect(await place(wanted, [steak], "20.00"), what).toEqual({
        quote: { ...remains, differences: [time, price] },
        order: null,
      });
      expect(await place(wanted, [steak], "25.00"), what).toEqual({
        quote: { ...remains, differences: [time] },
        order: null,
      });
    }
    expect(await place(at("13:15").toISOString(), [cake, steak], "31.00")).toEqual({
      quote: { ...remains, differences: [soldOut] },
      order: null,
    });
    expect((await place(slot, [cake], "6.00")).quote).toMatchObject({ total: "0.00", lines: [] });

    const day = (await readCollectionTimes(tx, now, { productIds: [] }))!;
    const version = offers.menus[0]!.versionId;
    for (const { left, menuVersionId } of [
      { left: { ...day, times: [] }, menuVersionId: version },
      { left: day, menuVersionId: randomUUID() },
    ])
      expect(
        (
          await checkCollectionAt(
            tx,
            venue.cfg,
            left,
            {
              wantedAt: null,
              basket: { menuVersionId, dishes: [cake], expectedTotal: "6.00" },
            },
            now,
          )
        ).quote,
      ).toEqual({
        total: "0.00",
        lines: [],
        differences: [{ key: null, what: "time_closed", now: null }],
        warnings: [],
      });
    expect(await tx.select().from(collectionSchedule)).toHaveLength(1);
  });
});

it("prices the dishes left when several lines share the option that was refused", async () => {
  const { venue, zoneId, menuId, read, at, wantedAt } = await lunch();
  await withTransaction(suite.db, async (tx) => {
    const steak = (await read(tx, wantedAt))!.offers.offers.find(
      (offer) => offer.id === venue.offerFor("Steak"),
    )!;
    const set = await setMenuOnFullMenu(tx, menuId, steak.productId);
    const pick = { variantId: null, options: [], extras: [] };
    const line = (key: string, options: object[]) => ({
      ...pick,
      key,
      kind: "dish",
      quantity: 1,
      menuItemId: venue.offerFor("Steak"),
      options,
    });
    const listId = randomUUID();
    const options = [{ listId, labelId: randomUUID() }];
    const { quote } = await checkCollectionOrder(
      tx,
      venue.cfg,
      {
        zoneId,
        wantedAt,
        preparationMinutes: 11,
        now: false,
        basket: {
          menuVersionId: set.versionId,
          dishes: [line("a", options), line("b", options), line("c", [])],
          expectedTotal: "42.00",
        },
      },
      at("08:00"),
    );
    // The steak alone makes the set menu, as the send would charge it.
    expect(quote).toEqual({
      total: "14.00",
      lines: [{ key: "c", price: "14.00" }],
      differences: [
        { key: "a", what: "choice", now: null },
        { key: "b", what: "choice", now: null },
      ],
      warnings: [],
    });
  });
});
