import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import { departments, diningTables, floorZones, withTransaction } from "@waitron/db";
import { seedNode, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { BookingRoom } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { addDay } from "@waitron/shared";
import { localTimeOccurrences } from "@waitron/venue-service";
import { BOOKINGS_PERMISSIONS } from "./permissions.js";
import { BOOKINGS_ROUTES } from "./routes.js";
import { bookings, bookingTables } from "./schema/bookings.js";
import { keptFor, paintDay, sittings } from "./testing/booking-slot.js";
import { fakeCore, type FakeCore } from "./testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);
const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

type Read = Awaited<ReturnType<BookingRoom["read"]>>;
type Unit =
  Read["layouts"] extends ReadonlyMap<string, { units: readonly (infer U)[] }> ? U : never;
const DAY = "2030-01-05";
const PATH = "/management-api/bookings";
const ahead = { closedTables: [], lostUntil: null, evening: null, past: false };
const none = { problem: null, alsoBooked: [], ...ahead };

let app: Hono;
let core: FakeCore;
let units: Unit[];
let inUse: Read["inUse"];
let tables: Record<"4" | "5" | "6" | "T1", { id: string; name: string }>;
let dining: { id: string; departmentId: string };
let terrace: { id: string };
let manager: string;
let staff: string;

/** Table 4 seats four, 5 two and 6 eight in Dining; T1 seats four on the Terrace. */
beforeEach(async () => {
  const { db } = suite;
  await seedVenue(db, {
    name: "Dining",
    invoiceLocales: ["es-ES"],
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
  });
  dining = await seedZone(db, { name: "Dining" });
  terrace = await seedZone(db, { name: "Terrace", departmentId: dining.departmentId });
  core = fakeCore({ nodeId: await seedNode(db) });
  units = [];
  inUse = [];
  tables = {} as typeof tables;
  for (const [order, [name, seats, zoneId]] of (
    [
      ["4", 4, dining.id],
      ["5", 2, dining.id],
      ["6", 8, dining.id],
      ["T1", 4, terrace.id],
    ] as const
  ).entries()) {
    const [row] = await db
      .insert(diningTables)
      .values({ label: name, zoneId, onFloor: true })
      .returning();
    tables[name] = { id: row!.id, name };
    units.push({ tableIds: [row!.id], zoneId, seats, order });
  }
  core.bookingRoom.read = async (_, { arrivals }) => ({
    layoutOf: new Map([...arrivals.keys()].map((id) => [id, "floor"])),
    layouts: new Map([["floor", { units, tables: [] }]]),
    inUse,
  });
  // Madrid in winter, with a day change at 05:00 and one missing time.
  core.bookingRoom.arrival = async (_, { date, time }) =>
    time.startsWith("02:30")
      ? null
      : {
          instant: new Date(`${date}T${time}+01:00`),
          businessDay: time < "05:00" ? addDay(date, -1) : date,
        };
  const signIn = (role: "manager" | "staff") =>
    withTransaction(db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: role,
        pinHash: hashPin("1234"),
        role,
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
  manager = await signIn("manager");
  staff = await signIn("staff");
  app = new Hono();
  BOOKINGS_ROUTES.mount(app, { db, cfg: {}, core }, () => {});
});

type Body = Record<string, unknown>;
const send = async (method: string, path: string, body: Body, cookie = manager) => {
  const reply = await app.request(path, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await reply.text();
  return { status: reply.status, body: text && JSON.parse(text) };
};
const slot = (more: Body = {}) => ({
  bookingDate: DAY,
  bookingTime: "20:00",
  partySize: 2,
  ...more,
});
const preview = (more?: Body, cookie?: string) =>
  send("POST", `${PATH}/preview`, slot(more), cookie);
async function answer(more?: Body) {
  const reply = await preview(more);
  expect(reply).toMatchObject({ status: 200 });
  return reply.body;
}
async function book(contactName: string, more?: Body): Promise<string> {
  const reply = await send("POST", PATH, slot({ contactName, ...more }));
  expect(reply.status).toBe(201);
  return reply.body.id;
}
const stored = async () => ({
  bookings: await suite.db.select().from(bookings).orderBy(bookings.id),
  tables: await suite.db.select().from(bookingTables).orderBy(bookingTables.id),
});
async function savedTables(id: string) {
  const reply = await app.request(`${PATH}/${id}`, { headers: { cookie: manager } });
  return ((await reply.json()) as { tables: unknown }).tables;
}
async function savedEnd(id: string) {
  const { untilAt, untilSet } = (await stored()).bookings.find((b) => b.id === id)!;
  return [untilAt.slice(11, 16), untilSet];
}
/** A couple Waitron put at `name`, with every other table shown again afterwards. */
async function placed(contactName: string, name: keyof typeof tables, more?: Body) {
  const all = units;
  units = all.filter((unit) => unit.tableIds.includes(tables[name].id));
  const id = await book(contactName, more);
  units = all;
  expect(await savedTables(id)).toEqual([tables[name]]);
  return id;
}

it("names the tables a save gives, writing nothing and not waiting for a writer", async () => {
  const couple = await placed("Couple", "6");
  const before = await stored();
  const shown = await withTransaction(suite.db, () => answer({ partySize: 8 }));
  expect(shown).toEqual({ tables: [tables["6"]], until: "22:00", ...none });
  expect(await stored()).toEqual(before);
  expect(await savedTables(await book("Eight", { partySize: 8 }))).toEqual(shown.tables);
  expect(await savedTables(couple)).toEqual([tables["5"]]);
});

it.each([
  ["00:45", "2030-01-04"],
  ["20:30", null],
])("says whose evening %s belongs to", async (bookingTime, evening) => {
  const bookingId = await book("Night", { bookingTime });
  for (const more of [
    {},
    { partySize: undefined },
    { bookingId },
    { bookingId, partySize: undefined },
  ])
    expect((await answer({ bookingTime, ...more })).evening).toBe(evening);
});

it.each([
  ["a minute ago", -1, true],
  ["in a minute", 1, false],
])("says whether an arrival %s has passed", async (_, minutes, past) => {
  core.bookingRoom.arrival = async (_tx, { date }) => ({
    instant: new Date(Date.now() + minutes * 60_000),
    businessDay: date,
  });
  const bookingId = await book("Around now");
  for (const more of [
    {},
    { partySize: undefined },
    { bookingId },
    { bookingId, partySize: undefined },
  ])
    expect((await answer(more)).past).toBe(past);
});

it("does not say an arrival in the current minute has passed", async () => {
  const instant = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  core.bookingRoom.arrival = async (_tx, { date }) => ({ instant, businessDay: date });
  vi.useFakeTimers({ toFake: ["Date"], now: instant.getTime() + 39_000 });
  try {
    expect((await answer({})).past).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("names joined tables in the order a save gives them", async () => {
  units = [{ tableIds: [tables["5"].id, tables["4"].id], zoneId: dining.id, seats: 10, order: 0 }];
  const { tables: shown } = await answer({ partySize: 9 });
  expect(shown).toEqual([tables["5"], tables["4"]]);
  expect(await savedTables(await book("Nine", { partySize: 9 }))).toEqual(shown);
});

it.each([
  [undefined, "22:00", null],
  ["21:15", "21:15", null],
  ["01:30", "01:30", "Late"],
  ["20:00", "20:00", "Late"],
])("with until %s the stay ends at %s", async (until, shown, taken) => {
  await book("Late", { bookingTime: "23:00", tables: [tables["4"].id] });
  const reply = await answer({ until, tables: [tables["4"].id] });
  expect(reply.until).toBe(shown);
  expect(reply.problem?.guestName ?? null).toBe(taken);
});

it.each([
  ["20:30", "00:30", { bookingTime: "20:45" }, "00:30", "2030-01-05T23:30:00.000Z"],
  ["13:00", "15:30", { bookingTime: "20:30" }, "22:30", "2030-01-05T21:30:00.000Z"],
  ["20:30", "23:30", { bookingDate: "2030-01-06" }, "23:30", "2030-01-06T22:30:00.000Z"],
  ["20:30", "23:30", { partySize: 3 }, "23:30", "2030-01-05T22:30:00.000Z"],
  ["20:30", "23:00", { bookingTime: "23:00" }, "01:00", "2030-01-06T00:00:00.000Z"],
  ["20:30", undefined, { bookingTime: "20:45" }, "22:45", "2030-01-05T21:45:00.000Z"],
  [
    "23:00",
    "01:30",
    { bookingDate: "2030-01-06", bookingTime: "00:30" },
    "01:30",
    "2030-01-06T00:30:00.000Z",
  ],
  [
    "23:00",
    "00:30",
    { bookingDate: "2030-01-06", bookingTime: "00:30" },
    "02:30",
    "2030-01-06T01:30:00.000Z",
  ],
  ["21:00", "23:30", { bookingTime: "00:45" }, "02:45", "2030-01-05T01:45:00.000Z"],
  [
    "21:00",
    "23:30",
    { bookingDate: "2030-01-06", bookingTime: "00:45" },
    "02:45",
    "2030-01-06T01:45:00.000Z",
  ],
  ["21:00", "00:30", { bookingTime: "22:30" }, "00:30", "2030-01-05T23:30:00.000Z"],
  ["00:45", "02:00", { bookingTime: "21:00" }, "02:00", "2030-01-06T01:00:00.000Z"],
  ["23:00", "05:00", { bookingTime: "23:30" }, "05:00", "2030-01-06T04:00:00.000Z"],
])(
  "a stay %s to %s changed by %j ends at %s",
  async (bookingTime, until, change, ends, instant) => {
    const bookingId = await book("Ines", { bookingTime, until });
    const body = { bookingTime, ...change };
    expect(await answer({ bookingId, ...body })).toMatchObject({
      until: ends,
      lostUntil: until === undefined || until === ends ? null : until,
    });
    expect((await send("PATCH", `${PATH}/${bookingId}`, slot(body))).status).toBe(204);
    expect((await stored()).bookings).toMatchObject([
      { untilAt: instant, untilSet: until === ends },
    ]);
  },
);

it.each([
  ["spring", "2030-03-30", "00:45", "2030-03-31", "00:30", "00:45", "2030-03-30T23:45:00.000Z"],
  ["spring", "2030-03-29", "02:30", "2030-03-30", "23:00", "01:00", "2030-03-31T00:00:00.000Z"],
  ["autumn", "2030-10-25", "22:45", "2030-10-26", "23:00", "22:45", "2030-10-27T21:45:00.000Z"],
])(
  "counts a kept end's day by the clock when the clocks change in %s",
  async (_, day, until, bookingDate, bookingTime, ends, instant) => {
    core.bookingRoom.arrival = async (_tx, { date, time }) => {
      const [at] = localTimeOccurrences(date, time.slice(0, 5), "Europe/Madrid");
      return at ? { instant: at, businessDay: date } : null;
    };
    const bookingId = await book("Ines", { bookingDate: day, bookingTime: "23:00", until });
    const body = { bookingDate, bookingTime };
    expect((await answer({ bookingId, ...body })).until).toBe(ends);
    expect((await send("PATCH", `${PATH}/${bookingId}`, slot(body))).status).toBe(204);
    expect((await stored()).bookings).toMatchObject([{ untilAt: instant }]);
  },
);

it.each([
  ["23:30", "21:00", "00:45", "02:45", "23:30"],
  ["23:30", "21:00", "22:15", "23:30", null],
  ["23:30", "00:45", "00:45", "23:30", null],
])(
  "an end of %s set for an arrival at %s and sent with %s ends at %s, on add and edit",
  async (until, untilFor, bookingTime, ends, lostUntil) => {
    const body = { until, untilFor, bookingTime };
    const bookingId = await book("Edited", { bookingTime: "20:30", until: "23:45" });
    await book("Added", body);
    for (const more of [body, { bookingId, ...body }]) {
      expect(await answer(more)).toMatchObject({ until: ends, lostUntil });
      expect(await answer({ ...more, partySize: undefined })).toMatchObject({
        until: ends,
        lostUntil,
      });
    }
    expect((await send("PATCH", `${PATH}/${bookingId}`, slot(body))).status).toBe(204);
    const [edited, added] = (await stored()).bookings.map(({ untilAt }) => untilAt);
    expect(edited).toBe(added);
  },
);

/** Dining's evening keeps a table 90 minutes, the Roof's three hours. */
async function paintedEvening() {
  return withTransaction(suite.db, async (tx) => {
    const [roof] = await tx
      .insert(departments)
      .values({ name: "Roof", tradingName: "Roof" })
      .returning();
    await paintDay(tx, dining.departmentId, DAY, { "13:00-23:30": keptFor(90) });
    await paintDay(tx, roof!.id, DAY, { "13:00-23:30": keptFor(180) });
    return roof!.id;
  });
}

it.each([
  ["22:15", { bookingTime: "20:30" }, false, "22:15", null, "21:15"],
  [undefined, { bookingTime: "20:30" }, false, "22:00", null, "21:00"],
  ["22:15", { bookingTime: "22:30" }, false, "00:00", "22:15", "23:00"],
  ["22:15", { bookingTime: "20:30" }, true, "22:15", null, "21:15"],
  [undefined, {}, true, "23:00", null, "22:00"],
  ["22:15", {}, true, "22:15", null, "21:15"],
  ["22:15", { bookingTime: "22:30" }, true, "01:30", "22:15", "00:30"],
  ["22:00", { bookingTime: "21:00" }, false, "22:00", null, "21:00"],
])(
  "where the hours are painted, an end of %s changed by %j (another department: %s) ends at %s",
  async (until, change, moves, ends, lostUntil, utc) => {
    const roof = await paintedEvening();
    const bookingId = await book("Ines", { until });
    const body = { ...change, ...(moves ? { departmentId: roof, tables: null } : {}) };
    for (const partySize of [2, undefined])
      expect(await answer({ bookingId, ...body, partySize })).toMatchObject({
        until: ends,
        lostUntil,
      });
    expect((await send("PATCH", `${PATH}/${bookingId}`, slot(body))).status).toBe(204);
    expect((await stored()).bookings[0]!.untilAt.slice(11, 16)).toBe(utc);
  },
);

it.each([
  ["painted", "the painted stay of its new time", "21:30", "23:00", "22:00"],
  ["painted", "its stored stay while it keeps its time", "20:00", "22:00", "21:00"],
  ["painted again", "the new stay of its new time", "21:00", "21:45", "20:45"],
  ["painted again", "its stored stay while it keeps its time", "20:00", "21:30", "20:30"],
])("gives a booking made before the hours were %s %s", async (...row) => {
  const [painting, , bookingTime, ends, utc] = row;
  const again = painting === "painted again";
  if (again) await paintedEvening();
  const bookingId = await book("Ines");
  if (again)
    await withTransaction(suite.db, (tx) =>
      paintDay(tx, dining.departmentId, DAY, { "13:00-23:45": keptFor(45) }),
    );
  else await paintedEvening();
  for (const partySize of [2, undefined])
    expect(await answer({ bookingId, bookingTime, partySize })).toMatchObject({
      until: ends,
      lostUntil: null,
    });
  const saved = await send("PATCH", `${PATH}/${bookingId}`, slot({ bookingTime }));
  expect(saved.status).toBe(204);
  expect((await stored()).bookings[0]!.untilAt.slice(11, 16)).toBe(utc);
});

it("takes the end from the chosen table's department while the party is missing", async () => {
  const roof = await paintedEvening();
  const deck = await seedZone(suite.db, { name: "Deck", departmentId: roof });
  const [table] = await suite.db
    .insert(diningTables)
    .values({ label: "R1", zoneId: deck.id, onFloor: true })
    .returning();
  const bookingId = await book("Ines", { departmentId: dining.departmentId });
  const body = { tables: [table!.id] };
  for (const partySize of [2, undefined])
    for (const more of [{ bookingId, ...body }, body])
      expect((await answer({ ...more, partySize })).until).toBe("23:00");
  expect((await send("PATCH", `${PATH}/${bookingId}`, slot(body))).status).toBe(204);
  expect((await stored()).bookings[0]!.untilAt.slice(11, 16)).toBe("22:00");
});

it("still gives the end of a booking whose department is closed down", async () => {
  const bookingId = await book("Ines");
  await suite.db
    .update(departments)
    .set({ active: false })
    .where(eq(departments.id, dining.departmentId));
  for (const [bookingTime, until] of [
    ["20:00", "22:00"],
    ["21:00", "23:00"],
  ])
    expect((await answer({ bookingId, bookingTime, partySize: undefined })).until).toBe(until);
});

it.each([
  [{}, false, "21:30", null, "20:30"],
  [{}, true, "23:00", null, "22:00"],
  [{ bookingTime: "22:30", until: "22:00", untilFor: "20:00" }, false, "00:00", "22:00", "23:00"],
])(
  "where the hours are painted, a new booking %j (another department: %s) ends at %s",
  async (more, moves, ends, lostUntil, utc) => {
    const roof = await paintedEvening();
    const body = { ...more, ...(moves ? { departmentId: roof } : {}) };
    for (const partySize of [2, undefined])
      expect(await answer({ ...body, partySize })).toMatchObject({ until: ends, lostUntil });
    await book("Ines", body);
    expect((await stored()).bookings[0]!.untilAt.slice(11, 16)).toBe(utc);
  },
);

it("gives a booking its usual end again once staff empty the one they set", async () => {
  await withTransaction(suite.db, (tx) =>
    paintDay(tx, dining.departmentId, DAY, { "20:00-23:30": keptFor(150) }),
  );
  const bookingId = await book("Ines", { until: "23:00" });
  const other = await book("Lee", { until: "23:00" });
  const change = async (id: string, more: Body, until: string, untilSet: boolean) => {
    const slotOnly = { bookingDate: DAY, bookingTime: "20:00", bookingId: id, ...more };
    expect((await answer(slotOnly)).until).toBe(until);
    expect((await send("POST", `${PATH}/preview`, slotOnly)).body.until).toBe(until);
    expect(await send("PATCH", `${PATH}/${id}`, more)).toMatchObject({ status: 204 });
    const row = (await stored()).bookings.find((b) => b.id === id)!;
    const untilAt = new Date(`${DAY}T${until}+01:00`).toISOString();
    expect(row).toMatchObject({ untilAt, untilSet });
  };
  await change(bookingId, { until: "22:00" }, "22:00", true);
  await change(bookingId, { partySize: 3 }, "22:00", true);
  await change(bookingId, { until: null }, "22:30", false);
  await change(bookingId, { bookingTime: "21:00" }, "23:30", false);
  await change(other, { until: null, bookingTime: "21:00" }, "23:30", false);
  expect((await answer({ until: null })).until).toBe("22:30");
  expect(await savedEnd(await book("Added", { until: null }))).toEqual(["21:30", false]);
});

it("gives no end for the last sitting, as the save stores it", async () => {
  await withTransaction(suite.db, (tx) =>
    paintDay(tx, dining.departmentId, DAY, { "20:00-23:30": sittings("20:30", "22:30") }),
  );
  const bookingId = await book("Ines", { bookingTime: "20:30" });
  const last = { bookingId, bookingTime: "22:30" };
  expect((await answer({ bookingId, bookingTime: "20:30" })).until).toBe("22:30");
  for (const more of [last, { ...last, partySize: undefined }, { bookingTime: "22:30" }])
    expect((await answer(more)).until).toBeNull();
  expect((await answer({ ...last, until: "23:45" })).until).toBe("23:45");
  expect((await send("PATCH", `${PATH}/${bookingId}`, { bookingTime: "22:30" })).status).toBe(204);
  expect((await stored()).bookings[0]).toMatchObject({ openEnded: true });
  expect((await answer(last)).until).toBeNull();
});

it("chooses in the zones painted at the new time, as the save does", async () => {
  await withTransaction(suite.db, (tx) =>
    paintDay(tx, dining.departmentId, DAY, {
      "20:30-23:30": { zones: [{ zoneId: terrace.id, sizes: [], walkInTables: 0 }] },
    }),
  );
  const bookingId = await book("Ines");
  expect(await savedTables(bookingId)).toEqual([tables["5"]]);
  const change = { bookingTime: "21:00" };
  expect((await answer({ bookingId, ...change })).tables).toEqual([tables.T1]);
  expect((await send("PATCH", `${PATH}/${bookingId}`, slot(change))).status).toBe(204);
  expect(await savedTables(bookingId)).toEqual([tables.T1]);
});

it("moves an online booking to a table kept for walk-ins, as the save does", async () => {
  await withTransaction(suite.db, (tx) =>
    paintDay(tx, dining.departmentId, DAY, {
      "13:00-23:30": {
        largestParty: 2,
        zones: [
          { zoneId: dining.id, sizes: [], walkInTables: 1 },
          { zoneId: terrace.id, sizes: [], walkInTables: 0 },
        ],
      },
    }),
  );
  const only = [tables["5"].id, tables.T1.id];
  units = units.filter(({ tableIds }) => only.includes(tableIds[0]!));
  const couple = await placed("Couple", "T1");
  await suite.db.update(bookings).set({ source: "online" }).where(eq(bookings.id, couple));
  const shown = await answer({ partySize: 4 });
  expect(shown).toMatchObject({ tables: [tables.T1], problem: null });
  expect(await savedTables(await book("Four", { partySize: 4 }))).toEqual(shown.tables);
  expect(await savedTables(couple)).toEqual([tables["5"]]);
});

it("gives only the end for a date and time, the same end as the whole question", async () => {
  const slotOnly = (more: Body) =>
    send("POST", `${PATH}/preview`, { bookingDate: DAY, bookingTime: "20:45", ...more });
  const ends = async (more: Body, until: string, lostUntil: string | null = null) => {
    expect(await slotOnly(more)).toEqual({
      status: 200,
      body: { tables: [], until, ...none, lostUntil },
    });
    expect((await answer({ bookingTime: "20:45", ...more })).until).toBe(until);
  };
  await ends({}, "22:45");
  const byHand = await book("Hand", { bookingTime: "20:30", until: "23:30" });
  const usual = await book("Usual", { bookingTime: "20:30" });
  await ends({ bookingId: byHand }, "23:30");
  await ends({ bookingId: byHand, bookingTime: "20:30" }, "23:30");
  await ends({ bookingId: byHand, bookingTime: "23:30" }, "01:30", "23:30");
  await ends({ bookingId: usual }, "22:45");
  // A second department: which one is still to be said.
  await seedZone(suite.db, { name: "Bar" });
  expect((await slotOnly({})).body.until).toBe("22:45");
  expect((await slotOnly({ bookingId: randomUUID() })).body.error.code).toBe("booking.not_found");
  expect((await slotOnly({ bookingTime: "02:30" })).body.error.params).toEqual({
    field: "bookingTime",
  });
});

it("leaves alone what an edit leaves out, and counts the booking's own tables as free", async () => {
  const chosen = await book("Chosen", { tables: [tables["6"].id] });
  expect(await answer({ bookingId: chosen, bookingTime: "20:30" })).toEqual({
    tables: [tables["6"]],
    until: "22:30",
    ...none,
  });
  const outside = await book("Outside", { zoneId: terrace.id });
  expect((await answer({ bookingId: outside, bookingTime: "20:30" })).tables).toEqual([tables.T1]);
  expect((await answer({ bookingId: outside, zoneId: null })).tables).toEqual([tables["5"]]);
  expect((await answer({ bookingId: chosen, tables: null })).tables).toEqual([tables["5"]]);
});

it("forgets the old department's zone when an edit names another department, as the save does", async () => {
  const bookingId = await book("Outside", { zoneId: terrace.id });
  const [roof] = await suite.db
    .insert(departments)
    .values({ name: "Roof", tradingName: "Roof" })
    .returning();
  const zone = await seedZone(suite.db, { name: "Roof", departmentId: roof!.id });
  const [row] = await suite.db
    .insert(diningTables)
    .values({ label: "R1", zoneId: zone.id, onFloor: true })
    .returning();
  units = [{ tableIds: [row!.id], zoneId: zone.id, seats: 4, order: 0 }];
  const change = { departmentId: roof!.id, tables: null };
  const shown = await answer({ bookingId, ...change });
  expect(shown).toMatchObject({ tables: [{ id: row!.id, name: "R1" }], problem: null });
  expect((await send("PATCH", `${PATH}/${bookingId}`, slot(change))).status).toBe(204);
  expect(await savedTables(bookingId)).toEqual(shown.tables);
});

it("chooses again for a booking of Waitron's whose time changes, as the save does", async () => {
  const bookingId = await placed("Couple", "6");
  const change = { bookingTime: "20:30" };
  const shown = await answer({ bookingId, ...change });
  expect(shown.tables).toEqual([tables["5"]]);
  expect((await send("PATCH", `${PATH}/${bookingId}`, slot(change))).status).toBe(204);
  expect(await savedTables(bookingId)).toEqual(shown.tables);
});

it("shows the stored tables when an edit changes nothing", async () => {
  const bookingId = await placed("Couple", "6");
  expect((await answer({ bookingId })).tables).toEqual([tables["6"]]);
  expect((await send("PATCH", `${PATH}/${bookingId}`, slot())).status).toBe(204);
  expect(await savedTables(bookingId)).toEqual([tables["6"]]);
});

it.each(["person", "waitron"])("names a booking a %s put at the chosen table", async (by) => {
  const at = { bookingTime: "20:30", until: "23:00" };
  const other = await (by === "person"
    ? book("Ines Prats", { ...at, tables: [tables["4"].id] })
    : placed("Ines Prats", "4", at));
  const body = { partySize: 3, tables: [tables["4"].id] };
  expect(await answer(body)).toEqual({
    tables: [tables["4"]],
    until: "22:00",
    problem: {
      kind: "taken",
      tableName: "4",
      from: "20:30",
      until: "23:00",
      guestName: "Ines Prats",
      free: [tables["6"]],
    },
    alsoBooked: [],
    ...ahead,
  });
  expect(await savedTables(await book("Three", body))).toEqual([tables["4"]]);
  expect(await savedTables(other)).toEqual([tables["4"]]);
});

it("gives no end for a booking at the chosen table that is open ended", async () => {
  await withTransaction(suite.db, (tx) =>
    paintDay(tx, dining.departmentId, DAY, { "20:00-23:30": sittings("20:30") }),
  );
  const at = { bookingTime: "20:30", tables: [tables["4"].id] };
  await book("Ines Prats", at);
  expect((await answer(at)).problem).toMatchObject({
    kind: "taken",
    from: "20:30",
    until: null,
    guestName: "Ines Prats",
  });
});

it("offers a table free without a move, in the taken table's zone before the others", async () => {
  await placed("Couple", "6");
  const free = async (partySize: number) =>
    (await answer({ partySize, tables: [tables["6"].id] })).problem.free;
  // Waitron could free Table 6 for eight by moving the couple, so eight are offered nothing.
  expect(await free(8)).toEqual([]);
  expect(await free(4)).toEqual([tables["4"]]);
  const since = new Date(`${DAY}T19:30+01:00`);
  inUse = [{ tableIds: [tables["4"].id], since, bookingId: null }];
  expect(await free(4)).toEqual([tables.T1]);
});

it("does not call a table taken when one stay ends as the other begins", async () => {
  await book("Before", { bookingTime: "18:00", tables: [tables["4"].id] });
  await book("After", { bookingTime: "22:00", tables: [tables["4"].id] });
  expect(await answer({ tables: [tables["4"].id] })).toEqual({
    tables: [tables["4"]],
    until: "22:00",
    problem: null,
    alsoBooked: [
      { guestName: "Before", time: "18:00", partySize: 2 },
      { guestName: "After", time: "22:00", partySize: 2 },
    ],
    ...ahead,
  });
});

it("names a seated booking, and no guest or end for a party without one", async () => {
  const since = new Date(`${DAY}T19:10+01:00`);
  const choice = { tables: [tables["4"].id] };
  inUse = [{ tableIds: [tables["4"].id], since, bookingId: null }];
  expect((await answer(choice)).problem).toMatchObject({
    kind: "taken",
    from: "19:10",
    until: null,
    guestName: null,
  });
  const bookingId = await book("Lee", { bookingTime: "19:00", ...choice });
  await suite.db.update(bookings).set({ status: "seated" }).where(eq(bookings.id, bookingId));
  inUse = [{ tableIds: [tables["4"].id], since, bookingId }];
  expect(await answer(choice)).toMatchObject({
    problem: { from: "19:00", until: "21:00", guestName: "Lee" },
    alsoBooked: [],
  });
});

it("says when no table is free for the party", async () => {
  expect(await answer({ partySize: 9 })).toEqual({
    tables: [],
    until: "22:00",
    problem: { kind: "none", party: 9, time: "20:00", zones: null },
    alsoBooked: [],
    ...ahead,
  });
});

it("names the zone asked for when it has no table free", async () => {
  expect((await answer({ partySize: 5, zoneId: terrace.id })).problem).toEqual({
    kind: "none",
    party: 5,
    time: "20:00",
    zones: ["Terrace"],
  });
});

const paintZones = (ids: string[] | null) =>
  withTransaction(suite.db, (tx) =>
    paintDay(tx, dining.departmentId, DAY, {
      "13:00-23:30": {
        zones: ids && ids.map((zoneId) => ({ zoneId, sizes: [], walkInTables: 0 })),
      },
    }),
  );

it("names the painted zone when it is full and another zone has a table free", async () => {
  await paintZones([terrace.id]);
  const first = await book("First");
  expect(await savedTables(first)).toEqual([tables.T1]);
  expect(await answer()).toMatchObject({
    tables: [],
    problem: { kind: "none", party: 2, time: "20:00", zones: ["Terrace"] },
  });
  expect(await answer({ zoneId: dining.id })).toMatchObject({
    tables: [tables["5"]],
    problem: null,
  });
  expect((await answer({ partySize: 9, zoneId: dining.id })).problem.zones).toEqual(["Dining"]);
});

it.each([
  ["no zones of their own", null, null],
  ["every zone with tables", ["Terrace", "Garden", "Dining"], null],
  ["two of the three", ["Terrace", "Garden"], ["Garden", "Terrace"]],
  ["only a zone without tables", ["Empty"], ["Empty"]],
])(
  "where the painted hours have %s, names the zones searched unless they are all of them",
  async (_, painted, zones) => {
    const { departmentId } = dining;
    const garden = await seedZone(suite.db, { name: "Garden", departmentId });
    const empty = await seedZone(suite.db, { name: "Empty", departmentId });
    await suite.db.insert(diningTables).values({ label: "G1", zoneId: garden.id, onFloor: true });
    const ids: Record<string, string> = {
      Dining: dining.id,
      Terrace: terrace.id,
      Garden: garden.id,
      Empty: empty.id,
    };
    await paintZones(painted && painted.map((name) => ids[name]!));
    expect((await answer({ partySize: 9 })).problem).toMatchObject({ kind: "none", zones });
  },
);

it("reports no problem in a department without tables", async () => {
  const [bar] = await suite.db
    .insert(departments)
    .values({ name: "Bar", tradingName: "Bar" })
    .returning();
  units = [];
  expect(await answer({ departmentId: bar!.id })).toMatchObject({ tables: [], problem: null });
});

it("reports no problem in a department with only counter tables", async () => {
  const [bar] = await suite.db
    .insert(departments)
    .values({ name: "Bar", tradingName: "Bar" })
    .returning();
  const counter = await seedZone(suite.db, { name: "Counter", departmentId: bar!.id });
  await suite.db.insert(diningTables).values({ label: "B1", zoneId: counter.id, onFloor: true });
  units = [];
  const problem = async () => (await answer({ departmentId: bar!.id })).problem;
  expect(await problem()).toMatchObject({ kind: "none" });
  await suite.db
    .update(floorZones)
    .set({ orderStart: "counter" })
    .where(eq(floorZones.id, counter.id));
  expect(await problem()).toBeNull();
});

it("does not say a table is lacking when an edit arranges nothing", async () => {
  const all = units;
  units = [];
  const bookingId = await book("Waiting");
  units = all;
  expect(await answer({ bookingId })).toMatchObject({ tables: [], problem: null });
});

it("names the first chosen table's earliest clash", async () => {
  await book("Late", { bookingTime: "21:00", tables: [tables["4"].id] });
  await book("Other", { tables: [tables["5"].id] });
  const since = new Date(`${DAY}T19:10+01:00`);
  inUse = [{ tableIds: [tables["4"].id], since, bookingId: null }];
  const problem = async (...ids: string[]) => (await answer({ tables: ids })).problem;
  expect(await problem(tables["4"].id, tables["5"].id)).toMatchObject({
    tableName: "4",
    from: "19:10",
  });
  expect(await problem(tables["5"].id, tables["4"].id)).toMatchObject({
    tableName: "5",
    guestName: "Other",
  });
});

it("leaves a booking out of Also booked when the save moves it to another table", async () => {
  await book("Link", { bookingTime: "21:00", partySize: 4, zoneId: terrace.id });
  const all = units;
  units = all.filter(({ tableIds }) => tableIds[0] !== tables["5"].id);
  const couple = await book("Couple", { bookingTime: "22:00" });
  units = all;
  expect(await savedTables(couple)).toEqual([tables["4"]]);
  const body = { tables: [tables["4"].id] };
  expect(await answer(body)).toMatchObject(none);
  await book("Chosen", body);
  expect(await savedTables(couple)).toEqual([tables["5"]]);
});

it("refuses a chosen table in a zone closed at that time, but not an edit of something else", async () => {
  const bookingId = await book("Outside", { tables: [tables.T1.id] });
  const waitron = await book("Couple");
  core.bookingRoom.closedZones = async (_tx, { at }) =>
    at.toISOString() >= `${DAY}T19:00` ? [{ id: terrace.id, name: "Terrace" }] : [];
  const refusal = {
    status: 400,
    body: {
      error: {
        code: "booking.zone_closed",
        params: { field: "tableId", closedZoneName: "Terrace" },
      },
    },
  };
  const choice = { tables: [tables.T1.id] };
  expect(await preview(choice)).toEqual(refusal);
  expect(await send("POST", PATH, slot({ contactName: "Lee", ...choice }))).toEqual(refusal);
  const edits = [
    [waitron, choice],
    [bookingId, { bookingTime: "20:30" }],
    [bookingId, { bookingDate: "2030-01-06" }],
  ] as const;
  for (const [id, change] of edits) {
    expect(await preview({ bookingId: id, ...change })).toEqual(refusal);
    expect(await send("PATCH", `${PATH}/${id}`, slot(change))).toEqual(refusal);
  }
  expect((await answer({ bookingId, bookingTime: "13:00" })).tables).toEqual([tables.T1]);
  expect((await answer({ bookingId: waitron, bookingTime: "20:30" })).tables).toEqual([
    tables["5"],
  ]);
  const notes = { notes: "Window", contactName: "Outside" };
  expect((await send("PATCH", `${PATH}/${bookingId}`, slot(notes))).status).toBe(204);
  expect(await savedTables(bookingId)).toEqual([tables.T1]);
});

it("names what is closed at the arrival, in the department named or the only one with tables", async () => {
  const [other] = await suite.db
    .insert(departments)
    .values({ name: "Bar", tradingName: "Bar" })
    .returning();
  const bar = await seedZone(suite.db, { name: "Bar", departmentId: other!.id });
  const closed: Record<string, { id: string; name: string }> = {
    [dining.departmentId]: { id: terrace.id, name: "Terrace" },
    [bar.departmentId]: { id: bar.id, name: "Bar" },
  };
  core.bookingRoom.closedZones = async (_tx, { departmentId, at }) =>
    at.toISOString() === `${DAY}T19:00:00.000Z` ? [closed[departmentId]!] : [];
  const table = async (label: string, zoneId: string, onFloor: boolean) =>
    (await suite.db.insert(diningTables).values({ label, zoneId, onFloor }).returning())[0]!.id;
  const away = await table("T2", terrace.id, false);
  const terraceShut = {
    closedTables: expect.arrayContaining([tables.T1.id, away]),
  };
  const open = { closedTables: [] };
  const ask = { departmentId: dining.departmentId };
  expect(await answer(ask)).toMatchObject(terraceShut);
  expect(await answer({ ...ask, bookingTime: "13:00" })).toMatchObject(open);
  const slotOnly = (more?: Body) => answer({ partySize: undefined, ...more });
  expect(await slotOnly()).toMatchObject(terraceShut);
  expect(await slotOnly({ bookingTime: "13:00" })).toMatchObject(open);
  const stool = await table("B1", bar.id, true);
  expect(await slotOnly()).toMatchObject({ until: "22:00", evening: null, past: false, ...open });
  expect(await slotOnly({ departmentId: bar.departmentId })).toMatchObject({
    closedTables: [stool],
  });
});

it("lists the chosen table's other booked and seated bookings of the business day", async () => {
  const at = { tables: [tables["4"].id] };
  // Saved out of order; 01:00 the next morning still belongs to this day.
  await book("Night", { ...at, bookingDate: addDay(DAY, 1), bookingTime: "01:00", partySize: 3 });
  const seated = await book("Lunch", { ...at, bookingTime: "13:00" });
  const cancelled = await book("Cancelled", { ...at, bookingTime: "16:00" });
  await book("Taken", { ...at, bookingTime: "20:30" });
  await book("Elsewhere", { bookingTime: "13:00", tables: [tables["6"].id] });
  await book("Tomorrow", { ...at, bookingDate: addDay(DAY, 1), bookingTime: "13:00" });
  const set = (id: string, status: "seated" | "cancelled") =>
    suite.db.update(bookings).set({ status }).where(eq(bookings.id, id));
  await set(seated, "seated");
  await set(cancelled, "cancelled");
  const reply = await answer(at);
  expect(reply.problem.guestName).toBe("Taken");
  expect(reply.alsoBooked).toEqual([
    { guestName: "Lunch", time: "13:00", partySize: 2 },
    { guestName: "Night", time: "01:00", partySize: 3 },
  ]);
  expect(await answer()).toMatchObject({ tables: [tables["5"]], alsoBooked: [] });
});

it("counts a guest's request at the chosen table as a booking there", async () => {
  const chosen = { tables: [tables["4"].id] };
  const id = await book("Ron", { ...chosen, bookingTime: "13:30" });
  await suite.db.update(bookings).set({ status: "requested" }).where(eq(bookings.id, id));
  expect(await answer(chosen)).toMatchObject({
    problem: null,
    alsoBooked: [{ guestName: "Ron", time: "13:30", partySize: 2 }],
  });
  expect(await answer({ ...chosen, bookingTime: "13:00" })).toMatchObject({
    problem: { kind: "taken", guestName: "Ron" },
  });
  for (const partySize of [2, undefined])
    expect(await preview({ bookingId: id, partySize })).toMatchObject({
      status: 409,
      body: { error: { code: "booking.invalid_transition" } },
    });
});

it("puts five at a chosen table for four without a problem", async () => {
  expect(await answer({ partySize: 5, tables: [tables["4"].id] })).toMatchObject({
    tables: [tables["4"]],
    ...none,
  });
});

it("refuses what a save refuses", async () => {
  const both = { tables: [tables["4"].id, tables.T1.id] };
  const refused = async (more: Body, status: number, error: Body) => {
    const before = await stored();
    expect(await preview(more)).toEqual({ status, body: { error } });
    const { bookingId, ...rest } = more;
    const saved = bookingId
      ? await send("PATCH", `${PATH}/${bookingId as string}`, slot(rest))
      : await send("POST", PATH, slot({ contactName: "Taylor", ...rest }));
    expect(saved).toEqual({ status, body: { error } });
    expect(await stored()).toEqual(before);
  };
  const invalid = (params: Body) => ({ code: "booking.invalid", params });
  await refused({ bookingTime: "02:30" }, 400, invalid({ field: "bookingTime" }));
  await refused({ bookingTime: "01:30", until: "02:30" }, 400, invalid({ field: "until" }));
  await refused({ partySize: 0 }, 400, invalid({ partySize: 0 }));
  await refused({ zoneId: randomUUID() }, 400, invalid({ field: "zoneId" }));
  const zones = {
    code: "booking.tables_in_different_zones",
    params: { field: "tableId", firstTable: "4", secondTable: "T1" },
  };
  await refused(both, 400, zones);
  await refused({ bookingId: await book("Two"), ...both }, 400, zones);
  const tableId = randomUUID();
  await refused({ tables: [tableId] }, 400, { code: "table.not_found", params: { tableId } });
  const bookingId = randomUUID();
  await refused({ bookingId }, 404, { code: "booking.not_found", params: { bookingId } });
  units = [{ tableIds: [tables["4"].id, tables.T1.id], zoneId: dining.id, seats: 12, order: 0 }];
  await refused({ partySize: 12 }, 400, zones);
  core.bookingTableOffLayout = async () => "Winter";
  await refused({ tables: [tables["4"].id] }, 400, {
    code: "booking.table_off_layout",
    params: { field: "tableId", layoutName: "Winter", tableName: "4" },
  });
});

it("refuses a person who may not manage bookings, and a malformed booking id", async () => {
  expect(await preview({}, staff)).toMatchObject({
    status: 403,
    body: { error: { code: "authorization.not_permitted" } },
  });
  expect(await preview({ bookingId: "one" })).toMatchObject({
    status: 400,
    body: { error: { params: { field: "bookingId" } } },
  });
});

it.each([
  ["days away", 48],
  ["under two hours away", 1],
])(
  "finds a booking Waitron placed another table on a plan without its own, %s",
  async (_, hours) => {
    const next = addDay(DAY, 1);
    const bookingId = await placed("Couple", "6");
    const chosen = await book("Chosen", { bookingTime: "13:00", tables: [tables["6"].id] });
    const { arrival } = core.bookingRoom;
    core.bookingRoom.arrival = async (tx, at) =>
      at.date === next
        ? { instant: new Date(Date.now() + hours * 3_600_000), businessDay: next }
        : arrival(tx, at);
    core.bookingTableOffLayout = async (_tx, { tableId, date }) =>
      date === next && tableId === tables["6"].id ? "Winter" : undefined;
    const winter = units.filter((unit) => !unit.tableIds.includes(tables["6"].id));
    core.bookingRoom.read = async (_tx, { arrivals }) => ({
      layoutOf: new Map(
        [...arrivals].map(([id, at]) => [
          id,
          at.toISOString().startsWith(DAY) ? "floor" : "winter",
        ]),
      ),
      layouts: new Map([
        ["floor", { units, tables: [] }],
        ["winter", { units: winter, tables: [] }],
      ]),
      inUse,
    });
    const move = (id: string, more: Body) =>
      send("PATCH", `${PATH}/${id}`, slot({ bookingDate: next, ...more }));
    const offLayout = {
      status: 400,
      body: {
        error: {
          code: "booking.table_off_layout",
          params: { field: "tableId", layoutName: "Winter", tableName: "6" },
        },
      },
    };

    expect((await answer({ bookingId, bookingDate: next })).tables).toEqual([tables["5"]]);
    expect((await move(bookingId, {})).status).toBe(204);
    expect(await savedTables(bookingId)).toEqual([tables["5"]]);

    expect(await preview({ bookingId: chosen, bookingDate: next })).toEqual(offLayout);
    expect(await move(chosen, {})).toEqual(offLayout);
    const choice = { tables: [tables["6"].id] };
    expect(await preview({ bookingId, bookingDate: next, ...choice })).toEqual(offLayout);

    const large = { bookingTime: "16:00", partySize: 8 };
    const eight = await book("Eight", large);
    expect(await savedTables(eight)).toEqual([tables["6"]]);
    expect(await answer({ bookingId: eight, bookingDate: next, ...large })).toMatchObject({
      tables: [],
      problem: { kind: "none", party: 8 },
    });
    expect((await move(eight, large)).status).toBe(204);
    expect(await savedTables(eight)).toEqual([]);
  },
);
