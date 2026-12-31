import { Hono } from "hono";
import { mountSetup } from "./setup-api.js";
import {
  liveState,
  recoveryVerificationTarget as target,
} from "./testing/recovery-verification-target.js";
import * as verification from "./backup-verification-target.js";
import { createCloudRecoveryClient } from "./cloud-recovery.js";
import { readCloudRecoveryState, saveCloudRecoveryState } from "./cloud-recovery-v2.js";
import { backupKeyEnv, heldBackupKey } from "./testing/backup-key.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { createHash } from "node:crypto";
import * as sealedState from "./sealed-state.js";
import { saveVenueFields } from "@waitron/db";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { hashPassword } from "@waitron/identity";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { readdirSync } from "node:fs";
import { copyFile, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import * as diskSpace from "./free-bytes.js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppError, decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { loadKeyRing, sealingPublicKey } from "@waitron/credentials";
import { invoiceSeries, nodes, openVenueDatabase, taxpayer, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { generateNodeKeyPair } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  generationPrefix,
  generationName,
  pointerKey,
  signPointer,
  writePointer,
  type BucketConfig,
  type ObjectStore,
  type RestoreGenerationArgs,
  type StreamPointer,
} from "@waitron/stream";
import {
  createMemoryObjectStore,
  type MemoryObjectStore,
} from "@waitron/stream/testing/memory-store.js";
import { bucketRestoreArgs, bucketRestoreEnv } from "../test/bucket-restore-command.js";
import type { ArchiveEntry } from "./backup-archive.js";
import { backupArchiveKey } from "./backup-keys.js";
import type { BackupManifest } from "./backup-manifest.js";
import { formatEnvFile } from "./env-file.js";
import type { ValidatedArtifact } from "./restore.js";
import {
  LIVE_WINDOW_MS,
  archiveLocationLastWrite,
  checkIntegrity,
  measureBucketSkew,
  prepareStreamRestore,
  previewCloudStream,
  refuseIfArchiveSourceLive,
  refuseIfSourceLive,
  restoreFromStream,
  type PrepareStreamDeps,
} from "./restore-stream.js";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { runRestore } from "./restore-command.js";
import { readRestoreFlow, restoreAdminVerifiers, restoreDiscardPending } from "./restore-flow.js";
import { runStagedRestore, stageStreamRestore } from "./restore-request.js";
import { sealNodeState, writeSealedStateRow } from "./sealed-state.js";
import { writeStreamSettings } from "./stream-host.js";
import { omitStoredStreamField } from "./testing/old-stream-credential.js";
import { locationWrittenAt } from "./testing/stream-location.js";

const bulkReadGuard = vi.hoisted(() => ({ stateDir: "" }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>) => {
      const path = String(args[0]);
      if (
        bulkReadGuard.stateDir !== "" &&
        path.startsWith(`${bulkReadGuard.stateDir}/`) &&
        path.endsWith("/venue.db")
      ) {
        throw new Error("database-wide read forbidden");
      }
      return actual.readFile(...args);
    },
  };
});

const bucketReadLimit = vi.hoisted((): { ms: number | undefined } => ({ ms: undefined }));
vi.mock("./bounded-store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./bounded-store.js")>();
  return {
    ...actual,
    withinBucketReadLimit: <T>(
      read: (signal: AbortSignal) => Promise<T>,
      timeoutMs = bucketReadLimit.ms,
    ) => actual.withinBucketReadLimit(read, timeoutMs),
  };
});

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});

const T = {
  cloudVenueId: "c0000000-0000-4000-8000-000000000003",
  streamId: "c0000000-0000-4000-8000-000000000002",
  seriesId: "c0000000-0000-4000-8000-000000000004",
  nodeId: "c0000000-0000-4000-8000-000000000008",
};
const MASTER_KEY = encodeMasterKeyCode(Buffer.alloc(16, 17));
const SEALING_KEY = sealingPublicKey(decodeMasterKeyCode(MASTER_KEY));
const STREAM_KEY = "oLD+J0A1pG1VISJFPr0oTGmkSaUDLrDYs9uC5PMs0kk=";
const GENERATION = `gen-0-${T.nodeId}-20260923T090000Z`;
const NOW = new Date("2026-09-23T12:00:00Z");
const VENUE = { legalName: "Waitron SL", taxId: "89890001K", venueName: "Local" };
const MANIFEST: BackupManifest = {
  manifestVersion: 1,
  createdAt: "2026-09-23T09:00:00.000Z",
  environment: "preproduction",
  modules: {},
};
const NUMBERED_KEY = backupKeyEnv(heldBackupKey(decodeMasterKeyCode(MASTER_KEY), 2));
const ENTRIES: ArchiveEntry[] = [
  {
    name: "secrets/backup.env",
    bytes: Buffer.from(formatEnvFile({ ...NUMBERED_KEY, WAITRON_BACKUP_BUCKET: "source-only" })),
  },
  { name: "manifest.json", bytes: Buffer.from(JSON.stringify(MANIFEST)) },
  { name: "secrets/secrets.env", bytes: Buffer.from("WAITRON_CREDENTIALS_KEY=deadbeef\n") },
  {
    name: "secrets/trading.env",
    bytes: Buffer.from(
      formatEnvFile({
        WAITRON_NODE_ID: T.nodeId,
        WAITRON_ENV: "preproduction",
      }),
    ),
  },
];

const dirs: string[] = [];
async function fresh(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  bulkReadGuard.stateDir = "";
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const signer = generateNodeKeyPair();
/** A real venue file, as Litestream would restore it. */
let fixtureDb: string;

beforeAll(async () => {
  const db = suite.db;
  await seedPersons(db, {
    displayName: "Backup administrator",
    role: "admin",
    passwordHash: hashPassword("fixture-restore-password"),
  });
  await db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: VENUE.taxId, legalName: VENUE.legalName });
  await seedVenueSettings(db, {
    name: VENUE.venueName,
    invoiceLocales: ["es"],
  });
  await withTransaction(db, (tx) =>
    saveVenueFields(tx, { streamId: T.streamId, cloudVenueId: T.cloudVenueId }, null),
  );
  await seedBusinessDay(db, {});
  await db.insert(nodes).values({ id: T.nodeId, name: "Node 1" });
  await db.insert(invoiceSeries).values({ id: T.seriesId, nodeId: T.nodeId, code: "FA" });
  await db.insert(invoiceSeries).values({ nodeId: T.nodeId, code: "FF", purpose: "full" });
  suite.node.run(
    sql`insert into box (node_id, mode, singleton_role, role_changed_at) values (${T.nodeId}, 'mirror', 'secondary', 0)`,
  );
  const nodeCopy = join(await fresh("waitron-stream-node-"), "node.db");
  await suite.node.archiveTo(nodeCopy);
  ENTRIES.splice(1, 0, { name: "node.dump", bytes: await readFile(nodeCopy) });
  await writeSealedStateRow(db, T.nodeId, sealNodeState(ENTRIES, SEALING_KEY), NOW);
  fixtureDb = join(await mkdtemp(join(tmpdir(), "waitron-stream-fixture-")), "venue.db");
  await db.archiveTo(fixtureDb);
  // A copy restored from the bucket carries Litestream's own two tables,
  // so every check below runs over a file that has them. The column shapes are not Litestream's
  // measured ones; only the names matter to a check that enumerates tables.
  const withLitestream = new DatabaseSync(fixtureDb);
  try {
    withLitestream.exec("create table _litestream_seq (id integer primary key, seq integer)");
    withLitestream.exec("create table _litestream_lock (id integer)");
  } finally {
    withLitestream.close();
  }
});

afterAll(async () => {
  await rm(dirname(fixtureDb), { recursive: true, force: true });
});

const BUCKET: BucketConfig = {
  region: "eu-west-1",
  bucket: "venue-copy",
  prefix: "",
  accessKeyId: "AKIA",
  secretAccessKey: "secret-0123456789",
};

const POINTER_BODY = {
  streamId: T.streamId,
  term: 0,
  nodeId: T.nodeId,
  generation: GENERATION,
  writtenAt: "2026-09-23T09:00:05.000Z",
};
const POINTER = {
  ...POINTER_BODY,
  recovery: { signerPublicKey: signer.publicKey, keyNumber: 2, masterKeyId: "1caa45f2d2fe567b" },
} satisfies StreamPointer;

/**
 * A bucket holding a pointer to GENERATION signed by `signWith`, whose one change file was written
 * at `lastChangeAt` on the bucket's clock. The bucket's clock then reads NOW.
 */
async function bucket(
  opts: {
    lastChangeAt?: Date;
    signWith?: string;
    streamId?: string;
    pointer?: Partial<StreamPointer>;
  } = {},
): Promise<MemoryObjectStore> {
  const body = { ...POINTER, ...opts.pointer, streamId: opts.streamId ?? T.streamId };
  return locationWrittenAt(
    signPointer(body, opts.signWith ?? signer.privateKey),
    opts.lastChangeAt ?? new Date(NOW.getTime() - 60 * 60_000),
    () => NOW,
  );
}

const copyFixture = vi.fn(async (args: RestoreGenerationArgs) => {
  await copyFile(fixtureDb, args.outPath);
});

async function prepareDeps(
  store: ObjectStore,
  overrides: Partial<PrepareStreamDeps> = {},
): Promise<PrepareStreamDeps> {
  return {
    bucket: BUCKET,
    masterKey: MASTER_KEY,
    stateDir: await fresh("waitron-stream-state-"),
    migrationsRoot: null,
    litestreamBin: "/unused",
    oldBoxGone: false,
    now: () => NOW,
    log: () => {},
    openStore: () => store,
    restoreGeneration: copyFixture,
    ...overrides,
  };
}

/** No staged files outside scratch, and no working copy left inside it. */
async function expectStateUntouched(stateDir: string): Promise<void> {
  const names = await readdir(stateDir);
  expect(names.filter((name) => name !== "scratch")).toEqual([]);
  if (names.includes("scratch")) expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
}

async function numberedBucket(signWith = signer.privateKey) {
  return bucket({ signWith });
}

async function masterKeyDeps(
  store: ObjectStore,
  masterKey = MASTER_KEY,
  restore: typeof copyFixture = copyFixture,
) {
  return prepareDeps(store, { masterKey, restoreGeneration: restore });
}

function refusePointerRead(store: ObjectStore, status: 403 | 500): ObjectStore {
  return {
    ...store,
    get: async () => {
      throw new AppError("backup.stream_request_failed", {
        operation: "get",
        key: pointerKey(),
        status,
        name: status === 403 ? "AccessDenied" : "InternalError",
      });
    },
  };
}

function approvedCopy(lastChangeAt: Date, streamId = T.cloudVenueId, recovery = POINTER.recovery) {
  return {
    streamId,
    sourceNodeId: T.nodeId,
    pointerSignerPublicKey: signer.publicKey,
    sourceDigest: createHash("sha256")
      .update(signPointer({ ...POINTER, streamId, recovery }, signer.privateKey).signature)
      .update(lastChangeAt.toISOString())
      .digest("hex"),
    recoverableAt: lastChangeAt.toISOString(),
    issuedAt: NOW.getTime(),
  };
}

it("refuses a correctly signed Cloud stream containing a different restaurant", async () => {
  const lastChangeAt = new Date(NOW.getTime() - 11 * 60000);
  const streamId = T.streamId;
  const deps = await prepareDeps(await bucket({ lastChangeAt, streamId }));
  await expect(
    previewCloudStream({ ...deps, cloud: approvedCopy(lastChangeAt, streamId) }),
  ).rejects.toMatchObject({ code: "cloud.unavailable" });
  await expectStateUntouched(deps.stateDir);
});

it("refuses a live copy whose sealed key differs from the signed number", async () => {
  const lastChangeAt = new Date(NOW.getTime() - 11 * 60000);
  const recovery = { ...POINTER.recovery!, keyNumber: 3 };
  const streamId = T.cloudVenueId;
  const deps = await prepareDeps(await bucket({ lastChangeAt, streamId, pointer: { recovery } }));
  const cloud = approvedCopy(lastChangeAt, streamId, recovery);
  const review = previewCloudStream({ ...deps, cloud }).then((copy) => copy.discard());
  await expect(review).rejects.toMatchObject({ code: "restore.copy_changed" });
  await expectStateUntouched(deps.stateDir);
});

it("uses one reviewed Cloud rebuild for setup and refuses preparation after expiry", async () => {
  const lastChangeAt = new Date(NOW.getTime() - 11 * 60000);
  const cloud = approvedCopy(lastChangeAt);
  const deps = await prepareDeps(await bucket({ lastChangeAt, streamId: T.cloudVenueId }));
  const rebuild = vi.fn((args: RestoreGenerationArgs) => copyFixture(args));
  const source = { kind: "cloud" as const, pointId: cloud.sourceDigest, masterKey: MASTER_KEY };
  const until = Date.now() + 90 * 60000;
  const grant = {
    cloud,
    bucket: BUCKET,
    until,
    requestId: "approved",
    environment: "preproduction" as const,
  };
  const service = createSetupRecoveryPreparation({
    stateDir: deps.stateDir,
    venueDir: await fresh("waitron-review-"),
    stagingDir: join(deps.stateDir, "scratch/restore"),
    coordinator: createFirstSetupCoordinator(),
    modules: [],
    migrationsRoot: null,
    bucket: { ...deps, restoreGeneration: rebuild },
    cloudRecovery: {
      preview: () => Promise.reject(new Error("snapshot")),
      readLive: (_digest, use) => use(grant),
    },
  });
  try {
    rebuild.mockRejectedValueOnce(Object.assign(new Error("full"), { code: "ENOSPC" }));
    await expect(service.previewLive(source.pointId, MASTER_KEY)).rejects.toMatchObject({
      code: "restore.stream_disk_full",
    });
    rebuild.mockClear();
    const preview = await service.previewLive(source.pointId, MASTER_KEY);
    expect(preview).toMatchObject({
      venueName: VENUE.venueName,
      nodeId: T.nodeId,
      locationWrittenAt: lastChangeAt.toISOString(),
      activationSourceId: expect.any(String),
    });
    const file = rebuild.mock.lastCall![0].outPath;
    const stage = () => service.stageLive({ ...source, oldBoxGone: true });
    expect((await readFile(file)).equals(await readFile(fixtureDb))).toBe(true);
    const prepare = (oldBoxGone: boolean) =>
      service(
        source,
        {
          binding: {
            module: "absent",
            action: "restore",
            eventId: "review",
            sourceId: preview.activationSourceId!,
            targetNodeId: T.nodeId,
          },
          context: { selectedSourceId: preview.sourceId, oldBoxGone, soleRecovery: true },
          nodeRecoverySecret: "",
          proposal: {},
        },
        undefined,
        { onBox: true },
      );
    await expect(service.checkSource(source)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
    });
    await expect(prepare(false)).rejects.toMatchObject({ code: "restore.stream_source_unchecked" });
    await expect(prepare(true)).rejects.toMatchObject({ code: "module.operation_invalid" });
    expect(rebuild).toHaveBeenCalledTimes(1);
    const clock = vi.spyOn(Date, "now").mockReturnValue(until - 40 * 60000);
    try {
      await service.previewLive(source.pointId, MASTER_KEY);
      clock.mockReturnValue(until - 20 * 60000);
      await service.previewLive(source.pointId, MASTER_KEY);
      expect(rebuild).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(until);
      await expect(prepare(true)).rejects.toMatchObject({ code: "restore.copy_changed" });
      await expect(stage()).rejects.toMatchObject({ code: "restore.copy_changed" });
      await expect(stat(dirname(file))).rejects.toMatchObject({ code: "ENOENT" });
      expect(rebuild).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
    await service.previewLive(source.pointId, MASTER_KEY);
    const second = rebuild.mock.lastCall![0].outPath;
    await expect(service.checkSource({ ...source, pointId: "b".repeat(64) })).rejects.toMatchObject(
      { code: "restore.copy_changed" },
    );
    await expect(stat(dirname(second))).rejects.toMatchObject({ code: "ENOENT" });
    await service.previewLive(source.pointId, MASTER_KEY);
    const store = deps.openStore!(BUCKET);
    const resumed = await bucket({ lastChangeAt: NOW, streamId: T.cloudVenueId });
    vi.spyOn(store, "list").mockImplementationOnce(resumed.list.bind(resumed));
    await expect(prepare(true)).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(rebuild).toHaveBeenCalledTimes(3);
    await expect(stage()).rejects.toThrow("Cloud recovery is unavailable. Try again.");
    await service.previewLive(source.pointId, MASTER_KEY);
    expect(rebuild).toHaveBeenCalledTimes(3);
    await writeFile(rebuild.mock.lastCall![0].outPath, "changed", { flag: "a" });
    await expect(stage()).rejects.toMatchObject({ code: "restore.copy_changed" });
    await service.previewLive(source.pointId, MASTER_KEY);
    expect(rebuild).toHaveBeenCalledTimes(4);
    await rm(rebuild.mock.lastCall![0].outPath);
    await expect(stage()).rejects.toMatchObject({ code: "ENOENT" });
    await service.previewLive(source.pointId, MASTER_KEY);
    expect(rebuild).toHaveBeenCalledTimes(5);
  } finally {
    await service.clearStaged();
  }
});
it("stages the reviewed live copy through setup only after shutdown confirmation and rechecks it on restart", async () => {
  const lastChangeAt = new Date(Date.now() - 720000);
  const streamId = T.cloudVenueId;
  const source = { ...approvedCopy(lastChangeAt), kind: "continuous" };
  const { sourceDigest: pointId, recoverableAt } = source;
  const deps = await prepareDeps(await bucket({ lastChangeAt, streamId }));
  const { stateDir } = deps;
  const roots = { stateDir, venueDir: await fresh("waitron-review-"), migrationsRoot: null };
  const state = liveState(streamId, T.nodeId, pointId, recoverableAt);
  await saveCloudRecoveryState(stateDir, state);
  const expiresAt = new Date(Date.now() + 600000).toISOString();
  const location = {
    ...BUCKET,
    prefix: "streams/" + streamId + "/",
    endpoint: "https://store.example.test",
    sessionToken: "first",
    expiresAt,
  };
  const kit = { version: 2, streamId, pointerSignerPublicKey: signer.publicKey, bucket: location };
  const recoveryKit =
    "WAITRON-RECOVERY-KIT-2:" + Buffer.from(JSON.stringify(kit)).toString("base64url");
  const cloudRecovery = createCloudRecoveryClient({
    stateDir,
    origin: state.origin,
    environment: "copy",
    snapshotProtocol: 2,
    target,
    live: true,
    fetch: async () =>
      Response.json({ version: 2, operationExpiresAt: expiresAt, source, recoveryKit }),
  });
  const service = createSetupRecoveryPreparation({
    ...roots,
    coordinator: createFirstSetupCoordinator(),
    modules: [],
    stagingDir: join(stateDir, "scratch/restore"),
    bucket: deps,
    cloudRecovery,
  });
  const spy = vi.spyOn(verification, "currentBackupVerificationTarget").mockImplementation(target);
  try {
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        cloudRecovery,
        recoveryOperationPath: "/run/recovery-operation.json",
        stageRestore: vi.fn(),
        stageLive: service.stageLive,
        requestRestart: vi.fn(),
      },
      vi.fn(),
    );
    await service.previewLive(pointId, MASTER_KEY);
    const restore = (oldBoxGone: boolean) =>
      app.request("/setup-api/cloud-recovery/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pointId, masterKey: MASTER_KEY, oldBoxGone }),
      });
    expect((await restore(false)).status).toBe(409);
    const staged = join(stateDir, "flows/restore/venue.db");
    await expect(stat(staged)).rejects.toMatchObject({ code: "ENOENT" });
    const response = await restore(true);
    expect(response.status, await response.text()).toBe(202);
    const saved = await readCloudRecoveryState(stateDir);
    expect(saved).toMatchObject({ phase: "staged", environment: "preproduction" });
    const stream = vi.fn(async () => {});
    const readEnvironment = async (fallback: "production" | "preproduction" = "production") =>
      fallback;
    const onManagedCloudRestored = cloudRecovery.markRestored;
    const run = () =>
      runStagedRestore(
        { ...roots, log: vi.fn(), readEnvironment, onManagedCloudRestored },
        undefined,
        stream,
      );
    await writeFile(staged, "different");
    await expect(run()).rejects.toMatchObject({ code: "restore.copy_changed" });
    expect(stream).not.toHaveBeenCalled();
    await copyFile(fixtureDb, staged);
    await run();
    expect(stream).toHaveBeenCalledWith(
      expect.objectContaining({ useStagedDiskRoot: false, retireRestoreDiskKey: undefined }),
    );
    expect(await readCloudRecoveryState(stateDir)).toMatchObject({ phase: "restored", pointId });
  } finally {
    spy.mockRestore();
    await service.clearStaged();
  }
});
describe("prepareStreamRestore", () => {
  it("requires both shutdown confirmation and ten quiet minutes on the approved Cloud copy without probing", async () => {
    const lastChangeAt = new Date(NOW.getTime() - 11 * 60_000);
    const store = await bucket({ lastChangeAt, streamId: T.cloudVenueId });
    const put = vi.spyOn(store, "put");
    const remove = vi.spyOn(store, "delete");
    const deps = await prepareDeps(store, { oldBoxGone: true });
    const cloud = approvedCopy(lastChangeAt);
    await expect(
      prepareStreamRestore({ ...deps, cloud: { ...cloud, issuedAt: cloud.issuedAt - 1 } }),
    ).rejects.toMatchObject({ code: "restore.stream_source_live" });
    await expect(prepareStreamRestore({ ...deps, cloud, oldBoxGone: false })).rejects.toMatchObject(
      { code: "restore.stream_source_unchecked" },
    );
    const review = {
      ...deps,
      cloud,
      oldBoxGone: false,
      bucket: {
        ...BUCKET,
        accessKeyId: "",
        secretAccessKey: "",
        credentials: async () => {
          throw new Error("local store");
        },
      },
    };
    await expect(
      previewCloudStream({ ...review, cloud: { ...cloud, issuedAt: cloud.issuedAt - 1 } }),
    ).rejects.toMatchObject({ code: "restore.stream_source_live" });
    const space = vi
      .spyOn(diskSpace, "freeBytes")
      .mockResolvedValueOnce(256 * 1024 * 1024 + 1593344);
    const preview = await previewCloudStream(review);
    try {
      expect(copyFixture.mock.lastCall![0].reviewFreeBytes).toBe(1593344);
      expect(space).toHaveBeenCalledWith(dirname(preview.databasePath));
      expect(preview.entries.find((e) => e.name === "secrets/backup.env")?.bytes).toEqual(
        Buffer.from(formatEnvFile(NUMBERED_KEY)),
      );
      expect(preview.venue).toEqual(VENUE);
      expect(preview.lastWrittenAt).toEqual(lastChangeAt);
      space.mockResolvedValueOnce(null);
      const unknown = await previewCloudStream(review);
      await unknown.discard();
      expect(copyFixture.mock.lastCall![0].reviewFreeBytes).toBeLessThanOrEqual(0);
    } finally {
      space.mockRestore();
      await preview.discard();
    }
    await expectStateUntouched(deps.stateDir);
    const venueDir = await fresh("waitron-stream-venue-");
    await expect(
      restoreFromStream({
        ...review,
        venueDir,
        stagingDir: join(deps.stateDir, "scratch/restore"),
        environment: "preproduction",
        modules: [],
        confirmVenue: () => true,
      }),
    ).rejects.toMatchObject({ code: "restore.stream_source_unchecked" });
    expect(await readdir(venueDir)).toEqual([]);
    await expectStateUntouched(deps.stateDir);
    for (const mismatch of [
      { streamId: T.seriesId },
      { sourceNodeId: T.seriesId },
      { pointerSignerPublicKey: generateNodeKeyPair().publicKey },
      { sourceDigest: "0".repeat(64) },
    ]) {
      await expect(
        prepareStreamRestore({ ...deps, cloud: { ...cloud, ...mismatch } }),
      ).rejects.toMatchObject({ code: "cloud.unavailable" });
    }
    const prepared = await prepareStreamRestore({ ...deps, cloud });
    try {
      expect(prepared.lastWrittenAt).toEqual(lastChangeAt);
    } finally {
      await prepared.discard();
    }
    await expect(
      prepareStreamRestore({
        ...deps,
        cloud,
        openStore: () => ({ ...store, list: async () => [] }),
      }),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    const resumed = await bucket({ lastChangeAt: NOW, streamId: T.cloudVenueId });
    await expect(
      prepareStreamRestore({ ...deps, cloud, openStore: () => resumed }),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("opens the stream and sealed state with numbered backup key 2", async () => {
    const deps = await masterKeyDeps(await numberedBucket());
    const prepared = await prepareStreamRestore(deps);
    try {
      expect(prepared.venue).toEqual(VENUE);
      expect(prepared.entries.find((entry) => entry.name === "secrets/secrets.env")).toEqual(
        ENTRIES.find((entry) => entry.name === "secrets/secrets.env"),
      );
      expect(copyFixture).toHaveBeenLastCalledWith(
        expect.objectContaining({
          streamId: T.streamId,
          generation: GENERATION,
          streamKey: STREAM_KEY,
        }),
      );
    } finally {
      await prepared.discard();
    }
  });

  it("refuses a different master key before downloading the copy", async () => {
    const store = await numberedBucket();
    const restore = vi.fn<typeof copyFixture>();
    const deps = await masterKeyDeps(store, encodeMasterKeyCode(Buffer.alloc(16, 18)), restore);
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "promotion.break_glass_invalid",
      params: { masterKeyId: "1caa45f2d2fe567b", keyNumber: 2 },
    });
    expect(restore).not.toHaveBeenCalled();
  });

  it("refuses a pointer whose signature does not match its named signer", async () => {
    const store = await numberedBucket(generateNodeKeyPair().privateKey);
    const restore = vi.fn<typeof copyFixture>();
    const deps = await masterKeyDeps(store, MASTER_KEY, restore);
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_pointer_unverified",
      params: { reason: "signature" },
    });
    expect(restore).not.toHaveBeenCalled();
  });

  it("asks which child stream to use and opens the chosen folder on retry", async () => {
    const parent = createMemoryObjectStore();
    const chosen = await numberedBucket();
    const other = await numberedBucket();
    const deps = await masterKeyDeps(parent);
    const openStore = ({ prefix }: BucketConfig) => {
      if (prefix === "first") return other;
      if (prefix === "second") return chosen;
      return { ...parent, listFolders: async () => ["first", "second"] };
    };
    await expect(prepareStreamRestore({ ...deps, openStore })).rejects.toMatchObject({
      code: "restore.stream_folder_required",
      params: { folders: ["first", "second"] },
    });
    const prepared = await prepareStreamRestore({
      ...deps,
      bucket: { ...deps.bucket, prefix: "second" },
      openStore,
    });
    try {
      expect(prepared.venue).toEqual(VENUE);
      expect(copyFixture).toHaveBeenLastCalledWith(
        expect.objectContaining({ bucket: { ...deps.bucket, prefix: "second" } }),
      );
    } finally {
      await prepared.discard();
    }
  });

  it.each(["older pointer", "invalid name", "dot segment", "access refused"] as const)(
    "finds a usable child stream beside a folder with %s",
    async (problem) => {
      const parent = createMemoryObjectStore();
      const good = await numberedBucket();
      const old = createMemoryObjectStore();
      await writePointer(old, T.streamId, signPointer(POINTER_BODY, signer.privateKey), null);
      const neighbour =
        problem === "invalid name" ? "notes " : problem === "dot segment" ? "." : "old";
      const deps = await masterKeyDeps(parent);
      const openStore = ({ prefix }: BucketConfig) => {
        if (prefix === "good") return good;
        if (prefix === neighbour && problem === "older pointer") return old;
        if (prefix === neighbour && problem === "access refused")
          return refusePointerRead(parent, 403);
        return { ...parent, listFolders: async () => [neighbour, "good"] };
      };
      const prepared = await prepareStreamRestore({ ...deps, openStore });
      try {
        expect(prepared.venue).toEqual(VENUE);
        expect(copyFixture).toHaveBeenLastCalledWith(
          expect.objectContaining({ bucket: { ...deps.bucket, prefix: "good" } }),
        );
      } finally {
        await prepared.discard();
      }
    },
  );

  it.each([
    { status: 403, folders: ["refused"] },
    { status: 500, folders: ["refused", "good"] },
  ] as const)("preserves a child read refusal with status $status", async ({ status, folders }) => {
    const parent = createMemoryObjectStore();
    const good = await numberedBucket();
    const deps = await masterKeyDeps(parent);
    const openStore = ({ prefix }: BucketConfig) => {
      if (prefix === "refused") return refusePointerRead(parent, status);
      if (prefix === "good") return good;
      return { ...parent, listFolders: async () => [...folders] };
    };
    const prepared = prepareStreamRestore({ ...deps, openStore }).then((copy) => copy.discard());
    await expect(prepared).rejects.toMatchObject({
      code: "backup.stream_request_failed",
      params: { status },
    });
  });

  it("asks for the exact folder when there are more than 24 child folders", async () => {
    const parent = createMemoryObjectStore();
    const deps = await masterKeyDeps(parent);
    const openStore = vi.fn(() => ({
      ...parent,
      listFolders: async () => Array.from({ length: 25 }, (_, i) => `folder-${i}`),
    }));
    await expect(prepareStreamRestore({ ...deps, openStore })).rejects.toMatchObject({
      code: "restore.stream_folder_required",
      params: { folders: [] },
    });
    expect(openStore).toHaveBeenCalledTimes(1);
  });

  it("counts folders that can hold a copy against the child search limit", async () => {
    const parent = createMemoryObjectStore();
    const good = await numberedBucket();
    const deps = await masterKeyDeps(parent);
    const folders = [
      "waitron-probe",
      GENERATION,
      ...Array.from({ length: 23 }, (_, i) => `empty-${i}`),
      "good",
    ];
    const openStore = ({ prefix }: BucketConfig) => {
      if (prefix === "good") return good;
      return {
        ...parent,
        listFolders: async (_prefix: string, call: { limit: number }) =>
          folders.slice(0, call.limit),
      };
    };
    const prepared = await prepareStreamRestore({ ...deps, openStore });
    try {
      expect(copyFixture).toHaveBeenLastCalledWith(
        expect.objectContaining({ bucket: { ...deps.bucket, prefix: "good" } }),
      );
    } finally {
      await prepared.discard();
    }
  });

  it("asks for an exact folder when the listing can hide another child copy", async () => {
    const parent = createMemoryObjectStore();
    const good = await numberedBucket();
    const deps = await masterKeyDeps(parent);
    const folders = Array.from({ length: 48 }, (_, i) =>
      generationName(0, T.nodeId, new Date(NOW.getTime() - i * 1_000)),
    );
    folders.push("first", "unlisted");
    const openStore = vi.fn(({ prefix }: BucketConfig) =>
      prefix === ""
        ? {
            ...parent,
            listFolders: async (_prefix: string, call: { limit: number }) =>
              folders.slice(0, call.limit),
          }
        : good,
    );
    const prepared = prepareStreamRestore({ ...deps, openStore }).then((copy) => copy.discard());
    await expect(prepared).rejects.toMatchObject({
      code: "restore.stream_folder_required",
      params: { folders: [] },
    });
    expect(openStore).toHaveBeenCalledTimes(1);
  });

  it("restores the pointer's generation and unlocks the node's secrets row", async () => {
    const deps = await prepareDeps(await bucket());
    const unseal = sealedState.unsealNodeState;
    let atUnlock: string[] | undefined;
    const spy = vi.spyOn(sealedState, "unsealNodeState").mockImplementationOnce((...args) => {
      atUnlock = readdirSync(dirname(copyFixture.mock.lastCall![0].outPath));
      return unseal(...args);
    });
    const prepared = await prepareStreamRestore(deps).finally(() => spy.mockRestore());
    expect(atUnlock).toBeDefined();
    expect(atUnlock).not.toContain("node.db");
    expect(prepared.nodeId).toBe(T.nodeId);
    expect(prepared.generation).toBe(GENERATION);
    expect(prepared.venue).toEqual(VENUE);
    expect(prepared.entries.map((e) => e.name).sort()).toEqual(ENTRIES.map((e) => e.name).sort());
    expect(copyFixture).toHaveBeenLastCalledWith(
      expect.objectContaining({
        generation: GENERATION,
        streamId: T.streamId,
        bucket: BUCKET,
        streamKey: STREAM_KEY,
      }),
    );
    expect(await readdir(dirname(prepared.databasePath))).not.toContain("node.db");
    // The checks only read, so no committed row is left in a side file beside the one staged.
    const wal = await stat(`${prepared.databasePath}-wal`).catch(() => null);
    expect(wal === null || wal.size === 0).toBe(true);
    await prepared.discard();
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a bucket with no pointer", async () => {
    const deps = await prepareDeps(createMemoryObjectStore());
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_pointer_missing",
    });
    await expectStateUntouched(deps.stateDir);
  });

  describe("a location holding scheduled backup files", () => {
    const FILES = [1, 2].map((day) =>
      backupArchiveKey(new Date(Date.UTC(2026, 8, day)), { nodeId: T.nodeId }),
    );
    const putAll = async <T extends ObjectStore>(store: T, keys: string[]): Promise<T> => {
      for (const key of keys) await store.put(key, Uint8Array.from([1]));
      return store;
    };
    const listed = (store: MemoryObjectStore) =>
      store.calls.filter(({ operation }) => operation === "list").map(({ key }) => key);

    it("says it holds files and no continuous copy, after one listing, naming neither", async () => {
      const store = await putAll(createMemoryObjectStore(), FILES);
      const log = vi.fn();
      const deps = await prepareDeps(store, { log });
      const refusal = await prepareStreamRestore(deps).then(
        () => null,
        (error: unknown) => error,
      );
      expect(refusal).toMatchObject({ code: "restore.stream_only_backup_files" });
      expect((refusal as AppError).params).toEqual({});
      expect(listed(store)).toEqual(["waitron-"]);
      expect(log).not.toHaveBeenCalled();
      await expectStateUntouched(deps.stateDir);
    });

    it("restores the continuous copy beside the files, and never lists them", async () => {
      const store = await putAll(await bucket(), FILES);
      const prepared = await prepareStreamRestore(await prepareDeps(store));
      await prepared.discard();
      expect(prepared.generation).toBe(GENERATION);
      expect(listed(store)).not.toContain("waitron-");
    });

    it("restores the continuous copy in a folder below the files", async () => {
      const parent = await putAll(createMemoryObjectStore(), FILES);
      const good = await bucket();
      const openStore = ({ prefix }: BucketConfig) =>
        prefix === "good" ? good : { ...parent, listFolders: async () => ["good"] };
      const deps = await prepareDeps(parent, { openStore });
      const prepared = await prepareStreamRestore(deps);
      await prepared.discard();
      expect(listed(parent)).toEqual([]);
    });

    it.each([
      ["other names that start alike", ["waitron-notes.txt", `${FILES[0]}.part`]],
      ["the files one folder down", FILES.map((key) => `scheduled/${key}`)],
    ])("finds no copy with only %s", async (_what, keys) => {
      const parent = await putAll(createMemoryObjectStore(), keys);
      const child = createMemoryObjectStore();
      const openStore = ({ prefix }: BucketConfig) =>
        prefix === "" ? { ...parent, listFolders: async () => ["scheduled"] } : child;
      const deps = await prepareDeps(parent, { openStore });
      await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
        code: "restore.stream_pointer_missing",
      });
      expect(listed(child)).toEqual([]);
    });

    it("finds no copy when the listing fails", async () => {
      const store = await putAll(createMemoryObjectStore(), FILES);
      store.failNext({ operation: "list", error: new Error("denied") });
      await expect(prepareStreamRestore(await prepareDeps(store))).rejects.toMatchObject({
        code: "restore.stream_pointer_missing",
      });
      expect(listed(store)).toEqual(["waitron-"]);
    });

    it("keeps a cancellation during the listing", async () => {
      const controller = new AbortController();
      const reason = new Error("request closed");
      const store: ObjectStore = {
        ...createMemoryObjectStore(),
        list: async () => {
          controller.abort(reason);
          throw new Error("cancelled");
        },
      };
      const deps = await prepareDeps(store, { signal: controller.signal });
      await expect(prepareStreamRestore(deps)).rejects.toBe(reason);
    });

    it("keeps a cancellation when the listing still answers with files", async () => {
      const controller = new AbortController();
      const reason = new Error("request closed");
      const store: ObjectStore = {
        ...createMemoryObjectStore(),
        list: async () => {
          controller.abort(reason);
          return FILES.map((key) => ({ key, lastModified: NOW }));
        },
      };
      const deps = await prepareDeps(store, { signal: controller.signal });
      await expect(prepareStreamRestore(deps)).rejects.toBe(reason);
    });

    it("passes a cancellation to a listing still waiting", async () => {
      const controller = new AbortController();
      const reason = new Error("request closed");
      const store: ObjectStore = {
        ...createMemoryObjectStore(),
        list: (_prefix, call) =>
          new Promise((_resolve, reject) => {
            call?.signal?.addEventListener("abort", () => reject(new Error("cancelled")));
            controller.abort(reason);
          }),
      };
      const deps = await prepareDeps(store, { signal: controller.signal });
      await expect(prepareStreamRestore(deps)).rejects.toBe(reason);
    }, 10_000);

    it("finds no copy, and cancels the listing, once an unanswered listing reaches its limit", async () => {
      const signals: (AbortSignal | undefined)[] = [];
      const store: ObjectStore = {
        ...createMemoryObjectStore(),
        list: (_prefix, call) => {
          signals.push(call?.signal);
          return new Promise(() => {});
        },
      };
      const deps = await prepareDeps(store, { signal: new AbortController().signal });
      bucketReadLimit.ms = 50;
      try {
        await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
          code: "restore.stream_pointer_missing",
        });
      } finally {
        bucketReadLimit.ms = undefined;
      }
      expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
    }, 10_000);

    it("keeps the refusal of a folder below the files, without listing them", async () => {
      const parent = await putAll(createMemoryObjectStore(), FILES);
      const openStore = ({ prefix }: BucketConfig) =>
        prefix === "refused"
          ? refusePointerRead(parent, 403)
          : { ...parent, listFolders: async () => ["refused"] };
      const deps = await prepareDeps(parent, { openStore });
      await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
        code: "backup.stream_request_failed",
        params: { status: 403 },
      });
      expect(listed(parent)).toEqual([]);
    });
  });

  it("passes a malformed pointer's refusal through as it came", async () => {
    const store = await bucket();
    await store.put(pointerKey(), Buffer.from("not json"));
    const deps = await prepareDeps(store);
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "backup.stream_pointer_invalid",
      params: { reason: "not_json" },
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("asks for confirmation when the old box wrote a change in the last ten minutes", async () => {
    const recent = new Date(NOW.getTime() - LIVE_WINDOW_MS + 60_000);
    const store = await bucket({ lastChangeAt: recent });
    await store.put(
      `${generationPrefix(GENERATION)}ltx/0/0000000000000002.ltx`,
      Uint8Array.from([2]),
    );
    const restore = vi.fn();
    const deps = await prepareDeps(store, { restoreGeneration: restore });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_source_live",
      params: { lastChangeAt: NOW.toISOString() },
    });
    expect(restore).not.toHaveBeenCalled();
    await expectStateUntouched(deps.stateDir);
  });

  it("goes ahead on a recent change once the operator confirms the old box is gone", async () => {
    const store = await bucket({ lastChangeAt: new Date(NOW.getTime() - 60_000) });
    const deps = await prepareDeps(store, { oldBoxGone: true });
    const prepared = await prepareStreamRestore(deps);
    // Confirmed: no probe is written to measure the bucket's clock.
    expect(store.calls.filter((c) => c.operation === "put")).toHaveLength(2);
    await prepared.discard();
  });

  // The ten minutes are measured on the bucket's clock, never this box's (#642).
  // The memory bucket stamps its own clock, NOW; this box's clock is moved half an hour either way.
  it.each([
    ["runs fast", 30 * 60_000],
    ["runs slow", -30 * 60_000],
  ])("still sees a change five minutes old when this box's clock %s", async (_how, offsetMs) => {
    const restore = vi.fn();
    const deps = await prepareDeps(
      await bucket({ lastChangeAt: new Date(NOW.getTime() - 5 * 60_000) }),
      { restoreGeneration: restore, now: () => new Date(NOW.getTime() + offsetMs) },
    );
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_source_live",
    });
    expect(restore).not.toHaveBeenCalled();
  });

  // The control in the other direction: uncorrected, a slow clock would call this change live.
  it("does not call a change twenty minutes old live when this box's clock runs slow", async () => {
    const deps = await prepareDeps(
      await bucket({ lastChangeAt: new Date(NOW.getTime() - 20 * 60_000) }),
      { now: () => new Date(NOW.getTime() - 30 * 60_000) },
    );
    const prepared = await prepareStreamRestore(deps);
    await prepared.discard();
  });

  it("asks for confirmation when the bucket's clock cannot be measured", async () => {
    const store = await bucket();
    store.failNext({ operation: "put", error: new Error("denied") });
    const restore = vi.fn();
    const deps = await prepareDeps(store, { restoreGeneration: restore });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "clock" },
    });
    expect(restore).not.toHaveBeenCalled();
    await expectStateUntouched(deps.stateDir);
    const confirmed = await prepareStreamRestore({
      ...deps,
      oldBoxGone: true,
      restoreGeneration: copyFixture,
    });
    await confirmed.discard();
  });

  it("a failed integrity check stops the restore before anything changes", async () => {
    const deps = await prepareDeps(await bucket(), {
      checkIntegrity: async () => false,
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_integrity_failed",
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("maps a timed-out check to a retryable restore refusal and discards its attempt", async () => {
    const log = vi.fn();
    const controller = new AbortController();
    const check = vi.fn(async () => {
      throw new AppError("handover.copy_check_failed", { module: "core" }, { reason: "timeout" });
    });
    const deps = await prepareDeps(await bucket(), {
      log,
      signal: controller.signal,
      checkIntegrity: check,
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_integrity_failed",
      params: {},
    });
    expect(check).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      signal: controller.signal,
    });
    expect(log).toHaveBeenCalledWith("warn", "restore.stream_integrity_failed", {
      reason: "timeout",
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("preserves cancellation of the integrity check and discards its attempt", async () => {
    const controller = new AbortController();
    const reason = new Error("request closed");
    const deps = await prepareDeps(await bucket(), {
      signal: controller.signal,
      checkIntegrity: async (_path, options) => {
        controller.abort(reason);
        options.signal?.throwIfAborted();
        return true;
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toBe(reason);
    await expectStateUntouched(deps.stateDir);
  });

  // Review Focus 5: the disk fills during the download.
  it("says the disk is full, removes the partial download and changes nothing", async () => {
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await writeFile(`${args.outPath}.tmp`, "partial");
        throw new AppError("backup.stream_restore_failed", { exitCode: 1, diskFull: true });
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_disk_full",
    });
    await expectStateUntouched(deps.stateDir);
  });

  it.each([
    [403, "AccessDenied"],
    [503, "SlowDown"],
    [null, "Error"],
  ] as const)(
    "refuses an unreadable database object and retains safe diagnostics: %s %s",
    async (status, name) => {
      const logs: unknown[] = [];
      const deps = await prepareDeps(await bucket(), {
        log: (level, event, fields) => {
          logs.push({ level, event, fields });
        },
        restoreGeneration: async () => {
          throw new AppError("backup.stream_request_failed", {
            operation: "get",
            key: "database.ltx",
            status,
            name,
          });
        },
      });
      await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
        code: "restore.stream_pointer_unverified",
        params: { reason: "key_or_access" },
      });
      expect(logs).toEqual([
        {
          level: "warn",
          event: "restore.stream_key_check_failed",
          fields: { errorCode: "backup.stream_request_failed", status, failureKind: name },
        },
      ]);
      await expectStateUntouched(deps.stateDir);
    },
  );

  it("passes any other download failure through as it came, and removes the partial download", async () => {
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await writeFile(`${args.outPath}.tmp`, "partial");
        throw new AppError("backup.stream_restore_failed", { exitCode: 1, diskFull: false });
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { diskFull: false },
    });
    await expectStateUntouched(deps.stateDir);
  });

  // Litestream refuses to restore over a non-empty output file. The first run is held mid-download,
  // so its folder is on disk exactly as a run killed at that point leaves it.
  it("leaves an interrupted restore's folder as it was, and downloads into an empty folder of its own", async () => {
    const deps = await prepareDeps(await bucket());
    let cutShortPath = "";
    let downloading!: () => void;
    const started = new Promise<void>((resolve) => (downloading = resolve));
    let cutShort!: (error: Error) => void;
    const held = new Promise<never>((_, reject) => (cutShort = reject));
    const interrupted = prepareStreamRestore({
      ...deps,
      restoreGeneration: async (args) => {
        cutShortPath = args.outPath;
        await writeFile(args.outPath, "from a restore cut short");
        downloading();
        await held;
      },
    });
    await started;

    let seen: string[] | undefined;
    const prepared = await prepareStreamRestore({
      ...deps,
      restoreGeneration: async (args) => {
        seen = await readdir(dirname(args.outPath));
        await copyFile(fixtureDb, args.outPath);
      },
    });
    expect(seen).toEqual([]);
    expect(dirname(prepared.databasePath)).not.toBe(dirname(cutShortPath));
    expect(await readFile(cutShortPath, "utf8")).toBe("from a restore cut short");

    await prepared.discard();
    cutShort(new Error("cut short"));
    await expect(interrupted).rejects.toThrow("cut short");
    await expectStateUntouched(deps.stateDir);
  });

  it("gives each preparation its own scratch folder, so discarding one leaves another's copy", async () => {
    const deps = await prepareDeps(await bucket());
    const first = await prepareStreamRestore(deps);
    const second = await prepareStreamRestore(deps);
    expect(second.databasePath).not.toBe(first.databasePath);
    await first.discard();
    expect((await stat(second.databasePath)).isFile()).toBe(true);
    await second.discard();
    await expectStateUntouched(deps.stateDir);
  });

  it("reports a Litestream that cannot be started as a failed download, leaving nothing behind", async () => {
    const key = `${generationPrefix(GENERATION)}0000/0000000000000001-0000000000000001.ltx`;
    const server = createServer((req, res) => {
      if (new URL(req.url!, "http://local").searchParams.has("list-type")) {
        res.setHeader("content-type", "application/xml");
        res.end(
          `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>${key}</Key></Contents></ListBucketResult>`,
        );
      } else {
        res.writeHead(206);
        res.end("x");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const deps = await prepareDeps(await bucket(), {
        bucket: {
          ...BUCKET,
          endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        },
        litestreamBin: join(tmpdir(), "waitron-no-such-litestream"),
        restoreGeneration: undefined,
      });
      await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
        code: "backup.stream_restore_failed",
        params: { exitCode: null, diskFull: false },
      });
      await expectStateUntouched(deps.stateDir);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("opens the bucket itself when no store is given", async () => {
    const deps = await prepareDeps(createMemoryObjectStore(), {
      bucket: { ...BUCKET, endpoint: "http://127.0.0.1:1" },
      openStore: undefined,
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "backup.stream_request_failed",
      params: { operation: "get", status: null },
    });
    await expectStateUntouched(deps.stateDir);
  }, 30_000);

  it("refuses a copy with no locked row for the pointer's node", async () => {
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const store = await openVenueDatabase(dirname(args.outPath));
        await store.venue.execute(sql`delete from node_sealed_state`);
        await store.close();
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_state_missing",
      params: { nodeId: T.nodeId },
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a copy from before the locked-row table existed as missing the row, not with a raw error", async () => {
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const store = await openVenueDatabase(dirname(args.outPath));
        await store.venue.execute(sql`drop table node_sealed_state`);
        await store.close();
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_state_missing",
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a copy whose migration record is ahead of this software, leaving the box as it was", async () => {
    const core = manifestSets().find((set) => set.name === "core")!;
    const unknown = "f".repeat(64);
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const store = await openVenueDatabase(dirname(args.outPath));
        await store.venue.execute(
          sql`insert into ${sql.identifier(core.table)} ("hash", "created_at")
              values (${unknown}, ${Number.MAX_SAFE_INTEGER})`,
        );
        await store.close();
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "provisioning.database_ahead",
      params: { set: "core", unknownMigrations: [unknown] },
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("names the restored copy's venue", async () => {
    const deps = await prepareDeps(await bucket());
    const prepared = await prepareStreamRestore(deps);
    expect(prepared.venue.venueName).toBe(VENUE.venueName);
    await prepared.discard();
  });

  it("confirms the restored copy's venue whatever venue id the backup settings name", async () => {
    const streamId = "c0000000-0000-4000-8000-0000000000ff";
    const deps = await prepareDeps(await bucket({ streamId }));
    const prepared = await prepareStreamRestore(deps);
    expect(prepared.venue.venueName).toBe(VENUE.venueName);
    await prepared.discard();
  });

  it.each([["no venue row", "delete from settings where module = 'venue'"]])(
    "refuses a copy with %s as an unknown identity, as an archive of it is",
    async (_, change) => {
      const deps = await prepareDeps(await bucket(), {
        restoreGeneration: async (args) => {
          await copyFile(fixtureDb, args.outPath);
          const copy = new DatabaseSync(args.outPath, { enableForeignKeyConstraints: false });
          try {
            copy.exec(change);
            // Otherwise the copy is refused as damaged before the identity is read.
            expect(copy.prepare("pragma foreign_key_check").all()).toEqual([]);
          } finally {
            copy.close();
          }
        },
      });
      await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
        code: "restore.identity_unknown",
        params: { nodeId: T.nodeId },
      });
      await expectStateUntouched(deps.stateDir);
    },
  );
});

describe("measureBucketSkew", () => {
  it("is the bucket's clock minus this box's, and leaves no probe behind", async () => {
    const store = createMemoryObjectStore({ now: () => NOW });
    const skew = await measureBucketSkew(store, () => new Date(NOW.getTime() - 90_000));
    expect(skew).toBe(90_000);
    expect(store.snapshot().size).toBe(0);
  });

  it("still answers when the probe cannot be deleted afterwards, leaving the probe behind", async () => {
    const store = createMemoryObjectStore({ now: () => NOW });
    store.failNext({ operation: "delete", error: new Error("denied") });
    expect(await measureBucketSkew(store, () => NOW)).toBe(0);
    expect(store.snapshot().size).toBe(1);
  });

  it("is null when the probe it wrote is not listed", async () => {
    const store = createMemoryObjectStore({ now: () => NOW });
    const hidden: ObjectStore = { ...store, list: async () => [] };
    expect(await measureBucketSkew(hidden, () => NOW)).toBeNull();
    expect(store.snapshot().size).toBe(0);
  });

  it("rejects with the cancellation, not null, when its call is cancelled", async () => {
    const store = createMemoryObjectStore({ now: () => NOW });
    const cancel = new AbortController();
    const reason = new Error("request closed");
    const cancelled: ObjectStore = {
      ...store,
      put: async () => {
        cancel.abort(reason);
        throw new Error("backup.stream_request_failed");
      },
    };
    await expect(measureBucketSkew(cancelled, () => NOW, { signal: cancel.signal })).rejects.toBe(
      reason,
    );
  });
});

describe("refuseIfSourceLive", () => {
  it("names the newest change, not the last one listed", async () => {
    let clock = NOW;
    const store = createMemoryObjectStore({ now: () => clock });
    const folder = generationPrefix(GENERATION);
    await store.put(`${folder}ltx/0/0000000000000001.ltx`, Uint8Array.from([1]));
    clock = new Date(NOW.getTime() - 30 * 60_000);
    await store.put(`${folder}ltx/0/0000000000000002.ltx`, Uint8Array.from([2]));
    clock = NOW;
    await expect(
      refuseIfSourceLive({
        store,
        streamId: T.streamId,
        generation: GENERATION,
        now: () => NOW,
        oldBoxGone: false,
      }),
    ).rejects.toMatchObject({
      code: "restore.stream_source_live",
      params: { lastChangeAt: NOW.toISOString() },
    });
  });

  it("goes ahead for a generation holding no change at all, without measuring the clock", async () => {
    const store = createMemoryObjectStore({ now: () => NOW });
    await refuseIfSourceLive({
      store,
      streamId: T.streamId,
      generation: GENERATION,
      now: () => NOW,
      oldBoxGone: false,
    });
    expect(store.calls.some((c) => c.operation === "put")).toBe(false);
  });

  it("passes the caller's cancellation to its listing and its clock probe", async () => {
    const store = await bucket();
    const { signal } = new AbortController();
    const before = store.calls.length;
    await refuseIfSourceLive({
      store,
      streamId: T.streamId,
      generation: GENERATION,
      now: () => NOW,
      oldBoxGone: false,
      signal,
    });
    expect(store.calls.slice(before).map((call) => [call.operation, call.signal])).toEqual([
      ["list", signal],
      ["put", signal],
      ["list", signal],
      ["delete", undefined],
    ]);
  });
});

describe("a Review's last write on the backup location", () => {
  const ELEVEN_MINUTES_AGO = new Date(NOW.getTime() - 11 * 60_000);
  const generationListings = (store: MemoryObjectStore) =>
    store.calls.filter(
      (call) => call.operation === "list" && call.key === generationPrefix(GENERATION),
    ).length;

  it("a Review reads when the location was last written from the same listing as its live check", async () => {
    const store = await bucket({ lastChangeAt: ELEVEN_MINUTES_AGO });
    const prepared = await prepareStreamRestore({
      ...(await prepareDeps(store)),
      readLastWrite: true,
    });
    try {
      expect(prepared.lastWrittenAt).toEqual(ELEVEN_MINUTES_AGO);
      expect(generationListings(store)).toBe(1);
    } finally {
      await prepared.discard();
    }
  });

  it("a Review whose live check was skipped lists once for the last write", async () => {
    const store = await bucket({ lastChangeAt: ELEVEN_MINUTES_AGO });
    const prepared = await prepareStreamRestore({
      ...(await prepareDeps(store, { oldBoxGone: true })),
      readLastWrite: true,
    });
    try {
      expect(prepared.lastWrittenAt).toEqual(ELEVEN_MINUTES_AGO);
      expect(generationListings(store)).toBe(1);
    } finally {
      await prepared.discard();
    }
  });

  it("a Review cancelled while listing for the last write downloads nothing", async () => {
    const store = await bucket({ lastChangeAt: ELEVEN_MINUTES_AGO });
    const cancel = new AbortController();
    const reason = new Error("request closed");
    const cancelling: ObjectStore = {
      ...store,
      list: async (prefix, call) => {
        if (prefix !== generationPrefix(GENERATION)) return store.list(prefix, call);
        await Promise.resolve();
        cancel.abort(reason);
        throw reason;
      },
    };
    const download = vi.fn(async (args: RestoreGenerationArgs) => {
      await copyFile(fixtureDb, args.outPath);
    });
    const deps = await prepareDeps(cancelling, {
      oldBoxGone: true,
      signal: cancel.signal,
      restoreGeneration: download,
    });
    await expect(prepareStreamRestore({ ...deps, readLastWrite: true })).rejects.toBe(reason);
    expect(download).not.toHaveBeenCalled();
    await expectStateUntouched(deps.stateDir);
  });

  it("a location that cannot be listed for the last write answers none", async () => {
    const store = await bucket({ lastChangeAt: ELEVEN_MINUTES_AGO });
    store.failNext({
      operation: "list",
      key: generationPrefix(GENERATION),
      error: new Error("denied"),
    });
    const prepared = await prepareStreamRestore({
      ...(await prepareDeps(store, { oldBoxGone: true })),
      readLastWrite: true,
    });
    try {
      expect(prepared.lastWrittenAt).toBeNull();
    } finally {
      await prepared.discard();
    }
  });
});

// #642: an archive whose database holds bucket settings runs the same check.
describe("refuseIfArchiveSourceLive", () => {
  const VAULT_KEY = Buffer.alloc(32, 5).toString("base64");
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: VAULT_KEY,
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const SECRETS_ENV = `WAITRON_CREDENTIALS_KEY=${VAULT_KEY}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`;

  /** An archive's validated pieces: the suite's database, with or without bucket settings. */
  async function archive(
    withSettings: boolean,
    secrets = true,
    settingsBucket: BucketConfig = BUCKET,
    missingField?: string,
  ): Promise<ValidatedArtifact> {
    const file = join(await fresh("waitron-archive-db-"), "venue.db");
    await suite.db.archiveTo(file);
    await suite.node.archiveTo(join(dirname(file), "node.db"));
    if (withSettings) {
      const store = await openVenueDatabase(dirname(file));
      try {
        await withTransaction(store.venue, (tx) =>
          writeStreamSettings(tx, ring, settingsBucket, null),
        );
        if (missingField !== undefined) {
          await omitStoredStreamField(store.venue, ring, missingField);
        }
      } finally {
        await store.close();
      }
    }
    return {
      manifest: MANIFEST,
      databasePath: file,
      nodeDump: Buffer.from("NODE"),
      discard: () => rm(dirname(file), { recursive: true, force: true }),
      secretEntries: secrets
        ? [{ name: "secrets/secrets.env", bytes: Buffer.from(SECRETS_ENV) }]
        : [],
    };
  }

  const args = async (
    validated: ValidatedArtifact,
    openStore: () => ObjectStore,
    oldBoxGone = false,
  ) => ({
    validated,
    stateDir: await fresh("waitron-archive-state-"),
    oldBoxGone,
    now: () => NOW,
    openStore,
  });

  it("source check never recreates node.db", async () => {
    const a = await args(await archive(false), vi.fn());
    const folder = dirname(a.validated.databasePath);
    await rm(join(folder, "node.db"));
    await expect(refuseIfArchiveSourceLive(a)).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "node.dump" },
    });
    expect(await readdir(folder)).not.toContain("node.db");
  });

  it("goes ahead without opening a bucket when the archive holds no bucket settings", async () => {
    const openStore = vi.fn();
    const a = await args(await archive(false), openStore);
    await refuseIfArchiveSourceLive(a);
    expect(openStore).not.toHaveBeenCalled();
    await expectStateUntouched(a.stateDir);
  });

  it("asks for confirmation when an archive's sealed bucket lacks an endpoint", async () => {
    const openStore = vi.fn();
    const a = await args(await archive(true, true, BUCKET, "endpoint"), openStore);
    await expect(refuseIfArchiveSourceLive(a)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "bucket" },
    });
    expect(openStore).not.toHaveBeenCalled();
    await expectStateUntouched(a.stateDir);
  });

  it("goes ahead without reading anything when the archive carries no vault key", async () => {
    const openStore = vi.fn();
    const a = await args(await archive(true, false), openStore);
    await refuseIfArchiveSourceLive(a);
    expect(openStore).not.toHaveBeenCalled();
    await expectStateUntouched(a.stateDir);
  });

  it("refuses when the bucket named in the archive's settings changed in the last ten minutes", async () => {
    const store = await bucket({ lastChangeAt: new Date(NOW.getTime() - 2 * 60_000) });
    const opened: unknown[] = [];
    const a = await args(await archive(true), () => store);
    await expect(
      refuseIfArchiveSourceLive({
        ...a,
        openStore: (b) => {
          opened.push(b);
          return store;
        },
      }),
    ).rejects.toMatchObject({ code: "restore.stream_source_live" });
    expect(opened).toEqual([BUCKET]);
    await expectStateUntouched(a.stateDir);
    await refuseIfArchiveSourceLive({ ...a, oldBoxGone: true });
    await expectStateUntouched(a.stateDir);
  });

  it("checks source liveness without materializing another database copy", async () => {
    const validated = await archive(true);
    const store = await bucket();
    const a = await args(validated, () => store);
    let seen: string[] = [];
    await refuseIfArchiveSourceLive({
      ...a,
      openStore: () => {
        seen = readdirSync(a.stateDir).filter((name) => name.startsWith("archive-source-check-"));
        return store;
      },
    });
    expect(seen).toEqual([]);
    await expectStateUntouched(a.stateDir);
  });

  it("a cancelled check rejects with the cancellation, not as unchecked", async () => {
    const store = await bucket({ lastChangeAt: new Date(NOW.getTime() - 2 * 60_000) });
    const cancel = new AbortController();
    const reason = new Error("request closed");
    const cancelling: ObjectStore = {
      ...store,
      list: async () => {
        cancel.abort(reason);
        throw new Error("backup.stream_request_failed");
      },
    };
    const a = await args(await archive(true), () => cancelling);
    await expect(refuseIfArchiveSourceLive({ ...a, signal: cancel.signal })).rejects.toBe(reason);
    expect(store.calls.filter((call) => call.operation === "get")).toEqual([
      expect.objectContaining({ signal: cancel.signal }),
    ]);
  });

  it("goes ahead when the bucket named in the archive's settings is quiet", async () => {
    const store = await bucket();
    const a = await args(await archive(true), () => store);
    await refuseIfArchiveSourceLive(a);
    await expectStateUntouched(a.stateDir);
  });

  it("goes ahead when the bucket named in the archive's settings holds no pointer", async () => {
    const a = await args(await archive(true), () => createMemoryObjectStore());
    await refuseIfArchiveSourceLive(a);
    await expectStateUntouched(a.stateDir);
  });

  it("opens the settings' bucket itself when no store is given, and one that cannot be reached asks for confirmation", async () => {
    const unreachable = { ...BUCKET, endpoint: "http://127.0.0.1:1" };
    const a = await args(await archive(true, true, unreachable), () => {
      throw new Error("unused");
    });
    await expect(refuseIfArchiveSourceLive({ ...a, openStore: undefined })).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "bucket" },
    });
    await expectStateUntouched(a.stateDir);
  }, 30_000);

  it("asks for confirmation when the bucket named in the archive's settings gives no answer", async () => {
    const silent = createMemoryObjectStore();
    silent.failNext({
      operation: "get",
      error: new AppError("backup.stream_request_failed", {
        operation: "get",
        key: pointerKey(),
        status: null,
        name: "TimeoutError",
      }),
    });
    const a = await args(await archive(true), () => silent);
    await expect(refuseIfArchiveSourceLive(a)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "bucket" },
    });
    await expectStateUntouched(a.stateDir);
  });

  it("asks for confirmation when the bucket answers for the pointer but not for the generation's listing", async () => {
    const store = await bucket();
    store.failNext({
      operation: "list",
      error: new AppError("backup.stream_request_failed", {
        operation: "list",
        key: generationPrefix(GENERATION),
        status: 503,
        name: "ServiceUnavailable",
      }),
    });
    const a = await args(await archive(true), () => store);
    await expect(refuseIfArchiveSourceLive(a)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "bucket" },
    });
    await expectStateUntouched(a.stateDir);
  });

  it("passes the clock's own refusal through as it came", async () => {
    const lastChangeAt = new Date(NOW.getTime() - 5_000);
    const store = await bucket({ lastChangeAt });
    store.failNext({ operation: "put", error: new Error("denied") });
    const a = await args(await archive(true), () => store);
    await expect(refuseIfArchiveSourceLive(a)).rejects.toMatchObject({
      code: "restore.stream_source_unchecked",
      params: { reason: "clock", lastChangeAt: lastChangeAt.toISOString() },
    });
    await expectStateUntouched(a.stateDir);
  });

  describe("archiveLocationLastWrite", () => {
    const silent = () => new Promise<never>(() => {});

    it("answers the location's last write and its settings, writing nothing there", async () => {
      const lastChangeAt = new Date("2026-09-23T09:03:00.000Z");
      const store = await bucket({ lastChangeAt });
      const before = store.calls.length;
      const opened: BucketConfig[] = [];
      const answer = await archiveLocationLastWrite({
        validated: await archive(true),
        openStore: (settings) => {
          opened.push(settings);
          return store;
        },
      });
      expect(answer).toEqual({ writtenAt: lastChangeAt, bucket: BUCKET });
      expect(opened).toEqual([BUCKET]);
      expect(store.calls.slice(before).map((call) => call.operation)).toEqual(["get", "list"]);
    });

    it.each([
      ["no location settings", () => archive(false)],
      ["no vault key", () => archive(true, false)],
      ["location settings that cannot be used", () => archive(true, true, BUCKET, "endpoint")],
    ])("answers null for an archive with %s, without opening a store", async (_name, make) => {
      const openStore = vi.fn();
      expect(await archiveLocationLastWrite({ validated: await make(), openStore })).toBeNull();
      expect(openStore).not.toHaveBeenCalled();
    });

    it("answers null when the location holds no pointer, or a pointer to an empty generation", async () => {
      const validated = await archive(true);
      const empty = createMemoryObjectStore();
      expect(await archiveLocationLastWrite({ validated, openStore: () => empty })).toBeNull();
      expect(empty.calls.map((call) => call.operation)).toEqual(["get"]);
      await writePointer(empty, T.streamId, signPointer(POINTER, signer.privateKey), null);
      expect(await archiveLocationLastWrite({ validated, openStore: () => empty })).toBeNull();
      expect(empty.calls.at(-1)?.operation).toBe("list");
    });

    it("answers null when opening, the pointer or the listing fails", async () => {
      const validated = await archive(true);
      const openStore = vi.fn((): ObjectStore => {
        throw new Error("no such store");
      });
      expect(await archiveLocationLastWrite({ validated, openStore })).toBeNull();
      expect(openStore).toHaveBeenCalledOnce();
      for (const operation of ["get", "list"] as const) {
        const store = await bucket();
        store.failNext({ operation, error: new Error("denied") });
        expect(await archiveLocationLastWrite({ validated, openStore: () => store })).toBeNull();
        expect(store.calls.at(-1)?.operation).toBe(operation);
      }
    });

    it.each(["get", "list"] as const)(
      "answers null once the limit is reached while the location's %s never answers, and cancels it",
      async (operation) => {
        const signals: (AbortSignal | undefined)[] = [];
        const store: ObjectStore = {
          ...(await bucket()),
          [operation]: (_key: string, call?: { signal?: AbortSignal }) => {
            signals.push(call?.signal);
            return silent();
          },
        };
        expect(
          await archiveLocationLastWrite({
            validated: await archive(true),
            openStore: () => store,
            timeoutMs: 1_000,
          }),
        ).toBeNull();
        expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
      },
      10_000,
    );

    it("counts the pointer and the listing against one limit", async () => {
      const store = await bucket();
      const slowly = <T>(answer: () => Promise<T>) =>
        new Promise<T>((resolve, reject) => {
          setTimeout(() => void answer().then(resolve, reject), 700);
        });
      const listed = vi.fn();
      const slow: ObjectStore = {
        ...store,
        get: (key, call) => slowly(() => store.get(key, call)),
        list: (prefix, call) => {
          listed();
          return slowly(() => store.list(prefix, call));
        },
      };
      const validated = await archive(true);
      const read = (timeoutMs: number) =>
        archiveLocationLastWrite({ validated, openStore: () => slow, timeoutMs });
      expect(await read(1_100)).toBeNull();
      expect(listed).toHaveBeenCalledOnce();
      expect(await read(10_000)).not.toBeNull();
    }, 20_000);
  });
});

/** `checkIntegrity` over `<dir>/venue.db`. */
function integrityOf(dir: string): Promise<boolean> {
  return checkIntegrity(join(dir, "venue.db"));
}

describe("checkIntegrity", () => {
  it("passes a healthy venue file without preparing SQLite statements on the main thread", async () => {
    const dir = await fresh("waitron-integrity-");
    await copyFile(fixtureDb, join(dir, "venue.db"));
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    try {
      expect(await integrityOf(dir)).toBe(true);
      expect(prepare).not.toHaveBeenCalled();
    } finally {
      prepare.mockRestore();
    }
  });

  it("fails a download that is not a database as a damaged copy, without a raw error", async () => {
    const problems: unknown[] = [];
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await writeFile(args.outPath, Buffer.alloc(8192, 0x5a));
      },
      log: (_level, event, fields) => {
        if (event === "restore.stream_integrity_failed") problems.push(fields);
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_integrity_failed",
    });
    expect(problems).toEqual([{}]);
    await expectStateUntouched(deps.stateDir);
  });

  it("fails a copy whose rows name a missing parent, with the real check left in place", async () => {
    const problems: unknown[] = [];
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const db = new DatabaseSync(args.outPath);
        try {
          db.exec(
            "pragma foreign_keys = off; update settings set updated_by='missing' where module='venue'",
          );
        } finally {
          db.close();
        }
      },
      log: (_level, event, fields) => {
        if (event === "restore.stream_integrity_failed") problems.push(fields);
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_integrity_failed",
    });
    expect(problems).toEqual([{}]);
    await expectStateUntouched(deps.stateDir);
  });

  it("fails a copy that passes the check but will not open as a damaged copy", async () => {
    const deps = await prepareDeps(await bucket(), {
      checkIntegrity: async () => true,
      restoreGeneration: async (args) => {
        await writeFile(args.outPath, Buffer.alloc(8192, 0x5a));
      },
    });
    await expect(prepareStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_integrity_failed",
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("reports a copy it cannot read, without throwing", async () => {
    const dir = await fresh("waitron-integrity-");
    expect(await integrityOf(dir)).toBe(false);
  });

  it("reports what SQLite's check finds in a database that opens but is damaged", async () => {
    const dir = await fresh("waitron-integrity-");
    const file = join(dir, "venue.db");
    await copyFile(fixtureDb, file);
    const db = new DatabaseSync(file);
    let root: number;
    let pageSize: number;
    try {
      db.exec("create table damaged (a text); create index damaged_a on damaged (a)");
      for (let i = 0; i < 20; i++) db.prepare("insert into damaged values (?)").run(`row${i}`);
      root = Number(
        (
          db.prepare("select rootpage from sqlite_master where name = 'damaged_a'").get() as {
            rootpage: number;
          }
        ).rootpage,
      );
      pageSize = Number((db.prepare("pragma page_size").get() as { page_size: number }).page_size);
    } finally {
      db.close();
    }
    // The index's one page is overwritten past its header: the file still opens, and only a full
    // check reads that page.
    const bytes = await readFile(file);
    bytes.fill(0x5a, (root - 1) * pageSize + 8, root * pageSize);
    await writeFile(file, bytes);
    expect(await integrityOf(dir)).toBe(false);
  });
});

describe("restoreFromStream (the command line's whole path)", () => {
  it("restores real SQLite rows and secrets with database-wide reads forbidden", async () => {
    const venueDir = await fresh("waitron-stream-venue-");
    const deps = await prepareDeps(await bucket());
    bulkReadGuard.stateDir = deps.stateDir;
    await restoreFromStream({
      ...deps,
      venueDir,
      stagingDir: join(deps.stateDir, "scratch/restore"),
      environment: "preproduction",
      modules: [],
      confirmVenue: (venue) => venue.taxId === VENUE.taxId,
    });
    const placed = await openVenueDatabase(venueDir);
    try {
      expect(await placed.venue.select({ taxId: taxpayer.taxId }).from(taxpayer)).toEqual([
        { taxId: "89890001K" },
      ]);
    } finally {
      await placed.close();
    }
    expect(await readFile(join(deps.stateDir, "secrets.env"), "utf8")).toBe(
      "WAITRON_CREDENTIALS_KEY=deadbeef\n",
    );
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toContain(T.nodeId);
    expect(
      JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8")),
    ).toEqual({ version: 1, phase: "first-start", firstStart: { source: "stream" } });
    expect(
      (await readdir(deps.stateDir)).filter(
        (name) => name.startsWith("stream-restore") || name.startsWith("archive-validate"),
      ),
    ).toEqual([]);
  });

  it("the bucket CLI restores through real placement without database-wide reads", async () => {
    const deps = await masterKeyDeps(await numberedBucket());
    bulkReadGuard.stateDir = deps.stateDir;
    const out: string[] = [];
    expect(
      await runRestore({
        argv: [
          ...bucketRestoreArgs(deps.bucket),
          "--confirm-venue",
          VENUE.taxId,
          "--confirm-old-box-gone",
        ],
        env: {
          ...bucketRestoreEnv(deps.bucket, MASTER_KEY),
          WAITRON_ENV: "preproduction",
          WAITRON_STATE_DIR: deps.stateDir,
        },
        out: (line) => out.push(line),
        openStore: deps.openStore,
        restoreStream: (args) =>
          restoreFromStream({
            ...args,
            migrationsRoot: null,
            restoreGeneration: copyFixture,
          }),
      }),
    ).toBe(0);
    expect(out).toContain("restored from the bucket");
    const placed = await openVenueDatabase(join(deps.stateDir, "venue"));
    try {
      expect(await placed.venue.select({ taxId: taxpayer.taxId }).from(taxpayer)).toEqual([
        { taxId: "89890001K" },
      ]);
    } finally {
      await placed.close();
    }
    expect(
      JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8")),
    ).toEqual({ version: 1, phase: "first-start", firstStart: { source: "stream" } });
    expect(
      (await readdir(deps.stateDir)).filter(
        (name) => name.startsWith("stream-restore") || name.startsWith("archive-validate"),
      ),
    ).toEqual([]);
  });

  it("a failed integrity check leaves the box's own database and identity exactly as they were", async () => {
    const venueDir = await fresh("waitron-stream-venue-");
    await writeFile(join(venueDir, "venue.db"), "the box's own database");
    const deps = await prepareDeps(await bucket(), { checkIntegrity: async () => false });
    await writeFile(join(deps.stateDir, "trading.env"), "WAITRON_NODE_ID=someone-else\n");
    await expect(
      restoreFromStream({
        ...deps,
        venueDir,
        stagingDir: join(deps.stateDir, "scratch/restore"),
        environment: "preproduction",
        modules: [],
        confirmVenue: () => true,
      }),
    ).rejects.toMatchObject({ code: "restore.stream_integrity_failed" });
    expect(await readFile(join(venueDir, "venue.db"), "utf8")).toBe("the box's own database");
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toBe(
      "WAITRON_NODE_ID=someone-else\n",
    );
    expect(await readdir(deps.stateDir)).toEqual(["scratch", "trading.env"]);
    expect(await readdir(join(deps.stateDir, "scratch"))).toEqual([]);
  });

  it("places the restored database, writes the identity and leaves the first-start marker naming the stream", async () => {
    const venueDir = await fresh("waitron-stream-venue-");
    const deps = await prepareDeps(await bucket());
    await restoreFromStream({
      ...deps,
      venueDir,
      stagingDir: join(deps.stateDir, "scratch/restore"),
      environment: "preproduction",
      modules: [],
      migrate: vi.fn(async () => {}),
      openDb: async () => ({ db: suite.db, node: suite.node, close: async () => {} }),
      confirmVenue: () => true,
    });
    const placed = await openVenueDatabase(venueDir);
    try {
      const rows = await placed.venue.execute<{ taxId: string }>(
        sql`select tax_id as "taxId" from taxpayer`,
      );
      expect(rows.rows).toEqual([{ taxId: VENUE.taxId }]);
    } finally {
      await placed.close();
    }
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toContain(T.nodeId);
    expect(
      JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8")),
    ).toEqual({ version: 1, phase: "first-start", firstStart: { source: "stream" } });
    expect(
      (await readdir(deps.stateDir)).filter((name) => name.startsWith("stream-restore")),
    ).toEqual([]);
  });

  it("command-line recovery opens the saved node before placement", async () => {
    const deps = await prepareDeps(await bucket());
    const stop = new Error("stop after inspecting the copy");
    await expect(
      restoreFromStream({
        ...deps,
        venueDir: await fresh("waitron-stream-venue-"),
        stagingDir: join(deps.stateDir, "scratch/restore"),
        environment: "preproduction",
        modules: [],
        confirmVenue: () => true,
        prepareModuleOperations: async (copy) => {
          expect(await readFile(join(dirname(copy.databasePath), "node.db"))).toEqual(
            Buffer.from(ENTRIES.find((entry) => entry.name === "node.dump")!.bytes),
          );
          throw stop;
        },
      }),
    ).rejects.toBe(stop);
  });

  it("a bucket rebuild restores node.db from the sealed state", async () => {
    const venueDir = await fresh("waitron-stream-venue-");
    const deps = await prepareDeps(await bucket());
    await restoreFromStream({
      ...deps,
      venueDir,
      stagingDir: join(deps.stateDir, "scratch/restore"),
      environment: "preproduction",
      modules: [],
      confirmVenue: () => true,
    });
    const placed = new DatabaseSync(join(venueDir, "node.db"), { readOnly: true });
    try {
      expect(placed.prepare("select node_id, mode from box").all()).toEqual([
        { node_id: T.nodeId, mode: "mirror" },
      ]);
    } finally {
      placed.close();
    }
  });

  it("a bucket rebuild whose sealed state has no node.dump refuses, replacing nothing", async () => {
    const venueDir = await fresh("waitron-stream-venue-");
    await writeFile(join(venueDir, "venue.db"), "the box's own database");
    await writeFile(join(venueDir, "node.db"), "the box's own node file");
    const withoutNode = sealNodeState(
      ENTRIES.filter((entry) => entry.name !== "node.dump"),
      SEALING_KEY,
    );
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await copyFixture(args);
        const copy = new DatabaseSync(args.outPath);
        try {
          copy
            .prepare("update node_sealed_state set sealed = ? where node_id = ?")
            .run(withoutNode, T.nodeId);
        } finally {
          copy.close();
        }
      },
    });
    await writeFile(join(deps.stateDir, "trading.env"), "WAITRON_NODE_ID=someone-else\n");
    await expect(
      restoreFromStream({
        ...deps,
        venueDir,
        stagingDir: join(deps.stateDir, "scratch/restore"),
        environment: "preproduction",
        modules: [],
        confirmVenue: () => true,
      }),
    ).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "node.dump" },
    });
    expect(await readFile(join(venueDir, "venue.db"), "utf8")).toBe("the box's own database");
    expect(await readFile(join(venueDir, "node.db"), "utf8")).toBe("the box's own node file");
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toBe(
      "WAITRON_NODE_ID=someone-else\n",
    );
  });

  it("a bucket rebuild whose sealed row was altered refuses as an unopenable copy, replacing nothing", async () => {
    const venueDir = await fresh("waitron-stream-venue-");
    await writeFile(join(venueDir, "venue.db"), "the box's own database");
    await writeFile(join(venueDir, "node.db"), "the box's own node file");
    const altered = Buffer.from(sealNodeState(ENTRIES, SEALING_KEY));
    altered[altered.length - 1] ^= 0x01;
    const deps = await prepareDeps(await bucket(), {
      restoreGeneration: async (args) => {
        await copyFixture(args);
        const copy = new DatabaseSync(args.outPath);
        try {
          copy
            .prepare("update node_sealed_state set sealed = ? where node_id = ?")
            .run(altered, T.nodeId);
        } finally {
          copy.close();
        }
      },
    });
    await writeFile(join(deps.stateDir, "trading.env"), "WAITRON_NODE_ID=someone-else\n");
    await expect(
      restoreFromStream({
        ...deps,
        venueDir,
        stagingDir: join(deps.stateDir, "scratch/restore"),
        environment: "preproduction",
        modules: [],
        confirmVenue: () => true,
      }),
    ).rejects.toMatchObject({
      code: "backup.artifact_invalid",
      params: { reason: "sealed_packet.unopenable" },
    });
    expect(await readFile(join(venueDir, "venue.db"), "utf8")).toBe("the box's own database");
    expect(await readFile(join(venueDir, "node.db"), "utf8")).toBe("the box's own node file");
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toBe(
      "WAITRON_NODE_ID=someone-else\n",
    );
  });

  // #642: the operator sees whose copy this is before anything changes.
  it.each(["production", "preproduction"])("shows whose %s copy it is", async (stamp) => {
    const venueDir = await fresh("waitron-stream-venue-");
    await writeFile(join(venueDir, "venue.db"), "the box's own database");
    const restoreGeneration = async (args: RestoreGenerationArgs) => {
      await copyFixture(args);
      const copy = new DatabaseSync(args.outPath);
      copy
        .prepare("insert into deployment (id, environment, stamped_at) values (1, ?, 0)")
        .run(stamp);
      copy.close();
    };
    const deps = await prepareDeps(await bucket(), { restoreGeneration });
    const seen: unknown[] = [];
    await expect(
      restoreFromStream({
        ...deps,
        venueDir,
        stagingDir: join(deps.stateDir, "scratch/restore"),
        environment: "preproduction",
        modules: [],
        confirmVenue: (...shown) => {
          seen.push(shown);
          return false;
        },
      }),
    ).rejects.toMatchObject({ code: "restore.stream_venue_unconfirmed", params: VENUE });
    expect(seen).toEqual([[VENUE, stamp]]);
    expect(await readFile(join(venueDir, "venue.db"), "utf8")).toBe("the box's own database");
    await expectStateUntouched(deps.stateDir);
  });
});

describe("stageStreamRestore (the setup wizard's path)", () => {
  const STAGED = [
    "flows/restore/admin-verifiers",
    "flows/restore/entries",
    "flows/restore/record.json",
    "flows/restore/venue.db",
  ];

  async function stageDeps(
    overrides: Partial<PrepareStreamDeps> & { venueConfirmed?: string | null } = {},
  ) {
    const deps = await prepareDeps(await bucket(), overrides);
    return {
      ...deps,
      stagingDir: join(deps.stateDir, "scratch/restore"),
      modules: [],
      environment: "preproduction" as const,
      venueConfirmed: VENUE.taxId,
      ...overrides,
    };
  }

  const leftovers = async (stateDir: string) => {
    const names = (await readdir(stateDir)).filter((name) => name.startsWith("stream-restore"));
    try {
      const attachments = (await readdir(join(stateDir, "flows/restore"))).filter(
        (name) => name !== "record.json",
      );
      const record = JSON.parse(
        await readFile(join(stateDir, "flows/restore/record.json"), "utf8"),
      );
      return [
        ...names,
        ...attachments.map((name) => `flows/restore/${name}`),
        ...(record.phase === "first-start" ? [] : ["flows/restore/record.json"]),
      ];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return names;
    }
  };

  it.each(["bucket folder", "backup run", "signing key"] as const)(
    "refuses a different %s after the owner reviewed the same venue",
    async (changedFact) => {
      const store = await numberedBucket();
      const deps = await masterKeyDeps(store);
      const preview = await prepareStreamRestore(deps);
      await preview.discard();
      let replacement = store;
      if (changedFact === "backup run") {
        replacement = await bucket({
          pointer: { generation: `gen-0-${T.nodeId}-20260923T090001Z` },
        });
      }
      if (changedFact === "signing key") {
        const nextSigner = generateNodeKeyPair();
        replacement = await bucket({
          pointer: { recovery: { ...POINTER.recovery, signerPublicKey: nextSigner.publicKey } },
          signWith: nextSigner.privateKey,
        });
      }
      const changed = {
        ...deps,
        bucket:
          changedFact === "bucket folder" ? { ...deps.bucket, prefix: "replacement" } : deps.bucket,
        openStore: () => replacement,
        selectedSourceId: preview.sourceId,
        stagingDir: join(deps.stateDir, "scratch/restore"),
        modules: [],
        environment: "preproduction" as const,
        venueConfirmed: VENUE.taxId,
      };
      await expect(stageStreamRestore(changed)).rejects.toMatchObject({
        code: "restore.copy_changed",
      });
      expect(await leftovers(deps.stateDir)).toEqual([]);
    },
  );

  it("refuses an emergency restore when the other box answers after the download", async () => {
    let downloaded = false;
    const deps = await stageDeps({
      restoreGeneration: async (args) => {
        await copyFixture(args);
        downloaded = true;
      },
    });
    await expect(
      stageStreamRestore({ ...deps, emergencyRestore: async () => !downloaded }),
    ).rejects.toMatchObject({ code: "setup.not_ready" });
    expect(await leftovers(deps.stateDir)).toEqual([]);
  });

  it.each([false, true])(
    "saves the selected stream database's administrator verifier only for discardable restores (emergency restore %s)",
    async (emergencyRestore) => {
      const deps = await stageDeps({
        restoreGeneration: async (args) => {
          await copyFixture(args);
          const selected = new DatabaseSync(args.outPath);
          try {
            selected
              .prepare(
                "update persons set password_hash = ? where id in (select person_roles.person_id from person_roles join roles on roles.id = person_roles.role_id where roles.built_in_key = 'admin') and status = 'active'",
              )
              .run("stream-password-hash");
          } finally {
            selected.close();
          }
        },
      });
      await stageStreamRestore({
        ...deps,
        ...(emergencyRestore && { emergencyRestore: async () => true }),
      });
      expect(await restoreDiscardPending(deps.stateDir)).toBe(true);
      expect((await readRestoreFlow(deps.stateDir))?.request?.emergencyRestore).toBe(
        emergencyRestore || undefined,
      );
      if (emergencyRestore) {
        expect(await restoreAdminVerifiers(deps.stateDir)).toBeNull();
        return;
      }
      expect(
        JSON.parse(await readFile(join(deps.stateDir, "flows/restore/admin-verifiers"), "utf8")),
      ).toEqual(["stream-password-hash"]);
    },
  );

  it.each(["preproduction", "production"] as const)(
    "a copy's-own request saves the copy's environment, for a %s bucket copy",
    async (environment) => {
      const sealed = sealNodeState(
        ENTRIES.map((entry) =>
          entry.name === "manifest.json"
            ? { ...entry, bytes: Buffer.from(JSON.stringify({ ...MANIFEST, environment })) }
            : entry,
        ),
        SEALING_KEY,
      );
      const deps = await stageDeps({
        restoreGeneration: async (args) => {
          await copyFixture(args);
          const copy = new DatabaseSync(args.outPath);
          try {
            copy
              .prepare("update node_sealed_state set sealed = ? where node_id = ?")
              .run(sealed, T.nodeId);
          } finally {
            copy.close();
          }
        },
      });
      await stageStreamRestore({ ...deps, environment: "copy" });
      expect(
        JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8"))
          .request,
      ).toHaveProperty("environment", environment);
    },
  );

  it("stages SQLite without reading it into memory once the installed disk accepts the key", async () => {
    const deps = await stageDeps();
    await expect(
      stageStreamRestore({
        ...deps,
        enrolRestoreDiskKey: () =>
          Promise.reject(new AppError("box_host.failed", { reason: "host_failed" })),
      }),
    ).rejects.toMatchObject({ code: "box_host.failed" });
    expect(await leftovers(deps.stateDir)).toEqual([]);
    bulkReadGuard.stateDir = deps.stateDir;
    await stageStreamRestore(deps);
    const staged = new DatabaseSync(join(deps.stateDir, "flows/restore/venue.db"));
    try {
      expect(staged.prepare("select tax_id from taxpayer").all()).toEqual([
        { tax_id: "89890001K" },
      ]);
    } finally {
      staged.close();
    }
    expect((await leftovers(deps.stateDir)).sort()).toEqual(STAGED);
    expect(
      JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8")).request,
    ).toEqual({
      version: 1,
      environment: "preproduction",
      kind: "stream",
    });
  });

  it("refuses before staging with room for just one live copy and rechecks before copying at restart", async () => {
    const deps = await stageDeps();
    const venueDir = await fresh("waitron-space-");
    const bytes = (await stat(fixtureDb)).size;
    const node = ENTRIES.find((entry) => entry.name === "node.dump")!.bytes.byteLength;
    const floor = 256 * 1024 * 1024;
    let bavail = floor + bytes + node;
    const statfs = async () => ({ bavail, frsize: 1 });
    const stage = () => stageStreamRestore({ ...deps, venueDir, statfs });
    const refusal = { code: "restore.archive_resource_limit" };
    await expect(stage()).rejects.toMatchObject(refusal);
    expect(await leftovers(deps.stateDir)).toEqual([]);
    bavail = floor + 2 * (bytes + node) - 1;
    await expect(stage()).rejects.toMatchObject(refusal);
    bavail++;
    await stage();
    const run = () =>
      runStagedRestore({
        stateDir: deps.stateDir,
        venueDir,
        migrationsRoot: null,
        log: () => {},
        statfs,
      });
    await writeFile(join(deps.stateDir, "flows/restore/placement.db"), "left from a failed copy");
    bavail = floor + bytes - 1;
    await expect(run()).rejects.toMatchObject(refusal);
    await expect(stat(join(deps.stateDir, "flows/restore/placement.db"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    bavail = floor + 2 * (bytes + node);
    expect(await run()).toBe(true);
  });

  it("runs the staged real SQLite through default placement with database-wide reads forbidden", async () => {
    const deps = await stageDeps();
    await stageStreamRestore(deps);
    bulkReadGuard.stateDir = deps.stateDir;
    const venueDir = await fresh("waitron-staged-venue-");
    expect(
      await runStagedRestore({
        stateDir: deps.stateDir,
        venueDir,
        migrationsRoot: null,
        log: () => {},
      }),
    ).toBe(true);
    const placed = await openVenueDatabase(venueDir);
    try {
      expect(await placed.venue.select({ taxId: taxpayer.taxId }).from(taxpayer)).toEqual([
        { taxId: "89890001K" },
      ]);
    } finally {
      await placed.close();
    }
    expect(await readFile(join(deps.stateDir, "secrets.env"), "utf8")).toBe(
      "WAITRON_CREDENTIALS_KEY=deadbeef\n",
    );
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toContain(T.nodeId);
    expect(
      JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8")),
    ).toEqual({ version: 1, phase: "first-start", firstStart: { source: "stream" } });
    expect(await leftovers(deps.stateDir)).toEqual(["flows/restore/admin-verifiers"]);
  });

  it.each([false, true])("retries a locked restore (emergency %s)", async (emergency) => {
    const deps = await stageDeps();
    await stageStreamRestore({ ...deps, ...(emergency && { emergencyRestore: async () => true }) });
    const source = join(deps.stateDir, "flows/restore/venue.db");
    const original = await stat(source);
    const venueDir = await fresh("waitron-busy-staged-venue-");
    await writeFile(join(venueDir, "venue.db"), "previous database");
    await suite.node.archiveTo(join(venueDir, "node.db"));
    await writeFile(join(deps.stateDir, "trading.env"), "previous identity");
    bulkReadGuard.stateDir = deps.stateDir;
    const lock = new DatabaseSync(join(venueDir, "venue.lock"));
    try {
      lock.exec("begin immediate");
      await expect(
        runStagedRestore({
          stateDir: deps.stateDir,
          venueDir,
          migrationsRoot: null,
          log: () => {},
        }),
      ).rejects.toMatchObject({ code: "provisioning.database_in_use" });
      expect((await stat(source)).ino).toBe(original.ino);
      expect((await stat(source)).size).toBe(original.size);
      expect((await leftovers(deps.stateDir)).sort()).toEqual(STAGED);
      expect(await readFile(join(venueDir, "venue.db"), "utf8")).toBe("previous database");
      expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toBe("previous identity");
    } finally {
      lock.close();
    }
    expect(
      await runStagedRestore({
        stateDir: deps.stateDir,
        venueDir,
        migrationsRoot: null,
        log: () => {},
      }),
    ).toBe(true);
    const placed = await openVenueDatabase(venueDir);
    try {
      expect(await placed.venue.select({ taxId: taxpayer.taxId }).from(taxpayer)).toEqual([
        { taxId: "89890001K" },
      ]);
    } finally {
      await placed.close();
    }
    expect(await leftovers(deps.stateDir)).toEqual(["flows/restore/admin-verifiers"]);
    expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toContain(T.nodeId);
  });

  it("stages the copy the owner confirmed by its tax id, and removes the download's folder", async () => {
    const deps = await stageDeps();
    await stageStreamRestore(deps);
    expect(
      JSON.parse(await readFile(join(deps.stateDir, "flows/restore/record.json"), "utf8")).request,
    ).toEqual({ version: 1, environment: "preproduction", kind: "stream" });
    expect((await leftovers(deps.stateDir)).sort()).toEqual(STAGED);
  });

  it("does not stage a stream without the replacement confirmation", async () => {
    const deps = await stageDeps();
    await writeRelinquishmentMark(deps.stateDir, T.nodeId);
    await expect(
      stageStreamRestore({ ...deps, venueDir: join(deps.stateDir, "venue") }),
    ).rejects.toMatchObject({ code: "restore.successor_unconfirmed" });
    expect(await leftovers(deps.stateDir)).toEqual([]);
  });

  it("shows whose copy it is and stages nothing until the owner names its tax id", async () => {
    const deps = await stageDeps({ venueConfirmed: null });
    await expect(stageStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_venue_unconfirmed",
      params: VENUE,
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a confirmation naming another tax id, staging nothing", async () => {
    const deps = await stageDeps({ venueConfirmed: "B00000000" });
    await expect(stageStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_venue_unconfirmed",
      params: VENUE,
    });
    await expectStateUntouched(deps.stateDir);
  });

  it.each([
    ["no venue document", "delete from settings where module = 'venue'"],
    ["no settings table", "drop table settings"],
    ["another venue document version", "update settings set version = 2 where module = 'venue'"],
  ])("refuses a copy with %s as an unknown identity", async (_name, change) => {
    const deps = await stageDeps({
      venueConfirmed: "",
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const copy = new DatabaseSync(args.outPath);
        try {
          copy.exec(change);
        } finally {
          copy.close();
        }
      },
    });
    await expect(stageStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.identity_unknown",
      params: { nodeId: T.nodeId },
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a copy with no taxpayer as an unknown identity, staging nothing", async () => {
    const deps = await stageDeps({
      venueConfirmed: "",
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const copy = new DatabaseSync(args.outPath);
        try {
          copy.exec("delete from taxpayer");
        } finally {
          copy.close();
        }
      },
    });
    await expect(stageStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.identity_unknown",
      params: { nodeId: T.nodeId },
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a copy whose taxpayer has no tax id as unconfirmed, staging nothing", async () => {
    const deps = await stageDeps({
      venueConfirmed: "",
      restoreGeneration: async (args) => {
        await copyFile(fixtureDb, args.outPath);
        const copy = new DatabaseSync(args.outPath);
        try {
          copy.exec("update taxpayer set tax_id = ''");
        } finally {
          copy.close();
        }
      },
    });
    await expect(stageStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.stream_venue_unconfirmed",
      params: { ...VENUE, taxId: "" },
    });
    await expectStateUntouched(deps.stateDir);
  });

  it("refuses a copy made under another environment before staging anything", async () => {
    const deps = { ...(await stageDeps()), environment: "production" as const };
    await expect(stageStreamRestore(deps)).rejects.toMatchObject({
      code: "restore.environment_mismatch",
    });
    expect(await leftovers(deps.stateDir)).toEqual([]);
  });
});

it("the default restored-copy check honors an already closed request", async () => {
  const controller = new AbortController();
  const reason = new Error("request closed");
  controller.abort(reason);
  await expect(checkIntegrity(fixtureDb, { signal: controller.signal })).rejects.toBe(reason);
});
