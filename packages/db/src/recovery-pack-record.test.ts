import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS } from "./migrations.js";
import {
  RECOVERY_PACK_SETTINGS,
  defineSettingsDocument,
  readPackRecord,
  readPackRecordForSave,
  readSettings,
  removePackRecord,
  savePackRecord,
  saveSettings,
} from "./index.js";
import { settings } from "./schema/settings.js";
import { seedPerson } from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";
import { withTransaction } from "./tenancy.js";

const record = {
  number: 3,
  madeAt: "2026-11-30T10:15:00.000Z",
  madeBy: null,
  cloudQr: true,
  masterKeyPack: 2,
  masterKeySince: "2026-11-20T08:00:00.000Z",
};

describe("the recovery pack record", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  it("answers null while nothing is saved", async () => {
    expect(await readPackRecord(suite.db)).toBeNull();
  });

  it("reads back what was saved, with the maker as the document's saver", async () => {
    const madeBy = await seedPerson(suite.db);
    await withTransaction(suite.db, (tx) => savePackRecord(tx, { ...record, madeBy }));
    expect(await readPackRecord(suite.db)).toEqual({ ...record, madeBy });
    expect(await suite.db.select().from(settings)).toMatchObject([
      { module: "recovery_pack", revision: 1, updatedBy: madeBy },
    ]);
    const next = { ...record, number: 4, madeBy: null, cloudQr: false };
    await withTransaction(suite.db, (tx) => savePackRecord(tx, next));
    expect(await withTransaction(suite.db, (tx) => readPackRecord(tx))).toEqual(next);
    expect(await suite.db.select().from(settings)).toMatchObject([
      { module: "recovery_pack", revision: 2, updatedBy: null },
    ]);
  });

  it("saves under the revision it read, and refuses once another save came between", async () => {
    expect(await readPackRecordForSave(suite.db)).toEqual({ record: null, revision: 0 });
    await withTransaction(suite.db, (tx) => savePackRecord(tx, record, 0));
    const read = await readPackRecordForSave(suite.db);
    expect(read).toEqual({ record, revision: 1 });
    const next = { ...record, number: 4 };
    await withTransaction(suite.db, (tx) => savePackRecord(tx, next, read.revision));
    await expect(
      withTransaction(suite.db, (tx) =>
        savePackRecord(tx, { ...record, number: 5 }, read.revision),
      ),
    ).rejects.toMatchObject({
      code: "settings.out_of_date",
      params: { module: "recovery_pack", revision: 2 },
    });
    await expect(
      withTransaction(suite.db, (tx) => savePackRecord(tx, { ...record, number: 5 }, 0)),
    ).rejects.toMatchObject({ code: "settings.out_of_date" });
    expect(await readPackRecordForSave(suite.db)).toEqual({ record: next, revision: 2 });
  });

  it("is removed alone, after which a read answers null and a save starts again at revision 0", async () => {
    const other = defineSettingsDocument<{ kept: boolean }>({
      module: "other_document",
      version: 1,
      transfers: false,
      defaults: () => ({ kept: false }),
      parse: (doc) => ({ ok: true, doc: doc as { kept: boolean } }),
    });
    await withTransaction(suite.db, async (tx) => {
      await savePackRecord(tx, record, 0);
      await saveSettings(tx, other, { doc: { kept: true }, expectedRevision: 0, personId: null });
    });
    await withTransaction(suite.db, (tx) => removePackRecord(tx));
    expect(await readPackRecordForSave(suite.db)).toEqual({ record: null, revision: 0 });
    expect(await readSettings(suite.db, other)).toEqual({ doc: { kept: true }, revision: 1 });
    await withTransaction(suite.db, (tx) => savePackRecord(tx, record, 0));
    expect(await readPackRecordForSave(suite.db)).toEqual({ record, revision: 1 });
  });

  it("is declared as a core document that never travels in an export", () => {
    expect(RECOVERY_PACK_SETTINGS).toMatchObject({
      module: "recovery_pack",
      version: 1,
      transfers: false,
    });
  });

  it("refuses any other field, a master key pack outside 1 to its number, and a non-yes/no cloudQr", () => {
    const parse = RECOVERY_PACK_SETTINGS.parse;
    expect(parse(record)).toEqual({ ok: true, doc: record });
    expect(parse({ ...record, masterKeyPack: 3 })).toEqual({
      ok: true,
      doc: { ...record, masterKeyPack: 3 },
    });
    expect(parse({ ...record, masterKeyPack: 1 }).ok).toBe(true);
    expect(parse({ ...record, received: true })).toEqual({ ok: false, field: "received" });
    expect(parse({ ...record, masterKeyPack: 4 })).toEqual({ ok: false, field: "masterKeyPack" });
    expect(parse({ ...record, masterKeyPack: 0 })).toEqual({ ok: false, field: "masterKeyPack" });
    expect(parse({ ...record, masterKeyPack: 1.5 })).toEqual({
      ok: false,
      field: "masterKeyPack",
    });
    expect(parse({ ...record, cloudQr: "yes" })).toEqual({ ok: false, field: "cloudQr" });
    expect(parse({ ...record, cloudQr: 1 })).toEqual({ ok: false, field: "cloudQr" });
    expect(parse({ ...record, number: 0, masterKeyPack: 0 })).toEqual({
      ok: false,
      field: "number",
    });
    expect(parse({ ...record, number: "3" })).toEqual({ ok: false, field: "number" });
    expect(parse({ ...record, madeAt: "yesterday" })).toEqual({ ok: false, field: "madeAt" });
    expect(parse({ ...record, madeBy: "Ana" })).toEqual({ ok: false, field: "madeBy" });
    expect(parse({ ...record, cloudQr: undefined })).toEqual({ ok: false, field: "cloudQr" });
    expect(parse([record])).toEqual({ ok: false, field: "doc" });
    expect(parse(null)).toEqual({ ok: false, field: "doc" });
  });

  it("refuses a record without the time the current master key took over, or with a garbled one", () => {
    const parse = RECOVERY_PACK_SETTINGS.parse;
    const missing: Partial<typeof record> = { ...record };
    delete missing.masterKeySince;
    expect(parse(missing)).toEqual({ ok: false, field: "masterKeySince" });
    for (const masterKeySince of [
      "",
      "2026-11-20",
      "2026-11-20T08:00:00Z",
      "not a time",
      null,
      Date.parse(record.masterKeySince),
    ])
      expect(parse({ ...record, masterKeySince }), String(masterKeySince)).toEqual({
        ok: false,
        field: "masterKeySince",
      });
  });

  it("refuses to save a record its parse refuses", async () => {
    await expect(
      withTransaction(suite.db, (tx) => savePackRecord(tx, { ...record, masterKeyPack: 9 })),
    ).rejects.toMatchObject({
      code: "settings.invalid",
      params: { module: "recovery_pack", field: "masterKeyPack" },
    });
    expect(await readPackRecord(suite.db)).toBeNull();
  });
});
