import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { orderGroups, parties, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { placeGroups } from "./order-group-submission.js";
import { send } from "./testing/bill-venue.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";

let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

type DraftView = {
  id: string;
  billId: string;
  revision: number;
  lines: { id: string; slot: number; joinGroupId: string | null; afterGroupId: string | null }[];
};

async function partyRevision(partyId: string) {
  const [party] = await inTx(venue, (tx) =>
    tx.select().from(parties).where(eq(parties.id, partyId)),
  );
  return party!.revision;
}

async function dishesOf(billId: string) {
  const rows = await inTx(venue, (tx) =>
    tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.filter((row) => row.parentLineId === null);
}

async function heldGroups(partyId: string) {
  const held = await inTx(venue, (tx) =>
    tx
      .select({ id: orderGroups.id })
      .from(orderGroups)
      .where(and(eq(orderGroups.partyId, partyId), eq(orderGroups.state, "held")))
      .orderBy(asc(orderGroups.position)),
  );
  return held.map(({ id }) => id);
}

async function draftOf(partyId: string, billId: string): Promise<DraftView> {
  const read = await send(venue.app, venue.cookie.staff, "GET", `/api/parties/${partyId}/drafts`);
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return (read.json as { drafts: DraftView[] }).drafts.find((open) => open.billId === billId)!;
}

/**
 * Bill A holds Burger then Steak, each in a held group of its own; bill B, on the same party, has
 * a New order whose Bread joins Steak's group.
 */
async function joinedAcrossBills() {
  const bill = await billWith(venue, []);
  await inTx(venue, async (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      expectedEdit: await readBillEditState(tx, bill.billId),
      groups: [
        { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
        { lines: [{ menuItemId: venue.item("Steak"), quantity: "1" }], release: "hold" },
      ],
      operatorId: venue.staffId,
      billId: bill.billId,
    }),
  );
  const [burger, steak] = await dishesOf(bill.billId);
  const opened = await send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/parties/${bill.partyId}/bills`,
    {
      expectedPartyRevision: await partyRevision(bill.partyId),
    },
  );
  expect(opened.status, JSON.stringify(opened.json)).toBe(200);
  const { billId } = opened.json as { billId: string };
  const saved = await send(
    venue.app,
    venue.cookie.staff,
    "PUT",
    `/api/parties/${bill.partyId}/drafts`,
    {
      billId,
      draftId: null,
      revision: 0,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lines: [
        { menuItemId: venue.item("Bread"), quantity: "1", slot: 0, joinGroupId: steak!.groupId },
      ],
    },
  );
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const before = await draftOf(bill.partyId, billId);
  return { ...bill, burger: burger!, steak: steak!, otherBillId: billId, before };
}

/** Bill B's Bread stands where Steak's group stood, and sends as a held group there. */
async function expectSendableInPlace(fixture: Awaited<ReturnType<typeof joinedAcrossBills>>) {
  const { partyId, otherBillId, burger, before } = fixture;
  expect(await heldGroups(partyId)).toEqual([burger.groupId]);
  const draft = await draftOf(partyId, otherBillId);
  expect(draft.revision).toBe(before.revision + 1);
  const [bread] = draft.lines;
  expect(bread).toMatchObject({ slot: 1, joinGroupId: null, afterGroupId: burger.groupId });
  const sent = await send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/parties/${partyId}/drafts/${draft.id}/submit`,
    {
      dining: "eat_in",
      submissionId: randomUUID(),
      draftRevision: draft.revision,
      expectedPartyRevision: await partyRevision(partyId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, otherBillId)),
      groups: [{ lineIds: [bread!.id], release: "hold", afterGroupId: bread!.afterGroupId }],
    },
  );
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  const [sentBread] = await dishesOf(otherBillId);
  expect(await heldGroups(partyId)).toEqual([burger.groupId, sentBread!.groupId]);
}

describe("another bill's New order naming a held group that ends for being empty", () => {
  it("stays sendable, held in the same place, after Cancel item takes the group's last dish", async () => {
    const fixture = await joinedAcrossBills();
    const { partyId, billId, steak } = fixture;
    const [bill] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    const cancelled = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${partyId}/lines/${steak.id}/cancel-item`,
      {
        quantity: "1",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        outcome: "remove_charge",
        expectedPartyRevision: await partyRevision(partyId),
        expectedBillRevision: bill!.revision,
        expectedContext: await readCancellationContext(venue.db, partyId, steak.id),
        submissionId: randomUUID(),
        reasonId: venue.reasonId.houseVoid,
      },
    );
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    await expectSendableInPlace(fixture);
  });

  it("stays sendable, held in the same place, after Fire now sends the group's last dish", async () => {
    const fixture = await joinedAcrossBills();
    const { partyId, steak } = fixture;
    const fired = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${partyId}/groups/fire-line`,
      {
        lineId: steak.id,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
      },
    );
    expect(fired.status, JSON.stringify(fired.json)).toBe(200);
    await expectSendableInPlace(fixture);
  });
});
