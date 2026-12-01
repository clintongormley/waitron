import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { menuItems, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertPartyBill } from "./parties.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import { billDiscountReads, goneSetMenu } from "./testing/bill-discounts.js";
import { cancelLine, ensureOperator } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  commandFor,
  inTx,
  join,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import {
  addSpecDishesToFullMenu,
  discountSpecLine,
  setupSetMenuSpecVenue,
  specGrouping,
  specLineId,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { splitTable } from "./testing/table-action-fixture.js";

// Two set menus' discounts that a move brings together on one set menu (spec 6.7: a set menu
// carries one discount of its own). The Soup costs 15.00 here, more than the Daily's 14.00, so a
// Soup alone is a Daily, and so is a Sirloin alone (19.00 with its supplement): together they are
// one Daily at 19.00.
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    await inTx(venue, async (tx) => {
      await ensureOperator(tx, venue.operator.personId);
      await tx.update(menuItems).set({ grossPrice: 1500 }).where(eq(menuItems.id, ordinary.Soup));
      spec.daily.versionId = spec.special.versionId = await publishWorkingMenu(
        tx,
        venue.tables.menuId,
      );
    });
  },
});

type Bill = { partyId: string; tabId: string };

const { held, shown, askedAbout } = billDiscountReads(() => venue);

const ONE_DAILY = {
  rows: [
    { what: "Soup", price: 0, in: "Daily menu 1" },
    { what: "Sirloin", price: 500, in: "Daily menu 1" },
    { what: "Daily menu 1", price: 1400 },
  ],
  total: 1900,
};

/** Sends `dish` alone onto `bill`, a Daily of its own, and gives that Daily `percentBp` off;
 * answers the discount's id. */
async function discountedDaily(bill: Bill, dish: SpecDish, percentBp: number): Promise<string> {
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [{ lines: [{ menuItemId: ordinary[dish], quantity: "1" }], release: "fire" }],
    }),
  );
  await discountSpecLine(
    spec,
    bill.tabId,
    await specLineId(spec, bill.tabId, "Daily menu"),
    percentBp,
  );
  const [row] = await held(bill.tabId);
  return row!.id;
}

/** A seated bill whose Soup Daily holds 10%, and another bill of its party whose Sirloin Daily
 * holds 20%. */
async function twoDiscountedDailies() {
  const soupBill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const ten = await discountedDaily(soupBill, "Soup", 1000);
  const sirloinBill: Bill = {
    partyId: soupBill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, soupBill.partyId)),
  };
  const twenty = await discountedDaily(sirloinBill, "Sirloin", 2000);
  return { soupBill, sirloinBill, ten, twenty };
}

/** Each discount held on `billId` by id, and the set-menu row it is on. */
async function rowsOf(billId: string) {
  return Object.fromEntries(
    (await held(billId)).map(({ id, setMenuLineId }) => [id, setMenuLineId]),
  );
}

it("merges a Soup Daily holding 10% into a bill whose Sirloin Daily holds 20%: one Daily keeps the 20%, and the 10% takes nothing and is asked about", async () => {
  const { soupBill, sirloinBill, ten, twenty } = await twoDiscountedDailies();
  const command = await commandFor(venue, soupBill.partyId);

  await inTx(venue, (tx) => mergeBills(tx, venue.cfg, sirloinBill.tabId, soupBill.tabId, command));

  expect(await specGrouping(spec, sirloinBill.tabId)).toEqual({
    rows: [ONE_DAILY.rows[1], ONE_DAILY.rows[2], ONE_DAILY.rows[0]],
    total: 1900,
  });
  expect(await rowsOf(sirloinBill.tabId)).toEqual({
    [twenty]: await specLineId(spec, sirloinBill.tabId, "Daily menu"),
    [ten]: null,
  });
  expect(await askedAbout(sirloinBill.tabId)).toMatchObject(goneSetMenu(ten));
  expect(await shown(sirloinBill.tabId)).toBe("15.20");
});

it("splits a Soup Daily holding 10% and a Sirloin Daily holding 20%, from two bills, onto a leaving table: their one Daily keeps the discount of the Daily whose row it is, and the other takes nothing and is asked about", async () => {
  const { soupBill, sirloinBill, ten, twenty } = await twoDiscountedDailies();
  const soup = await specLineId(spec, soupBill.tabId, "Soup");
  const sirloin = await specLineId(spec, sirloinBill.tabId, "Sirloin");
  const soupDaily = await specLineId(spec, soupBill.tabId, "Daily menu");
  const sirloinDaily = await specLineId(spec, sirloinBill.tabId, "Daily menu");
  const leaving = await venue.table(randomUUID());
  await join(venue, soupBill.partyId, leaving);
  const command = await commandFor(venue, soupBill.partyId);

  const { billIds } = await inTx(venue, (tx) =>
    splitTable(
      tx,
      venue.cfg,
      soupBill.partyId,
      leaving,
      {
        wholeBillIds: [],
        loose: [
          { billId: soupBill.tabId, lineIds: [soup] },
          { billId: sirloinBill.tabId, lineIds: [sirloin] },
        ],
      },
      command,
    ),
  );
  const split = billIds.at(-1)!;

  expect(await specGrouping(spec, split)).toEqual(ONE_DAILY);
  const daily = await specLineId(spec, split, "Daily menu");
  expect([soupDaily, sirloinDaily]).toContain(daily);
  const [keeping, asked] = daily === soupDaily ? [ten, twenty] : [twenty, ten];
  expect(await rowsOf(split)).toEqual({ [keeping]: daily, [asked]: null });
  expect(await askedAbout(split)).toMatchObject(goneSetMenu(asked));
  expect(await shown(split)).toBe(keeping === ten ? "17.10" : "15.20");
});

it("merges a bill holding a Soup Daily's 10% and a 30% that lost its row into a bill whose Sirloin Daily holds 20%: the Daily keeps the 20%, and both arrivals take nothing and are asked about", async () => {
  const soupBill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const thirty = await discountedDaily(soupBill, "Hake", 3000);
  const hake = await specLineId(spec, soupBill.tabId, "Hake");
  await inTx(venue, async (tx) => {
    const [{ lineNo }] = await tx
      .select({ lineNo: workingOrderLines.lineNo })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, hake));
    await cancelLine(tx, venue.cfg, soupBill.tabId, lineNo, undefined, venue.operator.personId);
  });
  expect(await rowsOf(soupBill.tabId)).toEqual({ [thirty]: null });
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, soupBill.partyId, {
      operatorId: venue.operator.personId,
      billId: soupBill.tabId,
      groups: [{ lines: [{ menuItemId: ordinary.Soup, quantity: "1" }], release: "fire" }],
    }),
  );
  const soupDaily = await specLineId(spec, soupBill.tabId, "Daily menu");
  await discountSpecLine(spec, soupBill.tabId, soupDaily, 1000);
  const ten = (await held(soupBill.tabId)).find(({ id }) => id !== thirty)!.id;
  expect(await rowsOf(soupBill.tabId)).toEqual({ [thirty]: null, [ten]: soupDaily });
  const sirloinBill: Bill = {
    partyId: soupBill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, soupBill.partyId)),
  };
  const twenty = await discountedDaily(sirloinBill, "Sirloin", 2000);
  const command = await commandFor(venue, soupBill.partyId);

  await inTx(venue, (tx) => mergeBills(tx, venue.cfg, sirloinBill.tabId, soupBill.tabId, command));

  expect(await specGrouping(spec, sirloinBill.tabId)).toEqual({
    rows: [ONE_DAILY.rows[1], ONE_DAILY.rows[2], ONE_DAILY.rows[0]],
    total: 1900,
  });
  expect(await rowsOf(sirloinBill.tabId)).toEqual({
    [twenty]: await specLineId(spec, sirloinBill.tabId, "Daily menu"),
    [ten]: null,
    [thirty]: null,
  });
  const asked = (await askedAbout(sirloinBill.tabId)) as { params: { discounts: unknown[] } };
  expect(asked).toMatchObject({ code: goneSetMenu(ten).code });
  expect(asked.params.discounts).toHaveLength(2);
  for (const id of [ten, thirty])
    expect(asked.params.discounts).toContainEqual(goneSetMenu(id).params.discounts[0]);
  expect(await shown(sirloinBill.tabId)).toBe("15.20");
});
