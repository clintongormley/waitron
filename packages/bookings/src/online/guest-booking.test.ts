import { randomUUID } from "node:crypto";
import {
  departments,
  diningTables,
  floorZones,
  outgoingMail,
  readSettings,
  saveSettings,
  subscribeToChanges,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedNode, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { BookingRoom, CheckOffer, GuestTimeAsk, OfferedBookingTime } from "@waitron/module";
import { decimal } from "@waitron/shared";
import { asc, eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { getBooking, recordBookingAdvance } from "../bookings.js";
import { bookings, bookingTables } from "../schema/bookings.js";
import { offerArea, paintDay, seedBooking } from "../testing/booking-slot.js";
import { fakeCore } from "../testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { at, businessDay, oneTable } from "../testing/one-table.js";
import { BOOKINGS_GUEST_SAVES as saves } from "./guest-booking.js";
import { ONLINE_BOOKING_SETTINGS, type OnlineBookingSettings } from "./settings.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
const core = fakeCore({ nodeId: "unused" }).bookingAdvances;
const now = at("12:00");

const guest = {
  name: "Laura Vega",
  phone: "+34 600 000 002",
  email: "laura@example.com",
  allergens: ["nuts" as const],
  note: "A birthday",
  language: "en",
};

const offers =
  (over: Partial<OfferedBookingTime> = {}): CheckOffer =>
  async (tx, _room, { date, time, zoneId, changing }) => ({
    date,
    time,
    businessDay: date,
    zoneIds: zoneId
      ? [zoneId]
      : (await tx.select({ id: floorZones.id }).from(floorZones)).map(({ id }) => id),
    stays: changing !== undefined,
    until: "20:30",
    untilAt: at("20:30"),
    asks: null,
    asksLimit: null,
    ...over,
  });

async function venue(tx: Transaction) {
  await seedVenue(tx, { timeZone: "Europe/Madrid" });
  const fixture = await oneTable(tx);
  const { departmentId } = fixture.ask;
  await offerArea(tx, departmentId, fixture.zoneId, businessDay);
  const settings = async (doc: Record<string, Partial<OnlineBookingSettings>>) => {
    const { revision: expectedRevision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
    const standard: OnlineBookingSettings = {
      enabled: true,
      opens: { kind: "daily", days: 60 },
      lastBookingMinutes: 60,
      lastChangeMinutes: 120,
      lateMinutes: 15,
      message: {},
    };
    const full = Object.entries(doc).map(([id, over]) => [id, { ...standard, ...over }]);
    await saveSettings(tx, ONLINE_BOOKING_SETTINGS, {
      doc: Object.fromEntries(full),
      expectedRevision,
      personId: null,
    });
  };
  await settings({ [departmentId]: { address: "sol" } });
  const addBar = async () => {
    const values = { name: "Bar", tradingName: "Bar" };
    const [bar] = await tx.insert(departments).values(values).returning();
    return bar!.id;
  };
  const ask = {
    departmentId,
    party: 4,
    zoneId: fixture.zoneId,
    date: businessDay,
    time: "19:00",
    guest,
  };
  const save = (
    offer: CheckOffer = offers(),
    over: Partial<GuestTimeAsk & { kind: "booking" | "request" }> = {},
  ) => saves.book(tx, { ...ask, kind: "booking", ...over }, offer, fixture.room, now);
  const set = (id: string, values: Partial<typeof bookings.$inferInsert>) =>
    tx.update(bookings).set(values).where(eq(bookings.id, id));
  const status = async (id: string) => (await getBooking(tx, id))?.status;
  const change = (
    id: string,
    over: Partial<GuestTimeAsk>,
    { offer = offers(), moment = now } = {},
  ) => {
    const { party, zoneId, date, time } = { ...ask, ...over };
    const to = { party, zoneId, date, time };
    return saves.change(tx, id, to, offer, fixture.room, moment);
  };
  const addTable = async (label: string, seats: number, zoneId = fixture.zoneId) => {
    const [table] = await tx.insert(diningTables).values({ zoneId, label }).returning();
    fixture.units.push({ tableIds: [table!.id], zoneId, seats, order: fixture.units.length });
    return table!.id;
  };
  const tablesOf = async (id: string) => (await getBooking(tx, id))?.tables.map((t) => t.name);
  const sitAt = (bookingId: string, tableId: string) =>
    tx.insert(bookingTables).values({ bookingId, tableId, position: 0 });
  return { ...fixture, save, set, status, change, addTable, tablesOf, sitAt, settings, addBar };
}

const inVenue = (run: (v: Awaited<ReturnType<typeof venue>>, tx: Transaction) => Promise<void>) =>
  withTransaction(suite.db, async (tx) => run(await venue(tx), tx));

function idOf(saved: Awaited<ReturnType<typeof saves.book>>): string {
  if (typeof saved === "string" || !("id" in saved)) throw new Error(JSON.stringify(saved));
  return saved.id;
}

describe("book", () => {
  it.each([
    ["booking", null, null, "booked"],
    ["request", null, null, "booked"],
    ["request", "partySize", 3, "requested"],
    ["request", "notice", 24, "requested"],
    ["request", "always", null, "requested"],
  ] as const)("stores a %s when staff are asked for %s", (kind, asks, asksLimit, status) =>
    inVenue(async ({ save, id: tableId, zoneId, ask }, tx) => {
      const id = idOf(await save(offers({ asks, asksLimit }), { kind }));
      expect(await getBooking(tx, id)).toMatchObject({
        status,
        asks,
        asksLimit,
        answeredBy: null,
        source: "online",
        createdBy: null,
        chosenBy: "waitron",
        departmentId: ask.departmentId,
        wantedZoneId: zoneId,
        businessDay,
        bookingDate: businessDay,
        bookingTime: "19:00:00",
        arrivesAt: at("19:00").toISOString(),
        untilAt: at("20:30").toISOString(),
        untilSet: false,
        openEnded: false,
        partySize: 4,
        contactName: guest.name,
        contactPhone: guest.phone,
        email: guest.email,
        allergens: guest.allergens,
        notes: guest.note,
        language: guest.language,
        tables: [{ id: tableId }],
      });
    }),
  );

  it.each([
    ["partySize", 3],
    ["always", null],
  ] as const)("stores no booking that staff must accept for %s", (asks, asksLimit) =>
    inVenue(async ({ save }, tx) => {
      expect(await save(offers({ asks, asksLimit }))).toEqual({ asksStaff: { asks, asksLimit } });
      expect(await tx.select().from(bookings)).toEqual([]);
    }),
  );

  it("asks the offer about the time, and keeps the table for the rest of the service", () =>
    inVenue(async ({ save, room }, tx) => {
      const asked: unknown[] = [];
      const read = vi.spyOn(room, "read");
      const id = idOf(
        await save(async (...args) => {
          asked.push(args);
          return offers({ until: null, untilAt: at("23:45") })(...args);
        }),
      );
      expect(asked).toEqual([
        [tx, room, expect.objectContaining({ party: 4, date: businessDay, time: "19:00" }), now],
      ]);
      expect(read).toHaveBeenCalledWith(tx, expect.objectContaining({ now }));
      expect(await getBooking(tx, id)).toMatchObject({
        openEnded: true,
        untilAt: at("23:45").toISOString(),
      });
      expect(await saves.read(tx, id, now, core)).toMatchObject({
        until: null,
        untilAt: null,
        open_ended: true,
      });
    }));

  it("stores nothing when the offer refuses", () =>
    inVenue(async ({ save }, tx) => {
      expect(await save(async () => "paused")).toBe("paused");
      expect(await tx.select().from(bookings)).toEqual([]);
    }));

  it("stores nothing when no table is left, though the caller's transaction goes on", async () => {
    let first = "";
    await inVenue(async ({ save }) => {
      first = idOf(await save());
      expect(await save()).toBe("full");
    });
    expect(await suite.db.select({ id: bookings.id }).from(bookings)).toEqual([{ id: first }]);
    expect(await suite.db.select().from(bookingTables)).toHaveLength(1);
  });

  it.each(["free", "taken"])(
    "keeps to the area offered, its table %s, and not to the one kept for walk-ins",
    (terraceTable) =>
      inVenue(async ({ save, set, book, addTable, tablesOf, sitAt, zoneId, ask }, tx) => {
        const { id: terrace } = await seedZone(tx, {
          name: "Terrace",
          departmentId: ask.departmentId,
        });
        const outside = await addTable("14", 6, terrace);
        await paintDay(tx, ask.departmentId, businessDay, {
          "13:00-23:30": {
            zones: [
              { zoneId, sizes: [], walkInTables: 1 },
              { zoneId: terrace, sizes: [], walkInTables: 0 },
            ],
          },
        });
        const offer = offers({ zoneIds: [terrace] });
        if (terraceTable === "free") {
          const id = idOf(await save(offer, { zoneId: null }));
          expect((await getBooking(tx, id))?.wantedZoneId).toBeNull();
          expect(await tablesOf(id)).toEqual(["14"]);
          return;
        }
        const other = await book("19:00");
        await set(other, { source: "online" });
        await sitAt(other, outside);
        expect(await save(offer, { zoneId: null })).toBe("full");
        expect(await tx.select({ id: bookings.id }).from(bookings)).toEqual([{ id: other }]);
        expect(await tablesOf(other)).toEqual(["14"]);
      }),
  );

  it("finds the table in one area that a search through all of them misses", () =>
    inVenue(async ({ save, tablesOf, sitAt, room, zoneId: terrace, ask, createdBy }, tx) => {
      const { departmentId } = ask;
      const { id: garden } = await seedZone(tx, { name: "Garden", departmentId });
      const figures = [
        ["T1", 4, ["T2"]],
        ["G1", 4, []],
        ["T2", 4, ["T1", "T3"]],
        ["T3", 8, ["T2", "T4"]],
        ["G2", 6, ["G3"]],
        ["T4", 4, ["T3"]],
        ["G3", 6, ["G2"]],
      ] as const;
      const ids = new Map<string, string>();
      for (const [label] of figures) {
        const zoneId = label.startsWith("T") ? terrace : garden;
        const [table] = await tx.insert(diningTables).values({ zoneId, label }).returning();
        ids.set(label, table!.id);
      }
      const tables = figures.map(([label, seats, across], order) => ({
        id: ids.get(label)!,
        zoneId: label.startsWith("T") ? terrace : garden,
        seats,
        lostPerSide: 1,
        moveable: true,
        order,
        beside: { across: across.map((other) => ids.get(other)!), down: [] },
      }));
      const read: BookingRoom["read"] = async (_, { arrivals }) => ({
        layoutOf: new Map([...arrivals.keys()].map((key) => [key, "front"])),
        layouts: new Map([["front", { units: [], tables }]]),
        inUse: [],
      });
      vi.spyOn(room, "read").mockImplementation(read);
      for (const [id, partySize, time, until, label] of [
        ["two", 2, "17:45", "19:45", "T4"],
        ["eight", 8, "18:15", "20:15", "T3"],
        ["four", 4, "18:45", "20:45", "T2"],
        ["three", 3, "18:45", "20:45", "G1"],
      ] as const) {
        await seedBooking(tx, {
          id,
          departmentId,
          createdBy,
          partySize,
          contactName: "Taylor",
          chosenBy: "waitron",
          businessDay,
          bookingDate: businessDay,
          bookingTime: time,
          arrivesAt: at(time).toISOString(),
          untilAt: at(until).toISOString(),
        });
        await sitAt(id, ids.get(label)!);
      }
      const offer = offers({ zoneIds: [terrace, garden], untilAt: at("21:00") });
      const id = idOf(await save(offer, { party: 12, zoneId: null }));
      expect((await tablesOf(id))!.every((name) => name.startsWith("G"))).toBe(true);
    }));

  it("passes on a failure that is not a missing table", () =>
    inVenue(async ({ save }) => {
      await expect(save(offers(), { zoneId: randomUUID() })).rejects.toMatchObject({
        code: "booking.invalid",
        params: { field: "zoneId" },
      });
    }));
});

describe("read", () => {
  it("answers the booking without the guest's details", () =>
    inVenue(async ({ save, zoneId, ask }, tx) => {
      const read = await saves.read(tx, idOf(await save()), now, core);
      expect(read).toEqual({
        departmentId: ask.departmentId,
        status: "booked",
        name: "Laura Vega",
        party: 4,
        zone: { id: zoneId, name: "Dining" },
        businessDay,
        date: businessDay,
        time: "19:00",
        until: "21:30",
        open_ended: false,
        arrivesAt: at("19:00").toISOString(),
        untilAt: at("20:30").toISOString(),
        changeUntil: at("17:00").toISOString(),
        canCancel: true,
        hasPayment: false,
        part: "evening",
        lateMinutes: 15,
        address: "sol",
        department: "Test floor department",
      });
    }));

  it("names its own department and that one's rules, and counts after midnight as evening", () =>
    inVenue(async ({ save, set, settings, addBar, ask }, tx) => {
      const bar = await addBar();
      await settings({
        [ask.departmentId]: { address: "sol" },
        [bar]: { address: "luna", lateMinutes: 30 },
      });
      const id = idOf(await save());
      await set(id, { departmentId: bar, businessDay: "2027-01-07", bookingTime: "00:30:00" });
      expect(await saves.read(tx, id, now, core)).toMatchObject({
        businessDay: "2027-01-07",
        date: businessDay,
        time: "00:30",
        part: "evening",
        lateMinutes: 30,
        address: "luna",
        department: "Bar",
      });
      await set(id, { businessDay, bookingTime: "17:59:00" });
      expect((await saves.read(tx, id, now, core))!.part).toBe("afternoon");
    }));

  it.each(["has no address", "is deleted"])(
    "opens at the first department's address when its own %s, to be cancelled but not changed",
    (own) =>
      inVenue(async ({ save, set, change, settings, addBar, ask }, tx) => {
        const bar = await addBar();
        const first = { [ask.departmentId]: { address: "sol" } };
        if (own === "is deleted") {
          await settings({ ...first, [bar]: { address: "luna" } });
          await tx.update(departments).set({ active: false }).where(eq(departments.id, bar));
        }
        const id = idOf(await save());
        await set(id, { departmentId: bar });
        expect(await saves.read(tx, id, now, core)).toMatchObject({
          address: "sol",
          department: "Bar",
          changeUntil: null,
          canCancel: true,
        });
        for (const party of [4, 3]) expect(await change(id, { party })).toBe("not_changeable");
        expect(await saves.cancel(tx, id, now)).toEqual({ freed: true });
      }),
  );

  it("is not answered while no department has an address", () =>
    inVenue(async ({ save, settings }, tx) => {
      const id = idOf(await save());
      await settings({});
      expect(await saves.read(tx, id, now, core)).toBeNull();
    }));

  it("names no area when the guest chose anywhere", () =>
    inVenue(async ({ save }, tx) => {
      const id = idOf(await save(offers(), { zoneId: null }));
      expect((await saves.read(tx, id, now, core))!.zone).toBeNull();
    }));

  it("says until when a booking can be changed, and nothing for a request", () =>
    inVenue(async ({ save, set }, tx) => {
      const id = idOf(await save());
      const changeUntil = async (moment: Date) =>
        (await saves.read(tx, id, moment, core))!.changeUntil;
      expect(await changeUntil(at("16:59"))).toBe(at("17:00").toISOString());
      expect(await changeUntil(at("17:00"))).toBeNull();
      await set(id, { status: "requested" });
      expect(await changeUntil(at("16:59"))).toBeNull();
    }));
});

describe("change", () => {
  const nextDay = "2027-01-09";

  it("keeps to the last moment its department sets", () =>
    inVenue(async ({ save, change, settings, ask }, tx) => {
      await settings({ [ask.departmentId]: { address: "sol", lastChangeMinutes: 180 } });
      const id = idOf(await save());
      const moment = at("16:10");
      expect((await saves.read(tx, id, moment, core))!.changeUntil).toBeNull();
      expect(await change(id, { party: 3 }, { moment })).toBe("not_changeable");
    }));

  it("stores what the guest asks and what the offer keeps, and touches nothing else", () =>
    inVenue(async ({ save, change, room, ask }, tx) => {
      const id = idOf(await save());
      const before = await getBooking(tx, id);
      const read = vi.spyOn(room, "read");
      const untilAt = new Date(nextDay + "T23:45Z");
      const offer = vi.fn(offers({ until: null, untilAt }));
      const to = { party: 2, zoneId: null, date: nextDay, time: "21:00" };
      expect(await change(id, to, { offer })).toEqual({ changed: true });
      expect(offer.mock.calls).toEqual([
        [tx, room, { ...to, departmentId: ask.departmentId, changing: id }, now],
      ]);
      expect(read).toHaveBeenCalledWith(tx, expect.objectContaining({ now }));
      expect(await getBooking(tx, id)).toEqual({
        ...before,
        partySize: 2,
        wantedZoneId: null,
        businessDay: nextDay,
        bookingDate: nextDay,
        bookingTime: "21:00:00",
        arrivesAt: nextDay + "T21:00:00.000Z",
        untilAt: untilAt.toISOString(),
        openEnded: true,
      });
    }));

  it.each([{ party: 3 }, { time: "19:15" }, { date: nextDay }])(
    "gives the end back to Waitron when a guest changes %j",
    (over) =>
      inVenue(async ({ save, set, change }, tx) => {
        const id = idOf(await save());
        await set(id, { untilAt: at("22:45").toISOString(), untilSet: true });
        const untilAt = new Date((over.date ?? businessDay) + "T20:45Z");
        expect(await change(id, over, { offer: offers({ untilAt }) })).toEqual({ changed: true });
        expect(await getBooking(tx, id)).toMatchObject({
          untilAt: untilAt.toISOString(),
          untilSet: false,
        });
      }),
  );

  it("leaves a staff table whose area is closed at the new time", () =>
    inVenue(async ({ save, set, change, addTable, room, zoneId }, tx) => {
      const { id: terrace } = await seedZone(tx, { name: "Terrace" });
      await addTable("14", 4, terrace);
      const id = idOf(await save(offers(), { zoneId: null }));
      await set(id, { chosenBy: "person" });
      vi.spyOn(room, "closedZones").mockResolvedValue([{ id: zoneId, name: "Dining" }]);
      const read = room.read;
      vi.spyOn(room, "read").mockImplementation(async (...args) => {
        const found = await read(...args);
        const units = found.layouts.get("front")!.units.filter((unit) => unit.zoneId === terrace);
        return { ...found, layouts: new Map([["front", { units, tables: [] }]]) };
      });
      expect(await change(id, { zoneId: null, time: "19:15" })).toEqual({ changed: true });
      expect(await getBooking(tx, id)).toMatchObject({
        chosenBy: "waitron",
        tables: [{ name: "14" }],
      });
    }));

  it("is served until the last moment, and the same change again at any time", () =>
    inVenue(async ({ save, change }, tx) => {
      const id = idOf(await save());
      expect(await change(id, { party: 3 }, { moment: at("17:00") })).toBe("not_changeable");
      expect((await getBooking(tx, id))?.partySize).toBe(4);
      const longer = { moment: at("16:59"), offer: offers({ untilAt: at("21:00") }) };
      expect(await change(id, { party: 3 }, longer)).toEqual({ changed: true });
      const changed = await getBooking(tx, id);
      expect(changed).toMatchObject({ partySize: 3, untilAt: at("21:00").toISOString() });
      const again = { moment: at("17:00"), offer: async () => "off" as const };
      expect(await change(id, { party: 3 }, again)).toEqual({ changed: false });
      expect(await getBooking(tx, id)).toEqual(changed);
    }));

  it.each(["requested", "seated", "cancelled"] as const)("refuses a booking that is %s", (from) =>
    inVenue(async ({ save, set, change }, tx) => {
      const id = idOf(await save());
      await set(id, { status: from });
      const before = await getBooking(tx, id);
      for (const party of [4, 3]) expect(await change(id, { party })).toBe("not_changeable");
      expect(await getBooking(tx, id)).toEqual(before);
    }),
  );

  it.each<[unknown, CheckOffer]>([
    ["paused", async () => "paused"],
    [
      { asksStaff: { asks: "partySize", asksLimit: 3 } },
      offers({ asks: "partySize", asksLimit: 3 }),
    ],
  ])("leaves the booking as it was when the offer answers %j", (refusal, offer) =>
    inVenue(async ({ save, change }, tx) => {
      const id = idOf(await save());
      const before = await getBooking(tx, id);
      expect(await change(id, { party: 3 }, { offer })).toEqual(refusal);
      expect(await getBooking(tx, id)).toEqual(before);
    }),
  );

  it("moves a quarter of an hour and adds a guest at its own table on a full night", () =>
    inVenue(async ({ save, change, addTable }, tx) => {
      const id = idOf(await save(offers(), { party: 3 }));
      await addTable("14", 4);
      const other = idOf(await save());
      const before = [await getBooking(tx, id), await getBooking(tx, other)];
      expect(await change(id, { time: "19:15" })).toEqual({ changed: true });
      expect(await getBooking(tx, id)).toMatchObject({
        partySize: 4,
        bookingTime: "19:15:00",
        tables: before[0]!.tables,
      });
      expect(await getBooking(tx, other)).toEqual(before[1]);
    }));

  it.each([
    ["waitron", false],
    ["person", false],
    ["waitron", true],
    ["person", true],
  ] as const)(
    "moves half an hour at its own table, chosen by %s, a smaller one free and the area's number of couples reached: %s",
    (chosenBy, reached) =>
      inVenue(async ({ save, set, change, book, addTable, tablesOf, sitAt, ...rest }, tx) => {
        const { zoneId, ask } = rest;
        const couple = { party: 2, zoneId: null };
        const id = idOf(await save(offers({ untilAt: at("23:00") }), { ...couple, time: "21:00" }));
        await set(id, { chosenBy });
        await addTable("14", 2);
        if (reached) {
          const other = await book("21:00");
          await set(other, { source: "online" });
          await sitAt(other, await addTable("15", 2));
          const zones = [{ zoneId, sizes: [null, 1], walkInTables: 0 }];
          await paintDay(tx, ask.departmentId, businessDay, { "13:00-23:30": { zones } });
        }
        const offer = offers({ untilAt: at("23:30") });
        expect(await change(id, { ...couple, time: "21:30" }, { offer })).toEqual({
          changed: true,
        });
        expect(await getBooking(tx, id)).toMatchObject({ bookingTime: "21:30:00", chosenBy });
        expect(await tablesOf(id)).toEqual(["12"]);
      }),
  );

  it.each(["waitron", "person"] as const)(
    "takes another table on a day its own, chosen by %s, is taken, and gives its own away",
    (chosenBy) =>
      inVenue(async ({ save, set, change, book, addTable, tablesOf }) => {
        const id = idOf(await save());
        await set(id, { chosenBy });
        const waiting = await book("19:30");
        const untilAt = new Date(nextDay + "T20:30Z");
        idOf(await save(offers({ untilAt }), { date: nextDay }));
        await addTable("14", 6);
        const offer = offers({ untilAt, stays: false });
        expect(await change(id, { date: nextDay }, { offer })).toEqual({ changed: true });
        expect(await tablesOf(id)).toEqual(["14"]);
        expect(await tablesOf(waiting)).toEqual(["12"]);
      }),
  );

  it.each(["waitron", "person"] as const)(
    "leaves both bookings as they were when no table is left, its own chosen by %s",
    (chosenBy) =>
      inVenue(async ({ save, set, change }, tx) => {
        const first = idOf(await save());
        const id = idOf(await save(offers({ untilAt: at("22:30") }), { time: "21:00" }));
        await set(id, { chosenBy });
        const both = async () => [await getBooking(tx, first), await getBooking(tx, id)];
        const before = await both();
        expect(await change(id, { time: "20:00" })).toBe("full");
        expect(await both()).toEqual(before);
      }),
  );

  it("leaves both days as they were when the new day has no table", () =>
    inVenue(async ({ save, change, book }, tx) => {
      const id = idOf(await save());
      const untilAt = new Date(nextDay + "T20:30Z");
      const offer = offers({ untilAt });
      const ids = [id, await book("19:30"), idOf(await save(offer, { date: nextDay }))];
      const all = () => Promise.all(ids.map((each) => getBooking(tx, each)));
      const before = await all();
      expect(await change(id, { date: nextDay }, { offer })).toBe("full");
      expect(await all()).toEqual(before);
    }));

  it.each([
    ["keeps a staff table that serves", "person", { party: 4 }, "12", "person"],
    ["leaves a staff table that is too small", "person", { party: 5 }, "14", "waitron"],
    ["leaves a staff table outside the area asked for", "person", "terrace", "14", "waitron"],
    ["leaves its table for another area at short notice", "waitron", "terrace", "14", "waitron"],
  ] as const)("%s", (_, chosenBy, asked, name, chosenAfter) =>
    inVenue(async ({ save, set, change, addTable, settings, ask }, tx) => {
      await settings({ [ask.departmentId]: { address: "sol", lastChangeMinutes: 30 } });
      const { id: terrace } = await seedZone(tx, { name: "Terrace" });
      await addTable("14", 6, terrace);
      const id = idOf(await save(offers(), { party: 2 }));
      await set(id, { chosenBy });
      const to = asked === "terrace" ? { party: 2, zoneId: terrace } : { ...asked, zoneId: null };
      const offer = offers({ stays: asked !== "terrace" });
      expect(await change(id, to, { offer, moment: at("18:00") })).toEqual({
        changed: true,
      });
      expect(await getBooking(tx, id)).toMatchObject({ chosenBy: chosenAfter, tables: [{ name }] });
    }),
  );

  it("stays in its department when its table no longer does", () =>
    inVenue(async ({ save, change, addTable, id: tableId, units, ask }, tx) => {
      const id = idOf(await save());
      const [other] = await tx
        .insert(departments)
        .values({ name: "Bar", tradingName: "Bar" })
        .returning();
      const { id: bar } = await seedZone(tx, { name: "Bar", departmentId: other!.id });
      await tx.update(diningTables).set({ zoneId: bar }).where(eq(diningTables.id, tableId));
      units[0]!.zoneId = bar;
      await addTable("14", 4);
      const untilAt = new Date(nextDay + "T20:30Z");
      expect(await change(id, { date: nextDay }, { offer: offers({ untilAt }) })).toEqual({
        changed: true,
      });
      expect(await getBooking(tx, id)).toMatchObject({
        departmentId: ask.departmentId,
        tables: [{ name: "14" }],
      });
    }));

  it("refuses an id that is no booking", () =>
    inVenue(async ({ change }) => {
      await expect(change(randomUUID(), {})).rejects.toMatchObject({ code: "booking.not_found" });
    }));
});

describe("cancel", () => {
  it.each([
    ["booked", "cancelled"],
    ["requested", "withdrawn"],
  ] as const)("moves %s to %s after the last moment to change, once", (from, to) =>
    inVenue(async ({ save, set, status }, tx) => {
      const id = idOf(await save());
      await set(id, { status: from });
      const late = at("20:29");
      expect((await saves.read(tx, id, late, core))!.canCancel).toBe(true);
      expect(await saves.cancel(tx, id, late)).toEqual({ freed: true });
      expect(await status(id)).toBe(to);
      expect((await saves.read(tx, id, late, core))!.canCancel).toBe(false);
      expect(await saves.cancel(tx, id, at("20:30"))).toEqual({ freed: false });
      expect(await status(id)).toBe(to);
    }),
  );

  it("frees nothing when the booking had no table", () =>
    inVenue(async ({ book }, tx) => {
      expect(await saves.cancel(tx, await book("19:00"), now)).toEqual({ freed: false });
    }));

  it.each(["seated", "completed", "no_show", "declined", "missed"] as const)(
    "refuses a booking that is %s",
    (from) =>
      inVenue(async ({ save, set, status }, tx) => {
        const id = idOf(await save());
        await set(id, { status: from });
        expect(await saves.cancel(tx, id, now)).toBe("not_cancellable");
        expect(await status(id)).toBe(from);
      }),
  );

  it("refuses from the end of the stay", () =>
    inVenue(async ({ save, status }, tx) => {
      const id = idOf(await save());
      expect((await saves.read(tx, id, at("20:30"), core))!.canCancel).toBe(false);
      expect(await saves.cancel(tx, id, at("20:30"))).toBe("not_cancellable");
      expect(await status(id)).toBe("booked");
    }));

  it("leaves a waiting payment waiting", () =>
    inVenue(async ({ save, createdBy }, tx) => {
      const paying = fakeCore({ nodeId: await seedNode(tx) });
      const id = idOf(await save());
      const { saleId } = await recordBookingAdvance(
        tx,
        id,
        {
          amount: decimal("50.00"),
          place: "outside_waitron",
          receivedOn: "2027-01-05",
          invoice: { kind: "ticket" },
          recordedBy: createdBy,
          submissionId: randomUUID(),
        },
        paying.bookingAdvances,
      );
      const hasPayment = async () =>
        (await saves.read(tx, id, now, paying.bookingAdvances))!.hasPayment;
      expect(await hasPayment()).toBe(true);
      expect(await saves.cancel(tx, id, now)).toEqual({ freed: true });
      expect(await hasPayment()).toBe(true);
      await paying.bookingAdvances.creditBookingAdvances(tx, {
        saleIds: [saleId],
        payments: [{ saleId, amount: decimal("50.00"), invoiceNumber: "F/1" }],
        outcome: "given_back",
        authz: { managementSessionId: "unused" },
        personId: createdBy,
      });
      expect(await hasPayment()).toBe(false);
    }));

  it("refuses an id that is no booking", () =>
    inVenue(async (_, tx) => {
      await expect(saves.cancel(tx, randomUUID(), now)).rejects.toMatchObject({
        code: "booking.not_found",
      });
    }));
});

it("knows a department by its address, also while it takes no bookings", () =>
  inVenue(async ({ settings, ask }, tx) => {
    await settings({ [ask.departmentId]: { address: "sol", enabled: false } });
    expect(await saves.departmentAt(tx, "sol")).toBe(ask.departmentId);
    expect(await saves.departmentAt(tx, "luna")).toBeNull();
    await tx.update(departments).set({ active: false });
    expect(await saves.departmentAt(tx, "sol")).toBeNull();
  }));

it("links a staff booking that has an email, and one without is erased", () =>
  inVenue(async ({ book, set }, tx) => {
    const id = await book("19:00");
    expect(await saves.link(tx, id)).toBe("erased");
    await set(id, { email: guest.email });
    expect(await saves.link(tx, id)).toEqual({ businessDay });
    expect(await saves.link(tx, randomUUID())).toBeNull();
  }));

describe("the guest's emails", () => {
  const mails = (tx: Transaction) =>
    tx
      .select({
        kind: outgoingMail.kind,
        subjectId: outgoingMail.subjectId,
        status: outgoingMail.status,
      })
      .from(outgoingMail)
      .orderBy(asc(outgoingMail.seq));

  it.each([
    [null, "booking_confirmed"],
    ["always", "booking_requested"],
  ] as const)("queues one when staff are asked for %s, and none when it is full", (asks, kind) =>
    inVenue(async ({ save }, tx) => {
      const id = idOf(await save(offers({ asks }), { kind: "request" }));
      expect(await save(offers({ asks }), { kind: "request" })).toBe("full");
      expect(await mails(tx)).toEqual([{ kind, subjectId: id, status: "pending" }]);
    }),
  );

  it("queues one for a change that needs a fresh table, and none for the same booking again", () =>
    inVenue(async ({ save, set, change, addTable }, tx) => {
      await addTable("14", 6);
      const id = idOf(await save());
      await set(id, { chosenBy: "person" });
      const confirmed = { kind: "booking_confirmed", subjectId: id };
      expect(await change(id, {})).toEqual({ changed: false });
      expect(await mails(tx)).toEqual([{ ...confirmed, status: "pending" }]);
      expect(await change(id, { party: 5 })).toEqual({ changed: true });
      expect(await mails(tx)).toEqual([
        { ...confirmed, status: "cancelled" },
        { kind: "booking_changed", subjectId: id, status: "pending" },
      ]);
    }));

  it("queues one for a cancelled booking, once", () =>
    inVenue(async ({ save }, tx) => {
      const id = idOf(await save());
      for (const freed of [true, false]) expect(await saves.cancel(tx, id, now)).toEqual({ freed });
      expect(await mails(tx)).toEqual([
        { kind: "booking_confirmed", subjectId: id, status: "cancelled" },
        { kind: "booking_cancelled", subjectId: id, status: "pending" },
      ]);
      const queued = await tx.select({ at: outgoingMail.queuedAt }).from(outgoingMail);
      expect(queued).toEqual(queued.map(() => ({ at: now.toISOString() })));
    }));

  it("queues none for a withdrawn request", () =>
    inVenue(async ({ save, status }, tx) => {
      const id = idOf(await save(offers({ asks: "always" }), { kind: "request" }));
      await saves.cancel(tx, id, now);
      expect(await status(id)).toBe("withdrawn");
      expect(await mails(tx)).toEqual([
        { kind: "booking_requested", subjectId: id, status: "pending" },
      ]);
    }));
});

function lostTables() {
  const lost: unknown[] = [];
  onTestFinished(
    subscribeToChanges(({ resources }) => {
      for (const { type, id } of resources) if (type === "bookings.released") lost.push(id);
    }),
  );
  return lost;
}

it("reports no lost table when a change finds none and the booking keeps its own", async () => {
  const lost = lostTables();
  await inVenue(async ({ save, change, id: tableId }, tx) => {
    const id = idOf(await save());
    expect(await change(id, { party: 5 })).toBe("full");
    expect((await getBooking(tx, id))?.tables).toMatchObject([{ id: tableId }]);
  });
  expect(lost).toEqual([]);
});

it.each(["book", "change", "cancel"] as const)(
  "reports another party's lost table when a guest's %s puts the room in order",
  async (act) => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    onTestFinished(() => void vi.useRealTimers());
    const lost = lostTables();
    const { other, id, room } = await withTransaction(suite.db, async (tx) => {
      const { save, set, change, book, addTable, units, room } = await venue(tx);
      const id = act === "book" ? undefined : idOf(await save());
      await addTable("14", 6);
      const other = await book("19:00", "requested");
      await set(other, { partySize: 6 });
      const tableId = units.pop()!.tableIds[0]!;
      await tx.insert(bookingTables).values({ bookingId: other, tableId, position: 0 });
      if (act === "book") idOf(await save());
      else if (act === "change") expect(await change(id!, { party: 3 })).toEqual({ changed: true });
      else expect(await saves.cancel(tx, id!, now)).toEqual({ freed: true });
      return { other, id, room };
    });
    if (act === "cancel") {
      expect(lost).toEqual([]);
      await saves.arrange(suite.db, room, id!, vi.fn());
    }
    expect(lost).toEqual([other]);
  },
);
