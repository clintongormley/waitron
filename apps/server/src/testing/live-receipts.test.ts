import { describe, expect, it } from "vitest";
import { addProducts, createProduct, requireMenuRoot } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { placeGrouped } from "./adjustment-venue.js";
import { dishesChargedTwice } from "./live-receipts.js";
import { addTabRound } from "./order-writer-fixture.js";
import { publishWorkingMenu } from "./publish-menu.js";
import { offerProducts } from "./zone-offers.js";
import { splitLinesWithinOrder } from "../working-order-transfer.js";
import { inTx, split } from "./party-venue.js";
import { reopenBills, setupReopenVenue, type ReopenVenue } from "./reopened-bill-venue.js";
import "../errors.js";

let current: ReopenVenue;
let hamOffer: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await setupReopenVenue(db);
    const { venue: v } = current.spec;
    hamOffer = await inTx(v, async (tx) => {
      const { id } = await createProduct(tx, {
        categoryId: null,
        name: "Ham",
        pricingUnit: "weight",
        unitPrice: "30.00",
        takeawayVatRate: "10.00",
      });
      await addProducts(tx, await requireMenuRoot(tx, v.tables.menuId), [id]);
      await publishWorkingMenu(tx, v.tables.menuId);
      return (await offerProducts(tx, { zone: "tables" })).offerFor(id);
    });
  },
});

const { linesOfBill, print, reopen, run, taken } = reopenBills(() => current);
const venue = () => current.spec.venue;

async function lineOf(billId: string, name: string) {
  return (await linesOfBill(billId)).find((line) => line.name === name)!;
}

describe("dishesChargedTwice", () => {
  it("finds what a reopened bill's receipt charges by a dish, standing for the part split off it, beyond what the bill holds once that part moved off, and nothing once the other bill's receipt corrects it", async () => {
    const { partyId, billId } = await taken("House wine");
    await run((tx) =>
      addTabRound(tx, venue().cfg, billId, [{ menuItemId: hamOffer, quantity: "2" }]),
    );
    const receipt = await print(billId);
    await reopen(billId);
    const ham = await lineOf(billId, "Ham");
    const parts = await run((tx) =>
      splitLinesWithinOrder(tx, venue().cfg, billId, [{ lineNo: ham.lineNo, quantity: "0.5" }]),
    );
    const part = parts.get(ham.id)!;
    expect(await run((tx) => dishesChargedTwice(tx, [billId]))).toEqual([]);
    const other = await split(venue(), partyId, billId, [part.lineNo]);
    expect((await lineOf(other, "Ham")).splitFrom).toBe(ham.id);

    expect(await run((tx) => dishesChargedTwice(tx, [billId, other]))).toEqual([
      { receipt, dishes: [ham.id], charged: 2000, held: 1500 },
    ]);

    await print(other);
    expect(await run((tx) => dishesChargedTwice(tx, [billId, other]))).toEqual([]);
  });

  it("compares the dishes one receipt row links together: two Lagers, one moved off", async () => {
    const { partyId, billId } = await taken(["Lager", "2"]);
    const receipt = await print(billId);
    await reopen(billId);
    const [first, second] = (await linesOfBill(billId)).filter((line) => line.name === "Lager");
    const other = await split(venue(), partyId, billId, [second!.lineNo]);

    const found = await run((tx) => dishesChargedTwice(tx, [billId, other]));
    expect(
      found.map((group) => ({
        ...group,
        dishes: [...group.dishes].sort(),
      })),
    ).toEqual([{ receipt, dishes: [first!.id, second!.id].sort(), charged: 2000, held: 1000 }]);
  });

  it("finds by product what a reopened bill's receipt charges on rows that link no dish beyond what the bill holds once part of its line moved off", async () => {
    const { partyId, billId } = await taken("Toast");
    await run((tx) =>
      placeGrouped(
        tx,
        venue().cfg,
        { partyId, tabId: billId },
        [{ menuItemId: current.offers.Lager, quantity: "3" }],
        "fire",
        venue().operator.personId,
      ),
    );
    const receipt = await print(billId);
    await reopen(billId);
    const lager = await lineOf(billId, "Lager");
    const parts = await run((tx) =>
      splitLinesWithinOrder(tx, venue().cfg, billId, [{ lineNo: lager.lineNo, quantity: "1" }]),
    );
    const other = await split(venue(), partyId, billId, [parts.get(lager.id)!.lineNo]);

    expect(await run((tx) => dishesChargedTwice(tx, [billId, other]))).toEqual([
      {
        receipt,
        dishes: [],
        product: JSON.stringify([lager.productId, "Lager", null]),
        charged: 3000,
        held: 2000,
      },
    ]);

    await print(other);
    expect(await run((tx) => dishesChargedTwice(tx, [billId, other]))).toEqual([]);
  });
});
