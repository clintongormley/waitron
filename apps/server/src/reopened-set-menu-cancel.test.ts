import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { menuItems } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { addDecimal, centsToDecimal, subtractDecimal } from "@waitron/shared";
import { readLineCancellations } from "./line-service-state.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { fiscalRecordCount, inTx, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { credit, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import {
  dishesOf,
  payInCash,
  reopenInPlace,
  revisionOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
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

it("refuses cancelling all of a dish inside a set menu on a reopened bill, changing nothing", async () => {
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
    code: "set_menu.dish_on_reopened_bill",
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

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** Seated with the dishes, served, paid other than what the receipt says, and reopened in place. */
async function reopenedServed(...names: string[]) {
  const party = await seatedWith(venue, ...names);
  // Its answer is not read: a set menu's own row is stored served, so marking it again is refused.
  await serve(venue, party, party.tabId);
  await payInCash(venue, party.tabId, await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId)));
  await credit(venue, party.tabId, "2.73", "-3.00");
  ok(await reopenInPlace(venue, party.tabId));
  return party;
}

async function line(billId: string, name: string) {
  return (await dishesOf(venue, billId)).find((row) => row.name === name)!;
}

function basketLineIds(billId: string) {
  return send(venue.app, venue.supervisorTill, "GET", `/api/working-orders/${billId}`).then(
    (answer) =>
      (answer.json.lines as { workingOrderLineId?: string }[]).map(
        ({ workingOrderLineId }) => workingOrderLineId,
      ),
  );
}

/** Orders one of the named dish for the party, sent to the kitchen. */
async function order(party: { partyId: string; tabId: string }, name: string): Promise<Answer> {
  return send(venue.app, venue.supervisorTill, "POST", `/api/parties/${party.partyId}/groups`, {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
    submissionId: randomUUID(),
    expectedPartyRevision: revisionOf(venue, party.partyId),
    groups: [{ lines: [{ menuItemId: venue.offerFor(name), quantity: "1" }], release: "fire" }],
  });
}

it("cancels all of an a la carte dish on a reopened bill holding set menus, keeping the menu's charge", async () => {
  const { tabId } = await reopenedServed("Tarta", "Octopus");
  const menu = await line(tabId, "Daily menu");
  const octopus = await line(tabId, "Octopus");
  expect(octopus).toMatchObject({ setMenuRole: null });
  const total = await inTx(venue, (tx) => storedOrderTotal(tx, tabId));

  ok(
    await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, tabId, octopus.lineNo, "1", {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
    }),
  );

  expect(await line(tabId, "Octopus")).toMatchObject({ id: octopus.id, lineTotal: 0 });
  expect(await line(tabId, "Daily menu")).toMatchObject({ id: menu.id, lineTotal: menu.lineTotal });
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, tabId))).toBe(
    subtractDecimal(total, centsToDecimal(octopus.lineTotal)),
  );
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, tabId))).toBe(
    centsToDecimal(menu.lineTotal),
  );
});

it("lets a reopened bill holding a set menu take an order after a free dish is wholly cancelled, keeping its charge", async () => {
  await inTx(venue, async (tx) => {
    const [croquettes] = await tx
      .select({ menuId: menuItems.menuId })
      .from(menuItems)
      .where(eq(menuItems.id, venue.offerFor("Croquettes")));
    await tx
      .update(menuItems)
      .set({ grossPrice: 0 })
      .where(eq(menuItems.id, venue.offerFor("Croquettes")));
    await publishWorkingMenu(tx, croquettes!.menuId);
  });
  const party = await reopenedServed("Tarta", "Croquettes");
  const free = await line(party.tabId, "Croquettes");
  expect(free).toMatchObject({ setMenuRole: null, lineTotal: 0 });
  ok(
    await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, party.tabId, free.lineNo, "1", {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      outcome: "keep_charge",
      preparationStarted: true,
    }),
  );
  const total = await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId));

  ok(await order(party, "Octopus"));

  const octopus = await line(party.tabId, "Octopus");
  expect(await line(party.tabId, "Croquettes")).toMatchObject({ id: free.id, lineTotal: 0 });
  expect(await inTx(venue, (tx) => readLineCancellations(tx, [free.id]))).toEqual(
    new Map([[free.id, free.quantity]]),
  );
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId))).toBe(
    addDecimal(total, centsToDecimal(octopus.lineTotal)),
  );
});

it("keeps a set-menu dish whose service was wholly cancelled, its charge kept, in the basket", async () => {
  const { tabId } = await reopenedServed("Tarta", "Octopus");
  const tarta = await line(tabId, "Tarta");
  expect(tarta).toMatchObject({ setMenuRole: "dish", lineTotal: 0 });

  ok(
    await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, tabId, tarta.lineNo, "1", {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      outcome: "keep_charge",
      preparationStarted: true,
    }),
  );

  expect(await inTx(venue, (tx) => readLineCancellations(tx, [tarta.id]))).toEqual(
    new Map([[tarta.id, tarta.quantity]]),
  );
  const [links] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from sale_line_dishes where dish_line_id = ${tarta.id}`,
  );
  expect(links!.count).toBe(1);
  expect(await basketLineIds(tabId)).toContain(tarta.id);
});

it("groups a dish ordered after a kept dish into a new set menu, leaving the kept dish as it is", async () => {
  const party = await reopenedServed("Octopus", "Croquettes");
  expect((await dishesOf(venue, party.tabId)).map(({ name }) => name)).toEqual([
    "Octopus",
    "Croquettes",
  ]);
  ok(
    await cancelItemHttp(
      venue.db,
      venue.app,
      venue.supervisorTill,
      party.tabId,
      (await line(party.tabId, "Octopus")).lineNo,
      "1",
      { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
    ),
  );
  const kept = await line(party.tabId, "Octopus");
  expect(kept).toMatchObject({ lineTotal: 0, setMenuRole: null });
  const croquettes = await line(party.tabId, "Croquettes");
  await inTx(venue, async (tx) => {
    const [octopus] = await tx
      .select({ menuId: menuItems.menuId, productId: menuItems.productId })
      .from(menuItems)
      .where(eq(menuItems.id, venue.offerFor("Octopus")));
    await setMenuOnFullMenu(tx, octopus!.menuId, octopus!.productId!, "Octopus menu", "14.00");
  });

  ok(await order(party, "Octopus"));

  const lines = await dishesOf(venue, party.tabId);
  const menu = lines.find(({ name }) => name === "Octopus menu")!;
  expect(menu).toMatchObject({ setMenuRole: "set_menu", lineTotal: 1400 });
  expect(lines.find(({ id }) => id === kept.id)).toEqual(kept);
  expect(
    lines
      .filter(({ name }) => name === "Octopus")
      .map(({ id, setMenuLineId }) => [id, setMenuLineId]),
  ).toEqual([
    [kept.id, null],
    [expect.any(String), menu.id],
  ]);
  expect(await inTx(venue, (tx) => readLineCancellations(tx, [kept.id]))).toEqual(
    new Map([[kept.id, kept.quantity]]),
  );
  const [links] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from sale_line_dishes where dish_line_id = ${kept.id}`,
  );
  expect(links!.count).toBe(1);
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId))).toBe(
    centsToDecimal(menu.lineTotal + croquettes.lineTotal),
  );
});
