import { sql } from "drizzle-orm";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listAbsencesForPerson,
  listOwnShifts,
  listShiftsForPerson,
  listSwapsForPerson,
  publishedShifts,
} from "./schedule-reads.js";
import { setBreakRule } from "./pay-periods.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WorkforceBackend } from "./clocking.js";
import { acceptSwap, offerSwap, requestSwap, listPendingSwaps } from "./shift-swaps.js";
import {
  insertAbsence,
  insertDraftShift,
  insertRosterVersion,
  insertShiftSwap,
  seedFixtureVenue,
  seedPerson,
} from "../test/fixtures.js";

let publishedVersionId: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedFixtureVenue(db);
    publishedVersionId = await insertRosterVersion(db, {});
    await db.execute(
      sql`update roster_versions set status='published', published_at='2026-01-01T00:00:00Z' where id=${publishedVersionId}`,
    );
  },
});

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

describe("listOwnShifts", () => {
  const rule = (counts = false) =>
    run((tx) => setBreakRule(tx, { minutes: 15, overMinutes: 360, counts }));
  const own = async (times: [string, string][], from: string, to: string) => {
    const personId = await seedPerson(suite.db, crypto.randomUUID());
    for (const [startsAt, endsAt] of times)
      await insertDraftShift(suite.db, {
        personId,
        rosterVersionId: publishedVersionId,
        startsAt,
        endsAt,
      });
    return (await run((tx) => listOwnShifts(tx, { personId, from, to }))).map(
      ({ startsAt, plannedMinutes }) => [startsAt, plannedMinutes],
    );
  };
  const touching: [string, string][] = [
    ["2026-01-05T17:00:00Z", "2026-01-05T23:00:00Z"],
    ["2026-01-05T23:00:00Z", "2026-01-06T00:00:00Z"],
    ["2026-01-06T00:00:00Z", "2026-01-06T03:00:00Z"],
  ];

  it("takes one unpaid break from a day cut in two touching shifts, and one from each of two apart", async () => {
    await rule();
    expect(
      await own(
        [
          ["2026-01-05T09:00:00Z", "2026-01-05T13:00:00Z"],
          ["2026-01-05T13:00:00Z", "2026-01-05T17:15:00Z"],
          ["2026-01-06T00:00:00Z", "2026-01-06T07:00:00Z"],
          ["2026-01-06T08:00:00Z", "2026-01-06T15:00:00Z"],
        ],
        "2026-01-05",
        "2026-01-07",
      ),
    ).toEqual([
      ["2026-01-05T09:00:00Z", 240],
      ["2026-01-05T13:00:00Z", 240],
      ["2026-01-06T00:00:00Z", 405],
      ["2026-01-06T08:00:00Z", 405],
    ]);
  });

  it("counts shifts touching across either edge of the period together, and lists only the period's own", async () => {
    await rule();
    expect(await own(touching, "2026-01-06", "2026-01-07")).toEqual([
      ["2026-01-06T00:00:00Z", 165],
    ]);
    expect(await own(touching, "2026-01-05", "2026-01-06")).toEqual([
      ["2026-01-05T17:00:00Z", 360],
      ["2026-01-05T23:00:00Z", 60],
    ]);
  });

  it("keeps the whole length when breaks count as work", async () => {
    await rule(true);
    expect(
      await own([["2026-01-05T09:00:00Z", "2026-01-05T17:15:00Z"]], "2026-01-05", "2026-01-06"),
    ).toEqual([["2026-01-05T09:00:00Z", 495]]);
  });

  it("decides the period by the shift's local date", async () => {
    const personId = await seedPerson(suite.db, crypto.randomUUID());
    const id = await insertDraftShift(suite.db, {
      personId,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-05T23:30:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-06T03:30:00Z",
      endsOffsetMinutes: 60,
    });
    const ids = async (from: string, to: string) =>
      (await run((tx) => listOwnShifts(tx, { personId, from, to }))).map((row) => row.id);
    expect(await ids("2026-01-05", "2026-01-06")).toEqual([]);
    expect(await ids("2026-01-06", "2026-01-07")).toEqual([id]);
  });
});

describe("listShiftsForPerson", () => {
  it("shows only published shifts while drafts and superseded shifts stay hidden", async () => {
    const personId = await seedPerson(suite.db, `publication-${crypto.randomUUID()}`);
    await seedFixtureVenue(suite.db);
    const published = publishedVersionId;
    const draft = await insertRosterVersion(suite.db, {});
    const superseded = await insertRosterVersion(suite.db, {});
    await suite.db.execute(
      sql`update roster_versions set status='superseded', published_at='2025-12-31T00:00:00Z' where id=${superseded}`,
    );
    const visible = await insertDraftShift(suite.db, {
      personId,
      rosterVersionId: published,
    });
    await suite.db.execute(sql`update shifts set setup_minutes=15, setup_note='Set tables',
      cleanup_minutes=30, cleanup_note='Fold chairs' where id=${visible}`);
    for (const rosterVersionId of [draft, superseded]) {
      await insertDraftShift(suite.db, { personId, rosterVersionId });
    }
    const rows = await run((tx) =>
      listShiftsForPerson(tx, { personId, from: "2026-01-05", to: "2026-01-12" }),
    );
    expect(rows.map((row) => row.id)).toEqual([visible]);
    expect(rows[0]).toMatchObject({
      setupMinutes: 15,
      setupNote: "Set tables",
      cleanupMinutes: 30,
      cleanupNote: "Fold chairs",
    });
    const hours = await run((tx) =>
      publishedShifts(tx, { from: "2026-01-05", to: "2026-01-12" }, personId),
    );
    expect(hours[0]!.shift).not.toHaveProperty("setupNote");
    expect(hours[0]!.shift).not.toHaveProperty("cleanupNote");
  });

  it("supplies the venue zone for noted shifts across a clock change", async () => {
    const personId = await seedPerson(suite.db, crypto.randomUUID());
    const id = await insertDraftShift(suite.db, {
      personId,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-03-29T00:30:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-03-29T03:00:00Z",
      endsOffsetMinutes: 120,
    });
    await suite.db.execute(
      sql`update shifts set setup_minutes=60, setup_note='Set tables' where id=${id}`,
    );
    const rows = await run((tx) =>
      listShiftsForPerson(tx, { personId, from: "2026-03-29", to: "2026-03-30" }),
    );
    expect(rows[0]).toMatchObject({ timeZone: "Europe/Madrid" });
  });

  it("returns only the requester's shifts in the window (never a second person's), ordered by starts_at", async () => {
    const me = await seedPerson(suite.db, `me-${crypto.randomUUID()}`);
    const other = await seedPerson(suite.db, `other-${crypto.randomUUID()}`);
    // Two of mine, seeded out of starts_at order, plus one of the other person's in the same window.
    const late = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-06T09:00:00Z",
      endsAt: "2026-01-06T17:00:00Z",
    });
    const early = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-05T09:00:00Z",
      endsAt: "2026-01-05T17:00:00Z",
    });
    await insertDraftShift(suite.db, {
      personId: other,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-05T10:00:00Z",
      endsAt: "2026-01-05T18:00:00Z",
    });
    const rows = await run((tx) =>
      listShiftsForPerson(tx, { personId: me, from: "2026-01-05", to: "2026-01-08" }),
    );
    expect(rows.map((r) => r.id)).toEqual([early, late]);
    expect(rows[0]).toEqual({
      id: early,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-05T09:00:00Z",
      startsOffsetMinutes: 0,
      endsAt: "2026-01-05T17:00:00Z",
      endsOffsetMinutes: 0,
      description: null,
    });
  });

  it("uses a HALF-OPEN [from, to) local-date window — a shift at `from` is in, one at `to` is out", async () => {
    const me = await seedPerson(suite.db, `me-${crypto.randomUUID()}`);
    const before = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-04T09:00:00Z",
      endsAt: "2026-01-04T17:00:00Z",
    });
    const atFrom = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-05T09:00:00Z",
      endsAt: "2026-01-05T17:00:00Z",
    });
    const atTo = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-06T09:00:00Z",
      endsAt: "2026-01-06T17:00:00Z",
    });
    const rows = await run((tx) =>
      listShiftsForPerson(tx, { personId: me, from: "2026-01-05", to: "2026-01-06" }),
    );
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual([atFrom]);
    expect(ids).not.toContain(before);
    expect(ids).not.toContain(atTo);
  });

  it("compares the LOCAL wall date (offset-aware), not the raw UTC instant", async () => {
    // 23:30Z at +60 is local 01-06, outside the window, though its UTC date is 01-05.
    const me = await seedPerson(suite.db, `me-${crypto.randomUUID()}`);
    const rollsOver = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: publishedVersionId,
      startsAt: "2026-01-05T23:30:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-06T03:30:00Z",
      endsOffsetMinutes: 60,
    });
    const rows = await run((tx) =>
      listShiftsForPerson(tx, { personId: me, from: "2026-01-05", to: "2026-01-06" }),
    );
    expect(rows.map((r) => r.id)).not.toContain(rollsOver);
  });
});

describe("listSwapsForPerson", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2025-12-01T10:00:00Z"));
    return () => {
      vi.useRealTimers();
    };
  });

  async function twoPeople(): Promise<{ me: string; other: string }> {
    const me = await seedPerson(suite.db, `me-${crypto.randomUUID()}`);
    const other = await seedPerson(suite.db, `other-${crypto.randomUUID()}`);
    return { me, other };
  }

  it("shows all replies to the asker and only a colleague's own reply to that colleague", async () => {
    const { me, other } = await twoPeople();
    const third = await seedPerson(suite.db, "third colleague");
    const backend = new WorkforceBackend();
    const rosterVersionId = await run((tx) =>
      backend.createRosterVersion(tx, { period: "2027-03-01" }),
    );
    const fromShiftId = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId,
      startsAt: "2027-03-01T10:00:00Z",
      endsAt: "2027-03-01T16:00:00Z",
    });
    await run((tx) => backend.publishRoster(tx, { versionId: rosterVersionId }));
    const read = (personId: string) => run((tx) => listSwapsForPerson(tx, { personId }));
    const requestId = await run((tx) =>
      requestSwap(tx, { requestedByPersonId: me, fromShiftId, toPersonId: null, toShiftId: null }),
    );
    const offer = (personId: string) =>
      run((tx) => offerSwap(tx, { requestId, personId, toShiftId: null }));
    const inactive = await seedPerson(suite.db, "inactive colleague");
    await suite.db.run(sql`update persons set status='suspended' where id=${inactive}`);
    expect(await read(inactive)).toEqual([]);
    const first = await offer(other);
    expect(await read(third)).toMatchObject([{ id: requestId, toPersonId: null }]);
    expect(JSON.stringify(await read(third))).not.toContain(first);
    vi.setSystemTime(new Date("2025-12-01T10:01:00Z"));
    const second = await offer(third);
    expect(await read(me)).toMatchObject([
      { id: requestId, offers: [{ id: first }, { id: second }] },
    ]);
    const theirs = await read(other);
    expect(theirs).toMatchObject([{ id: requestId, myOffer: { id: first } }]);
    expect(theirs[0]).not.toHaveProperty("offers");
    await run((tx) => acceptSwap(tx, { swapId: second, acceptingPersonId: me }));
    expect(await read(me)).toMatchObject([{ id: second, status: "accepted" }]);
    expect(await read(other)).toMatchObject([{ id: first, status: "rejected" }]);
    expect(await read(third)).toMatchObject([{ id: second, status: "accepted" }]);
  });

  it("returns swaps I REQUESTED and swaps OFFERED TO ME with the right direction, and nobody else's", async () => {
    const { me, other } = await twoPeople();
    const third = await seedPerson(suite.db, `third-${crypto.randomUUID()}`);
    const myShift = await insertDraftShift(suite.db, { personId: me });
    const theirShift = await insertDraftShift(suite.db, { personId: other });
    const othersShift = await insertDraftShift(suite.db, { personId: other });
    const requestedByMe = await insertShiftSwap(suite.db, {
      requestedByPersonId: me,
      fromShiftId: myShift,
      toPersonId: other,
      createdAt: "2026-03-01T10:00:00Z",
    });
    const offeredToMe = await insertShiftSwap(suite.db, {
      requestedByPersonId: other,
      fromShiftId: theirShift,
      toPersonId: me,
      createdAt: "2026-03-02T10:00:00Z",
    });
    const notMine = await insertShiftSwap(suite.db, {
      requestedByPersonId: other,
      fromShiftId: othersShift,
      toPersonId: third,
    });
    const rows = await run((tx) => listSwapsForPerson(tx, { personId: me }));
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual([offeredToMe, requestedByMe]);
    expect(ids).not.toContain(notMine);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(requestedByMe)!.direction).toBe("requested_by_me");
    expect(byId.get(offeredToMe)!.direction).toBe("offered_to_me");
    expect(byId.get(offeredToMe)).toEqual({
      id: offeredToMe,
      otherPersonName: expect.stringMatching(/^other-/),
      requestedByPersonId: other,
      fromShiftId: theirShift,
      toPersonId: me,
      toShiftId: null,
      status: "requested",
      createdAt: "2026-03-02T10:00:00Z",
      direction: "offered_to_me",
      paused: true,
      fromShift: null,
      toShift: null,
    });
  });

  it("withdraws changed and outgoing offers and keeps published history on decided swaps", async () => {
    const { me, other } = await twoPeople();
    const backend = new WorkforceBackend();
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-12-07" }));
    const original = {
      startsAt: "2026-12-07T21:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-12-08T00:00:00Z",
      endsOffsetMinutes: 120,
    };
    const fromShiftId = await insertDraftShift(suite.db, {
      personId: me,
      rosterVersionId: versionId,
      ...original,
    });
    const returning = {
      startsAt: "2026-12-08T08:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-12-08T13:00:00Z",
      endsOffsetMinutes: 60,
    };
    const toShiftId = await insertDraftShift(suite.db, {
      personId: other,
      rosterVersionId: versionId,
      ...returning,
    });
    await run((tx) => backend.publishRoster(tx, { versionId }));
    const exchange = { requestedByPersonId: me, toPersonId: other, fromShiftId, toShiftId };
    const pending = await insertShiftSwap(suite.db, exchange);
    const decided = await insertShiftSwap(suite.db, { ...exchange, status: "approved" });
    const rejected = await insertShiftSwap(suite.db, { ...exchange, status: "rejected" });
    const read = async (personId: string, id: string) =>
      (await run((tx) => listSwapsForPerson(tx, { personId }))).find((row) => row.id === id);
    expect(await read(me, pending)).toMatchObject({ fromShift: original, toShift: returning });
    vi.setSystemTime(new Date(original.startsAt));
    for (const id of [me, other]) expect.soft(await read(id, pending)).toBeUndefined();
    vi.setSystemTime(new Date("2025-12-01T10:00:00Z"));
    const reassignedReturn = await insertShiftSwap(suite.db, { ...exchange, toPersonId: me });
    expect(await read(me, reassignedReturn)).toMatchObject({
      fromShift: original,
      toShift: null,
      paused: false,
    });
    const draft = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    const copiedShiftId = draft.shiftIds.get(fromShiftId)!;
    const newStart = "2026-12-07T17:00:00Z";
    const late = await insertShiftSwap(suite.db, exchange);
    const decidedInDraft = await insertShiftSwap(suite.db, {
      ...exchange,
      fromShiftId: copiedShiftId,
      status: "rejected",
    });
    for (const personId of [me, other]) {
      expect(await read(personId, pending)).toMatchObject({
        fromShift: original,
        toShift: returning,
        paused: true,
      });
      expect(await read(personId, late)).toMatchObject({
        fromShift: original,
        toShift: returning,
        paused: true,
      });
      expect(await read(personId, decidedInDraft)).toMatchObject({
        fromShift: null,
        toShift: returning,
        paused: false,
      });
    }

    await run((tx) => backend.updateShift(tx, { shiftId: copiedShiftId, startsAt: newStart }));
    for (const personId of [me, other]) expect(await read(personId, pending)).toBeUndefined();
    const draftOnly = await insertShiftSwap(suite.db, { ...exchange, fromShiftId: copiedShiftId });
    expect(await read(other, draftOnly)).toMatchObject({
      fromShift: null,
      toShift: returning,
      paused: true,
    });
    await run((tx) =>
      backend.updateShift(tx, { shiftId: copiedShiftId, startsAt: original.startsAt }),
    );
    await run((tx) => backend.publishRoster(tx, { versionId: draft.versionId }));
    expect(await read(other, pending)).toBeUndefined();
    expect(await read(other, late)).toBeUndefined();
    vi.setSystemTime(new Date(original.startsAt));
    expect(await read(other, decided)).toMatchObject({ fromShift: original, toShift: returning });
    expect(await read(other, rejected)).toMatchObject({ fromShift: original, toShift: returning });
  });

  it.each([
    ["reassign", "2026-12-14"],
    ["change offset", "2026-12-21"],
    ["remove offered", "2026-12-28"],
    ["remove return", "2027-01-04"],
    ["change end time", "2027-01-11"],
  ] as const)(
    "withdraws an accepted swap from both people and Approvals on %s",
    async (edit, period) => {
      const { me, other } = await twoPeople();
      const assignee = await seedPerson(suite.db, `assignee-${crypto.randomUUID()}`);
      const backend = new WorkforceBackend();
      const versionId = await run((tx) => backend.createRosterVersion(tx, { period }));
      const offeredStart = `${period}T09:00:00Z`;
      const returnStart = `${period}T10:00:00Z`;
      const fromShiftId = await insertDraftShift(suite.db, {
        personId: me,
        rosterVersionId: versionId,
        startsAt: offeredStart,
        endsAt: `${period}T17:00:00Z`,
      });
      const toShiftId = await insertDraftShift(suite.db, {
        personId: other,
        rosterVersionId: versionId,
        startsAt: returnStart,
        endsAt: `${period}T18:00:00Z`,
      });
      await run((tx) => backend.publishRoster(tx, { versionId }));
      const swapId = await insertShiftSwap(suite.db, {
        requestedByPersonId: me,
        toPersonId: other,
        fromShiftId,
        toShiftId,
        status: "accepted",
      });
      const draft = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
      const offeredCopy = draft.shiftIds.get(fromShiftId)!;
      const returnCopy = draft.shiftIds.get(toShiftId)!;
      await run((tx) => backend.updateShift(tx, { shiftId: offeredCopy, startsAt: offeredStart }));
      expect((await run(listPendingSwaps)).map(({ id }) => id)).toContain(swapId);
      await run((tx) => {
        switch (edit) {
          case "reassign":
            return backend.updateShift(tx, { shiftId: offeredCopy, personId: assignee });
          case "change offset":
            return backend.updateShift(tx, { shiftId: returnCopy, endsOffsetMinutes: 60 });
          case "change end time":
            return backend.updateShift(tx, { shiftId: returnCopy, endsAt: `${period}T19:00:00Z` });
          case "remove offered":
            return backend.removeShift(tx, { shiftId: offeredCopy });
          case "remove return":
            return backend.removeShift(tx, { shiftId: returnCopy });
        }
      });
      for (const personId of [me, other]) {
        const rows = await run((tx) => listSwapsForPerson(tx, { personId }));
        expect(rows.map(({ id }) => id)).not.toContain(swapId);
      }
      expect((await run(listPendingSwaps)).map(({ id }) => id)).not.toContain(swapId);
    },
  );
});

describe("listAbsencesForPerson", () => {
  it("returns only the requester's absences (all statuses), ordered by starts_on desc", async () => {
    const me = await seedPerson(suite.db, `me-${crypto.randomUUID()}`);
    const other = await seedPerson(suite.db, `other-${crypto.randomUUID()}`);
    // A requested and a rejected: every status shows, unlike the manager queue.
    const mineEarly = await insertAbsence(suite.db, {
      personId: me,
      startsOn: "2026-02-01",
      endsOn: "2026-02-03",
      status: "requested",
    });
    const mineLate = await insertAbsence(suite.db, {
      personId: me,
      startsOn: "2026-03-10",
      endsOn: "2026-03-12",
      status: "rejected",
    });
    const theirs = await insertAbsence(suite.db, {
      personId: other,
      startsOn: "2026-02-15",
      endsOn: "2026-02-16",
    });
    const rows = await run((tx) => listAbsencesForPerson(tx, { personId: me }));
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual([mineLate, mineEarly]);
    expect(ids).not.toContain(theirs);
    expect(rows.map((r) => r.status)).toEqual(["rejected", "requested"]);
    expect(rows[0]).toEqual({
      id: mineLate,
      personId: me,
      kind: "holiday",
      startsOn: "2026-03-10",
      endsOn: "2026-03-12",
      status: "rejected",
      note: null,
      createdAt: expect.any(String),
    });
  });
});
