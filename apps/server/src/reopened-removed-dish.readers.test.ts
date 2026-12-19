import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { computeAdjustmentReport } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { resolveVenueClock } from "@waitron/reporting";
import { listFreeItems } from "./free-items.js";
import { readOrderDetail } from "./orders-detail.js";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { closingEditsForTest, partyRevision } from "./testing/party-close-fixture.js";
import { removedDishBills } from "./testing/removed-dish-bills.js";
import { printBill, serve } from "./testing/split-after-print-fixture.js";
import "./errors.js";

let at: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionAdvanceVenue(db);
    db.run(sql`update departments set estimated_margin_bp = 7000`);
    db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => at.venue;
const B = removedDishBills(() => at);
const halfOff = { action: "discount_amount", amount: "0.50" };
const year = () => new Date(venue().clock.now().instant).getFullYear();

/** A takeaway bill of a Burger and a Bottle of wine, `ask` given on the burger, paid `amount`,
 * reopened in place, the burger taken off as `more` says and the bill closed. */
async function burgerRemoved(
  ask: Record<string, unknown>,
  amount: string,
  more: Record<string, unknown> = {},
) {
  const billId = await B.seatedTakeaway(["Burger", "1"], ["Bottle of wine", "1"]);
  await B.adjust(billId, (await B.dish(billId, "Burger")).id, ask);
  await B.payRest(billId, amount);
  await B.reopen(billId);
  await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo, more);
  await B.close(billId);
  return billId;
}

/** The Adjustments report's sales over this year. */
const reportedSales = () =>
  inTx(venue(), async (tx) => {
    const clock = await resolveVenueClock(tx, venue().cfg.nodeId);
    const range = {
      ...clock,
      fromBusinessDay: `${year()}-01-01`,
      toBusinessDay: `${year()}-12-31`,
    };
    return (await computeAdjustmentReport(tx, range)).overall.sales;
  });

it.each([
  ["counts a dish taken off as not sold", {}, "22.00"],
  [
    "counts a dish taken off after the kitchen started it once",
    { preparationStarted: true },
    "38.50",
  ],
] as const)("the Adjustments report %s", async (_, more, sales) => {
  const before = await reportedSales();
  await burgerRemoved(halfOff, "38.00", more);
  expect((Number(await reportedSales()) - Number(before)).toFixed(2)).toBe(sales);
});

/** A takeaway bill of `burgers` Burgers, a Bottle of wine and a Salad, `ask` given on the first
 * burger, the salad served, printed unpaid, reopened in place, that burger taken off and the bill
 * closed. */
async function printedAndBurgerRemoved(ask: Record<string, unknown>, burgers = "1") {
  const billId = await B.seatedTakeaway(
    ["Burger", burgers],
    ["Bottle of wine", "1"],
    ["Salad", "1"],
  );
  await B.adjust(billId, (await B.dish(billId, "Burger")).id, ask);
  const [party] = venue().db.all<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  );
  B.ok(await serve(venue(), party!, billId, "Salad"), "serve");
  B.ok(await printBill(venue(), party!, billId, true), "print");
  await B.reopen(billId);
  await B.cancel(billId, (await B.dish(billId, "Burger")).lineNo);
  await B.close(billId);
  return { billId, partyId: party!.partyId };
}

/** Close without paying on the bill, as its read offers it; what it filed. */
async function closeWithoutPaying(billId: string, partyId: string) {
  const path = closeWithoutPayingPath(billId);
  const read = B.ok(await send(venue().app, venue().cookie, "GET", path), "read");
  expect(read.json.refusal).toBeNull();
  const from = B.mark();
  B.ok(
    await send(venue().app, venue().cookie, "POST", path, {
      submissionId: randomUUID(),
      ending: read.json.ending,
      shown: read.json.shown,
      expectedPartyRevision: await partyRevision(venue().db, partyId),
      expectedEdits: await inTx(venue(), (tx) => closingEditsForTest(tx, partyId)),
      reason: "Guest left",
      override: { personId: venue().adminId, pin: "1234" },
    }),
    "close without paying",
  );
  return B.filedSince(from);
}

it("Close without paying takes the unserved wine off a printed bill a dish with money off was taken off", async () => {
  const { billId, partyId } = await printedAndBurgerRemoved(halfOff);
  expect(await closeWithoutPaying(billId, partyId)).toEqual([[["21.00", "-22.00"]]]);
});

it("Close without paying takes the unserved dishes off a printed bill one of two burgers from one order line with money off was taken off", async () => {
  const { billId, partyId } = await printedAndBurgerRemoved(halfOff, "2");
  expect(await closeWithoutPaying(billId, partyId)).toEqual([
    [
      ["10.00", "-16.50"],
      ["21.00", "-22.00"],
    ],
  ]);
});

it("Close without paying still refuses a printed bill whose receipt shared its money with a free dish since taken off", async () => {
  const { billId } = await printedAndBurgerRemoved({ action: "comp" });
  const read = B.ok(
    await send(venue().app, venue().cookie, "GET", closeWithoutPayingPath(billId)),
    "read",
  );
  expect(read.json.refusal).toEqual({ code: "bill.receipt_not_reducible" });
});

it("the order detail keeps a dish taken off at its menu price before the money off", async () => {
  const billId = await burgerRemoved(halfOff, "38.00");
  const detail = await inTx(venue(), (tx) => readOrderDetail(tx, billId, "all", false));
  expect(
    detail.lines.map(({ name, total, listUnitPrice }) => [name, total, listUnitPrice]),
  ).toEqual([
    ["Burger", "0.00", "16.50"],
    ["Bottle of wine", "22.00", null],
  ]);
});

it("the Given free sheet keeps a free dish taken off at its menu price and cost", async () => {
  const billId = await burgerRemoved({ action: "comp" }, "22.00", { closeConfirmed: true });
  const ids = new Set(
    venue()
      .db.all<{ id: string }>(sql`select id from adjustments where working_order_id = ${billId}`)
      .map(({ id }) => id),
  );
  const items = await inTx(venue(), async (tx) => {
    const clock = await resolveVenueClock(tx, venue().cfg.nodeId);
    const all = [];
    for (const quarter of [1, 2, 3, 4] as const)
      all.push(
        ...(await listFreeItems(tx, clock, { year: year(), period: { kind: "quarter", quarter } })),
      );
    return all;
  });
  expect(
    items
      .filter(({ adjustmentId }) => ids.has(adjustmentId))
      .map(({ item, menuPrice, amountTakenOff, estimatedCost }) => ({
        item,
        menuPrice,
        amountTakenOff,
        estimatedCost,
      })),
  ).toEqual([
    { item: "Burger", menuPrice: "16.50", amountTakenOff: "16.50", estimatedCost: "4.50" },
  ]);
});
