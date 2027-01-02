import { expect, it } from "vitest";
import { diningTables, outgoingMail, withTransaction, type Transaction } from "@waitron/db";
import { seedPerson, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { getBooking } from "./bookings.js";
import { BOOKINGS_TABLE_REMOVAL } from "./table-removal.js";
import { bookingSlot, seedBooking } from "./testing/booking-slot.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import * as requests from "./requests.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
const date = "2027-01-02";
const now = new Date(date + "T19:00:00Z");

async function ask(tx: Transaction, time: string, tableId?: string, email?: string) {
  return seedBooking(tx, {
    ...(await bookingSlot(tx, date, time)),
    source: "online",
    status: "requested",
    contactName: "Alex",
    email,
    partySize: 2,
    tableId,
  });
}

it("catches up after downtime once, freeing only tables whose requests were missed", async () => {
  const zone = await seedZone(suite.db, { name: "Dining" });
  const [table] = await suite.db
    .insert(diningTables)
    .values({ zoneId: zone.id, label: "12" })
    .returning();
  await withTransaction(suite.db, async (tx) => {
    const earlier = await ask(tx, "12:00", table!.id, "alex@example.test");
    const due = await ask(tx, "19:00", table!.id, "sam@example.test");
    const later = await ask(tx, "21:00", table!.id);
    const held = () => BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(tx, [table!.id], date, date, null);
    expect(await held()).toHaveLength(3);
    expect((await requests.missRequests(tx, now)).sort()).toEqual([earlier, due].sort());
    expect(await held()).toMatchObject([{ id: later }]);
    const mail = await tx
      .select({ kind: outgoingMail.kind, id: outgoingMail.subjectId })
      .from(outgoingMail);
    expect(mail).toEqual(
      expect.arrayContaining([
        { kind: "booking_missed", id: earlier },
        { kind: "booking_missed", id: due },
      ]),
    );
    expect(await getBooking(tx, earlier)).toMatchObject({ status: "missed" });
    expect(await requests.missRequests(tx, now)).toEqual([]);
  });
});

it("keeps the accepted party's table and frees the declined party's table", async () => {
  const zone = await seedZone(suite.db, { name: "Dining" });
  const [table] = await suite.db
    .insert(diningTables)
    .values({ zoneId: zone.id, label: "12" })
    .returning();
  const first = await seedPerson(suite.db, { displayName: "Marta" });
  const second = await seedPerson(suite.db, { displayName: "Jo" });
  await withTransaction(suite.db, async (tx) => {
    const yes = await ask(tx, "20:00", table!.id);
    const no = await ask(tx, "22:00", table!.id);
    await requests.acceptRequest(tx, zone.departmentId, yes, now, first);
    await requests.declineRequest(tx, zone.departmentId, no, now, second);
    await expect(
      requests.acceptRequest(tx, zone.departmentId, no, now, first),
    ).rejects.toMatchObject({
      code: "booking.already_answered",
      params: { by: { displayName: "Jo" }, answer: "declined" },
    });
    await expect(requests.declineRequest(tx, "other", yes, now, second)).rejects.toMatchObject({
      code: "booking.not_found",
    });
    expect(await requests.missRequests(tx, new Date("2027-01-03T00:00:00Z"))).toEqual([]);
    expect(await getBooking(tx, yes)).toMatchObject({ status: "booked", answeredBy: first });
    expect(await getBooking(tx, no)).toMatchObject({ status: "declined", answeredBy: second });
    expect(
      await BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(tx, [table!.id], date, date, null),
    ).toMatchObject([{ id: yes, tableId: table!.id }]);
  });
});

it("refuses another department and a late answer before the missed job runs", async () => {
  const staff = await seedPerson(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const id = await ask(tx, "20:00");
    const { departmentId } = (await getBooking(tx, id))!;
    await expect(requests.declineRequest(tx, "other", id, now, staff)).rejects.toMatchObject({
      code: "booking.not_found",
    });
    await expect(
      requests.acceptRequest(tx, departmentId, id, new Date(date + "T20:00:00Z"), staff),
    ).rejects.toMatchObject({ code: "booking.invalid_transition" });
    expect(await getBooking(tx, id)).toMatchObject({ status: "requested" });
  });
});

it("shows only unanswered requests across dates, soonest first", async () => {
  const first = await seedPerson(suite.db, { displayName: "Marta" });
  const second = await seedPerson(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const tomorrow = await seedBooking(tx, {
      ...(await bookingSlot(tx, "2027-01-03", "12:00")),
      source: "online",
      status: "requested",
      partySize: 4,
      contactName: "Jo",
    });
    const tonight = await ask(tx, "21:00");
    const answered = await ask(tx, "20:00");
    const { departmentId } = (await getBooking(tx, answered))!;
    await requests.acceptRequest(tx, departmentId, answered, now, first);
    await expect(
      requests.declineRequest(tx, departmentId, answered, now, second),
    ).rejects.toMatchObject({
      code: "booking.already_answered",
      params: { by: { displayName: "Marta" }, answer: "accepted" },
    });
    expect(await requests.waitingRequests(tx, departmentId)).toMatchObject([
      { id: tonight, contactName: "Alex" },
      { id: tomorrow, contactName: "Jo" },
    ]);
    expect(await requests.waitingRequests(tx, "other")).toEqual([]);
  });
});
