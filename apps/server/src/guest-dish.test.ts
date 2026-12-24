import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { orderEvents, orderGroups, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { removeFromLine } from "./working-order-removal.js";
import { provisionBillVenue, seatedHeldWith } from "./testing/bill-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

it("credits the guest who removes the last held dish and keeps the original waiter", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tabId, partyId } = await seatedHeldWith(venue, "Small beer");
  await withTransaction(db, async (tx) => {
    const [dish] = await readRows(tx, tabId);
    await removeFromLine(tx, venue.cfg, tabId, voidTargetOf(dish!), null, {
      source: "customer",
      deviceId: null,
    });
    expect(await readRows(tx, tabId)).toEqual([]);
  });
  const [group] = await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId));
  expect(group).toMatchObject({ state: "removed", submittedBy: venue.operatorId });
  expect(
    await db.select().from(orderEvents).where(eq(orderEvents.kind, "group.removed")),
  ).toMatchObject([
    { groupId: group!.id, actorId: null, actorDeviceId: null, detail: { source: "customer" } },
  ]);
});
