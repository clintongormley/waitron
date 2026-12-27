import { packSealedArchive } from "./testing/master-key-archive.js";
import { gunzipSync } from "node:zlib";
import {
  HELD_BACKUP_FRAME,
  HELD_BACKUP_KEY,
  HELD_MASTER_KEY,
  HELD_MASTER_KEY_TEXT,
  openUnderHeldKey,
} from "./testing/recovery-key.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import * as kdf from "./scrypt-kdf.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { invoiceSeries, nodes, taxpayer, withTransaction, openVenueDatabase } from "@waitron/db";
import { ALL_MODULES } from "./modules.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { buildManifest } from "./backup-manifest.js";
import {
  encryptArtifact,
  decryptArtifact,
  decryptArtifactUnderBackupKey,
  encryptArtifactUnderBackupKey,
  parseArtifactHeader,
} from "./artifact-cipher.js";
import { cloudCopyKeyEntry } from "./archive-entries.js";
import { openingKeyFor } from "./backup-file-key.js";
import { backupKeyFrameInput } from "./backup-key-record.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { remarked } from "./testing/backup-mark.js";
import { backupKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { packArchive, unpackArchive, type ArchiveEntry } from "./backup-archive.js";
import { makeMasterKey } from "@waitron/credentials";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { sealNodeState } from "./sealed-state.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { createCipheriv, createDecipheriv, randomBytes, X509Certificate } from "node:crypto";
import { validateArtifactFile, restoreFromArtifactFile, type RestoreFileDeps } from "./restore.js";
import { captureCloudArchive } from "./testing/cloud-archive.js";
import { validateArtifact } from "./restore.js";
import { runOnce } from "./backup-sweep.js";
import { readArchiveSettings, writeArchiveSettings } from "./archive-settings.js";
import { backupArchiveKey, parseBackupArchiveKey } from "./backup-keys.js";
import { LocalFsBackend } from "./local-fs-backend.js";
import {
  stageRestoreRequest,
  runStagedRestore,
  validateArchiveForStaging,
} from "./restore-request.js";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import { runRestore } from "./restore-command.js";
import { AppError, encodeMasterKeyCode } from "@waitron/shared";
const guard = vi.hoisted(() => ({ forbidden: new Set<string>(), separate: "" }));
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return {
    ...actual,
    stat: async (file: string, ...args: []) => {
      const info = await actual.stat(file, ...args);
      if (String(file) === guard.separate) info.dev++;
      return info;
    },
    readFile: (path: Parameters<typeof actual.readFile>[0], ...args: unknown[]) => {
      if (guard.forbidden.has(String(path))) throw new Error("whole artifact read");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- preserve fs overload forwarding
      return (actual.readFile as any)(path, ...args);
    },
  };
});
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120000,
});
const ids = {
  node: "b7000000-0000-4000-8000-000000000002",
  series: "b7000000-0000-4000-8000-000000000003",
};
beforeAll(async () => {
  await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
  await withTransaction(suite.db, async (tx) => {
    await tx
      .insert(taxpayer)
      .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "File roundtrip" });
    await seedVenueSettings(tx, {
      name: "File venue",
      invoiceLocales: ["es"],
    });
    await seedBusinessDay(tx, {});
    await tx.insert(nodes).values({ id: ids.node, name: "File node" });
    await seedPersons(tx, {
      displayName: "Archive administrator",
      role: "admin",
      status: "active",
      passwordHash: "archive-admin-hash",
    });
    await tx.insert(invoiceSeries).values({ id: ids.series, nodeId: ids.node, code: "FILE" });
    await tx.insert(invoiceSeries).values({ nodeId: ids.node, code: "FULL", purpose: "full" });
  });
});
const dirs: string[] = [];
afterEach(async () => {
  guard.forbidden.clear();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "artifact-path-"));
  dirs.push(root);
  const stateDir = join(root, "state");
  const stagingDir = join(root, "staging");
  await mkdir(stagingDir);
  await mkdir(stateDir);
  return {
    root,
    stateDir,
    stagingDir,
    venueDir: join(root, "venue"),
    migrationsRoot: null,
    modules: ALL_MODULES,
    environment: "preproduction" as const,
    recoveryKey: "key",
    masterKey: HELD_MASTER_KEY_TEXT,
    artifactPath: join(root, "input.enc"),
    log: vi.fn(),
  };
}
async function artifact(f: Awaited<ReturnType<typeof fixture>>, sealed = true) {
  const database = join(f.root, "source.db");
  await suite.db.archiveTo(database);
  const manifest = await buildManifest({
    db: suite.db,
    node: suite.node,
    modules: ALL_MODULES,
    environment: "preproduction",
    now: new Date("2026-10-06T00:00:00Z"),
  });
  const entries = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
    { name: "db.dump", bytes: await readFile(database) },
    await nodeDumpEntry(suite.node, f.root),
    {
      name: "secrets/trading.env",
      bytes: Buffer.from(`WAITRON_NODE_ID=${ids.node}\n`),
    },
    {
      name: "secrets/secrets.env",
      bytes: Buffer.from(
        "WAITRON_CREDENTIALS_KEY=" +
          Buffer.alloc(32, 5).toString("base64") +
          "\nWAITRON_CREDENTIALS_KEY_VERSION=1\n",
      ),
    },
  ];
  const bytes = encryptArtifact(
    sealed ? packSealedArchive(entries) : packArchive(entries),
    f.recoveryKey,
  );
  await writeFile(f.artifactPath, bytes);
  return bytes;
}
it("validates one protected database, owns cleanup and retains the encrypted source", async () => {
  const f = await fixture();
  const input = await artifact(f);
  guard.forbidden.add(f.artifactPath);
  const validated = await validateArtifactFile(f);
  expect((await stat(validated.databasePath)).mode & 0o777).toBe(0o600);
  expect((await stat(join(validated.databasePath, ".."))).mode & 0o777).toBe(0o700);
  expect(await readdir(join(validated.databasePath, ".."))).toEqual(["node.db", "venue.db"]);
  const opened = await openVenueDatabase(join(validated.databasePath, ".."));
  try {
    expect((await opened.venue.select().from(taxpayer))[0].legalName).toBe("File roundtrip");
  } finally {
    await opened.close();
  }
  await validated.discard();
  await validated.discard();
  expect(await readdir(f.stagingDir)).toEqual([]);
  guard.forbidden.clear();
  expect(await readFile(f.artifactPath)).toEqual(input);
});
it("validates a version 2 file sealed under backup key N, opened with that key's text", async () => {
  const f = await fixture();
  const raw = decryptArtifact(await artifact(f), f.recoveryKey);
  const masterKey = HELD_MASTER_KEY;
  const key = backupKey(masterKey, 2);
  const sealed = encryptArtifactUnderBackupKey(raw, {
    backupKey: key,
    keyNumber: 2,
    masterKeyId: masterKeyId(sealingPublicKey(masterKey)),
    masterKeyDay: "2026-11-23",
  });
  await writeFile(f.artifactPath, sealed);
  await expect(validateArtifactFile(f)).rejects.toMatchObject({
    code: "recovery.passphrase_invalid",
  });
  const validated = await validateArtifactFile({ ...f, recoveryKey: key.toString("base64url") });
  try {
    expect(validated.sourceId).toBe(createHash("sha256").update(sealed).digest("hex"));
    expect(await readdir(join(validated.databasePath, ".."))).toEqual(["node.db", "venue.db"]);
    const opened = await openVenueDatabase(join(validated.databasePath, ".."));
    try {
      expect((await opened.venue.select().from(taxpayer))[0].legalName).toBe("File roundtrip");
    } finally {
      await opened.close();
    }
  } finally {
    await validated.discard();
  }
  expect(await readdir(f.stagingDir)).toEqual([]);
});
it("validates a gzip archive with exact extracted bytes and the ciphertext source id", async () => {
  const f = await fixture();
  const raw = decryptArtifact(await artifact(f), f.recoveryKey);
  const { unpackArchive } = await import("./backup-archive.js");
  const expectedDatabase = unpackArchive(raw).find((entry) => entry.name === "db.dump")!.bytes;
  const compressed = encryptArtifact(gzipSync(raw), f.recoveryKey);
  await writeFile(f.artifactPath, compressed);
  const validated = await validateArtifactFile(f);
  try {
    expect(await readFile(validated.databasePath)).toEqual(expectedDatabase);
    expect(validated.sourceId).toBe(createHash("sha256").update(compressed).digest("hex"));
    expect(await readdir(join(validated.databasePath, ".."))).toEqual(["node.db", "venue.db"]);
  } finally {
    await validated.discard();
  }
  expect(await readdir(f.stagingDir)).toEqual([]);
});
it("authenticates before parsing and leaves no plaintext on tag refusal", async () => {
  const f = await fixture();
  const bad = encryptArtifact(Buffer.from("not JSON or WBA"), "key");
  bad[33] ^= 1;
  await writeFile(f.artifactPath, bad);
  await expect(validateArtifactFile(f)).rejects.toMatchObject({
    code: "recovery.passphrase_invalid",
  });
  expect(await readdir(f.stagingDir)).toEqual([]);
  expect(await readdir(f.stateDir)).toEqual([]);
});
it("cleans authenticated malformed and duplicate archives without placing anything", async () => {
  const f = await fixture();
  const input = await artifact(f);
  const { decryptArtifact } = await import("./artifact-cipher.js");
  const { unpackArchive } = await import("./backup-archive.js");
  const entries = unpackArchive(decryptArtifact(input, "key"));
  await writeFile(f.artifactPath, encryptArtifact(packArchive([...entries, entries[1]]), "key"));
  await expect(restoreFromArtifactFile(f)).rejects.toMatchObject({
    code: "restore.unsafe_entry_path",
  });
  expect(await readdir(f.stagingDir)).toEqual([]);
  await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(f.artifactPath, encryptArtifact(Buffer.from("bad framing"), "key"));
  await expect(validateArtifactFile(f)).rejects.toMatchObject({ code: "backup.archive_invalid" });
  expect(await readdir(f.stagingDir)).toEqual([]);
});
it("disposes validation on source refusal before changing identity or database", async () => {
  const f = await fixture();
  await artifact(f);
  await writeFile(join(f.stateDir, "trading.env"), "old identity");
  const error = new AppError("restore.stream_source_live", { lastChangeAt: "now" });
  await expect(
    restoreFromArtifactFile({
      ...f,
      checkSourceLive: async (validated) => {
        const opened = await openVenueDatabase(join(validated.databasePath, ".."));
        try {
          expect((await opened.venue.select().from(taxpayer))[0].legalName).toBe("File roundtrip");
        } finally {
          await opened.close();
        }
        throw error;
      },
    }),
  ).rejects.toBe(error);
  expect(await readFile(join(f.stateDir, "trading.env"), "utf8")).toBe("old identity");
  expect(await readdir(f.stagingDir)).toEqual([]);
});
it("roundtrips real SQLite and state through scheduled capture, local file storage and default file restore", async () => {
  const f = await fixture();
  const captureState = join(f.root, "capture");
  await mkdir(join(captureState, "tls"), { recursive: true });
  for (const rel of RECOVERY_FILES) await writeFile(join(captureState, rel), `${rel}-content`);
  await writeFile(join(captureState, "trading.env"), `WAITRON_NODE_ID=${ids.node}\n`);
  const backend = new LocalFsBackend("file", join(f.root, "store"));
  const stamp = new Date("2026-10-06T00:00:00Z");
  guard.forbidden.add(join(f.stagingDir, "waitron-20261006T000000Z.dump"));
  await runOnce({
    nodeId: ids.node,
    ...f,
    stateDir: captureState,
    db: suite.db,
    node: suite.node,
    backends: [backend],
    resolvers: {},
    retain: 3,
    retainDays: 30,
    destinationTimeoutMs: 60_000,
    signal: new AbortController().signal,
    now: () => stamp,
    archive: (path) => suite.db.archiveTo(path),
    backupKey: HELD_BACKUP_FRAME,
  });
  const keys = (await readdir(join(f.root, "store"))).filter(
    (name) => parseBackupArchiveKey(name)?.timestamp.getTime() === stamp.getTime(),
  );
  expect(keys).toHaveLength(1);
  const key = keys[0];
  guard.forbidden.add(join(f.root, "store", key));
  await backend.getFile(key, f.artifactPath, {
    signal: new AbortController().signal,
  });
  guard.forbidden.add(f.artifactPath);
  await restoreFromArtifactFile({
    ...f,
    recoveryKey: HELD_BACKUP_KEY.key,
    masterKey: HELD_MASTER_KEY_TEXT,
  });
  const opened = await openVenueDatabase(f.venueDir);
  try {
    expect((await opened.venue.select().from(taxpayer))[0].legalName).toBe("File roundtrip");
  } finally {
    await opened.close();
  }
  expect(await readFile(join(f.stateDir, "secrets.env"), "utf8")).toBe("secrets.env-content");
  expect(await readFile(join(f.stateDir, "tls/ca.key"), "utf8")).toBe("tls/ca.key-content");
  expect(await readdir(f.stagingDir)).toEqual([]);
  expect((await stat(f.artifactPath)).size).toBeGreaterThan(49);
});
it("CLI forwards an archive path through real file validation and preserves refusal wording", async () => {
  const f = await fixture();
  await artifact(f);
  guard.forbidden.add(f.artifactPath);
  const out: string[] = [];
  const restore = async (args: RestoreFileDeps) =>
    restoreFromArtifactFile({ ...args, migrationsRoot: null });
  expect(
    await runRestore({
      argv: ["restore", f.artifactPath, "--confirm-old-box-gone"],
      env: {
        WAITRON_STATE_DIR: f.stateDir,
        WAITRON_VENUE_DIR: f.venueDir,
        WAITRON_BACKUP_RECOVERY_KEY: "key",
        WAITRON_MASTER_KEY: f.masterKey,
      },
      out: (line) => out.push(line),
      restore,
    }),
  ).toBe(0);
  expect(out.at(-1)).toBe(`restored ${f.artifactPath}`);
  const failed: string[] = [];
  expect(
    await runRestore({
      argv: ["restore", f.artifactPath],
      env: { WAITRON_STATE_DIR: f.stateDir, WAITRON_BACKUP_RECOVERY_KEY: "wrong" },
      out: (line) => failed.push(line),
      restore,
    }),
  ).toBe(1);
  expect(failed.at(-1)).toContain(
    "wrong recovery key, or the backup is damaged or was changed after it was made",
  );
});
it("refuses a raw archive before staging on a full destination and before placement if space becomes unknown", async () => {
  const f = await fixture();
  await artifact(f);
  await mkdir(f.venueDir);
  const target = await realpath(f.venueDir);
  guard.separate = target;
  onTestFinished(() => {
    guard.separate = "";
  });
  const validated = await validateArtifactFile(f);
  const need =
    256 * 1024 * 1024 + (await stat(validated.databasePath)).size + validated.nodeDump.byteLength;
  await validated.discard();
  const enrolRestoreDiskKey = vi.fn(async () => {});
  let scratch = need - 1;
  let available = need;
  const statfs = async (dir: string) => ({
    bavail: dir === target ? available : scratch,
    frsize: 1,
  });
  const stage = () =>
    stageRestoreRequest(
      f.stateDir,
      {
        kind: "archive-file",
        artifactPath: f.artifactPath,
        recoveryKey: f.recoveryKey,
        masterKey: f.masterKey,
        environment: f.environment,
      },
      (candidate, authority) =>
        validateArchiveForStaging(
          candidate,
          {
            ...f,
            oldBoxGone: true,
            now: () => new Date(),
            enrolRestoreDiskKey,
            statfs,
          },
          authority,
        ),
    );
  const refusal = { code: "restore.archive_resource_limit" };
  await expect(stage()).rejects.toMatchObject(refusal);
  scratch++;
  available--;
  await expect(stage()).rejects.toMatchObject(refusal);
  expect(enrolRestoreDiskKey).not.toHaveBeenCalled();
  expect(await readRestoreFlowPhase(f.stateDir)).toBeNull();
  available++;
  await stage();
  expect(enrolRestoreDiskKey).toHaveBeenCalledOnce();
  await expect(
    runStagedRestore({
      ...f,
      statfs: async () => {
        throw new Error("unknown");
      },
    }),
  ).rejects.toMatchObject(refusal);
  expect(await readRestoreFlowPhase(f.stateDir)).toBe("staged");
  await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await runStagedRestore({ ...f, statfs })).toBe(true);
});

it("default staged archive keeps its payload on a real busy lock, then restores from the file on retry", async () => {
  const f = await fixture();
  const input = await artifact(f);
  await expect(
    stageRestoreRequest(
      f.stateDir,
      {
        kind: "archive-file",
        artifactPath: f.artifactPath,
        recoveryKey: f.recoveryKey,
        masterKey: f.masterKey,
        environment: f.environment,
      },
      (candidate, authority) =>
        validateArchiveForStaging(
          candidate,
          {
            ...f,
            oldBoxGone: true,
            now: () => new Date(),
            enrolRestoreDiskKey: () =>
              Promise.reject(new AppError("box_host.failed", { reason: "host_failed" })),
          },
          authority,
        ),
    ),
  ).rejects.toMatchObject({ code: "box_host.failed" });
  expect(await readRestoreFlowPhase(f.stateDir)).toBeNull();
  await stageRestoreRequest(
    f.stateDir,
    {
      artifact: input,
      recoveryKey: "key",
      masterKey: f.masterKey,
      environment: f.environment,
    },
    (candidate, authority) =>
      validateArchiveForStaging(
        candidate,
        { ...f, oldBoxGone: true, now: () => new Date() },
        authority,
      ),
  );
  const staged = join(f.stateDir, "flows/restore/artifact");
  guard.forbidden.add(staged);
  const before = await stat(staged);
  await mkdir(f.venueDir);
  const held = new DatabaseSync(join(f.venueDir, "venue.lock"));
  held.exec("begin immediate");
  try {
    await expect(runStagedRestore(f)).rejects.toMatchObject({
      code: "provisioning.database_in_use",
    });
  } finally {
    held.close();
  }
  expect((await stat(staged)).ino).toBe(before.ino);
  expect((await stat(staged)).size).toBe(before.size);
  expect(
    JSON.parse(await readFile(join(f.stateDir, "flows/restore/record.json"), "utf8")).version,
  ).toBe(1);
  expect(await runStagedRestore(f)).toBe(true);
  expect(await runStagedRestore(f)).toBe(false);
  const opened = await openVenueDatabase(f.venueDir);
  try {
    expect((await opened.venue.select().from(taxpayer))[0].legalName).toBe("File roundtrip");
  } finally {
    await opened.close();
  }
  expect(await readFile(join(f.stateDir, "secrets.env"), "utf8")).toContain(
    "WAITRON_CREDENTIALS_KEY=",
  );
});

it("refuses a managed Cloud copy without its sealed recovery packet", async () => {
  const f = await fixture();
  await expect(
    validateArchiveForStaging(
      {
        artifact: await artifact(f, false),
        recoveryKey: f.recoveryKey,
        masterKey: HELD_MASTER_KEY_TEXT,
        environment: f.environment,
        managedCloud: { requestId: ids.node, pointId: ids.node },
      },
      { ...f, oldBoxGone: true, now: () => new Date() },
      undefined,
    ),
  ).rejects.toMatchObject({
    code: "restore.archive_incomplete",
    params: { missing: "sealed.wsp" },
  });
});

it("opens a sealed Cloud archive before staging and places its certificate after restart", async () => {
  const f = await fixture();
  const entries = unpackArchive(decryptArtifact(await artifact(f, false), f.recoveryKey));
  const privateEntries = entries.filter(({ name }) => name === "secrets/secrets.env");
  const tls = mintSelfSignedServerCert({
    hostnames: ["localhost"],
    ipAddresses: [],
    now: new Date("2026-11-30T00:00:00Z"),
  });
  privateEntries.push(
    { name: "secrets/tls/ca.crt", bytes: Buffer.from(tls.caCertPem) },
    { name: "secrets/tls/ca.key", bytes: Buffer.from(tls.caKeyPem) },
    { name: "secrets/tls/server.pem", bytes: Buffer.from(tls.serverCertPem + tls.serverKeyPem) },
  );
  const packed = [
    ...entries.filter(({ name }) => name !== "secrets/secrets.env"),
    { name: "sealed.wsp", bytes: sealNodeState(privateEntries, sealingPublicKey(HELD_MASTER_KEY)) },
  ];
  const archive = packArchive(remarked(packed, HELD_BACKUP_FRAME.backupKey));
  const input = encryptArtifact(archive, f.recoveryKey);
  const stage = (masterKey: string) =>
    stageRestoreRequest(
      f.stateDir,
      {
        artifact: input,
        recoveryKey: f.recoveryKey,
        masterKey,
        environment: f.environment,
      },
      (candidate, authority) =>
        validateArchiveForStaging(
          candidate,
          { ...f, oldBoxGone: true, now: () => new Date() },
          authority,
        ),
    );
  await expect(stage(WRONG_MASTER_KEY)).rejects.toMatchObject({
    code: "promotion.break_glass_invalid",
  });
  const folder = join(f.stateDir, "flows/restore");
  await expect(stat(join(folder, "record.json"))).rejects.toMatchObject({ code: "ENOENT" });
  await stage(HELD_MASTER_KEY_TEXT);
  const staged = join(folder, "entries");
  expect((await stat(staged)).mode & 0o777).toBe(0o600);
  const stagedEntries = await readFile(staged);
  expect(stagedEntries.includes(Buffer.from(HELD_MASTER_KEY_TEXT))).toBe(false);
  expect(stagedEntries.includes(HELD_MASTER_KEY)).toBe(false);
  const stagedArtifact = join(folder, "artifact");
  await writeFile(stagedArtifact, encryptArtifact(archive, f.recoveryKey));
  await expect(runStagedRestore(f)).rejects.toMatchObject({
    code: "backup.artifact_invalid",
    params: { reason: "staged_source_changed" },
  });
  await writeFile(stagedArtifact, input);
  expect(await runStagedRestore(f)).toBe(true);
  await expect(stat(staged)).rejects.toMatchObject({ code: "ENOENT" });
  const certificate = new X509Certificate(await readFile(join(f.stateDir, "tls/server.pem")));
  expect(certificate.fingerprint256).toBe(new X509Certificate(tls.serverCertPem).fingerprint256);
});

it("refuses a local archive when its packet names a different key from the outer frame", async () => {
  const f = await fixture();
  const entries = unpackArchive(decryptArtifact(await artifact(f, false), f.recoveryKey));
  const input = encryptArtifactUnderBackupKey(
    packArchive([
      ...entries.filter(({ name }) => name !== "secrets/secrets.env"),
      { name: "sealed.wsp", bytes: sealNodeState([], sealingPublicKey(makeMasterKey())) },
    ]),
    HELD_BACKUP_FRAME,
  );
  await writeFile(f.artifactPath, input);
  await expect(
    validateArtifactFile({ ...f, recoveryKey: HELD_BACKUP_KEY.key, skipSecrets: true }),
  ).rejects.toMatchObject({
    code: "backup.artifact_invalid",
    params: { reason: "sealed_key_mismatch" },
  });
  expect(await readdir(f.stagingDir)).toEqual([]);
});

it("accepts a raw Cloud archive through staged upload validation", async () => {
  const f = await fixture();
  for (const rel of RECOVERY_FILES) {
    await mkdir(join(f.stateDir, rel, ".."), { recursive: true });
    await writeFile(join(f.stateDir, rel), `${rel}-content`);
  }
  await writeFile(join(f.stateDir, "trading.env"), `WAITRON_NODE_ID=${ids.node}\n`);
  const captured = await captureCloudArchive(
    {
      ...f,
      db: suite.db,
      node: suite.node,
    },
    f.recoveryKey,
    new Date("2026-11-14T00:00:00Z"),
    new AbortController().signal,
  );
  const raw = gunzipSync(decryptArtifact(captured.bytes, f.recoveryKey));
  expect(Buffer.from(raw.subarray(0, 4)).toString()).toBe("WBA1");
  const { unpackArchive } = await import("./backup-archive.js");
  const legacy = encryptArtifact(raw, f.recoveryKey);
  const copy = await validateArtifact({ ...f, artifact: legacy, masterKey: HELD_MASTER_KEY_TEXT });
  try {
    expect(await readFile(copy.databasePath)).toEqual(
      unpackArchive(raw).find((e) => e.name === "db.dump")!.bytes,
    );
    expect(copy.sourceId).toBe(createHash("sha256").update(legacy).digest("hex"));
  } finally {
    await copy.discard();
  }
  expect(await readdir(f.stagingDir)).toEqual([]);
});

it("derives once for preview and staging and once after a fresh-process restart", async () => {
  const f = await fixture();
  const input = await artifact(f);
  const derive = vi.spyOn(kdf, "deriveKeyAsync");
  try {
    for (let step = 0; step < 2; step += 1) {
      const copy = await validateArtifactFile(f);
      await copy.discard();
    }
    await stageRestoreRequest(
      f.stateDir,
      {
        artifact: input,
        recoveryKey: f.recoveryKey,
        masterKey: f.masterKey,
        environment: f.environment,
      },
      (candidate, authority) =>
        validateArchiveForStaging(
          candidate,
          { ...f, oldBoxGone: true, now: () => new Date() },
          authority,
        ),
    );
    expect(derive).toHaveBeenCalledTimes(1);
    const script = `
      import crypto from "node:crypto";
      import { syncBuiltinESMExports } from "node:module";
      const scrypt = crypto.scrypt;
      let count = 0;
      crypto.scrypt = (...args) => { if (args[0] === "key") count++; return scrypt(...args); };
      syncBuiltinESMExports();
      const {runStagedRestore} = await import(${JSON.stringify(resolve("src/restore-request.ts"))});
      const {openVenueDatabase,taxpayer} = await import("@waitron/db");
      await runStagedRestore({...${JSON.stringify({ stateDir: f.stateDir, venueDir: f.venueDir, migrationsRoot: null })},log:()=>{}});
      const store = await openVenueDatabase(${JSON.stringify(f.venueDir)});
      try {console.log(JSON.stringify({count,legalName:(await store.venue.select().from(taxpayer))[0].legalName}));}
      finally {await store.close();}
    `;
    const child = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "--eval", script],
      { timeout: 90_000, maxBuffer: 1_000_000 },
    );
    expect(JSON.parse(child.stdout.trim())).toEqual({ count: 1, legalName: "File roundtrip" });
    expect(await readFile(join(f.stateDir, "secrets.env"), "utf8")).toContain(
      "WAITRON_CREDENTIALS_KEY=",
    );
  } finally {
    derive.mockRestore();
  }
}, 100_000);

const COPY_KEY = "restore-key.json";
interface CopyKey {
  masterKeyId: string;
  masterKeyDay: string;
  keyNumber: number;
  salt: string;
  key: string;
}
function copyKeyIn(entries: readonly ArchiveEntry[]): CopyKey {
  const held = entries.filter(({ name }) => name === COPY_KEY);
  expect(held).toHaveLength(1);
  return JSON.parse(Buffer.from(held[0]!.bytes).toString()) as CopyKey;
}
async function boxState(): Promise<string> {
  const { stateDir } = await fixture();
  await mkdir(join(stateDir, "tls"));
  for (const rel of RECOVERY_FILES) await writeFile(join(stateDir, rel), `${rel}-content`);
  await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${ids.node}\n`);
  return stateDir;
}
/** A copy as Cloud reads it with its own key. */
async function cloudCopy(environment: "preproduction" | "production" = "preproduction") {
  const { bytes } = await captureCloudArchive(
    {
      db: suite.db,
      node: suite.node,
      modules: ALL_MODULES,
      environment,
      stateDir: await boxState(),
    },
    "cloud key",
    new Date("2026-12-23T00:00:00Z"),
    new AbortController().signal,
  );
  const packed = gunzipSync(decryptArtifact(bytes, "cloud key"));
  const entries = unpackArchive(packed);
  return { packed, entries, held: copyKeyIn(entries) };
}
/** Stands in for Cloud's portal: a version 2 file under the copy's own salt and a fresh nonce. */
function portalFile(plaintext: Uint8Array, held: CopyKey): Buffer {
  const number = Buffer.alloc(4);
  number.writeUInt32BE(held.keyNumber);
  const nonce = randomBytes(12);
  const header = Buffer.concat([
    Buffer.from("WBK1\x02"),
    Buffer.from(held.masterKeyId, "hex"),
    number,
    Buffer.from(held.masterKeyDay),
    Buffer.from(held.salt, "base64url"),
    nonce,
  ]);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(held.key, "base64url"), nonce);
  cipher.setAAD(header);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([header, cipher.getAuthTag(), body]);
}
/** What the restore page passes on for this file and typed master key. */
async function restorePage(file: Uint8Array, masterKey = HELD_MASTER_KEY_TEXT) {
  const f = await fixture();
  await writeFile(f.artifactPath, file);
  return { ...f, masterKey, recoveryKey: await openingKeyFor(f, masterKey) };
}
async function filesUnder(folder: string): Promise<Buffer[]> {
  const found = await readdir(folder, { recursive: true, withFileTypes: true });
  return Promise.all(
    found.filter((f) => f.isFile()).map((f) => readFile(join(f.parentPath, f.name))),
  );
}
const holdsKey = (files: Buffer[], { key }: CopyKey) =>
  files.some((bytes) => bytes.includes(key) || bytes.includes(COPY_KEY));

it.each(["preproduction", "production"] as const)(
  "restores a file the portal writes from a %s Cloud copy, leaving the copy's key nowhere on the box",
  async (environment) => {
    const { packed, held } = await cloudCopy(environment);
    expect(held).toEqual({
      version: 1,
      masterKeyId: Buffer.from(HELD_BACKUP_FRAME.masterKeyId).toString("hex"),
      masterKeyDay: HELD_BACKUP_FRAME.masterKeyDay,
      keyNumber: HELD_BACKUP_FRAME.keyNumber,
      salt: expect.any(String),
      key: expect.any(String),
    });
    const page = await restorePage(portalFile(packed, held));
    await restoreFromArtifactFile({ ...page, environment });
    const opened = await openVenueDatabase(page.venueDir);
    try {
      expect((await opened.venue.select().from(taxpayer))[0].legalName).toBe("File roundtrip");
    } finally {
      await opened.close();
    }
    expect(await readFile(join(page.stateDir, "secrets.env"), "utf8")).toBe("secrets.env-content");
    const left = [...(await filesUnder(page.stateDir)), ...(await filesUnder(page.venueDir))];
    expect(left.length).toBeGreaterThan(RECOVERY_FILES.length);
    expect(holdsKey(left, held)).toBe(false);
  },
);

it("gives each Cloud copy a key that opens that copy's file only and is not the backup key", async () => {
  const [one, two] = [await cloudCopy(), await cloudCopy()];
  expect(two.held.salt).not.toBe(one.held.salt);
  expect(two.held.key).not.toBe(one.held.key);
  const mixed = portalFile(one.packed, { ...one.held, key: two.held.key });
  await expect(validateArtifactFile(await restorePage(mixed))).rejects.toMatchObject({
    code: "recovery.passphrase_invalid",
  });
  const other = portalFile(two.packed, two.held);
  const header = parseArtifactHeader(other, 2);
  const openOther = (key: string) => {
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), header.iv);
    decipher.setAAD(header.authenticated).setAuthTag(header.tag);
    return [decipher.update(other.subarray(header.bytes.length)), decipher.final()];
  };
  expect(() => openOther(two.held.key)).not.toThrow();
  expect(() => openOther(one.held.key)).toThrow();
  for (const file of [portalFile(one.packed, one.held), other]) {
    expect(() => openUnderHeldKey(file)).not.toThrow();
    expect(() =>
      decryptArtifactUnderBackupKey(file, Buffer.from(one.held.key, "base64url")),
    ).toThrow(expect.objectContaining({ code: "recovery.passphrase_invalid" }));
  }
});

it("refuses a portal file under another venue's key or master key, damaged, or cut short", async () => {
  const { packed, held } = await cloudCopy();
  const otherKey = makeMasterKey();
  const otherText = encodeMasterKeyCode(otherKey);
  const frame = backupKeyFrameInput(heldBackupKey(otherKey));
  const foreign = portalFile(packed, copyKeyIn([cloudCopyKeyEntry(frame)]));
  const file = portalFile(packed, held);
  const wrongKey = { code: "promotion.break_glass_invalid" };
  await expect(restorePage(foreign)).rejects.toMatchObject(wrongKey);
  await expect(validateArtifactFile(await restorePage(foreign, otherText))).rejects.toMatchObject({
    code: "backup.artifact_invalid",
    params: { reason: "sealed_key_mismatch" },
  });
  await expect(restorePage(file, otherText)).rejects.toMatchObject(wrongKey);
  const damaged = Buffer.from(file);
  damaged[damaged.length - 20]! ^= 1;
  for (const bad of [damaged, file.subarray(0, file.length - 1000)])
    await expect(validateArtifactFile(await restorePage(bad))).rejects.toMatchObject({
      code: "recovery.passphrase_invalid",
    });
});

it("ignores a missing or misshapen copy key, and refuses a second as it does a second sealed.wsp", async () => {
  const { entries, held } = await cloudCopy();
  const rest = entries.filter(({ name }) => name !== COPY_KEY);
  const pageFor = (packed: ArchiveEntry[]) => restorePage(portalFile(packArchive(packed), held));
  for (const added of [[], [{ name: COPY_KEY, bytes: Buffer.from("not JSON") }]]) {
    const copy = await validateArtifactFile(await pageFor([...rest, ...added]));
    expect(copy.secretEntries.map(({ name }) => name)).toContain("secrets/secrets.env");
    await copy.discard();
  }
  for (const name of [COPY_KEY, "sealed.wsp"]) {
    const page = await pageFor([...entries, entries.find((entry) => entry.name === name)!]);
    await expect(restoreFromArtifactFile(page)).rejects.toMatchObject({
      code: "restore.unsafe_entry_path",
      params: { name },
    });
    await expect(stat(page.venueDir)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(page.stateDir)).toEqual([]);
  }
});

it.each([false, true])(
  "keeps the copy key out of the box's own file, folders and logs (Cloud upload fails: %s)",
  async (fails) => {
    const stateDir = await boxState();
    const store = join(stateDir, "..", "store");
    const logged: unknown[] = [];
    let sent: ArchiveEntry[] = [];
    await runOnce({
      nodeId: ids.node,
      db: suite.db,
      node: suite.node,
      modules: ALL_MODULES,
      environment: "preproduction",
      stateDir,
      stagingDir: join(stateDir, "scratch/backup"),
      backends: [new LocalFsBackend("file", store)],
      cloud: {
        target: {
          id: "cloud",
          roomNeeded: async () => 0,
          store: async (input) => {
            const chunks = [];
            for await (const chunk of input.entries()) chunks.push(chunk);
            sent = unpackArchive(Buffer.concat(chunks));
            if (fails) throw new Error("upload failed");
            return { stored: true, errorCode: null };
          },
        },
        readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      },
      resolvers: {},
      retain: 3,
      retainDays: 30,
      destinationTimeoutMs: 60_000,
      signal: new AbortController().signal,
      archive: (path) => suite.db.archiveTo(path),
      backupKey: HELD_BACKUP_FRAME,
      log: (...line) => logged.push(line),
      onDestinationResult: (result) => logged.push(result),
    });
    const held = copyKeyIn(sent);
    const files = await filesUnder(store);
    expect(files).toHaveLength(1);
    const own = gunzipSync(openUnderHeldKey(files[0]!));
    expect(unpackArchive(own).map(({ name }) => name)).toEqual(
      sent.map(({ name }) => name).filter((name) => name !== COPY_KEY),
    );
    expect(logged.length).toBeGreaterThan(0);
    const kept = [own, Buffer.from(JSON.stringify(logged)), ...(await filesUnder(stateDir))];
    expect(holdsKey(kept, held)).toBe(false);
  },
);

it("a box restored from an older backup keeps every backup made before the restore", async () => {
  const f = await fixture();
  const ring = { current: { version: 1, key: Buffer.alloc(32, 17) } };
  const dir = join(f.root, "store");
  await mkdir(dir);
  const limits = {
    enabled: true,
    destinations: [{ kind: "local-fs" as const, id: "primary", dir }],
    schedule: { kind: "wall-clock" as const, days: "daily" as const, at: "auto" as const },
    retention: { count: 7, days: 30 },
    destinationTimeoutMs: 60_000,
  };
  await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, ring, limits, null));
  await artifact(f);
  for (let days = 21; days > 0; days--) {
    const stamp = new Date(Date.now() - days * 86_400_000);
    await writeFile(join(dir, backupArchiveKey(stamp, { nodeId: ids.node })), "archive");
  }
  const before = await readdir(dir);
  await restoreFromArtifactFile(f);
  const { venue, node, close } = await openVenueDatabase(f.venueDir);
  onTestFinished(close);
  const { retention, restoredAt } = (await readArchiveSettings(venue, ring))!;
  await runOnce({
    ...f,
    nodeId: ids.node,
    db: venue,
    node,
    backends: [new LocalFsBackend("primary", dir)],
    resolvers: {},
    retain: retention.count,
    retainDays: retention.days,
    restoredAt,
    destinationTimeoutMs: 60_000,
    signal: new AbortController().signal,
    archive: (path) => venue.archiveTo(path),
    backupKey: HELD_BACKUP_FRAME,
  });
  const after = await readdir(dir);
  expect(after).toHaveLength(22);
  expect(after).toEqual(expect.arrayContaining(before));
});
