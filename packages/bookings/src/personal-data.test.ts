import { bookingSlot } from "./testing/booking-slot.js";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { seedCashSale, seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { jsonFile } from "@waitron/module";
import { expect, it } from "vitest";
import { cancelBooking } from "./bookings.js";
import { UNPAID_CLOSER } from "./testing/fake-core.js";
import { BOOKINGS_MIGRATIONS } from "./migrations.js";
import { BOOKINGS_PERSONAL_DATA } from "./personal-data.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, BOOKINGS_MIGRATIONS] });
const firstAt = "2026-10-07T09:00:00.000Z";
const laterAt = "2026-10-07T09:15:00.000Z";

async function download(personId: string) {
  const db = suite.db;
  const build = await db.withWriteLock(() =>
    BOOKINGS_PERSONAL_DATA.prepare(db, {
      personId,
      language: "en",
      at: new Date(laterAt),
      timeZone: "UTC",
    }),
  );
  return build();
}

it("lists only the subject’s booking IDs and creation times, including cancelled bookings", async () => {
  const db = suite.db;
  const first = await seedPerson(db, { displayName: "First creator" });
  const second = await seedPerson(db, { displayName: "Second creator" });
  const colleague = await seedPerson(db, { displayName: "Colleague" });
  const reservation = { ...(await bookingSlot(db, "2026-10-08", "19:15")), partySize: 2 };
  await withTransaction(db, async (tx) => {
    await tx.insert(bookings).values([
      {
        ...reservation,
        id: "a-late",
        contactName: "Guest Two",
        notes: "Corner seat",
        createdBy: first,
        createdAt: laterAt,
      },
      {
        ...reservation,
        id: "z-cancelled",
        contactName: "Guest One",
        contactPhone: "12345",
        notes: "Window seat",
        createdBy: first,
        createdAt: firstAt,
      },
      {
        ...reservation,
        id: "other",
        contactName: "Guest Three",
        notes: "Birthday",
        createdBy: second,
        createdAt: firstAt,
      },
    ]);
    await cancelBooking(tx, "z-cancelled", UNPAID_CLOSER);
  });

  const file = "bookings-created.json";
  expect(await download(first)).toEqual([
    jsonFile(file, {
      entries: [
        { bookingId: "z-cancelled", at: firstAt },
        { bookingId: "a-late", at: laterAt },
      ],
    }),
  ]);
  expect(await download(second)).toEqual([
    jsonFile(file, { entries: [{ bookingId: "other", at: firstAt }] }),
  ]);
  expect(await download(colleague)).toEqual([]);
});

it("lists the booking payments the subject recorded, with the booking and when", async () => {
  const db = suite.db;
  const recorder = await seedPerson(db, { displayName: "Recorder" });
  const colleague = await seedPerson(db, { displayName: "Colleague" });
  const { saleId } = await seedCashSale(db);
  await withTransaction(db, async (tx) => {
    await tx.insert(bookings).values({
      id: "acme",
      ...(await bookingSlot(tx, "2026-12-14", "21:00")),
      partySize: 40,
      contactName: "Acme SL",
      createdBy: colleague,
      createdAt: firstAt,
    });
    await tx.insert(bookingAdvances).values({
      id: "advance",
      bookingId: "acme",
      advanceSaleId: saleId,
      recordedBy: recorder,
      submissionId: "11111111-1111-4111-8111-111111111111",
      fingerprint: "seeded",
      createdAt: laterAt,
    });
  });

  expect(await download(recorder)).toEqual([
    jsonFile("booking-payments-recorded.json", {
      entries: [{ bookingPaymentId: "advance", bookingId: "acme", at: laterAt }],
    }),
  ]);
  expect(await download(colleague)).toEqual([
    jsonFile("bookings-created.json", { entries: [{ bookingId: "acme", at: firstAt }] }),
  ]);
});

it("lists only the IDs of the guests' requests the subject answered", async () => {
  const db = suite.db;
  const answerer = await seedPerson(db, { displayName: "Answerer" });
  const colleague = await seedPerson(db, { displayName: "Colleague" });
  const request = {
    ...(await bookingSlot(db, "2026-12-14", "21:00")),
    partySize: 8,
    contactName: "Laura Vega",
    source: "online",
    asks: "partySize",
    asksLimit: 6,
  } as const;
  await withTransaction(db, async (tx) => {
    await tx.insert(bookings).values([
      { ...request, id: "a-late", answeredBy: answerer, createdAt: laterAt },
      { ...request, id: "z-early", answeredBy: answerer, createdAt: firstAt },
      { ...request, id: "other", answeredBy: colleague, createdAt: firstAt },
      { ...request, id: "waiting", status: "requested", createdAt: firstAt },
    ]);
  });

  expect(await download(answerer)).toEqual([
    jsonFile("booking-requests-answered.json", {
      entries: [{ bookingId: "z-early" }, { bookingId: "a-late" }],
    }),
  ]);
});
