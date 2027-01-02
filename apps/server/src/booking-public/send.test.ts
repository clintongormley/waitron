import { randomUUID } from "node:crypto";
import {
  bookings,
  bookingTables,
  BOOKINGS_GUEST_SAVES as saves,
  ONLINE_BOOKING_SETTINGS,
} from "@waitron/bookings";
import { offerArea } from "@waitron/bookings/testing/booking-slot.js";
import { at, businessDay, oneTable } from "@waitron/bookings/testing/one-table.js";
import {
  departments,
  readSettings,
  saveSettings,
  serviceCommands,
  withTransaction,
} from "@waitron/db";
import { seedVenue, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { BookingAsk, BookingTime, GuestBooking, OfferedBookingTime } from "@waitron/module";
import { ALLERGEN_CODES } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runServiceCommand } from "../parties.js";
import { createBookingKey } from "./key.js";
import {
  bookingShape,
  cancelBooking,
  changeBooking,
  placeBooking,
  readBooking,
  type GuestBookingDeps,
} from "./send.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const refused = (status: number, code: string, params: object = {}) => ({
  status,
  error: { code, params },
});
const badField = (field: string) => refused(400, "request.invalid", { field });

let floor: Awaited<ReturnType<typeof oneTable>>;
let deps: GuestBookingDeps;

const storeSettings = (doc: Parameters<typeof ONLINE_BOOKING_SETTINGS.parse>[0]) =>
  withTransaction(suite.db, async (tx) => {
    const { revision: expectedRevision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
    const parsed = ONLINE_BOOKING_SETTINGS.parse(doc);
    if (!parsed.ok) throw new Error(parsed.field);
    const change = { doc: parsed.doc, expectedRevision, personId: null };
    await saveSettings(tx, ONLINE_BOOKING_SETTINGS, change);
  });

beforeEach(async () => {
  vi.setSystemTime(at("12:00"));
  await seedVenue(suite.db, { timeZone: "Europe/Madrid" });
  await seedVenueSettings(suite.db, {
    contentLanguages: ["es", "en"],
    defaultContentLanguage: "es",
    privacyNoticeUrl: "https://example.test/privacy",
  });
  floor = await withTransaction(suite.db, oneTable);
  await withTransaction(suite.db, (tx) =>
    offerArea(tx, floor.ask.departmentId, floor.zoneId, businessDay),
  );
  await storeSettings({
    [floor.ask.departmentId]: {
      enabled: true,
      address: "sol",
      opens: { kind: "daily", days: 60 },
      lastBookingMinutes: 60,
      lastChangeMinutes: 120,
      lateMinutes: 15,
      message: {},
    },
  });
  deps = {
    db: suite.db,
    ring: { current: { version: 1, key: Buffer.alloc(32, 7) } },
    saves,
    room: floor.room,
    core: { describeAdvances: async () => [] },
    offer: async (_tx, _room, { date, time }) => ({
      date,
      time,
      businessDay: date,
      zoneIds: [floor.zoneId],
      stays: false,
      until: "20:30",
      untilAt: at("20:30"),
      asks: null,
      asksLimit: null,
    }),
    serving: () => true,
    now: () => new Date(),
    log: vi.fn(),
  };
});
afterEach(() => {
  vi.useRealTimers();
});

const request = (over: Record<string, unknown> = {}) => ({
  submissionId: randomUUID() as string,
  kind: "booking",
  address: "sol",
  party: 4,
  zone: floor.zoneId,
  date: businessDay,
  time: "19:00",
  name: "Laura Vega",
  phone: "+34 600 000 002",
  email: "laura@example.com",
  allergens: ["nuts"],
  note: "A birthday",
  language: "en",
  ...over,
});
const send = (body: unknown, over: Partial<GuestBookingDeps> = {}) =>
  placeBooking({ ...deps, ...over }, body);
/** The offer of a time that staff must accept. */
const asking =
  (asks: BookingAsk): GuestBookingDeps["offer"] =>
  async (...args) => ({ ...((await deps.offer(...args)) as OfferedBookingTime), ...asks });
async function placed(body: unknown = request()) {
  const reply = await send(body);
  if ("error" in reply) throw new Error(JSON.stringify(reply));
  return reply;
}
const stored = () => suite.db.select().from(bookings);
const nothingStored = async () => {
  expect(await stored()).toEqual([]);
  expect(await suite.db.select().from(serviceCommands)).toEqual([]);
};
/** Another guest's booking, waiting for the only table. */
const waiting = async (time = "19:00") => {
  const id = await withTransaction(suite.db, () => floor.book(time, "booked"));
  await suite.db.update(bookings).set({ email: "ann@example.com" }).where(eq(bookings.id, id));
  return id;
};

/** What a full time is answered with, from a reading that also holds what no guest may see. */
function alternativesTo() {
  const time: BookingTime = {
    businessDay,
    date: businessDay,
    time: "20:30",
    zoneIds: [floor.zoneId],
    until: "22:00",
    open_ended: false,
    asks: null,
    asksLimit: null,
    sitting: false,
    part: "evening",
    period: "Dinner",
  };
  const zones = [{ id: "terrace", name: "Terrace" }];
  const alternatives = vi.fn(async () => ({
    times: [{ ...time, tableIds: ["12"] }],
    zones: zones.map((zone) => ({ ...zone, seats: 40 })),
  }));
  return { saves: { ...saves, alternatives }, alternatives, params: { times: [time], zones } };
}

/** What `work` answers when the box stops serving while it waits for the write lock. */
async function stoppedWhileWaiting<T>(work: (serving: () => boolean) => Promise<T>) {
  let serving = true;
  let release!: () => void;
  let held!: () => void;
  const holding = new Promise<void>((resolve) => (held = resolve));
  const blocker = withTransaction(suite.db, () => {
    held();
    return new Promise<void>((resolve) => (release = resolve));
  });
  await holding;
  const reply = Promise.resolve().then(() => work(() => serving));
  await new Promise((resolve) => setImmediate(resolve));
  serving = false;
  release();
  const [answered] = await Promise.all([reply, blocker]);
  return answered;
}

describe("a guest's booking", () => {
  it("is stored as typed, on one line, and answered without the guest's details", async () => {
    const { key, booking } = await placed(
      request({ name: " Laura\r\n\tVega ", email: " laura@example.com ", note: " A birthday " }),
    );
    expect(await stored()).toMatchObject([
      {
        source: "online",
        status: "booked",
        departmentId: floor.ask.departmentId,
        wantedZoneId: floor.zoneId,
        partySize: 4,
        contactName: "Laura Vega",
        contactPhone: "+34 600 000 002",
        email: "laura@example.com",
        allergens: ["nuts"],
        notes: "A birthday",
        language: "en",
      },
    ]);
    expect(booking).toMatchObject({
      status: "booked",
      changeUntil: at("17:00").toISOString(),
    });
    expect(await readBooking(deps, key)).toEqual(booking);
  });

  it.each<[string, unknown[]]>([
    [
      "submissionId",
      [
        undefined,
        "x",
        "5B0E6C1E-6D0A-4F6E-9F0C-2F4A5B8F3C11",
        "5b0e6c1e-6d0a-1f6e-9f0c-2f4a5b8f3c11",
        "5b0e6c1e-6d0a-7f6e-9f0c-2f4a5b8f3c11",
        "5b0e6c1e-6d0a-4f6e-cf0c-2f4a5b8f3c11",
        "00000000-0000-0000-0000-000000000000",
        "5b0e6c1e-6d0a-4f6e-9f0c-2f4a5b8f3c11\n",
      ],
    ],
    ["kind", [undefined, null, "table", "Booking", 1]],
    ["address", [undefined, 1]],
    ["party", [undefined, 0, 1000, 2.5, "4"]],
    ["zone", ["terrace", 1, randomUUID()]],
    ["date", [undefined, "2027-02-30", "2027-1-8", 20270108]],
    ["time", [undefined, "24:00", "19:60", "9:00", "19:00:00"]],
    ["name", [undefined, " \n ", "𠮷".repeat(101)]],
    ["phone", [undefined, "", "12345", "call me", "123456".padEnd(41, "-")]],
    ["email", [undefined, "", "laura", "a".repeat(309) + "@example.com"]],
    ["allergens", [undefined, "nuts", ["pollen"], ["nuts", "nuts"], [1]]],
    ["note", [1, "𠮷".repeat(501)]],
    ["language", [undefined, "de", "e n", 1]],
    ["id", [randomUUID()]],
    ["bookingId", [randomUUID()]],
    ["key", ["a.b"]],
  ])("is refused by the name of its field: %s", async (field, values) => {
    for (const value of values)
      expect(await send(request({ [field]: value })), String(value)).toEqual(badField(field));
    await nothingStored();
  });

  it("is refused as a whole when it is no object", async () => {
    for (const value of [null, [], "x"]) expect(await send(value)).toEqual(badField("body"));
  });

  it.each<[string, () => Record<string, unknown>, object]>([
    [
      "the longest texts, every allergen and a full party",
      () => ({
        party: 999,
        name: "𠮷".repeat(100),
        phone: "123456".padEnd(40, "-"),
        email: "a".repeat(308) + "@example.com",
        note: "𠮷".repeat(500),
        allergens: [...ALLERGEN_CODES],
      }),
      { partySize: 999, allergens: [...ALLERGEN_CODES], notes: "𠮷".repeat(500) },
    ],
    [
      "one guest, anywhere, with no allergy and no note",
      () => ({ party: 1, zone: undefined, allergens: [], note: undefined, language: "es" }),
      { partySize: 1, wantedZoneId: null, allergens: [], notes: null, language: "es" },
    ],
    ["an empty note", () => ({ note: "  " }), { notes: null }],
  ])("is served with %s", async (_, over, row) => {
    floor.units[0]!.seats = 999;
    await placed(request(over()));
    expect(await stored()).toMatchObject([row]);
  });

  it("takes no allergens while the venue has no privacy page, and the rest as before", async () => {
    await seedVenueSettings(suite.db, { privacyNoticeUrl: null });
    const body = request();
    expect(await send(body)).toEqual(badField("allergens"));
    await nothingStored();
    const { key } = await placed({ ...body, allergens: [] });
    expect(await stored()).toMatchObject([
      { allergens: [], notes: "A birthday", contactPhone: "+34 600 000 002" },
    ]);
    // Staff can have typed an allergy since.
    await suite.db.update(bookings).set({ allergens: ["milk"] });
    const move = { party: 4, zone: floor.zoneId, date: businessDay, time: "19:15" };
    expect(await changeBooking(deps, key, move)).toMatchObject({ time: "19:15" });
    expect(await stored()).toMatchObject([{ bookingTime: "19:15:00", allergens: ["milk"] }]);
  });

  it("answers a repeat of a booking with allergens after the privacy page is gone", async () => {
    const body = request();
    const first = await placed(body);
    await seedVenueSettings(suite.db, { privacyNoticeUrl: null });
    expect(await placed(body)).toEqual(first);
  });

  it("has its submissionId alone checked without the database, as it could be a repeat", async () => {
    expect(await bookingShape(request({ party: 0 }))).toBeUndefined();
    expect(await bookingShape(request({ submissionId: "x" }))).toEqual(badField("submissionId"));
    expect(await bookingShape(null)).toEqual(badField("body"));
  });

  it("is made once, with the same key, however often it is sent", async () => {
    const body = request();
    const first = await placed(body);
    expect(await placed(body)).toEqual(first);
    await cancelBooking(deps, first.key, {});
    expect(await placed(body)).toMatchObject({ key: first.key, booking: { status: "cancelled" } });
    expect(await stored()).toHaveLength(1);
  });

  it.each<[string, (body: Record<string, unknown>) => Record<string, unknown>]>([
    ["another party", (body) => ({ ...body, party: 2 })],
    ["the other kind", (body) => ({ ...body, kind: "request" })],
    ["an address with no bookings", (body) => ({ ...body, address: "luna" })],
    ["a wrong and an unknown field", (body) => ({ ...body, phone: 1, extra: true })],
    ["nothing else", ({ submissionId }) => ({ submissionId })],
  ])("is answered again, and not made again, when its id comes with %s", async (_, repeat) => {
    const body = request();
    const first = await placed(body);
    const before = await stored();
    expect(await placed(repeat(body))).toEqual(first);
    expect(await stored()).toEqual(before);
    expect(await send(repeat({ ...body, submissionId: "x" }))).toEqual(badField("submissionId"));
  });

  it("answers only for its own exact id, and never for a guest's order", async () => {
    const { key } = await placed();
    const body = request();
    await withTransaction(suite.db, (tx) =>
      runServiceCommand(tx, { kind: "guest" }, body.submissionId, "guest.send", {}, async () => ({
        bookingId: "an order",
      })),
    );
    expect((await placed({ ...body, zone: undefined, time: "21:30" })).key).not.toBe(key);
    expect(await stored()).toHaveLength(2);
  });

  it("becomes a request only when the guest sends one, with the same id", async () => {
    const asks = { asks: "partySize", asksLimit: 3 } as const;
    const offer = asking(asks);
    const body = request();
    expect(await send(body, { offer })).toEqual(refused(409, "booking.asks_staff", asks));
    await nothingStored();
    const asked = await send({ ...body, kind: "request" }, { offer });
    expect(asked).toMatchObject({ booking: { status: "requested" } });
    expect(await send(body, { offer })).toEqual(asked);
    expect(await stored()).toMatchObject([asks]);
  });

  it("is made once when it is sent twice at the same moment", async () => {
    const body = request();
    const [first, second] = await Promise.all([placed(body), placed(body)]);
    expect(second).toEqual(first);
    expect(await stored()).toHaveLength(1);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["its link has ended", async () => vi.setSystemTime(new Date("2027-01-10T12:00:00Z"))],
    ["the guest's details are erased", () => suite.db.update(bookings).set({ email: null })],
  ])("is not read by sending it again once %s, nor made again", async (_, end) => {
    const body = request();
    await placed(body);
    await end();
    for (let sent = 0; sent < 2; sent++)
      expect(await send(body)).toEqual(refused(410, "booking.link_ended"));
    expect(await stored()).toHaveLength(1);
  });

  it("can be sent again with the same id once refused", async () => {
    const body = request();
    expect(await send(body, { offer: async () => "paused" })).toEqual(
      refused(409, "booking.paused"),
    );
    await nothingStored();
    await placed(body);
  });

  it("is refused at an address with no bookings", async () => {
    expect(await send(request({ address: "luna" }))).toEqual(refused(404, "booking.not_offered"));
    await nothingStored();
  });

  it("gets the last table when two are sent at once, and the other is told it is full", async () => {
    const [first, second] = await Promise.all([send(request()), send(request())]);
    expect(first).toHaveProperty("key");
    expect(second).toEqual(refused(409, "booking.full", { times: [], zones: [] }));
    expect(await stored()).toHaveLength(1);
  });

  it("is told what else is free when it is full, and is booked with the same id once it can be", async () => {
    const { key } = await placed();
    const body = request();
    const found = alternativesTo();
    expect(await send(body, { saves: found.saves })).toEqual(
      refused(409, "booking.full", found.params),
    );
    expect(await stored()).toHaveLength(1);
    await cancelBooking(deps, key, {});
    expect(await placed(body)).toMatchObject({ booking: { status: "booked" } });
  });

  it("keeps no submissionId, which would open the booking", async () => {
    const body = request();
    await placed(body);
    const kept = await suite.db.select().from(serviceCommands);
    expect(kept).toHaveLength(1);
    expect(JSON.stringify(kept)).not.toContain(body.submissionId);
  });

  it("names the venue, also once its department is deleted", async () => {
    const { departmentId } = floor.ask;
    const own = eq(departments.id, departmentId);
    const phone = "922 123 456";
    await suite.db.update(departments).set({ receiptText: { phone } }).where(own);
    const { key, booking } = await placed();
    expect(booking.venue).toEqual({
      name: expect.any(String),
      phone,
      address: null,
      timeZone: "Europe/Madrid",
    });
    expect(booking).not.toHaveProperty("departmentId");
    const bar = { name: "Bar", tradingName: "Bar" };
    const [other] = await suite.db.insert(departments).values(bar).returning();
    await storeSettings({
      [other!.id]: {
        enabled: true,
        address: "bar",
        opens: { kind: "daily", days: 60 },
        lastBookingMinutes: 60,
        lastChangeMinutes: 120,
        lateMinutes: 15,
        message: {},
      },
    });
    await suite.db.update(departments).set({ active: false }).where(own);
    expect(await readBooking(deps, key)).toMatchObject({ address: "bar", venue: booking.venue });
  });

  it("is not stored by a box that stopped serving while it waited", async () => {
    expect(await stoppedWhileWaiting((serving) => send(request(), { serving }))).toEqual(
      refused(503, "venue.unavailable"),
    );
    await nothingStored();
  });

  it("passes on a failure it has no answer for", async () => {
    const offer = async () => Promise.reject(new Error("broken"));
    await expect(send(request(), { offer })).rejects.toThrow("broken");
  });
});

describe("a guest's key", () => {
  const status = async (id: string) =>
    (await stored()).find((booking) => booking.id === id)?.status;
  const idOf = async () => (await stored())[0]!.id;
  const move = (over: Record<string, unknown> = {}) => ({
    party: 3,
    zone: floor.zoneId,
    date: businessDay,
    time: "19:15",
    ...over,
  });

  it("reads and cancels its own booking and no other", async () => {
    const { key } = await placed();
    const id = await idOf();
    const other = await waiting();
    const otherKey = await withTransaction(suite.db, (tx) =>
      createBookingKey(tx, deps.ring, other),
    );
    expect(await readBooking(deps, key)).toMatchObject({ name: "Laura Vega" });
    expect(await readBooking(deps, otherKey)).toMatchObject({ name: "Taylor" });
    for (const field of ["id", "bookingId", "key"])
      expect(await cancelBooking(deps, key, { [field]: other })).toEqual(badField(field));
    expect(await cancelBooking(deps, key, null)).toEqual(badField("body"));
    expect(await status(id)).toBe("booked");
    expect(await cancelBooking(deps, key, {})).toMatchObject({
      name: "Laura Vega",
      status: "cancelled",
    });
    expect(await status(other)).toBe("booked");
  });

  it("shows a guest no other field of what is stored", async () => {
    const { key, booking } = await placed();
    const read: typeof saves.read = async (...args) => {
      const found = (await saves.read(...args))!;
      return { ...found, internalNote: "VIP", zone: { ...found.zone!, seats: 40 } };
    };
    expect(await readBooking({ ...deps, saves: { ...saves, read } }, key)).toEqual(booking);
  });

  it("is refused when it is not ours or has ended", async () => {
    const { key } = await placed();
    const changed = "A".repeat(22) + key.slice(22);
    for (const act of [
      (k: string) => readBooking(deps, k),
      (k: string) => changeBooking(deps, k, move()),
      (k: string) => cancelBooking(deps, k, {}),
    ]) {
      vi.setSystemTime(at("12:00"));
      expect(await act(changed)).toEqual(refused(401, "pass.invalid"));
      vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
      expect(await act(key)).toEqual(refused(410, "booking.link_ended"));
    }
    expect(await status(await idOf())).toBe("booked");
  });

  it("finds nothing, and does nothing, while no department has an address", async () => {
    const { key } = await placed();
    await storeSettings({});
    const before = await stored();
    for (const act of [
      () => readBooking(deps, key),
      () => changeBooking(deps, key, move()),
      () => cancelBooking(deps, key, {}),
    ])
      expect(await act()).toEqual(refused(404, "booking.not_offered"));
    expect(await stored()).toEqual(before);
    await suite.db.update(bookings).set({ status: "seated" });
    expect(await cancelBooking(deps, key, {})).toEqual(refused(404, "booking.not_offered"));
  });

  it("changes its own booking and no other, and answers the same change the same", async () => {
    const { key, booking } = await placed();
    const other = await waiting();
    const others = async () => (await stored()).find(({ id }) => id === other);
    const before = await others();
    const changed = await changeBooking(deps, key, move({ zone: undefined }));
    expect(changed).toEqual({
      ...booking,
      party: 3,
      zone: null,
      time: "19:15",
      arrivesAt: at("19:15").toISOString(),
      changeUntil: at("17:15").toISOString(),
    });
    expect(await readBooking(deps, key)).toEqual(changed);
    const arrange = vi.fn(saves.arrange);
    const again = { ...deps, saves: { ...saves, arrange } };
    expect(await changeBooking(again, key, move({ zone: undefined }))).toEqual(changed);
    expect(arrange).not.toHaveBeenCalled();
    expect(await others()).toEqual(before);
  });

  it("changes nothing for a body with a wrong or unknown field", async () => {
    const { key } = await placed();
    const before = await stored();
    for (const [field, value] of [
      ["party", undefined],
      ["zone", "terrace"],
      ["zone", randomUUID()],
      ["date", "2027-02-30"],
      ["time", undefined],
      ["bookingId", randomUUID()],
      ["name", "Ann"],
    ] as const)
      expect(await changeBooking(deps, key, move({ [field]: value })), field).toEqual(
        badField(field),
      );
    expect(await changeBooking(deps, key, null)).toEqual(badField("body"));
    expect(await stored()).toEqual(before);
  });

  it("is told why its booking stays as it was", async () => {
    const { key } = await placed();
    const before = await stored();
    const asks = { asks: "notice", asksLimit: 24 } as const;
    expect(await changeBooking({ ...deps, offer: asking(asks) }, key, move())).toEqual(
      refused(409, "booking.asks_staff", asks),
    );
    vi.setSystemTime(at("17:00"));
    expect(await changeBooking(deps, key, move())).toEqual(refused(409, "booking.not_changeable"));
    expect(await stored()).toEqual(before);
  });

  it("is told what else is free, its own table too, when the time it asks for is full", async () => {
    const { key } = await placed();
    const before = await stored();
    const found = alternativesTo();
    const full = { ...deps, saves: found.saves, offer: async () => "full" as const };
    expect(await changeBooking(full, key, move())).toEqual(
      refused(409, "booking.full", found.params),
    );
    const { zone: zoneId, ...to } = move();
    expect(found.alternatives).toHaveBeenCalledWith(
      expect.anything(),
      floor.room,
      { ...to, zoneId, departmentId: floor.ask.departmentId, changing: before[0]!.id },
      at("12:00"),
    );
    expect(await stored()).toEqual(before);
  });

  it("gives the table a later time frees to a booking that waits", async () => {
    const { key } = await placed();
    const id = await idOf();
    const other = await waiting("18:30");
    const offer: GuestBookingDeps["offer"] = async (_tx, _room, { date, time }) => ({
      date,
      time,
      businessDay: date,
      zoneIds: [floor.zoneId],
      stays: false,
      until: "23:00",
      untilAt: at("23:00"),
      asks: null,
      asksLimit: null,
    });
    expect(await changeBooking({ ...deps, offer }, key, move({ time: "21:30" }))).toMatchObject({
      time: "21:30",
    });
    const tables = await suite.db.select().from(bookingTables);
    expect(new Map(tables.map((table) => [table.bookingId, table.tableId]))).toEqual(
      new Map([
        [id, floor.id],
        [other, floor.id],
      ]),
    );
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("gives the freed table to a booking that waits, and answers a second cancel the same", async () => {
    const { key } = await placed();
    const other = await waiting();
    const tables = () => suite.db.select().from(bookingTables);
    const cancelled = (await cancelBooking(deps, key, {})) as GuestBooking;
    expect(cancelled.status).toBe("cancelled");
    expect((await tables()).filter((table) => table.bookingId === other)).toMatchObject([
      { tableId: floor.id },
    ]);
    expect(deps.log).not.toHaveBeenCalled();
    expect(await cancelBooking(deps, key, {})).toEqual(cancelled);
  });

  it("is not cancelled once its guests have sat down", async () => {
    const { key } = await placed();
    await suite.db.update(bookings).set({ status: "seated" });
    expect(await cancelBooking(deps, key, {})).toEqual(refused(409, "booking.not_cancellable"));
    expect(await status(await idOf())).toBe("seated");
  });

  it.each<[string, (over: GuestBookingDeps, key: string) => Promise<unknown>]>([
    ["cancels", (over, key) => cancelBooking(over, key, {})],
    ["changes", (over, key) => changeBooking(over, key, move())],
  ])("%s nothing on a box that stopped serving while it waited", async (_, act) => {
    const { key } = await placed();
    const before = await stored();
    expect(await stoppedWhileWaiting((serving) => act({ ...deps, serving }, key))).toEqual(
      refused(503, "venue.unavailable"),
    );
    expect(await stored()).toEqual(before);
  });
});
