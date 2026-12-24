import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import { correctedBills, setupCorrectedBills } from "./testing/corrected-bills.js";
import type { CorrectedBillVenue } from "./testing/corrected-bills.js";
import { inTx } from "./testing/party-venue.js";
import { discountSpecLine, specLineId } from "./testing/set-menu-spec-fixture.js";

let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);

/** Each item Best sellers lists, with its portions and its net. */
async function sold(): Promise<string[]> {
  const { venue } = corrected;
  const year = venue.clock.now().instant.getFullYear();
  const top = await inTx(venue, async (tx) =>
    computeTopSellers(tx, {
      ...(await resolveVenueClock(tx, venue.cfg.nodeId)),
      nodeIds: [venue.cfg.nodeId],
      fromBusinessDay: `${year - 1}-01-01`,
      toBusinessDay: `${year + 1}-12-31`,
      limit: 100,
    }),
  );
  return top.map(({ name, quantity, total }) => `${name} ${Number(quantity)} ${total}`).sort();
}

it("counts two Paellas as two once their wrong 25% is removed", async () => {
  const bill = await steps.bill([{ name: "Paella", quantity: "2" }]);
  await discountSpecLine(corrected.spec, bill.tabId, null, 2500);
  await steps.payRest(bill);
  await steps.reopen(bill);
  await steps.removeDiscounts(bill);
  await steps.payRest(bill);
  expect(await sold()).toContain("Paella 2 36.36");
});

it("counts a set menu that keeps its 50% and another added as two", async () => {
  const daily = [
    { name: "Soup", quantity: "1" },
    { name: "Ham", quantity: "1" },
  ];
  const bill = await steps.bill(daily);
  const menu = await specLineId(corrected.spec, bill.tabId, "Daily menu");
  await discountSpecLine(corrected.spec, bill.tabId, menu, 5000);
  await steps.payRest(bill);
  await steps.reopen(bill);
  await steps.order(bill, daily);
  await steps.payRest(bill);
  expect(await sold()).toEqual(
    expect.arrayContaining(["Daily menu 2 19.09", "Ham 2 4.09", "Soup 2 0.00"]),
  );
});
