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
  lines: {
    id: string;
    slot: number;
    joinGroupId: string | null;
    afterGroupId: string | null;
    beforeGroupId: string | null;
  }[];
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

/** Bill A, on a new party, holding each of these dishes in a held group of its own, in order. */
async function heldOnBill(names: readonly string[]) {
  const bill = await billWith(venue, []);
  await inTx(venue, async (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      expectedEdit: await readBillEditState(tx, bill.billId),
      groups: names.map((name) => ({
        lines: [{ menuItemId: venue.item(name), quantity: "1" }],
        release: "hold" as const,
      })),
      operatorId: venue.staffId,
      billId: bill.billId,
    }),
  );
  return { ...bill, dishes: await dishesOf(bill.billId) };
}

/** A second bill on the party, whose New order joins each dish to the held group named beside it. */
async function joiningBill(partyId: string, joins: readonly [name: string, groupId: string][]) {
  const opened = await send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/parties/${partyId}/bills`,
    {
      expectedPartyRevision: await partyRevision(partyId),
    },
  );
  expect(opened.status, JSON.stringify(opened.json)).toBe(200);
  const { billId } = opened.json as { billId: string };
  const saved = await send(venue.app, venue.cookie.staff, "PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lines: joins.map(([name, groupId]) => ({
      menuItemId: venue.item(name),
      quantity: "1",
      slot: 0,
      joinGroupId: groupId,
    })),
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  return { otherBillId: billId, before: await draftOf(partyId, billId) };
}

/**
 * Bill A holds Burger then Steak, each in a held group of its own; bill B, on the same party, has
 * a New order whose Bread joins Steak's group.
 */
async function joinedAcrossBills() {
  const bill = await heldOnBill(["Burger", "Steak"]);
  const [burger, steak] = bill.dishes;
  const other = await joiningBill(bill.partyId, [["Bread", steak!.groupId!]]);
  return { ...bill, burger: burger!, steak: steak!, ...other };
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

  it.each([
    ["no held group before them", ["Burger", "Steak", "Fish"]],
    ["a held group before them", ["Ham", "Burger", "Steak", "Fish"]],
  ])(
    "keeps their order, moving on once, when two joined groups end in one move, with %s",
    async (_, names) => {
      const bill = await heldOnBill(names);
      const fish = bill.dishes.at(-1)!;
      const [burger, steak] = bill.dishes.slice(-3, -1);
      const ham = names.length === 4 ? bill.dishes[0]! : undefined;
      const { otherBillId, before } = await joiningBill(bill.partyId, [
        ["Bread", burger!.groupId!],
        ["Salad", steak!.groupId!],
      ]);
      const moved = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/parties/${bill.partyId}/groups/move`,
        {
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevision(bill.partyId),
          expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, bill.billId))],
          moves: [
            { lineId: burger!.id, quantity: "1" },
            { lineId: steak!.id, quantity: "1" },
          ],
          target: { groupId: fish.groupId },
        },
      );
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      expect(await heldGroups(bill.partyId)).toEqual(
        ham === undefined ? [fish.groupId] : [ham.groupId, fish.groupId],
      );
      const draft = await draftOf(bill.partyId, otherBillId);
      const anchor =
        ham === undefined
          ? { afterGroupId: null, beforeGroupId: fish.groupId }
          : { afterGroupId: ham.groupId, beforeGroupId: null };
      const placeOf = ({ id }: { id: string }) => {
        const line = draft.lines.find((placed) => placed.id === id)!;
        return {
          slot: line.slot,
          joinGroupId: line.joinGroupId,
          afterGroupId: line.afterGroupId ?? null,
          beforeGroupId: line.beforeGroupId ?? null,
        };
      };
      const [bread, salad] = before.lines;
      expect([placeOf(bread!), placeOf(salad!)]).toEqual([
        { slot: 1, joinGroupId: null, ...anchor },
        { slot: 2, joinGroupId: null, ...anchor },
      ]);
      expect(draft.revision).toBe(before.revision + 1);
    },
  );
});
