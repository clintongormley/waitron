import { unpaidDepartures } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it } from "vitest";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { readOrderDetail } from "./orders-detail.js";
import { reopenBills, setupReopenVenue } from "./testing/reopened-bill-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

/** A printed bill left unpaid by the day close, or by a person, as Orders shows it. */
async function departureOf(by: "day close" | "person") {
  const venue = await setupReopenVenue(suite.db);
  const bills = reopenBills(() => venue);
  const { billId } = await bills.taken("Toast");
  const saleId = await bills.print(billId);
  return bills.run(async (tx) => {
    const ana = await seedPerson(tx, { displayName: "Ana" });
    await tx.insert(unpaidDepartures).values({
      workingOrderId: billId,
      saleId,
      amount: 550,
      reopenings: 0,
      reason: "Left",
      ...(by === "day close"
        ? BY_DAY_CLOSE
        : { source: "dashboard", recordedBy: ana, authorizedBy: ana }),
    });
    return (await readOrderDetail(tx, billId, "all", false)).departure;
  });
}

it("names the box on a bill the day close left unpaid", async () => {
  expect(await departureOf("day close")).toMatchObject({
    amount: "5.50",
    recordedBy: null,
    authorizedBy: null,
    closedByBox: true,
  });
});

it("does not name the box on a bill a person left unpaid", async () => {
  const departure = await departureOf("person");
  expect(departure).toMatchObject({ recordedBy: "Ana", authorizedBy: "Ana" });
  expect(departure).not.toHaveProperty("closedByBox");
});
