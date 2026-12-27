import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectionSchedule, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { changeGuestDish } from "./guest-dish.js";
import { placeTableOrder } from "./guest-send.js";
import { openVisit, tableCodes } from "./guest-visit.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedHeldWith,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { heldCounterOrder, sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { billRevisionOf } from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TORTE } from "./testing/venue-dessert.js";
import "./errors.js";

const DAY = 86_400_000;

let bills: BillVenue;
let counterZone: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    bills = await provisionBillVenue(db);
    counterZone = (
      await inTx(bills, (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" }))
    ).zoneId;
    await db.update(floorZones).set({ tableOrdering: "once_seated" });
  },
});

afterEach(() => void vi.useRealTimers());

async function yesterday<T>(work: () => Promise<T>): Promise<T> {
  vi.setSystemTime(new Date(Date.now() - DAY));
  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
}

type App = BillVenue["app"];
type Seated = Awaited<ReturnType<typeof seatedHeldWith>>;

const linesOf = (billId: string) =>
  bills.db.all<{ id: string; group: string | null }>(
    sql`select id, group_id as "group" from working_order_lines
      where working_order_id = ${billId} order by line_no`,
  );

const post = (path: string, body: object, app: App = bills.app) =>
  send(app, bills.cookie, "POST", path, body);

const command = async (billId: string) => ({
  submissionId: randomUUID(),
  expectedPartyRevision: await partyRevisionOf(bills, billId),
});

const fireGroup = async ({ partyId, tabId }: Seated, app?: App) =>
  post(
    `/api/parties/${partyId}/groups/${linesOf(tabId)[0]!.group}/fire`,
    await command(tabId),
    app,
  );

const fireLine = async ({ partyId, tabId }: Seated, app?: App) =>
  post(
    `/api/parties/${partyId}/groups/fire-line`,
    { ...(await command(tabId)), lineId: linesOf(tabId)[0]!.id },
    app,
  );

const editOf = (billId: string) => inTx(bills, (tx) => readBillEditState(tx, billId));

const orderMore = async ({ partyId, tabId }: Seated, app?: App) =>
  post(
    `/api/parties/${partyId}/groups`,
    {
      ...(await command(tabId)),
      billId: tabId,
      expectedEdit: await editOf(tabId),
      groups: [{ lines: [{ menuItemId: bills.offerFor(TORTE), quantity: "1" }], release: "fire" }],
    },
    app,
  );

const place = async (id: string, app?: App) =>
  post(`/api/working-orders/${id}/place`, { expectedEdit: await editOf(id) }, app);

const sendRound = async (id: string, app?: App, more: object = {}) =>
  post(
    `/api/working-orders/${id}/rounds`,
    {
      submissionId: randomUUID(),
      revision: await billRevisionOf(bills, id),
      expectedEdit: await editOf(id),
      dining: "eat_in",
      saveOnly: false,
      lines: [{ menuItemId: bills.offerFor(TORTE), quantity: "1" }],
      ...more,
    },
    app,
  );

const heldTable = () => seatedHeldWith(bills, "Octopus", "Croquettes");
const heldCounter = () => heldCounterOrder(bills, counterZone, ["Octopus"]);
const sentCounter = () => sentCounterOrder(bills, counterZone, ["Octopus"]);

/** Every way staff send a dish: what they open, and the send. */
const STAFF: [
  string,
  () => Promise<{ billId: string; ask: (app?: App) => ReturnType<typeof post> }>,
][] = [
  [
    "a table's Send",
    async () => {
      const seat = await heldTable();
      return { billId: seat.tabId, ask: (app) => fireGroup(seat, app) };
    },
  ],
  [
    "one held dish of a table",
    async () => {
      const seat = await heldTable();
      return { billId: seat.tabId, ask: (app) => fireLine(seat, app) };
    },
  ],
  [
    "a new dish at a table",
    async () => {
      const seat = await heldTable();
      return { billId: seat.tabId, ask: (app) => orderMore(seat, app) };
    },
  ],
  [
    "a saved Counter order",
    async () => {
      const billId = await heldCounter();
      return { billId, ask: (app) => place(billId, app) };
    },
  ],
  [
    "more on a sent Counter order",
    async () => {
      const billId = await sentCounter();
      return { billId, ask: (app) => sendRound(billId, app) };
    },
  ],
];

/** What a refused send must leave as it was. */
const everything = () =>
  bills.db.all(sql`select
    (select json_group_array(json_array(id, group_id, sent_at)) from working_order_lines) as dishes,
    (select json_group_array(json_array(id, state)) from order_groups) as "groups",
    (select json_group_array(json_array(id, fired_at)) from ticket_items) as kitchen,
    (select count(*) from print_jobs) as jobs,
    (select json_group_array(json_array(id, status, revision)) from working_orders) as bills,
    (select json_group_array(json_array(id, revision)) from parties) as parties`);

const refusal = (billId: string) => ({
  status: 409,
  json: { code: "bill.reopened_away", params: { workingOrderId: billId } },
});

describe("sending a dish on a bill opened on an earlier day", () => {
  it.each(STAFF)("is refused for %s, writing nothing", async (_, open) => {
    const { billId, ask } = await yesterday(open);
    const before = everything();

    expect(await ask()).toMatchObject(refusal(billId));

    expect(everything()).toEqual(before);
  });

  it.each(STAFF)("is accepted for %s of a bill opened today", async (_, open) => {
    const { ask } = await open();

    expect(await ask()).toMatchObject({ status: 200 });
  });

  it.each(STAFF)("is accepted for %s while the box's time is not confirmed", async (_, open) => {
    const { ask } = await yesterday(open);

    expect(await ask(bills.appWith({ clockUnconfirmed: () => true }))).toMatchObject({
      status: 200,
    });
  });

  it("is accepted on a bill opened while the box's time was not confirmed", async () => {
    const seat = await yesterday(heldTable);
    bills.db.run(sql`update working_orders set trusted_opened_at = null where id = ${seat.tabId}`);

    expect(await fireGroup(seat)).toMatchObject({ status: 200 });
  });

  it("is refused for a table's Send that holds another bill's dish from an earlier day", async () => {
    const seat = await heldTable();
    const [older] = linesOf(await yesterday(async () => (await heldTable()).tabId));
    bills.db.run(sql`update working_orders set party_id = ${seat.partyId}, bill_number = 2
      where id = (select working_order_id from working_order_lines where id = ${older!.id})`);
    bills.db.run(sql`update working_order_lines set group_id = ${linesOf(seat.tabId)[0]!.group}
      where id = ${older!.id}`);

    expect(await fireGroup(seat)).toMatchObject({
      status: 409,
      json: { code: "bill.reopened_away" },
    });
    expect(await fireLine(seat)).toMatchObject({ status: 200 });
  });

  it("still saves an earlier day's Counter order without sending it", async () => {
    const id = await yesterday(sentCounter);

    expect(await sendRound(id, undefined, { saveOnly: true })).toMatchObject({ status: 200 });
  });
});

describe("sending an online order placed on an earlier day", () => {
  async function wantedAt(daysAway: number) {
    const id = await yesterday(() => yesterday(heldCounter));
    const wanted = new Date(Date.now() + daysAway * DAY).toISOString();
    await inTx(bills, (tx) =>
      tx.insert(collectionSchedule).values({
        orderId: id,
        wantedAt: wanted,
        countedAt: wanted,
        prepareAt: wanted,
        name: "Guest",
        email: "guest@example.test",
        language: "en",
      }),
    );
    return id;
  }

  it.each([
    ["today", 0],
    ["on a later day", 1],
  ])("is accepted when it is wanted %s", async (_, daysAway) => {
    expect(await place(await wantedAt(daysAway))).toMatchObject({ status: 200 });
  });

  it("is refused when it was wanted on an earlier day", async () => {
    const id = await wantedAt(-1);

    expect(await place(id)).toMatchObject(refusal(id));
  });
});

describe("a guest's phone on a bill opened on an earlier day", () => {
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const now = () => new Date();

  async function scan(tableId: string) {
    const code = (await inTx(bills, (tx) => tableCodes(tx, ring, false))).get(tableId)!;
    const visit = await openVisit(bills.db, ring, code, Date.now());
    if ("error" in visit) throw new Error(visit.error);
    return visit.pass;
  }

  const deps = (clockUnconfirmed?: () => boolean) => ({
    db: bills.db,
    cfg: { ...bills.cfg, clockUnconfirmed },
    ring,
    now,
    serving: () => true,
  });

  const refused = (billId: string) => ({
    status: 409,
    error: { code: "bill.closed", params: { billId, reason: "bill.reopened_away" } },
  });

  async function order({ tableId, tabId }: Seated, clockUnconfirmed?: () => boolean) {
    const { menus } = await inTx(bills, (tx) => VENUE_SERVICE.listZoneOffers(tx, bills.zoneId));
    return placeTableOrder(deps(clockUnconfirmed), await scan(tableId), {
      submissionId: randomUUID(),
      table: { bill: { billId: tabId }, party: { guests: 2, allergies: [] } },
      menuVersionId: menus[0]!.versionId,
      expectedTotal: "20.00",
      dishes: [
        {
          key: "a",
          kind: "dish",
          menuItemId: bills.offerFor("Octopus"),
          quantity: 1,
          variantId: null,
          options: [],
          extras: [],
        },
      ],
    });
  }

  async function sendHeld({ tableId, tabId }: Seated) {
    const line = linesOf(tabId)[0]!;
    return changeGuestDish(deps(), await scan(tableId), line.id, {
      submissionId: randomUUID(),
      billId: tabId,
      change: {
        kind: "edit",
        saved: { quantity: 1, options: [], extras: [] },
        quantity: 1,
        options: [],
        extras: [],
        expectedPrice: "20.00",
        courseId: "now",
      },
    });
  }

  it("is refused a new dish", async () => {
    const seat = await yesterday(() => seatedWith(bills, "Octopus"));
    const before = everything();

    expect(await order(seat)).toEqual(refused(seat.tabId));
    expect(everything()).toEqual(before);
    expect(await order(seat, () => true)).toMatchObject({ lineIds: [expect.any(String)] });
  });

  it("is refused sending a dish on hold", async () => {
    const seat = await yesterday(heldTable);
    const before = everything();

    expect(await sendHeld(seat)).toEqual(refused(seat.tabId));
    expect(everything()).toEqual(before);
  });

  it("may send a dish on hold on a bill opened today", async () => {
    const seat = await heldTable();

    expect(await sendHeld(seat)).toMatchObject({ table: { bill: { billId: seat.tabId } } });
  });
});
