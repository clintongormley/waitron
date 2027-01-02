import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { readWaitingBookingPayments } from "./booking-advance-waiting.js";
import { bookingRoom, bookingRoomFor } from "./booking-room.js";
import {
  bookingSlot,
  keptFor,
  paintDay,
  seedBooking,
} from "@waitron/bookings/testing/booking-slot.js";
import { issueBookingPayment } from "./testing/booked-party.js";
import { AppError, isUuid } from "@waitron/shared";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { Hono } from "hono";
import { bookingAdvanceServices } from "./booking-advance.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  BOOKINGS_CUSTOMERS,
  BOOKINGS_PAYMENTS,
  BOOKINGS_ROUTES,
  bookings,
  bookingTables,
  settleBookingDays,
} from "@waitron/bookings";
import { and, eq, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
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
  menus,
  menuPeriods,
  parties,
  partyTables,
  sales,
  tableTypes,
  workingOrders,
} from "@waitron/db";
import {
  setProfileServiceAccess,
  replaceMenuWeek,
  readBusinessDayScheduleRevision,
} from "@waitron/venue-service";
import { startManagementSession, loginWithPin, registerModulePermissions } from "@waitron/identity";
import {
  ALL_MODULES,
  ALL_MODULE_PERMISSIONS,
  enabledFloorAnnotators,
  enabledTableRemovals,
} from "./modules.js";
import { mountTillApi } from "./till-api.js";
import { memberTables, moduleCoreServices, partyRevision } from "./parties.js";
import { OPERATOR, inTx, setupPartyVenue, type PartyVenue } from "./testing/party-venue.js";
import {
  expectRevision,
  mergeOf,
  needingMoving,
  plannedZone,
  setsDepartment,
  withFloorRevision,
  zoneRevisionOf,
} from "./testing/floor-today-venue.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import {
  joinTables,
  combineParties,
  oneBill,
  observedTableActionBody,
  partyBillEditsForTest,
} from "./testing/table-action-fixture.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { finishTable } from "./testing/party-close-fixture.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { readLayout, saveLayout } from "./floor-plan.js";
import { listTablesWithState, type TableState } from "./working-order-table-state.js";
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

function mountedApi(floorAnnotators = enabledFloorAnnotators(ALL_MODULES), instant = NOW): Hono {
  // Fixed so a run across the venue's 05:00 day change keeps the room it read:
  // docs/developers/testing-guide.md#a-floor-test-pins-the-till-apis-clock-away-from-the-day-change
  const clock: TrustedClock = { ...v.clock, now: () => ({ ...v.clock.now(), instant }) };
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
        tableIds: [tableId],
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
  return inTx(v, async (tx) =>
    seedBooking(tx, {
      tableId,
      contactName: name,
      partySize: 4,
      notes: "Birthday cake",
      contactPhone: "000000000",
      ...(await bookingSlot(tx, "2026-10-10", time, bookingRoom)),
      createdBy: OPERATOR,
    }),
  );
}

function assignedTables(bookingId: string) {
  return inTx(v, (tx) =>
    tx
      .select({ tableId: bookingTables.tableId })
      .from(bookingTables)
      .where(eq(bookingTables.bookingId, bookingId))
      .orderBy(bookingTables.position),
  );
}

const readSeatBooking = (tableId: string) =>
  app.request(`/api/tables/${tableId}/seat-booking`, { headers: { cookie } });

it("moves both reservation markers from the second table and keeps the staff choice", async () => {
  const { a, b, c, bookingId } = await bookPair();
  const [approver] = await inTx(v, async (tx) => {
    await tx.update(bookings).set({ chosenBy: "waitron" }).where(eq(bookings.id, bookingId));
    return seedPersons(tx, {
      displayName: "Pair manager",
      pinHash: fixturePinHash("6666"),
      role: "manager",
    });
  });
  const markers = async () => {
    const floor = (await (
      await app.request("/api/tables/state", { headers: { cookie } })
    ).json()) as TableState[];
    return [a, b, c].map((id) => floor.find((row) => row.id === id)!.nextReservation);
  };
  expect((await post(`/api/tables/${b}/seat`, { guestCount: 2 })).status).toBe(200);
  const marker = { time: "13:45", late: true };
  expect(await markers()).toEqual([marker, { ...marker, due: true }, null]);
  const answer = await post(`/api/tables/${b}/move-booking`, {
    bookingId,
    time: "13:45",
    targetId: c,
    override: { personId: approver!.id, pin: "6666" },
  });
  expect(answer.status, await answer.clone().text()).toBe(204);
  expect(await markers()).toEqual([null, null, marker]);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: c }]);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    chosenBy: "person",
  });
});

function addSecondTable(bookingId: string, tableId: string) {
  return inTx(v, (tx) => tx.insert(bookingTables).values({ bookingId, tableId, position: 1 }));
}

async function bookPair() {
  const { a, b, c } = await threeTables(true);
  const bookingId = await book(a, "Taylor");
  await addSecondTable(bookingId, b);
  return { a, b, c, bookingId };
}

it("warns about a later guest at a table joined to the other booked table", async () => {
  const { a, b, c } = await threeTables();
  await merge(b, c, "right");
  await addSecondTable(await book(a), b);
  await book(c, "Jones", "20:00");
  const answer = await app.request(`/api/tables/${a}/seat-booking`, { headers: { cookie } });
  expect(await answer.json()).toMatchObject({ warnings: [{ guestName: "Jones" }] });
});

it("offers the nearest booking and warns of the later guest still expected at the table", async () => {
  const { a } = await threeTables();
  await book(a, "Over", "12:00");
  await book(a, "Late", "13:15");
  const bookingId = await book(a, "Taylor", "13:45");
  expect(await (await readSeatBooking(a)).json()).toMatchObject({
    booking: { id: bookingId },
    warnings: [{ guestName: "Late", time: "13:15" }],
  });
  const only = await app.request(`/api/tables/${a}/seat-booking?warningsOnly=1`, {
    headers: { cookie },
  });
  expect(await only.json()).toMatchObject({
    warnings: [
      { guestName: "Late", time: "13:15" },
      { guestName: "Taylor", time: "13:45" },
    ],
  });
});

it("names both tables on arrival and warns about a later guest on the other one", async () => {
  const { a, b, bookingId } = await bookPair();
  await book(b, "Jones", "20:00");
  const label = async (id: string) =>
    (await v.db.select().from(diningTables).where(eq(diningTables.id, id)).get())!.label;
  const tableLabels = [await label(a), await label(b)];
  for (const suffix of ["", "?withTableIds=" + b]) {
    const answer = await app.request(`/api/tables/${a}/seat-booking${suffix}`, {
      headers: { cookie },
    });
    expect(await answer.json()).toMatchObject({
      booking: { id: bookingId, tableLabels },
      warnings: [{ guestName: "Jones", time: "20:00", tableLabel: tableLabels[1] }],
    });
  }
});

it("offers the booking when its tables are dragged together and warns once per other booking", async () => {
  const { a, b, bookingId } = await bookPair();
  await addSecondTable(await book(a, "Jones", "20:00"), b);
  const first = await v.db.select().from(diningTables).where(eq(diningTables.id, a)).get();
  const second = await v.db.select().from(diningTables).where(eq(diningTables.id, b)).get();
  const answer = await app.request(`/api/tables/${b}/seat-booking?withTableIds=${a}`, {
    headers: { cookie },
  });
  expect(await answer.json()).toMatchObject({
    booking: { id: bookingId },
    warnings: [
      {
        guestName: "Jones",
        time: "20:00",
        tableLabel: first!.label,
        tableLabels: [first!.label, second!.label],
      },
    ],
  });
});

it("moves a booking from its occupied second table onto its own free first table", async () => {
  const { a, b, bookingId } = await bookPair();
  expect((await post(`/api/tables/${b}/seat`, { guestCount: 2 })).status).toBe(200);
  const route = `/api/tables/${b}/move-booking`;
  const details = await app.request(`${route}?time=13:45`, { headers: { cookie } });
  const destinations = await details.json();
  expect(destinations.movingTableIds).toEqual([a]);
  expect(destinations.destinationBookings).not.toContainEqual(
    expect.objectContaining({ tableId: a }),
  );
  const check = await app.request(`${route}?time=13:45&targetId=${a}`, { headers: { cookie } });
  expect(check.status).toBe(200);
  const [approver] = await inTx(v, (tx) =>
    seedPersons(tx, {
      displayName: "Move manager",
      pinHash: fixturePinHash("6666"),
      role: "manager",
    }),
  );
  const answer = await post(route, {
    bookingId,
    time: "13:45",
    targetId: a,
    override: { personId: approver!.id, pin: "6666" },
  });
  expect(answer.status, await answer.clone().text()).toBe(204);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
});

it("offers the same booking at both tables and seats one party from the second", async () => {
  const { a, b, bookingId } = await bookPair();
  for (const id of [a, b]) {
    expect(await (await readSeatBooking(id)).json()).toMatchObject({ booking: { id: bookingId } });
  }
  const answer = await post(`/api/tables/${b}/seat`, { bookingId });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const { partyId, tabId, revision } = await answer.json();
  expect(await inTx(v, (tx) => memberTables(tx, partyId))).toEqual([a, b]);
  expect(await holders(a, b)).toEqual([partyId, partyId]);
  expect(
    await v.db
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.partyId, partyId)),
  ).toEqual([{ id: tabId }]);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }, { tableId: b }]);
  await inTx(v, (tx) => finishTable(tx, { partyId, expectedPartyRevision: revision, operatorId }));
  expect(await holders(a, b)).toEqual([null, null]);
});

async function finishAtTill(partyId: string) {
  const body = await inTx(v, async (tx) => ({
    expectedPartyRevision: await partyRevision(tx, partyId),
    expectedEdits: await partyBillEditsForTest(tx, [partyId]),
  }));
  const response = await post(`/api/parties/${partyId}/finish`, body);
  expect(response.status, await response.clone().text()).toBe(200);
}

async function expectCompleted(bookingId: string) {
  expect(await assignedTables(bookingId)).toEqual([]);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "completed",
  });
}

it("releases the table split off on the floor plan", async () => {
  const { a, b } = await threeTables();
  await merge(a, b, "right");
  const bookingId = await book(a, "Robin");
  await addSecondTable(bookingId, b);
  const { partyId, revision } = await (await post(`/api/tables/${a}/seat`, { bookingId })).json();
  expect(await assignedTables(bookingId)).toHaveLength(2);
  const split = await post(`/api/tables/${a}/today/split-off`, {
    partIds: [b],
    expectedParties: [{ id: partyId, revision }],
  });
  expect(split.status, await split.clone().text()).toBe(200);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
});

async function seatBooked(tableId: string, name: string) {
  const bookingId = await book(tableId, name);
  const answer = await post(`/api/tables/${tableId}/seat`, { bookingId });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const { partyId, tabId } = (await answer.json()) as { partyId: string; tabId: string };
  return { bookingId, partyId, tabId };
}

async function moveBillTo(tabId: string, partyId: string, tableId: string): Promise<string> {
  const route = `/api/bills/${tabId}/move`;
  const answer = await post(
    route,
    await observedMoveBillBody(v.db, route, {
      partyId,
      expectedPartyRevision: await inTx(v, (tx) => partyRevision(tx, partyId)),
      otherPartyId: (await holders(tableId))[0],
      to: { tableId },
    }),
  );
  expect(answer.status, await answer.clone().text()).toBe(200);
  return (await holders(tableId))[0]!;
}

async function movePartyTo(partyId: string, tableId: string): Promise<void> {
  const route = `/api/parties/${partyId}/move`;
  const answer = await post(
    route,
    await observedTableActionBody(v.db, route, {
      expectedPartyRevision: await inTx(v, (tx) => partyRevision(tx, partyId)),
      otherPartyId: null,
      toTableId: tableId,
    }),
  );
  expect(answer.status, await answer.clone().text()).toBe(200);
}

async function bookingInUse(bookingId: string, ...tableIds: string[]) {
  const { departmentId } = (await v.db
    .select()
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .get())!;
  const { inUse } = await inTx(v, (tx) =>
    bookingRoomFor(() => NOW, BOOKINGS_CUSTOMERS).read(tx, {
      departmentId,
      now: NOW,
      arrivals: new Map(),
    }),
  );
  return tableIds.map((id) => inUse.find((p) => p.tableIds.includes(id))?.bookingId);
}

async function expectSeatedAt(bookingId: string, tabId: string, tableId: string) {
  expect(await assignedTables(bookingId)).toEqual([{ tableId }]);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "seated",
    tabId,
  });
}

it("stays at the party's own table when its bill moves to another, until the party finishes", async () => {
  const { a, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Robin");
  const destination = await moveBillTo(tabId, partyId, c);
  await expectSeatedAt(bookingId, tabId, a);
  expect(await bookingInUse(bookingId, a, c)).toEqual([bookingId, null]);

  await finishAtTill(destination);
  await expectSeatedAt(bookingId, tabId, a);
  await finishAtTill(partyId);
  await expectCompleted(bookingId);
});

it("completes when the party's own table finishes, though its moved bill is still open", async () => {
  const { a, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Olga");
  const destination = await moveBillTo(tabId, partyId, c);
  await finishAtTill(partyId);
  await expectCompleted(bookingId);
  expect(await holders(a, c)).toEqual([null, destination]);
  expect(await bookingInUse(bookingId, a, c)).toEqual([undefined, null]);

  await finishAtTill(destination);
  expect(await holders(c)).toEqual([null]);
  await expectCompleted(bookingId);
});

it("follows the party to a new table after its bill has moved away", async () => {
  const { a, b, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Joan");
  await moveBillTo(tabId, partyId, c);
  await movePartyTo(partyId, b);
  await expectSeatedAt(bookingId, tabId, b);
  expect(await bookingInUse(bookingId, b, c)).toEqual([bookingId, null]);
});

it("previews a seated booking at the table its guests moved to, though their bill is elsewhere", async () => {
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(NOW);
  const { a, b, c } = await threeTables(true);
  const { partyId, tabId } = await seatBooked(a, "Rosa");
  await moveBillTo(tabId, partyId, c);
  await movePartyTo(partyId, b);
  const { dashboard, token } = await bookingDashboard("moved guests");
  const ask = async (path: string, tableId: string, more = {}) => {
    const answer = await dashboard.request(`/management-api/bookings${path}`, {
      method: "POST",
      headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        bookingDate: "2026-10-10",
        bookingTime: "14:15",
        partySize: 2,
        tables: [tableId],
        ...more,
      }),
    });
    expect(answer.ok, await answer.clone().text()).toBe(true);
    return answer.json();
  };
  const problem = async (tableId: string) =>
    ((await ask("/preview", tableId)) as { problem: unknown }).problem;
  expect(await problem(a)).toBeNull();
  expect(await problem(b)).toMatchObject({ kind: "taken", guestName: "Rosa" });
  expect(await problem(c)).toMatchObject({ kind: "taken", guestName: null });
  const { id } = (await ask("", a, { contactName: "Next" })) as { id: string };
  expect(await assignedTables(id)).toEqual([{ tableId: a }]);
});

it("stays at the party's own table when its bill moves twice", async () => {
  const { a, b, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Ines");
  const second = await moveBillTo(tabId, partyId, b);
  const third = await moveBillTo(tabId, second, c);
  await expectSeatedAt(bookingId, tabId, a);
  expect(await bookingInUse(bookingId, a, b, c)).toEqual([bookingId, null, null]);

  await finishAtTill(second);
  await finishAtTill(third);
  await expectSeatedAt(bookingId, tabId, a);
  await finishAtTill(partyId);
  await expectCompleted(bookingId);
});

it("follows the party into the one it joins after its bill has moved away", async () => {
  const { a, b, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Nuria");
  const destination = await moveBillTo(tabId, partyId, c);
  const { partyId: joined } = await (await post(`/api/tables/${b}/seat`, { guestCount: 2 })).json();
  await inTx(v, (tx) =>
    combineParties(tx, v.cfg, { from: partyId, into: joined, tables: "leave", operatorId }),
  );
  await expectSeatedAt(bookingId, tabId, b);
  expect(await bookingInUse(bookingId, b, c)).toEqual([bookingId, null]);
  await finishAtTill(destination);
  await expectSeatedAt(bookingId, tabId, b);
  await finishAtTill(joined);
  await expectCompleted(bookingId);
});

it("follows its bill once the party has finished with a booking payment still waiting", async () => {
  const { a, b, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Pau");
  await issueBookingPayment(
    { venue: { ...v, adminId: OPERATOR } },
    { bookingId, tableId: a, day: "2026-10-10" },
    { invoice: "ticket", amount: "10.00" },
  );
  const destination = await moveBillTo(tabId, partyId, c);
  await expectSeatedAt(bookingId, tabId, a);
  await finishAtTill(partyId);
  await expectSeatedAt(bookingId, tabId, c);
  expect(await bookingInUse(bookingId, c)).toEqual([bookingId]);
  await movePartyTo(destination, b);
  await expectSeatedAt(bookingId, tabId, b);
});

async function splitBooked() {
  const { a, b, bookingId } = await bookPair();
  const { partyId, tabId } = await (await post(`/api/tables/${a}/seat`, { bookingId })).json();
  const route = `/api/parties/${partyId}/split-table`;
  const answer = await post(
    route,
    await observedTableActionBody(v.db, route, {
      expectedPartyRevision: await inTx(v, (tx) => partyRevision(tx, partyId)),
      tableId: b,
      selection: { wholeBillIds: [tabId], loose: [] },
    }),
  );
  expect(answer.status, await answer.clone().text()).toBe(200);
  const [leaving] = await holders(b);
  await expectSeatedAt(bookingId, tabId, a);
  return { a, b, bookingId, tabId, staying: partyId as string, leaving: leaving! };
}

it("completes when the first party finishes, though the table split off is still in use", async () => {
  const { a, b, bookingId, staying, leaving } = await splitBooked();
  expect(await bookingInUse(bookingId, a, b)).toEqual([bookingId, null]);
  await finishAtTill(staying);
  await expectCompleted(bookingId);
  expect(await bookingInUse(bookingId, a, b)).toEqual([undefined, null]);
  await finishAtTill(leaving);
  await expectCompleted(bookingId);
});

it("stays with the first party when the table split off finishes first", async () => {
  const { a, b, bookingId, tabId, staying, leaving } = await splitBooked();
  await finishAtTill(leaving);
  await expectSeatedAt(bookingId, tabId, a);
  expect(await bookingInUse(bookingId, a, b)).toEqual([bookingId, undefined]);
  await finishAtTill(staying);
  await expectCompleted(bookingId);
});

it("passes over a party that has finished on the way to the one its bill is with", async () => {
  const { a, b, c } = await threeTables(true);
  const { bookingId, partyId, tabId } = await seatBooked(a, "Mireia");
  await issueBookingPayment(
    { venue: { ...v, adminId: OPERATOR } },
    { bookingId, tableId: a, day: "2026-10-10" },
    { invoice: "ticket", amount: "10.00" },
  );
  const second = await moveBillTo(tabId, partyId, b);
  const third = await moveBillTo(tabId, second, c);
  await finishAtTill(second);
  await finishAtTill(partyId);
  await expectSeatedAt(bookingId, tabId, c);
  expect(await bookingInUse(bookingId, c)).toEqual([bookingId]);
  await finishAtTill(third);
  expect(await assignedTables(bookingId)).toEqual([]);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "seated",
    tabId,
  });
});

it("adds both a free table and another party’s table to the seated booking", async () => {
  const { a, b, c } = await threeTables(true);
  const id = await book(a, "Ren");
  const { partyId, revision } = await (
    await post(`/api/tables/${a}/seat`, { bookingId: id })
  ).json();
  await inTx(v, (tx) =>
    joinTables(tx, v.cfg, partyId, b, {
      operatorId,
      expectedPartyRevision: revision,
      otherPartyId: null,
    }),
  );
  expect(await assignedTables(id)).toEqual([{ tableId: a }, { tableId: b }]);
  const other = await (await post(`/api/tables/${c}/seat`, { guestCount: 2 })).json();
  await inTx(v, (tx) =>
    combineParties(tx, v.cfg, {
      from: other.partyId,
      into: partyId,
      tables: "join",
      operatorId,
    }),
  );
  expect(await assignedTables(id)).toEqual([{ tableId: a }, { tableId: b }, { tableId: c }]);
});

it("keeps the booking until Finish when its bill moves to Counter", async () => {
  const { a } = await threeTables(true);
  const bookingId = await book(a, "Rowan");
  const { partyId, tabId, revision } = await (
    await post(`/api/tables/${a}/seat`, { bookingId })
  ).json();
  const route = `/api/bills/${tabId}/move`;
  const response = await post(
    route,
    await observedMoveBillBody(v.db, route, {
      partyId,
      expectedPartyRevision: revision,
      to: { counter: { zoneId: null } },
    }),
  );
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await holders(a)).toEqual([partyId]);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
  const { departmentId } = (await v.db
    .select()
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .get())!;
  const room = await inTx(v, (tx) =>
    bookingRoomFor(() => NOW, BOOKINGS_CUSTOMERS).read(tx, {
      departmentId,
      now: NOW,
      arrivals: new Map(),
    }),
  );
  expect(room.inUse.find((p) => p.tableIds.includes(a))?.bookingId).toBe(bookingId);
  await finishAtTill(partyId);
  await expectCompleted(bookingId);
});

it("moves Eva's seated booking with her and frees the destination when she finishes", async () => {
  const { a, c } = await threeTables(true);
  const bookingId = await book(a, "Eva");
  const { partyId, revision } = await (await post(`/api/tables/${a}/seat`, { bookingId })).json();
  const route = `/api/parties/${partyId}/move`;
  const response = await post(
    route,
    await observedTableActionBody(v.db, route, {
      expectedPartyRevision: revision,
      otherPartyId: null,
      toTableId: c,
    }),
  );
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: c }]);
  await finishAtTill(partyId);
  await expectCompleted(bookingId);
});

it("splits off the second table and keeps the booking on the original bill", async () => {
  const { a, b, bookingId } = await bookPair();
  const seated = await post(`/api/tables/${b}/seat`, { bookingId });
  expect(seated.status, await seated.clone().text()).toBe(200);
  const { partyId, tabId, revision } = await seated.json();
  const route = `/api/parties/${partyId}/split-table`;
  const answer = await post(
    route,
    await observedTableActionBody(v.db, route, {
      tableId: b,
      selection: oneBill(null),
      expectedPartyRevision: revision,
    }),
  );
  expect(answer.status, await answer.clone().text()).toBe(200);
  const split = await answer.json();
  expect(split.partyId).not.toBe(partyId);
  expect(await holders(a, b)).toEqual([partyId, split.partyId]);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
  await finishAtTill(split.partyId);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "seated",
    tabId,
  });
  expect(
    await v.db.select().from(workingOrders).where(eq(workingOrders.id, tabId)).get(),
  ).toMatchObject({ partyId });
});

it("joins extra tables once alongside a booking's own tables", async () => {
  const { a, b, c, bookingId } = await bookPair();
  const answer = await post(`/api/tables/${a}/seat`, { bookingId, withTableIds: [b, c] });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const { partyId } = await answer.json();
  expect(await holders(a, b, c)).toEqual([partyId, partyId, partyId]);
  expect(await heldRows(b)).toBe(1);
});

it.each(["till", "Dashboard"])(
  "%s names the occupied second table and rolls back the booking and first seat",
  async (source) => {
    const { a, b, bookingId } = await bookPair();
    const occupied = await post(`/api/tables/${b}/seat`, { guestCount: 2 });
    const { partyId } = await occupied.json();
    const seat = async () => {
      if (source === "till") return post(`/api/tables/${a}/seat`, { bookingId });
      const { dashboard, token } = await bookingDashboard("occupied");
      return dashboard.request(`/management-api/bookings/${bookingId}/seat`, {
        method: "POST",
        headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
        body: "{}",
      });
    };
    expect(await refusal(seat())).toEqual({
      status: 409,
      body: { error: { code: "tab.already_open", params: { tableId: b } } },
    });
    expect(await holders(a, b)).toEqual([null, partyId]);
    expect(
      await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get(),
    ).toMatchObject({
      status: "booked",
      tabId: null,
    });
  },
);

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
  expect(await assignedTables(id)).toEqual([{ tableId: a }]);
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
  expect(table?.nextReservation).toEqual({ time: "13:45", late: true });
  expect(JSON.stringify(table)).not.toContain("Birthday cake");

  expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
  expect(await (await readSeatBooking(a)).json()).toBeNull();
  const [booking] = await inTx(v, (tx) => tx.select().from(bookings).where(eq(bookings.id, id)));
  expect(await assignedTables(id)).toEqual([{ tableId: a }]);
  expect(booking).toMatchObject({ status: "booked", tabId: null });
});

async function prepaidTable(time?: string) {
  const { a, b } = await threeTables();
  const bookingId = await book(a, "Mia", time);
  const issue = (amount: string) =>
    issueBookingPayment(
      { venue: { ...v, adminId: OPERATOR } },
      { bookingId, tableId: a, day: "2026-10-10" },
      { invoice: "ticket", amount },
    );
  return { a, b, bookingId, first: await issue("4.00"), second: await issue("6.00") };
}

it("offers the payment for a booking after midnight in the same business day", async () => {
  const { a, bookingId } = await prepaidTable("02:45");
  const now = new Date("2026-10-10T00:30:00Z");
  const rows = await inTx(v, (tx) =>
    listTablesWithState(tx, enabledFloorAnnotators(ALL_MODULES), now),
  );
  expect(rows.find((row) => row.id === a)?.nextReservation).toEqual({
    time: "02:45",
    nextDay: true,
  });
  const early = mountedApi(undefined, now);
  const answer = await early.request(`/api/tables/${a}/seat-booking`, { headers: { cookie } });
  const { booking } = await answer.json();
  expect(booking.id).toBe(bookingId);
  expect(booking.paid).toBe("10.00");
});

it("offers the booking and both payments on Seat only once its business day starts", async () => {
  const { a, bookingId } = await prepaidTable("05:00");
  const early = mountedApi(undefined, new Date("2026-10-10T02:45:00Z"));
  const answer = await early.request(`/api/tables/${a}/seat-booking`, { headers: { cookie } });
  expect(answer.status).toBe(200);
  const [table] = await inTx(v, (tx) =>
    tx.select().from(diningTables).where(eq(diningTables.id, a)),
  );
  expect(await answer.json()).toEqual({
    booking: null,
    warnings: [{ guestName: "Mia", time: "05:00", tableLabel: table!.label }],
  });

  const opening = mountedApi(undefined, new Date("2026-10-10T03:00:00Z"));
  const atOpening = await opening.request(`/api/tables/${a}/seat-booking`, { headers: { cookie } });
  expect(await atOpening.json()).toMatchObject({
    booking: { id: bookingId, time: "05:00", paid: "10.00" },
  });
});

it("credits the one bill when seating a prepaid booking at its second table", async () => {
  const { a, b, bookingId } = await prepaidTable();
  await addSecondTable(bookingId, b);
  const answer = await post(`/api/tables/${b}/seat`, { bookingId });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const { partyId, tabId } = await answer.json();
  expect(await holders(a, b)).toEqual([partyId, partyId]);
  expect(
    await v.db
      .select({ amount: billPayments.applied })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, tabId))
      .orderBy(billPayments.applied),
  ).toEqual([{ amount: 400 }, { amount: 600 }]);
});

it("keeps an unused booking payment visible in Pay after Finish frees the table", async () => {
  const { a } = await threeTables();
  const bookingId = await book(a, "Kim");
  const saleId = await issueBookingPayment(
    { venue: { ...v, adminId: OPERATOR } },
    { bookingId, tableId: a, day: "2026-10-10" },
    { invoice: "ticket", amount: "10.00" },
  );
  // Normal seating applies the payment. Seed the unused case with an empty bill.
  const { partyId, tabId } = await (await post(`/api/tables/${a}/seat`, { guestCount: 4 })).json();
  await v.db.update(bookings).set({ tabId, status: "seated" }).where(eq(bookings.id, bookingId));
  const waiting = () =>
    inTx(v, (tx) => readWaitingBookingPayments(tx, [BOOKINGS_PAYMENTS], null, NOW));
  const payment = expect.objectContaining({ saleId, left: "10.00" });
  expect(await waiting()).toContainEqual(payment);
  await finishAtTill(partyId);
  expect(await assignedTables(bookingId)).toEqual([]);
  expect(await waiting()).toContainEqual(payment);
  expect(await v.db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
    status: "seated",
  });
});

/** When the receipt `saleId` was issued. */
async function issuedAt(saleId: string): Promise<string> {
  return (await v.db.select().from(sales).where(eq(sales.id, saleId)).get())!.issuedAt;
}

/** Who seated the party of the bill `tabId`. */
async function seatedBy(tabId: string) {
  const party = await v.db
    .select({ by: parties.openedBy })
    .from(workingOrders)
    .innerJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(eq(workingOrders.id, tabId))
    .get();
  return party!.by;
}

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
      cameToBill: billAdvances.createdAt,
    })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .where(eq(billPayments.workingOrderId, tabId))
    .orderBy(billPayments.applied);
  const recorded = { by: OPERATOR, device: null, cameToBill: NOW.toISOString() };
  expect(rows).toEqual([
    { ...recorded, sale: first, amount: 400, at: await issuedAt(first) },
    { ...recorded, sale: second, amount: 600, at: await issuedAt(second) },
  ]);
  expect(await seatedBy(tabId)).toBe(operatorId);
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

async function bookingDashboard(label = "payments") {
  const { manager, token } = await inTx(v, async (tx) => {
    const [manager] = await seedPersons(tx, {
      displayName: "Manager " + label,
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
        ...moduleCoreServices(v.cfg, REMOVALS, () => NOW, BOOKINGS_CUSTOMERS),
        bookingAdvances: bookingAdvanceServices(v.cfg, { ...v, admission: testTradingAdmission() }),
      },
    },
    () => {},
  );
  return { dashboard, manager, token };
}

it.each(["own", "second", "elsewhere"])(
  "seats a booking from Dashboard with the %s choice",
  async (choice) => {
    const { a, b, c, bookingId } = await bookPair();
    const { dashboard, token } = await bookingDashboard(choice);
    const response = await dashboard.request(`/management-api/bookings/${bookingId}/seat`, {
      method: "POST",
      headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
      body: JSON.stringify(choice === "own" ? {} : { tableId: choice === "second" ? b : c }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const { tabId } = await response.json();
    const order = await v.db.select().from(workingOrders).where(eq(workingOrders.id, tabId)).get();
    const partyId = order!.partyId;
    expect(partyId).toBeTruthy();
    const elsewhere = choice === "elsewhere";
    expect(await holders(a, b, c)).toEqual(
      elsewhere ? [null, null, partyId] : [partyId, partyId, null],
    );
    expect(await assignedTables(bookingId)).toEqual(
      elsewhere ? [{ tableId: c }] : [{ tableId: a }, { tableId: b }],
    );
  },
);

it("credits the booking when a manager seats it from Dashboard", async () => {
  const { bookingId, first, second } = await prepaidTable();
  const { dashboard, manager, token } = await bookingDashboard();
  const before = v.clock.now().instant.toISOString();
  const response = await dashboard.request(`/management-api/bookings/${bookingId}/seat`, {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const after = v.clock.now().instant.toISOString();
  const { tabId } = (await response.json()) as { tabId: string };
  const payments = await v.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, tabId))
    .orderBy(billPayments.applied);
  const recorded = { requestedBy: OPERATOR, source: "dashboard", deviceId: null };
  expect(payments).toMatchObject([
    { ...recorded, applied: 400, receivedAt: await issuedAt(first) },
    { ...recorded, applied: 600, receivedAt: await issuedAt(second) },
  ]);
  const links = await v.db
    .select({ sale: billAdvances.advanceSaleId, at: billAdvances.createdAt })
    .from(billAdvances)
    .where(eq(billAdvances.workingOrderId, tabId));
  expect(links.map(({ sale }) => sale).sort()).toEqual([first, second].sort());
  for (const { at } of links) {
    expect(at >= before).toBe(true);
    expect(at <= after).toBe(true);
  }
  expect(await seatedBy(tabId)).toBe(manager);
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
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
  expect(booking).toMatchObject({ status: "seated", tabId: seated.tabId });
});

it.each(["table", "day"] as const)(
  "refuses a booking whose %s changed without revealing the guest name or opening a party",
  async (changed) => {
    const { a, b } = await threeTables();
    const bookingId = await book(a);
    await inTx(v, async (tx) => {
      if (changed === "table")
        await tx
          .update(bookingTables)
          .set({ tableId: b })
          .where(eq(bookingTables.bookingId, bookingId));
      else
        await tx
          .update(bookings)
          .set({ bookingDate: "2026-10-11", businessDay: "2026-10-11" })
          .where(eq(bookings.id, bookingId));
    });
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
    expect.objectContaining({ id: a, nextReservation: { time: "13:45", due: true, late: true } }),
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
  expect(await assignedTables(id)).toEqual([{ tableId: b }]);
  expect(booking).toMatchObject({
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
  expect(await assignedTables(bookingId)).toEqual([{ tableId: c }]);
  expect(booking).toMatchObject({ status: "booked" });
});

it("moves today's booking to a table deleted from the plan that still stands", async () => {
  const { a, b, zoneId } = await threeTables();
  const bookingId = await book(a);
  expect((await post(`/api/tables/${a}/seat`, { guestCount: 2 })).status).toBe(200);
  const [approver] = await inTx(v, (tx) =>
    seedPersons(tx, {
      displayName: "Manager for the deleted table",
      pinHash: fixturePinHash("7777"),
      role: "manager",
    }),
  );
  await inTx(v, async (tx) => {
    const layout = await defaultLayout(tx, zoneId);
    const { revision, tables } = await readLayout(tx, layout);
    const kept = tables
      .filter((t) => t.liveTableId !== b)
      .map((t) => ({ ...t, key: t.id, partKeys: t.partIds, shortName: undefined }));
    await saveLayout(tx, REMOVALS, layout, { revision, tables: kept }, NOW);
  });
  const answer = await post(`/api/tables/${a}/move-booking`, {
    bookingId,
    time: "13:45",
    targetId: b,
    override: { personId: approver!.id, pin: "7777" },
  });
  expect(answer.status, await answer.clone().text()).toBe(204);
  expect(await assignedTables(bookingId)).toEqual([{ tableId: b }]);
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
  expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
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
    expect(await assignedTables(bookingId)).toEqual([{ tableId: a }]);
  },
);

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

it("checks the zone of the booking's other table before seating anyone", async () => {
  const { a, zoneId } = await threeTables();
  const { b, zoneId: outside } = await threeTables();
  const bookingId = await book(a, "Taylor");
  await addSecondTable(bookingId, b);
  const card = await app.request(`/api/tables/${a}/seat-booking`, {
    headers: { cookie: await cookieForZone(zoneId) },
  });
  expect(card.status).toBe(403);
  const answer = await app.request(`/api/tables/${a}/seat`, {
    method: "POST",
    headers: { cookie: await cookieForZone(zoneId), "content-type": "application/json" },
    body: JSON.stringify({ bookingId }),
  });
  expect(answer.status, await answer.clone().text()).toBe(403);
  expect(await answer.json()).toMatchObject({
    error: { code: "service_zone.not_allowed", params: { zoneId: outside } },
  });
  expect(await holders(a, b)).toEqual([null, null]);
});

it("offers a late pair after service, and warns of an earlier booking for just one table", async () => {
  const { a, b, c, bookingId } = await bookPair();
  await book(a, "Jones", "13:40");
  await inTx(v, async (tx) => {
    const { departmentId } = (await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .get())!;
    const [menu] = await tx.insert(menus).values({ name: "Lunch" }).returning();
    const [period] = await tx
      .insert(menuPeriods)
      .values({ name: "Lunch", departmentId, menuId: menu!.id })
      .returning();
    await replaceMenuWeek(
      tx,
      departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [{ periodId: period!.id, startsAt: "12:00", endsAt: "14:00" }],
      })),
      NOW,
      await readBusinessDayScheduleRevision(tx),
    );
  });
  const late = mountedApi(undefined, new Date("2026-10-10T12:05:00Z"));
  const drag = async (target: string) =>
    (
      await late.request(`/api/tables/${a}/seat-booking?withTableIds=${target}`, {
        headers: { cookie },
      })
    ).json();
  expect(await drag(c)).toMatchObject({
    booking: null,
    warnings: [{ guestName: "Jones" }, { guestName: "Taylor" }],
  });
  expect(await drag(b)).toMatchObject({
    booking: { id: bookingId },
    warnings: [{ guestName: "Jones", time: "13:40" }],
  });
});

it("warns of a guest late from the service before, until the end of the stay", async () => {
  const { a } = await threeTables();
  const bookingId = await book(a, "Taylor", "14:40");
  await inTx(v, async (tx) => {
    const { departmentId } = (await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .get())!;
    const [menu] = await tx.insert(menus).values({ name: "All day" }).returning();
    const [afternoon, evening] = await tx
      .insert(menuPeriods)
      .values(["Afternoon", "Evening"].map((name) => ({ name, departmentId, menuId: menu!.id })))
      .returning();
    await replaceMenuWeek(
      tx,
      departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [
          { periodId: afternoon!.id, startsAt: "12:00", endsAt: "15:00" },
          { periodId: evening!.id, startsAt: "15:00", endsAt: "23:00" },
        ],
      })),
      NOW,
      await readBusinessDayScheduleRevision(tx),
    );
  });
  const warned = async (time: string) =>
    (
      await mountedApi(undefined, new Date(`2026-10-10T${time}:00+02:00`)).request(
        `/api/tables/${a}/seat-booking?warningsOnly=1`,
        { headers: { cookie } },
      )
    ).json();
  expect(await warned("15:10")).toMatchObject({
    booking: null,
    warnings: [{ guestName: "Taylor", time: "14:40" }],
  });
  expect(await warned("16:40")).toBeNull();
});

describe("a walk-in whose stay reaches a booking 2 hours away or more", () => {
  type Warning = { tableLabel: string; time: string; guestName: string };

  /** Two tables for 4. Lunch runs from 12:00 to 15:00, when `kept` is painted for that long. */
  async function lunchRoom(kept: number | null, now = NOW) {
    const { departmentId, zoneId, standard, dinnerPeriod } = await setsDepartment(v, now);
    const layout = { setId: standard, zoneId };
    const suffix = floorLabelSuffix();
    const tables = await inTx(v, async (tx) => {
      await tx
        .update(menuPeriods)
        .set({ floorPlanSetId: standard })
        .where(eq(menuPeriods.id, dinnerPeriod));
      const [type] = await tx
        .insert(tableTypes)
        .values({ departmentId, name: "Four places", seats: 4, lostPerSide: 2 })
        .returning();
      const { revision } = await readLayout(tx, layout);
      const entry = (key: string, x: number) => ({
        key,
        label: `${key} ${suffix}`,
        seats: null,
        typeId: type!.id,
        fixed: true,
        placement: { x, y: 0, width: 8, height: 8, rotation: 0, shape: "rect" as const },
        partKeys: [],
      });
      const both = [entry("W1", 0), entry("W2", 40)];
      await saveLayout(tx, REMOVALS, layout, { revision, tables: both }, now);
      if (kept !== null)
        await paintDay(tx, departmentId, "2026-10-10", { "12:00-15:00": keptFor(kept) });
      return (await readLayout(tx, layout)).tables;
    });
    const live = (key: string) => tables.find((t) => t.label === `${key} ${suffix}`)!.liveTableId!;
    const till = mountedApi(undefined, now);
    const reserve = (name: string, time: string, table: string, chosenBy: "waitron" | "person") =>
      inTx(v, async (tx) =>
        seedBooking(tx, {
          ...(await bookingSlot(tx, "2026-10-10", time, bookingRoom)),
          departmentId,
          tableId: live(table),
          contactName: name,
          partySize: 4,
          chosenBy,
          createdBy: OPERATOR,
        }),
      );
    async function warned(query = "") {
      const answer = await till.request(`/api/tables/${live("W1")}/seat-booking${query}`, {
        headers: { cookie },
      });
      expect(answer.status, await answer.clone().text()).toBe(200);
      return ((await answer.json()) as { warnings: Warning[] } | null)?.warnings.map(
        ({ tableLabel, time, guestName }) => [tableLabel.split(" ")[0], time, guestName],
      );
    }
    async function seatAndSettle() {
      const answer = await till.request(`/api/tables/${live("W1")}/seat`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ guestCount: 2 }),
      });
      expect(answer.status, await answer.clone().text()).toBe(200);
      const { partyId } = (await answer.json()) as { partyId: string };
      const satDownAt = now.toISOString();
      await inTx(v, (tx) => tx.update(parties).set({ satDownAt }).where(eq(parties.id, partyId)));
      const room = bookingRoomFor(() => now, BOOKINGS_CUSTOMERS);
      await settleBookingDays(v.db, room, now, false, new AbortController().signal);
    }
    return { live, reserve, warned, seatAndSettle };
  }

  it("is silent about one that can move, which moves once the walk-in sits", async () => {
    const { live, reserve, warned, seatAndSettle } = await lunchRoom(
      180,
      new Date("2026-10-10T10:00:00Z"),
    );
    const id = await reserve("Ines", "14:30", "W1", "waitron");
    expect(await warned()).toBeUndefined();
    expect(await assignedTables(id)).toEqual([{ tableId: live("W1") }]);
    await seatAndSettle();
    expect(await assignedTables(id)).toEqual([{ tableId: live("W2") }]);
  });

  it("names one with no other table free, which keeps its own", async () => {
    const { live, reserve, warned, seatAndSettle } = await lunchRoom(180);
    const id = await reserve("Ines", "16:30", "W1", "waitron");
    await reserve("Jones", "16:30", "W2", "person");
    expect(await warned()).toEqual([["W1", "16:30", "Ines"]]);
    expect(await assignedTables(id)).toEqual([{ tableId: live("W1") }]);
    await seatAndSettle();
    expect(await assignedTables(id)).toEqual([{ tableId: live("W1") }]);
  });

  it("names one on a table a person chose, after one less than 2 hours away", async () => {
    const { reserve, warned } = await lunchRoom(180);
    await reserve("Ines", "16:30", "W1", "person");
    await reserve("Early", "15:45", "W1", "waitron");
    await reserve("Late", "17:00", "W1", "person");
    expect(await warned()).toEqual([
      ["W1", "15:45", "Early"],
      ["W1", "16:30", "Ines"],
    ]);
  });

  it("answers as before while a booking is due there, or for guests already seated", async () => {
    const { reserve, warned } = await lunchRoom(180);
    await reserve("Ines", "16:30", "W1", "person");
    expect(await warned("?warningsOnly=1")).toBeUndefined();
    await reserve("Early", "14:15", "W1", "waitron");
    expect(await warned()).toEqual([]);
  });

  it("answers as before where nothing is painted", async () => {
    const { reserve, warned } = await lunchRoom(null);
    await reserve("Ines", "16:30", "W1", "person");
    await reserve("Early", "15:45", "W1", "waitron");
    expect(await warned()).toEqual([["W1", "15:45", "Early"]]);
  });
});
