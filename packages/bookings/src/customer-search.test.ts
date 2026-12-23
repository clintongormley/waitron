import { expect, it } from "vitest";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { bookings } from "./schema/bookings.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import { customerBookings } from "./index.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });

it("returns only the selected booking without requiring a payment and labels the staff notes", async () => {
  const { db } = suite;
  const createdBy = await seedPerson(db);
  const guest = {
    bookingDate: "2020-06-01",
    bookingTime: "19:30",
    partySize: 4,
    contactName: "Alex Reed",
    contactPhone: "600 111 222",
    status: "cancelled" as const,
  };
  await db
    .insert(bookings)
    .values(["selected", "other"].map((id) => ({ ...guest, id, createdBy, notes: "Staff only" })));
  expect(await customerBookings(db, ["selected"])).toEqual([
    { ...guest, id: "selected", staffNotes: "Staff only" },
  ]);
});
