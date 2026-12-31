import { departments, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { usualStay, usualStayAt } from "./stay.js";
import { keptFor, paintDay, sittings } from "./testing/booking-slot.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";

it.each([
  ["2026-03-29T01:30:00+01:00", "2026-03-29T00:30:00.000Z", "2026-03-29T02:30:00.000Z"],
  ["2026-10-25T02:30:00+02:00", "2026-10-25T00:30:00.000Z", "2026-10-25T02:30:00.000Z"],
])(
  "keeps the table for two elapsed hours from %s across the clock change",
  (local, arrivesAt, untilAt) => {
    expect(usualStay(new Date(local))).toEqual({ arrivesAt, untilAt });
  },
);

describe("the usual stay of an arrival", () => {
  const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
  const FRIDAY = "2027-01-08";

  async function stays(active: boolean, times: readonly string[]) {
    await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "06:00" });
    return withTransaction(suite.db, async (tx) => {
      const [room] = await tx
        .insert(departments)
        .values({ name: "Room", tradingName: "Room" })
        .returning();
      const departmentId = room!.id;
      await paintDay(tx, departmentId, FRIDAY, {
        "10:00-12:00": keptFor(90),
        "13:00-15:00": sittings("13:00"),
        "20:00-02:00": sittings("20:30"),
      });
      await tx.update(departments).set({ active }).where(eq(departments.id, departmentId));
      const kept = [];
      for (const time of times) {
        const date = time < "06:00" ? "2027-01-09" : FRIDAY;
        const arrival = new Date(`${date}T${time}+01:00`);
        kept.push(await usualStayAt(tx, { departmentId, businessDay: FRIDAY, time, arrival }));
      }
      return kept;
    });
  }
  const until = (local: string, openEnded: boolean) => ({
    untilAt: new Date(`${local}+01:00`).toISOString(),
    openEnded,
  });

  it("follows the profile painted then, and is two hours where nothing is painted", async () => {
    expect(await stays(true, ["11:00:00", "14:00:00", "17:00:00", "21:00:00", "00:30:00"])).toEqual(
      [
        until("2027-01-08T12:30", false),
        until("2027-01-08T20:30", false),
        until("2027-01-08T19:00", false),
        until("2027-01-09T06:00", true),
        // Saturday is not painted; Friday's evening is.
        until("2027-01-09T06:00", true),
      ],
    );
  });

  it("is two hours in a deleted department, whose old bookings can still be opened", async () => {
    expect(await stays(false, ["11:00:00"])).toEqual([until("2027-01-08T13:00", false)]);
  });
});
