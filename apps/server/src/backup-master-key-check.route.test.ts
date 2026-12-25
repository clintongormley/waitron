import * as restore from "./restore.js";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import { gzipSync } from "node:zlib";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  deleteCredential,
  isPurpose,
  listCredentials,
  makeMasterKey,
  sealNodeSigningKeyTx,
} from "@waitron/credentials";
import { activityLog, withNodeTransaction, withTransaction } from "@waitron/db";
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
import * as freeSpace from "./free-bytes.js";
import { LocalFsBackend } from "./local-fs-backend.js";
import { ALL_MODULES } from "./modules.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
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
  vi.restoreAllMocks();
  for (const socket of sockets.splice(0)) socket.destroy();
  await rm(root, { force: true, recursive: true });
});

function fixture(now = checkedAt) {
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
      now: () => now,
      stateDir: root,
      stream: { reload: async () => {} },
      sealedState: { refresh: async () => "sealed" },
      reloadBackups: async () => {},
      masterKeyTaken: async () => {},
      backupCheck: { environment, migrationsRoot: null, modules: ALL_MODULES },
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
  await writeMasterKeyArchive(
    join(folder, object),
    gzipSync(payload),
    bytes,
    1,
    key.name.slice(0, 10),
  );
  return join(folder, object);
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
  const second = fixture(new Date("2026-12-02T14:00:00.000Z"));
  expect((await second.post(check, { masterKey: current.secret })).status).toBe(200);
  expect(await (await second.status()).json()).toMatchObject({
    lastBackupCheck: { at: "2026-12-02T14:00:00.000Z" },
  });
  const expired = fixture(new Date("2027-01-03T14:00:00.000Z"));
  expect(await (await expired.status()).json()).toMatchObject({ lastBackupCheck: null });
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

it("missing node.db fails Check backup even with a venue credential", async () => {
  await archive();
  const open = restore.openStagedCopy;
  let files: string[] | undefined;
  vi.spyOn(restore, "openStagedCopy").mockImplementationOnce(async (folder) => {
    await rm(join(folder, "node.db"));
    try {
      return await open(folder);
    } finally {
      files = await readdir(folder);
    }
  });
  const response = await fixture().post(check, { masterKey: current.secret });
  expect(files).toBeDefined();
  expect(files).not.toContain("node.db");
  expect(response.status).toBe(422);
  expect(await errorOf(response)).toMatchObject({ code: "backup.archive_invalid" });
  expect((await activities()).some(({ kind }) => kind === "backup.master_key_checked")).toBe(false);
});

it("uses the box's saved signing key when the copied venue vault is empty", async () => {
  await withTransaction(suite.db, async (tx) => {
    for (const { purpose } of await listCredentials(tx)) {
      if (!isPurpose(purpose)) throw new Error(`Unknown fixture purpose: ${purpose}`);
      await deleteCredential(tx, { purpose, personId: null });
    }
  });
  await archive();
  const refused = await fixture().post(check, { masterKey: current.secret });
  expect(refused.status).toBe(422);
  expect(await errorOf(refused)).toMatchObject({ code: "backup.check_secrets_unopenable" });
  await withNodeTransaction(suite.node, (tx) =>
    sealNodeSigningKeyTx(tx, PACK_RING, venue.node.nodeId, "test signing key"),
  );
  await archive();
  const accepted = await fixture().post(check, { masterKey: current.secret });
  expect(await accepted.json()).toEqual({ archiveAt: captureTime.toISOString() });
});

it("names an empty archive folder", async () => {
  const response = await fixture().post(check, { masterKey: current.secret });
  expect(response.status).toBe(404);
  expect(await errorOf(response)).toMatchObject({ code: "backup.check_no_archive" });
});

it.each([
  [2, "backup.staging_space_low"],
  [3, "restore.archive_resource_limit"],
])(
  "preserves the disk-space refusal when there is initially room for %i copies",
  async (copies, code) => {
    const file = await archive();
    vi.spyOn(freeSpace, "freeBytes")
      .mockResolvedValueOnce(START_FREE_SPACE_FLOOR + copies * (await readFile(file)).length)
      .mockResolvedValueOnce(START_FREE_SPACE_FLOOR);
    const response = await fixture().post(check, { masterKey: current.secret });
    expect(response.status).toBe(507);
    expect(await errorOf(response)).toMatchObject({ code });
    expect(await scratch()).toEqual([]);
  },
);

it("keeps the disk-space refusal when a scratch write runs out of room", async () => {
  await archive();
  vi.spyOn(LocalFsBackend.prototype, "getFile").mockRejectedValueOnce(
    Object.assign(new Error("scratch write failed"), { code: "ENOSPC" }),
  );
  const response = await fixture().post(check, { masterKey: current.secret });
  expect(response.status).toBe(507);
  expect(await errorOf(response)).toMatchObject({ code: "restore.archive_resource_limit" });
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

it.each([
  ["a field beside the master key", { masterKey: "x", more: 1 }],
  ["a master key that is not text", { masterKey: 42 }],
])("refuses %s as the check's shape before touching archive scratch", async (_name, body) => {
  await archive();
  const response = await fixture().post(check, body);
  expect(response.status).toBe(400);
  expect(await errorOf(response)).toEqual({
    code: "recovery.pack_invalid",
    params: { reason: "shape" },
  });
  await expect(scratch()).rejects.toMatchObject({ code: "ENOENT" });
});

it("refuses text that is not a master key as a wrong key before touching archive scratch", async () => {
  await archive();
  const response = await fixture().post(check, { masterKey: "not a master key" });
  expect(response.status).toBe(403);
  expect(await errorOf(response)).toMatchObject({ code: "promotion.break_glass_invalid" });
  await expect(scratch()).rejects.toMatchObject({ code: "ENOENT" });
  expect((await activities()).some(({ kind }) => kind === "backup.master_key_checked")).toBe(false);
});

it("refuses a second check while one is still reading the archive", async () => {
  await archive();
  let release!: () => void;
  const reading = new Promise<void>((resolve) => (release = resolve));
  let started!: () => void;
  const begun = new Promise<void>((resolve) => (started = resolve));
  const getFile = LocalFsBackend.prototype.getFile;
  vi.spyOn(LocalFsBackend.prototype, "getFile").mockImplementationOnce(async function (
    this: LocalFsBackend,
    ...args: Parameters<LocalFsBackend["getFile"]>
  ) {
    started();
    await reading;
    return getFile.apply(this, args);
  });
  const f = fixture();
  const first = f.post(check, { masterKey: current.secret });
  await begun;

  const second = await f.post(check, { masterKey: current.secret });
  release();

  expect(await errorOf(second)).toMatchObject({ code: "recovery.rate_limited" });
  expect((await first).status).toBe(200);
});
