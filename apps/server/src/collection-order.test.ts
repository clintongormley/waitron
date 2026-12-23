import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { collectionSchedule, withTransaction, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createMenu } from "@waitron/menu";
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
import { createCollectionOrder } from "./collection-order.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("prices an online-only dish at pickup but refuses preparation at last orders", async () => {
  const venue = await provisionBillVenue(suite.db);
  await withTransaction(suite.db, async (tx) => {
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
    const read = (wanted: Date, current = at("08:00"), preparationMinutes = 11) =>
      collectionPricing(tx, zoneId, { wantedAt: wanted, preparationMinutes, now: false }, current);
    expect(await read(new Date("2026-10-06T14:55:00+02:00"))).toBeNull();
    expect(await read(at("11:55"))).toBeNull();
    expect(await read(wantedAt, at("14:45"))).toBeNull();
    await updateMenuPeriod(tx, period.id, { onlineMenu: { menuId: null } });
    expect(await read(wantedAt)).toBeNull();
    await updateMenuPeriod(tx, period.id, { onlineMenu: null });
    expect(await read(wantedAt)).toBeNull();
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
    expect(await read(at("13:15"))).toBeNull();
    const snapshot = (await read(wantedAt))!;
    const menuItemId = venue.offerFor("Steak");
    const steak = snapshot.offers.offers.find((offer) => offer.id === menuItemId)!;
    await setRoutingCell(
      tx,
      { row: { kind: "product", productId: steak.productId }, zoneId },
      { kind: "no_preparation" },
    );
    const guest = { name: "Sam", email: "sam@example.org", language: "en" };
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
    await expect(place((await read(wantedAt, at("08:00"), 10))!)).rejects.toMatchObject({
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
