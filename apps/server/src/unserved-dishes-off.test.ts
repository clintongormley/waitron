import { eq, sql } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { menuItems, printJobs, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addProducts, createProduct, requireMenuRoot } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimalToCents } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { dishKitchenItems } from "./dish-kitchen.js";
import { unservedDishes } from "./meal-end.js";
import {
  attachKitchenPrinter,
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { inTx, type PartyVenue } from "./testing/party-venue.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import {
  sendSpecDishes,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { takeUnservedDishesOff } from "./unserved-dishes-off.js";

let at: CloseVenue;
let spec: SpecVenue;
let venue: PartyVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
    ({ spec } = at);
    ({ venue } = spec);
  },
});

beforeAll(() => attachKitchenPrinter(venue));

const { payCash, rowNamed, seated, sendDishes, serve } = closeBillHelpers(() => at);

const totalOf = async (bill: CloseBill) =>
  (await specRows(spec, bill.tabId)).reduce((sum, { lineTotal }) => sum + lineTotal, 0);

/** Takes the bill's unserved dishes off, checking that their amounts are what its lines fell by;
 * answers them in order and the slips queued. */
async function takenOff(bill: CloseBill) {
  const before = await totalOf(bill);
  const jobs = await venue.db.$count(printJobs);
  const dishes = await inTx(venue, async (tx) => {
    const unserved = await unservedDishes(tx, bill.tabId);
    const work = await dishKitchenItems(
      tx,
      unserved.map(({ lineId }) => lineId),
    );
    return takeUnservedDishesOff(tx, venue.cfg, bill.tabId, unserved, venue.operator.personId, {
      rows: await readRows(tx, bill.tabId),
      work,
    });
  });
  const amounts = dishes.reduce((sum, { amount }) => sum + decimalToCents(amount), 0);
  expect(amounts).toBe(before - (await totalOf(bill)));
  return {
    dishes: dishes.map(({ dishName, quantity, amount }) => [dishName, quantity, amount]),
    slips: (await venue.db.$count(printJobs)) - jobs,
  };
}

it("20 sent dishes queue the slips of one cancel, not 20", async () => {
  const one = await seated();
  await sendDishes(one, [{ name: "Burger" }, { name: "Soup" }]);
  const { slips } = await takenOff(one);
  expect(slips).toBeGreaterThan(0);

  const many = await seated();
  await sendDishes(many, [
    { name: "Burger", quantity: "10" },
    { name: "Soup", quantity: "10" },
  ]);
  const off = await takenOff(many);
  expect(off.dishes).toHaveLength(20);
  expect(off.slips).toBe(slips);
});

it("a part-served weighed line is cut, even below a payment on account", async () => {
  const offer = await inTx(venue, async (tx) => {
    const { menuId } = venue.tables;
    const { id } = await createProduct(tx, {
      categoryId: null,
      name: "Ham",
      pricingUnit: "weight",
      unitPrice: "23.90",
    });
    await addProducts(tx, await requireMenuRoot(tx, menuId), [id]);
    spec.daily.versionId = spec.special.versionId = await publishWorkingMenu(tx, menuId);
    const [item] = await tx.select().from(menuItems).where(eq(menuItems.productId, id));
    return item!.id;
  });
  at.offers.Ham = offer;
  const bill = await seated();
  await sendDishes(bill, [{ name: "Ham", quantity: "0.755" }]);
  await serve(bill, "Ham", 0, "0.205");
  // More than the 4.90 left.
  await payCash(bill, "10.00", true);

  // 18.04 less 4.90; 0.550 alone would be 13.15.
  expect((await takenOff(bill)).dishes).toEqual([["Ham", "0.550", "13.14"]]);
  expect(await specRows(spec, bill.tabId)).toMatchObject([
    { quantity: 205, servedQuantity: 205, lineTotal: 490 },
  ]);
});

it.each([
  [
    "in the menu",
    0,
    [
      ["Sirloin", "1.000", "13.00"],
      ["Soup", "1.000", "6.00"],
    ],
  ],
  [
    "on its own",
    1,
    [
      ["Soup", "1.000", "14.00"],
      ["Sirloin", "1.000", "5.00"],
    ],
  ],
])("Soup, Sirloin, Soup, one soup served: 6.00, the served soup %s", async (_, nth, dishes) => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Burger" }]);
  await sendSpecDishes(
    spec,
    bill,
    (["Soup", "Sirloin", "Soup"] as const).map((dish) => ({ dish, from: spec.daily })),
    "fire",
  );
  expect((await rowNamed(bill, "Soup", nth)).setMenuLineId === null).toBe(nth === 1);
  await serve(bill, "Soup", nth);

  // The first dish that was in a set menu carries what the menu's going took off, not the Burger.
  expect((await takenOff(bill)).dishes).toEqual([["Burger", "1.000", "12.00"], ...dishes]);
  expect(await totalOf(bill)).toBe(600);
});

it("held dishes come off first, and a sent dish's amount is its price once they are off", async () => {
  const bill = await seated();
  const send = (dish: SpecDish, release: "hold" | "fire") =>
    sendSpecDishes(spec, bill, [{ dish, from: spec.daily }], release);
  await send("Soup", "fire");
  await send("Sirloin", "hold");
  expect((await takenOff(bill)).dishes).toEqual([
    ["Soup", "1.000", "6.00"],
    ["Sirloin", "1.000", "13.00"],
  ]);
});

it("taking the unserved dishes off never leaves the bill higher", async () => {
  const bill = await seated();
  const names: SpecDish[] = ["Soup", "Hake", "Soup", "Sirloin", "Sea bass"];
  await sendSpecDishes(
    spec,
    bill,
    [spec.daily, spec.special, spec.daily, spec.special].flatMap((from) =>
      names.map((dish) => ({ dish, from: dish === "Sea bass" ? spec.special : from })),
    ),
    "fire",
  );
  const dishRows = async () =>
    (await specRows(spec, bill.tabId)).filter(({ setMenuRole }) => setMenuRole !== "set_menu");
  const totals = [await totalOf(bill)];
  // 7 steps through 20, so the dishes go in no order of kind or line.
  for (let left = await dishRows(), step = 0; left.length > 0; left = await dishRows(), step += 7) {
    const { id } = left[step % left.length]!;
    await venue.db
      .update(workingOrderLines)
      .set({ servedQuantity: sql`iif(${workingOrderLines.id} = ${id}, 0, 1000)` })
      .where(eq(workingOrderLines.workingOrderId, bill.tabId));
    expect((await takenOff(bill)).dishes).toHaveLength(1);
    totals.push(await totalOf(bill));
  }
  expect(totals).toHaveLength(21);
  expect(totals).toEqual([...totals].sort((a, b) => b - a));
  expect(totals.at(-1)).toBe(0);
});
