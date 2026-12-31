import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import { addSetMenuDishes, menuItems } from "@waitron/menu";
import { kitchenCourses, products, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillAdvances } from "./bill-advances.js";
import { readBillEditState } from "./bill-editing.js";
import { readBillFigures } from "./bill-payment-rows.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import { addDecimal, centsToDecimal, decimalToCents, subtractDecimal } from "@waitron/shared";
import { readLineCancellations } from "./line-service-state.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { fiscalRecordCount, inTx, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { credit, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  payInCash,
  printBill,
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
    // Print the bill prints on the till's receipt printer, which the venue's till profile allows.
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(venue, async (tx) => {
      const [torte] = await tx
        .select({ menuId: menuItems.menuId, productId: menuItems.productId })
        .from(menuItems)
        .where(eq(menuItems.id, venue.offerFor(TORTE)));
      const copy = await setMenuOnFullMenu(tx, torte!.menuId, torte!.productId!);
      await priceSetMenuDish(tx, { ...copy, fullMenuId: torte!.menuId }, { aLaCarte: 2000 });
    });
  },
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

it("lists a reopened bill holding a set menu, a held bill discount and an unsent dish at the total its money is worked out from", async () => {
  const { partyId, tabId } = await reopenedServed(TORTE, "Octopus");
  const reasonId = await inTx(
    venue,
    async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
  );
  await holdTenPercent(venue, reasonId, tabId);
  ok(
    await send(venue.app, venue.supervisorTill, "PUT", `/api/parties/${partyId}/drafts`, {
      billId: tabId,
      draftId: null,
      revision: 0,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
      lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
    }),
  );
  expect(await line(tabId, "Daily menu")).toMatchObject({ setMenuRole: "set_menu" });

  const listed = await send(
    venue.app,
    venue.supervisorTill,
    "GET",
    `/api/parties/${partyId}/bills`,
  );

  const { figures, money } = await inTx(venue, async (tx) => ({
    figures: await readBillFigures(tx, tabId, await readBillAdvances(tx, [tabId])),
    money: (await reopenedBillMoney(tx, [tabId])).get(tabId)!,
  }));
  expect(figures.discounts?.worked.takes).toBeGreaterThan(0);
  expect(money.owed).toBeLessThan(0);
  expect(listed.json).toEqual([
    expect.objectContaining({
      total: figures.meal,
      outstanding: "0.00",
      overpaid: centsToDecimal(-money.owed),
      stillOwed: centsToDecimal(money.owed),
    }),
  ]);
});

it("cancels all of an a la carte dish on a reopened bill holding set menus, keeping the menu's charge", async () => {
  const { tabId } = await reopenedServed(TORTE, "Octopus");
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
  const party = await reopenedServed(TORTE, "Croquettes");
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
  const { tabId } = await reopenedServed(TORTE, "Octopus");
  const torte = await line(tabId, TORTE);
  expect(torte).toMatchObject({ setMenuRole: "dish", lineTotal: 0 });

  ok(
    await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, tabId, torte.lineNo, "1", {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      outcome: "keep_charge",
      preparationStarted: true,
    }),
  );

  expect(await inTx(venue, (tx) => readLineCancellations(tx, [torte.id]))).toEqual(
    new Map([[torte.id, torte.quantity]]),
  );
  const [links] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from sale_line_dishes where dish_line_id = ${torte.id}`,
  );
  expect(links!.count).toBe(1);
  expect(await basketLineIds(tabId)).toContain(torte.id);
});

it("groups a dish ordered after a kept dish into a new set menu, leaving the kept dish as it is", async () => {
  const party = await reopenedServed("Octopus", "Croquettes");
  expect((await dishesOf(venue, party.tabId)).map(({ name }) => name)).toEqual([
    "Octopus",
    "Croquettes",
  ]);
  seedUnserved(venue, party.tabId, 1);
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

it("takes a set menu's only course wholly off a reopened bill, the menu's charge with it, and the close files it", async () => {
  const party = await seatedWith(venue, TORTE, "House salad");
  ok(await printBill(venue, party, party.tabId, true));
  const receiptId = await inTx(venue, async (tx) => {
    const [sale] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, party.tabId));
    return sale!.id;
  });
  ok(await reopenInPlace(venue, party.tabId));
  const torte = await line(party.tabId, TORTE);
  expect(torte).toMatchObject({ setMenuRole: "dish" });

  ok(
    await cancelItemHttp(
      venue.db,
      venue.app,
      venue.supervisorTill,
      party.tabId,
      torte.lineNo,
      "1",
      {
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      },
    ),
  );

  const salad = await line(party.tabId, "House salad");
  expect((await dishesOf(venue, party.tabId)).map(({ name }) => name)).toEqual([
    "Torte",
    "House salad",
  ]);
  expect(await line(party.tabId, TORTE)).toMatchObject({
    id: torte.id,
    lineTotal: 0,
    setMenuRole: null,
  });
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId))).toBe(
    centsToDecimal(salad.lineTotal),
  );
  const closed = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${party.tabId}/close-reopened`,
    { how: "print", expectedRevision: await billRevisionOf(venue, party.tabId) },
  );
  ok(closed);
  const [corrective] = await inTx(venue, (tx) =>
    tx
      .select({ restates: sales.restatesSaleId, restatedTotal: sales.restatedTotal })
      .from(sales)
      .where(eq(sales.correctsSaleId, receiptId)),
  );
  expect(corrective).toEqual({ restates: receiptId, restatedTotal: salad.lineTotal });
});

it("takes one course of a two-course set menu wholly off a reopened bill, and the close files it at the bill's fresh price", async () => {
  await inTx(venue, async (tx) => {
    const offered = async (name: string) =>
      (
        await tx
          .select({ menuId: menuItems.menuId, productId: menuItems.productId })
          .from(menuItems)
          .where(eq(menuItems.id, venue.offerFor(name)))
      )[0]!;
    const steak = await offered("Steak");
    const rice = await offered("Seafood rice");
    const copy = await setMenuOnFullMenu(
      tx,
      steak.menuId,
      steak.productId!,
      "Two-course menu",
      "40.00",
    );
    const [riceCourse] = await tx
      .insert(kitchenCourses)
      .values({ name: "Two-course menu rice course", displayOrder: 5 })
      .returning({ id: kitchenCourses.id });
    await tx
      .update(products)
      .set({ courseId: riceCourse!.id })
      .where(eq(products.id, rice.productId!));
    await addSetMenuDishes(tx, copy.menuId, [
      { productId: rice.productId!, excludedVariantIds: [] },
    ]);
    await publishWorkingMenu(tx, steak.menuId);
  });
  const party = await seatedWith(venue, "Steak", "Seafood rice", "House salad");
  ok(await printBill(venue, party, party.tabId, true));
  const receiptId = await inTx(venue, async (tx) => {
    const [sale] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, party.tabId));
    return sale!.id;
  });
  ok(await reopenInPlace(venue, party.tabId));
  const rice = await line(party.tabId, "Seafood rice");
  expect(rice).toMatchObject({ setMenuRole: "dish" });
  expect(await line(party.tabId, "Steak")).toMatchObject({ setMenuRole: "dish" });

  ok(
    await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, party.tabId, rice.lineNo, "1", {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
    }),
  );

  expect(await line(party.tabId, "Seafood rice")).toMatchObject({ id: rice.id, lineTotal: 0 });
  expect(
    (await dishesOf(venue, party.tabId)).map(({ name, lineTotal }) => [name, lineTotal]),
  ).toEqual([
    ["Steak", 2500],
    ["Seafood rice", 0],
    ["House salad", 1200],
  ]);
  const fresh = await inTx(venue, (tx) => storedOrderTotal(tx, party.tabId));
  expect(fresh).toBe("37.00");
  const records = fiscalRecordCount(venue);
  ok(
    await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/close-reopened`,
      { how: "print", expectedRevision: await billRevisionOf(venue, party.tabId) },
    ),
  );
  const correctives = await inTx(venue, (tx) =>
    tx
      .select({
        restates: sales.restatesSaleId,
        restatedTotal: sales.restatedTotal,
        restatedVat: sales.restatedVatBreakdown,
      })
      .from(sales)
      .where(eq(sales.correctsSaleId, receiptId)),
  );
  expect(correctives).toEqual([
    {
      restates: receiptId,
      restatedTotal: decimalToCents(fresh),
      restatedVat: [{ rate: "10.00", base: "33.64", tax: "3.36" }],
    },
  ]);
  expect(fiscalRecordCount(venue)).toBe(records + 1);
});
