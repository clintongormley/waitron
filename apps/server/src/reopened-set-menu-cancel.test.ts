import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { menuItems } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { storedOrderTotal } from "./stored-order-lines.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { fiscalRecordCount, inTx, seatedWith } from "./testing/bill-venue.js";
import { credit, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { dishesOf, payInCash, reopenInPlace, serve } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    await inTx(venue, async (tx) => {
      const [tarta] = await tx
        .select({ menuId: menuItems.menuId, productId: menuItems.productId })
        .from(menuItems)
        .where(eq(menuItems.id, venue.offerFor("Tarta")));
      const copy = await setMenuOnFullMenu(tx, tarta!.menuId, tarta!.productId!);
      await priceSetMenuDish(tx, { ...copy, fullMenuId: tarta!.menuId }, { aLaCarte: 2000 });
    });
  },
});

it("refuses cancelling all of a dish its receipt lists on a reopened bill holding set menus, changing nothing", async () => {
  const { partyId, tabId } = await seatedWith(venue, "Tarta", "Octopus");
  expect((await dishesOf(venue, tabId)).map(({ name }) => name)).toContain("Daily menu");
  await serve(venue, { partyId }, tabId);
  await payInCash(venue, tabId, await inTx(venue, (tx) => storedOrderTotal(tx, tabId)));
  await credit(venue, tabId, "2.73", "-3.00");
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  const before = await dishesOf(venue, tabId);
  const total = await inTx(venue, (tx) => storedOrderTotal(tx, tabId));
  const records = fiscalRecordCount(venue);

  const answer = await cancelItemHttp(
    venue.db,
    venue.app,
    venue.supervisorTill,
    tabId,
    before.find(({ name }) => name === "Tarta")!.lineNo,
    "1",
    { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
  );

  expect({ status: answer.status, code: answer.json.code, params: answer.json.params }).toEqual({
    status: 409,
    code: "set_menu.cancel_on_reopened_bill",
    params: {},
  });
  expect(await dishesOf(venue, tabId)).toEqual(before);
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, tabId))).toBe(total);
  expect(fiscalRecordCount(venue)).toBe(records);
  const [cancelled] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from line_service_cancellations`,
  );
  expect(cancelled!.count).toBe(0);
});
