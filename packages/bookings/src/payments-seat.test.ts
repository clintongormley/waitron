import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedCashSale, seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { BOOKINGS_PAYMENTS } from "./payments-seat.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import "./errors.js";

const RECORDER = "cccccccc-0000-4000-8000-000000000003";
// 00:30 on 15/12/2026 in Madrid (UTC+1 in December): a dinner booked for the 14th is still on.
const PAST_MIDNIGHT = new Date("2026-12-14T23:30:00Z");

describe("BOOKINGS_PAYMENTS.waiting", () => {
  const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
  let recorded = 0;

  async function paidBooking(
    bookingDate: string,
    status: "booked" | "seated" | "completed" | "no_show" | "cancelled",
  ): Promise<string> {
    const [booking] = await suite.db
      .insert(bookings)
      .values({
        bookingDate,
        bookingTime: "21:00",
        partySize: 40,
        contactName: `Acme ${bookingDate} ${status}`,
        status,
        createdBy: RECORDER,
      })
      .returning({ id: bookings.id });
    const { saleId } = await seedCashSale(suite.db);
    await suite.db.insert(bookingAdvances).values({
      // A second apart: two recorded in one millisecond are listed in either order.
      createdAt: new Date(Date.UTC(2026, 11, 1, 10, 0, recorded++)).toISOString(),
      bookingId: booking!.id,
      advanceSaleId: saleId,
      recordedBy: RECORDER,
      submissionId: randomUUID(),
      fingerprint: "seeded",
      purpose: "deposit",
    });
    return saleId;
  }

  it("lists the payments of today's and yesterday's booked or seated bookings, and no other", async () => {
    await seedVenue(suite.db, {
      name: "Sala",
      invoiceLocales: ["es-ES"],
      timeZone: "Europe/Madrid",
    });
    await seedPerson(suite.db, { id: RECORDER });
    const today = await paidBooking("2026-12-15", "booked");
    const yesterday = await paidBooking("2026-12-14", "seated");
    await paidBooking("2026-12-15", "cancelled");
    await paidBooking("2026-12-14", "no_show");
    await paidBooking("2026-12-14", "completed");
    await paidBooking("2026-12-13", "booked");
    await paidBooking("2026-12-16", "booked");

    const waiting = await withTransaction(suite.db, (tx) =>
      BOOKINGS_PAYMENTS.waiting(tx, PAST_MIDNIGHT),
    );

    expect(waiting).toEqual([
      {
        saleId: today,
        tableId: null,
        contactName: "Acme 2026-12-15 booked",
        partySize: 40,
        bookingDate: "2026-12-15",
      },
      {
        saleId: yesterday,
        tableId: null,
        contactName: "Acme 2026-12-14 seated",
        partySize: 40,
        bookingDate: "2026-12-14",
      },
    ]);
  });
});
