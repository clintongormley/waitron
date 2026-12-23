import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import { seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { isRefusal } from "../unique-violation.js";
import { collectionSchedule } from "./orders.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("keeps one collection time and guest per existing order until release or cancellation", async () => {
  const { db } = suite;
  await seedVenue(db, { name: "Dining room", invoiceLocales: ["es"] });
  const order = await seedWorkingOrder(db);
  const guest = {
    wantedAt: "2026-12-23T12:30:00.000Z",
    countedAt: "2026-12-23T12:30:00.000Z",
    prepareAt: "2026-12-23T12:10:00.000Z",
    name: "Sam",
    email: "sam@example.org",
    language: "en",
  };
  const save = async (orderId: string) =>
    db
      .insert(collectionSchedule)
      .values({ orderId, ...guest })
      .returning();
  expect(await save(order.id)).toEqual([
    { orderId: order.id, ...guest, releasedAt: null, cancelledAt: null },
  ]);
  expect(isRefusal(await captureError(() => save(order.id)), UNIQUE_VIOLATION)).toBe(true);
  expect(isRefusal(await captureError(() => save("missing")), FOREIGN_KEY_VIOLATION)).toBe(true);
});

it("indexes the preparation start for the kitchen release worker", async () => {
  const indexed = await suite.db.execute<{ name: string }>(sql`
    select i.name from pragma_index_list('collection_schedule') l, pragma_index_info(l.name) i
    where i.seqno = 0`);
  expect(indexed.rows).toContainEqual({ name: "prepare_at" });
});
