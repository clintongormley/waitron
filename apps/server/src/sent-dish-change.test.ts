import { updateOrderLine } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  kitchenNotices,
  parties,
  printJobs,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readDrafts, saveDraft } from "./order-drafts.js";
import { attachPrinterToStation } from "./station-printers.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { fireAll, serveLine } from "./testing/serve-line.js";
import { setChangesAfterSending } from "./testing/changes-after-sending.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import {
  inTx,
  provisionBillVenue,
  send,
  groupedTabWith,
  type BillVenue,
} from "./testing/bill-venue.js";

let venue: BillVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

/** A party's bill with a sent Steak at line 1, its station printing to a printer of its own. */
async function billWithSentDish(quantity = "1") {
  const billId = await groupedTabWith(venue, "Steak");
  if (quantity !== "1")
    await inTx(venue, (tx) =>
      updateOrderLine(tx, venue.cfg, billId, 1, { quantity }, 0, venue.operatorId),
    );
  await inTx(venue, (tx) => fireAll(tx, venue.cfg, billId));
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  const dish = await kitchenItemOf(billId, 1);
  const printerId = await inTx(venue, async (tx) => {
    const { id } = await createPrinter(tx, {
      name: `Kitchen ${randomUUID().slice(0, 8)}`,
      transport: "cloud_poll",
      pollId: randomUUID(),
    });
    await attachPrinterToStation(tx, { stationId: dish!.stationId!, printerId: id });
    return id;
  });
  return { billId, partyId: order!.partyId!, dish: dish!, printerId };
}
type Bill = Awaited<ReturnType<typeof billWithSentDish>>;

async function kitchenItemOf(billId: string, lineNo: number) {
  const [row] = await venue.db
    .select({
      id: ticketItems.id,
      stationId: ticketItems.stationId,
      firedAt: ticketItems.firedAt,
      note: ticketItems.note,
      state: ticketItems.state,
      preparingAt: ticketItems.preparingAt,
      readyAt: ticketItems.readyAt,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)));
  return row ?? null;
}

/** `operatorId`'s New order on the bill, holding a Small beer. */
async function saveNewOrder(bill: Bill, operatorId: string) {
  const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, bill.billId));
  return inTx(venue, (tx) =>
    saveDraft(tx, bill.partyId, operatorId, {
      billId: bill.billId,
      expectedEdit,
      draftId: expectedEdit.draftId,
      revision: expectedEdit.draftRevision ?? 0,
      lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
    }),
  );
}

async function revisionOf(billId: string) {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return order!.revision;
}

it("does not mount the retired Recall routes", async () => {
  for (const path of [
    `/api/parties/${randomUUID()}/lines/${randomUUID()}/recall`,
    `/api/working-orders/${randomUUID()}/lines/recall`,
  ]) {
    const response = await venue.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    await response.text();
    expect(response.status).toBe(404);
  }
});

it("requires the whole row observation before Change dish can lower a sent count", async () => {
  const bill = await billWithSentDish("2");
  const answer = await send(
    venue.app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${bill.billId}/lines/1`,
    {
      revision: await revisionOf(bill.billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.billId)),
      quantity: "1",
    },
  );
  expect(answer).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "portionLineNos" } },
  });
  const [line] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, bill.billId));
  expect(line!.quantity).toBe(2000);
});

const changeNote = async (bill: Bill) =>
  send(venue.app, venue.cookie, "PUT", `/api/working-orders/${bill.billId}/lines/1`, {
    revision: await revisionOf(bill.billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.billId)),
    note: "no onions",
    portionLineNos: [],
  });

const noticesOf = (billId: string) =>
  venue.db
    .select({ kind: kitchenNotices.kind })
    .from(kitchenNotices)
    .where(eq(kitchenNotices.workingOrderId, billId));

const slipsAt = async (printerId: string) =>
  (
    await venue.db
      .select({ payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.printerId, printerId))
  ).map((job) => decodeTicket(job.payload));

function frozen() {
  return Object.fromEntries(
    venue.db
      .all<{ name: string }>(sql`select name from sqlite_master where type='table' order by name`)
      .map(({ name }) => [
        name,
        venue.db
          .all<Record<string, unknown>>(sql`select * from ${sql.identifier(name)} order by rowid`)
          .map((row) => (name === "devices" ? { ...row, last_seen_at: null } : row)),
      ]),
  );
}

describe("changing a sent dish while a New order waits on the bill", () => {
  it("recalls and re-sends the dish, leaves the New order as it was, and still sends it after", async () => {
    const bill = await billWithSentDish();
    const saved = await saveNewOrder(bill, venue.operatorId);
    const draftsBefore = await inTx(venue, (tx) => readDrafts(tx, bill.partyId));

    const answer = await changeNote(bill);

    expect(answer.status).toBe(200);
    expect(await noticesOf(bill.billId)).toEqual([{ kind: "recalled" }]);
    // The venue's kitchen reads Spanish: a RECALLED slip heads "RETIRADO".
    const recalledSlips = (await slipsAt(bill.printerId)).filter((slip) =>
      slip.includes("*** RETIRADO ***"),
    );
    expect(recalledSlips).toHaveLength(1);
    expect(recalledSlips[0]).toContain("CHULETA");
    const fresh = await kitchenItemOf(bill.billId, 1);
    expect(fresh).toMatchObject({ note: "no onions" });
    expect(fresh!.id).not.toBe(bill.dish.id);
    expect(fresh!.firedAt).not.toBeNull();

    const draftsAfter = await inTx(venue, (tx) => readDrafts(tx, bill.partyId));
    expect(draftsAfter).toEqual(draftsBefore);
    expect(draftsAfter).toEqual([
      expect.objectContaining({ id: saved.edit.draftId, revision: saved.edit.draftRevision }),
    ]);

    const [party] = await venue.db.select().from(parties).where(eq(parties.id, bill.partyId));
    const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, bill.billId));
    const submitted = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${bill.partyId}/drafts/${saved.edit.draftId}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        expectedPartyRevision: party!.revision,
        expectedEdit,
        draftRevision: expectedEdit.draftRevision,
        groups: [{ release: "fire", lineIds: draftsAfter[0]!.lines.map((line) => line.id) }],
      },
    );

    expect(submitted.status).toBe(200);
    const lines = await venue.db
      .select({
        lineNo: workingOrderLines.lineNo,
        kitchenName: workingOrderLines.kitchenName,
        sentAt: workingOrderLines.sentAt,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, bill.billId))
      .orderBy(workingOrderLines.lineNo);
    expect(lines).toEqual([
      expect.objectContaining({ lineNo: 1, kitchenName: "CHULETA" }),
      { lineNo: 2, kitchenName: "BEER SMALL", sentAt: expect.any(String) },
    ]);
    expect((await kitchenItemOf(bill.billId, 2))!.firedAt).not.toBeNull();
  });

  it("refuses the change while another person's New order is on the bill, changing nothing", async () => {
    const bill = await billWithSentDish();
    const owned = await saveNewOrder(bill, venue.adminId);
    const before = frozen();

    const answer = await changeNote(bill);

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "draft.taken_over",
      params: { billId: bill.billId, draftId: owned.edit.draftId, ownerId: venue.adminId },
    });
    expect(frozen()).toEqual(before);
  });
});

describe("changing a started dish the kitchen agreed to change", () => {
  async function startedDish(quantity = "1") {
    const bill = await billWithSentDish(quantity);
    await inTx(venue, (tx) => advanceTicketItem(tx, bill.dish.id, "preparing"));
    return bill;
  }
  const change = async (bill: Bill, body: Record<string, unknown>) =>
    send(venue.app, venue.cookie, "PUT", `/api/working-orders/${bill.billId}/lines/1`, {
      revision: await revisionOf(bill.billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.billId)),
      portionLineNos: [],
      ...body,
    });
  const startedNotices = (billId: string) =>
    venue.db
      .select({ kind: kitchenNotices.kind, wasStarted: kitchenNotices.wasStarted })
      .from(kitchenNotices)
      .where(eq(kitchenNotices.workingOrderId, billId));

  it("changes the dish in place, telling the kitchen it was being made", async () => {
    const bill = await startedDish();

    const answer = await change(bill, { note: "no onions", kitchenAgreed: true });

    expect(answer.status).toBe(200);
    expect(await startedNotices(bill.billId)).toEqual([{ kind: "recalled", wasStarted: true }]);
    const recalledSlips = (await slipsAt(bill.printerId)).filter((slip) =>
      slip.includes("*** RETIRADO ***"),
    );
    expect(recalledSlips).toHaveLength(1);
    const fresh = await kitchenItemOf(bill.billId, 1);
    expect(fresh).toMatchObject({ note: "no onions" });
    expect(fresh!.id).not.toBe(bill.dish.id);
    expect(fresh!.firedAt).not.toBeNull();
  });

  const cancelStage = (bill: Bill) =>
    inTx(venue, async (tx) => {
      const [dish] = await tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(
          and(eq(workingOrderLines.workingOrderId, bill.billId), eq(workingOrderLines.lineNo, 1)),
        );
      return (await readCancellationContext(tx, bill.partyId, dish!.id)).stage;
    });

  it("keeps the replacement started, so Cancel still asks whether to charge", async () => {
    const bill = await startedDish();
    const { preparingAt } = (await kitchenItemOf(bill.billId, 1))!;
    expect(preparingAt).not.toBeNull();

    expect((await change(bill, { note: "no onions", kitchenAgreed: true })).status).toBe(200);

    expect(await kitchenItemOf(bill.billId, 1)).toMatchObject({
      note: "no onions",
      state: "preparing",
      preparingAt,
      readyAt: null,
    });
    expect(await cancelStage(bill)).toBe("started");
  });

  it("sends a ready dish back to preparing, keeping when the kitchen started it", async () => {
    const bill = await startedDish();
    await inTx(venue, (tx) => advanceTicketItem(tx, bill.dish.id, "ready"));
    const { preparingAt } = (await kitchenItemOf(bill.billId, 1))!;

    expect((await change(bill, { note: "no onions", kitchenAgreed: true })).status).toBe(200);

    expect(await kitchenItemOf(bill.billId, 1)).toMatchObject({
      state: "preparing",
      preparingAt,
      readyAt: null,
    });
  });

  it("treats a dish the box shows queued as started once the kitchen agreed", async () => {
    const bill = await billWithSentDish();
    expect(await cancelStage(bill)).toBe("not_started");

    expect((await change(bill, { note: "no onions", kitchenAgreed: true })).status).toBe(200);

    expect(await startedNotices(bill.billId)).toEqual([{ kind: "recalled", wasStarted: true }]);
    const fresh = await kitchenItemOf(bill.billId, 1);
    expect(fresh).toMatchObject({ state: "preparing", preparingAt: expect.any(String) });
    expect(await cancelStage(bill)).toBe("started");
  });

  it("leaves an ordinary change of a dish not started queued", async () => {
    const bill = await billWithSentDish();

    expect((await change(bill, { note: "no onions" })).status).toBe(200);

    expect(await startedNotices(bill.billId)).toEqual([{ kind: "recalled", wasStarted: false }]);
    expect(await kitchenItemOf(bill.billId, 1)).toMatchObject({
      state: "queued",
      preparingAt: null,
    });
    expect(await cancelStage(bill)).toBe("not_started");
  });

  it("refuses the change without the kitchen's agreement, changing nothing", async () => {
    const bill = await startedDish();
    const before = frozen();

    expect(await change(bill, { note: "no onions" })).toMatchObject({
      status: 409,
      json: { code: "ticket.already_started", params: { ticketItemId: bill.dish.id } },
    });
    expect(frozen()).toEqual(before);
  });

  it.each(["never", "held"] as const)(
    "refuses a station set to %s, even with the kitchen's agreement",
    async (setting) => {
      const bill = await startedDish();
      await inTx(venue, (tx) => setChangesAfterSending(tx, setting, [bill.dish.stationId!]));
      try {
        const before = frozen();
        expect(await change(bill, { note: "no onions", kitchenAgreed: true })).toMatchObject({
          status: 409,
          json: { code: "ticket.already_fired", params: { workingOrderId: bill.billId } },
        });
        expect(frozen()).toEqual(before);
      } finally {
        await inTx(venue, (tx) =>
          setChangesAfterSending(tx, "held-or-waiting", [bill.dish.stationId!]),
        );
      }
    },
  );

  it("refuses a lower count, even with the kitchen's agreement", async () => {
    const bill = await startedDish("2");
    const before = frozen();

    expect(await change(bill, { quantity: "1", kitchenAgreed: true })).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "quantity" } },
    });
    expect(frozen()).toEqual(before);
  });

  it("refuses a served dish, even with the kitchen's agreement", async () => {
    const bill = await startedDish();
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.billId, 1));
    const before = frozen();

    expect(await change(bill, { note: "no onions", kitchenAgreed: true })).toMatchObject({
      status: 409,
      json: { code: "ticket.already_served", params: { workingOrderId: bill.billId } },
    });
    expect(frozen()).toEqual(before);
  });

  it("refuses an agreement that is not true or false", async () => {
    const bill = await startedDish();
    const before = frozen();

    expect(await change(bill, { note: "no onions", kitchenAgreed: "yes" })).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "kitchenAgreed" } },
    });
    expect(frozen()).toEqual(before);
  });

  it("refuses the agreement on a bill holding money", async () => {
    const bill = await startedDish();
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${bill.billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "1.00",
        method: "cash",
        tendered: "1.00",
        applied: "1.00",
        tip: "0.00",
      },
    );
    expect(paid.status).toBe(200);
    const before = frozen();

    expect(await change(bill, { note: "no onions", kitchenAgreed: true })).toMatchObject({
      status: 409,
      json: { code: "bill.payments_received", params: { workingOrderId: bill.billId } },
    });
    expect(frozen()).toEqual(before);
  });
});
