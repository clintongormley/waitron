import { randomUUID } from "node:crypto";
import { openVisit, tableCodes } from "./guest-visit.js";
import { changeGuestDish } from "./guest-dish.js";

import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { floorZones, orderEvents, orderGroups, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readRows } from "./adjustment-rows.js";
import {
  takeCashContribution,
  seatedWith,
  provisionBillVenue,
  seatedHeldWith,
} from "./testing/bill-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function cancellation(held = true, ...more: string[]) {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const {
    partyId,
    tableId,
    tabId: billId,
  } = await (held ? seatedHeldWith : seatedWith)(venue, "Octopus", ...more);
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const now = () => new Date();
  const code = (await withTransaction(db, (tx) => tableCodes(tx, ring, false))).get(tableId)!;
  const visit = await openVisit(db, ring, code, now().getTime());
  if ("error" in visit) throw new Error(visit.error);
  const [dish] = await withTransaction(db, (tx) => readRows(tx, billId));
  const body = { submissionId: randomUUID(), billId, change: { kind: "cancel" } };
  const send = (id = dish!.id, value = body) =>
    changeGuestDish({ db, ring, now, cfg: venue.cfg, serving: () => true }, visit.pass, id, value);
  return { partyId, venue, billId, send, body };
}

it("returns the saved bill after cancellation only for the same dish path", async () => {
  const db = suite.db;
  const { send, body, partyId, venue, billId } = await cancellation();
  const first = await send();
  expect(first).toMatchObject({ table: { bill: { courses: [], total: "0.00" } } });
  expect(await send()).toEqual(first);
  expect(await withTransaction(db, (tx) => readRows(tx, billId))).toEqual([]);
  const [group] = await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId));
  expect(group).toMatchObject({ state: "removed", submittedBy: venue.operatorId });
  expect(
    await db.select().from(orderEvents).where(eq(orderEvents.kind, "group.removed")),
  ).toMatchObject([
    { groupId: group!.id, actorId: null, actorDeviceId: null, detail: { source: "customer" } },
  ]);
  expect(await send(randomUUID())).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(await send(undefined, { ...body, submissionId: randomUUID() })).toMatchObject({
    status: 409,
    error: { code: "dish.gone" },
  });
});

it("rechecks dispatch without a kitchen screen", async () => {
  const { send } = await cancellation(false);
  expect(await send()).toMatchObject({
    status: 409,
    error: { code: "dish.started", params: { state: "sent" } },
  });
});

it("rolls back cancellation below the cash already received", async () => {
  const { venue, billId, send } = await cancellation();
  await takeCashContribution(venue, billId, "3.50");
  expect(await send()).toMatchObject({ status: 409, error: { code: "bill.covered" } });
  expect(await withTransaction(suite.db, (tx) => readRows(tx, billId))).toHaveLength(1);
  expect(
    await suite.db.select().from(orderEvents).where(eq(orderEvents.kind, "group.removed")),
  ).toEqual([]);
});

it("allows cancellation down to the amount already paid", async () => {
  const { venue, billId, send } = await cancellation(true, "Octopus");
  await takeCashContribution(venue, billId, "20.00");
  expect(await send()).toMatchObject({
    table: { bill: { total: "20.00", paid: "20.00", owed: "0.00" } },
  });
});
