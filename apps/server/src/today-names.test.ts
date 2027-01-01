import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { printJobs, ticketItems, workingOrderLines, workingOrders } from "@waitron/db";
import { hashPin, loginWithPin } from "@waitron/identity";
import { createPrinter, prepareText } from "@waitron/printing";
import { kitchenNotices } from "@waitron/venue-service";
import { createStation } from "./kitchen.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { readBillEditState } from "./bill-editing.js";
import { leaveTables } from "./parties.js";
import { oneBill, partyBillEditsForTest } from "./testing/table-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { listOrders } from "./orders-list.js";
import { finishTable, holderOf } from "./testing/party-close-fixture.js";
import { readReceiptOrder } from "./receipt-order.js";
import { attachPrinterToStation } from "./station-printers.js";
import { mountTillApi } from "./till-api.js";
import { handOverOrder } from "./working-order-counter.js";
import type { PassBoard } from "./pass-card.js";
import { boardCards } from "./testing/pass-board-probe.js";
import { printedLines } from "./testing/decode-ticket.js";
import {
  billRow,
  commandFor,
  counterOrder,
  floorRow,
  inTx,
  nameParty,
  OPERATOR,
  order,
  orderForParty,
  partyRow,
  pay,
  revisionOf,
  seat,
  setupPartyVenue,
  split,
  tableRow,
  type PartyVenue,
} from "./testing/party-venue.js";
import {
  giveKeptSize,
  plannedZone,
  withRevision,
  withSplitPartyReads,
  withZoneRevision,
} from "./testing/floor-today-venue.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import { routeProductTo } from "./testing/zone-offers.js";
import "./errors.js";

let v: PartyVenue;
let app: Hono;
let cookie: string;
let kitchenPrinter: string;

const GROUP_NAME = "García birthday";
const NOW = new Date("2026-10-10T12:00:00Z");

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
    await inTx(v, async (tx) => {
      const grill = await createStation(tx, { name: "Grill" });
      kitchenPrinter = (
        await createPrinter(tx, {
          name: "Grill printer",
          transport: "cloud_poll",
          pollId: randomUUID(),
        })
      ).id;
      await attachPrinterToStation(tx, {
        stationId: grill.id,
        printerId: kitchenPrinter,
      });
      await routeProductTo(tx, v.productId("Burger"), grill.id);
    });
  },
});

beforeAll(async () => {
  // Fixed so a run across the venue's 05:00 day change keeps the room it read:
  // docs/developers/testing-guide.md#a-floor-test-pins-the-till-apis-clock-away-from-the-day-change
  const clock: TrustedClock = { ...v.clock, now: () => ({ ...v.clock.now(), instant: NOW }) };
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      backend: v.backend,
      clock,
      cfg: v.cfg,
      tableRemovals: enabledTableRemovals(ALL_MODULES),
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    () => {},
  );
  const deviceId = await seedSessionDevice(v.db);
  const session = await inTx(v, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Anna",
      pinHash: hashPin("5555"),
      role: "staff",
    });
    return loginWithPin(tx, { deviceId, personId: person!.id, pin: "5555" });
  });
  cookie = await sessionCookieForTest(v.db, session.token);
});

/**
 * Long table (10 seats) = Counter 3 (2), 4 (6) and 5 (4), each kept 2 × 2; Bar (4 seats); and two
 * free tables with a place, Counter 6 (2 seats) and Table 9 (4 seats).
 */
async function LONG_TABLE() {
  const zone = await plannedZone(
    v,
    [
      { key: "c3", label: "Counter 3", seats: 2, place: null },
      { key: "c4", label: "Counter 4", seats: 6, place: null },
      { key: "c5", label: "Counter 5", seats: 4, place: null },
      {
        key: "long",
        label: "Long table",
        seats: 10,
        place: { x: 10, y: 20, width: 6, height: 2 },
        partKeys: ["c3", "c4", "c5"],
      },
      { key: "bar", label: "Bar", seats: 4, place: { x: 40, y: 0, width: 2, height: 2 } },
      { key: "c6", label: "Counter 6", seats: 2, place: { x: 60, y: 0, width: 2, height: 2 } },
      { key: "t9", label: "Table 9", seats: 4, place: { x: 70, y: 0, width: 2, height: 2 } },
    ],
    NOW,
  );
  for (const key of ["c3", "c4", "c5"])
    await giveKeptSize(v, zone.master[key]!, { width: 2, height: 2 });
  return zone;
}

const suffixed = (name: string) => `${name} ${floorLabelSuffix()}`;

async function post(path: string, body: unknown): Promise<void> {
  const answer = await app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(await withSplitPartyReads(v, path, body)),
  });
  expect(answer.status, await answer.clone().text()).toBe(200);
}

/** The room's revision as a till's floor read shows it at `tableId`. */
async function readRevision(tableId: string): Promise<number> {
  const answer = await app.request("/api/tables/state", { headers: { cookie } });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const tables = (await answer.json()) as { id: string; today: { zoneRevision: number } | null }[];
  return tables.find((t) => t.id === tableId)!.today!.zoneRevision;
}

/** The party joins free `moving`, pushed onto its table `target`, through the party join route. */
async function pushOnto(partyId: string, moving: string, target: string, seats: number) {
  await post(`/api/parties/${partyId}/join`, {
    zoneRevision: await readRevision(moving),
    tableId: moving,
    expectedPartyRevision: await revisionOf(v, partyId),
    expectedEdits: await inTx(v, (tx) => partyBillEditsForTest(tx, [partyId])),
    otherPartyId: null,
    merge: { moving, target, side: "left", seats },
  });
}

/** 12 guests at Long table, Bar pushed on: one group of Bar, Counter 3, 4 and 5. */
async function seatedGroup() {
  const zone = await LONG_TABLE();
  const guests = await seat(v, zone.table.c3!, 12);
  await pushOnto(guests.partyId, zone.table.bar!, zone.table.c3!, 14);
  await rename(zone.table.c3!, null);
  return { ...zone, guests };
}

async function rename(tableId: string, name: string | null): Promise<void> {
  await post(`/api/tables/${tableId}/today/name`, await withRevision(v, tableId, { name }));
}

async function kitchenJobs(): Promise<string[][]> {
  const rows = await inTx(v, (tx) =>
    tx
      .select({ payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.printerId, kitchenPrinter)),
  );
  return rows.map((row) => printedLines(row.payload));
}

async function allJobCount(): Promise<number> {
  return (await inTx(v, (tx) => tx.select({ id: printJobs.id }).from(printJobs))).length;
}

async function noticeCount(): Promise<number> {
  return (await inTx(v, (tx) => tx.select({ id: kitchenNotices.id }).from(kitchenNotices))).length;
}

/** The kitchen jobs `act` queues. */
async function jobsFrom(act: () => Promise<unknown>): Promise<string[][]> {
  const before = (await kitchenJobs()).length;
  await act();
  return (await kitchenJobs()).slice(before);
}

const isMovedSlip = (lines: string[]) => lines.includes("*** MOVIDO ***");

/** A MOVED slip's From and To lines, as its lines joined with spaces read them. */
const fromTo = (from: string, to: string) => {
  const pair = prepareText(`De: ${from} · A: ${to}`);
  return pair.length <= 42 ? pair : prepareText(`De: ${from} A:  ${to}`);
};

async function labelOf(tableId: string): Promise<string> {
  return (await tableRow(v, tableId)).label;
}

describe("a group renamed for today, as the kitchen sees it", () => {
  it("a rename before anything is sent prints nothing, and a ticket sent after it names the group", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    const jobsBefore = await allJobCount();
    const noticesBefore = await noticeCount();

    await rename(table.c3!, name);

    expect(await allJobCount()).toBe(jobsBefore);
    expect(await noticeCount()).toBe(noticesBefore);
    const tickets = await jobsFrom(() =>
      orderForParty(v, guests.partyId, ["Burger"], guests.tabId),
    );
    expect(tickets).toHaveLength(1);
    expect(tickets[0]![0]!.split(" · ")[0]).toBe(prepareText(name));
    const counter3 = prepareText(await labelOf(table.c3!));
    expect(tickets[0]!.join(" ")).not.toContain(counter3);
  });

  it("a free Counter 6 pushed onto the renamed, seated group prints no MOVED slip", async () => {
    const { table, guests } = await seatedGroup();
    await rename(table.bar!, suffixed(GROUP_NAME));
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => pushOnto(guests.partyId, table.c6!, table.bar!, 16));

    expect(printed.filter(isMovedSlip)).toEqual([]);
  });

  it("the same push onto an unnamed seated group prints no MOVED slip either: the party only gains a table", async () => {
    const { table, guests } = await seatedGroup();
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => pushOnto(guests.partyId, table.c6!, table.bar!, 16));

    expect(printed.filter(isMovedSlip)).toEqual([]);
  });

  it("Bar pushed onto the seated saved group keeps its name and prints no MOVED slip", async () => {
    const zone = await LONG_TABLE();
    const guests = await seat(v, zone.table.c3!, 12);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);
    const name = (await floorRow(v, zone.table.c3!)).today!.joinName;
    expect(name).toMatch(/^Long table /);

    const printed = await jobsFrom(() =>
      pushOnto(guests.partyId, zone.table.bar!, zone.table.c3!, 14),
    );

    expect(printed.filter(isMovedSlip)).toEqual([]);
    expect((await floorRow(v, zone.table.bar!)).today?.joinName).toBe(name);
  });

  it("the party moved from the renamed group to Table 9 prints one MOVED slip from the name to Table 9", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.bar!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const expectedPartyRevision = await revisionOf(v, guests.partyId);
    const printed = await jobsFrom(async () =>
      post(`/api/parties/${guests.partyId}/move`, {
        toTableId: table.t9!,
        expectedPartyRevision,
        expectedEdits: await inTx(v, (tx) => partyBillEditsForTest(tx, [guests.partyId])),
      }),
    );

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(name, await labelOf(table.t9!)));
  });

  it("the expo board's tableLabel for the order is the group's name", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.c4!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const answer = await app.request("/api/expo/board", { headers: { cookie } });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { board } = (await answer.json()) as { board: PassBoard };

    const orders = boardCards(board).flatMap((card) => card.orders);
    expect(orders.find((order) => order.orderId === guests.tabId)?.tableLabel).toBe(name);
  });
});

async function receiptLabel(billId: string): Promise<string | null> {
  return (await inTx(v, (tx) => readReceiptOrder(tx, billId))).orderLabel;
}

async function finish(partyId: string): Promise<void> {
  const sent = await commandFor(v, partyId);
  await inTx(v, (tx) => finishTable(tx, { partyId, ...sent }));
}

describe("a group renamed for today, on its bills and receipts", () => {
  it("the receipt names the group", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.c4!, name);

    expect(await receiptLabel(guests.tabId)).toBe(name);
  });

  it("the receipt of a party named Ann reads Ann · the group's name", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.c4!, name);
    await nameParty(v, guests.partyId, "Ann");

    expect(await receiptLabel(guests.tabId)).toBe(`Ann · ${name}`);
  });

  it("a bill paid under the name keeps it on its receipt when the group is renamed again", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    const later = suffixed("Smith party");
    await rename(table.c4!, name);
    await order(v, guests.tabId, "Burger");
    await pay(v, guests.tabId, "12.00");

    await rename(table.c4!, later);

    expect((await floorRow(v, table.c4!)).party?.displayName).toBe(later);
    expect(await receiptLabel(guests.tabId)).toBe(name);
  });

  it("the floor names the unnamed party by the group's name", async () => {
    const { table } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.c5!, name);

    expect((await floorRow(v, table.bar!)).party?.displayName).toBe(name);
  });
});

describe("a group renamed for today, where saved names stay", () => {
  it("the finished party keeps every saved label it held, and the orders list finds its bill by Counter 4", async () => {
    const { table, guests } = await seatedGroup();
    await rename(table.c3!, suffixed(GROUP_NAME));
    await order(v, guests.tabId, "Burger");
    await pay(v, guests.tabId, "12.00");

    await finish(guests.partyId);

    const saved = [
      await labelOf(table.bar!),
      await labelOf(table.c3!),
      await labelOf(table.c4!),
      await labelOf(table.c5!),
    ];
    expect((await partyRow(v, guests.partyId)).tableNames?.slice().sort()).toEqual(saved.sort());
    const page = await inTx(v, (tx) =>
      listOrders(tx, {
        status: "all",
        dates: "any",
        credited: false,
        limit: 200,
        scope: "all",
        table: saved[2]!,
      }),
    );
    expect(page.rows.map((row) => row.id)).toContain(guests.tabId);
  });
});

describe("a group renamed for today, in the copies bills store", () => {
  it("a bill taken to the counter is labelled by the name, and keeps it after Reset to {set} plan", async () => {
    const { zoneId, table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.c3!, name);
    await order(v, guests.tabId, "Burger", "Red wine bottle");
    const second = await split(v, guests.partyId, guests.tabId, [2]);
    const expectedPartyRevision = await revisionOf(v, guests.partyId);
    await inTx(v, (tx) =>
      moveBill(
        tx,
        v.cfg,
        second,
        { counter: { zoneId: null } },
        { operatorId: OPERATOR, expectedPartyRevision },
      ),
    );
    expect((await billRow(v, second)).label).toBe(name);

    await pay(v, guests.tabId, "12.00");
    await finish(guests.partyId);
    await post(`/api/zones/${zoneId}/today/reset`, await withZoneRevision(v, zoneId, {}));

    expect((await floorRow(v, table.bar!)).today?.joinName).toBeNull();
    expect((await billRow(v, second)).label).toBe(name);
  });

  it("a bill split off the party bill stores the name as its label", async () => {
    const { table, guests } = await seatedGroup();
    const name = suffixed(GROUP_NAME);
    await rename(table.c4!, name);
    await order(v, guests.tabId, "Burger", "Red wine bottle");

    const second = await split(v, guests.partyId, guests.tabId, [2]);

    expect((await billRow(v, second)).label).toBe(name);
  });
});

/** Counter 6 named "own" for today, seated, with Table 9 named "nine" pushed onto it: one group. */
async function seatedPair(names: { own: string; nine: string } | null) {
  const zone = await LONG_TABLE();
  if (names !== null) {
    await rename(zone.table.c6!, names.own);
    await rename(zone.table.t9!, names.nine);
  }
  const guests = await seat(v, zone.table.c6!, 2);
  await pushOnto(guests.partyId, zone.table.t9!, zone.table.c6!, 6);
  return { ...zone, guests };
}

async function splitTableOff(partyId: string, tableId: string, billId: string | null) {
  await post(`/api/parties/${partyId}/split-table`, {
    tableId,
    selection: oneBill(billId),
    expectedPartyRevision: await revisionOf(v, partyId),
    expectedEdits: await inTx(v, async (tx) =>
      billId === null ? [] : [await readBillEditState(tx, billId)],
    ),
  });
}

describe("a table split off a group renamed for today, as the kitchen sees it", () => {
  it("Table 9 split off with no bill prints one MOVED slip from the group's name to Counter 6's own name", async () => {
    const own = suffixed("Window");
    const { table, guests } = await seatedPair({ own, nine: suffixed("Patio") });
    const name = suffixed(GROUP_NAME);
    await rename(table.c6!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => splitTableOff(guests.partyId, table.t9!, null));

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(name, own));
  });

  it("Table 9 split off taking a bill prints a MOVED slip for each bill, from the group's name to its own table's name", async () => {
    const own = suffixed("Window");
    const nine = suffixed("Patio");
    const { table, guests } = await seatedPair({ own, nine });
    const name = suffixed(GROUP_NAME);
    await rename(table.c6!, name);
    await orderForParty(v, guests.partyId, ["Burger", "Burger"], guests.tabId);
    const second = await split(v, guests.partyId, guests.tabId, [2]);

    const printed = await jobsFrom(() => splitTableOff(guests.partyId, table.t9!, second));

    const slips = printed.filter(isMovedSlip).map((lines) => lines.join(" "));
    expect(slips).toHaveLength(2);
    expect(slips.filter((s) => s.includes(fromTo(name, own)))).toHaveLength(1);
    expect(slips.filter((s) => s.includes(fromTo(name, nine)))).toHaveLength(1);
  });

  it("Table 9 split off an unnamed group with no bill prints the remaining destination", async () => {
    const { table, guests } = await seatedPair(null);
    const sent = await jobsFrom(() => orderForParty(v, guests.partyId, ["Burger"], guests.tabId));
    expect(sent.length).toBeGreaterThan(0);

    const printed = await jobsFrom(() => splitTableOff(guests.partyId, table.t9!, null));

    expect(printed.filter(isMovedSlip).map((lines) => lines.join(" "))).toEqual([
      expect.stringContaining(prepareText(`A:  ${await labelOf(table.c6!)}`)),
    ]);
  });

  it("Table 9 split off an unnamed group taking a bill prints both destinations", async () => {
    const { table, guests } = await seatedPair(null);
    await orderForParty(v, guests.partyId, ["Burger", "Burger"], guests.tabId);
    const second = await split(v, guests.partyId, guests.tabId, [2]);

    const printed = await jobsFrom(() => splitTableOff(guests.partyId, table.t9!, second));

    const slips = printed.filter(isMovedSlip).map((lines) => lines.join(" "));
    expect(slips).toEqual([
      expect.stringContaining(prepareText(`A:  ${await labelOf(table.t9!)}`)),
      expect.stringContaining(prepareText(`A:  ${await labelOf(table.c6!)}`)),
    ]);
  });
});

describe("guests moved onto one table of their group renamed for today, as the kitchen sees it", () => {
  async function moveTo(partyId: string, toTableId: string) {
    await post(`/api/parties/${partyId}/move`, {
      toTableId,
      expectedPartyRevision: await revisionOf(v, partyId),
      expectedEdits: await inTx(v, (tx) => partyBillEditsForTest(tx, [partyId])),
    });
  }

  it("moved onto Counter 6 they print one MOVED slip from the group's name to Counter 6's own name", async () => {
    const own = suffixed("Window");
    const { table, guests } = await seatedPair({ own, nine: suffixed("Patio") });
    const name = suffixed(GROUP_NAME);
    await rename(table.c6!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => moveTo(guests.partyId, table.c6!));

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(name, own));
  });

  it("moved onto Counter 6 of an unnamed group they print one MOVED slip to Counter 6", async () => {
    const { table, guests } = await seatedPair(null);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => moveTo(guests.partyId, table.c6!));

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(prepareText(`A:  ${await labelOf(table.c6!)}`));
  });
});

describe("back to its saved place on a group renamed for today, as the kitchen sees it", () => {
  async function backToSavedPlace(tableId: string) {
    await post(`/api/tables/${tableId}/today/back`, await withRevision(v, tableId, {}));
  }

  it("Table 9 back to its saved place ends the group of two and prints one MOVED slip from the name to both tables", async () => {
    const { table, guests } = await seatedPair(null);
    const name = suffixed(GROUP_NAME);
    await rename(table.c6!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => backToSavedPlace(table.t9!));

    expect((await floorRow(v, table.c6!)).today?.joinName).toBeNull();
    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    const both = `${await labelOf(table.c6!)}, ${await labelOf(table.t9!)}`;
    expect(slips[0]!.join(" ")).toContain(fromTo(name, both));
  });

  it("Table 9 back to its saved place ends a group of two tables with their own names for today and prints one MOVED slip from the name to both own names", async () => {
    const own = suffixed("Window");
    const nine = suffixed("Patio");
    const { table, guests } = await seatedPair({ own, nine });
    const name = suffixed(GROUP_NAME);
    await rename(table.c6!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => backToSavedPlace(table.t9!));

    expect((await floorRow(v, table.c6!)).today?.name).toBe(own);
    expect((await floorRow(v, table.t9!)).today?.name).toBe(nine);
    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(name, `${own}, ${nine}`));
  });

  it("Bar back to its saved place restores Long table and tells the kitchen that today's group name is gone", async () => {
    const { table } = await LONG_TABLE();
    const savedName = (await floorRow(v, table.c3!)).today!.joinName!;
    const guests = await seat(v, table.c3!, 12);
    await pushOnto(guests.partyId, table.bar!, table.c3!, 14);
    const name = suffixed(GROUP_NAME);
    await rename(table.c3!, name);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => backToSavedPlace(table.bar!));

    expect((await floorRow(v, table.c3!)).today?.joinName).toBe(savedName);
    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(
      fromTo(name, `${savedName}, ${await labelOf(table.bar!)}`),
    );
  });

  it("an unnamed group of two ended the same way prints no MOVED slip", async () => {
    const { table, guests } = await seatedPair(null);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => backToSavedPlace(table.t9!));

    expect((await floorRow(v, table.c6!)).today?.joinName).toBeNull();
    expect(printed.filter(isMovedSlip)).toEqual([]);
  });

  it("a seated table in no group, named for today, back to its saved place keeps its name and prints no MOVED slip", async () => {
    const { table } = await LONG_TABLE();
    const own = suffixed("Window");
    await rename(table.c6!, own);
    const guests = await seat(v, table.c6!, 2);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);

    const printed = await jobsFrom(() => backToSavedPlace(table.c6!));

    expect((await floorRow(v, table.c6!)).today?.name).toBe(own);
    expect(printed.filter(isMovedSlip)).toEqual([]);
  });
});

async function deliveredCounterOrder(tableId: string): Promise<string> {
  const id = await counterOrder(v, "Burger");
  await inTx(v, (tx) =>
    tx.update(workingOrders).set({ deliveryTableId: tableId }).where(eq(workingOrders.id, id)),
  );
  await pay(v, id, "50.00");
  expect(await sentCount(id)).toBe(1);
  return id;
}

async function sentCount(orderId: string): Promise<number> {
  const rows = await inTx(v, (tx) =>
    tx
      .select({ id: ticketItems.id })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, orderId)),
  );
  return rows.length;
}

describe("a table or group renamed for today, with dishes sent, as the kitchen sees it", () => {
  it("renaming the seated group Celebration to Celebration 2 prints one MOVED slip from Celebration to Celebration 2", async () => {
    const { table, guests } = await seatedGroup();
    const celebration = suffixed("Celebration");
    await rename(table.c3!, celebration);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);
    const celebration2 = `${celebration} 2`;

    const printed = await jobsFrom(() => rename(table.bar!, celebration2));

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(celebration, celebration2));
  });

  it("renaming Table 9, which nobody sits at and whose delivered counter order was handed over, prints nothing, while another party has dishes sent", async () => {
    const { table } = await LONG_TABLE();
    const guests = await seat(v, table.c6!, 2);
    await orderForParty(v, guests.partyId, ["Burger"], guests.tabId);
    const handedOver = await deliveredCounterOrder(table.t9!);
    await inTx(v, (tx) => handOverOrder(tx, v.cfg, handedOver));
    expect(await billRow(v, handedOver)).toMatchObject({
      status: "settled",
      deliveryTableId: table.t9!,
    });
    const jobsBefore = await allJobCount();
    const noticesBefore = await noticeCount();

    await rename(table.t9!, suffixed("Patio"));

    expect(await allJobCount()).toBe(jobsBefore);
    expect(await noticeCount()).toBe(noticesBefore);
  });

  it("a counter order delivered to Counter 6, which nobody sits at, prints one MOVED slip from its old name to its new one", async () => {
    const { table } = await LONG_TABLE();
    const window = suffixed("Window");
    await rename(table.c6!, window);
    await deliveredCounterOrder(table.c6!);
    const patio = suffixed("Patio");

    const printed = await jobsFrom(() => rename(table.c6!, patio));

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(window, patio));
  });
});

describe("a counter order delivered to a table of a group that ends, as the kitchen sees it", () => {
  it("a counter order delivered to Counter 6 prints one MOVED slip from Anna birthday to Counter 6 when the unseated group ends by Back to saved place", async () => {
    const { table } = await LONG_TABLE();
    await post(
      `/api/tables/${table.t9!}/today/merge`,
      await withRevision(v, table.t9!, { targetId: table.c6!, side: "left", seats: 6 }),
    );
    const annaBirthday = suffixed("Anna birthday");
    await rename(table.c6!, annaBirthday);
    await deliveredCounterOrder(table.c6!);

    const printed = await jobsFrom(async () =>
      post(`/api/tables/${table.t9!}/today/back`, await withRevision(v, table.t9!, {})),
    );

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(annaBirthday, await labelOf(table.c6!)));
  });

  it("Back prints one MOVED slip from the group name to its spare delivery table's own name", async () => {
    const { table } = await plannedZone(
      v,
      [
        { key: "a", label: "Table 9", place: { x: 40, y: 0 } },
        { key: "spare", label: "Counter 6", place: null },
      ],
      NOW,
    );
    await post(
      `/api/tables/${table.spare!}/today/place`,
      await withRevision(v, table.spare!, { x: 20, y: 0 }),
    );
    const ownName = suffixed("Window");
    const groupName = suffixed("Anna birthday");
    await rename(table.spare!, ownName);
    await post(
      `/api/tables/${table.a!}/today/merge`,
      await withRevision(v, table.a!, { targetId: table.spare!, side: "left", seats: 6 }),
    );
    await rename(table.spare!, groupName);
    await deliveredCounterOrder(table.spare!);

    const printed = await jobsFrom(async () =>
      post(`/api/tables/${table.a!}/today/back`, await withRevision(v, table.a!, {})),
    );

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(groupName, ownName));
  });
});

describe("a counter order delivered to a table split off a seated group, as the kitchen sees it", () => {
  it("a counter order delivered to Table 9 prints one MOVED slip from the group's name to Table 9's own name when Table 9 is split off", async () => {
    const nine = suffixed("Patio");
    const { table, guests } = await seatedPair({ own: suffixed("Window"), nine });
    const name = suffixed(GROUP_NAME);
    await rename(table.c6!, name);
    await deliveredCounterOrder(table.t9!);

    const printed = await jobsFrom(() => splitTableOff(guests.partyId, table.t9!, null));

    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(name, nine));
  });

  it("a counter order delivered to a table of an unnamed group prints no MOVED slip when the other table is split off: its table keeps its name", async () => {
    const { table, guests } = await seatedPair(null);
    const sent = await jobsFrom(() => deliveredCounterOrder(table.c6!));
    expect(sent.length).toBeGreaterThan(0);

    const printed = await jobsFrom(() => splitTableOff(guests.partyId, table.t9!, null));

    expect(printed.filter(isMovedSlip)).toEqual([]);
  });
});

/** Table 9 pushed onto free Counter 6 by the floor's merge route, the group named `name`. */
async function unseatedGroup(name: string) {
  const zone = await LONG_TABLE();
  const { table } = zone;
  await post(
    `/api/tables/${table.t9!}/today/merge`,
    await withRevision(v, table.t9!, { targetId: table.c6!, side: "left", seats: 6 }),
  );
  await rename(table.c6!, name);
  return zone;
}

describe("a counter order delivered to a table an action brings into or takes out of a named group, as the kitchen sees it", () => {
  it("free Bar, with a counter order delivered to it, pushed onto the unseated group Celebration by the floor's merge route prints one MOVED slip from Bar to Celebration", async () => {
    const celebration = suffixed("Celebration");
    const { table } = await unseatedGroup(celebration);
    await deliveredCounterOrder(table.bar!);

    const printed = await jobsFrom(async () =>
      post(
        `/api/tables/${table.bar!}/today/merge`,
        await withRevision(v, table.bar!, { targetId: table.c6!, side: "right", seats: 10 }),
      ),
    );

    expect((await floorRow(v, table.bar!)).today?.joinName).toBe(celebration);
    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(await labelOf(table.bar!), celebration));
  });

  it("the party at the group Celebration joining free Counter 6, with a counter order delivered to it, merged into the group prints one MOVED slip from Counter 6 to Celebration", async () => {
    const { table, guests } = await seatedGroup();
    const celebration = suffixed("Celebration");
    await rename(table.bar!, celebration);
    await deliveredCounterOrder(table.c6!);

    const printed = await jobsFrom(() => pushOnto(guests.partyId, table.c6!, table.bar!, 16));

    expect((await floorRow(v, table.c6!)).today?.joinName).toBe(celebration);
    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(await labelOf(table.c6!), celebration));
  });

  it("Table 9, with a counter order delivered to it, ticked off the unseated group Birthday by Split tables… prints one MOVED slip from Birthday to Table 9", async () => {
    const birthday = suffixed("Birthday");
    const { table } = await unseatedGroup(birthday);
    await deliveredCounterOrder(table.t9!);

    const printed = await jobsFrom(async () =>
      post(
        `/api/tables/${table.c6!}/today/split-off`,
        await withRevision(v, table.c6!, { partIds: [table.t9!] }),
      ),
    );

    expect((await floorRow(v, table.t9!)).today?.joinName).toBeNull();
    const slips = printed.filter(isMovedSlip);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.join(" ")).toContain(fromTo(birthday, await labelOf(table.t9!)));
  });

  it("the same, with a party holding Counter 6 alone, prints one MOVED slip from Birthday to Table 9 and one for the party's bill from Birthday to Counter 6", async () => {
    const birthday = suffixed("Birthday");
    const { table } = await unseatedGroup(birthday);
    const movedBillId = await counterOrder(v, "Burger");
    await post(`/api/bills/${movedBillId}/move`, {
      partyId: null,
      submissionId: randomUUID(),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      expectedEdits: await inTx(v, async (tx) => [await readBillEditState(tx, movedBillId)]),
      to: { tableId: table.c6! },
      otherPartyId: null,
    });
    const partyId = (await billRow(v, movedBillId)).partyId;
    expect(partyId).not.toBeNull();
    expect(await inTx(v, (tx) => holderOf(tx, table.c6!))).toBe(partyId);
    expect(await inTx(v, (tx) => holderOf(tx, table.t9!))).toBe(partyId);
    // Keep the floor group named while seeding the partial seating that the split must handle.
    await inTx(v, (tx) => leaveTables(tx, [table.t9!]));
    expect(await inTx(v, (tx) => holderOf(tx, table.t9!))).toBeNull();
    await deliveredCounterOrder(table.t9!);

    const printed = await jobsFrom(async () =>
      post(
        `/api/tables/${table.c6!}/today/split-off`,
        await withRevision(v, table.c6!, { partIds: [table.t9!] }),
      ),
    );

    const slips = printed.filter(isMovedSlip).map((slip) => slip.join(" "));
    expect(slips).toHaveLength(2);
    for (const tableId of [table.c6!, table.t9!]) {
      const to = fromTo(birthday, await labelOf(tableId));
      expect(slips.filter((slip) => slip.includes(to))).toHaveLength(1);
    }
  });
});
