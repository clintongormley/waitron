import { linkSeatedBooking } from "./testing/booked-party.js";
import { bookings } from "@waitron/bookings";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  deviceProfiles,
  devices,
  orderGroups,
  parties,
  partyTables,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { clearPartyAllergyForTest } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listDepartments, setProfileServiceAccess } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { VENUE_SERVICE } from "./modules.js";
import { createPartyBill } from "./parties.js";
import {
  billWith,
  inTx,
  lineIdOf,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { mergeBills, splitBill } from "./testing/bill-action-fixture.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { createTable } from "./testing/live-table.js";
import { createZone } from "./testing/service-zone.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { listCounterWaiting } from "./working-order-counter.js";
import "./errors.js";

let venue: AdjustmentVenue;
let elsewhere: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    elsewhere = (await inTx(venue, (tx) => createZone(tx, { name: `Terrace-${randomUUID()}` }))).id;
  },
});

type Bill = { partyId: string; billId: string };

const partyRow = async (partyId: string) =>
  (await venue.db.select().from(parties).where(eq(parties.id, partyId)))[0]!;
const billRow = async (billId: string) =>
  (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!;

async function pay(billId: string) {
  const paid = await cashPayment(venue, venue.cookie.staff, billId, "100.00");
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

async function paidBill(names: string[], release: "fire" | "hold" = "fire"): Promise<Bill> {
  const bill = await billWith(
    venue,
    names.map((name) => ({ name })),
    { release },
  );
  await pay(bill.billId);
  return bill;
}

/** Splits line `lineNo` of the unpaid bill onto a new bill of its party. */
async function splitOff({ partyId, billId }: Bill, lineNo: number): Promise<string> {
  const split = await inTx(venue, async (tx) =>
    splitBill(tx, venue.cfg, billId, [{ lineNo, quantity: "1" }], {
      operatorId: venue.staffId,
      partyId,
      expectedPartyRevision: (await partyRow(partyId)).revision,
    }),
  );
  return split.billId;
}

async function serve(billId: string, lineNo: number) {
  await venue.db
    .update(workingOrderLines)
    .set({ servedQuantity: 1000 })
    .where(eq(workingOrderLines.id, await lineIdOf(venue, billId, lineNo)));
}

/** Move this bill as the till asks for it, holding the party and the bill as they stand now. */
async function moveBody({ partyId, billId }: Bill, to: unknown = { counter: { zoneId: null } }) {
  return {
    to,
    partyId,
    expectedPartyRevision: (await partyRow(partyId)).revision,
    ...("tableId" in (to as object) ? { otherPartyId: null } : {}),
    expectedEdits: await inTx(venue, async (tx) => {
      const {
        billId: id,
        editorVersion,
        draftId,
        draftRevision,
      } = await readBillEditState(tx, billId);
      return [{ billId: id, editorVersion, draftId, draftRevision }];
    }),
  };
}
const post = (path: string, body: unknown, cookie = venue.cookie.staff) =>
  send(venue.app, cookie, "POST", path, body);
const move = async (bill: Bill, to?: unknown) =>
  post(`/api/bills/${bill.billId}/move`, await moveBody(bill, to));

async function expectMoved({ partyId, billId }: Bill, party: "open" | "closed") {
  expect((await billRow(billId)).partyId).toBeNull();
  expect((await listCounterWaiting({ db: venue.db })).map((order) => order.id)).toContain(billId);
  expect((await partyRow(partyId)).state).toBe(party);
}

it("takes the whole paid bill to the Counter and finishes its table", async () => {
  // Coffee is routed to no station, and goes along with the Burger.
  const bill = await paidBill(["Burger", "Coffee"]);
  const before = await billRow(bill.billId);
  const party = await partyRow(bill.partyId);
  const tablesHeld = () =>
    venue.db.select().from(partyTables).where(eq(partyTables.partyId, bill.partyId));
  expect(await tablesHeld()).toHaveLength(1);
  const id = await linkSeatedBooking(
    { db: venue.db, operatorId: venue.staffId },
    {
      tabId: bill.billId,
      tableId: (await tablesHeld())[0]!.tableId,
    },
  );

  const answer = await move(bill);

  expect(answer).toEqual({ status: 200, json: { partyId: null, billId: bill.billId } });
  await expectMoved(bill, "closed");
  expect(await venue.db.select().from(bookings).where(eq(bookings.id, id)).get()).toMatchObject({
    status: "completed",
  });
  expect(await billRow(bill.billId)).toMatchObject({
    status: "settled",
    collectedAt: null,
    revision: before.revision,
    label: before.label,
  });
  expect((await partyRow(bill.partyId)).revision).toBeGreaterThan(party.revision);
  expect(await tablesHeld()).toEqual([]);
  expect(
    venue.db.all(
      sql`select kind from bill_departures where bill_id = ${bill.billId} order by number`,
    ),
  ).toEqual([{ kind: "settlement" }, { kind: "move" }]);
});

it.each([
  ["every dish is served", ["Burger"], (b: Bill) => serve(b.billId, 1)],
  ["only a dish no station makes is to come", ["Coffee"], async () => {}],
  ["its kitchen dish is served", ["Burger", "Coffee"], (b: Bill) => serve(b.billId, 1)],
  [
    "it was handed over",
    ["Burger"],
    (b: Bill) =>
      venue.db
        .update(workingOrders)
        .set({ collectedAt: new Date().toISOString() })
        .where(eq(workingOrders.id, b.billId)),
  ],
] as const)("refuses a paid bill when %s", async (_when, names, arrange) => {
  const bill = await paidBill([...names]);
  await arrange(bill);
  const before = await tableSnapshot(venue.db);

  expect(await move(bill)).toMatchObject({
    status: 409,
    json: { code: "bill.paid", params: { workingOrderId: bill.billId } },
  });
  expect(await tableSnapshot(venue.db)).toEqual(before);
});

it("refuses a paid bill sent to a table, and one reopened", async () => {
  const bill = await paidBill(["Burger"]);
  const table = await inTx(venue, (tx) =>
    createTable(tx, { label: `F-${randomUUID().slice(0, 8)}`, zoneId: venue.tables.zoneId }),
  );
  let before = await tableSnapshot(venue.db);
  expect(await move(bill, { tableId: table.id })).toMatchObject({
    status: 409,
    json: { code: "bill.paid" },
  });
  expect(await tableSnapshot(venue.db)).toEqual(before);

  const reopened = await post(
    `/api/working-orders/${bill.billId}/reopen`,
    { expectedRevision: (await billRow(bill.billId)).revision },
    venue.cookie.manager,
  );
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  before = await tableSnapshot(venue.db);
  expect(await move(bill)).toMatchObject({ status: 409, json: { code: "bill.reopened" } });
  expect(await tableSnapshot(venue.db)).toEqual(before);
});

it.each(["paid", "empty"])("keeps the table open for another bill, %s", async (other) => {
  const bill = await billWith(venue, [{ name: "Burger" }, { name: "Burger" }]);
  const { partyId } = bill;
  const { revision } = await partyRow(partyId);
  if (other === "paid") await pay(await splitOff(bill, 2));
  else
    await inTx(venue, (tx) =>
      createPartyBill(tx, venue.cfg, partyId, { expectedPartyRevision: revision }),
    );
  await pay(bill.billId);
  const party = await partyRow(partyId);

  expect((await move(bill)).status).toBe(200);

  await expectMoved(bill, "open");
  expect((await partyRow(partyId)).revision).toBe(party.revision + 1);
});

it("finishes a table whose other bill was merged away earlier", async () => {
  const bill = await billWith(venue, [{ name: "Burger" }, { name: "Burger" }]);
  const merged = await splitOff(bill, 2);
  await inTx(venue, async (tx) =>
    mergeBills(tx, venue.cfg, bill.billId, merged, {
      operatorId: venue.staffId,
      partyId: bill.partyId,
      expectedPartyRevision: (await partyRow(bill.partyId)).revision,
    }),
  );
  await pay(bill.billId);

  expect((await move(bill)).status).toBe(200);

  await expectMoved(bill, "closed");
  expect(await billRow(merged)).toMatchObject({ status: "abandoned", partyId: bill.partyId });
});

it("sends only the moved bill's dishes of a held group two bills share", async () => {
  const bill = await billWith(venue, [{ name: "Burger" }, { name: "Burger" }, { name: "Steak" }], {
    release: "hold",
  });
  const other = await splitOff(bill, 3);
  await pay(bill.billId);
  await inTx(venue, (tx) =>
    cancelItemForTest(tx, venue.cfg, bill.billId, 2, undefined, venue.staffId, undefined, {
      outcome: "keep_charge",
    }),
  );

  expect(await move(bill)).toMatchObject({ status: 200 });

  await expectMoved(bill, "open");
  const dishesOf = (billId: string) =>
    venue.db
      .select({
        group: orderGroups.state,
        fired: sql<boolean>`${ticketItems.firedAt} is not null`.mapWith(Boolean),
      })
      .from(workingOrderLines)
      .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
      .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo);
  expect(await dishesOf(bill.billId)).toEqual([
    { group: null, fired: true },
    { group: null, fired: false },
  ]);
  expect(await dishesOf(other)).toEqual([{ group: "held", fired: false }]);
});

it("needs the allergy answer only when it sends held dishes", async () => {
  const held = await paidBill(["Burger"], "hold");
  const sent = await paidBill(["Burger"]);
  for (const { partyId } of [held, sent]) await clearPartyAllergyForTest(venue.db, partyId);
  const before = await tableSnapshot(venue.db);

  expect(await move(held)).toMatchObject({ status: 409, json: { code: "allergy.unanswered" } });
  expect(await tableSnapshot(venue.db)).toEqual(before);

  expect((await move(sent)).status).toBe(200);
  await expectMoved(sent, "closed");
});

it("lets one of two tills pressing Move at once take the bill", async () => {
  const bill = await paidBill(["Burger"], "hold");
  const body = await moveBody(bill);

  const answers = await Promise.all([1, 2].map(() => post(`/api/bills/${bill.billId}/move`, body)));

  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(answers.find(({ status }) => status === 409)!.json.code).toBe("party.out_of_date");
  await expectMoved(bill, "closed");
  expect(
    venue.db.all(
      sql`select kind from bill_departures where bill_id = ${bill.billId} and kind = 'move'`,
    ),
  ).toHaveLength(1);
});

it.each([
  [
    "reopened the bill",
    "party.out_of_date",
    async ({ billId }: Bill) =>
      post(
        `/api/working-orders/${billId}/reopen`,
        { expectedRevision: (await billRow(billId)).revision },
        venue.cookie.manager,
      ),
  ],
  [
    "finished the table",
    "party.not_open",
    async (bill: Bill) => {
      await serve(bill.billId, 1);
      const { expectedPartyRevision, expectedEdits } = await moveBody(bill);
      return post(`/api/parties/${bill.partyId}/finish`, { expectedPartyRevision, expectedEdits });
    },
  ],
] as const)("refuses a till's move after another till %s", async (_did, code, act) => {
  const bill = await paidBill(["Burger"]);
  const stale = await moveBody(bill);
  const first = await act(bill);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  const before = await tableSnapshot(venue.db);

  expect(await post(`/api/bills/${bill.billId}/move`, stale)).toMatchObject({
    status: 409,
    json: { code, params: { partyId: bill.partyId } },
  });
  expect(await tableSnapshot(venue.db)).toEqual(before);
});

async function profileId() {
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  return device!.deviceProfileId;
}

it("checks the device again once the request is read", async () => {
  const bill = await paidBill(["Burger"]);
  const profile = eq(deviceProfiles.id, await profileId());
  const [{ capabilities }] = (await venue.db.select().from(deviceProfiles).where(profile)) as [
    typeof deviceProfiles.$inferSelect,
  ];
  const request = new Request(`http://localhost/api/bills/${bill.billId}/move`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: venue.cookie.staff },
  });
  const text = JSON.stringify(await moveBody(bill));
  request.text = async () => {
    await venue.db.update(deviceProfiles).set({ capabilities: [] }).where(profile);
    return text;
  };

  try {
    const answer = await venue.app.request(request);
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "device.forbidden_action" } });
  } finally {
    await venue.db.update(deviceProfiles).set({ capabilities }).where(profile);
  }
  expect((await billRow(bill.billId)).partyId).toBe(bill.partyId);
});

it("needs the table's own zone only when the move finishes the table", async () => {
  const last = await billWith(venue, [{ name: "Burger" }]);
  const oneOfTwo = await billWith(venue, [{ name: "Burger" }, { name: "Burger" }]);
  await splitOff(oneOfTwo, 2);
  for (const { billId } of [last, oneOfTwo]) {
    await inTx(venue, (tx) => VENUE_SERVICE.retargetOrderContext(tx, billId, elsewhere));
    await pay(billId);
  }
  const id = await profileId();
  const [department] = await listDepartments(venue.db);
  const allow = (zone: string | null) =>
    inTx(venue, (tx) =>
      setProfileServiceAccess(tx, id, {
        departmentId: zone && department!.id,
        allowedZoneIds: zone === null ? null : [zone],
        startingZoneId: zone,
      }),
    );
  await allow(elsewhere);
  try {
    expect(await move(last)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
    expect((await billRow(last.billId)).partyId).toBe(last.partyId);
    expect((await move(oneOfTwo)).status).toBe(200);
  } finally {
    await allow(null);
  }
  await expectMoved(oneOfTwo, "open");
});
