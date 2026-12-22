import {
  CHECK_VIOLATION,
  CORE_MIGRATIONS,
  FOREIGN_KEY_VIOLATION,
  UNIQUE_VIOLATION,
  captureError,
  engineErrorMessage,
  isRefusal,
  newId,
  refusalError,
  refusalOn,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { deviceOrigin, jobOrigin } from "@waitron/shared";
import { AppError } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  appendToChain,
  readChainHead,
  readChain,
  type ChainKey,
  type TimeEntryAppend,
} from "./chain.js";
import { verifyChain } from "./chain-hash.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { timeEntries } from "./schema/time-entries.js";
import { planningEveryStatement } from "../test/query-plans.js";
import { seedFixtureVenue, seedPerson } from "../test/fixtures.js";

// Concurrent appenders are ./chain.concurrency.test.ts's subject, not this suite's.
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});

let personId: string;
let nodeId: string;

beforeEach(async () => {
  await seedTaxpayer(suite.db);
  personId = await seedPerson(suite.db);
  await seedFixtureVenue(suite.db);
  nodeId = await seedNode(suite.db);
});

function key(node = nodeId): ChainKey {
  return { nodeId: node };
}

function inputAt(at: string): TimeEntryAppend {
  return {
    personId,
    entryKind: "in",
    eventAt: at,
    eventOffsetMinutes: 0,
    recordedByPersonId: personId,
    origin: jobOrigin("dashboard"),
  };
}

function clockEvent(): TimeEntryAppend {
  return inputAt("2026-01-05T09:00:00Z");
}

async function seedDeviceAt(): Promise<string> {
  const { deviceId } = await seedDevice(suite.db, {});
  return deviceId;
}

describe("appendToChain", () => {
  it("assigns sequence_no 1 and genesis shape to the first entry", async () => {
    const result = await suite.db.transaction((tx) =>
      appendToChain(tx, key(), inputAt("2026-01-05T09:00:00Z")),
    );
    expect(result.sequenceNo).toBe(1);
    const [first] = await readChain(suite.db, key());
    expect(first?.isFirstEntry).toBe(true);
    expect(first?.prevEntryHash).toBeNull();
    expect(first?.entryHash).toMatch(/^[0-9A-F]{64}$/);
    expect(first?.entryHash).toBe(result.entryHash);
  });

  it("chains the second entry to the first via prev_entry_hash", async () => {
    await suite.db.transaction((tx) => appendToChain(tx, key(), inputAt("2026-01-05T09:00:00Z")));
    await suite.db.transaction((tx) => appendToChain(tx, key(), inputAt("2026-01-05T17:00:00Z")));
    const [first, second] = await readChain(suite.db, key());
    expect(second?.sequenceNo).toBe(2);
    expect(second?.isFirstEntry).toBe(false);
    expect(second?.prevEntryHash).toBe(first?.entryHash);
  });

  it("advances the chain head to the entry just written", async () => {
    const { id, entryHash } = await suite.db.transaction((tx) =>
      appendToChain(tx, key(), inputAt("2026-01-05T09:00:00Z")),
    );
    const { rows } = await suite.db.execute<{
      sequence_no: number;
      last_entry_id: string;
      last_entry_hash: string;
      last_recorded_at: string | null;
    }>(sql`
      select sequence_no, id as last_entry_id, entry_hash as last_entry_hash, recorded_at as last_recorded_at from time_entries
      where node_id = ${nodeId}`);
    expect(rows[0]).toMatchObject({
      sequence_no: 1,
      last_entry_id: id,
      last_entry_hash: entryHash,
    });
    expect(rows[0]!.last_recorded_at).not.toBeNull();
  });

  it("keeps one chain per node for every person on it", async () => {
    const colleague = await seedPerson(suite.db, "Luis");
    await suite.db.transaction((tx) =>
      appendToChain(tx, { nodeId }, inputAt("2026-01-05T09:00:00Z")),
    );
    await suite.db.transaction((tx) =>
      appendToChain(
        tx,
        { nodeId },
        { ...inputAt("2026-01-05T09:30:00Z"), personId: colleague, recordedByPersonId: colleague },
      ),
    );
    const chain = await readChain(suite.db, { nodeId });
    expect(chain.map((e) => [e.personId, e.sequenceNo])).toEqual([
      [personId, 1],
      [colleague, 2],
    ]);
    expect(verifyChain(chain)).toEqual({ ok: true });
  });

  it("keeps one chain per node; two nodes do not collide", async () => {
    // Two nodes write one venue across a promotion, taking the same sequence_no values.
    const nodeB = await seedNode(suite.db);
    const k1 = key(nodeId);
    const k2 = key(nodeB);
    await suite.db.transaction((tx) => appendToChain(tx, k1, clockEvent()));
    await suite.db.transaction((tx) => appendToChain(tx, k1, clockEvent()));
    await suite.db.transaction((tx) => appendToChain(tx, k2, clockEvent()));
    expect((await readChain(suite.db, k1)).map((e) => e.sequenceNo)).toEqual([1, 2]);
    expect((await readChain(suite.db, k2)).map((e) => e.sequenceNo)).toEqual([1]);
    expect(verifyChain(await readChain(suite.db, k1))).toEqual({ ok: true });
    expect(verifyChain(await readChain(suite.db, k2))).toEqual({ ok: true });
  });

  it("keeps recorded_at non-decreasing per chain when the clock steps backward", async () => {
    const k = key();
    let t = Date.parse("2026-09-07T08:00:05.000Z");
    const clock = () => new Date(t);
    await suite.db.transaction((tx) => appendToChain(tx, k, clockEvent(), clock));
    t = Date.parse("2026-09-07T08:00:02.000Z"); // steps BACK
    await suite.db.transaction((tx) => appendToChain(tx, k, clockEvent(), clock));
    const rows = await readChain(suite.db, k);
    expect(rows[1]!.recordedAt >= rows[0]!.recordedAt).toBe(true);
    expect(verifyChain(rows)).toEqual({ ok: true });
  });

  it("stamps recorded_at as a whole second from the injected clock", async () => {
    // `.000` is how a whole second is spelled; `time_entries_recorded_at_second_ck` admits no other.
    const clock = () => new Date(Date.parse("2026-09-07T08:00:05.678Z"));
    await suite.db.transaction((tx) => appendToChain(tx, key(), clockEvent(), clock));
    const [row] = await readChain(suite.db, key());
    expect(row?.recordedAt).toBe("2026-09-07T08:00:05.000Z");
    expect(verifyChain(await readChain(suite.db, key()))).toEqual({ ok: true });
  });

  it("produces a chain that re-verifies end to end", async () => {
    for (const at of ["2026-01-05T09:00:00Z", "2026-01-05T13:00:00Z", "2026-01-05T17:00:00Z"]) {
      await suite.db.transaction((tx) => appendToChain(tx, key(), inputAt(at)));
    }
    expect(verifyChain(await readChain(suite.db, key()))).toEqual({ ok: true });
  });

  it("re-verifies an event_at that carries a sub-second fraction", async () => {
    // Hashing the fractional instant while the column stores whole seconds would be a false
    // hash_mismatch on an untouched row.
    await suite.db.transaction((tx) =>
      appendToChain(tx, key(), inputAt("2026-01-05T09:00:00.123Z")),
    );
    expect(verifyChain(await readChain(suite.db, key()))).toEqual({ ok: true });
  });

  it("rejects a raw insert whose event_at carries a sub-second fraction (defence-in-depth CHECK)", async () => {
    // Every other column here is a valid genesis row, so the only constraint this can trip is the
    // event_at one.
    const error = await captureError(() =>
      suite.db.execute(sql`
        insert into time_entries (
          id, person_id, node_id, entry_kind, event_at, event_offset_minutes,
          recorded_by_person_id, captured_by_source, recorded_at, entry_hash, sequence_no,
          is_first_entry
        ) values (${newId()}, ${personId}, ${nodeId}, 'in',
          '2026-01-05T09:00:00.123Z', 0,
          ${personId}, 'dashboard', '2026-01-05T09:00:00.000Z', ${"0".repeat(64)}, 1, true)`),
    );
    // The class alone is also satisfied by the row's other checks, so the constraint name is asserted
    // too.
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toContain("time_entries_event_at_second_ck");
  });

  it("rejects a raw insert whose recorded_at carries a sub-second fraction (defence-in-depth CHECK)", async () => {
    const error = await captureError(() =>
      suite.db.execute(sql`
        insert into time_entries (
          id, person_id, node_id, entry_kind, event_at, event_offset_minutes,
          recorded_by_person_id, captured_by_source, recorded_at, entry_hash, sequence_no,
          is_first_entry
        ) values (${newId()}, ${personId}, ${nodeId}, 'in',
          '2026-01-05T09:00:00.000Z', 0,
          ${personId}, 'dashboard', '2026-01-05T09:00:00.123Z', ${"0".repeat(64)}, 1, true)`),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toContain("time_entries_recorded_at_second_ck");
  });

  /**
   * `time_entries_chain_position_uq` is what makes a fork of the working-time chain impossible
   * (CLAUDE.md §5). Checked from OUTSIDE `appendToChain`, because what it must hold against is a
   * writer that never went through it: a survivor's row out of a restored backup. The engine's
   * message names the COLUMNS, not the index, so the refusal is matched by its columns.
   */
  it("rejects a second entry claiming an occupied chain position", async () => {
    await suite.db.transaction((tx) => appendToChain(tx, key(), inputAt("2026-01-05T09:00:00Z")));
    const fork = {
      personId,
      nodeId,
      entryKind: "out" as const,
      // Clears `time_entries_event_at_second_ck` and `time_entries_chaining_ck`, so the index is what
      // refuses it.
      eventAt: "2026-01-05T18:00:00.000Z",
      eventOffsetMinutes: 0,
      recordedByPersonId: personId,
      capturedBySource: "dashboard" as const,
      recordedAt: "2026-01-05T18:00:00.000Z",
      entryHash: "0".repeat(64),
      prevEntryHash: "1".repeat(64),
      isFirstEntry: false,
    };
    const error = await captureError(() =>
      suite.db.insert(timeEntries).values({ ...fork, sequenceNo: 1 }),
    );
    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "time_entries",
        columns: ["node_id", "sequence_no"],
      }),
    ).toBe(true);
    // The control: the same row at the next free position is accepted, so the refusal above is the
    // POSITION.
    await expect(
      suite.db.insert(timeEntries).values({ ...fork, sequenceNo: 2 }),
    ).resolves.toBeDefined();
  });

  it("retries inside a savepoint, then surfaces exhaustion as attendance.append_contention", async () => {
    // Weaker than its name: this proves exhaustion, but still passes without the savepoint.
    const error = await suite.db
      .transaction(async (tx) => {
        await tx.execute(
          sql.raw(`create trigger collide_append before insert on time_entries
      when new.id <> 'competing'
      begin
        insert into time_entries (id, person_id, node_id, entry_kind, event_at,
          event_offset_minutes, recorded_by_person_id, captured_by_source, recorded_at,
          entry_hash, prev_entry_hash, sequence_no, is_first_entry)
        values ('competing', new.person_id, new.node_id, new.entry_kind, new.event_at,
          new.event_offset_minutes, new.recorded_by_person_id, new.captured_by_source,
          new.recorded_at, new.entry_hash, new.prev_entry_hash, new.sequence_no, new.is_first_entry);
      end`),
        );

        return appendToChain(tx, key(), inputAt("2026-01-05T09:00:00Z"));
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("attendance.append_contention");
    expect((error as AppError).params).toEqual({ nodeId, attempts: 3 });
  });

  it("surfaces exhausted retries as a structured AppError, never a bare string", async () => {
    // appendToChain touches only tx.transaction on this path, so the stub is that one method.
    const alwaysCollides = {
      transaction: () =>
        Promise.reject(
          refusalError({
            unique: { table: "time_entries", columns: ["node_id", "sequence_no"] },
          }),
        ),
    } as never;
    const error = await appendToChain(alwaysCollides, key(), inputAt("2026-01-05T09:00:00Z")).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("attendance.append_contention");
    expect((error as AppError).params).toEqual({ nodeId, attempts: 3 });
  });

  it("does not retry an error that is not a chain collision", async () => {
    // A refusal of a DIFFERENT class is re-thrown untouched.
    const alwaysFk = {
      transaction: () => Promise.reject(refusalError({ foreignKey: true })),
    } as never;
    const error = await appendToChain(alwaysFk, key(), inputAt("2026-01-05T09:00:00Z")).catch(
      (caught: unknown) => caught,
    );
    expect(error).not.toBeInstanceOf(AppError);
    expect(error).toMatchObject({ errcode: FOREIGN_KEY_VIOLATION[0] });
  });

  it("lands the entry on the retry after a refused first attempt, and the refused attempt leaves nothing behind", async () => {
    let calls = 0;
    let firstRefusal: unknown;

    const result = await suite.db.transaction((tx) => {
      const refusedOnce = {
        transaction: <T>(body: (nested: typeof tx) => Promise<T>): Promise<T> => {
          calls += 1;
          if (calls > 1) return tx.transaction(body);
          return tx
            .transaction(async (nested) => {
              await nested.execute(
                sql.raw(`create trigger collide_append before insert on time_entries
                when new.id <> 'competing'
                begin
                  insert into time_entries (id, person_id, node_id, entry_kind, event_at,
                    event_offset_minutes, recorded_by_person_id, captured_by_source, recorded_at,
                    entry_hash, prev_entry_hash, sequence_no, is_first_entry)
                  values ('competing', new.person_id, new.node_id, new.entry_kind, new.event_at,
                    new.event_offset_minutes, new.recorded_by_person_id, new.captured_by_source,
                    new.recorded_at, new.entry_hash, new.prev_entry_hash, new.sequence_no, new.is_first_entry);
                end`),
              );
              return body(nested);
            })
            .catch((error: unknown) => {
              firstRefusal = error;
              throw error;
            });
        },
      } as never;
      return appendToChain(refusedOnce, key(), inputAt("2026-01-05T09:00:00Z"));
    });

    expect(calls).toBe(2);
    expect(
      refusalOn(firstRefusal, UNIQUE_VIOLATION, {
        table: "time_entries",
        columns: ["node_id", "sequence_no"],
      }),
    ).toBe(true);
    const rows = await suite.db
      .select({
        id: timeEntries.id,
        sequenceNo: timeEntries.sequenceNo,
        eventAt: timeEntries.eventAt,
        entryHash: timeEntries.entryHash,
      })
      .from(timeEntries);
    expect(rows).toEqual([
      {
        id: result.id,
        sequenceNo: 1,
        eventAt: "2026-01-05T09:00:00.000Z",
        entryHash: result.entryHash,
      },
    ]);
    expect(result.sequenceNo).toBe(1);
    expect(verifyChain(await readChain(suite.db, key()))).toEqual({ ok: true });
    const { rows: head } = await suite.db.execute<{
      sequence_no: number;
      last_entry_id: string;
      last_entry_hash: string;
    }>(sql`
      select sequence_no, id as last_entry_id, entry_hash as last_entry_hash from time_entries
      where node_id = ${nodeId}`);
    expect(head).toEqual([
      { sequence_no: 1, last_entry_id: result.id, last_entry_hash: result.entryHash },
    ]);
  });
});

describe("appendToChain commits the correction and capture content to the hash", () => {
  // Each tamper edits the READ-BACK row and leaves its stored `entry_hash` untouched: what a direct
  // UPDATE that cannot recompute the chain would leave behind.

  async function chainWithCorrection(deviceId: string) {
    const base = await suite.db.transaction((tx) =>
      appendToChain(tx, key(), {
        personId,
        entryKind: "in",
        eventAt: "2026-01-05T09:00:00Z",
        eventOffsetMinutes: 0,
        recordedByPersonId: personId,
        origin: deviceOrigin(deviceId),
      }),
    );
    await suite.db.transaction((tx) =>
      appendToChain(tx, key(), {
        personId,
        entryKind: "correction",
        eventAt: "2026-01-05T18:00:00Z",
        eventOffsetMinutes: 0,
        recordedByPersonId: personId,
        origin: jobOrigin("dashboard"),
        correctsEntryId: base.id,
        correctionReason: "forgot to clock out",
        correctionStatus: "requested",
        correctionActorId: personId,
      }),
    );
    return readChain(suite.db, key());
  }

  it("re-verifies a device + reason + actor round-trip untampered (the negative control)", async () => {
    const deviceId = await seedDeviceAt();
    const chain = await chainWithCorrection(deviceId);
    expect(chain.map((e) => [e.capturedBySource, e.capturedByDeviceId])).toEqual([
      ["device", deviceId],
      ["dashboard", null],
    ]);
    expect(verifyChain(chain)).toEqual({ ok: true });
  });

  it("flags a correction whose stored reason was rewritten (teeth-test)", async () => {
    const chain = await chainWithCorrection(await seedDeviceAt());
    const tampered = [chain[0]!, { ...chain[1]!, correctionReason: "approved overtime" }];
    expect(verifyChain(tampered)).toEqual({ ok: false, reason: "hash_mismatch", sequenceNo: 2 });
  });

  it("flags a correction whose stored actor was swapped (teeth-test)", async () => {
    const chain = await chainWithCorrection(await seedDeviceAt());
    const tampered = [
      chain[0]!,
      { ...chain[1]!, correctionActorId: "99999999-9999-4999-8999-999999999999" },
    ];
    expect(verifyChain(tampered)).toEqual({ ok: false, reason: "hash_mismatch", sequenceNo: 2 });
  });

  it("refuses a customer as the source of a staff time entry", async () => {
    const error = await captureError(() =>
      suite.db.transaction((tx) =>
        appendToChain(tx, key(), {
          ...clockEvent(),
          origin: { source: "customer", deviceId: null } as unknown as TimeEntryAppend["origin"],
        }),
      ),
    );
    expect(engineErrorMessage(error)).toBe(
      "CHECK constraint failed: time_entries_captured_by_source_ck",
    );
  });

  it("refuses a device source that names no device", async () => {
    const error = await captureError(() =>
      suite.db.transaction((tx) =>
        appendToChain(tx, key(), {
          ...clockEvent(),
          origin: { source: "device", deviceId: null } as unknown as TimeEntryAppend["origin"],
        }),
      ),
    );
    expect(engineErrorMessage(error)).toBe(
      "CHECK constraint failed: time_entries_captured_by_source_device_ck",
    );
  });

  it("refuses a capturing device that does not exist", async () => {
    const error = await captureError(() =>
      suite.db.transaction((tx) =>
        appendToChain(tx, key(), {
          ...clockEvent(),
          origin: deviceOrigin("dddddddd-0000-4000-8000-0000000000aa"),
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("flags a base event whose stored capturing device was swapped (teeth-test)", async () => {
    const chain = await chainWithCorrection(await seedDeviceAt());
    const tampered = [{ ...chain[0]!, capturedByDeviceId: await seedDeviceAt() }, chain[1]!];
    expect(verifyChain(tampered)).toEqual({ ok: false, reason: "hash_mismatch", sequenceNo: 1 });
  });
});

describe("readChainHead", () => {
  it("reads a chain's head through the chain-position index", async () => {
    const plans = await suite.db.transaction(async (tx) => {
      const { recording, statements } = planningEveryStatement(tx);
      await readChainHead(recording, key());
      return statements.flatMap((statement) => statement.plan());
    });
    expect(plans.some((line) => line.includes("time_entries_chain_position_uq"))).toBe(true);
    expect(plans.filter((line) => /SCAN time_entries|TEMP B-TREE/.test(line))).toEqual([]);
  });

  it("reads an empty chain without creating a head row", async () => {
    const head = await suite.db.transaction((tx) => readChainHead(tx, key()));
    expect(head).toEqual({
      sequenceNo: 0,
      lastEntryId: null,
      lastEntryHash: null,
      lastRecordedAt: null,
    });
    const { rows } = await suite.db.execute<{ count: number }>(sql`
      select count(*) as count from time_entries
      where node_id = ${nodeId}`);
    expect(rows[0]?.count).toBe(0);
  });

  it("reads the existing head rather than creating a second one", async () => {
    await suite.db.transaction((tx) => appendToChain(tx, key(), inputAt("2026-01-05T09:00:00Z")));
    const head = await suite.db.transaction((tx) => readChainHead(tx, key()));
    expect(head.sequenceNo).toBe(1);
    expect(head.lastEntryId).not.toBeNull();
    expect(head.lastEntryHash).not.toBeNull();
    expect(head.lastRecordedAt).not.toBeNull();
    const { rows } = await suite.db.execute<{ count: number }>(sql`
      select count(*) as count from time_entries
      where node_id = ${nodeId}`);
    expect(rows[0]?.count).toBe(1);
  });
});
