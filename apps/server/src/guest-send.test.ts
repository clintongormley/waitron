import { runTableSubmission } from "./guest-send.js";
import { randomUUID } from "node:crypto";
import { orderGroups, workingOrderLines } from "@waitron/db";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { readCurrentOrders } from "./order-group-reads.js";
import { placeGuestGroups } from "./order-group-submission.js";
import {
  db,
  firedTicketLineIds,
  inTx,
  line,
  revisionOf,
  seated,
  setupVenue,
} from "./testing/order-groups.test-support.js";

it("fires a phone dish once, credits no waiter and keeps the phone off the staff view", async () => {
  const v = await setupVenue();
  const { partyId, tabId } = await seated(v);
  const revision = await revisionOf(partyId);
  const phoneId = randomUUID();
  const ids = await inTx((tx) =>
    placeGuestGroups(tx, v.cfg, partyId, tabId, phoneId, [
      { release: "fire", lines: [line(v, "steak")] },
    ]),
  );
  expect(ids).toHaveLength(1);
  expect(await firedTicketLineIds(partyId)).toEqual(ids);
  expect(await revisionOf(partyId)).toBe(revision + 1);
  expect(await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId))).toMatchObject(
    [{ submittedByCustomer: true, submittedBy: null, firedBy: null }],
  );
  expect(
    await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, tabId)),
  ).toMatchObject([{ id: ids[0], phoneId, creditedTo: null }]);
  const orders = await inTx((tx) => readCurrentOrders(tx, partyId));
  expect(orders.groups[0]!.rows).toMatchObject([{ lineId: ids[0], online: true }]);
  expect(JSON.stringify(orders)).not.toContain(phoneId);
});

it("returns the saved lines for concurrent retries and rejects another pass or changed body", async () => {
  const v = await setupVenue();
  const { partyId, tabId } = await seated(v);
  const phoneId = randomUUID();
  const body = { submissionId: randomUUID(), table: { billId: tabId }, dishes: [line(v, "steak")] };
  const send = (pass = "original", value: unknown = body) =>
    inTx((tx) =>
      runTableSubmission(tx, pass, value, async () => {
        const lineIds = await placeGuestGroups(tx, v.cfg, partyId, tabId, phoneId, [
          { release: "fire", lines: body.dishes },
        ]);
        return { table: body.table, lineIds };
      }),
    );
  const [first, repeat] = await Promise.all([send(), send()]);
  expect(repeat).toEqual(first);
  expect(first.lineIds).toHaveLength(1);
  expect(await firedTicketLineIds(partyId)).toEqual(first.lineIds);
  for (const changed of [
    () => send("other"),
    () => send("original", { ...body, dishes: [] }),
    () => send("original", { ...body, expectedRevision: 2 }),
  ]) {
    await expect(changed()).rejects.toMatchObject({ code: "submission.id_reused" });
  }
});
