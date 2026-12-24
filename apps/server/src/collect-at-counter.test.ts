import { cashPayment } from "./testing/bill-venue.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  orderEvents,
  orderGroups,
  parties,
  products,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPrinter } from "@waitron/printing";
import { kitchenNotices, setRoutingCell, writePartyAllergy } from "@waitron/venue-service";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import { recordAttendanceFact } from "./attendance-capture.js";
import { readBillEditState } from "./bill-editing.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { cancelItem } from "./line-cancel.js";
import { createStation } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { moveBill, moveSettledBillToCounter, type MoveBillOptions } from "./move-bill.js";
import { releaseHeldWorkOf } from "./order-group-release.js";
import { recordHeldPaper } from "./order-group-hold-paper.js";
import { seatTable } from "./parties.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { createTable } from "./testing/live-table.js";
import { printedLines } from "./testing/decode-ticket.js";

import {
  billWith,
  inTx,
  lineIdOf,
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

async function pay(billId: string, amount: string) {
  const paid = await cashPayment(venue, venue.cookie.staff, billId, amount);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

async function partyRevision(partyId: string) {
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
  return party!.revision;
}

async function groupsOf(partyId: string) {
  return venue.db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId));
}

async function topLines(billIds: string[]) {
  return venue.db
    .select()
    .from(workingOrderLines)
    .where(
      and(
        inArray(workingOrderLines.workingOrderId, billIds),
        isNull(workingOrderLines.parentLineId),
      ),
    );
}

async function ticketsOf(billIds: string[]) {
  return ticketItemsWithBill(venue.db).where(inArray(workingOrderLines.workingOrderId, billIds));
}

/** Use rowid to read print jobs in the order they were inserted, including ties on minting time. */
function lastJobRow() {
  return (
    venue.db.all<{ row: number | null }>(sql`select max(rowid) as row from print_jobs`)[0]!.row ?? 0
  );
}

function jobsByPrinterAfter(row: number) {
  return venue.db
    .all<{ printerId: string; payload: Uint8Array }>(
      sql`select printer_id as printerId, payload from print_jobs where rowid > ${row} order by rowid`,
    )
    .map((job) => ({ printerId: job.printerId, lines: printedLines(job.payload) }));
}

const release = (
  partyId: string,
  billIds: string[],
  attendance?: Parameters<typeof releaseHeldWorkOf>[5],
) =>
  inTx(venue, (tx: Transaction) =>
    releaseHeldWorkOf(tx, venue.cfg, partyId, billIds, venue.staffId, attendance),
  );

/** A paid bill of two Burgers in one held group, its HOLD ticket marked printed. */
async function paidHeld() {
  const p = await billWith(venue, [{ name: "Burger", quantity: "2" }], { release: "hold" });
  await venue.db
    .update(orderGroups)
    .set({ holdPrintedAt: new Date().toISOString() })
    .where(eq(orderGroups.partyId, p.partyId));
  await inTx(venue, async (tx) => {
    const held = await tx
      .selectDistinct({ groupId: orderGroups.id, stationId: ticketItems.stationId })
      .from(orderGroups)
      .innerJoin(workingOrderLines, eq(workingOrderLines.groupId, orderGroups.id))
      .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
      .where(eq(orderGroups.partyId, p.partyId));
    for (const { groupId, stationId } of held)
      await recordHeldPaper(tx, groupId, new Set([stationId!]));
  });
  await pay(p.billId, "24.00");
  return p;
}

async function cancelKeepingCharge(partyId: string, billId: string) {
  for (const line of await topLines([billId]))
    await inTx(venue, async (tx) => {
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
      await cancelItem(
        tx,
        venue.cfg,
        partyId,
        line.id,
        {
          admission: testTradingAdmission(),
          expectedEdit: await readBillEditState(tx, billId),
          expectedContext: await readCancellationContext(tx, partyId, line.id),
          expectedPartyRevision: await partyRevision(partyId),
          expectedBillRevision: bill!.revision,
          submissionId: randomUUID(),
          quantity: (line.quantity / 1000).toFixed(3),
          outcome: "keep_charge",
          reasonId: venue.reasonId.houseVoid,
        },
        venue.staffId,
      );
    });
}

describe("releaseHeldWorkOf", () => {
  it("fires a paid bill's held group", async () => {
    const p = await paidHeld();
    const before = lastJobRow();

    await release(p.partyId, [p.billId]);

    const tickets = await ticketsOf([p.billId]);
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((item) => item.firedAt !== null)).toBe(true);
    expect((await groupsOf(p.partyId)).map((group) => group.state)).toEqual(["fired"]);
    const jobs = jobsByPrinterAfter(before).map((job) => job.lines);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]![0]).toBe(`*** ${kitchenTicketWords("es").fire} ***`);
    expect(jobs[0]!.join("\n")).toContain("2 × BURG");
  });

  it("fires a group shared by two bills once", async () => {
    const p = await billWith(venue, [{ name: "Burger", quantity: "2" }], { release: "hold" });
    const split = await inTx(venue, async (tx) =>
      splitBill(tx, venue.cfg, p.billId, [{ lineNo: 1, quantity: "1" }], {
        admission: testTradingAdmission(),
        operatorId: venue.staffId,
        partyId: p.partyId,
        expectedPartyRevision: await partyRevision(p.partyId),
        expectedEdit: await readBillEditState(tx, p.billId),
      }),
    );
    const lines = await topLines([p.billId, split.billId]);
    expect(new Set(lines.map((line) => line.groupId)).size).toBe(1);
    await pay(p.billId, "12.00");
    await pay(split.billId, "12.00");

    await release(p.partyId, [p.billId, split.billId]);

    const events = await venue.db
      .select()
      .from(orderEvents)
      .where(and(eq(orderEvents.partyId, p.partyId), eq(orderEvents.kind, "group.fired")));
    expect(events).toHaveLength(1);
    const tickets = await ticketsOf([p.billId, split.billId]);
    expect(new Set(tickets.map((item) => item.workingOrderId))).toEqual(
      new Set([p.billId, split.billId]),
    );
    expect(tickets.every((item) => item.firedAt !== null)).toBe(true);
  });

  it("removes a held group whose every line was cancelled with its charge kept", async () => {
    const p = await paidHeld();
    await cancelKeepingCharge(p.partyId, p.billId);

    await release(p.partyId, [p.billId]);

    // Each portion is its own line (A803).
    expect((await topLines([p.billId])).map((line) => line.groupId)).toEqual([null, null]);
    expect((await groupsOf(p.partyId)).map((group) => group.state)).toEqual(["removed"]);
  });

  it("leaves a fired group alone", async () => {
    const p = await billWith(venue, [{ name: "Burger", quantity: "2" }], { release: "fire" });
    await pay(p.billId, "24.00");
    const groups = await groupsOf(p.partyId);
    const events = await venue.db
      .select()
      .from(orderEvents)
      .where(and(eq(orderEvents.partyId, p.partyId), sql`${orderEvents.kind} like 'group.%'`));
    const before = lastJobRow();

    await release(p.partyId, [p.billId]);

    expect(await groupsOf(p.partyId)).toEqual(groups);
    expect(
      await venue.db
        .select()
        .from(orderEvents)
        .where(and(eq(orderEvents.partyId, p.partyId), sql`${orderEvents.kind} like 'group.%'`)),
    ).toEqual(events);
    expect(jobsByPrinterAfter(before)).toEqual([]);
  });

  it("refuses with the release's own refusal", async () => {
    const p = await paidHeld();
    // Combining with a party that never answered the allergy question leaves it unanswered.
    await inTx(venue, async (tx) => {
      const table = await createTable(tx, {
        label: `M-${randomUUID().slice(0, 8)}`,
        zoneId: venue.tables.zoneId,
      });
      const seated = await seatTable(tx, venue.cfg, {
        tableId: table.id,
        guestCount: null,
        operatorId: venue.staffId,
      });
      await combineParties(tx, venue.cfg, {
        from: seated.partyId,
        into: p.partyId,
        tables: "join",
        operatorId: venue.staffId,
      });
    });

    await expect(release(p.partyId, [p.billId])).rejects.toMatchObject({
      code: "allergy.unanswered",
    });
    expect((await groupsOf(p.partyId)).map((group) => group.state)).toEqual(["held"]);
  });

  it("records the release in the working-time facts", async () => {
    const attendance = { recorder: recordAttendanceFact, clock: venue.clock };
    const fired = await paidHeld();
    const removed = await paidHeld();
    await cancelKeepingCharge(removed.partyId, removed.billId);

    await release(fired.partyId, [fired.billId], attendance);
    await release(removed.partyId, [removed.billId], attendance);

    const events = await venue.db
      .select()
      .from(orderEvents)
      .where(
        and(
          inArray(orderEvents.partyId, [fired.partyId, removed.partyId]),
          inArray(orderEvents.kind, ["group.fired", "group.removed"]),
        ),
      );
    expect(events.map((event) => [event.partyId, event.kind]).sort()).toEqual(
      [
        [fired.partyId, "group.fired"],
        [removed.partyId, "group.removed"],
      ].sort(),
    );
  });
});

/** A second station, Salads, with a printer of its own, preparing the Salad; made once. */
let salads: Promise<{ stationId: string; printerId: string }> | undefined;
function saladStation() {
  salads ??= inTx(venue, async (tx) => {
    const printer = await createPrinter(tx, {
      name: "Cold dishes",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    const station = await createStation(tx, {
      name: "Salads",
      printerIds: [printer.id],
    });
    const [salad] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, "Salad"));
    await setRoutingCell(
      tx,
      { row: { kind: "product", productId: salad!.id }, zoneId: null },
      { kind: "station", stationId: station.id },
    );
    return { stationId: station.id, printerId: printer.id };
  });
  return salads;
}

async function orderRow(billId: string) {
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return order!;
}

async function zoneOf(billId: string) {
  return inTx(venue, async (tx) => (await VENUE_SERVICE.findOrderZones(tx, [billId])).get(billId));
}

async function serve(billId: string, lineNo: number) {
  const id = await lineIdOf(venue, billId, lineNo);
  const [line] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, id));
  await venue.db
    .update(workingOrderLines)
    .set({ servedQuantity: line!.quantity })
    .where(eq(workingOrderLines.id, id));
}

async function noticesOn(billId: string) {
  const rows = await venue.db
    .select({
      stationId: kitchenNotices.stationId,
      kind: kitchenNotices.kind,
      lineName: kitchenNotices.lineName,
      movedTo: kitchenNotices.movedTo,
    })
    .from(kitchenNotices)
    .where(eq(kitchenNotices.workingOrderId, billId));
  return rows.sort((a, b) => a.lineName.localeCompare(b.lineName));
}

const toCounter = (p: { partyId: string; billId: string }) =>
  inTx(venue, async (tx) =>
    moveSettledBillToCounter(
      tx,
      venue.cfg,
      p.billId,
      { partyId: p.partyId },
      await readBillEditState(tx, p.billId),
      venue.staffId,
    ),
  );

async function paidFired(lines: { name: string; quantity?: string }[], amount: string) {
  const p = await billWith(venue, lines, { release: "fire" });
  await pay(p.billId, amount);
  return p;
}

describe("moveSettledBillToCounter", () => {
  it("clears a paid bill's party number and advances its editor version at the counter", async () => {
    const p = await paidFired([{ name: "Burger" }], "12.00");
    const before = await orderRow(p.billId);
    const answer = await inTx(venue, (tx) => VENUE_SERVICE.readPartyAllergy(tx, p.partyId));
    expect(answer.answer).toBe("none");
    const zone = await zoneOf(p.billId);
    expect(zone).toBe(venue.tables.zoneId);

    await toCounter(p);

    const after = await orderRow(p.billId);
    const editorVersion = before.editorVersion + 1;
    expect(after).toEqual({
      ...before,
      partyId: null,
      billNumber: null,
      editorVersion,
      allergyAnswer: "none",
      allergyAnsweredAt: answer.changedAt,
      allergyAnsweredBy: answer.changedBy,
    });
    expect(await zoneOf(p.billId)).toBe(zone);
  });

  it("tells each station with food still to come that it went to the counter", async () => {
    const p = await paidFired([{ name: "Burger", quantity: "2" }, { name: "Steak" }], "49.00");
    const before = lastJobRow();

    await toCounter(p);

    const jobs = jobsByPrinterAfter(before);
    expect(jobs.map((job) => job.printerId)).toEqual([venue.printerId]);
    const [slip] = jobs.map((job) => job.lines);
    expect(slip![0]).toBe("*** MOVIDO ***");
    expect(slip).toContain("A:  (mostrador)");
    const text = slip!.join("\n");
    expect(slip!.filter((line) => line.includes("2 × BURG"))).toHaveLength(1);
    expect(text).not.toContain("1 × BURG");
    expect(text).toContain("1 × RIBEYE");
    expect(await noticesOn(p.billId)).toEqual([
      { stationId: venue.stationId, kind: "moved", lineName: "BURG", movedTo: null },
      { stationId: venue.stationId, kind: "moved", lineName: "BURG", movedTo: null },
      { stationId: venue.stationId, kind: "moved", lineName: "RIBEYE", movedTo: null },
    ]);
  });

  it("tells nothing about a served dish", async () => {
    const station = await saladStation();
    const p = await billWith(venue, [{ name: "Burger" }, { name: "Salad" }], { release: "fire" });
    expect((await ticketsOf([p.billId])).map((item) => item.stationId).sort()).toEqual(
      [venue.stationId, station.stationId].sort(),
    );
    await serve(p.billId, 2);
    await pay(p.billId, "22.00");
    const before = lastJobRow();

    await toCounter(p);

    const jobs = jobsByPrinterAfter(before);
    expect(jobs.map((job) => job.printerId)).toEqual([venue.printerId]);
    expect(jobs[0]!.lines.join("\n")).toContain("1 × BURG");
    expect(jobs[0]!.lines.join("\n")).not.toContain("GREENS");
    expect(await noticesOn(p.billId)).toEqual([
      { stationId: venue.stationId, kind: "moved", lineName: "BURG", movedTo: null },
    ]);
  });

  it("tells only the station of the one dish still to come when every other dish was served", async () => {
    await saladStation();
    const p = await billWith(venue, [{ name: "Burger" }, { name: "Steak" }, { name: "Salad" }], {
      release: "fire",
    });
    await serve(p.billId, 2);
    await serve(p.billId, 3);
    await pay(p.billId, "47.00");
    const before = lastJobRow();

    await toCounter(p);

    const jobs = jobsByPrinterAfter(before);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.printerId).toBe(venue.printerId);
    const text = jobs[0]!.lines.join("\n");
    expect(text).toContain("1 × BURG");
    expect(text).not.toContain("RIBEYE");
    expect(text).not.toContain("GREENS");
    expect(await noticesOn(p.billId)).toEqual([
      { stationId: venue.stationId, kind: "moved", lineName: "BURG", movedTo: null },
    ]);
  });

  it("tells the kitchen about a partly served dish", async () => {
    const p = await billWith(venue, [{ name: "Burger", quantity: "2" }], {
      release: "fire",
      shape: "grouped",
    });
    await venue.db
      .update(workingOrderLines)
      .set({ servedQuantity: 1000 })
      .where(eq(workingOrderLines.id, await lineIdOf(venue, p.billId, 1)));
    await pay(p.billId, "24.00");
    const before = lastJobRow();

    await toCounter(p);

    const jobs = jobsByPrinterAfter(before);
    expect(jobs.map((job) => job.printerId)).toEqual([venue.printerId]);
    expect(jobs[0]!.lines[0]).toBe("*** MOVIDO ***");
    expect(jobs[0]!.lines.join("\n")).toContain("2 × BURG");
    expect(await noticesOn(p.billId)).toEqual([
      { stationId: venue.stationId, kind: "moved", lineName: "BURG", movedTo: null },
    ]);
  });

  it("tells the kitchen nothing when every dish was served", async () => {
    const p = await billWith(venue, [{ name: "Burger" }], { release: "fire" });
    await serve(p.billId, 1);
    await pay(p.billId, "12.00");
    const before = lastJobRow();

    await toCounter(p);

    expect((await orderRow(p.billId)).partyId).toBeNull();
    expect(jobsByPrinterAfter(before)).toEqual([]);
    expect(await noticesOn(p.billId)).toEqual([]);
  });

  it("copies the party's kitchen note", async () => {
    const p = await paidFired([{ name: "Burger" }], "12.00");
    await inTx(venue, async (tx) => {
      const scope = { partyId: p.partyId };
      const notes = await VENUE_SERVICE.readKitchenNotes(tx, [scope]);
      const current = notes.get(VENUE_SERVICE.kitchenNoteKey(scope))!;
      await VENUE_SERVICE.writeKitchenNote(tx, scope, current.revision, "No salt");
    });

    await toCounter(p);

    const scope = { workingOrderId: p.billId };
    const notes = await inTx(venue, (tx) => VENUE_SERVICE.readKitchenNotes(tx, [scope]));
    expect(notes.get(VENUE_SERVICE.kitchenNoteKey(scope))!.note).toBe("No salt");
  });

  it("refuses held work", async () => {
    const p = await paidHeld();
    const order = await orderRow(p.billId);
    const groups = await groupsOf(p.partyId);
    const lines = await topLines([p.billId]);

    await expect(toCounter(p)).rejects.toMatchObject({ code: "group.held_leaves_party" });

    expect(await orderRow(p.billId)).toEqual(order);
    expect(await groupsOf(p.partyId)).toEqual(groups);
    expect(await topLines([p.billId])).toEqual(lines);
  });

  it("refuses an open bill and a collected one", async () => {
    const open = await billWith(venue, [{ name: "Burger" }], { release: "fire" });
    const collected = await paidFired([{ name: "Burger" }], "12.00");
    await venue.db
      .update(workingOrders)
      .set({ collectedAt: new Date().toISOString() })
      .where(eq(workingOrders.id, collected.billId));

    for (const p of [open, collected]) {
      const order = await orderRow(p.billId);
      await expect(toCounter(p)).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "billId" },
      });
      expect(await orderRow(p.billId)).toEqual(order);
    }
  });

  it("Move this bill → The counter takes a paid bill, once the device is checked again", async () => {
    const p = await paidFired([{ name: "Burger" }], "12.00");
    const order = await orderRow(p.billId);
    const move = (check: Pick<MoveBillOptions, "recheckDevice">) =>
      inTx(venue, async (tx) =>
        moveBill(
          tx,
          venue.cfg,
          p.billId,
          { counter: { zoneId: null } },
          {
            expectedEdits: [await readBillEditState(tx, p.billId)],
            expectedPartyRevision: await partyRevision(p.partyId),
            partyId: p.partyId,
            operatorId: venue.staffId,
            ...check,
          },
        ),
      );

    await expect(move({})).rejects.toMatchObject({
      code: "bill.paid",
      params: { workingOrderId: p.billId },
    });
    expect(await orderRow(p.billId)).toEqual(order);

    await move({ recheckDevice: () => Promise.resolve() });
    expect(await orderRow(p.billId)).toMatchObject({ partyId: null, status: "settled" });
  });
});

it("keeps the table's explicit None when moving an open bill to the Counter", async () => {
  const p = await billWith(venue, [{ name: "Burger" }], { release: "fire" });
  await inTx(venue, (tx) =>
    writePartyAllergy(tx, p.partyId, { answer: "none", guests: [] }, venue.staffId),
  );
  await inTx(venue, async (tx) =>
    moveBill(
      tx,
      venue.cfg,
      p.billId,
      { counter: { zoneId: null } },
      {
        expectedEdits: [await readBillEditState(tx, p.billId)],
        expectedPartyRevision: await partyRevision(p.partyId),
        partyId: p.partyId,
        operatorId: venue.staffId,
      },
    ),
  );
  expect(await orderRow(p.billId)).toMatchObject({
    partyId: null,
    allergyAnswer: "none",
    allergyAnsweredBy: venue.staffId,
  });
});
