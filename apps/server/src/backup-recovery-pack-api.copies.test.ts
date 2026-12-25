import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readPackRecord, savePackRecord, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ProvisionedNode } from "@waitron/module";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { writeArchiveSettings, type ArchiveSettings } from "./archive-settings.js";
import { mountBackupRecoveryPackMakeApi } from "./backup-recovery-pack-api.js";
import { createTurns } from "./backup-turns.js";
import { loadRecoveryPackFonts } from "./invoice-font.js";
import { deleteStreamSettings, writeStreamSettings } from "./stream-host.js";
import { storeArchivePart } from "./testing/backup-settings.js";
import { mintMasterKey } from "./testing/master-key.js";
import { firstPageText } from "./testing/pack-first-page.js";
import {
  PACK_ARCHIVES,
  PACK_BUCKET,
  PACK_RING,
  packRequests,
  seedPackVenue,
} from "./testing/recovery-pack-make.js";
import { WaitingMasterKeyHolder } from "./waiting-master-key.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const sockets: TLSSocket[] = [];
let node: ProvisionedNode;
let admin: { personId: string; token: string };
let stateDir: string;
let key: string;
let f: ReturnType<typeof packRequests>;

beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "pack-copies-state-"));
  ({ node, admin } = await seedPackVenue(suite.db));
  key = (await mintMasterKey(suite.db)).secret;
  const app = new Hono();
  mountBackupRecoveryPackMakeApi(
    app,
    {
      db: suite.db,
      ring: PACK_RING,
      node,
      turns: createTurns(),
      waitingMasterKey: new WaitingMasterKeyHolder(),
      readBoxEnv: async () => ({}),
      backups: () => ({ recoveryKey: undefined }),
      backupCheck: {} as never,
      loadFonts: loadRecoveryPackFonts,
      now: () => new Date("2026-12-23T09:00:00.000Z"),
      stateDir,
      stream: { reload: async (write) => void (await write?.()) },
      sealedState: { refresh: async () => "sealed" },
      reloadBackups: async () => {},
      masterKeyTaken: async () => {},
    },
    () => {},
  );
  f = packRequests(app, { token: () => admin.token, sockets });
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await rm(stateDir, { recursive: true, force: true });
});

const change = (body: (tx: Transaction) => Promise<unknown>) => withTransaction(suite.db, body);
const saveArchives = (over: Partial<ArchiveSettings>) =>
  change((tx) => writeArchiveSettings(tx, PACK_RING, { ...PACK_ARCHIVES, ...over }, null));
const saveStream = (over: Partial<typeof PACK_BUCKET>) =>
  change((tx) => writeStreamSettings(tx, PACK_RING, { ...PACK_BUCKET, ...over }, null));
const noCopies = () =>
  change(async (tx) => {
    await deleteStreamSettings(tx, null);
    await storeArchivePart(tx, null);
  });

async function print(): Promise<Uint8Array> {
  const response = await f.make(key);
  expect(response.status).toBe(200);
  return new Uint8Array(await response.arrayBuffer());
}
async function status(): Promise<Record<string, unknown>> {
  const response = await f.status();
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}
const changed = async () => (await status()).copiesChanged;
const digest = async () => (await readPackRecord(suite.db))?.copiesDigest;

describe("a printed pack's places", () => {
  it("are on the paper and recorded as a digest, with no access key or secret anywhere", async () => {
    const archiveKeys = {
      accessKeyId: "AKIAARCHIVEKNOWN",
      secretAccessKey: "archive-secret-known",
    };
    await saveArchives({
      destinations: [
        {
          kind: "s3",
          id: "bucket",
          bucket: { ...PACK_BUCKET, ...archiveKeys, bucket: "daily-bucket", prefix: "archives/" },
        },
      ],
    });
    const bytes = await print();
    const text = await firstPageText(bytes);
    for (const place of ["venue-bucket", "eu-west-1", "Folder: shop", "daily-bucket", "archives"])
      expect(text).toContain(place);
    expect(await digest()).toMatch(/^[0-9a-f]{64}$/);
    const everything = [
      text,
      Buffer.from(bytes).toString("latin1"),
      JSON.stringify(await readRecoveryPackPdf(bytes)),
      JSON.stringify(await readPackRecord(suite.db)),
      JSON.stringify(await status()),
    ].join("\n");
    for (const secret of [
      PACK_BUCKET.accessKeyId,
      PACK_BUCKET.secretAccessKey,
      ...Object.values(archiveKeys),
    ])
      expect(everything.replace(/\s+/g, "")).not.toContain(secret);
    expect(JSON.stringify([await readPackRecord(suite.db), await status()])).not.toMatch(
      /bucket"|eu-west-1|archives/,
    );
  });

  it("are current after a print and after only a key or a schedule changes, until a bucket does", async () => {
    await print();
    expect(await changed()).toBe(false);
    await saveStream({ accessKeyId: "AKIANEW", secretAccessKey: "new-secret" });
    await saveArchives({ schedule: { kind: "interval", ms: 3_600_000 } });
    expect(await changed()).toBe(false);
    await saveStream({ bucket: "moved-bucket" });
    expect(await changed()).toBe(true);
    await print();
    expect(await changed()).toBe(false);
  });

  it("are out of date once backups are turned on, and not once the only ones it names are turned off", async () => {
    await noCopies();
    expect(await firstPageText(await print())).toContain(
      "No copies were set up when this pack was made.",
    );
    expect(await digest()).toBeUndefined();
    expect(await changed()).toBe(false);
    await saveArchives({});
    expect(await changed()).toBe(true);
    await print();
    expect(await changed()).toBe(false);
    await saveArchives({ enabled: false });
    expect(await changed()).toBe(false);
  });

  it("are out of date when one of two copies is turned off, and not when none is left", async () => {
    await print();
    await saveArchives({ enabled: false });
    expect(await changed()).toBe(true);
    await noCopies();
    expect(await changed()).toBe(false);
  });

  it("are unknown to an older record, which is out of date only while there are copies", async () => {
    expect(await status()).toMatchObject({ latest: null, copiesChanged: false });
    await change((tx) =>
      savePackRecord(tx, {
        number: 1,
        madeAt: "2026-12-01T09:00:00.000Z",
        madeBy: null,
        cloudQr: false,
        masterKeyPack: 1,
      }),
    );
    expect(await changed()).toBe(true);
    await noCopies();
    expect(await changed()).toBe(false);
  });

  it("wait with a new master key until its confirmation", async () => {
    await print();
    const before = await digest();
    await saveStream({ bucket: "moved-bucket" });
    const made = await f.make(true);
    await made.arrayBuffer();
    expect(await digest()).toBe(before);
    expect(await changed()).toBe(true);
    expect((await f.confirm(made)).status).toBe(204);
    expect(await digest()).not.toBe(before);
    expect(await changed()).toBe(false);
  });

  it("stay recorded when the setup offer is answered", async () => {
    await change((tx) => savePackRecord(tx, { pending: true }));
    await print();
    const used = await f.post("/api/backup/recovery-pack/used", { masterKey: key });
    expect(used.status).toBe(204);
    expect(await digest()).toMatch(/^[0-9a-f]{64}$/);
    expect(await changed()).toBe(false);
  });
});

describe("places a pack cannot print", () => {
  it.each([
    [
      "the document is another version's",
      () => suite.db.run(sql`update settings set version = 99 where module = 'backup'`),
    ],
    [
      "the scheduled backups' part is damaged",
      () =>
        suite.db.run(
          sql`update settings set doc = json_set(doc, '$.archive', json('{}')) where module = 'backup'`,
        ),
    ],
  ])("still give a pack and a status when %s", async (_name, damage) => {
    await print();
    damage();
    expect(await status()).toMatchObject({ copiesChanged: null, canCheckBackup: false });
    expect(await firstPageText(await print())).toContain(
      "The places could not be read when this pack was made.",
    );
    expect(await digest()).toBeUndefined();
    expect(await changed()).toBeNull();
  });

  it.each([
    ["are too long", "f".repeat(9000), "The places are too long to print."],
    [
      "have a character the paper cannot show",
      "東京",
      "The places have characters that cannot be printed here.",
    ],
  ])(
    "give a pack and no digest when they %s, so the pack stays out of date",
    async (_name, prefix, notice) => {
      await saveStream({ prefix });
      expect(await firstPageText(await print())).toContain(notice);
      expect(await digest()).toBeUndefined();
      expect(await changed()).toBe(true);
    },
  );
});
