import { scanTable } from "./testing/guest-scan.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { clearPartyAllergyForTest, seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  billPayments,
  deviceProfiles,
  devices,
  floorZones,
  lineServiceCancellations,
  orderGroups,
  parties,
  partyTables,
  printJobs,
  serviceCommands,
  sales,
  saleLines,
  taxpayer,
  tenders,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { adjustments } from "@waitron/adjustments";
import { verifactuRecords } from "@waitron/fiscal-verifactu";
import {
  readProfileServiceScopes,
  createServiceZone,
  createDepartment,
  listDepartments,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { VENUE_SERVICE } from "./modules.js";
import { passScopeOf, readScopedPassBoard } from "./pass-board.js";
import { releasePassItems } from "./pass-release.js";
import { createStation } from "./kitchen.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { BASIC_ACTIONS, openTillSession } from "./testing/session-device.js";
import { boardItems, EVERY } from "./testing/pass-board-probe.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { readInvoiceDocument } from "./invoice-document.js";
import { DEFAULT_PRINTER, layOutSaleReceipt } from "./receipt-print.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { markServed } from "./working-order-serving.js";
import {
  createPartyBill,
  partyFamily,
  seatTable,
  setPartyGuestCount,
  setPartyName,
} from "./parties.js";
import { readFamilyBills } from "./party-close.js";
import { fireGroup } from "./order-group-release.js";
import { recordHeldPaper } from "./order-group-hold-paper.js";
import { printedLines } from "./testing/decode-ticket.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { placeByHand } from "./testing/party-venue.js";
import { parkOrder } from "./working-order-open.js";

import {
  billWith,
  inTx,
  PINS,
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

type Line = { name: string; quantity?: string };

interface Table {
  partyId: string;
  billIds: string[];
}

async function pay(billId: string, amount: string) {
  const paid = await cashPayment(venue, venue.cookie.staff, billId, amount);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

async function partyRevision(partyId: string) {
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
  return party!.revision;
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
    )
    .orderBy(workingOrderLines.workingOrderId, workingOrderLines.lineNo);
}

/**
 * A table whose first bill holds every line, then each later bill split off it by line number
 * (`moves`, one bill each), then each bill paid with the amount given (null leaves it owing).
 */
async function table(
  lines: Line[],
  release: "hold" | "fire",
  moves: number[][] = [],
  paid: (string | null)[],
): Promise<Table> {
  const p = await billWith(venue, lines, { release });
  const billIds = [p.billId];
  for (const lineNos of moves) {
    const split = await inTx(venue, async (tx) =>
      splitBill(
        tx,
        venue.cfg,
        p.billId,
        lineNos.map((lineNo) => ({
          lineNo,
          quantity: lines[lineNo - 1]!.quantity ?? "1",
        })),
        {
          admission: testTradingAdmission(),
          operatorId: venue.staffId,
          partyId: p.partyId,
          expectedPartyRevision: await partyRevision(p.partyId),
          expectedEdit: await readBillEditState(tx, p.billId),
        },
      ),
    );
    billIds.push(split.billId);
  }
  for (const [index, amount] of paid.entries())
    if (amount !== null) await pay(billIds[index]!, amount);
  return { partyId: p.partyId, billIds };
}

async function bodyFor(t: Table) {
  const bills = await inTx(venue, async (tx) =>
    readFamilyBills(tx, await partyFamily(tx, t.partyId)),
  );
  const expectedEdits = [];
  for (const { id } of bills)
    expectedEdits.push(await inTx(venue, (tx) => readBillEditState(tx, id)));
  expectedEdits.sort((a, b) => a.billId.localeCompare(b.billId));
  return {
    expectedPartyRevision: await partyRevision(t.partyId),
    expectedEdits,
    submissionId: randomUUID(),
  };
}

async function post(partyId: string, body: unknown) {
  const response = await venue.app.request(`/api/parties/${partyId}/finish`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: venue.cookie.staff },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/** Move this bill → The counter, as the till asks for it now. */
async function toCounter(partyId: string, billId: string) {
  const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, billId),
  );
  return send(venue.app, venue.cookie.staff, "POST", `/api/bills/${billId}/move`, {
    to: { counter: { zoneId: null } },
    partyId,
    expectedPartyRevision: await partyRevision(partyId),
    expectedEdits: [{ billId, editorVersion, draftId, draftRevision }],
  });
}
const movedTo = (billId: string) => ({ status: 200, json: { partyId: null, billId } });

async function snapshot(t: Table) {
  const billIds = t.billIds;
  return {
    party: await venue.db.select().from(parties).where(eq(parties.id, t.partyId)),
    tables: await venue.db.select().from(partyTables).where(eq(partyTables.partyId, t.partyId)),
    bills: await venue.db
      .select()
      .from(workingOrders)
      .where(inArray(workingOrders.id, billIds))
      .orderBy(workingOrders.id),
    groups: await venue.db.select().from(orderGroups).orderBy(orderGroups.id),
    tickets: await ticketItemsWithBill(venue.db)
      .where(inArray(workingOrderLines.workingOrderId, billIds))
      .orderBy(ticketItems.id),
    lines: await venue.db
      .select()
      .from(workingOrderLines)
      .where(inArray(workingOrderLines.workingOrderId, billIds))
      .orderBy(workingOrderLines.id),
    cancellations: await venue.db
      .select()
      .from(lineServiceCancellations)
      .orderBy(lineServiceCancellations.lineId),
    adjustments: await venue.db.select().from(adjustments).orderBy(adjustments.id),
    commands: await venue.db.select().from(serviceCommands).orderBy(serviceCommands.id),
    jobs: await venue.db.select().from(printJobs).orderBy(printJobs.id),
    sales: await venue.db.select().from(sales).orderBy(sales.id),
    saleLines: await venue.db.select().from(saleLines).orderBy(saleLines.id),
    tenders: await venue.db.select().from(tenders).orderBy(tenders.id),
  };
}

/** Use rowid to read print jobs in the order they were inserted, including ties on minting time. */
function lastJobRow() {
  return (
    venue.db.all<{ row: number | null }>(sql`select max(rowid) as row from print_jobs`)[0]!.row ?? 0
  );
}

function jobsAfter(row: number) {
  return venue.db
    .all<{ payload: Uint8Array }>(
      sql`select payload from print_jobs where rowid > ${row} order by rowid`,
    )
    .map((job) => printedLines(job.payload));
}

async function billRow(billId: string) {
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return bill!;
}

async function combine(into: Table, from: Table) {
  await inTx(venue, (tx) =>
    combineParties(tx, venue.cfg, {
      from: from.partyId,
      into: into.partyId,
      tables: "join",
      operatorId: venue.staffId,
    }),
  );
}

async function allergyAnswer(partyId: string) {
  return (await inTx(venue, (tx) => VENUE_SERVICE.readPartyAllergy(tx, partyId))).answer;
}

async function serveAll(t: Table, billId: string) {
  const lines = await topLines([billId]);
  await inTx(venue, async (tx) =>
    markServed(
      tx,
      venue.cfg,
      t.partyId,
      lines.map((line) => ({ lineId: line.id, quantity: (line.quantity / 1000).toFixed(3) })),
      {
        expectedPartyRevision: await partyRevision(t.partyId),
        operatorId: venue.staffId,
        submissionId: randomUUID(),
      },
    ),
  );
}

describe("moving a paid bill with food still to come to the counter", () => {
  it("ends the visit of the guest's phone", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const billId = t.billIds[0]!;
    const read = await scanTable(venue.db, (await snapshot(t)).tables[0]!.tableId);

    expect(await toCounter(t.partyId, billId)).toEqual(movedTo(billId));

    expect(await read(billId)).toEqual({ status: 410, error: "visit.ended" });
  });

  it("fires a held dish on the way", async () => {
    const t = await table([{ name: "Burger", quantity: "2" }], "hold", [], ["24.00"]);
    await venue.db
      .update(orderGroups)
      .set({ holdPrintedAt: new Date().toISOString() })
      .where(eq(orderGroups.partyId, t.partyId));
    await inTx(venue, async (tx) => {
      const held = await tx
        .selectDistinct({ groupId: orderGroups.id, stationId: ticketItems.stationId })
        .from(orderGroups)
        .innerJoin(workingOrderLines, eq(workingOrderLines.groupId, orderGroups.id))
        .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(eq(orderGroups.partyId, t.partyId));
      for (const { groupId, stationId } of held)
        await recordHeldPaper(tx, groupId, new Set([stationId!]));
    });
    const lastJob = lastJobRow();

    expect(await toCounter(t.partyId, t.billIds[0]!)).toEqual(movedTo(t.billIds[0]!));

    const fired = jobsAfter(lastJob).filter(
      (lines) => lines[0] === `*** ${kitchenTicketWords("es").fire} ***`,
    );
    expect(fired).toHaveLength(1);
    expect(fired[0]!.join("\n")).toContain("BURG × 2");
    const after = await snapshot(t);
    expect(after.bills[0]!.partyId).toBeNull();
    expect(after.tickets.length).toBeGreaterThan(0);
    expect(after.tickets.every((item) => item.firedAt !== null)).toBe(true);
    const groups = after.groups.filter((group) => group.partyId === t.partyId);
    expect(groups.map((group) => group.state)).toEqual(["fired"]);
  });

  it("moves a merged-in party's paid bill", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const other = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    await combine(t, other);

    for (const billId of [other.billIds[0]!, t.billIds[0]!])
      expect(await toCounter(t.partyId, billId)).toEqual(movedTo(billId));

    expect((await billRow(t.billIds[0]!)).partyId).toBeNull();
    expect((await billRow(other.billIds[0]!)).partyId).toBeNull();
    expect((await snapshot(t)).party[0]?.state).toBe("closed");
  });

  it("fires a merged-in party's held dish under the combined table's allergy answer", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const other = await table([{ name: "Burger" }], "hold", [], ["12.00"]);
    await combine(t, other);
    expect(await allergyAnswer(t.partyId)).toBe("none");

    expect(await toCounter(t.partyId, other.billIds[0]!)).toEqual(movedTo(other.billIds[0]!));

    expect((await billRow(other.billIds[0]!)).partyId).toBeNull();
    const tickets = await ticketItemsWithBill(venue.db).where(
      eq(workingOrderLines.workingOrderId, other.billIds[0]!),
    );
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((item) => item.firedAt !== null)).toBe(true);
  });

  it("fires a merged-in party's held dish when that party's allergies joined the table", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const other = await table([{ name: "Burger" }], "hold", [], ["12.00"]);
    await inTx(venue, (tx) =>
      VENUE_SERVICE.writePartyAllergy(
        tx,
        other.partyId,
        { answer: "allergies", guests: [{ who: "Green coat", allergens: { milk: {} } }] },
        venue.staffId,
      ),
    );
    await combine(t, other);
    const merged = await inTx(venue, (tx) => VENUE_SERVICE.readPartyAllergy(tx, t.partyId));
    expect(merged.answer).toBe("allergies");
    expect(merged.guests.map((guest) => guest.who)).toEqual(["Green coat"]);

    expect(await toCounter(t.partyId, other.billIds[0]!)).toEqual(movedTo(other.billIds[0]!));

    expect((await billRow(other.billIds[0]!)).partyId).toBeNull();
    const tickets = await ticketItemsWithBill(venue.db).where(
      eq(workingOrderLines.workingOrderId, other.billIds[0]!),
    );
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((item) => item.firedAt !== null)).toBe(true);
  });

  it("refuses a merged-in party's held dish when the combined table has no allergy answer", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const other = await table([{ name: "Burger" }], "hold", [], ["12.00"]);
    await clearPartyAllergyForTest(venue.db, other.partyId);
    await combine(t, other);
    expect(await allergyAnswer(t.partyId)).toBeNull();
    const both = { partyId: t.partyId, billIds: [t.billIds[0]!, other.billIds[0]!] };
    const before = await snapshot(both);

    const answer = await toCounter(t.partyId, other.billIds[0]!);

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "allergy.unanswered",
      params: { partyId: t.partyId },
    });
    expect(await snapshot(both)).toEqual(before);
  });

  it("fires a merged-in party's held dish from the table's Fire under the combined table's answer", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const other = await table([{ name: "Burger" }], "hold", [], ["12.00"]);
    await combine(t, other);
    const [held] = await venue.db
      .select({ id: orderGroups.id })
      .from(orderGroups)
      .where(and(eq(orderGroups.partyId, t.partyId), eq(orderGroups.state, "held")));

    await inTx(venue, async (tx) =>
      fireGroup(tx, venue.cfg, t.partyId, held!.id, {
        expectedPartyRevision: await partyRevision(t.partyId),
        operatorId: venue.staffId,
        submissionId: randomUUID(),
      }),
    );

    const tickets = await ticketItemsWithBill(venue.db).where(
      eq(workingOrderLines.workingOrderId, other.billIds[0]!),
    );
    expect(tickets.length).toBeGreaterThan(0);
    expect(tickets.every((item) => item.firedAt !== null)).toBe(true);
  });
});

/**
 * Runs `fn` while the till's profile may work only in `zones` (or anywhere, for null), then puts
 * back the access it had before.
 */
async function withZones<T>(zones: string[] | null, fn: () => Promise<T>): Promise<T> {
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const profileId = device!.deviceProfileId;
  const [department] = await listDepartments(venue.db);
  const [prior] = await inTx(venue, (tx) => readProfileServiceScopes(tx, [profileId]));
  await inTx(venue, (tx) =>
    setProfileServiceAccess(
      tx,
      profileId,
      zones === null
        ? { departmentId: null, allowedZoneIds: null, startingZoneId: null }
        : { departmentId: department!.id, allowedZoneIds: zones, startingZoneId: zones[0]! },
    ),
  );
  try {
    return await fn();
  } finally {
    await inTx(venue, (tx) => setProfileServiceAccess(tx, profileId, prior!));
  }
}

async function get(path: string) {
  const response = await venue.app.request(path, { headers: { cookie: venue.cookie.staff } });
  return { status: response.status, body: await response.json() };
}

/** Where a waiting order shows: the pass, its monitor, the station, Waiting orders and Find a bill. */
async function whereItShows(billId: string, itemId: string, orderNumber: number) {
  const boards = await inTx(venue, async (tx) => {
    const pass = await readScopedPassBoard(tx, EVERY);
    const monitor = await readScopedPassBoard(tx, EVERY, { release: false });
    return {
      screen: boardItems(pass, { inView: true }).filter((item) => item.id === itemId),
      monitor: boardItems(monitor, { inView: true }).filter((item) => item.id === itemId),
      station: (await listStationQueue(tx, venue.stationId)).filter(
        (group) => group.orderId === billId,
      ),
    };
  });
  const waiting = await get("/api/orders/counter-waiting");
  expect(waiting.status).toBe(200);
  const bills = await get(`/api/bills?counter=true&q=${orderNumber}`);
  expect(bills.status).toBe(200);
  return {
    ...boards,
    waiting: (waiting.body as { id: string }[]).filter((order) => order.id === billId),
    bills: (bills.body as { rows: { workingOrderId: string }[] }).rows.filter(
      (row) => row.workingOrderId === billId,
    ),
  };
}

async function counterWaitingIn(zoneId: string, billId: string) {
  return withZones([zoneId], async () => {
    const { status, body } = await get("/api/orders/counter-waiting");
    expect(status).toBe(200);
    return (body as { id: string }[]).some((order) => order.id === billId);
  });
}

describe("a bill sent to the counter waits there until handed over", () => {
  it("fires paid food from the pass at its pickup counter", async () => {
    await inTx(venue, (tx) => setStationsWaitForPass(tx, true, [venue.stationId]));
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    await inTx(venue, (tx) => setStationsWaitForPass(tx, false, [venue.stationId]));
    const billId = t.billIds[0]!;
    const { profileId, zoneId } = await inTx(venue, async (tx) => {
      const { departmentId } = (await VENUE_SERVICE.findOrderContext(tx, billId))!;
      const { id: zoneId } = await createServiceZone(tx, {
        departmentId,
        name: "Atrium pickup counter",
        displayOrder: 100,
        orderStart: "counter",
      });
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Pickup pass till",
        formFactor: "pos",
        capabilities: ["prepare-orders", "run-the-pass", "show-expo"],
      });
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId,
        allowedZoneIds: [zoneId],
        startingZoneId: zoneId,
      });
      return { profileId: profile!.id, zoneId };
    });
    try {
      const { deviceId } = await enrolDeviceForTest(venue.db, venue.cfg, {
        name: "Pickup pass till",
        profileId,
        kitchenScreen: { kind: "pass", stationIds: null, zoneIds: [zoneId] },
      });
      const personId = venue.staffId;
      const sessionId = await openTillSession(venue.db, { deviceId, personId });
      expect(await toCounter(t.partyId, billId)).toEqual(movedTo(billId));
      await inTx(venue, async (tx) => {
        const screen = (await VENUE_SERVICE.readDeviceKitchenScreens(tx, deviceId)).find(
          (entry) => entry.kind === "pass",
        )!;
        const board = await readScopedPassBoard(tx, passScopeOf(screen));
        const card = board.toFire.find(
          ({ target }) => target.kind === "bill" && target.workingOrderId === billId,
        )!;
        expect(card.releaseTicketItemIds).toHaveLength(1);
        const result = await releasePassItems(
          tx,
          venue.cfg,
          { deviceId, personId, sessionId },
          {
            submissionId: randomUUID(),
            target: card.target,
            ticketItemIds: card.releaseTicketItemIds,
            expectedContext: card.releaseContext,
          },
        );
        expect(result.releasedTicketItemIds).toEqual(card.releaseTicketItemIds);
      });
    } finally {
      await inTx(venue, (tx) =>
        tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, zoneId)),
      );
    }
  });

  it("shows a finished table's food only at its first counter and lets that till hand it over", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const billId = t.billIds[0]!;
    const [item] = await ticketItemsWithBill(venue.db).where(
      eq(workingOrderLines.workingOrderId, billId),
    );
    const [pickup, later, departmentId] = await inTx(venue, async (tx) => {
      const { departmentId } = (await VENUE_SERVICE.findOrderContext(tx, billId))!;
      const zone = (name: string, displayOrder: number) =>
        createServiceZone(tx, { departmentId, name, displayOrder, orderStart: "counter" });
      const retired = await zone("Annex retired pickup", -30);
      await tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, retired.id));
      const other = await createDepartment(tx, { name: "Other pickup department" });
      await createServiceZone(tx, {
        departmentId: other.id,
        name: "Annex other counter",
        displayOrder: -20,
        orderStart: "counter",
      });
      await createServiceZone(tx, {
        departmentId,
        name: "Annex tables before counters",
        displayOrder: -15,
        orderStart: "table",
      });
      return [
        await zone("First pickup", -10),
        await zone("Later pickup", 10),
        departmentId,
      ] as const;
    });
    const sendFrom = (zoneId: string, path: string, body: Record<string, unknown> = {}) =>
      withZones([zoneId], async () =>
        venue.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: venue.cookie.staff },
          body: JSON.stringify({ submissionId: randomUUID(), ...body }),
        }),
      );
    const act = (zoneId: string, action: string) =>
      sendFrom(zoneId, `/api/orders/${billId}/${action}`);
    const onTable = await act(pickup.id, "reprint");
    expect(onTable.status).toBe(403);
    expect(await onTable.json()).toMatchObject({ error: { code: "service_zone.not_allowed" } });

    expect(await toCounter(t.partyId, billId)).toEqual(movedTo(billId));

    const waitingIn = (zoneId: string) => counterWaitingIn(zoneId, billId);
    const shownOnPass = (zoneId: string) =>
      inTx(venue, async (tx) =>
        boardItems(await readScopedPassBoard(tx, { stationIds: null, zoneIds: [zoneId] })).some(
          (dish) => dish.id === item!.id,
        ),
      );
    expect(await waitingIn(pickup.id)).toBe(true);
    const waiting = await withZones([pickup.id], () => get("/api/orders/counter-waiting"));
    expect(waiting.body).toContainEqual(expect.objectContaining({ id: billId, zoneId: pickup.id }));
    expect(await shownOnPass(pickup.id)).toBe(true);
    for (const zoneId of [later.id, venue.tables.zoneId]) {
      expect(await waitingIn(zoneId)).toBe(false);
      expect(await shownOnPass(zoneId)).toBe(false);
    }

    const noPickup = await inTx(venue, async (tx) => {
      const zones = (await VENUE_SERVICE.listServiceZones(tx))
        .filter((zone) => zone.departmentId === departmentId && zone.serviceMode !== "table_tab")
        .map((zone) => zone.id);
      await tx.update(floorZones).set({ active: false }).where(inArray(floorZones.id, zones));
      return zones;
    });
    try {
      expect(await waitingIn(venue.tables.zoneId)).toBe(true);
      expect(await shownOnPass(venue.tables.zoneId)).toBe(true);
    } finally {
      await inTx(venue, (tx) =>
        tx.update(floorZones).set({ active: true }).where(inArray(floorZones.id, noPickup)),
      );
    }

    expect((await act(venue.tables.zoneId, "reprint")).status).toBe(200);
    expect((await act(pickup.id, "reprint")).status).toBe(200);
    const refused = await act(later.id, "collect");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "service_zone.not_allowed" } });
    const note = await withZones([pickup.id], () =>
      get(`/api/working-orders/${billId}/kitchen-note`),
    );
    expect(note.status).toBe(200);
    const station = await inTx(venue, (tx) => createStation(tx, { name: "Pickup grill" }));
    const [line] = await topLines([billId]);
    const moved = await sendFrom(pickup.id, `/api/working-orders/${billId}/lines/move-station`, {
      lineIds: [line!.id],
      stationId: station.id,
      expectedEdit: null,
    });
    expect(moved.status, await moved.clone().text()).toBe(200);
    const [profile] = await venue.db
      .select({ id: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
      .from(devices)
      .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
      .where(eq(devices.id, venue.deviceId));
    const setCapabilities = (capabilities: typeof profile.capabilities) =>
      inTx(venue, (tx) =>
        tx.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, profile.id)),
      );
    await setCapabilities([...BASIC_ACTIONS, "take-cash", "run-the-pass"]);
    try {
      const ready = await act(pickup.id, "ready");
      expect(ready.status, await ready.clone().text()).toBe(200);
    } finally {
      await setCapabilities(profile.capabilities);
    }
    expect(
      await ticketItemsWithBill(venue.db).where(eq(workingOrderLines.workingOrderId, billId)),
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ stationId: station.id, state: "ready" })]),
    );
    const handedOver = await act(pickup.id, "collect");
    expect(handedOver.status, await handedOver.clone().text()).toBe(200);
    expect(await waitingIn(pickup.id)).toBe(false);
    expect(await shownOnPass(pickup.id)).toBe(false);

    const soldAtCounter = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id: soldAtCounter,
      zoneId: later.id,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
      operatorId: venue.staffId,
    });
    await pay(soldAtCounter, "12.00");
    expect(await counterWaitingIn(later.id, soldAtCounter)).toBe(true);
    expect(await counterWaitingIn(pickup.id, soldAtCounter)).toBe(false);
  });

  it("lists a moved presented bill at its chosen counter before and after payment", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], [null]);
    const billId = t.billIds[0]!;
    await placeByHand(venue, billId);
    const expectedPartyRevision = await partyRevision(t.partyId);
    const { first, chosen } = await inTx(venue, async (tx) => {
      const { departmentId } = (await VENUE_SERVICE.findOrderContext(tx, billId))!;
      const first = await createServiceZone(tx, {
        departmentId,
        name: "First counter for presented bills",
        orderStart: "counter",
        displayOrder: -40,
      });
      const chosen = await createServiceZone(tx, {
        departmentId,
        name: "West counter for presented bill",
        orderStart: "counter",
        displayOrder: 20,
      });
      await moveBill(
        tx,
        venue.cfg,
        billId,
        { counter: { zoneId: chosen.id } },
        {
          partyId: t.partyId,
          expectedPartyRevision,
          operatorId: venue.staffId,
        },
      );
      return { first: first.id, chosen: chosen.id };
    });
    expect(await billRow(billId)).toMatchObject({
      status: "placed",
      partyId: null,
      zoneId: chosen,
    });
    expect(await counterWaitingIn(venue.tables.zoneId, billId)).toBe(false);
    expect(await counterWaitingIn(first, billId)).toBe(false);
    expect(await counterWaitingIn(chosen, billId)).toBe(true);
    const crossZone = await withZones([venue.tables.zoneId], () =>
      cashPayment(venue, venue.cookie.staff, billId, "12.00"),
    );
    expect(crossZone).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed", params: { zoneId: chosen } },
    });
    await withZones([chosen], () => pay(billId, "12.00"));
    expect(await billRow(billId)).toMatchObject({ status: "settled", zoneId: chosen });
    expect(await counterWaitingIn(venue.tables.zoneId, billId)).toBe(false);
    expect(await counterWaitingIn(first, billId)).toBe(false);
    expect(await counterWaitingIn(chosen, billId)).toBe(true);
  });

  it("shows on the pass, the station, Waiting orders and Find a bill, then leaves them all on hand over", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], [null]);
    const billId = t.billIds[0]!;
    const [item] = await ticketItemsWithBill(venue.db).where(
      eq(workingOrderLines.workingOrderId, billId),
    );
    await inTx(venue, async (tx) => {
      await advanceTicketItem(tx, item!.id, "preparing");
      await advanceTicketItem(tx, item!.id, "ready");
    });
    await pay(billId, "12.00");
    const { label, orderNumber } = await billRow(billId);
    expect(label).not.toBeNull();
    expect(await toCounter(t.partyId, billId)).toEqual(movedTo(billId));

    const shown = await whereItShows(billId, item!.id, orderNumber);
    expect(shown.screen).toHaveLength(1);
    expect(shown.monitor).toHaveLength(1);
    expect(shown.station).toHaveLength(1);
    expect(shown.station[0]).toMatchObject({ label: null });
    expect(shown.station[0]!.tableShortNames).toBeUndefined();
    expect(shown.waiting).toEqual([
      expect.objectContaining({
        id: billId,
        status: "settled",
        canHandOver: true,
        counter: true,
        label: null,
      }),
    ]);
    expect((await billRow(billId)).label).toBe(label);
    expect(shown.bills).toEqual([
      expect.objectContaining({
        workingOrderId: billId,
        state: "paid-not-handed-over",
        partyId: null,
        zoneId: venue.tables.zoneId,
      }),
    ]);

    const handOver = await venue.app.request(`/api/orders/${billId}/collect`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: venue.cookie.staff },
      body: JSON.stringify({ submissionId: randomUUID() }),
    });
    expect(handOver.status, await handOver.clone().text()).toBe(200);

    expect(await whereItShows(billId, item!.id, orderNumber)).toEqual({
      screen: [],
      monitor: [],
      station: [],
      waiting: [],
      bills: [],
    });
  });
});

async function filed(billIds: string[]) {
  const saleRows = await venue.db
    .select()
    .from(sales)
    .where(inArray(sales.workingOrderId, billIds))
    .orderBy(sales.id);
  const saleIds = saleRows.map((sale) => sale.id);
  const receipts = [];
  for (const saleId of saleIds) receipts.push(await get(`/api/transactions/${saleId}/receipt`));
  return {
    records: await venue.db
      .select()
      .from(verifactuRecords)
      .where(inArray(verifactuRecords.saleId, saleIds))
      .orderBy(verifactuRecords.id),
    sales: saleRows,
    saleLines: await venue.db
      .select()
      .from(saleLines)
      .where(inArray(saleLines.saleId, saleIds))
      .orderBy(saleLines.id),
    tenders: await venue.db
      .select()
      .from(tenders)
      .where(inArray(tenders.saleId, saleIds))
      .orderBy(tenders.id),
    receipts,
  };
}

describe("sending a paid bill to the counter changes nothing filed", () => {
  it("keeps the filed record, the sale, its lines, tenders and receipt as they were", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const expectedPartyRevision = await partyRevision(t.partyId);
    await inTx(venue, (tx) =>
      setPartyName(tx, { partyId: t.partyId, name: "Ann", expectedPartyRevision }),
    );
    const before = await filed(t.billIds);
    expect(before.records.length).toBeGreaterThan(0);
    expect(before.sales.some((sale) => sale.receiptTradingName !== null)).toBe(true);
    expect(before.receipts.every((receipt) => receipt.status === 200)).toBe(true);

    expect(await toCounter(t.partyId, t.billIds[0]!)).toEqual(movedTo(t.billIds[0]!));

    expect(await billRow(t.billIds[0]!)).toMatchObject({ partyId: null, billName: "Ann" });
    expect(await filed(t.billIds)).toEqual(before);
  });
});

/** Pays `billId` as a full invoice, as the receipt guest tests file one. */
async function payAsFullInvoice(billId: string, cents: number) {
  await inTx(venue, async (tx) => {
    await tx.update(taxpayer).set({ taxpayerDomicile: "Carrer 1, 08001 Barcelona" });
    await tx
      .update(workingOrders)
      .set({
        invoiceType: "F1",
        recipientTaxId: "B12345674",
        recipientLegalName: "Client SL",
        recipientAddress: "2 Main Street, 08001 Barcelona, Barcelona",
        recipientCountryCode: "ES",
      })
      .where(eq(workingOrders.id, billId));
    const [payment] = await tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: `finish-party-collect-full-invoice-${billId}`,
        kind: "contribution",
        method: "cash",
        applied: cents,
        tendered: cents,
        state: "pending",
        requestedBy: venue.staffId,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
      })
      .returning();
    const { invoice } = await completeBillPayment(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      payment!.id,
      new Date(),
    );
    expect(invoice?.invoiceType).toBe("F1");
  });
}

async function seatGuests(partyId: string, guestCount: number) {
  const expectedPartyRevision = await partyRevision(partyId);
  await inTx(venue, (tx) => setPartyGuestCount(tx, { partyId, guestCount, expectedPartyRevision }));
}

async function guestsOf(billId: string) {
  return inTx(venue, async (tx) => {
    const [sale] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, billId));
    const doc = await readInvoiceDocument(venue.backend, tx, venue.cfg, sale!.id);
    const lines = printedLines(
      await layOutSaleReceipt(venue.backend, tx, venue.cfg, sale!.id, true, DEFAULT_PRINTER, null),
    );
    const labels = receiptLabelsFor(venue.cfg.locale);
    const line = lines.find((text) => text.includes(labels.perPerson));
    if (doc.guests === undefined) expect(line).toBeUndefined();
    else
      expect(line?.replace(/ +/g, " ")).toContain(
        `4 ${labels.guests} · ${labels.perPerson} 3,00 €`,
      );
    return doc.guests;
  });
}

describe("a full invoice's guests line stays as issued (A1033)", () => {
  it("a full invoice's later copies keep their guests line when the bill moves to the counter (A1033)", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], [null]);
    await seatGuests(t.partyId, 4);
    await payAsFullInvoice(t.billIds[0]!, 1200);
    expect(await guestsOf(t.billIds[0]!)).toBe(4);

    expect(await toCounter(t.partyId, t.billIds[0]!)).toEqual(movedTo(t.billIds[0]!));

    expect(await guestsOf(t.billIds[0]!)).toBe(4);
  });

  it("neither bill gains a line when one of two moves (A1033)", async () => {
    const t = await table([{ name: "Burger" }, { name: "Water" }], "fire", [[2]], [null, null]);
    await seatGuests(t.partyId, 4);
    await serveAll(t, t.billIds[1]!);
    await payAsFullInvoice(t.billIds[0]!, 1200);
    await payAsFullInvoice(t.billIds[1]!, 200);
    expect(await guestsOf(t.billIds[0]!)).toBeUndefined();
    expect(await guestsOf(t.billIds[1]!)).toBeUndefined();

    expect(await toCounter(t.partyId, t.billIds[0]!)).toEqual(movedTo(t.billIds[0]!));

    expect(await guestsOf(t.billIds[0]!)).toBeUndefined();
    expect(await guestsOf(t.billIds[1]!)).toBeUndefined();
  });
});

async function cardsFor(billId: string) {
  return (await inTx(venue, (tx) => listStationQueue(tx, venue.stationId))).filter(
    (group) => group.orderId === billId,
  );
}

async function closedAt(partyId: string) {
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
  return party!.closedAt;
}

describe("a finished table's paid bills are collected (A1344)", () => {
  it("treats a paid table as free for a new scan only after service", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], [null]);
    const bill = t.billIds[0]!;
    const tableId = (await snapshot(t)).tables[0]!.tableId;
    const scan = () => scanTable(venue.db, tableId);
    const original = await scan();
    await pay(bill, "12.00");
    const waiting = await scan();
    expect(await waiting()).toMatchObject({ partyId: t.partyId, bills: [] });
    await expect(waiting.payer(bill)).rejects.toMatchObject({ code: "pass.invalid" });
    expect(await waiting(bill)).toMatchObject({ status: 400, field: "billId" });
    const expectedPartyRevision = await partyRevision(t.partyId);
    const extra = await inTx(venue, (tx) =>
      createPartyBill(tx, venue.cfg, t.partyId, { expectedPartyRevision }),
    );
    for (const phone of [original, waiting])
      expect(await phone(extra.billId)).toMatchObject({ billId: extra.billId });
    await serveAll(t, bill);
    const fresh = await scan();
    expect(await fresh()).toMatchObject({ partyId: null, bills: [] });
    expect(await fresh(bill)).toMatchObject({ status: 400, field: "billId" });
    expect(await original(bill)).toMatchObject({
      billId: bill,
      bills: [{ paid: true }, { billId: extra.billId }],
    });
    expect(await post(t.partyId, await bodyFor(t))).toMatchObject({ status: 200 });
    const next = await inTx(venue, (tx) =>
      seatTable(tx, venue.cfg, { tableId, guestCount: null, operatorId: venue.staffId }),
    );
    expect(await fresh(next.tabId)).toMatchObject({ billId: next.tabId });
    for (const earlier of [original, waiting]) {
      expect(await earlier()).toMatchObject({ status: 410 });
      await expect(earlier.payer(next.tabId)).rejects.toMatchObject({ code: "pass.invalid" });
      expect(await earlier(next.tabId)).toMatchObject({ status: 400 });
    }
  });

  it("a served, paid bill's card is off the station once served, and the bill is collected when the table finishes", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const billId = t.billIds[0]!;
    await serveAll(t, billId);
    expect(await cardsFor(billId)).toEqual([]);

    expect(await post(t.partyId, await bodyFor(t))).toEqual({
      status: 200,
      body: { state: "closed" },
    });

    expect(await cardsFor(billId)).toEqual([]);
    const at = await closedAt(t.partyId);
    expect(at).not.toBeNull();
    expect((await billRow(billId)).collectedAt).toBe(at);
  });

  it("collects every paid bill of a split table when it finishes", async () => {
    const t = await table(
      [{ name: "Burger" }, { name: "Burger" }],
      "fire",
      [[2]],
      ["12.00", "12.00"],
    );
    for (const billId of t.billIds) await serveAll(t, billId);

    expect(await post(t.partyId, await bodyFor(t))).toMatchObject({ status: 200 });

    for (const billId of t.billIds) {
      expect(await cardsFor(billId)).toEqual([]);
      expect((await billRow(billId)).collectedAt).not.toBeNull();
    }
  });

  it("a combined table's served cards are off the station, and every bill is collected when the surviving table finishes", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const other = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    await serveAll(t, t.billIds[0]!);
    await serveAll(other, other.billIds[0]!);
    await combine(t, other);
    expect(await cardsFor(other.billIds[0]!)).toEqual([]);

    expect(await post(t.partyId, await bodyFor(t))).toMatchObject({ status: 200 });

    for (const billId of [t.billIds[0]!, other.billIds[0]!]) {
      expect(await cardsFor(billId)).toEqual([]);
      expect((await billRow(billId)).collectedAt).not.toBeNull();
    }
  });

  it("keeps the first hand-over time of a bill collected before the table finishes", async () => {
    const t = await table([{ name: "Burger" }], "fire", [], ["12.00"]);
    const billId = t.billIds[0]!;
    await serveAll(t, billId);
    const handOver = await venue.app.request(`/api/orders/${billId}/collect`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: venue.cookie.staff },
      body: JSON.stringify({ submissionId: randomUUID() }),
    });
    expect(handOver.status, await handOver.clone().text()).toBe(200);
    const collected = (await billRow(billId)).collectedAt;
    expect(collected).not.toBeNull();

    expect(await post(t.partyId, await bodyFor(t))).toEqual({
      status: 200,
      body: { state: "closed" },
    });

    expect((await billRow(billId)).collectedAt).toBe(collected);
  });

  it("leaves a paid bill uncollected while the table cannot finish for an unpaid one", async () => {
    const t = await table([{ name: "Burger" }, { name: "Burger" }], "fire", [[2]], ["12.00", null]);
    await serveAll(t, t.billIds[0]!);

    expect(await post(t.partyId, await bodyFor(t))).toMatchObject({
      body: { error: { code: "party.bill_outstanding" } },
    });

    expect(await cardsFor(t.billIds[0]!)).toEqual([]);
    expect((await billRow(t.billIds[0]!)).collectedAt).toBeNull();
  });

  it("hands over paid, served bills when the last unpaid departure closes the table", async () => {
    const t = await table([{ name: "Burger" }, { name: "Burger" }], "fire", [[2]], ["12.00", null]);
    const [paid, unpaid] = t.billIds as [string, string];
    await serveAll(t, paid);
    const { expectedPartyRevision, expectedEdits } = await bodyFor(t);

    const response = await venue.app.request(`/api/parties/${t.partyId}/unpaid-departure`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: venue.cookie.staff },
      body: JSON.stringify({
        billId: unpaid,
        expectedPartyRevision,
        expectedEdits,
        reason: "Left",
        override: { personId: venue.supervisorId, pin: PINS.supervisor },
      }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toMatchObject({ state: "closed" });

    expect(await cardsFor(paid)).toEqual([]);
    expect(await billRow(paid)).toMatchObject({
      status: "settled",
      collectedAt: expect.any(String),
    });
    expect(await cardsFor(unpaid)).toEqual([]);
    expect(await billRow(unpaid)).toMatchObject({
      status: "placed",
      collectedAt: expect.any(String),
    });
  });
});
