import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import { readDeploymentEnvironment, tableExists, type DeploymentEnvironment } from "@waitron/db";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import { backupKey, loadKeyRing, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { readCloudVenueId, readVenue, taxpayer, type Transaction } from "@waitron/db";
import { DatabaseSync } from "node:sqlite";
import { assertCopyNotAhead } from "./spare-copy.js";
import { AppError, decodeMasterKeyCode, hasCode, isAppError } from "@waitron/shared";
import { connectionPair, drizzleNodeSqlite, SCRATCH_DIR, VENUE_FILE } from "@waitron/store";
import {
  PROBE_PREFIX,
  bucketClockOffset,
  createS3FolderStore,
  createS3ObjectStore,
  newestUpload,
  normalisePrefix,
  parseGenerationName,
  readBucketConfig,
  readPointer,
  restoreGeneration,
  verifyPointer,
  type BucketConfig,
  type ObjectStore,
  type S3ObjectStore,
  type StoreCall,
} from "@waitron/stream";
import type { ArchiveEntry } from "./backup-archive.js";
import { BACKUP_KEY_PREFIX, parseBackupArchiveKey } from "./backup-keys.js";
import { withinBucketReadLimit } from "./bounded-store.js";
import { freeBytes } from "./free-bytes.js";
import { backupKeyEnv } from "./backup-env-writer.js";
import { loadBackupKey } from "./backup-config.js";
import { formatEnvFile, parseEnvFile } from "./env-file.js";
import { checkCopyIntegrity } from "./handover-integrity.js";
import type { Logger } from "./logger.js";
import {
  openStagedCopy,
  validateDatabaseEntries,
  validateDatabaseEntriesWithoutStagingNode,
  writeValidated,
  type PlacementDeps,
  type RestoreOperationRunner,
  type ValidatedArtifact,
} from "./restore.js";
import { readSealedStateRow, unsealNodeState } from "./sealed-state.js";
import { STREAM_RESTORE_PREFIX } from "./restore-staging-dirs.js";
import { readStreamSettings } from "./stream-host.js";
import { deriveStreamKey } from "./stream-key.js";
import "./errors.js";

/** A change newer than this, on the bucket's clock, means the old box may still be selling. */
export const LIVE_WINDOW_MS = 10 * 60_000;

/** What the operator must recognise before a restored copy is placed. */
export interface RestoredVenue {
  legalName: string;
  taxId: string;
  venueName: string;
}

/** A copy that names no tax id can never be confirmed, whatever the operator typed. */
export function confirmsVenue(venue: RestoredVenue, confirmedTaxId: string | null | undefined) {
  return venue.taxId !== "" && confirmedTaxId === venue.taxId;
}

/** A fresh folder keeps concurrent preparations from removing each other's copy. */
const SCRATCH = STREAM_RESTORE_PREFIX;

type RecoveryStore = ObjectStore & Partial<Pick<S3ObjectStore, "listFolders">>;

type BucketRecoveryInput = {
  bucket: BucketConfig;
  masterKey: string;
  cloud?: {
    streamId: string;
    sourceNodeId: string;
    pointerSignerPublicKey: string;
    sourceDigest: string;
    recoverableAt: string;
    issuedAt: number;
  };
};

export type PrepareStreamDeps = BucketRecoveryInput & {
  stateDir: string;
  migrationsRoot: string | null;
  litestreamBin: string;
  /** The operator confirmed the old box is gone; skips only the liveness refusal. */
  oldBoxGone: boolean;
  now: () => Date;
  log: Logger;
  openStore?: (bucket: BucketConfig) => RecoveryStore;
  restoreGeneration?: typeof restoreGeneration;
  signal?: AbortSignal;
  checkIntegrity?: (databasePath: string, options: { signal?: AbortSignal }) => Promise<boolean>;
};

export interface PreparedStream {
  /** The restored `venue.db`, inside the scratch folder. */
  databasePath: string;
  /** The unlocked row's entries: an archive's entries without `db.dump`. */
  entries: ArchiveEntry[];
  nodeId: string;
  generation: string;
  sourceId: string;
  venue: RestoredVenue;
  /** Null when the copy does not say. */
  environment: DeploymentEnvironment | null;
  /** The generation's newest object, on the location's own clock; null when it holds none, or when
   * `oldBoxGone` skipped the live check and the `readLastWrite` listing failed; undefined when
   * `oldBoxGone` skipped the live check and `readLastWrite` was not asked. */
  lastWrittenAt?: Date | null;
  /** Removes this preparation's scratch folder. */
  discard(): Promise<void>;
}

/**
 * Whether the copy at `databasePath` passes SQLite's integrity and foreign-key checks, run on a
 * thread of its own so the main thread's timers, and with them the venue watchdog, keep turning.
 * A copy whose rows name a missing parent is refused like any other damage.
 */
export function checkIntegrity(
  databasePath: string,
  options: { signal?: AbortSignal } = {},
): Promise<boolean> {
  return checkCopyIntegrity(databasePath, options);
}

function integrityFailed(log: Logger, reason?: "timeout"): never {
  log("warn", "restore.stream_integrity_failed", reason === undefined ? {} : { reason });
  throw new AppError("restore.stream_integrity_failed", {});
}

/**
 * The bucket's clock minus this box's, in milliseconds, from the `LastModified` of a probe object
 * written and listed back; null when that cannot be done, but a cancelled call rejects. A probe
 * whose delete is refused is left in the bucket.
 */
export async function measureBucketSkew(
  store: ObjectStore,
  now: () => Date,
  call: StoreCall = {},
): Promise<number | null> {
  const key = `${PROBE_PREFIX}clock-${randomUUID()}`;
  try {
    const started = now().getTime();
    await store.put(key, new Uint8Array([1]), { ifNoneMatch: "*" }, call);
    return await bucketClockOffset(store, key, started, now().getTime(), call);
  } catch {
    call.signal?.throwIfAborted();
    return null;
  } finally {
    await store.delete(key).catch(() => {});
  }
}

/**
 * Refuses a generation whose newest object is younger than {@link LIVE_WINDOW_MS} on the bucket's
 * clock, unless the operator confirmed the old box is gone. This box's clock is corrected by the
 * measured difference first; when that cannot be measured, the operator must confirm. Answers the
 * newest object's time, null when the generation holds none, or undefined when `oldBoxGone`
 * skipped the read.
 */
export async function refuseIfSourceLive(args: {
  store: ObjectStore;
  streamId: string;
  generation: string;
  now: () => Date;
  oldBoxGone: boolean;
  signal?: AbortSignal;
}): Promise<Date | null | undefined> {
  if (args.oldBoxGone) return undefined;
  const call = { signal: args.signal };
  // Compaction and the weekly full copy can write to higher levels independently.
  const newest = await newestUpload(args.store, args.generation, {}, call);
  if (newest === null) return null;
  const skewMs = await measureBucketSkew(args.store, args.now, call);
  if (skewMs === null)
    throw new AppError("restore.stream_source_unchecked", {
      reason: "clock",
      lastChangeAt: newest.toISOString(),
    });
  if (args.now().getTime() + skewMs - newest.getTime() < LIVE_WINDOW_MS) {
    throw new AppError("restore.stream_source_live", { lastChangeAt: newest.toISOString() });
  }
  return newest;
}

/** Runs `ask` against an archive's location; a cancel by `signal` and the live check's own refusals
 * pass through, and any other failure means the location could not be checked. */
async function askArchiveLocation<T>(
  signal: AbortSignal | undefined,
  ask: () => Promise<T>,
): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    signal?.throwIfAborted();
    if (
      isAppError(error) &&
      (hasCode(error, "restore.stream_source_live") ||
        hasCode(error, "restore.stream_source_unchecked"))
    ) {
      throw error;
    }
    throw new AppError("restore.stream_source_unchecked", { reason: "bucket" });
  }
}

/**
 * The location an archive's database names, opened with the archive's own vault key, and the
 * generation its pointer names; null when the archive carries no secrets or no bucket settings, or
 * the location holds no pointer.
 */
async function openArchiveLocation(args: {
  validated: ValidatedArtifact;
  openStore?: (bucket: BucketConfig) => ObjectStore;
  signal?: AbortSignal;
}): Promise<{
  store: ObjectStore;
  streamId: string;
  generation: string;
  bucket: BucketConfig;
} | null> {
  const secrets = args.validated.secretEntries.find(
    (entry) => entry.name === "secrets/secrets.env",
  );
  if (secrets === undefined) return null;
  const copy = await openStagedCopy(dirname(args.validated.databasePath));
  let settings;
  try {
    const ring = loadKeyRing(parseEnvFile(Buffer.from(secrets.bytes).toString("utf8")));
    settings = await readStreamSettings(copy.venue, ring);
  } catch (error) {
    if (isAppError(error) && hasCode(error, "credentials.unusable")) {
      throw new AppError("restore.stream_source_unchecked", { reason: "bucket" });
    }
    throw error;
  } finally {
    await copy.close();
  }
  if (settings === null) return null;
  const { bucket, streamId } = settings;
  return askArchiveLocation(args.signal, async () => {
    const store = (args.openStore ?? createS3ObjectStore)(bucket);
    const read = await readPointer(store, streamId, { signal: args.signal });
    if (read === null) return null;
    return { store, streamId, generation: read.pointer.body.generation, bucket };
  });
}

/**
 * When the location an archive names was last written, on the location's own clock, and that
 * location's settings, secret key included. Only reads the location. Null when the archive names
 * none, when nothing was written, and on any failure.
 */
export async function archiveLocationLastWrite(args: {
  validated: ValidatedArtifact;
  openStore?: (bucket: BucketConfig) => ObjectStore;
  timeoutMs?: number;
}): Promise<{ writtenAt: Date; bucket: BucketConfig } | null> {
  try {
    return await withinBucketReadLimit(async (signal) => {
      const location = await openArchiveLocation({ ...args, signal });
      if (location === null) return null;
      const writtenAt = await newestUpload(location.store, location.generation, {}, { signal });
      return writtenAt === null ? null : { writtenAt, bucket: location.bucket };
    }, args.timeoutMs);
  } catch {
    return null;
  }
}

/**
 * An archive whose database holds bucket settings may be a copy of a box still streaming, and
 * selling: its bucket's live generation gets the same check as a bucket rebuild. The settings are
 * read from `validated.databasePath`, with the archive's own vault key.
 */
export async function refuseIfArchiveSourceLive(args: {
  validated: ValidatedArtifact;
  stateDir: string;
  oldBoxGone: boolean;
  now: () => Date;
  openStore?: (bucket: BucketConfig) => ObjectStore;
  signal?: AbortSignal;
}): Promise<void> {
  if (args.oldBoxGone) return;
  const location = await openArchiveLocation(args);
  if (location === null) return;
  await askArchiveLocation(args.signal, () =>
    refuseIfSourceLive({
      store: location.store,
      streamId: location.streamId,
      generation: location.generation,
      now: args.now,
      oldBoxGone: false,
      signal: args.signal,
    }),
  );
}

async function scratchFolder(stateDir: string, prefix: string): Promise<string> {
  const parent = join(stateDir, SCRATCH_DIR);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  return mkdtemp(join(parent, prefix));
}

async function readRestoredVenue(db: Transaction, nodeId: string): Promise<RestoredVenue> {
  const [taxpayerRow] = await db
    .select({ legalName: taxpayer.legalName, taxId: taxpayer.taxId })
    .from(taxpayer)
    .where(eq(taxpayer.id, 1));
  if (taxpayerRow === undefined) throw new AppError("restore.identity_unknown", { nodeId });
  let venue;
  try {
    if (!(await tableExists(db, "settings")))
      throw new AppError("restore.identity_unknown", { nodeId });
    venue = await readVenue(db);
  } catch (error) {
    if (
      isAppError(error) &&
      (hasCode(error, "venue.not_found") ||
        hasCode(error, "provisioning.second_venue") ||
        hasCode(error, "settings.invalid"))
    ) {
      throw new AppError("restore.identity_unknown", { nodeId });
    }
    throw error;
  }
  return {
    legalName: taxpayerRow.legalName,
    taxId: taxpayerRow.taxId,
    venueName: venue.name,
  };
}

/** From the restored copy alone: refuse a damaged file, then a schema ahead of this
 * software, then read the node's locked row and whose copy it is. */
async function readRestoredCopy(args: {
  cloudStreamId?: string;
  directory: string;
  nodeId: string;
  migrationsRoot: string | null;
  signal?: AbortSignal;
  checkIntegrity: (databasePath: string, options: { signal?: AbortSignal }) => Promise<boolean>;
  log: Logger;
}): Promise<{ sealed: Uint8Array } & Pick<PreparedStream, "venue" | "environment">> {
  const { nodeId } = args;
  try {
    if (!(await args.checkIntegrity(join(args.directory, VENUE_FILE), { signal: args.signal })))
      integrityFailed(args.log);
  } catch (error) {
    args.signal?.throwIfAborted();
    if (
      isAppError(error) &&
      hasCode(error, "handover.copy_check_failed") &&
      error.reason === "timeout"
    )
      integrityFailed(args.log, "timeout");
    throw error;
  }
  const connection = new DatabaseSync(join(args.directory, VENUE_FILE), {
    allowExtension: false,
    open: false,
  });
  try {
    try {
      connection.open();
      if (!args.cloudStreamId) connection.exec("pragma journal_mode = wal");
    } catch {
      integrityFailed(args.log);
    }
    const db = drizzleNodeSqlite(connectionPair(connection, connection), {
      schema: {},
    }) as unknown as Transaction;
    await assertCopyNotAhead(db, args.migrationsRoot);
    const sealed = (await tableExists(db, "node_sealed_state"))
      ? await readSealedStateRow(db, nodeId)
      : null;
    if (sealed === null) throw new AppError("restore.stream_state_missing", { nodeId });
    if (args.cloudStreamId && (await readCloudVenueId(db)) !== args.cloudStreamId)
      throw new AppError("cloud.unavailable", {});
    const venue = await readRestoredVenue(db, nodeId);
    return { sealed, venue, environment: await readDeploymentEnvironment(db) };
  } finally {
    if (connection.isOpen) connection.close();
  }
}

export const DISCOVERY_LIMIT = 24;
export const LIST_LIMIT = 2 * DISCOVERY_LIMIT + 1;

export function checkedRestoreBucket(bucket: BucketConfig): BucketConfig {
  return readBucketConfig(bucket, (field) => {
    throw new AppError("setup.request_invalid", { field });
  });
}

export function restoreFolders(listed: string[]) {
  return listed.filter(
    (folder) => `${folder}/` !== PROBE_PREFIX && parseGenerationName(folder) === null,
  );
}

async function locateBucketCopy(
  bucket: BucketConfig,
  openStore: (bucket: BucketConfig) => RecoveryStore,
  signal?: AbortSignal,
) {
  const call = { signal, requireRecovery: true };
  const store = openStore(bucket);
  const exact = await readPointer(store, undefined, call);
  if (exact !== null) return { bucket, store, pointer: exact.pointer };

  const listed = (await store.listFolders?.("", { signal, limit: LIST_LIMIT })) ?? [];
  const folders = restoreFolders(listed);
  // A truncated listing cannot establish that a copy is the only one.
  if (listed.length >= LIST_LIMIT || folders.length > DISCOVERY_LIMIT) {
    throw new AppError("restore.stream_folder_required", { folders: [] });
  }
  const copies = [];
  let childRefusal: AppError | undefined;
  for (const folder of folders) {
    try {
      const candidate = checkedRestoreBucket({
        ...bucket,
        prefix: `${normalisePrefix(bucket.prefix)}${folder}`,
      });
      const child = openStore(candidate);
      const read = await readPointer(child, undefined, call);
      if (read !== null) copies.push({ bucket: candidate, store: child, pointer: read.pointer });
    } catch (error) {
      if (signal?.aborted || !isAppError(error)) throw error;
      if (
        (hasCode(error, "setup.request_invalid") ||
          hasCode(error, "backup.stream_config_unsafe")) &&
        error.params.field === "prefix"
      )
        continue;
      if (
        !hasCode(error, "backup.stream_pointer_invalid") &&
        !(hasCode(error, "backup.stream_request_failed") && error.params.status === 403)
      )
        throw error;
      childRefusal ??= error;
    }
  }
  if (copies.length > 1) {
    throw new AppError("restore.stream_folder_required", {
      folders: copies.map((copy) => copy.bucket.prefix),
    });
  }
  if (copies[0] !== undefined) return copies[0];
  if (childRefusal !== undefined) throw childRefusal;
  throw new AppError(
    (await holdsBackupFiles(store, signal))
      ? "restore.stream_only_backup_files"
      : "restore.stream_pointer_missing",
    {},
  );
}

/** Whether scheduled backups' files lie directly in the store's folder; false if the listing fails or
 * reaches the bucket read limit. A cancelled call rejects. */
async function holdsBackupFiles(store: ObjectStore, signal?: AbortSignal): Promise<boolean> {
  const listed = await withinBucketReadLimit((limit) =>
    store.list(BACKUP_KEY_PREFIX, {
      signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
    }),
  ).catch(() => []);
  signal?.throwIfAborted();
  return listed.some(({ key }) => parseBackupArchiveKey(key) !== null);
}

async function checkCloudActivity(
  store: ObjectStore,
  generation: string,
  cloud: NonNullable<BucketRecoveryInput["cloud"]>,
  purpose: "review" | "confirmed" | "unconfirmed",
  signal?: AbortSignal,
) {
  const newest = await newestUpload(store, generation, {}, { signal });
  if (!newest || newest.toISOString() !== cloud.recoverableAt)
    throw new AppError("cloud.unavailable", {});
  // Cloud accepts a signed read up to a minute ahead of its clock. The grant cannot write a clock probe.
  if (!(cloud.issuedAt - 60_000 - newest.getTime() >= LIVE_WINDOW_MS))
    throw new AppError("restore.stream_source_live", { lastChangeAt: newest.toISOString() });
  if (purpose === "unconfirmed")
    throw new AppError("restore.stream_source_unchecked", { reason: "bucket" });
  return newest;
}

async function openBucketCopy(
  input: BucketRecoveryInput,
  openStore: (bucket: BucketConfig) => RecoveryStore,
  signal?: AbortSignal,
) {
  const bucket =
    input.cloud && input.bucket.credentials ? input.bucket : checkedRestoreBucket(input.bucket);
  const selected = await locateBucketCopy(bucket, openStore, signal);
  const { pointer } = selected;
  const recovery = pointer.body.recovery!;
  if (!verifyPointer(pointer, recovery.signerPublicKey)) {
    throw new AppError("restore.stream_pointer_unverified", { reason: "signature" });
  }
  const { cloud } = input;
  if (
    cloud &&
    (pointer.body.streamId !== cloud.streamId ||
      pointer.body.nodeId !== cloud.sourceNodeId ||
      recovery.signerPublicKey !== cloud.pointerSignerPublicKey ||
      createHash("sha256").update(pointer.signature).update(cloud.recoverableAt).digest("hex") !==
        cloud.sourceDigest)
  )
    throw new AppError("cloud.unavailable", {});
  const wrongKey = new AppError("promotion.break_glass_invalid", {
    masterKeyId: recovery.masterKeyId,
    keyNumber: recovery.keyNumber,
  });
  let masterKey: Uint8Array;
  try {
    masterKey = decodeMasterKeyCode(input.masterKey);
  } catch (error) {
    if (isAppError(error) && hasCode(error, "master_key.code_invalid")) throw wrongKey;
    throw error;
  }
  if (masterKeyId(sealingPublicKey(masterKey)).toString("hex") !== recovery.masterKeyId)
    throw wrongKey;
  const { endpoint, region, bucket: name, prefix } = selected.bucket;
  const { streamId, generation } = pointer.body;
  const source = createHash("sha256")
    .update(
      JSON.stringify([
        endpoint,
        region,
        name,
        normalisePrefix(prefix),
        recovery.signerPublicKey,
        streamId,
        generation,
      ]),
    )
    .digest("hex");
  return {
    bucket: selected.bucket,
    store: selected.store,
    body: pointer.body,
    masterKey,
    recoveryKey: backupKey(masterKey, recovery.keyNumber).toString("base64url"),
    sourceId: `stream:${source}`,
  };
}

export async function recheckCloudStream(
  deps: PrepareStreamDeps & { cloud: NonNullable<PrepareStreamDeps["cloud"]> },
) {
  const { store, body, sourceId } = await openBucketCopy(
    deps,
    deps.openStore ?? createS3FolderStore,
    deps.signal,
  );
  await checkCloudActivity(store, body.generation, deps.cloud, "review", deps.signal);
  return sourceId;
}

export function previewCloudStream(
  deps: PrepareStreamDeps & { cloud: NonNullable<PrepareStreamDeps["cloud"]> },
) {
  return rebuildStream(deps, "review");
}

export function prepareStreamRestore(deps: PrepareStreamDeps & { readLastWrite?: boolean }) {
  return rebuildStream(deps, deps.oldBoxGone ? "confirmed" : "unconfirmed");
}

async function rebuildStream(
  deps: PrepareStreamDeps & { readLastWrite?: boolean },
  purpose: "review" | "confirmed" | "unconfirmed",
): Promise<PreparedStream> {
  const { bucket, store, body, masterKey, recoveryKey, sourceId } = await openBucketCopy(
    deps,
    deps.openStore ?? createS3FolderStore,
    deps.signal,
  );
  const { streamId, generation, nodeId } = body;
  const checked = deps.cloud
    ? await checkCloudActivity(store, generation, deps.cloud, purpose, deps.signal)
    : await refuseIfSourceLive({
        store,
        streamId,
        generation,
        now: deps.now,
        oldBoxGone: deps.oldBoxGone,
        signal: deps.signal,
      });
  const lastWrite =
    checked === undefined && deps.readLastWrite === true
      ? newestUpload(store, generation, {}, { signal: deps.signal }).catch(() => null)
      : checked;

  const scratch = await scratchFolder(deps.stateDir, SCRATCH);
  const discard = () => rm(scratch, { recursive: true, force: true });
  const databasePath = join(scratch, VENUE_FILE);
  try {
    // A cancelled last-write listing answers null: a cancellation before the download is refused
    // here, and one during it by the integrity check after it.
    deps.signal?.throwIfAborted();
    try {
      await (deps.restoreGeneration ?? restoreGeneration)({
        litestreamBin: deps.litestreamBin,
        bucket,
        streamKey: deriveStreamKey(recoveryKey, streamId),
        streamId,
        generation,
        outPath: databasePath,
        configDir: join(scratch, "litestream"),
        ...(deps.cloud && {
          reviewFreeBytes: ((await freeBytes(scratch)) ?? 0) - START_FREE_SPACE_FLOOR,
        }),
      });
    } catch (error) {
      if (isAppError(error) && hasCode(error, "backup.stream_request_failed")) {
        deps.log("warn", "restore.stream_key_check_failed", {
          errorCode: error.code,
          status: error.params.status,
          failureKind: error.params.name,
        });
        throw new AppError("restore.stream_pointer_unverified", { reason: "key_or_access" });
      }
      if (
        isAppError(error) &&
        hasCode(error, "backup.stream_restore_failed") &&
        error.params.diskFull
      ) {
        throw new AppError("restore.stream_disk_full", {});
      }
      throw error;
    }
    const { sealed, ...identity } = await readRestoredCopy({
      directory: scratch,
      cloudStreamId: deps.cloud?.streamId,
      nodeId,
      migrationsRoot: deps.migrationsRoot,
      signal: deps.signal,
      checkIntegrity: deps.checkIntegrity ?? checkIntegrity,
      log: deps.log,
    });
    const entries = unsealNodeState(sealed, masterKey);
    if (deps.cloud) {
      const files = entries.filter((entry) => entry.name === "secrets/backup.env");
      const held =
        files.length === 1
          ? loadBackupKey(parseEnvFile(Buffer.from(files[0]!.bytes).toString("utf8")))
          : undefined;
      if (
        !held ||
        held.key !== recoveryKey ||
        held.keyNumber !== body.recovery!.keyNumber ||
        held.masterKeyId !== body.recovery!.masterKeyId
      )
        throw new AppError("restore.copy_changed", {});
      // Bind only the replacement's key to the reviewed bytes. Storage settings belong to the source.
      entries[entries.indexOf(files[0]!)] = {
        name: "secrets/backup.env",
        bytes: Buffer.from(formatEnvFile(backupKeyEnv({ ...held, key: recoveryKey }))),
      };
    }
    deps.log("info", "restore.stream_prepared", { generation });
    return {
      databasePath,
      entries,
      nodeId,
      generation,
      sourceId,
      ...identity,
      lastWrittenAt: await lastWrite,
      discard,
    };
  } catch (error) {
    await discard();
    throw error;
  }
}

export interface WriteStreamArgs extends PlacementDeps {
  stageNode?: boolean;
  databasePath: string;
  entries: ArchiveEntry[];
}

/** The archive restore's own validation and write, over the restored database and the unlocked
 * row's entries, with the first-start record naming the stream. */
export async function writeStreamRestore(
  args: WriteStreamArgs,
  prepareModuleOperations?: (copy: ValidatedArtifact) => Promise<RestoreOperationRunner>,
): Promise<void> {
  const { databasePath, entries, stageNode, ...deps } = args;
  const validate = stageNode ? validateDatabaseEntries : validateDatabaseEntriesWithoutStagingNode;
  const validated = await validate(entries, databasePath, deps);
  try {
    const withModuleOperations = await prepareModuleOperations?.(validated);
    await writeValidated(validated, {
      ...deps,
      ...(withModuleOperations === undefined ? {} : { withModuleOperations }),
      rebuildSource: "stream",
    });
  } finally {
    await validated.discard();
  }
}

/**
 * Prepare, show the operator whose copy it is, then write, in one process. The venue folder, the
 * box's identity and its secrets are left unchanged unless `confirmVenue` accepts the restored venue.
 */
export async function restoreFromStream(
  deps: PrepareStreamDeps &
    PlacementDeps & {
      confirmVenue: (venue: RestoredVenue, environment: PreparedStream["environment"]) => boolean;
      prepareModuleOperations?: (
        copy: ValidatedArtifact,
        sourceId: string,
      ) => Promise<RestoreOperationRunner>;
    },
): Promise<void> {
  const prepared = await prepareStreamRestore(deps);
  const prepareModuleOperations = deps.prepareModuleOperations;
  try {
    if (!deps.confirmVenue(prepared.venue, prepared.environment)) {
      throw new AppError("restore.stream_venue_unconfirmed", { ...prepared.venue });
    }
    await writeStreamRestore(
      { ...deps, databasePath: prepared.databasePath, entries: prepared.entries, stageNode: true },
      prepareModuleOperations === undefined
        ? undefined
        : (copy) => prepareModuleOperations(copy, prepared.sourceId),
    );
  } finally {
    await prepared.discard();
  }
}
