import { expect, it } from "vitest";
import { CORE_MIGRATIONS, collectionSchedule, withTransaction } from "@waitron/db";
import { seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { collectionTimes, saveCollection } from "./collection.js";

it("allows a start exactly now, refuses a past start and prepares Now immediately", () => {
  const wantedAt = new Date("2026-10-25T02:10:00+01:00");
  const start = new Date("2026-10-25T02:50:00+02:00");
  const later = new Date("2026-10-25T02:51:00+02:00");
  const request = { wantedAt, preparationMinutes: 20, now: false };
  expect(collectionTimes(request, start)).toEqual({ wantedAt, lastOrdersAt: start });
  expect(collectionTimes(request, later)).toBeNull();
  expect(collectionTimes({ ...request, now: true }, new Date(wantedAt.getTime() + 1))).toBeNull();
  for (const preparationMinutes of [-1, NaN])
    expect(collectionTimes({ ...request, preparationMinutes }, start)).toBeNull();
  expect(collectionTimes({ ...request, now: true }, later)).toEqual({
    wantedAt,
    lastOrdersAt: later,
  });
});

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("keeps the preparation and pickup instants distinct in the repeated hour", async () => {
  await seedVenue(suite.db, { name: "Dining room", invoiceLocales: ["es"] });
  await withTransaction(suite.db, async (tx) => {
    const order = await seedWorkingOrder(tx);
    const times = collectionTimes(
      {
        wantedAt: new Date("2026-10-25T02:10:00+01:00"),
        preparationMinutes: 20,
        now: false,
      },
      new Date("2026-10-25T01:00:00+02:00"),
    )!;
    await saveCollection(
      tx,
      order.id,
      { ...times, countedAt: times.wantedAt.toISOString() },
      {
        name: "Sam",
        email: "sam@example.org",
        language: "en",
      },
    );
    expect(await tx.select().from(collectionSchedule)).toMatchObject([
      {
        orderId: order.id,
        prepareAt: "2026-10-25T00:50:00.000Z",
        wantedAt: "2026-10-25T01:10:00.000Z",
      },
    ]);
  });
});

it("counts Now against the nearest slot while keeping the actual estimate and immediate start", async () => {
  await seedVenue(suite.db, { name: "Dining room", invoiceLocales: ["es"] });
  await withTransaction(suite.db, async (tx) => {
    const order = await seedWorkingOrder(tx);
    const times = collectionTimes(
      { wantedAt: new Date("2026-12-23T12:32Z"), preparationMinutes: 20, now: true },
      new Date("2026-12-23T12:12Z"),
    )!;
    await saveCollection(
      tx,
      order.id,
      { ...times, countedAt: "2026-12-23T13:30:00+01:00" },
      { name: "Sam", email: "sam@example.org", language: "en" },
    );
    expect(await tx.select().from(collectionSchedule)).toMatchObject([
      {
        prepareAt: "2026-12-23T12:12:00.000Z",
        wantedAt: "2026-12-23T12:32:00.000Z",
        countedAt: "2026-12-23T12:30:00.000Z",
      },
    ]);
  });
});
