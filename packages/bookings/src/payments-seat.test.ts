import { bookingSlot } from "./testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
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
        ...(await bookingSlot(suite.db, bookingDate, "21:00")),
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
        tables: [],
        contactName: "Acme 2026-12-15 booked",
        partySize: 40,
        bookingDate: "2026-12-15",
      },
      {
        saleId: yesterday,
        tables: [],
        contactName: "Acme 2026-12-14 seated",
        partySize: 40,
        bookingDate: "2026-12-14",
      },
    ]);
  });
});

describe("BOOKINGS_PAYMENTS.usedOnBill", () => {
  const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
  let recorded = 0;

  async function booking(
    status: "booked" | "seated" | "completed" | "no_show" | "cancelled" | "requested",
  ): Promise<string> {
    await seedVenue(suite.db, {
      name: "Sala",
      invoiceLocales: ["es-ES"],
      timeZone: "Europe/Madrid",
    });
    await seedPerson(suite.db, { id: RECORDER });
    const [row] = await suite.db
      .insert(bookings)
      .values({
        ...(await bookingSlot(suite.db, "2026-12-15", "21:00")),
        partySize: 4,
        contactName: "Ana Lopez",
        status,
        createdBy: RECORDER,
      })
      .returning({ id: bookings.id });
    return row!.id;
  }

  async function pay(bookingId: string): Promise<string> {
    const { saleId } = await seedCashSale(suite.db);
    await suite.db.insert(bookingAdvances).values({
      createdAt: new Date(Date.UTC(2026, 11, 1, 10, 0, recorded++)).toISOString(),
      bookingId,
      advanceSaleId: saleId,
      recordedBy: RECORDER,
      submissionId: randomUUID(),
      fingerprint: "seeded",
    });
    return saleId;
  }

  async function statusOf(bookingId: string): Promise<string | undefined> {
    const [row] = await suite.db
      .select({ status: bookings.status })
      .from(bookings)
      .where(eq(bookings.id, bookingId));
    return row?.status;
  }

  function waitingAnswer(answer: boolean) {
    const asked: (readonly string[])[] = [];
    return {
      asked,
      stillWaiting: (saleIds: readonly string[]) => {
        asked.push(saleIds);
        return Promise.resolve(answer);
      },
    };
  }

  it("completes a booked booking whose other payments no longer wait", async () => {
    const id = await booking("booked");
    const used = await pay(id);
    const other = await pay(id);
    const { asked, stillWaiting } = waitingAnswer(false);

    await withTransaction(suite.db, (tx) => BOOKINGS_PAYMENTS.usedOnBill(tx, used, stillWaiting));

    expect(await statusOf(id)).toBe("completed");
    expect(asked).toEqual([[other]]);
  });

  it("completes a seated booking", async () => {
    const id = await booking("seated");
    const used = await pay(id);

    await withTransaction(suite.db, (tx) =>
      BOOKINGS_PAYMENTS.usedOnBill(tx, used, waitingAnswer(false).stillWaiting),
    );

    expect(await statusOf(id)).toBe("completed");
  });

  it("leaves a booking whose other payment still waits as it was", async () => {
    const id = await booking("seated");
    const used = await pay(id);
    const other = await pay(id);
    const { asked, stillWaiting } = waitingAnswer(true);

    await withTransaction(suite.db, (tx) => BOOKINGS_PAYMENTS.usedOnBill(tx, used, stillWaiting));

    expect(await statusOf(id)).toBe("seated");
    expect(asked).toEqual([[other]]);
  });

  it.each(["completed", "no_show", "cancelled", "requested"] as const)(
    "leaves a %s booking alone, refusing nothing and asking about no payment",
    async (status) => {
      const id = await booking(status);
      const used = await pay(id);
      const { asked, stillWaiting } = waitingAnswer(false);

      await expect(
        withTransaction(suite.db, (tx) => BOOKINGS_PAYMENTS.usedOnBill(tx, used, stillWaiting)),
      ).resolves.toBeUndefined();

      expect(await statusOf(id)).toBe(status);
      expect(asked).toEqual([]);
    },
  );

  it("changes nothing for a payment no booking holds", async () => {
    const id = await booking("booked");
    await pay(id);
    const { saleId: stray } = await seedCashSale(suite.db);
    const { asked, stillWaiting } = waitingAnswer(false);

    await expect(
      withTransaction(suite.db, (tx) => BOOKINGS_PAYMENTS.usedOnBill(tx, stray, stillWaiting)),
    ).resolves.toBeUndefined();

    expect(await statusOf(id)).toBe("booked");
    expect(asked).toEqual([]);
  });
});
