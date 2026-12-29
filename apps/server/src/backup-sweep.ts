import { SCRATCH_DIR } from "@waitron/store";
import { chmod, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Database, NodeDatabase } from "@waitron/db";
import type { ClockStep } from "@waitron/fiscal";
import { recordBackupOutcome, type BackupOutcomeHolder } from "./alert-sources.js";
import type { FileUploadCall } from "@waitron/stream";
import type { WaitronModule } from "@waitron/module";
import {
  assembleArchiveEntries,
  cloudCopyKeyEntry,
  collectStateParts,
  snapshotNodeDatabase,
} from "./archive-entries.js";
import { encryptArtifactFileUnderBackupKey } from "./artifact-cipher-file.js";
import type { BackupKeyFrameInput } from "./artifact-cipher.js";
import { ArchiveReadBudget } from "./archive-read-budget.js";
import { packArchiveStream, type ArchiveInputEntry } from "./backup-archive-file.js";
import { backupMarkEntry } from "./backup-mark.js";
import { buildManifest, type BackupManifest } from "./backup-manifest.js";
import { dayIn } from "./cloud-billing.js";
import { weeklyCloudDueMs } from "./backup-schedule-weekly.js";
import type { CloudArchiveOutcome, CloudArchiveTarget } from "./cloud-archive-target.js";
import type { BackupSchedule } from "./backup-config.js";
import {
  MAX_SLEEP_MS,
  longestFireAheadMs,
  nextFireMs,
  type ScheduleClock,
} from "./backup-schedule.js";
import type { DeploymentEnvironment } from "./config.js";
import { errnoOf } from "./errno.js";
import { freeBytes, type Statfs } from "./free-bytes.js";
import { codeOf } from "@waitron/server-kit";
import { AppError, hasCode, isAppError, steadyNow } from "@waitron/shared";
import type { Logger } from "./logger.js";
import {
  BACKUP_ENCRYPT_DIR_PREFIX,
  BACKUP_KEY_PREFIX,
  backupArchiveKey,
  dumpFileName,
  ownArchiveStamp,
} from "./backup-keys.js";
import { digestFile } from "./handover-capture.js";
import { withDestinationCall } from "./backup-destination-call.js";
import {
  foldersOnDisk,
  heldByStep,
  installationStartOrNull,
  makeRoom,
  reportArchivesDeleted,
  type BackupFolder,
  type DeletableArchive,
} from "./backup-room.js";
import type { DeviceOf } from "./disk-usage.js";
import { SPACE_LOW_BYTES } from "./free-space-watch.js";
import { compressArchive } from "./backup-compression.js";
import { readSealingKeyById, sealNodeState } from "./sealed-state.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import type { StagingTurn } from "./backup-staging-turn.js";
import type { StorageBackend, StorageCall } from "./storage-backend.js";
import "./errors.js";

export type ManifestBuilder = (deps: {
  readonly db: Database;
  readonly node: NodeDatabase;
  readonly modules: readonly WaitronModule[];
  readonly environment: DeploymentEnvironment;
  readonly now: Date;
}) => Promise<BackupManifest>;

export interface DestinationResult {
  id: string;
  stored: boolean;
  uploadErrorCode: string | null;
  pruneErrorCode: string | null;
}

export interface BackupSweepDeps {
  nodeId: string;
  backends: StorageBackend[];
  cloud?: {
    liveCopy?: () => boolean | undefined;
    target: CloudArchiveTarget;
    readClock: () => Promise<ScheduleClock>;
  };
  resumeCloudDeadline?: boolean;
  /** Reads the manifest and sealing key; the copy goes through {@link BackupSweepDeps.archive}. */
  db: Database;
  /** Read for the manifest, and copied whole as the archive's `node.dump` through the state folder's scratch root. */
  node: NodeDatabase;
  modules: readonly WaitronModule[];
  environment: DeploymentEnvironment;
  resolvers: Record<string, string>;
  stateDir: string;
  venueDir?: string;
  /** Backup key N and what the file's header names. */
  backupKey: BackupKeyFrameInput;
  /** Shared working directory for local backups. Cloud-enabled runs keep the database copy in private scratch. */
  stagingDir: string;
  schedule: BackupSchedule;
  /** How many of the newest artifacts each destination keeps. */
  retain: number;
  /** The latest step the box made to its own clock, read once a run; absent, nothing is held
   * (see {@link clockStepHold}). */
  latestClockStep?: () => Promise<LatestClockStep>;
  /** An artifact older than this many days is deleted even within the count cap. */
  retainDays: number;
  /** When a restore brought back the limits above, until a Save changes them (see
   * {@link pruneBackend}). */
  restoredAt?: string;
  /** Node-stable, so a fleet spreads its `auto` backups across a window rather than firing together. */
  jitterSeed: string;
  /** Read fresh each cycle, and only for a `wall-clock` schedule. */
  readClock: () => Promise<ScheduleClock>;
  signal: AbortSignal;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /**
   * Each destination's result, as soon as its own call settles; codes only. A destination whose call
   * finished is reported even when the run is stopped afterwards, so a caller tracking the current
   * key ignores results from a replaced sweep (as the supervisor does). A call that fails once the
   * run is stopped is not reported, even when its upload had already stored.
   */
  onDestinationResult?: (result: DestinationResult) => void;
  /** A destination's upload stored, reported at once, before its pruning runs; like
   * `onDestinationResult`, it can arrive from a run already stopped. That destination's later
   * `onDestinationResult` carries the pruning's outcome. */
  onUploaded?: (id: string) => void;
  onConfirmed?: (id: string, capturedAt: string) => Promise<void>;
  /** How long one destination's upload and its pruning may run, together. */
  destinationTimeoutMs: number;
  onScheduled?: (at: number | null) => void;
  /** Tells of a failed store, or a run that stopped before any destination, before the freshness
   * threshold. */
  outcomes?: BackupOutcomeHolder;
  onRunStoppedChanged?: () => void;
  log: Logger;
  /**
   * Must leave either a whole copy at `outFile` or nothing, so a truncated copy is never encrypted
   * as a good artifact.
   */
  archive: (outFile: string, signal: AbortSignal) => Promise<void>;
  buildManifest?: ManifestBuilder;
  now?: () => Date;
  /** Measures an interval schedule's wait, so a step of the wall clock neither delays nor hastens it. */
  steadyNow?: () => number;
  /**
   * The venue database's current size. Before the copy, the tick budgets for the shared database copy,
   * Cloud ciphertext when enabled, and the box's ciphertext when it has other destinations.
   * Each local destination on the same disk also needs room for its working file. When free space there is short, it first
   * deletes old backups, oldest first (those a clock step holds last) and only those
   * `installationStartedAt` allows, and refuses
   * only when that cannot bring free space to the need plus `spaceFloorBytes`. After the copy it
   * refuses when free space is under the copy's own size. After encrypting, when at least one
   * local destination is counted as on that disk (one whose disk could not be read is counted), a
   * second check does the same with the encrypted file's size once per such destination.
   * Advisory: nothing is reserved, and without this there is no check.
   */
  stagingEstimateBytes?: () => Promise<number>;
  /** Free space kept beyond the need before the copy; defaults to `START_FREE_SPACE_FLOOR`. A
   * download that sets it keeps it after the copy and while packing too. */
  spaceFloorBytes?: number;
  /** Free space a tick makes room toward beyond its need; defaults to `SPACE_LOW_BYTES`. */
  spaceAimBytes?: number;
  /** When the current installation began; an archive taken at or before it is never deleted to
   * make room. Read at most once a run, and only when free space is under the aim. Absent, null or
   * throwing: nothing is deleted. */
  installationStartedAt?: () => Promise<Date | null>;
  /** Told what a run deleted to make room, before the run goes on or is refused; `at` is the time
   * of the report, just after the deleting. Its failure is logged and never changes the run's
   * outcome. */
  onArchivesDeleted?: (deleted: readonly DeletableArchive[], at: Date) => Promise<void>;
  /** DI for tests; which disk a folder is on. */
  deviceOf?: DeviceOf;
  /** DI for tests; defaults to `node:fs/promises`'s `statfs`. */
  statfs?: Statfs;
  /** Protects shared backup staging until the local destinations and staging cleanup have settled. */
  stagingTurn?: StagingTurn;
}

/** Throws `backup.staging_space_low` when the staging folder's filesystem reports less than
 * `neededBytes` free; a filesystem that cannot report is let through. */
async function checkStagingSpace(
  deps: Pick<BackupSweepDeps, "stagingDir" | "statfs">,
  neededBytes: number,
): Promise<void> {
  const availableBytes = await freeBytes(deps.stagingDir, deps.statfs);
  if (availableBytes === null) return;
  if (availableBytes < neededBytes)
    throw new AppError("backup.staging_space_low", { neededBytes, availableBytes });
}

const WRITE_BETWEEN_READINGS_BYTES = 16 * 1024 ** 2;

/** Passes the packed file through, refusing once writing its next piece would leave under
 * `floorBytes` free. Free space is read again only after {@link WRITE_BETWEEN_READINGS_BYTES}, so
 * it can go under by about that much. */
async function* keepingFree(
  source: AsyncIterable<Uint8Array>,
  deps: Pick<BackupSweepDeps, "stagingDir" | "statfs">,
  floorBytes: number,
): AsyncIterable<Uint8Array> {
  let unread = Infinity;
  for await (const chunk of source) {
    unread += chunk.byteLength;
    if (unread >= WRITE_BETWEEN_READINGS_BYTES) {
      await checkStagingSpace(deps, floorBytes + chunk.byteLength);
      unread = 0;
    }
    yield chunk;
  }
}

/** The local destinations on the working folder's disk. When that disk cannot be read, every local
 * destination is counted as on it and none is offered for deletion. */
async function localFoldersOnDisk(
  deps: Pick<BackupSweepDeps, "backends" | "stagingDir" | "deviceOf" | "log">,
): Promise<{ folders: BackupFolder[]; copies: number }> {
  try {
    return await foldersOnDisk(deps.backends, deps.stagingDir, deps.deviceOf);
  } catch (err) {
    deps.log("warn", "backup.staging_disk_unreadable", {
      errorCode: codeOf(err),
      errno: errnoOf(err),
    });
    return {
      folders: [],
      copies: deps.backends.filter((b) => b.localDir !== undefined).length,
    };
  }
}

export interface SavedArchive {
  backends: readonly StorageBackend[];
  key: string;
  sha256: string;
  bytes: number;
  plaintextBytes: number;
}

type CheckSavedArchive = (archive: SavedArchive, signal: AbortSignal) => Promise<void>;

type BackupRunDeps = Omit<BackupSweepDeps, "schedule" | "sleep" | "jitterSeed" | "readClock"> & {
  cloudDue?: () => Promise<boolean>;
  checkSavedArchive?: CheckSavedArchive;
  onUploadTimeout?: FileUploadCall["onUploadTimeout"];
};

type DownloadCapture = Pick<
  BackupRunDeps,
  | "nodeId"
  | "db"
  | "node"
  | "modules"
  | "environment"
  | "resolvers"
  | "stateDir"
  | "venueDir"
  | "stagingDir"
  | "backupKey"
  | "archive"
  | "stagingEstimateBytes"
  | "stagingTurn"
  | "statfs"
  | "signal"
  | "log"
  | "now"
  | "buildManifest"
  | "spaceFloorBytes"
> & { downloadPath: string };

export async function runOnce(deps: BackupRunDeps): Promise<void> {
  const stage = () => stageBackup(deps);
  const deliver = deps.stagingTurn
    ? await deps.stagingTurn.runBackup(async () => {
        if (!deps.signal.aborted) return stage();
      })
    : await stage();
  await deliver?.();
}

export function captureBackupDownload(deps: DownloadCapture): Promise<number> {
  const stage = () => {
    deps.signal.throwIfAborted();
    return stageBackup(deps);
  };
  return deps.stagingTurn ? deps.stagingTurn.runBackup(stage) : stage();
}

type DeliverStagedBackup = () => Promise<void>;
function stageBackup(deps: BackupRunDeps): Promise<DeliverStagedBackup | undefined>;
function stageBackup(deps: DownloadCapture): Promise<number>;
async function stageBackup(
  deps: BackupRunDeps | DownloadCapture,
): Promise<number | DeliverStagedBackup | undefined> {
  const downloadPath = "downloadPath" in deps ? deps.downloadPath : undefined;
  const delivery = "downloadPath" in deps ? undefined : deps;
  const downloadFloor = "downloadPath" in deps ? (deps.spaceFloorBytes ?? 0) : 0;
  const now = deps.now ?? (() => new Date());
  const nowMs = now().getTime();
  const buildBackupManifest = deps.buildManifest ?? buildManifest;
  const stamp = now();
  const dumpName = dumpFileName(stamp);
  let staged = join(deps.stagingDir, dumpName);
  let cloudCopyDir: string | undefined;
  let deliverCloud = false;
  let dumped = false;
  let encryptedDir: string | undefined;
  const budget = new ArchiveReadBudget();
  const reportDeleted = (deleted: readonly DeletableArchive[]) =>
    reportArchivesDeleted(delivery?.onArchivesDeleted, deleted, now(), deps.log);
  try {
    const held = delivery
      ? await readClockStepHold(delivery.latestClockStep, nowMs, delivery.retainDays, deps.log)
      : undefined;
    // Collected before the copy, so a broken state folder fails the tick without copying the
    // whole database.
    const [manifestRead, partsRead] = await Promise.allSettled([
      buildBackupManifest({
        db: deps.db,
        node: deps.node,
        modules: deps.modules,
        environment: deps.environment,
        now: stamp,
      }),
      collectStateParts(
        {
          stateDir: deps.stateDir,
          venueDir: deps.venueDir,
          modules: deps.modules,
          resolvers: deps.resolvers,
          // Outside staging: tens of KB that staging's space accounting gains nothing from, and
          // nothing under staging may be removed while a transfer still reads it.
          snapshotNode: snapshotNodeDatabase(deps.node, join(deps.stateDir, SCRATCH_DIR)),
        },
        budget,
      ),
    ]);

    if (manifestRead.status === "rejected") throw manifestRead.reason;
    if (partsRead.status === "rejected") throw partsRead.reason;
    const manifest = manifestRead.value;
    const backupKey = deps.backupKey;
    const sealingKey = await readSealingKeyById(deps.db, backupKey.masterKeyId);
    if (sealingKey === null) throw new AppError("backup.recovery_key_missing", {});
    const metadata = assembleArchiveEntries(manifest, null, partsRead.value, (entries) =>
      sealNodeState(entries, sealingKey),
    );
    const packedBudget = new ArchiveReadBudget();
    packedBudget.addEntry("db.dump", 0);
    // A mark's length depends only on its key number, so one over no entries stands in for the real one.
    const { entry: sizedMark } = await backupMarkEntry([], backupKey);
    for (const { name, bytes } of [...metadata, sizedMark])
      packedBudget.addEntry(name, bytes.length);
    await mkdir(deps.stagingDir, { recursive: true, mode: 0o700 });
    let room: ((neededBytes: number) => Promise<void>) | undefined;
    let copies = 0;
    if (deps.stagingEstimateBytes) {
      let installationStart: Promise<Date | null> | undefined;
      const installationStartedAt = () =>
        (installationStart ??= installationStartOrNull(delivery?.installationStartedAt, deps.log));
      const estimate = await deps.stagingEstimateBytes();
      const onDisk = delivery ? await localFoldersOnDisk(delivery) : { folders: [], copies: 0 };
      copies = onDisk.copies;
      room = (neededBytes) =>
        makeRoom({
          nodeId: deps.nodeId,
          neededBytes,
          floorBytes: deps.spaceFloorBytes ?? START_FREE_SPACE_FLOOR,
          aimBytes: delivery?.spaceAimBytes ?? SPACE_LOW_BYTES,
          dir: deps.stagingDir,
          statfs: deps.statfs,
          folders: delivery?.checkSavedArchive ? [] : onDisk.folders,
          reason: "backup_room",
          outOfReach: "floor",
          installationStartedAt,
          clockStepHold: async () => held,
          signal: deps.signal,
          log: deps.log,
          onDeleted: reportDeleted,
        });
      const boxCiphertext = downloadPath || delivery?.backends.length ? estimate : 0;
      // Cloud gets a separate space check after local writes. Its copy cannot evict local history.
      await room(estimate + boxCiphertext + estimate * copies);
    }
    if (delivery?.cloud) {
      cloudCopyDir = await mkdtemp(join(deps.stateDir, SCRATCH_DIR, "cloud-copy-"));
      staged = join(cloudCopyDir, dumpName);
    }
    await deps.archive(staged, deps.signal);
    dumped = true;
    await chmod(staged, 0o600);
    const stagedSize =
      downloadPath || deps.stagingEstimateBytes || delivery?.cloud || delivery?.checkSavedArchive
        ? (await stat(staged)).size
        : 0;
    if (deps.stagingEstimateBytes) await checkStagingSpace(deps, stagedSize + downloadFloor);
    const entries: ArchiveInputEntry[] = [
      { kind: "bytes", entry: metadata[0] },
      { kind: "file", name: "db.dump", path: staged },
      ...metadata.slice(1).map((entry) => ({ kind: "bytes" as const, entry })),
    ];
    entries.push(await backupMarkEntry(entries, backupKey, deps.signal));
    let ciphertext: string | undefined;
    if (downloadPath || delivery?.backends.length) {
      if (downloadPath) ciphertext = downloadPath;
      else {
        encryptedDir = await mkdtemp(join(deps.stagingDir, BACKUP_ENCRYPT_DIR_PREFIX));
        ciphertext = join(encryptedDir, "artifact");
      }
      const packed = compressArchive(packArchiveStream(entries), deps.signal);
      await encryptArtifactFileUnderBackupKey(
        downloadFloor > 0 ? keepingFree(packed, deps, downloadFloor) : packed,
        ciphertext,
        backupKey,
        deps.signal,
      );
      // The encrypted file can be larger than the estimate; each folder copy on the disk writes it
      // whole before its rename.
      if (room && copies > 0) await room((await stat(ciphertext)).size * copies);
    }
    // WBA1 has a 9-byte header and 12 bytes of length fields per entry.
    const packedBytes = (packed: readonly ArchiveInputEntry[]) =>
      packed.reduce(
        (size, entry) =>
          size +
          12 +
          (entry.kind === "file"
            ? Buffer.byteLength(entry.name) + stagedSize
            : Buffer.byteLength(entry.entry.name) + entry.entry.bytes.length),
        9,
      );
    const plaintextBytes = packedBytes(entries);
    if ("downloadPath" in deps) return plaintextBytes;
    const key = backupArchiveKey(stamp, { nodeId: deps.nodeId });
    if (deps.outcomes?.runStopped) {
      delete deps.outcomes.runStopped;
      deps.onRunStoppedChanged?.();
    }
    const check = deps.checkSavedArchive;
    const savedDigest = check && (await digestFile(ciphertext!, deps.signal));
    // Every destination call has settled before `finally` removes the ciphertext they read.
    const uploads = await Promise.allSettled(
      deps.backends.map(async (backend) => {
        let stored = false;
        let errorCode: string | null = null;
        let failure: unknown;
        try {
          await withDestinationCall(deps.signal, deps.destinationTimeoutMs, async (call) => {
            const { onUploadTimeout } = deps;
            await backend.putFile(
              key,
              ciphertext!,
              onUploadTimeout === undefined ? call : { ...call, onUploadTimeout },
            );
            stored = true;
            deps.onUploaded?.(backend.id);
            if (!check) await deps.onConfirmed?.(backend.id, stamp.toISOString());
            if (deps.outcomes)
              recordBackupOutcome(deps.outcomes, backend.id, true, stamp.toISOString());
            if (!check)
              await pruneBackend(
                backend,
                deps.retain,
                deps.retainDays,
                nowMs,
                call,
                deps.nodeId,
                key,
                held,
                deps.restoredAt,
              );
          });
          deps.log("info", "backup.destination_completed", { destination: backend.id, key });
        } catch (err) {
          if (deps.signal.aborted) {
            if (check) throw err;
            return;
          }
          failure = err;
          // `codeOf` maps only AppErrors.
          errorCode = codeOf(err);
          const fields = { destination: backend.id, errorCode, errno: errnoOf(err) };
          if (stored) {
            deps.log("warn", "backup.destination_prune_failed", fields);
          } else {
            deps.log("warn", "backup.destination_failed", fields);
            if (deps.outcomes)
              recordBackupOutcome(deps.outcomes, backend.id, false, stamp.toISOString(), err);
          }
        }
        deps.onDestinationResult?.({
          id: backend.id,
          stored,
          uploadErrorCode: stored ? null : errorCode,
          pruneErrorCode: stored ? errorCode : null,
        });
        if (check && !stored) throw failure;
      }),
    );
    if (check && savedDigest) {
      return async () => {
        const failed = uploads.find((upload) => upload.status === "rejected");
        if (failed !== undefined) throw failed.reason;
        await check({ backends: deps.backends, key, ...savedDigest, plaintextBytes }, deps.signal);
        for (const backend of deps.backends)
          await deps.onConfirmed?.(backend.id, stamp.toISOString());
      };
    }
    if (!deps.cloud || deps.signal.aborted) return;
    const { target, readClock } = deps.cloud;
    const discardCopy = async () => {
      if (!cloudCopyDir) return;
      await rm(cloudCopyDir, { recursive: true, force: true });
      cloudCopyDir = undefined;
    };
    deliverCloud = true;
    return async () => {
      try {
        if (deps.signal.aborted) return;
        if (deps.cloudDue && !(await deps.cloudDue())) return;
        let result: CloudArchiveOutcome;
        try {
          const cloudEntries = [
            ...entries,
            { kind: "bytes" as const, entry: cloudCopyKeyEntry(backupKey) },
          ];
          const cloudBytes = packedBytes(cloudEntries);
          if (room) {
            const neededBytes = await target.roomNeeded(cloudBytes);
            if (neededBytes > 0)
              await checkStagingSpace(
                deps,
                neededBytes + (deps.spaceFloorBytes ?? START_FREE_SPACE_FLOOR),
              );
          }
          result = await target.store({
            async *entries() {
              try {
                yield* packArchiveStream(cloudEntries);
              } finally {
                await discardCopy();
              }
            },
            plaintextBytes: cloudBytes,
            modules: manifest.modules,
            at: stamp,
            clock: await readClock(),
            signal: deps.signal,
          });
        } catch (error) {
          result = { stored: false, errorCode: codeOf(error) };
        }
        reportCloud(deps, stamp, result);
      } finally {
        await discardCopy();
      }
    };
  } catch (err) {
    // Setup failures stop the run before it can store an archive.
    if (!deps.signal.aborted && delivery?.outcomes) {
      const code = codeOf(err);
      const at = stamp.toISOString();
      const previous = delivery.outcomes.runStopped;
      delivery.outcomes.runStopped = {
        code,
        at,
        since: previous?.code === code ? previous.since : at,
      };
      if (isAppError(err) && hasCode(err, "backup.staging_space_low")) {
        const { neededBytes, availableBytes } = err.params;
        delivery.outcomes.runStopped.sizes = { neededBytes, availableBytes };
      }
      delivery.onRunStoppedChanged?.();
    }
    throw err;
  } finally {
    if (encryptedDir) await rm(encryptedDir, { recursive: true, force: true });
    if (!deliverCloud) {
      if (cloudCopyDir) await rm(cloudCopyDir, { recursive: true, force: true });
      else if (dumped) await rm(staged, { force: true });
    }
  }
}

/** The limit S3 states for one multi-object delete, quoted at `DELETE_BATCH_KEYS` in
 * `packages/stream/src/s3-store.ts`; the bucket destination's `s3-file-store.ts` batches by the same
 * number. */
const DELETE_BATCH = 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far ahead of the clock an archive's stamp may be and still be ranked by it. */
const AHEAD_TOLERANCE_MS = 60_000;

/** The stamps a recent step makes untrustworthy: those before the step's `confirmedAt`, written by
 * the clock it corrected, and those more than a minute ahead of now. Held while the step is less
 * than `retainDays` old by the clock now; a step dated more than a minute ahead of now holds
 * nothing, or a clock put back after it would hold every archive until it caught up. Only steps the
 * box made are recorded, so a step by the time service, or by hand on the host, holds nothing. */
export function clockStepHold(
  step: Pick<ClockStep, "confirmedAt"> | null,
  nowMs: number,
  retainDays: number,
): ClockStepHold | undefined {
  if (step === null) return undefined;
  const fromMs = Date.parse(step.confirmedAt);
  if (fromMs > nowMs + AHEAD_TOLERANCE_MS || nowMs - fromMs >= retainDays * DAY_MS)
    return undefined;
  return { fromMs, toMs: nowMs + AHEAD_TOLERANCE_MS };
}

/** A step the box made to its own clock, `"setting"` while the box is setting it and where it
 * lands is not yet known, or null. */
export type LatestClockStep = ClockStep | "setting" | null;

/** The hold now: everything while the box is setting its clock, or when the step cannot be read
 * (logged `backup.clock_step_unreadable`), as an installation start that cannot be read deletes
 * nothing. */
export async function readClockStepHold(
  read: (() => Promise<LatestClockStep>) | undefined,
  nowMs: number,
  retainDays: number,
  log: Logger,
): Promise<ClockStepHold | "everything" | undefined> {
  try {
    const step = (await read?.()) ?? null;
    return step === "setting" ? "everything" : clockStepHold(step, nowMs, retainDays);
  } catch (err) {
    log("warn", "backup.clock_step_unreadable", { errorCode: codeOf(err), errno: errnoOf(err) });
    return "everything";
  }
}

export interface ClockStepHold {
  fromMs: number;
  toMs: number;
}

const RESTORE_HOLD_DAYS = 90;

/** Deletes an archive past EITHER cap: beyond the `retain` newest, or older than `retainDays`, both
 * by the stamp in its key, never the file's mtime. Only this node's recognised names take a kept
 * slot or can be deleted; every other name is left where it is. `justStored`,
 * the archive this run put, ranks first among archives sharing its stamp and is never deleted. An
 * archive stamped more than a minute ahead of `nowMs` ranks after every other. One stamped outside
 * `held` (see {@link clockStepHold}) takes no kept slot; the `retain` newest of those by stamp are
 * kept and the rest deleted, so these rules keep at most twice `retain`. `"everything"` deletes
 * nothing. For {@link RESTORE_HOLD_DAYS} after `restoredAt`, archives stamped before it or more
 * than a minute ahead of `nowMs` are all left and take no kept slot: a restore brings back the
 * limits of its backup's day, which may be tighter than those the archives were kept under. */
export async function pruneBackend(
  backend: StorageBackend,
  retain: number,
  retainDays: number,
  nowMs: number,
  call: StorageCall,
  nodeId: string,
  justStored?: string,
  held?: ClockStepHold | "everything",
  restoredAt?: string,
): Promise<void> {
  if (held === "everything") return;
  const restoredMs = restoredAt === undefined ? -Infinity : Date.parse(restoredAt);
  const heldByRestore =
    nowMs - restoredMs < RESTORE_HOLD_DAYS * DAY_MS
      ? { fromMs: restoredMs, toMs: nowMs + AHEAD_TOLERANCE_MS }
      : undefined;
  const heldArchives: Array<{ key: string; ms: number }> = [];
  const archives = (await backend.list(BACKUP_KEY_PREFIX, call)).flatMap(({ key }) => {
    const stamp = ownArchiveStamp(key, nodeId);
    if (stamp === null) return [];
    const ms = stamp.getTime();
    if (heldByStep(heldByRestore, ms)) return [];
    if (heldByStep(held, ms)) {
      heldArchives.push({ key, ms });
      return [];
    }
    return [{ key, ms, ahead: ms > nowMs + AHEAD_TOLERANCE_MS ? 1 : 0 }];
  });
  const byKeyDesc = (a: { key: string }, b: { key: string }) =>
    a.key < b.key ? 1 : a.key > b.key ? -1 : 0;
  const rank = (key: string) => (key === justStored ? 1 : 0);
  archives.sort(
    (a, b) => a.ahead - b.ahead || b.ms - a.ms || rank(b.key) - rank(a.key) || byKeyDesc(a, b),
  );
  heldArchives.sort((a, b) => b.ms - a.ms || byKeyDesc(a, b));
  const maxAgeMs = retainDays * DAY_MS;
  const toDelete = [
    ...archives.filter(
      (archive, i) => archive.key !== justStored && (i >= retain || nowMs - archive.ms > maxAgeMs),
    ),
    ...heldArchives.slice(retain),
  ].map((archive) => archive.key);
  for (let i = 0; i < toDelete.length; i += DELETE_BATCH)
    await backend.deleteMany(toDelete.slice(i, i + DELETE_BATCH), call);
}

export interface BackupSchedulePass {
  nextDueAt: Date | null;
  waitMs?: number;
}

export interface ActiveBackupRun {
  kind: "manual" | "scheduled";
  startedAt: string;
}

export function createBackupSchedule(
  deps: Omit<BackupSweepDeps, "sleep"> & { onRunChanged?: () => void },
) {
  const clockNow = deps.now ?? (() => new Date());
  const steady = deps.steadyNow ?? steadyNow;
  const interval = deps.schedule.kind === "interval";
  const scheduleClock = () =>
    deps.schedule.kind === "wall-clock"
      ? deps.readClock()
      : Promise.resolve({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] });
  const openBy = steady() + 3600000;
  let first = true;
  let fireAt: number | undefined;
  let computedAt = 0;
  let steadyFireAt = 0;
  let shownAt = 0;
  let active: { run: ActiveBackupRun; settled: Promise<void> } | undefined;

  // `wallNow` and `steadyThen` must be read at the same moment.
  function hold(at: number, wallNow: number, steadyThen: number): number {
    steadyFireAt = steadyThen + (at - wallNow);
    shownAt = at;
    return at;
  }

  function start(
    kind: ActiveBackupRun["kind"],
    signal: AbortSignal,
    check?: Required<Pick<BackupRunDeps, "checkSavedArchive">> &
      Pick<BackupRunDeps, "onUploadTimeout" | "onDestinationResult">,
  ): Promise<void> | undefined {
    if (active !== undefined) return;
    const startedAt = clockNow().toISOString();
    const settled = Promise.resolve()
      .then(() => {
        if (check) {
          signal.throwIfAborted();
          return runOnce({
            ...deps,
            ...check,
            signal,
            onDestinationResult(result) {
              deps.onDestinationResult?.(result);
              check.onDestinationResult?.(result);
            },
          });
        }
        if (!signal.aborted) return tick({ ...deps, signal }, kind);
      })
      .finally(() => {
        active = undefined;
        deps.onRunChanged?.();
      });
    active = { run: { kind, startedAt }, settled };
    deps.onRunChanged?.();
    return settled;
  }

  return {
    start,
    get activeRun() {
      return active?.run;
    },
    get running() {
      return active?.settled;
    },
    async pass(now: Date, signal: AbortSignal): Promise<BackupSchedulePass> {
      if (signal.aborted) return { nextDueAt: null };
      const nowMs = now.getTime();
      const steadyAtPass = steady();
      const liveCopy = deps.cloud?.liveCopy;
      if (first && liveCopy && liveCopy() === undefined && steadyAtPass < openBy)
        return { nextDueAt: new Date(nowMs + Math.min(60000, openBy - steadyAtPass)) };
      if (first && deps.resumeCloudDeadline !== false && deps.cloud?.target.readCaptureState) {
        const saved = await deps.cloud.target.readCaptureState().catch(() => undefined);
        if (
          saved?.storedAt != null &&
          !saved.pending &&
          !(saved.weeklyVenueId && deps.backends.length)
        ) {
          const clock = await scheduleClock().catch(() => undefined);
          const resumed =
            clock && nextFireMs(deps.schedule, clock, new Date(saved.storedAt), deps.jitterSeed);
          if (
            resumed !== undefined &&
            resumed > nowMs &&
            resumed - nowMs <= longestFireAheadMs(deps.schedule)
          ) {
            first = false;
            computedAt = nowMs;
            fireAt = hold(resumed, nowMs, steadyAtPass);
            deps.onScheduled?.(fireAt);
          }
        }
        if (signal.aborted) return { nextDueAt: null };
      }
      const due = fireAt !== undefined && (interval ? steady() >= steadyFireAt : nowMs >= fireAt);
      if (first || due) {
        const running = start("scheduled", signal);
        if (running === undefined) return { nextDueAt: new Date(nowMs + 60_000) };
        first = false;
        deps.onScheduled?.(null);
        await running;
        fireAt = undefined;
      }
      if (signal.aborted) return { nextDueAt: null };
      // A wall-clock deadline stays fixed between copies; only a backwards clock step can replace it.
      if (
        !interval &&
        fireAt !== undefined &&
        nowMs < computedAt &&
        fireAt - nowMs > longestFireAheadMs(deps.schedule)
      )
        fireAt = undefined;
      if (fireAt === undefined) {
        try {
          const clock = await scheduleClock();
          computedAt = clockNow().getTime();
          fireAt = hold(
            nextFireMs(deps.schedule, clock, new Date(computedAt), deps.jitterSeed),
            computedAt,
            steady(),
          );
        } catch (err) {
          if (signal.aborted) return { nextDueAt: null };
          deps.log("warn", "backup.schedule_failed", { errorCode: codeOf(err) });
          return { nextDueAt: new Date(clockNow().getTime() + MAX_SLEEP_MS) };
        }
        deps.onScheduled?.(fireAt);
      }
      if (!interval) return { nextDueAt: new Date(fireAt) };
      const waitMs = Math.max(0, steadyFireAt - steady());
      const at = clockNow().getTime() + waitMs;
      if (Math.abs(at - shownAt) > 1000) {
        shownAt = at;
        deps.onScheduled?.(at);
      }
      return { nextDueAt: new Date(at), waitMs };
    },
  };
}

function reportCloud(deps: BackupRunDeps, stamp: Date, result: CloudArchiveOutcome) {
  if (!result.stored && deps.signal.aborted) return;
  if (deps.outcomes)
    recordBackupOutcome(deps.outcomes, "cloud", result.stored, stamp.toISOString());
  deps.log(
    result.stored ? "info" : "warn",
    result.stored ? "backup.destination_completed" : "backup.destination_failed",
    { destination: "cloud", errorCode: result.errorCode },
  );
  deps.onDestinationResult?.({
    id: "cloud",
    stored: result.stored,
    uploadErrorCode: result.errorCode,
    pruneErrorCode: null,
  });
}

export function needsNightlyCloud(live: boolean, failed?: BackupOutcomeHolder["failed"]) {
  return !live || failed?.has("stream") || failed?.has("spare");
}

async function weeklyUploadDue(
  deps: Omit<BackupSweepDeps, "sleep">,
  cloud: NonNullable<BackupSweepDeps["cloud"]>,
  retryOnly = false,
): Promise<boolean> {
  const now = () => deps.now?.() ?? new Date();
  const failed = deps.outcomes?.failed;
  try {
    let saved = await cloud.target.readCaptureState?.(deps.signal);
    if (saved === null) return false;
    if (failed?.get("cloud")?.readOnly) failed.delete("cloud");
    if (saved?.weeklyVenueId && saved.pending) {
      const { timeZone } = await cloud.readClock();
      const localDay = (at: Date) => dayIn(at.toISOString(), timeZone);
      const { pendingAt } = saved;
      if (pendingAt !== undefined && localDay(new Date(pendingAt)) === localDay(now()))
        return false;
      const result = await cloud.target.reconcile?.(deps.signal);
      if (!result) return true;
      reportCloud(deps, now(), result);
      if (!result.stored) return false;
      saved = await cloud.target.readCaptureState?.();
    }
    if (retryOnly) return false;
    if (!saved?.weeklyVenueId || saved.storedAt == null || saved.pending) return true;
    const clock = await cloud.readClock();
    if (await cloud.target.checkWeekly?.(clock, deps.signal)) return true;
    const at = now().getTime();
    const { schedule, jitterSeed } = deps;
    const { storedAt, weeklyVenueId } = saved;
    return (
      needsNightlyCloud(cloud.liveCopy?.() ?? false, failed) ||
      storedAt > at ||
      at >= weeklyCloudDueMs(schedule, clock, new Date(storedAt), weeklyVenueId, jitterSeed)
    );
  } catch (error) {
    if (!deps.signal.aborted && !failed?.has("cloud"))
      failed?.set("cloud", { at: now().toISOString(), readOnly: true });
    deps.log("warn", "backup.destination_failed", {
      destination: "cloud",
      errorCode: codeOf(error),
    });
    return false;
  }
}

async function tick(
  deps: Omit<BackupSweepDeps, "sleep">,
  kind: ActiveBackupRun["kind"],
): Promise<void> {
  try {
    const cloud = deps.cloud;
    if (kind === "scheduled" && cloud?.liveCopy) {
      const cloudDue = () => weeklyUploadDue(deps, cloud);
      if (deps.backends.length) return await runOnce({ ...deps, cloudDue });
      if (!(await cloudDue()) || deps.signal.aborted) return;
    }
    await runOnce(deps);
  } catch (err) {
    if (deps.signal.aborted) return;
    deps.log("warn", "backup.failed", { errorCode: codeOf(err) });
    if (kind === "scheduled" && deps.cloud?.liveCopy && deps.backends.length)
      await weeklyUploadDue(deps, deps.cloud, true);
  }
}
