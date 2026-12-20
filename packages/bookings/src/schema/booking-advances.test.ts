import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  captureError,
  CHECK_VIOLATION,
  engineErrorMessage,
  isRefusal,
  triggerRaised,
  UNIQUE_VIOLATION,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedCashSale, seedPerson } from "@waitron/db/testing/seed.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { bookingAdvances } from "./booking-advances.js";
import { bookings } from "./bookings.js";

const RECORDER = "cccccccc-0000-4000-8000-000000000002";

describe("booking_advances", () => {
  const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

  async function seedParents(): Promise<{ bookingId: string; saleId: string }> {
    await seedPerson(suite.db, { id: RECORDER });
    const [booking] = await suite.db
      .insert(bookings)
      .values({
        bookingDate: "2026-12-14",
        bookingTime: "21:00",
        partySize: 40,
        contactName: "Acme SL",
        createdBy: RECORDER,
      })
      .returning({ id: bookings.id });
    const { saleId } = await seedCashSale(suite.db);
    return { bookingId: booking!.id, saleId };
  }

  it("refuses a second row for one sale or one submission, an update and a delete", async () => {
    const { bookingId, saleId } = await seedParents();
    const row = {
      bookingId,
      advanceSaleId: saleId,
      recordedBy: RECORDER,
      submissionId: "dddddddd-0000-4000-8000-000000000001",
      fingerprint: "first",
      purpose: "deposit" as const,
    };
    const [stored] = await suite.db
      .insert(bookingAdvances)
      .values(row)
      .returning({ id: bookingAdvances.id, createdAt: bookingAdvances.createdAt });
    expect(stored!.createdAt).toEqual(expect.any(String));

    const second = await captureError(() =>
      suite.db
        .insert(bookingAdvances)
        .values({ ...row, submissionId: "dddddddd-0000-4000-8000-000000000002" }),
    );
    expect(isRefusal(second, UNIQUE_VIOLATION)).toBe(true);
    const { saleId: otherSale } = await seedCashSale(suite.db);
    const reused = await captureError(() =>
      suite.db.insert(bookingAdvances).values({ ...row, advanceSaleId: otherSale }),
    );
    expect(isRefusal(reused, UNIQUE_VIOLATION)).toBe(true);

    const update = await captureError(() =>
      suite.db.run(
        sql`update booking_advances set recorded_by = recorded_by where id = ${stored!.id}`,
      ),
    );
    expect(triggerRaised(update, "booking_advances is append-only")).toBe(true);

    const remove = await captureError(() =>
      suite.db.run(sql`delete from booking_advances where id = ${stored!.id}`),
    );
    expect(triggerRaised(remove, "booking_advances is append-only")).toBe(true);
  });

  it("refuses a purpose other than deposit or advance (CHECK booking_advances_purpose_ck)", async () => {
    const { bookingId, saleId } = await seedParents();
    const e = await captureError(() =>
      suite.db.run(
        sql`insert into booking_advances (id, booking_id, advance_sale_id, recorded_by, submission_id, fingerprint, purpose, created_at)
            values ('eeeeeeee-0000-4000-8000-000000000001', ${bookingId}, ${saleId}, ${RECORDER}, 'dddddddd-0000-4000-8000-000000000003', 'f', 'tip', '2026-12-14T10:00:00.000Z')`,
      ),
    );
    expect(isRefusal(e, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(e)).toMatch(/booking_advances_purpose_ck/);
    const missing = await captureError(() =>
      suite.db.run(
        sql`insert into booking_advances (id, booking_id, advance_sale_id, recorded_by, submission_id, fingerprint, created_at)
            values ('eeeeeeee-0000-4000-8000-000000000002', ${bookingId}, ${saleId}, ${RECORDER}, 'dddddddd-0000-4000-8000-000000000004', 'f', '2026-12-14T10:00:00.000Z')`,
      ),
    );
    expect(engineErrorMessage(missing)).toMatch(
      /NOT NULL constraint failed: booking_advances.purpose/,
    );
  });
});
