import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  captureError,
  CORE_MIGRATIONS,
  FOREIGN_KEY_VIOLATION,
  isRefusal,
  products,
  UNIQUE_VIOLATION,
} from "../../index.js";
import type { Database } from "../../index.js";
import { checkFailed, refusalOn, triggerRaised } from "../../constraint-target.js";
import { seedPerson } from "../../testing/seed.js";
import { useVenueDb } from "../../testing/venue-db.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
});

let db: Database;
beforeAll(() => {
  db = suite.db;
});

async function product(): Promise<string> {
  return (
    await db.insert(products).values({ name: "Wine", unitPrice: 1 }).returning({ id: products.id })
  )[0]!.id;
}

interface Row {
  productId: string;
  recordedBy: string;
  startsOn?: string;
  recordedOn?: string;
  recordedAt?: string;
  rate?: number;
  recordingSeq?: number;
}

function insert(row: Row) {
  const id = randomUUID();
  return db.all<{ id: string }>(
    sql`insert into takeaway_vat_corrections
          (id, recording_id, recording_seq, product_id, starts_on, rate, recorded_on, recorded_at,
            recorded_by)
        values (${id}, ${randomUUID()}, ${row.recordingSeq ?? 1}, ${row.productId},
          ${row.startsOn ?? "2026-11-01"},
          ${row.rate ?? 2100}, ${row.recordedOn ?? "2026-12-01"},
          ${row.recordedAt ?? "2026-12-01T10:00:00.123Z"},
          ${row.recordedBy})
        returning id`,
  );
}

describe("takeaway_vat_corrections", () => {
  it("keeps a correction of an earlier day", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    expect(insert({ productId, recordedBy })).toHaveLength(1);
  });

  it("refuses a correction starting on or after the day it was recorded", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    for (const startsOn of ["2026-12-01", "2026-12-02"]) {
      const error = await captureError(async () =>
        insert({ productId, recordedBy, startsOn, recordedOn: "2026-12-01" }),
      );
      expect(checkFailed(error, "takeaway_vat_corrections_starts_on_ck")).toBe(true);
    }
  });

  it("refuses a recording number below 1", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    for (const recordingSeq of [0, -1]) {
      const error = await captureError(async () => insert({ productId, recordedBy, recordingSeq }));
      expect(checkFailed(error, "takeaway_vat_corrections_recording_seq_ck")).toBe(true);
    }
    expect(insert({ productId, recordedBy, recordingSeq: 1 })).toHaveLength(1);
  });

  it("refuses a second row of one product with the same recording number", async () => {
    const productId = await product();
    const other = await product();
    const recordedBy = await seedPerson(db);
    expect(insert({ productId, recordedBy, recordingSeq: 7 })).toHaveLength(1);

    const error = await captureError(async () =>
      insert({ productId, recordedBy, recordingSeq: 7, rate: 1000 }),
    );

    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "takeaway_vat_corrections",
        columns: ["product_id", "recording_seq"],
      }),
    ).toBe(true);
    expect(insert({ productId: other, recordedBy, recordingSeq: 7 })).toHaveLength(1);
    expect(insert({ productId, recordedBy, recordingSeq: 8 })).toHaveLength(1);
  });

  it("refuses a rate above 100% or below 0%", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    for (const rate of [10001, -1]) {
      const error = await captureError(async () => insert({ productId, recordedBy, rate }));
      expect(checkFailed(error, "takeaway_vat_corrections_rate_ck")).toBe(true);
    }
    expect(insert({ productId, recordedBy, rate: 0, recordingSeq: 1 })).toHaveLength(1);
    expect(insert({ productId, recordedBy, rate: 10000, recordingSeq: 2 })).toHaveLength(1);
  });

  it("refuses a day that is not spelled yyyy-mm-dd", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    for (const [row, constraint] of [
      [{ startsOn: "2026-1-01" }, "takeaway_vat_corrections_starts_on_day_ck"],
      [{ startsOn: "2026-11-01 " }, "takeaway_vat_corrections_starts_on_day_ck"],
      [{ recordedOn: "2026-12-1" }, "takeaway_vat_corrections_recorded_on_day_ck"],
      [{ recordedOn: "2026/12/01" }, "takeaway_vat_corrections_recorded_on_day_ck"],
    ] as const) {
      const error = await captureError(async () => insert({ productId, recordedBy, ...row }));
      expect(checkFailed(error, constraint)).toBe(true);
    }
  });

  it("refuses a recorded instant not in toISOString() form", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    for (const recordedAt of [
      "2026-12-01T10:00:00Z",
      "2026-12-01T10:00:00.123+00:00",
      "2026-12-01 10:00:00.123Z",
    ]) {
      const error = await captureError(async () => insert({ productId, recordedBy, recordedAt }));
      expect(checkFailed(error, "takeaway_vat_corrections_recorded_at_ck")).toBe(true);
    }
  });

  it("refuses an unknown product and an unknown person", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    for (const row of [
      { productId: randomUUID(), recordedBy },
      { productId, recordedBy: randomUUID() },
    ]) {
      const error = await captureError(async () => insert(row));
      expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    }
  });

  it("points product and person at their tables, restricting a delete", () => {
    const keys = db.all<{ from: string; table: string; on_delete: string }>(
      sql`select "from", "table", on_delete from pragma_foreign_key_list('takeaway_vat_corrections')
          order by "from"`,
    );
    expect(keys).toEqual([
      { from: "product_id", table: "products", on_delete: "RESTRICT" },
      { from: "recorded_by", table: "persons", on_delete: "RESTRICT" },
    ]);
  });

  it("refuses an update and a delete", async () => {
    const productId = await product();
    const recordedBy = await seedPerson(db);
    const [row] = insert({ productId, recordedBy });
    const update = await captureError(async () =>
      db.run(sql`update takeaway_vat_corrections set rate = 1000 where id = ${row!.id}`),
    );
    expect(triggerRaised(update, "takeaway_vat_corrections is append-only")).toBe(true);
    const remove = await captureError(async () =>
      db.run(sql`delete from takeaway_vat_corrections where id = ${row!.id}`),
    );
    expect(triggerRaised(remove, "takeaway_vat_corrections is append-only")).toBe(true);
  });
});
