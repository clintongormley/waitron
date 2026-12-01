import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it } from "vitest";
import { makeMasterKey } from "@waitron/credentials";
import { activityLog, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { RESTORE_STAGING_DIR } from "@waitron/store";
import { decodeMasterKeyCode } from "@waitron/shared";
import { writeArchiveSettings } from "./archive-settings.js";
import { packArchive } from "./backup-archive.js";
import { backupArchiveKey } from "./backup-keys.js";
import { buildManifest } from "./backup-manifest.js";
import { mountBackupRecoveryPackMakeApi } from "./backup-recovery-pack-api.js";
import { createTurns } from "./backup-turns.js";
import type { Statfs } from "./free-bytes.js";
import { ALL_MODULES } from "./modules.js";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { packSealedArchive, writeMasterKeyArchive } from "./testing/master-key-archive.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import {
  PACK_ARCHIVES,
  PACK_RING,
  packRequests,
  seedPackVenue,
} from "./testing/recovery-pack-make.js";
import { WaitingMasterKeyHolder } from "./waiting-master-key.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const sockets: TLSSocket[] = [];
const environment = "preproduction";
const captureTime = new Date("2026-11-25T03:00:00.000Z");
const checkedAt = new Date("2026-12-01T14:00:00.000Z");
let root: string;
let venue: Awaited<ReturnType<typeof seedPackVenue>>;
let current: Awaited<ReturnType<typeof mintMasterKey>>;
let folder: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "backup-check-"));
  folder = join(root, "archives");
  await mkdir(folder);
  venue = await seedPackVenue(suite.db);
  current = await mintMasterKey(suite.db, { madeAt: new Date("2026-11-23") });
  await withTransaction(suite.db, (tx) =>
    writeArchiveSettings(
      tx,
      PACK_RING,
      {
        ...PACK_ARCHIVES,
        enabled: false,
        destinations: [{ kind: "local-fs", id: "folder", dir: folder }],
      },
      null,
    ),
  );
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await rm(root, { force: true, recursive: true });
});

function fixture(statfs?: Statfs) {
  const app = new Hono();
  mountBackupRecoveryPackMakeApi(
    app,
    {
      db: suite.db,
      ring: PACK_RING,
      node: venue.node,
      turns: createTurns(),
      waitingMasterKey: new WaitingMasterKeyHolder(),
      readBoxEnv: async () => ({}),
      backups: () => ({ recoveryKey: undefined }),
      loadFonts: async () => {
        throw new Error("no pack is printed");
      },
      now: () => checkedAt,
      stateDir: root,
      stream: { reload: async () => {} },
      sealedState: { refresh: async () => "sealed" },
      reloadBackups: async () => {},
      backupCheck: { environment, migrationsRoot: null, modules: ALL_MODULES, statfs },
    },
    () => {},
  );
  return packRequests(app, { token: () => venue.admin.token, sockets });
}

const check = "/api/backup/check";
const activities = () => suite.db.select().from(activityLog);
const scratch = () => readdir(join(root, RESTORE_STAGING_DIR));
const errorOf = async (response: Response) => (await response.json()).error;

async function archive(
  options: { key?: typeof current; at?: Date; secret?: "missing" | "wrong ring" } = {},
) {
  const key = options.key ?? current;
  const bytes = decodeMasterKeyCode(key.secret);
  const at = options.at ?? captureTime;
  const database = join(root, "copy.db");
  await suite.db.archiveTo(database);
  const manifest = await buildManifest({
    db: suite.db,
    node: suite.node,
    modules: ALL_MODULES,
    environment,
    now: at,
  });
  const entries = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
    { name: "db.dump", bytes: await readFile(database) },
    await nodeDumpEntry(suite.node, root),
    { name: "secrets/trading.env", bytes: Buffer.from(`WAITRON_NODE_ID=${venue.node.nodeId}\n`) },
    {
      name: "secrets/secrets.env",
      bytes: Buffer.from(
        `WAITRON_CREDENTIALS_KEY=${Buffer.alloc(32, options.secret === "wrong ring" ? 5 : 9).toString("base64")}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
      ),
    },
  ];
  await rm(database);
  const payload =
    options.secret === "missing"
      ? packArchive(entries.filter(({ name }) => name !== "secrets/secrets.env"))
      : packSealedArchive(entries, bytes);
  const object = backupArchiveKey(at, { nodeId: venue.node.nodeId });
  await writeMasterKeyArchive(join(folder, object), payload, bytes, 1, key.name.slice(0, 10));
}

it("checks the newest archive even when the schedule is off and records it only after cleanup", async () => {
  await archive({ at: new Date("2026-11-24T03:00:00.000Z") });
  await archive();
  const f = fixture();
  const response = await f.post(check, { masterKey: current.secret });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ archiveAt: "2026-11-25T03:00:00.000Z" });
  expect(await scratch()).toEqual([]);
  expect(
    (await activities()).filter(({ kind }) => kind === "backup.master_key_checked"),
  ).toMatchObject([
    {
      personId: venue.admin.personId,
      subjectId: venue.node.nodeId,
      data: { archiveAt: captureTime.toISOString(), keyName: current.name },
    },
  ]);
  expect(await (await f.status()).json()).toMatchObject({
    canCheckBackup: true,
    lastBackupCheck: { at: checkedAt.toISOString(), keyName: current.name },
  });
});

it("names an older archive key and accepts it on the next attempt", async () => {
  const newer = current;
  const old = await mintMasterKey(suite.db, {
    bytes: makeMasterKey(),
    madeAt: new Date("2026-10-02"),
  });
  await mintMasterKey(suite.db, {
    bytes: decodeMasterKeyCode(newer.secret),
    madeAt: new Date("2026-11-24"),
  });
  await archive({ key: old });
  const f = fixture();
  const refused = await f.post(check, { masterKey: newer.secret });
  expect(refused.status).toBe(403);
  expect(await errorOf(refused)).toEqual({
    code: "backup.check_older_key",
    params: { masterKeyReference: old.name },
  });
  expect((await f.post(check, { masterKey: old.secret })).status).toBe(200);
  expect(await (await f.status()).json()).toMatchObject({ lastBackupCheck: { keyName: old.name } });
});

it("treats a wrong current key as a field error and records no check", async () => {
  await archive();
  const response = await fixture().post(check, { masterKey: WRONG_MASTER_KEY });
  expect(response.status).toBe(403);
  expect(await errorOf(response)).toMatchObject({ code: "promotion.break_glass_invalid" });
  expect(await scratch()).toEqual([]);
  expect((await activities()).some(({ kind }) => kind === "backup.master_key_checked")).toBe(false);
});

it.each(["missing", "wrong ring"] as const)(
  "refuses when the backup's secrets are %s",
  async (secret) => {
    await archive({ secret });
    const response = await fixture().post(check, { masterKey: current.secret });
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({ code: "backup.check_secrets_unopenable" });
    expect(await scratch()).toEqual([]);
  },
);

it("names an empty archive folder", async () => {
  const response = await fixture().post(check, { masterKey: current.secret });
  expect(response.status).toBe(404);
  expect(await errorOf(response)).toMatchObject({ code: "backup.check_no_archive" });
});

it("refuses to fetch when there is too little scratch space", async () => {
  await archive();
  const response = await fixture(async () => ({ bavail: 0, frsize: 1 })).post(check, {
    masterKey: current.secret,
  });
  expect(response.status).toBe(507);
  expect(await errorOf(response)).toMatchObject({ code: "backup.staging_space_low" });
  expect(await scratch()).toEqual([]);
});

it("requires HTTPS, same origin and permission before touching archive scratch", async () => {
  await archive();
  const f = fixture();
  const supervisor = await openManagementSession(suite.db, "supervisor");
  for (const [extra, code] of [
    [{ tls: false }, "recovery.pack_connection_insecure"],
    [{ headers: { Origin: "https://other.test" } }, "recovery.pack_origin_refused"],
    [{ token: supervisor.token }, "authorization.not_permitted"],
  ] as const) {
    const response = await f.post(check, { masterKey: current.secret }, extra);
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toMatchObject({ code });
  }
  await expect(scratch()).rejects.toMatchObject({ code: "ENOENT" });
});
