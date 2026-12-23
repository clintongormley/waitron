import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { type Transaction, collectionSchedule, withTransaction, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createMenu, setTakeawayVatRate, updateProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  updateMenuPeriod,
  replaceZoneClosedWeek,
  readBusinessDayScheduleRevision,
  replaceMenuWeek,
  resolveZoneContext,
  saveMenuPeriod,
  setRoutingCell,
} from "@waitron/venue-service";
import { provisionBillVenue } from "./testing/bill-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { collectionPricing } from "./collection-pricing.js";
import { checkCollectionOrder, createCollectionOrder } from "./collection-order.js";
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
    const period = await saveMenuPeriod(tx, departmentId, {
      name: "Lunch",
      menuId: (await createMenu(tx, { name: "In person" })).id,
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
      (await read(tx, wantedAt))!,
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
    const place = (pricing: typeof snapshot) =>
      createCollectionOrder(
        tx,
        venue.cfg,
        id,
        zoneId,
        [{ menuItemId, quantity: "1" }],
        pricing,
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
        prepareAt: "2026-10-05T12:44:00.000Z",
        releasedAt: null,
        cancelledAt: null,
      },
    ]);
    expect(await tx.select().from(workingOrders)).toMatchObject([
      { id, source: "customer", deviceId: null, dining: "takeaway" },
    ]);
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
    const send = { orderId: randomUUID(), guest };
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
