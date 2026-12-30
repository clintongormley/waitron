import { issueBookingPayment } from "./testing/booked-party.js";
import { AppError, isUuid } from "@waitron/shared";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { Hono } from "hono";
import { bookingAdvanceServices } from "./booking-advance.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { BOOKINGS_ROUTES, bookings } from "@waitron/bookings";
import { and, eq, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import {
  billAdvances,
  billPayments,
  diningTables,
  floorResetTables,
  floorZones,
  parties,
  partyTables,
  workingOrders,
} from "@waitron/db";
import { setProfileServiceAccess } from "@waitron/venue-service";
import { startManagementSession, loginWithPin, registerModulePermissions } from "@waitron/identity";
import {
  ALL_MODULES,
  ALL_MODULE_PERMISSIONS,
  enabledFloorAnnotators,
  enabledTableRemovals,
} from "./modules.js";
import { mountTillApi } from "./till-api.js";
import { moduleCoreServices } from "./parties.js";
import { OPERATOR, inTx, setupPartyVenue, type PartyVenue } from "./testing/party-venue.js";
import {
  expectRevision,
  mergeOf,
  needingMoving,
  plannedZone,
  withFloorRevision,
  zoneRevisionOf,
} from "./testing/floor-today-venue.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import { listTablesWithState } from "./working-order-table-state.js";
import "./errors.js";

let v: PartyVenue;
let app: Hono;
let cookie: string;
let operatorId: string;

const NOW = new Date("2026-10-10T12:00:00Z");
const REMOVALS = enabledTableRemovals(ALL_MODULES);

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});

function mountedApi(floorAnnotators = enabledFloorAnnotators(ALL_MODULES), now = NOW): Hono {
  // Fixed so a run across the venue's 05:00 day change keeps the room it read:
  // docs/developers/testing-guide.md#a-floor-test-pins-the-till-apis-clock-away-from-the-day-change
  const clock: TrustedClock = { ...v.clock, now: () => ({ ...v.clock.now(), instant: now }) };
  const mounted = new Hono();
  mountTillApi(
    mounted,
    {
      admission: testTradingAdmission(),
      db: v.db,
      backend: v.backend,
      clock,
      cfg: v.cfg,
      tableRemovals: REMOVALS,
      floorAnnotators,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    () => {},
  );
  return mounted;
}

beforeAll(async () => {
  registerModulePermissions(ALL_MODULE_PERMISSIONS);
  app = mountedApi();
  const deviceId = await seedSessionDevice(v.db);
  const session = await inTx(v, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Anna",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    operatorId = person!.id;
    return loginWithPin(tx, { deviceId, personId: operatorId, pin: "5555" });
  });
  cookie = await sessionCookieForTest(v.db, session.token);
});

/** A POST; a change to today's floor carries the room's revision unless the body names one. */
async function post(path: string, body: unknown): Promise<Response> {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(await withFloorRevision(v, path, body)),
  });
}

async function merge(movingId: string, targetId: string, side: string): Promise<void> {
  const answer = await post(`/api/tables/${movingId}/today/merge`, { targetId, side, seats: 8 });
  await expectRevision(v, answer);
}

async function refusal(answer: Promise<Response>): Promise<{ status: number; body: unknown }> {
  const settled = await answer;
  return { status: settled.status, body: await settled.json() };
}

/** The party the floor read shows at each table, in the order asked. */
async function holders(...tableIds: string[]): Promise<(string | null)[]> {
  const answer = await app.request("/api/tables/state", { headers: { cookie } });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const tables = (await answer.json()) as { id: string; party: { id: string } | null }[];
  return tableIds.map((id) => tables.find((t) => t.id === id)!.party?.id ?? null);
}

async function heldRows(tableId: string): Promise<number> {
  const rows = await inTx(v, (tx) =>
    tx
      .select({ id: partyTables.id })
      .from(partyTables)
      .where(and(eq(partyTables.tableId, tableId), isNull(partyTables.leftAt))),
  );
  return rows.length;
}

async function needsClearing(tableId: string): Promise<void> {
  await inTx(v, (tx) =>
    tx
      .update(diningTables)
      .set({ needsClearingSince: NOW.toISOString() })
      .where(eq(diningTables.id, tableId)),
  );
}

async function threeTables(fixed = false) {
  const { zoneId, table } = await plannedZone(
    v,
    [
      { key: "a", place: { x: 0, y: 0 }, fixed },
      { key: "b", place: { x: 20, y: 0 }, fixed },
      { key: "c", place: { x: 40, y: 0 }, fixed },
    ],
    NOW,
  );
  return { zoneId, a: table.a!, b: table.b!, c: table.c! };
}

async function takeOff(tableId: string): Promise<void> {
  const answer = await post(`/api/tables/${tableId}/today/take-off`, {});
  await expectRevision(v, answer);
}

it("refuses a split sent from before guests were seated", async () => {
  const { a, b } = await threeTables();
  await merge(a, b, "right");
  const [table] = await inTx(v, (tx) =>
    tx.select({ zoneId: diningTables.zoneId }).from(diningTables).where(eq(diningTables.id, a)),
  );
  const readRevision = await zoneRevisionOf(v, table!.zoneId);
  expect(await holders(a, b)).toEqual([null, null]);

  const seated = await post(`/api/tables/${a}/seat`, { guestCount: 6 });
  expect(seated.status, await seated.clone().text()).toBe(200);
  const { partyId } = (await seated.json()) as { partyId: string };
  expect(await holders(a, b)).toEqual([partyId, partyId]);
  expect(await zoneRevisionOf(v, table!.zoneId)).toBe(readRevision);
  const beforeParty = await inTx(v, (tx) =>
    tx.select().from(parties).where(eq(parties.id, partyId)),
  );
  const beforeBills = await inTx(v, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.partyId, partyId)),
  );
  const beforeMerge = await mergeOf(v, a);

  const split = await post(`/api/tables/${a}/today/split-off`, {
    partIds: [b],
    zoneRevision: readRevision,
    expectedParties: [],
  });
  expect(split.status, await split.clone().text()).toBe(409);
  expect(await split.json()).toMatchObject({ error: { code: "party.out_of_date" } });
  expect(await holders(a, b)).toEqual([partyId, partyId]);
  expect(await inTx(v, (tx) => tx.select().from(parties).where(eq(parties.id, partyId)))).toEqual(
    beforeParty,
  );
  expect(
    await inTx(v, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.partyId, partyId)),
    ),
  ).toEqual(beforeBills);
  expect(await mergeOf(v, a)).toEqual(beforeMerge);
  expect(await zoneRevisionOf(v, table!.zoneId)).toBe(readRevision);
});

describe("seating with a party name", () => {
  it("returns the trimmed name and shows it on the floor", async () => {
    const { a } = await threeTables();
    const answer = await post(`/api/tables/${a}/seat`, { guestCount: 3, name: "  Ann  " });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const seated = await answer.json();
    expect(seated).toHaveProperty("name", "Ann");

    const floor = await app.request("/api/tables/state", { headers: { cookie } });
    expect(floor.status, await floor.clone().text()).toBe(200);
    const tables = (await floor.json()) as { id: string; party: unknown }[];
    expect(tables.find(({ id }) => id === a)?.party).toMatchObject({
      id: seated.partyId,
      guestCount: 3,
      name: "Ann",
      displayName: "Ann",
    });
  });

  it("refuses a name over 40 characters and leaves the table free", async () => {
    const { a } = await threeTables();
    expect(
      await refusal(post(`/api/tables/${a}/seat`, { guestCount: 3, name: "a".repeat(41) })),
    ).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "name" } } },
    });
    expect(await holders(a)).toEqual([null]);
    expect(await heldRows(a)).toBe(0);
  });
});

describe("seating at a table taken off today", () => {
  it("refuses the table the path names, and seats nobody", async () => {
    const { a } = await threeTables();
    await takeOff(a);

    expect(await refusal(post(`/api/tables/${a}/seat`, { guestCount: 2 }))).toEqual({
      status: 409,
      body: { error: { code: "table.taken_off", params: { tableId: a } } },
    });
    expect(await heldRows(a)).toBe(0);
  });

  it("refuses one of the other tables, and seats nobody", async () => {
    const { a, b } = await threeTables();
    await takeOff(b);

    expect(
      await refusal(post(`/api/tables/${a}/seat`, { guestCount: 2, withTableIds: [b] })),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.taken_off", params: { tableId: b } } },
    });
    expect(await heldRows(a)).toBe(0);
    expect(await heldRows(b)).toBe(0);
  });

  it("names the first taken-off table in the order sent", async () => {
    const { a, b, c } = await threeTables();
    // Sent larger id first, so the order sent and the order by id disagree.
    const [lo, hi] = [b, c].sort();
    await takeOff(lo!);
    await takeOff(hi!);

    expect(
      await refusal(post(`/api/tables/${a}/seat`, { guestCount: 2, withTableIds: [hi, lo] })),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.taken_off", params: { tableId: hi } } },
    });
  });
});

describe("seating at a merge", () => {
  it("seats a party at every table of a free merge", async () => {
    const { a, b, c } = await threeTables();
    await merge(a, b, "right");
    await merge(c, b, "left");

    const answer = await post(`/api/tables/${c}/seat`, { guestCount: 6 });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { partyId } = (await answer.json()) as { partyId: string };

    expect(await holders(a, b, c)).toEqual([partyId, partyId, partyId]);
    for (const member of [a, b, c]) expect(await heldRows(member)).toBe(1);
  });

  it("refuses to seat a merge one of whose tables needs clearing, and seats nobody", async () => {
    const { a, b } = await threeTables();
    await merge(a, b, "right");
    await needsClearing(b);

    expect(await refusal(post(`/api/tables/${a}/seat`, { guestCount: 2 }))).toEqual({
      status: 409,
      body: { error: { code: "table.needs_clearing", params: { tableId: b } } },
    });
    expect(await heldRows(a)).toBe(0);
    expect(await heldRows(b)).toBe(0);
  });
});

describe("seating at a merge, which table a refusal names", () => {
  it("names the first member by id when two need clearing", async () => {
    const { a, b, c } = await threeTables();
    // Merged larger id first, so the members' rows are written out of id order.
    const [lo, hi] = [a, c].sort();
    await merge(hi!, b, "right");
    await merge(lo!, b, "left");
    await needsClearing(lo!);
    await needsClearing(hi!);

    expect(await refusal(post(`/api/tables/${b}/seat`, { guestCount: 2 }))).toEqual({
      status: 409,
      body: { error: { code: "table.needs_clearing", params: { tableId: lo } } },
    });
  });
});

describe("seating one party at several tables", () => {
  it("seats at a fixed table and every member of a free merge named together", async () => {
    const { table } = await plannedZone(
      v,
      [
        { key: "f", place: { x: 0, y: 0 }, fixed: true },
        { key: "b", place: { x: 20, y: 0 } },
        { key: "c", place: { x: 40, y: 0 } },
      ],
      NOW,
    );
    const [f, b, c] = [table.f!, table.b!, table.c!];
    await merge(b, c, "right");

    const answer = await post(`/api/tables/${f}/seat`, { guestCount: 4, withTableIds: [b, c] });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { partyId } = (await answer.json()) as { partyId: string };

    expect(await holders(f, b, c)).toEqual([partyId, partyId, partyId]);
  });

  it("accepts another table of the path table's own merge", async () => {
    const { a, b } = await threeTables();
    await merge(a, b, "right");

    const answer = await post(`/api/tables/${a}/seat`, { guestCount: 2, withTableIds: [b] });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { partyId } = (await answer.json()) as { partyId: string };

    expect(await holders(a, b)).toEqual([partyId, partyId]);
    expect(await heldRows(b)).toBe(1);
  });

  it("accepts a table named twice", async () => {
    const { a: f1, b: f2 } = await threeTables(true);

    const answer = await post(`/api/tables/${f1}/seat`, { guestCount: 2, withTableIds: [f2, f2] });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { partyId } = (await answer.json()) as { partyId: string };

    expect(await holders(f1, f2)).toEqual([partyId, partyId]);
    expect(await heldRows(f2)).toBe(1);
  });

  it("seats one party at two tables in one request", async () => {
    const { a: f1, b: f2 } = await threeTables(true);

    const answer = await post(`/api/tables/${f1}/seat`, { guestCount: 2, withTableIds: [f2] });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { partyId } = (await answer.json()) as { partyId: string };

    expect(await holders(f1, f2)).toEqual([partyId, partyId]);
    expect(await mergeOf(v, f1)).toBeNull();
    expect(await mergeOf(v, f2)).toBeNull();
  });

  it("answers the party's revision after the other tables joined", async () => {
    const { a: f1, b: f2 } = await threeTables(true);
    const answer = await post(`/api/tables/${f1}/seat`, { guestCount: 2, withTableIds: [f2] });
    const { partyId, revision } = (await answer.json()) as { partyId: string; revision: number };

    const rename = await app.request(`/api/parties/${partyId}/name`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ name: "Ann", expectedPartyRevision: revision }),
    });
    expect(rename.status, await rename.clone().text()).toBe(200);
  });

  it("brings every table of another table's merge into the party", async () => {
    const { a, b, c } = await threeTables();
    await merge(b, c, "right");

    const answer = await post(`/api/tables/${a}/seat`, { guestCount: 2, withTableIds: [b] });
    expect(answer.status, await answer.clone().text()).toBe(200);
    const { partyId } = (await answer.json()) as { partyId: string };

    expect(await holders(a, b, c)).toEqual([partyId, partyId, partyId]);
  });

  it("seats nobody when one of the other tables cannot be joined", async () => {
    const { a: f1, b: f2 } = await threeTables(true);
    await needsClearing(f2);

    expect(
      await refusal(post(`/api/tables/${f1}/seat`, { guestCount: 2, withTableIds: [f2] })),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.needs_clearing", params: { tableId: f2 } } },
    });
    expect(await holders(f1)).toEqual([null]);
    expect(await heldRows(f1)).toBe(0);
  });

  it("refuses a malformed list of other tables", async () => {
    const { a: f1 } = await threeTables(true);
    const invalid = {
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "withTableIds" } } },
    };

    expect(await refusal(post(`/api/tables/${f1}/seat`, { withTableIds: "x" }))).toEqual(invalid);
    expect(await refusal(post(`/api/tables/${f1}/seat`, { withTableIds: [f1] }))).toEqual(invalid);
    expect(
      await refusal(post(`/api/tables/${f1}/seat`, { withTableIds: [f1.toUpperCase()] })),
    ).toEqual(invalid);
    expect(await refusal(post(`/api/tables/${f1}/seat`, { withTableIds: ["nope"] }))).toEqual({
      status: 404,
      body: { error: { code: "table.not_found", params: { tableId: "nope" } } },
    });
    expect(await heldRows(f1)).toBe(0);
  });
});

/** Stands in for a reset row a later read marked: pending, and ready to move. */
async function markReadyToMove(tableId: string): Promise<void> {
  await inTx(v, (tx) =>
    tx
      .update(floorResetTables)
      .set({ pending: true, readyToMove: true })
      .where(eq(floorResetTables.tableId, tableId)),
  );
}

describe("seating a table that needs moving", () => {
  it("refuses it with table.needs_moving, as the till shows it, and seats nobody", async () => {
    const { tableId } = await needingMoving(v, NOW);
    const state = await app.request("/api/tables/state", { headers: { cookie } });
    const tables = (await state.json()) as { id: string; today: { needsMoving: boolean } }[];
    expect(tables.find((t) => t.id === tableId)!.today.needsMoving).toBe(true);

    expect(await refusal(post(`/api/tables/${tableId}/seat`, { guestCount: 2 }))).toEqual({
      status: 409,
      body: { error: { code: "table.needs_moving", params: { tableId } } },
    });
    expect(await heldRows(tableId)).toBe(0);
  });

  it("refuses to seat a merge one of whose tables needs moving, and seats nobody", async () => {
    const { a, b } = await threeTables();
    await merge(a, b, "right");
    await markReadyToMove(b);

    expect(await refusal(post(`/api/tables/${a}/seat`, { guestCount: 2 }))).toEqual({
      status: 409,
      body: { error: { code: "table.needs_moving", params: { tableId: b } } },
    });
    expect(await heldRows(a)).toBe(0);
    expect(await heldRows(b)).toBe(0);
  });
});

describe("seating from the dashboard", () => {
  const dashboardSeat = (tableId: string, now: Date, name?: string) =>
    inTx(v, (tx) =>
      moduleCoreServices(v.cfg, REMOVALS, () => now).seatTable(tx, {
        tableId,
        guestCount: 2,
        operatorId: OPERATOR,
        name,
      }),
    );

  it("refuses a table taken off today with table.taken_off, and seats nobody", async () => {
    const { a } = await threeTables();
    await takeOff(a);

    await expect(dashboardSeat(a, NOW)).rejects.toMatchObject({
      code: "table.taken_off",
      params: { tableId: a },
    });
    expect(await heldRows(a)).toBe(0);
  });

  it("seats a free table", async () => {
    const { a } = await threeTables();

    await dashboardSeat(a, NOW);
    expect(await heldRows(a)).toBe(1);
  });

  it("gives the party the name it is seated under", async () => {
    const { a } = await threeTables();
    const { partyId } = await dashboardSeat(a, NOW, "Marta Ruiz");
    const [party] = await inTx(v, (tx) =>
      tx.select({ name: parties.name }).from(parties).where(eq(parties.id, partyId)),
    );
    expect(party).toEqual({ name: "Marta Ruiz" });
  });

  it("seats a table taken off on an earlier business day", async () => {
    const { a } = await threeTables();
    await takeOff(a);

    await dashboardSeat(a, new Date(NOW.getTime() + 24 * 60 * 60 * 1000));
    expect(await heldRows(a)).toBe(1);
  });
});

async function book(tableId: string, name = "Garcia", time = "13:45"): Promise<string> {
  const [row] = await inTx(v, (tx) =>
    tx
      .insert(bookings)
      .values({
        tableId,
        contactName: name,
        partySize: 4,
        notes: "Birthday cake",
        contactPhone: "000000000",
        bookingDate: "2026-10-10",
        bookingTime: time,
        createdBy: OPERATOR,
      })
      .returning({ id: bookings.id }),
  );
  return row!.id;
}

const readSeatBooking = (tableId: string) =>
  app.request(`/api/tables/${tableId}/seat-booking`, { headers: { cookie } });

it("names a booking on a live member once and checks the other selected table", async () => {
  const { a, b, c } = await threeTables();
  await merge(a, b, "right");
  const id = await book(a, "Garcia", "21:30");
  await book(c, "Jones", "20:00");
  const label = async (tableId: string) =>
    (await inTx(v, (tx) => tx.select().from(diningTables).where(eq(diningTables.id, tableId))))[0]!
      .label;
  const answer = await app.request(`/api/tables/${b}/seat-booking?withTableIds=${c}`, {
    headers: { cookie },
  });
  expect(await answer.json()).toEqual({
    booking: null,
    warnings: [
      { guestName: "Jones", time: "20:00", tableLabel: await label(c) },
      { guestName: "Garcia", time: "21:30", tableLabel: await label(a) },
    ],
  });
  expect(
    await inTx(v, (tx) =>
      tx.select({ tableId: bookings.tableId }).from(bookings).where(eq(bookings.id, id)),
    ),
  ).toEqual([{ tableId: a }]);
  expect(
    await (await app.request("/api/tables/state", { headers: { cookie } })).text(),
  ).not.toContain("Garcia");
});

it("withholds the whole selection when a second table is taken off or in another room", async () => {
  const { a, b } = await threeTables();
  const { c } = await threeTables();
  await book(a);
  await takeOff(b);
  for (const other of [b, c]) {
    const answer = await app.request(`/api/tables/${a}/seat-booking?withTableIds=${other}`, {
      headers: { cookie },
    });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toBeNull();
  }
});

it("returns only warnings for an occupied table even when an arrival is due", async () => {
  const { a } = await threeTables();
  await book(a);
  const [table] = await inTx(v, (tx) =>
    tx.select().from(diningTables).where(eq(diningTables.id, a)),
  );
  expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
  const answer = await app.request(`/api/tables/${a}/seat-booking?warningsOnly=1`, {
    headers: { cookie },
  });
  expect(await answer.json()).toEqual({
    booking: null,
    warnings: [{ guestName: "Garcia", time: "13:45", tableLabel: table!.label }],
  });
});

it("reads private booking details only on opening a free table's seating screen", async () => {
  const { a } = await threeTables();
  const id = await book(a);
  const answer = await readSeatBooking(a);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("Cache-Control")).toBe("no-store");
  expect(await answer.json()).toEqual({
    warnings: [],
    booking: {
      tableLabel: (
        await inTx(v, (tx) => tx.select().from(diningTables).where(eq(diningTables.id, a)))
      )[0]!.label,
      id,
      time: "13:45",
      name: "Garcia",
      partySize: 4,
      note: "Birthday cake",
    },
  });

  const floor = await inTx(v, (tx) =>
    listTablesWithState(tx, enabledFloorAnnotators(ALL_MODULES), NOW),
  );
  const table = floor.find((row) => row.id === a);
  expect(table?.nextReservation).toEqual({ time: "13:45" });
  expect(JSON.stringify(table)).not.toContain("Birthday cake");

  expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
  expect(await (await readSeatBooking(a)).json()).toBeNull();
  const [booking] = await inTx(v, (tx) => tx.select().from(bookings).where(eq(bookings.id, id)));
  expect(booking).toMatchObject({ status: "booked", tabId: null, tableId: a });
});

async function prepaidTable(time?: string) {
  const { a } = await threeTables();
  const bookingId = await book(a, "Mia", time);
  const issue = (amount: string) =>
    issueBookingPayment(
      { venue: { ...v, adminId: OPERATOR } },
      { bookingId, tableId: a, day: "2026-10-10" },
      { invoice: "ticket", amount },
    );
  return { a, bookingId, first: await issue("4.00"), second: await issue("6.00") };
}

it("offers the payment for a booking after midnight in the same business day", async () => {
  const { a, bookingId } = await prepaidTable("02:45");
  const early = mountedApi(undefined, new Date("2026-10-10T00:30:00Z"));
  const answer = await early.request(`/api/tables/${a}/seat-booking`, { headers: { cookie } });
  const { booking } = await answer.json();
  expect(booking.id).toBe(bookingId);
  expect(booking.paid).toBe("10.00");
});

it("keeps the next business day's payment off Seat even within the half-hour window", async () => {
  const { a, bookingId } = await prepaidTable("05:00");
  const early = mountedApi(undefined, new Date("2026-10-10T02:45:00Z"));
  const answer = await early.request(`/api/tables/${a}/seat-booking`, { headers: { cookie } });
  const { booking } = await answer.json();
  expect(booking.id).toBe(bookingId);
  expect(booking).not.toHaveProperty("paid");
});

it("offers late arrivals until the day changes and seats an unassigned guest after midnight", async () => {
  const { a, bookingId } = await prepaidTable("22:30");
  const { b, c } = await threeTables();
  const late = await book(b, "Rae", "21:00");
  await v.db.update(bookings).set({ tableId: null }).where(eq(bookings.id, late));
  const read = async (api: Hono) => {
    const response = await api.request(`/api/tables/${c}/seat-booking?choices=1`, {
      headers: { cookie },
    });
    return (await response.json())?.choices as { id: string }[];
  };
  const early = mountedApi(undefined, new Date("2026-10-11T02:59:00Z"));
  const choices = await read(early);
  expect(choices).toBeDefined();
  expect(choices.filter((row) => [late, bookingId].includes(row.id))).toMatchObject([
    { id: late, name: "Rae", time: "21:00", tableId: null, phone: "000000000" },
    { id: bookingId, name: "Mia", time: "22:30", tableId: a, partySize: 4, paid: "10.00" },
  ]);
  const seat = (api: Hono) =>
    api.request(`/api/tables/${c}/seat`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ bookingId: late, fromTableId: null }),
    });
  const next = mountedApi(undefined, new Date("2026-10-11T03:00:00Z"));
  expect((await read(next)).some((row) => row.id === late)).toBe(false);
  expect((await seat(next)).status).toBe(409);
  expect((await seat(early)).status).toBe(200);
  expect((await read(early)).some((row) => row.id === late)).toBe(false);
});

it("moves the chosen booking and its payments only from the table staff saw", async () => {
  const { a, bookingId } = await prepaidTable();
  const { b, c } = await threeTables();
  const seat = (fromTableId: string | null) =>
    post(`/api/tables/${b}/seat`, { bookingId, fromTableId });
  for (const stale of [null, c]) {
    expect(await refusal(seat(stale))).toMatchObject({
      body: { error: { code: "booking.invalid_transition" } },
    });
    expect(await heldRows(b)).toBe(0);
  }
  const answer = await seat(a);
  expect(answer.status, await answer.clone().text()).toBe(200);
  const { tabId } = await answer.json();
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "seated",
    tableId: b,
    tabId,
  });
  expect(
    await v.db
      .select({ applied: billPayments.applied })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, tabId))
      .orderBy(billPayments.applied),
  ).toEqual([{ applied: 400 }, { applied: 600 }]);
  expect(await heldRows(a)).toBe(0);
});

it("seats a booking with both payments on its open bill exactly once", async () => {
  const { a, bookingId, first, second } = await prepaidTable();
  expect(await (await readSeatBooking(a)).json()).toMatchObject({
    booking: { id: bookingId, paid: "10.00" },
  });
  const seat = () => post(`/api/tables/${a}/seat`, { bookingId });
  const answer = await seat();
  expect(answer.status, await answer.clone().text()).toBe(200);
  const { tabId } = (await answer.json()) as { tabId: string };
  expect(await refusal(seat())).toMatchObject({
    body: { error: { code: "booking.invalid_transition" } },
  });
  const rows = await v.db
    .select({
      sale: billAdvances.advanceSaleId,
      amount: billPayments.applied,
      by: billPayments.requestedBy,
      at: billPayments.receivedAt,
      device: billPayments.deviceId,
    })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .where(eq(billPayments.workingOrderId, tabId))
    .orderBy(billPayments.applied);
  const actor = { by: operatorId, at: NOW.toISOString(), device: expect.any(String) };
  expect(rows).toEqual([
    { ...actor, sale: first, amount: 400 },
    { ...actor, sale: second, amount: 600 },
  ]);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "seated",
    tabId,
  });
});

it("rolls back prepaid seating while the clock waits but allows an unpaid arrival", async () => {
  const { a, bookingId } = await prepaidTable();
  const { b } = await threeTables();
  const unpaid = await book(b, "Leo");
  using gate = vi
    .spyOn(v.backend, "refuseUntilRecordable")
    .mockRejectedValue(new AppError("clock.unconfirmed", {}));
  const answer = await post(`/api/tables/${a}/seat`, { bookingId });
  expect(answer.status).toBe(409);
  expect(await holders(a)).toEqual([null]);
  expect(await answer.json()).toMatchObject({ error: { code: "clock.unconfirmed" } });
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "booked",
    tabId: null,
  });
  expect((await post(`/api/tables/${b}/seat`, { bookingId: unpaid })).status).toBe(200);
  expect(gate).toHaveBeenCalledTimes(1);
});

it("credits the booking when a manager seats it from Dashboard", async () => {
  const { bookingId } = await prepaidTable();
  const { manager, token } = await inTx(v, async (tx) => {
    const [manager] = await seedPersons(tx, {
      displayName: "Manager",
      role: "manager",
      pinHash: fixturePinHash("5555"),
    });
    const { token } = await startManagementSession(tx, {
      method: "password",
      personId: manager!.id,
    });
    return { manager: manager!.id, token };
  });
  const dashboard = new Hono();
  BOOKINGS_ROUTES.mount(
    dashboard,
    {
      db: v.db,
      cfg: {},
      core: {
        ...moduleCoreServices(v.cfg, REMOVALS, () => NOW),
        bookingAdvances: bookingAdvanceServices(v.cfg, { ...v, admission: testTradingAdmission() }),
      },
    },
    () => {},
  );
  const response = await dashboard.request(`/management-api/bookings/${bookingId}/seat`, {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const { tabId } = (await response.json()) as { tabId: string };
  const payments = await v.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, tabId))
    .orderBy(billPayments.applied);
  const actor = { requestedBy: manager, source: "dashboard", deviceId: null };
  expect(payments).toMatchObject([
    { ...actor, applied: 400 },
    { ...actor, applied: 600 },
  ]);
  const change = (action: string) =>
    dashboard.request(`/management-api/bookings/${bookingId}/${action}`, {
      method: "POST",
      headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
      body: JSON.stringify({ payments: [] }),
    });
  const cancel = await change("cancel");
  expect(await cancel.json()).toMatchObject({ error: { code: "booking.invalid_transition" } });
  expect(cancel.status).toBe(409);
  expect((await change("complete")).status).toBe(204);
});

it("uses the booking's saved party data and links its newly opened bill", async () => {
  const { a } = await threeTables();
  const savedName = "A".repeat(39);
  const bookingId = await book(a, `${savedName}🎂 Longer name`);
  const answer = await post(`/api/tables/${a}/seat`, { bookingId, guestCount: 2, name: "Walk-in" });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const seated = (await answer.json()) as { partyId: string; tabId: string };
  expect(seated).toMatchObject({ name: savedName, guestCount: 4 });
  const [party] = await inTx(v, (tx) =>
    tx.select().from(parties).where(eq(parties.id, seated.partyId)),
  );
  expect(party).toMatchObject({ name: savedName, guestCount: 4 });
  const [booking] = await inTx(v, (tx) =>
    tx.select().from(bookings).where(eq(bookings.id, bookingId)),
  );
  expect(booking).toMatchObject({ status: "seated", tabId: seated.tabId, tableId: a });
});

it.each(["table", "day"] as const)(
  "refuses a booking whose %s changed without revealing the guest name or opening a party",
  async (changed) => {
    const { a, b } = await threeTables();
    const bookingId = await book(a);
    const patch = changed === "table" ? { tableId: b } : { bookingDate: "2026-10-11" };
    await inTx(v, (tx) => tx.update(bookings).set(patch).where(eq(bookings.id, bookingId)));
    const answer = await post(`/api/tables/${a}/seat`, { bookingId });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({
      error: { code: "booking.invalid_transition", params: { bookingId } },
    });
    expect(await heldRows(a)).toBe(0);
  },
);

it("keeps a booking private without a session or when its table is off the plan", async () => {
  const { a } = await threeTables();
  await book(a);
  const path = `/api/tables/${a}/seat-booking`;
  expect((await app.request(path)).status).toBe(401);
  await inTx(v, (tx) =>
    tx.update(diningTables).set({ takenOff: true }).where(eq(diningTables.id, a)),
  );
  expect(await (await readSeatBooking(a)).json()).toBeNull();
});

it("leaves a booking and table untouched when Bookings is switched off", async () => {
  const { a } = await threeTables();
  const bookingId = await book(a);
  const disabled = mountedApi([]);
  const headers = { cookie, "content-type": "application/json" };
  const read = await disabled.request(`/api/tables/${a}/seat-booking`, { headers });
  expect(read.status).toBe(200);
  expect(await read.json()).toBeNull();
  const answer = await disabled.request(`/api/tables/${a}/seat`, {
    method: "POST",
    headers,
    body: JSON.stringify({ bookingId }),
  });
  expect(answer.status).toBe(409);
  expect(await heldRows(a)).toBe(0);
});

async function cookieForZone(zoneId: string) {
  const limited = await inTx(v, async (tx) => {
    const { deviceId, profileId } = await seedDevice(tx, { capabilities: ["take-orders"] });
    const [zone] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, zoneId));
    await setProfileServiceAccess(tx, profileId, {
      departmentId: zone!.departmentId,
      allowedZoneIds: [zoneId],
      startingZoneId: zoneId,
    });
    return loginWithPin(tx, { deviceId, personId: operatorId, pin: "5555" });
  });
  return sessionCookieForTest(v.db, limited.token);
}

it("limits booking choices and seating from another table to the device's zones", async () => {
  const { zoneId, a, b, c } = await threeTables();
  const { a: outside } = await threeTables();
  const near = await book(b, "Rae", "12:00");
  const far = await book(outside, "Ellis", "13:00");
  const free = await book(c, "Mia", "14:00");
  await v.db.update(bookings).set({ tableId: null }).where(eq(bookings.id, free));
  const headers = { cookie: await cookieForZone(zoneId), "content-type": "application/json" };
  const read = await app.request(`/api/tables/${a}/seat-booking?choices=1`, { headers });
  expect.soft(await read.json()).toMatchObject({ choices: [{ id: near }, { id: free }] });
  const result = await app.request(`/api/tables/${a}/seat`, {
    method: "POST",
    headers,
    body: JSON.stringify({ bookingId: far, fromTableId: outside }),
  });
  expect(await result.json()).toMatchObject({ error: { code: "service_zone.not_allowed" } });
  expect(await heldRows(a)).toBe(0);
});

it("opens a due booking on an occupied table and moves only that booking after approval", async () => {
  const { zoneId, a, b, c } = await threeTables();
  const { a: outside } = await threeTables();
  const id = await book(a);
  await book(b, "Miller", "18:30");
  await book(c, "Morgan", "13:47");
  await needsClearing(c);
  await book(outside, "Ellis", "19:00");
  const seated = await post(`/api/tables/${a}/seat`, { guestCount: 2 });
  expect(seated.status).toBe(200);
  const [approver] = await inTx(v, (tx) =>
    seedPersons(tx, {
      displayName: "Booking manager",
      pinHash: fixturePinHash("6666"),
      role: "manager",
    }),
  );
  const scopedCookie = await cookieForZone(zoneId);
  const path = `/api/tables/${a}/move-booking`;
  const read = await app.request(`${path}?time=13:45`, { headers: { cookie: scopedCookie } });
  expect(read.status).toBe(200);
  expect(read.headers.get("Cache-Control")).toBe("no-store");
  expect(await read.json()).toEqual({
    booking: { id, time: "13:45", name: "Garcia", partySize: 4 },
    destinationBookings: [{ tableId: b, time: "18:30", name: "Miller", partySize: 4 }],
    authorizers: expect.arrayContaining([expect.objectContaining({ personId: approver!.id })]),
  });
  const checked = await app.request(`${path}?time=13:45&targetId=${b}`, { headers: { cookie } });
  expect(checked.status).toBe(200);
  expect(await checked.json()).toEqual({
    booking: { id, time: "13:45", name: "Garcia", partySize: 4 },
    authorizers: expect.arrayContaining([expect.objectContaining({ personId: approver!.id })]),
  });
  const floor = await app.request("/api/tables/state", { headers: { cookie } });
  const tables = await floor.json();
  expect(tables).toContainEqual(
    expect.objectContaining({ id: a, nextReservation: { time: "13:45", due: true } }),
  );
  const visible = JSON.stringify(tables, (_, value: unknown) =>
    typeof value === "string" && isUuid(value) ? undefined : value,
  );
  expect(visible).not.toMatch(/Garcia|Miller|Morgan|Birthday cake|000000000/);

  const body = { bookingId: id, time: "13:45", targetId: b };
  expect(await refusal(post(path, body))).toMatchObject({
    status: 403,
    body: { error: { code: "authorization.not_permitted" } },
  });
  expect(
    (await post(path, { ...body, override: { personId: approver!.id, pin: "6666" } })).status,
  ).toBe(204);
  const [booking] = await inTx(v, (tx) => tx.select().from(bookings).where(eq(bookings.id, id)));
  expect(booking).toMatchObject({
    tableId: b,
    status: "booked",
    tabId: null,
    contactName: "Garcia",
  });
  expect(await heldRows(a)).toBe(1);
  expect(await heldRows(b)).toBe(0);
});

it("moves a later booking on a free joined table outside its group", async () => {
  const { a, b, c } = await threeTables();
  await merge(a, b, "right");
  const bookingId = await book(b, "Garcia", "18:30");
  await book(a, "Miller", "20:00");
  await book(c, "Ellis", "18:15");
  await book(c, "Jordan", "19:00");
  const [approver] = await inTx(v, (tx) =>
    seedPersons(tx, {
      displayName: "Booking move approver",
      pinHash: fixturePinHash("6666"),
      role: "manager",
    }),
  );
  const path = `/api/tables/${b}/move-booking`;
  const query = "time=18:30&takeOff=true";
  const get = (search: string) => app.request(`${path}?${search}`, { headers: { cookie } });
  expect((await get(query)).status).toBe(400);
  const exact = `${query}&bookingId=${bookingId}`;
  const answer = await (await get(exact)).json();
  expect(answer.booking).toEqual({ id: bookingId, time: "18:30", name: "Garcia", partySize: 4 });
  expect(answer.destinationBookings).toContainEqual({
    tableId: c,
    time: "18:15",
    name: "Ellis",
    partySize: 4,
  });
  expect(answer.destinationBookings).not.toContainEqual(expect.objectContaining({ tableId: a }));
  expect((await get(`${exact}&targetId=${a}`)).status).toBe(400);
  const body = {
    bookingId,
    time: "18:30",
    takeOff: true,
    override: { personId: approver!.id, pin: "6666" },
  };
  expect((await post(path, { ...body, targetId: a })).status).toBe(400);
  expect((await post(path, { ...body, targetId: c })).status).toBe(204);
  const [booking] = await inTx(v, (tx) =>
    tx.select().from(bookings).where(eq(bookings.id, bookingId)),
  );
  expect(booking).toMatchObject({ tableId: c, status: "booked" });
});

it("refuses a destination with a booking at the same time when staff choose it", async () => {
  const { a, b } = await threeTables();
  await book(a);
  await book(b, "Miller");
  expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
  const selected = await app.request(`/api/tables/${a}/move-booking?time=13:45&targetId=${b}`, {
    headers: { cookie },
  });
  expect(selected.status).toBe(409);
  expect(await selected.json()).toEqual({
    error: { code: "table.booked", params: { tableId: b, date: "2026-10-10", time: "13:45" } },
  });
});

it("refuses an approved move after the source table is freed", async () => {
  const { a, b } = await threeTables();
  const bookingId = await book(a);
  expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
  const [approver] = await inTx(v, (tx) =>
    seedPersons(tx, {
      displayName: "Manager for the freed table",
      pinHash: fixturePinHash("7777"),
      role: "manager",
    }),
  );
  await inTx(v, (tx) =>
    tx.update(partyTables).set({ leftAt: NOW.toISOString() }).where(eq(partyTables.tableId, a)),
  );
  expect(
    await refusal(
      post(`/api/tables/${a}/move-booking`, {
        bookingId,
        time: "13:45",
        targetId: b,
        override: { personId: approver!.id, pin: "7777" },
      }),
    ),
  ).toEqual({
    status: 409,
    body: { error: { code: "booking.invalid_transition", params: { bookingId } } },
  });
  const [booking] = await inTx(v, (tx) =>
    tx.select({ tableId: bookings.tableId }).from(bookings).where(eq(bookings.id, bookingId)),
  );
  expect(booking?.tableId).toBe(a);
});

it.each(["occupied", "taken off", "uncleared"] as const)(
  "refuses a booking move when the destination is %s",
  async (condition) => {
    const { a, b } = await threeTables();
    expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
    const bookingId = await book(a);
    const [approver] = await inTx(v, (tx) =>
      seedPersons(tx, {
        displayName: `Manager for ${condition}`,
        pinHash: fixturePinHash("7777"),
        role: "manager",
      }),
    );
    if (condition === "occupied")
      expect((await post(`/api/tables/${b}/seat`, { guestCount: 2 })).status).toBe(200);
    if (condition === "taken off") await takeOff(b);
    if (condition === "uncleared") await needsClearing(b);
    const code = {
      occupied: "tab.already_open",
      "taken off": "table.taken_off",
      uncleared: "table.needs_clearing",
    }[condition];
    const path = `/api/tables/${a}/move-booking`;
    const selected = await app.request(`${path}?time=13:45&targetId=${b}`, { headers: { cookie } });
    expect(selected.status).toBe(409);
    expect(await selected.json()).toMatchObject({ error: { code } });
    const answer = await post(path, {
      bookingId,
      time: "13:45",
      targetId: b,
      override: { personId: approver!.id, pin: "7777" },
    });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toMatchObject({ error: { code } });
    const [booking] = await inTx(v, (tx) =>
      tx.select().from(bookings).where(eq(bookings.id, bookingId)),
    );
    expect(booking?.tableId).toBe(a);
  },
);
