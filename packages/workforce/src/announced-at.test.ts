import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { seedFixtureVenue, seedPerson } from "../test/fixtures.js";
import { createAbsence, listPendingAbsences, setAbsenceStatus } from "./absences.js";
import { WorkforceBackend } from "./clocking.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { shifts } from "./schema/shifts.js";
import { acceptSwap, decideSwap, requestSwap } from "./shift-swaps.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const backend = new WorkforceBackend();
const first = "2026-01-01T10:00:00.000Z";
const second = "2026-01-05T10:00:00.000Z";
const period = "2026-01-12";
const shift = (day: number) => ({
  startsAt: `2026-01-${day}T09:00:00Z`,
  endsAt: `2026-01-${day}T17:00:00Z`,
  startsOffsetMinutes: 0,
  endsOffsetMinutes: 0,
});

beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedFixtureVenue(suite.db);
  vi.setSystemTime(new Date(first));
  return () => {
    vi.useRealTimers();
  };
});

it("dates new hours on publication and keeps the first notice for unchanged or restored hours", async () => {
  const personId = await seedPerson(suite.db);
  const other = await seedPerson(suite.db, "Jo");
  await withTransaction(suite.db, async (tx) => {
    const dates = async (versionId: string) =>
      (
        await tx
          .select()
          .from(shifts)
          .where(eq(shifts.rosterVersionId, versionId))
          .orderBy(shifts.startsAt)
      ).map((row) => row.announcedAt);
    const versionId = await backend.createRosterVersion(tx, { period });
    const ids: string[] = [];
    for (const day of [12, 13, 14, 15, 16]) {
      ids.push(await backend.addShift(tx, { versionId, personId, ...shift(day) }));
    }
    await backend.publishRoster(tx, { versionId });
    expect(await dates(versionId)).toEqual([first, first, first, first, first]);

    vi.setSystemTime(new Date(second));
    const draft = await backend.copyPublishedToDraft(tx, { versionId });
    const id = (i: number) => draft.shiftIds.get(ids[i]!)!;
    await backend.updateShift(tx, { shiftId: id(1), endsAt: "2026-01-13T18:00:00Z" });
    await backend.updateShift(tx, { shiftId: id(2), personId: other });
    await backend.updateShift(tx, { shiftId: id(3), startsAt: "2026-01-15T08:00:00Z" });
    expect(await dates(draft.versionId)).toEqual([first, null, null, null, first]);
    await backend.updateShift(tx, { shiftId: id(3), startsAt: shift(15).startsAt });
    await backend.removeShift(tx, { shiftId: id(4) });
    for (const day of [16, 17]) {
      await backend.addShift(tx, { versionId: draft.versionId, personId, ...shift(day) });
    }
    expect(await dates(draft.versionId)).toEqual([first, null, null, first, first, null]);
    await backend.publishRoster(tx, { versionId: draft.versionId });
    expect(await dates(draft.versionId)).toEqual([first, second, second, first, first, second]);
    const third = await backend.copyPublishedToDraft(tx, { versionId: draft.versionId });
    await backend.updateShift(tx, {
      shiftId: third.shiftIds.get(id(1))!,
      endsAt: shift(13).endsAt,
    });
    expect((await dates(third.versionId))[1]).toBeNull();
  });
});

it("keeps notice through an agreed swap and removal of another shift for leave", async () => {
  const personId = await seedPerson(suite.db);
  const other = await seedPerson(suite.db, "Jo");
  const manager = await seedPerson(suite.db, "Sam");
  await withTransaction(suite.db, async (tx) => {
    const versionId = await backend.createRosterVersion(tx, { period });
    const fromShiftId = await backend.addShift(tx, { versionId, personId, ...shift(12) });
    await backend.addShift(tx, { versionId, personId, ...shift(13) });
    await backend.publishRoster(tx, { versionId });
    vi.setSystemTime(new Date(second));
    const swapId = await requestSwap(tx, {
      requestedByPersonId: personId,
      fromShiftId,
      toPersonId: other,
      toShiftId: null,
    });
    await acceptSwap(tx, { swapId, acceptingPersonId: other });
    await decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: manager });
    const absenceId = await createAbsence(tx, {
      personId,
      kind: "holiday",
      startsOn: "2026-01-13",
      endsOn: "2026-01-13",
      note: null,
    });
    const [pending] = await listPendingAbsences(tx);
    await setAbsenceStatus(tx, {
      absenceId,
      status: "approved",
      decidedByPersonId: manager,
      preview: pending!.preview,
    });
    expect(
      await tx.select().from(shifts).where(eq(shifts.rosterVersionId, versionId)),
    ).toMatchObject([{ id: fromShiftId, personId: other, announcedAt: first }]);
  });
});
