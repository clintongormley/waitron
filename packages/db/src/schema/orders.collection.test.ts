import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import { seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { isRefusal } from "../unique-violation.js";
import { collectionSchedule, workingOrders } from "./orders.js";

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
  const cancel = async (cancelledAt: string | null) =>
    db
      .update(collectionSchedule)
      .set({ cancelledAt })
      .returning({ at: collectionSchedule.cancelledAt });
  const first = "2026-12-23T12:00:00.000Z";
  expect(await cancel(first)).toEqual([{ at: first }]);
  for (const replacement of [null, guest.prepareAt]) {
    const error = await captureError(() => cancel(replacement));
    expect(triggerRaised(error, "collection cancellation time cannot change")).toBe(true);
  }
  expect(await cancel(first)).toEqual([{ at: first }]);
});

it.each(["delete", "replace", "move", "release", "handover", "erase earlier release"] as const)(
  "protects the collection decision: %s",
  async (action) => {
    const { db } = suite;
    await seedVenue(db, { name: "Dining room", invoiceLocales: ["es"] });
    const order = await seedWorkingOrder(db);
    const first = "2026-12-23T12:00:00.000Z";
    const released = action === "erase earlier release";
    await db.insert(collectionSchedule).values({
      orderId: order.id,
      wantedAt: first,
      countedAt: first,
      prepareAt: first,
      name: "Sam",
      email: "sam@example.org",
      language: "en",
      cancelledAt: released ? null : first,
      releasedAt: released ? first : null,
    });
    if (released) await db.update(collectionSchedule).set({ cancelledAt: first });
    const other = await seedWorkingOrder(db);
    await db.update(workingOrders).set({ status: "settled", settledAt: first });
    const changes = {
      delete: sql`delete from collection_schedule`,
      replace: sql`insert or replace into collection_schedule (order_id,wanted_at,counted_at,prepare_at,name,email,language) select order_id,wanted_at,counted_at,prepare_at,name,email,language from collection_schedule`,
      move: sql`update collection_schedule set order_id = ${other.id}`,
      release: sql`update collection_schedule set released_at = ${first}`,
      handover: sql`update working_orders set collected_at = ${first} where id = ${order.id}`,
      "erase earlier release": sql`update collection_schedule set released_at = null`,
    };
    const error = await captureError(() => db.run(changes[action]));
    expect(
      triggerRaised(
        error,
        action === "handover"
          ? "working order cannot make that transition"
          : "collection cancellation time cannot change",
      ),
    ).toBe(true);
  },
);

it("indexes the preparation start for the kitchen release worker", async () => {
  const indexed = await suite.db.execute<{ name: string }>(sql`
    select i.name from pragma_index_list('collection_schedule') l, pragma_index_info(l.name) i
    where i.seqno = 0`);
  expect(indexed.rows).toContainEqual({ name: "prepare_at" });
});
