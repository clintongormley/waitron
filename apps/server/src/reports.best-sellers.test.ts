import { beforeEach, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import { businessDayAt, nodeId } from "@waitron/shared";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { reopenBills, setupReopenVenue, type ReopenVenue } from "./testing/reopened-bill-venue.js";
import "./errors.js";

let current: ReopenVenue;
const dbOf = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
});
beforeEach(async () => {
  current = await setupReopenVenue(dbOf.db);
});
const { add, taken, print, reopen, discount, linesOfBill, takeOff, close, run } = reopenBills(
  () => current,
);

async function report(at: Date, box = current.spec.venue.cfg.nodeId) {
  return run(async (tx) => {
    const clock = await resolveVenueClock(tx, current.spec.venue.cfg.nodeId);
    const day = businessDayAt(clock, at);
    const rows = await computeTopSellers(tx, {
      ...clock,
      fromBusinessDay: day,
      toBusinessDay: day,
      nodeIds: [box],
      limit: 10,
    });
    return Object.fromEntries(rows.map((row) => [row.name, row.quantity]));
  });
}

it("counts a free dish taken off without a correction on the day of close, even after a later price change", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "Toast");
  await discount(billId, "Toast");
  await print(billId);
  const original = venue.clock.now().instant;
  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  const today = later.now().instant;
  await reopen(billId);
  const toast = (await linesOfBill(billId)).find((line) => line.name === "Toast")!;
  await takeOff(toast.id);
  expect((await close(billId)).saleId).toBeNull();
  expect(await report(today)).toEqual({ Toast: "-1.000" });
  await reopen(billId);
  await add(billId, "House wine");
  await discount(billId, "Rice pot");
  expect((await close(billId)).saleId).not.toBeNull();
  expect(await report(original)).toEqual({
    Toast: "1.000",
    "Rice pot": "1.000",
  });
  expect(await report(today)).toEqual({
    Toast: "-1.000",
    "Rice pot": "0.000",
    "House wine": "1.000",
  });
  expect(await report(today, nodeId(crypto.randomUUID()))).toEqual({});
  await reopen(billId);
  expect(await report(today)).toEqual({ "Rice pot": "-1.000", "House wine": "1.000" });
});

it("keeps invoice quantities when closes span two trading days", async () => {
  const { venue } = current.spec;
  const { billId } = await taken("Rice pot", "House wine");
  await print(billId);
  await reopen(billId);
  await discount(billId, "Rice pot");
  await close(billId);
  const original = venue.clock.now().instant;
  expect(await report(original)).toEqual({ "Rice pot": "1.000", "House wine": "1.000" });

  const later = await clockDayAfter(venue, billId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  await reopen(billId);
  expect((await close(billId)).saleId).toBeNull();
  expect(await report(original)).toEqual({ "Rice pot": "0.000", "House wine": "1.000" });
  expect(await report(later.now().instant)).toEqual({});
});
