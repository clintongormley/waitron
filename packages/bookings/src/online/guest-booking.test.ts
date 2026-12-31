import { randomUUID } from "node:crypto";
import { withTransaction, type Transaction } from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { BookingRefusal, CheckOffer, GuestTimeAsk, OfferedBookingTime } from "@waitron/module";
import { decimal } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { getBooking, recordBookingAdvance } from "../bookings.js";
import { bookings, bookingTables } from "../schema/bookings.js";
import { fakeCore } from "../testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { at, businessDay, oneTable } from "../testing/one-table.js";
import { BOOKINGS_GUEST_SAVES as saves } from "./guest-booking.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
const core = fakeCore({ nodeId: "unused" }).bookingAdvances;
const settings = { lastChangeMinutes: 120 };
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
  async (_tx, _room, { date, time }) => ({
    date,
    time,
    businessDay: date,
    until: "20:30",
    untilAt: at("20:30"),
    asks: null,
    ...over,
  });

async function venue(tx: Transaction) {
  await seedVenue(tx, { timeZone: "Europe/Madrid" });
  const fixture = await oneTable(tx);
  const ask = {
    departmentId: fixture.ask.departmentId,
    party: 4,
    zoneId: fixture.zoneId,
    date: businessDay,
    time: "19:00",
    guest,
  };
  const save = (offer: CheckOffer = offers(), over: Partial<GuestTimeAsk> = {}) =>
    saves.book(tx, { ...ask, ...over }, offer, fixture.room, now);
  const set = (id: string, values: Partial<typeof bookings.$inferInsert>) =>
    tx.update(bookings).set(values).where(eq(bookings.id, id));
  const status = async (id: string) => (await getBooking(tx, id))?.status;
  return { ...fixture, save, set, status };
}

const inVenue = (run: (v: Awaited<ReturnType<typeof venue>>, tx: Transaction) => Promise<void>) =>
  withTransaction(suite.db, async (tx) => run(await venue(tx), tx));

function idOf(saved: { id: string } | BookingRefusal): string {
  if (typeof saved === "string") throw new Error(saved);
  return saved.id;
}

describe("book", () => {
  it.each([
    [null, "booked"],
    ["partySize", "requested"],
  ] as const)("stores what the guest gave when staff are asked for %s", (asks, status) =>
    inVenue(async ({ save, id: tableId, zoneId, ask }, tx) => {
      const id = idOf(await save(offers({ asks })));
      expect(await getBooking(tx, id)).toMatchObject({
        status,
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
      expect(await saves.read(tx, id, now, settings, core)).toMatchObject({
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
    inVenue(async ({ save, zoneId }, tx) => {
      const read = await saves.read(tx, idOf(await save()), now, settings, core);
      expect(read).toEqual({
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
      });
      const sent = JSON.stringify(read);
      for (const secret of [guest.phone, guest.email, "nuts", guest.note])
        expect(sent).not.toContain(secret);
    }));

  it("names no area when the guest chose anywhere", () =>
    inVenue(async ({ save }, tx) => {
      const id = idOf(await save(offers(), { zoneId: null }));
      expect((await saves.read(tx, id, now, settings, core)).zone).toBeNull();
    }));

  it("says until when a booking can be changed, and nothing for a request", () =>
    inVenue(async ({ save, set }, tx) => {
      const id = idOf(await save());
      const changeUntil = async (moment: Date) =>
        (await saves.read(tx, id, moment, settings, core)).changeUntil;
      expect(await changeUntil(at("16:59"))).toBe(at("17:00").toISOString());
      expect(await changeUntil(at("17:00"))).toBeNull();
      await set(id, { status: "requested" });
      expect(await changeUntil(at("16:59"))).toBeNull();
    }));

  it("refuses an id that is no booking", () =>
    inVenue(async (_, tx) => {
      await expect(saves.read(tx, randomUUID(), now, settings, core)).rejects.toMatchObject({
        code: "booking.not_found",
      });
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
      expect((await saves.read(tx, id, late, settings, core)).canCancel).toBe(true);
      expect(await saves.cancel(tx, id, late)).toEqual({ freed: true });
      expect(await status(id)).toBe(to);
      expect((await saves.read(tx, id, late, settings, core)).canCancel).toBe(false);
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
      expect((await saves.read(tx, id, at("20:30"), settings, core)).canCancel).toBe(false);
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
        (await saves.read(tx, id, now, settings, paying.bookingAdvances)).hasPayment;
      expect(await hasPayment()).toBe(true);
      expect(await saves.cancel(tx, id, now)).toEqual({ freed: true });
      expect(await hasPayment()).toBe(true);
      expect(paying.credited).toEqual([]);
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

it("gives a freed table to the booking that had none", async () => {
  const { room, first, waiting, tableId } = await withTransaction(suite.db, async (tx) => {
    const v = await venue(tx);
    const first = idOf(await v.save());
    return { room: v.room, first, waiting: await v.book("19:30"), tableId: v.id };
  });
  await withTransaction(suite.db, (tx) => saves.cancel(tx, first, now));
  await saves.arrange(suite.db, room, first, () => {});
  const tables = await withTransaction(suite.db, async (tx) => (await getBooking(tx, waiting))!);
  expect(tables.tables).toEqual([{ id: tableId, name: "12" }]);
});

it("links a staff booking that has an email, and one without is erased", () =>
  inVenue(async ({ book, set }, tx) => {
    const id = await book("19:00");
    expect(await saves.link(tx, id)).toBe("erased");
    await set(id, { email: guest.email });
    expect(await saves.link(tx, id)).toEqual({ businessDay });
    expect(await saves.link(tx, randomUUID())).toBeNull();
  }));
