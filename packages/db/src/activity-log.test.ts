import { withFoldedPersonKeys, withFoldedPersonChanges } from "@waitron/db";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { eq, type Query } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core/query-builders/select";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  pruneActivityLog,
  recordActivities,
  recordActivity,
  readActivityForSubject,
  readActivityInRange,
  readActivityForPerson,
} from "./activity-log.js";
import { CORE_CHANGE_SOURCES } from "./classification.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { persons } from "./schema/identity/persons.js";
import { activityLog } from "./schema/activity-log.js";
import { withTransaction } from "./tenancy.js";
import type { Transaction } from "./client.js";
import { seedDevice, seedVenue } from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";

async function plans(read: () => Promise<unknown>) {
  const queries: Query[] = [],
    details: string[] = [];
  const prototype = SQLiteSelectBase.prototype as unknown as {
    _prepare(oneTime?: boolean): unknown;
    toSQL(): Query;
  };
  const prepare = prototype._prepare;
  const builder = vi.spyOn(prototype, "_prepare").mockImplementation(function (
    this: { toSQL(): Query },
    oneTime,
  ) {
    queries.push(this.toSQL());
    return prepare.call(this, oneTime);
  });
  const nativePrepare = DatabaseSync.prototype.prepare;
  const native = vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
    this: DatabaseSync,
    text,
  ) {
    const query = queries.find((entry) => entry.sql === text);
    if (query !== undefined)
      details.push(
        ...nativePrepare
          .call(this, `explain query plan ${text}`)
          .all(...(query.params as SQLInputValue[]))
          .map((row) => String(row.detail)),
      );
    return nativePrepare.call(this, text);
  });
  try {
    await read();
    return details.join("\n");
  } finally {
    native.mockRestore();
    builder.mockRestore();
  }
}

function typeCases(tx: Transaction) {
  void recordActivity(tx, {
    kind: "settings.saved",
    subjectId: "probe",
    personId: null,
    // @ts-expect-error settings history carries no document value
    data: { revision: 1, doc: {} },
  });
  void recordActivity(tx, {
    // @ts-expect-error unknown kind
    kind: "membership.node_renamed",
    subjectId: "node",
    personId: null,
    data: { term: 3 },
  });
  void recordActivity(tx, {
    kind: "membership.node_cleared",
    subjectId: "node",
    personId: null,
    // @ts-expect-error term is required
    data: {},
  });
  void recordActivity(tx, {
    kind: "membership.node_cleared",
    subjectId: "node",
    personId: null,
    // @ts-expect-error clearance carries no contact URL
    data: { term: 3, contactUrl: "https://a.example" },
  });
  void recordActivity(tx, {
    kind: "membership.node_cleared",
    subjectId: "node",
    personId: null,
    // @ts-expect-error term is numeric
    data: { term: "3" },
  });
  void recordActivity(tx, {
    kind: "deferred_payment_export.downloaded",
    subjectId: "deferred-payment-export",
    personId: null,
    // @ts-expect-error the download names no customer from the file
    data: { from: "2026-11-01", to: "2026-11-02", rows: 1, customerTaxId: "x" },
  });
  // @ts-expect-error the actor must be stated
  void recordActivity(tx, {
    kind: "membership.node_cleared",
    subjectId: "node",
    data: { term: 3 },
  });
}
void typeCases;

describe("activity log", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let actor: string, other: string;
  const at = new Date("2026-11-08T10:00:00.000Z");
  beforeEach(async () => {
    const rows = await suite.db
      .insert(persons)
      .values(withFoldedPersonKeys([{ displayName: "Actor" }, { displayName: "Other" }]))
      .returning();
    actor = rows[0]!.id;
    other = rows[1]!.id;
  });
  afterEach(() => vi.useRealTimers());
  function add(subjectId = "node", time = at, personId: string | null = actor) {
    return withTransaction(suite.db, (tx) =>
      recordActivity(tx, {
        kind: "membership.node_cleared",
        subjectId,
        personId,
        at: time,
        data: { term: 3 },
      }),
    );
  }
  it("reads the venue from the start up to but excluding the end, newest writes first on ties", async () => {
    const end = new Date(at.getTime() + 2);
    await add("before", new Date(at.getTime() - 1));
    await add("first", at);
    await add("second", at, other);
    await add("end", end);
    await add("latest", new Date(at.getTime() + 1), null);

    const entries = await readActivityInRange(suite.db, at, end);
    expect(entries.map((entry) => [entry.subjectId, entry.personName])).toEqual([
      ["latest", null],
      ["second", "Other"],
      ["first", "Actor"],
    ]);
  });

  it("records its kind's subject kind stamped with the server clock", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    const entry = await withTransaction(suite.db, (tx) =>
      recordActivity(tx, {
        kind: "membership.node_removed",
        subjectId: "node",
        personId: actor,
        data: { contactUrl: "https://a.example", term: 3 },
      }),
    );
    expect(entry).toEqual({ id: expect.any(String), at });
    expect(await suite.db.select().from(activityLog)).toEqual([
      {
        id: entry.id,
        at,
        kind: "membership.node_removed",
        subjectKind: "node",
        subjectId: "node",
        personId: actor,
        deviceId: null,
        data: { contactUrl: "https://a.example", term: 3 },
      },
    ]);
  });
  it("forwards the requesting device to the stored entry", async () => {
    await seedVenue(suite.db, {
      name: "Venue",
      invoiceLocales: ["en"],
    });
    const { deviceId } = await seedDevice(suite.db);
    const entry = await withTransaction(suite.db, (tx) =>
      recordActivity(tx, {
        kind: "membership.node_cleared",
        subjectId: "node",
        personId: actor,
        deviceId,
        data: { term: 3 },
      }),
    );
    expect(
      await suite.db
        .select({ deviceId: activityLog.deviceId })
        .from(activityLog)
        .where(eq(activityLog.id, entry.id)),
    ).toEqual([{ deviceId }]);
  });
  it("replays an explicitly identified activity without changing its stored time", async () => {
    const entry = {
      id: "retryable-activity",
      kind: "membership.node_cleared" as const,
      subjectId: "node",
      personId: actor,
      data: { term: 3 },
      at,
    };
    const first = await withTransaction(suite.db, (tx) => recordActivity(tx, entry));
    expect(first.id).toBe(entry.id);
    expect(
      await withTransaction(suite.db, (tx) =>
        recordActivity(tx, { ...entry, at: new Date(at.getTime() + 1000) }),
      ),
    ).toEqual(first);
    expect((await suite.db.select().from(activityLog)).map((row) => [row.id, row.at])).toEqual([
      [entry.id, at],
    ]);
  });
  it("records many entries in statements bounded by the bound-value limit, each with its kind's subject kind", async () => {
    const subjects = Array.from({ length: 5000 }, (_, i) => `node-${i}`);
    const inserts = await withTransaction(suite.db, async (tx) => {
      const insert = vi.spyOn(tx, "insert");
      await recordActivities(tx, [
        ...subjects.map((subjectId) => ({
          kind: "membership.node_cleared" as const,
          subjectId,
          personId: actor,
          data: { term: 3 },
          at,
        })),
        {
          kind: "product.takeaway_vat_corrected" as const,
          subjectId: "soup",
          personId: actor,
          data: { from: "2026-03-16", rate: "21.00", recordingId: "recording" },
          at,
        },
      ]);
      return insert.mock.calls.length;
    });
    expect(inserts).toBeGreaterThan(1);
    const rows = await suite.db.select().from(activityLog);
    expect(rows).toHaveLength(subjects.length + 1);
    expect(new Set(rows.map((row) => row.id)).size).toBe(subjects.length + 1);
    expect(rows.map((row) => row.subjectId).sort()).toEqual([...subjects, "soup"].sort());
    expect(
      rows.filter((row) => row.subjectKind !== "node").map((row) => [row.kind, row.subjectKind]),
    ).toEqual([["product.takeaway_vat_corrected", "product"]]);
    expect(rows[0]).toEqual({
      id: expect.any(String),
      at,
      kind: "membership.node_cleared",
      subjectKind: "node",
      subjectId: rows[0]!.subjectId,
      personId: actor,
      deviceId: null,
      data: { term: 3 },
    });
  });
  it("records many entries stamped with the server clock and writes nothing for none", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    await withTransaction(suite.db, (tx) => recordActivities(tx, []));
    expect(await suite.db.select().from(activityLog)).toEqual([]);
    await withTransaction(suite.db, (tx) =>
      recordActivities(tx, [
        { kind: "membership.node_cleared", subjectId: "node", personId: null, data: { term: 3 } },
      ]),
    );
    expect((await suite.db.select().from(activityLog)).map((row) => row.at)).toEqual([at]);
  });
  it("records the time it is given", async () => {
    const time = new Date("2026-01-01T00:00:00.000Z");
    const entry = await add("node", time);
    expect(entry.at).toEqual(time);
    expect((await suite.db.select().from(activityLog))[0]!.at).toEqual(time);
  });
  it("writes nothing when its transaction rolls back", async () => {
    await expect(
      withTransaction(suite.db, async (tx) => {
        await recordActivity(tx, {
          kind: "membership.node_cleared",
          subjectId: "node",
          personId: actor,
          data: { term: 3 },
        });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await suite.db.select().from(activityLog)).toEqual([]);
  });
  it("reads a subject oldest first, ties in written order, with the person's current name", async () => {
    const first = await add();
    const second = await add();
    const earlier = await add("node", new Date("2026-01-01T00:00:00.000Z"));
    await add("other-node");
    await suite.db.insert(activityLog).values({
      at,
      kind: "membership.node_cleared",
      subjectKind: "other",
      subjectId: "node",
      personId: actor,
      data: { term: 3 },
    });
    const entries = await readActivityForSubject(suite.db, { kind: "node", id: "node" });
    expect(entries.map((entry) => entry.id)).toEqual([earlier.id, first.id, second.id]);
    expect(entries.map((entry) => [entry.personName, entry.subjectPersonName])).toEqual([
      ["Actor", null],
      ["Actor", null],
      ["Actor", null],
    ]);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ displayName: "Anonymised" }))
      .where(eq(persons.id, actor));
    expect(
      (await readActivityForSubject(suite.db, { kind: "node", id: "node" })).map(
        (entry) => entry.personName,
      ),
    ).toEqual(["Anonymised", "Anonymised", "Anonymised"]);
  });
  it("filters subject kinds and returns nothing for an empty kind list", async () => {
    const cleared = await add();
    await suite.db.insert(activityLog).values({
      at,
      kind: "membership.node_removed",
      subjectKind: "node",
      subjectId: "node",
      data: { contactUrl: "https://a.example", term: 3 },
    });
    expect(
      (
        await readActivityForSubject(
          suite.db,
          { kind: "node", id: "node" },
          { kinds: ["membership.node_cleared"] },
        )
      ).map((entry) => entry.id),
    ).toEqual([cleared.id]);
    expect(
      await readActivityForSubject(suite.db, { kind: "node", id: "node" }, { kinds: [] }),
    ).toEqual([]);
    expect(await readActivityForSubject(suite.db, { kind: "node", id: "absent" })).toEqual([]);
  });
  it("reads what the person did and what was done to them, with current names", async () => {
    const own = await add();
    const [subject] = await suite.db
      .insert(activityLog)
      .values({
        at,
        kind: "membership.node_removed",
        subjectKind: "person",
        subjectId: actor,
        personId: other,
        data: { contactUrl: "https://a.example", term: 3 },
      })
      .returning();
    await add("node", at, other);
    await add("node", at, null);
    const entries = await readActivityForPerson(suite.db, actor);
    expect(entries.map((entry) => entry.id)).toEqual([own.id, subject!.id]);
    expect(entries.map((entry) => [entry.personName, entry.subjectPersonName])).toEqual([
      ["Actor", null],
      ["Other", "Actor"],
    ]);
    expect(
      (await readActivityForPerson(suite.db, actor, { kinds: ["membership.node_removed"] })).map(
        (entry) => entry.id,
      ),
    ).toEqual([subject!.id]);
    expect(await readActivityForPerson(suite.db, actor, { kinds: [] })).toEqual([]);
  });
  it("keeps entries with no actor and returns null names", async () => {
    await add("node", at, null);
    expect((await readActivityForSubject(suite.db, { kind: "node", id: "node" }))[0]).toMatchObject(
      { personId: null, personName: null, subjectPersonName: null },
    );
  });
  it("each reader's query uses its index", async () => {
    await add();
    const subject = await plans(() =>
      readActivityForSubject(suite.db, { kind: "node", id: "node" }),
    );
    expect(subject).toContain("activity_log_subject_idx");
    expect(subject).not.toContain("SCAN activity_log");
    const person = await plans(() => readActivityForPerson(suite.db, actor));
    expect(person).toContain("activity_log_person_at_idx");
    expect(person).toContain("activity_log_subject_idx");
    expect(person).not.toContain("SCAN activity_log");
    const filteredSubject = await plans(() =>
      readActivityForSubject(
        suite.db,
        { kind: "node", id: "node" },
        { kinds: ["membership.node_cleared"] },
      ),
    );
    expect(filteredSubject).toContain("activity_log_subject_idx");
    expect(filteredSubject).not.toContain("activity_log_kind_at_idx");
    const filteredPerson = await plans(() =>
      readActivityForPerson(suite.db, actor, { kinds: ["membership.node_cleared"] }),
    );
    expect(filteredPerson).toContain("activity_log_person_at_idx");
    expect(filteredPerson).toContain("activity_log_subject_idx");
    expect(filteredPerson).not.toContain("activity_log_kind_at_idx");
  });
  it("prunes only entries before the cutoff in bounded batches", async () => {
    const cutoff = new Date("2026-10-15T04:00:00.000Z");
    const older = await add("older", new Date("2026-10-01T00:00:00.000Z"));
    const before = await add("before", new Date("2026-10-15T03:59:59.999Z"));
    const boundary = await add("boundary", cutoff);
    const recent = await add("recent", new Date("2026-11-01T00:00:00.000Z"));
    const prune = (limit: number) =>
      withTransaction(suite.db, (tx) => pruneActivityLog(tx, cutoff, limit));
    expect(await prune(1)).toBe(1);
    expect((await suite.db.select().from(activityLog)).map((row) => row.id)).not.toContain(
      older.id,
    );
    expect((await suite.db.select().from(activityLog)).map((row) => row.id)).toContain(before.id);
    expect(await prune(2)).toBe(1);
    expect(await prune(2)).toBe(0);
    expect((await suite.db.select().from(activityLog)).map((row) => row.id).sort()).toEqual(
      [boundary.id, recent.id].sort(),
    );
  });
  it("rolls pruning back with the caller's transaction", async () => {
    const row = await add("old", new Date("2026-01-01T00:00:00.000Z"));
    await expect(
      withTransaction(suite.db, async (tx) => {
        expect(await pruneActivityLog(tx, at, 2)).toBe(1);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect((await suite.db.select().from(activityLog)).map((entry) => entry.id)).toEqual([row.id]);
  });
  it("is a live-update source", () => {
    expect(CORE_CHANGE_SOURCES).toContainEqual({
      table: "activity_log",
      type: "activity_log",
      related: [],
    });
  });
});
