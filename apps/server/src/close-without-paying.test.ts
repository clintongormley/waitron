import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { previewCorrectionAmounts } from "@waitron/core";
import { readLiveSeriesIdTx, saleLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import { comingOffReceipt } from "./close-without-paying.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import {
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { inTx, type PartyVenue } from "./testing/party-venue.js";
import { reissue } from "./testing/reissued-receipt.js";
import {
  cancelSpecLineKeepingCharge,
  makeSpecRowOfTwo,
  sendSpecDishes,
  specSaleLines,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";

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

const { payCash, print, rowNamed, seated, sendDishes, serve } = closeBillHelpers(() => at);

/** A fresh bill with the full-menu dishes sent and fired. */
async function billOf(...dishes: Parameters<typeof sendDishes>[1]) {
  const bill = await seated();
  await sendDishes(bill, dishes);
  return bill;
}

/** What comes off, with each receipt line's amount as core's own preview takes it. */
async function comingOff(bill: CloseBill, saleId: SaleId) {
  return inTx(venue, async (tx) => {
    const { dishes, gross, lineAmounts } = await comingOffReceipt(tx, bill.tabId, saleId);
    const shown = dishes.map(({ dishName, quantity, amount, chargeKept }) => [
      dishName,
      quantity,
      amount,
      ...(chargeKept ? ["kept"] : []),
    ]);
    const lineIds = Object.keys(lineAmounts!);
    if (lineIds.length === 0) return { dishes: shown, gross, lines: [] };
    const preview = await previewCorrectionAmounts(
      tx,
      venue.backend,
      saleId,
      venue.cfg.nodeId,
      { gross, lineAmounts: lineAmounts! },
      AS_ADMITTED,
    );
    const names = await tx
      .select({ id: saleLines.id, name: saleLines.name })
      .from(saleLines)
      .where(inArray(saleLines.id, lineIds));
    const nameOf = new Map(names.map(({ id, name }) => [id, name]));
    expect(lineIds).toHaveLength(preview.allocations.length);
    return {
      dishes: shown,
      gross: preview.gross,
      lines: preview.allocations.map(({ saleLineId, gross }) => [nameOf.get(saleLineId), gross]),
    };
  });
}

describe("dishes of the full menu", () => {
  it("a portion's share of each receipt line, extras included", async () => {
    const bill = await billOf(
      { name: "Soup", quantity: "3", extras: [spec.bread] },
      { name: "Water" },
    );
    await serve(bill, "Soup");
    await serve(bill, "Water");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [
        ["Soup", "1.000", "7.50"],
        ["Soup", "1.000", "7.50"],
      ],
      gross: "15.00",
      lines: [
        ["Soup", "12.00"],
        ["Bread", "3.00"],
      ],
    });
  });

  it("takes only the unserved part of a part-served line", async () => {
    const bill = await billOf({ name: "Soup", extras: [spec.bread] });
    await makeSpecRowOfTwo(spec, (await rowNamed(bill, "Soup")).id, 1200);
    await serve(bill, "Soup", 0, "1.000");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [["Soup", "1.000", "6.75"]],
      gross: "6.75",
      lines: [
        ["Soup", "6.00"],
        ["Bread", "0.75"],
      ],
    });
  });

  it("takes nothing off a bill handed over whole", async () => {
    const bill = await billOf({ name: "Soup" }, { name: "Burger" });
    const saleId = await print(bill);
    expect((await comingOff(bill, saleId)).gross).toBe("18.00");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ collectedAt: new Date().toISOString() })
        .where(eq(workingOrders.id, bill.tabId)),
    );
    expect(await comingOff(bill, saleId)).toEqual({ dishes: [], gross: "0.00", lines: [] });
  });
});

it("refuses a receipt whose lines do not match the bill's", async () => {
  const bill = await billOf({ name: "Soup" }, { name: "Burger" });
  const other = await billOf({ name: "Soup" });
  await print(bill);
  const saleId = await print(other);
  await expect(comingOff(bill, saleId)).rejects.toMatchObject({
    code: "sale.correction_history_unusable",
  });
});

/** Sends a Daily menu, fired: Soup with bread and Sirloin, 14.00 + 1.50 + 5.00. */
const sendDaily = (bill: CloseBill) =>
  sendSpecDishes(
    spec,
    bill,
    [
      { dish: "Soup", from: spec.daily, extras: [spec.bread] },
      { dish: "Sirloin", from: spec.daily },
    ],
    "fire",
  );

const DAILY_OFF = {
  dishes: [
    ["Soup", "1.000", "15.50"],
    ["Sirloin", "1.000", "5.00"],
  ],
  gross: "20.50",
  lines: [
    ["Bread", "1.50"],
    ["Sirloin", "5.00"],
    ["Daily menu", "14.00"],
  ],
};

describe("a set menu", () => {
  it("a set menu, one dish served, then none", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await sendDishes(bill, [{ name: "Burger" }]);
    await serve(bill, "Soup");
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [
        ["Sirloin", "1.000", "0.00", "kept"],
        ["Burger", "1.000", "12.00"],
      ],
      gross: "12.00",
      lines: [["Burger", "12.00"]],
    });

    const none = await seated();
    await sendDaily(none);
    await sendDishes(none, [{ name: "Burger" }]);
    await serve(none, "Burger");
    expect(await comingOff(none, await print(none))).toEqual(DAILY_OFF);
  });

  it("stays whole when one of its dishes was cancelled with its charge kept", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await cancelSpecLineKeepingCharge(spec, bill.tabId, (await rowNamed(bill, "Soup")).id);
    expect(await comingOff(bill, await print(bill))).toEqual({
      dishes: [["Sirloin", "1.000", "0.00", "kept"]],
      gross: "0.00",
      lines: [],
    });
  });

  it("comes off a receipt that takes off a payment on account", async () => {
    const bill = await seated();
    await sendDaily(bill);
    await sendDishes(bill, [{ name: "Burger" }]);
    await serve(bill, "Burger");
    await payCash(bill, "5.00", true);
    const saleId = await print(bill);
    expect((await specSaleLines(spec, bill.tabId)).map(({ advanceRole }) => advanceRole)).toContain(
      "deduction",
    );
    expect(await comingOff(bill, saleId)).toEqual(DAILY_OFF);
  });
});

it("a receipt made a full invoice takes the amounts off the full invoice's lines", async () => {
  const bill = await billOf({ name: "Soup", extras: [spec.bread] }, { name: "Burger" });
  await serve(bill, "Burger");
  const saleId = await print(bill);
  const seriesId = brandSeriesId(
    await inTx(venue, (tx) => readLiveSeriesIdTx(tx, venue.cfg.nodeId, "standard")),
  );
  const { invoiceSaleId } = await reissue(
    { ...venue, seriesId, operatorId: venue.operator.personId },
    saleId,
  );
  expect(await comingOff(bill, saleId)).toEqual({
    dishes: [["Soup", "1.000", "7.50"]],
    gross: "7.50",
    lines: [
      ["Soup", "6.00"],
      ["Bread", "1.50"],
    ],
  });
  const { lineAmounts } = await inTx(venue, (tx) => comingOffReceipt(tx, bill.tabId, saleId));
  const invoice = await specSaleLines(spec, bill.tabId, invoiceSaleId);
  expect(lineAmounts).toEqual({ [invoice[0]!.id]: 600, [invoice[1]!.id]: 150 });
});
