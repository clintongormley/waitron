import { kitchenScreenDevice } from "./testing/kitchen-screen-device.js";
import { seedDeviceProfiles, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { optionLabels } from "@waitron/menu";
import { eq } from "drizzle-orm";
import { republishMenus } from "./testing/publish-menu.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { createStation } from "./kitchen.js";
import { expect, it } from "vitest";
import { products, withTransaction } from "@waitron/db";
import { guestBillBalance } from "./guest-table.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { openPartyTab, serveLine } from "./testing/serve-line.js";
import {
  addExtraList,
  addGroupedRound,
  addOptionList,
  db,
  makeTable,
  setupVenue,
  tableOffers,
  ticketItemRows,
} from "./testing/working-order.test-support.js";

it("returns the chosen label and extra count per dish with customer wording and the whole row price", async () => {
  const { cfg, coffeeId } = await setupVenue();
  const { bill, options, extras, zoneId } = await withTransaction(db, async (tx) => {
    await createStation(tx, { name: "Kitchen", isDefault: true });
    const milk = await addOptionList(tx, coffeeId, "Milk", ["Oat", "Soy"]);
    const syrup = await addExtraList(tx, coffeeId, "Syrup", { maxQuantity: 2 });
    await seedVenueSettings(tx, {
      invoiceLocales: ["es-ES"],
      contentLanguages: ["es", "en"],
      defaultContentLanguage: "es",
    });
    await tx
      .update(optionLabels)
      .set({ customerName: { es: "Soy customer", en: "Soy milk" } })
      .where(eq(optionLabels.id, milk.labelIds[1]!));
    await tx
      .update(products)
      .set({ customerName: { es: "Syrup customer", en: "Maple syrup" } })
      .where(eq(products.id, syrup.productId));
    await republishMenus(tx);
    const options = [{ listId: milk.listId, labelId: milk.labelIds[1]! }];
    const extras = [{ listId: syrup.listId, picks: [{ productId: syrup.productId, quantity: 2 }] }];
    const { tabId } = await openPartyTab(tx, cfg, { tableId: await makeTable(tx) });
    await addGroupedRound(tx, cfg, tabId, [
      { productId: coffeeId, quantity: "2", options, extras },
    ]);
    return {
      bill: { billId: tabId, name: null, number: 1 },
      options,
      extras,
      zoneId: (await tableOffers(tx)).zoneId,
    };
  });
  const english = await db.withReadTransaction((tx) =>
    guestBillBalance(tx, bill, new Date(), zoneId, "en"),
  );
  expect(english.courses[0]!.dishes[0]!.choices).toEqual(["Soy milk", "Maple syrup"]);
  const result = await db.withReadTransaction((tx) =>
    guestBillBalance(tx, bill, new Date(), zoneId),
  );
  expect(result.courses[0]!.dishes).toMatchObject([
    {
      choices: ["Soy customer", "Syrup customer"],
      quantity: 2,
      price: "5.00",
      options,
      extras,
    },
  ]);
});

it("follows kitchen progress through service", async () => {
  const { cfg, coffeeId } = await setupVenue();
  const { billId, zoneId, item, station } = await withTransaction(db, async (tx) => {
    const station = await createStation(tx, { name: "Kitchen", isDefault: true });
    const { tabId } = await openPartyTab(tx, cfg, { tableId: await makeTable(tx) });
    await addGroupedRound(tx, cfg, tabId, [{ productId: coffeeId, quantity: "1" }]);
    return {
      station,
      billId: tabId,
      zoneId: (await tableOffers(tx)).zoneId,
      item: (await ticketItemRows(tx, tabId))[0]!,
    };
  });
  const bill = { billId, number: 1, name: null };
  const dish = (now = new Date()) =>
    db.withReadTransaction(
      async (tx) => (await guestBillBalance(tx, bill, now, zoneId)).courses[0]!.dishes[0]!,
    );
  const now = new Date();
  await screen(station.id, now);
  expect(await dish(now)).toMatchObject({ state: "not_started", canChange: true });
  expect(await dish(new Date(now.getTime() + 180001))).toMatchObject({
    state: "sent",
    canChange: false,
  });
  for (const step of ["preparing", "ready"] as const) {
    await withTransaction(db, (tx) => advanceTicketItem(tx, item.id, step));
    expect(await dish()).toMatchObject({ state: step, canChange: false });
  }
  await withTransaction(db, (tx) => serveLine(tx, cfg, billId, 1));
  expect(await dish()).toMatchObject({ state: "served", canChange: false });
});

async function screen(stationId: string, now: Date) {
  const [profile] = await seedDeviceProfiles(db, {
    name: stationId,
    formFactor: "kds",
    capabilities: ["prepare-orders"],
  });
  await kitchenScreenDevice(
    db,
    {
      deviceProfileId: profile!.id,
      label: stationId,
      tokenHash: stationId,
      lastSeenAt: now.toISOString(),
    },
    { kind: "station", stationIds: [stationId], zoneIds: null },
  );
}

it("shows Sent until the extra's station also has a working screen", async () => {
  const { cfg, coffeeId } = await setupVenue();
  const { kitchen, bar, tabId, zoneId } = await withTransaction(db, async (tx) => {
    const bar = await createStation(tx, { name: "Bar", isDefault: true });
    const kitchen = await createStation(tx, { name: "Kitchen" });
    const { listId, productId } = await addExtraList(tx, coffeeId, "Biscuit");
    await routeProductTo(tx, productId, kitchen.id);
    await republishMenus(tx);
    const { tabId } = await openPartyTab(tx, cfg, { tableId: await makeTable(tx) });
    await addGroupedRound(tx, cfg, tabId, [
      {
        productId: coffeeId,
        quantity: "1",
        extras: [{ listId, picks: [{ productId, quantity: 1 }] }],
      },
    ]);
    return { kitchen, bar, tabId, zoneId: (await tableOffers(tx)).zoneId };
  });
  const now = new Date();
  const bill = { billId: tabId, name: null, number: 1 };
  const dish = () =>
    db.withReadTransaction(
      async (tx) => (await guestBillBalance(tx, bill, now, zoneId)).courses[0]!.dishes[0]!,
    );
  await screen(bar.id, now);
  expect(await dish()).toMatchObject({ state: "sent", canChange: false });
  await screen(kitchen.id, now);
  expect(await dish()).toMatchObject({ state: "not_started", canChange: true });
});
