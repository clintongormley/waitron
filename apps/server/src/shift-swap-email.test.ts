import { personHolding, confineTo } from "./testing/session-holding.js";
import { expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { CORE_MIGRATIONS, outgoingMail, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { persons } from "@waitron/identity";
import { insertDraftShift } from "@waitron/workforce/test/fixtures.js";
import { WORKFORCE_MIGRATIONS, rosterVersions, withdrawSwap } from "@waitron/workforce";
import { requestSwapAndNotify, offerSwapAndNotify, shiftSwapMail } from "./shift-swap-email.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  setup: async (db) => {
    await seedVenue(db, { name: "Bistro", invoiceLocales: ["es-ES"] });
  },
});
it("queues only active addressees and rechecks the offer and recipient before delivery", async () => {
  const db = suite.db;
  const now = new Date("2026-01-04T10:00:00Z");
  vi.setSystemTime(now);
  try {
    const [asker, other, third] = await seedPersons(db, [
      { displayName: "Sam", email: "sam@example.org", locale: "en-GB" },
      { displayName: "Pat", email: "pat@example.org" },
      { displayName: "Lee", email: "lee@example.org" },
      { displayName: "Kim" },
      { displayName: "Alex", email: "alex@example.org", status: "suspended" },
    ]);
    const fromShiftId = await insertDraftShift(db, { personId: asker!.id });
    const toShiftId = await insertDraftShift(db, {
      personId: other!.id,
      startsAt: "2026-01-05T07:00:00Z",
      endsAt: "2026-01-05T08:00:00Z",
    });
    await db.update(rosterVersions).set({ status: "published", publishedAt: now.toISOString() });
    const request = (toPersonId: string | null) =>
      withTransaction(db, (tx) =>
        requestSwapAndNotify(tx, {
          requestedByPersonId: asker!.id,
          fromShiftId,
          toPersonId,
          toShiftId: null,
        }),
      );
    const read = (id: string) =>
      db.select().from(outgoingMail).where(eq(outgoingMail.subjectId, id));
    const owner = shiftSwapMail(
      "en-GB",
      async () =>
        new Map([
          [fromShiftId, "T".repeat(90)],
          [toShiftId, "Bar"],
        ]),
    );
    const inspector = await personHolding(db, ["invoice.inspect"], {
      email: "inspector@example.org",
    });
    const named = await request(other!.id);
    expect((await read(named)).map((m) => m.personId)).toEqual([other!.id]);
    const [namedRow] = await read(named);
    expect(await owner.claim(db, namedRow!, now)).toMatchObject({
      prepared: { facts: { kind: "named" } },
    });
    expect(await owner.claim(db, { ...namedRow!, personId: third!.id }, now)).toBeNull();
    await withTransaction(db, (tx) => withdrawSwap(tx, { personId: asker!.id, swapId: named }));
    const requestId = await request(null);
    const mail = await read(requestId);
    expect(mail.map((m) => m.personId).sort()).toEqual([other!.id, third!.id].sort());
    const offer = await withTransaction(db, (tx) =>
      offerSwapAndNotify(tx, { requestId, personId: other!.id, toShiftId }),
    );
    const cover = await withTransaction(db, (tx) =>
      offerSwapAndNotify(tx, { requestId, personId: third!.id, toShiftId: null }),
    );
    const [coverRow] = await read(cover);
    expect(await owner.claim(db, coverRow!, now)).toMatchObject({
      prepared: { facts: { kind: "cover" } },
    });
    const [row] = await read(offer);
    expect(row).toMatchObject({ personId: asker!.id, notAfter: "2026-01-05T07:00:00.000Z" });
    const patMail = mail.find((m) => m.personId === other!.id)!;
    expect(await owner.claim(db, patMail, now)).toMatchObject({
      prepared: { facts: { kind: "ask" } },
    });
    await confineTo(db, other!.id, ["invoice.inspect"]);
    expect(await owner.claim(db, patMail, now)).toBeNull();
    expect(await read(await request(inspector))).toEqual([]);
    const claim = await owner.claim(db, row!, now);
    if (!claim || "later" in claim) throw new Error("Missing offer");
    expect(claim.recipient).toBe("sam@example.org");
    const message = await owner.compose(claim.prepared, row!);
    expect(message.staffNotice).toMatchObject({
      class: "shift_swap",
      facts: {
        kind: "swap",
        name: "Pat",
        shift: { area: "T".repeat(80) },
        returnShift: { area: "Bar" },
      },
    });
    expect(message.html).toContain("A shift swap offer");
    expect(message.text).toContain("Pat offers to work your shift");
    await withTransaction(db, (tx) => withdrawSwap(tx, { swapId: offer, personId: other!.id }));
    expect(await owner.readRetry(db, row!, now)).toBeNull();
    await db.update(persons).set({ status: "suspended" }).where(eq(persons.id, third!.id));
    expect(
      await owner.claim(
        db,
        mail.find((m) => m.personId === third!.id)!,
        now,
      ),
    ).toBeNull();
    expect(await owner.claim(db, coverRow!, now)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
