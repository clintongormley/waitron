import { createHash, timingSafeEqual } from "node:crypto";
import { createArchiveKeySlot, type ArchiveKeySlot } from "./artifact-cipher-file.js";
import { requireRestoreSpace, requireLiveCopySpace } from "./restore-space.js";
import type { Statfs } from "./free-bytes.js";
import { errnoOf } from "./errno.js";
import type { RetireRestoreDiskKey } from "./disk-master-key.js";
import { readCurrentMasterKeyCheck } from "@waitron/db";
import { listAdminHolders } from "@waitron/identity";
import {
  venuePageRisk,
  openBackupQuery,
  type BackupQuery,
  SCRATCH_DIR,
  RESTORE_FLOW_DIR,
  DISK_ROOT_DIR,
  SETUP_OPERATION_FILE,
  VENUE_FILE,
  NODE_FILE,
  TRADING_ENV_FILE,
  TRADING_ENV_REPLACED_SUFFIX,
} from "@waitron/store";
import {
  assertNoStartAgainDeletion,
  assertVenueFirstSetupAllowed,
  inspectFirstSetupMarker,
} from "@waitron/provisioning";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  stat,
  unlink,
} from "node:fs/promises";
import { wipeVenueDatabases } from "./db-wipe.js";
import { removeReplacedResetMarker } from "./replaced-reset.js";
import { join } from "node:path";
import { authorityKey, authorityKeyMatches } from "@waitron/credentials";
import { AppError, decodeMasterKeyCode } from "@waitron/shared";
import type { OpenedArchiveRecovery } from "./archive-recovery.js";
import {
  stagedAuthorityKey,
  wrongMasterKey,
  type StagedAuthorityKey,
} from "./operation-authentication.js";
import { packArchive, unpackArchive, type ArchiveEntry } from "./backup-archive.js";
import type { DeploymentEnvironment } from "./config.js";
import type { RestoreTarget } from "./restore-gate.js";
import { syncFolderHolding, writeFileDurable } from "./fs-atomic.js";
import { requireSuccessorGone } from "./restore-handover.js";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import type { ModuleOperationHost } from "@waitron/module";
import { RESTORE_ENTRY_PREFIX, RESTORE_STAGING_DIR } from "./restore-staging-dirs.js";
import { MAX_MASTER_KEY_BYTES } from "./setup-request-fields.js";
import {
  readArtifactIdentity,
  assertArchiveNotAhead,
  lockRestoreTarget,
  INCOMING_SUFFIX,
  restoreFromArtifactFile,
  validateArtifact,
  validateArtifactFile,
  validateDatabaseEntries,
  validateDatabaseEntriesWithoutStagingNode,
  type CopyTargeted,
  type EntryValidationDeps,
  type PlacementDeps,
  type RestoreFileDeps,
  type RestoreOperationRunner,
  type ValidationDeps,
} from "./restore.js";
import {
  confirmsVenue,
  prepareStreamRestore,
  refuseIfArchiveSourceLive,
  writeStreamRestore,
  type PreparedStream,
  type PrepareStreamDeps,
  type WriteStreamArgs,
} from "./restore-stream.js";
import type { BootReading } from "./boot-reader.js";
import "./errors.js";
import { parseBackupVerificationJson } from "./backup-verification-protocol.js";
import {
  checkLiveRecoveryBinding,
  assertSnapshotRecoveryArchive,
  cloudRecoveryUnavailable,
  readSnapshotRecoveryBinding,
  type SnapshotRecoveryVerification,
} from "./cloud-recovery-v2.js";
import {
  createRecoveryRestoreRunner,
  parseRecoveryOperationInput,
  readRecoveryOperationFile,
  type RecoveryOperationInput,
} from "./recovery-module-operation.js";
import { isUnset } from "./env-value.js";
import {
  recoveryArchiveSourceId,
  recoveryArchiveFileSourceId,
  recoveryStreamSourceId,
} from "./recovery-source.js";
import {
  createRecoveryEntryRunner,
  parseRecoveryEntryContext,
  type RecoveryEntryContext,
} from "./recovery-entry.js";

import { readRestoreFlowPhase } from "@waitron/provisioning";
import {
  attachmentPath,
  dropAttachments,
  publishRestoreFlow,
  readRestoreFlow,
  restoreDiscardPending,
  updateRestoreFlow,
  type RestoreFlowRecord,
} from "./restore-flow.js";
const ARTIFACT = "artifact";
const KEY = "key";
const STREAM_DB = VENUE_FILE;
const STREAM_ENTRIES = "entries";
const STREAM_PLACEMENT = "placement.db";
const SETUP_OPERATION = SETUP_OPERATION_FILE;
const NODE_KEY = "node-key";
const STAGED_KEY_LENGTH = 64;

async function flushPath(path: string): Promise<void> {
  const file = await open(path, "r");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

function invalidNodeKey(): never {
  throw new AppError("server.config_invalid", {
    variable: "WAITRON_MASTER_KEY",
    reason: "invalid_credential",
  });
}

function assertSource(operation: RecoveryOperationInput, sourceId: string): void {
  if (operation.binding.sourceId !== sourceId)
    throw new AppError("server.config_invalid", {
      variable: "WAITRON_RECOVERY_OPERATION_FILE",
      reason: "source_mismatch",
    });
}

/** The authority key of a typed master key, as staged: lower-case hex of its 32 bytes. */
function stagedForm(value: unknown): string {
  return stagedAuthority(value).toString("hex");
}

function stagedAuthority(value: unknown): Buffer {
  if (typeof value !== "string" || Buffer.byteLength(value) > MAX_MASTER_KEY_BYTES)
    return invalidNodeKey();
  try {
    return authorityKey(decodeMasterKeyCode(value));
  } catch {
    return invalidNodeKey();
  }
}

function recoveryContext(value: unknown): RecoveryEntryContext | undefined {
  if (value === undefined) return undefined;
  return parseRecoveryEntryContext(value) ?? invalidRecoveryContext();
}

function invalidRecoveryContext(): never {
  throw new AppError("server.config_invalid", {
    variable: "WAITRON_RECOVERY_OPERATION_FILE",
    reason: "invalid_operation",
  });
}

async function readStagedHex(stateDir: string): Promise<string> {
  let file;
  try {
    file = await open(attachmentPath(stateDir, NODE_KEY), "r");
    if (!(await file.stat()).isFile()) return invalidNodeKey();
    const buffer = Buffer.alloc(STAGED_KEY_LENGTH + 1);
    let count = 0;
    while (count < buffer.length) {
      const { bytesRead } = await file.read(buffer, count, buffer.length - count, null);
      if (bytesRead === 0) break;
      count += bytesRead;
    }
    const text = buffer.subarray(0, count).toString("latin1");
    return /^[0-9a-f]{64}$/.test(text) ? text : invalidNodeKey();
  } catch {
    return invalidNodeKey();
  } finally {
    await file?.close();
  }
}

export async function hasStagedNodeKey(stateDir: string) {
  return Boolean(await readStagedHex(stateDir).catch(() => false));
}

async function readStagedNodeKey(stateDir: string): Promise<StagedAuthorityKey> {
  return stagedAuthorityKey(Buffer.from(await readStagedHex(stateDir), "hex"));
}

/** Whether `sent`, a typed master key, is the one whose authority key is staged; with none
 * staged, or none readable, nothing is. */
export async function matchesStagedNodeKey(stateDir: string, sent: unknown): Promise<boolean> {
  let given: string;
  let held: string;
  try {
    given = stagedForm(sent);
    held = await readStagedHex(stateDir);
  } catch {
    return false;
  }
  const digest = (hex: string) => createHash("sha256").update(Buffer.from(hex, "hex")).digest();
  return timingSafeEqual(digest(given), digest(held));
}

/** `E` widens to {@link RestoreTarget} only where staging validates the copy first. */
export interface ArchiveRestoreRequest<E extends RestoreTarget = DeploymentEnvironment> {
  kind?: "archive";
  artifact: Uint8Array;
  recoveryKey: string;
  masterKey?: string;
  environment: E;
  managedCloud?: { requestId: string; pointId: string };
  snapshotVerification?: SnapshotRecoveryVerification;
  recoveryOperation?: RecoveryOperationInput;
  nodeRecoverySecret?: string;
  recoveryContext?: RecoveryEntryContext;
}

export interface ArchiveFileRestoreRequest<
  E extends RestoreTarget = DeploymentEnvironment,
> extends Omit<ArchiveRestoreRequest<E>, "kind" | "artifact"> {
  kind: "archive-file";
  artifactPath: string;
  signal?: AbortSignal;
  selectedSourceId?: string;
}
export type ArchiveRequest<E extends RestoreTarget = DeploymentEnvironment> =
  ArchiveRestoreRequest<E> | ArchiveFileRestoreRequest<E>;

/** A rebuild from the bucket: the downloaded database and the unlocked secrets row's entries. */
export interface StreamRestoreRequest<E extends RestoreTarget = DeploymentEnvironment> {
  kind: "stream";
  managedCloud?: ArchiveRestoreRequest["managedCloud"];
  reviewedSourceId?: string;
  databasePath: string;
  entries: ArchiveEntry[];
  environment: E;
  recoveryOperation?: RecoveryOperationInput;
  nodeRecoverySecret?: string;
  recoveryContext?: RecoveryEntryContext;
}

export type RestoreRequest<E extends RestoreTarget = DeploymentEnvironment> =
  ArchiveRequest<E> | StreamRestoreRequest<E>;

export interface StagingChecks {
  emergencyRestore?: () => Promise<boolean>;
  openedRecovery?: OpenedArchiveRecovery;
  diskRoot?: Buffer | void;
  adminVerifiers: readonly string[];
  /** The copy's current master key's name, staged beside its key so the clock page can name it. */
  masterKeyName: string | null;
  /** The environment the copy's manifest names; required where the request names none. */
  environment?: DeploymentEnvironment;
}

type StagingValidation<R> = (
  request: R,
  authority: Buffer | undefined,
) => Promise<StagingChecks & { environment: DeploymentEnvironment }>;

export async function stageRestoreRequest<R extends RestoreRequest>(
  stateDir: string,
  request: R,
  /** `authority` is the authority key of the request's typed master key, when it carries one. */
  validate?: (request: R, authority: Buffer | undefined) => Promise<StagingChecks | void>,
): Promise<void>;
/** A request for the copy's own environment must be validated, which is where that is read. */
export async function stageRestoreRequest<R extends RestoreRequest<RestoreTarget>>(
  stateDir: string,
  request: R,
  validate: StagingValidation<R>,
): Promise<void>;
export async function stageRestoreRequest<R extends RestoreRequest<RestoreTarget>>(
  stateDir: string,
  request: R,
  validate?: (request: R, authority: Buffer | undefined) => Promise<StagingChecks | void>,
): Promise<void> {
  if (request.kind === "stream" && "snapshotVerification" in request) cloudRecoveryUnavailable();
  const archiveId = () =>
    request.kind === "archive-file"
      ? recoveryArchiveFileSourceId(request.artifactPath)
      : request.kind === "stream"
        ? recoveryStreamSourceId(request.databasePath, request.entries)
        : Promise.resolve(recoveryArchiveSourceId(request.artifact));
  const checkSnapshot = async () => {
    if (request.kind === "stream") return undefined;
    const binding = await readSnapshotRecoveryBinding(stateDir, request);
    if (binding) {
      assertSnapshotRecoveryArchive(
        binding.verification,
        await archiveId(),
        request.kind === "archive-file"
          ? (await stat(request.artifactPath)).size
          : request.artifact.byteLength,
      );
    }
    return binding;
  };
  await checkSnapshot();
  const recoveryOperation =
    request.recoveryOperation === undefined
      ? undefined
      : parseRecoveryOperationInput(request.recoveryOperation);
  if (
    recoveryOperation === null ||
    (recoveryOperation !== undefined && recoveryOperation.binding.action !== "restore")
  )
    throw new AppError("server.config_invalid", {
      variable: "WAITRON_RECOVERY_OPERATION_FILE",
      reason: "invalid_operation",
    });
  const authority =
    request.nodeRecoverySecret === undefined
      ? undefined
      : stagedAuthority(request.nodeRecoverySecret);
  const secret = authority?.toString("hex");
  if (secret !== undefined && recoveryOperation === undefined) invalidNodeKey();
  const context = recoveryContext(request.recoveryContext);
  if (context !== undefined && (secret === undefined || recoveryOperation === undefined))
    invalidRecoveryContext();
  const checked = await validate?.(request, authority);
  try {
    const keyName = secret === undefined ? null : (checked?.masterKeyName ?? null);
    const operationSource = secret !== undefined ? await archiveId() : undefined;
    if (operationSource !== undefined && recoveryOperation !== undefined)
      assertSource(recoveryOperation, operationSource);
    if (request.kind === "stream" && request.managedCloud)
      await checkLiveRecoveryBinding(
        stateDir,
        request.managedCloud,
        request.environment,
        request.reviewedSourceId,
        operationSource ?? (await archiveId()),
        checked?.environment,
      );
    const snapshot = await checkSnapshot();
    if (snapshot && request.environment === "copy") {
      if (!checked?.environment) cloudRecoveryUnavailable();
      await snapshot.bindEnvironment(checked.environment);
    }
    if (request.kind === "archive-file") request.signal?.throwIfAborted();
    if (checked?.emergencyRestore && !(await checked.emergencyRestore()))
      throw new AppError("setup.not_ready", {});
    await publishRestoreFlow(
      stateDir,
      {
        version: 1,
        phase: "staged",
        request: {
          ...(checked?.emergencyRestore && { emergencyRestore: true }),
          version: snapshot ? 2 : 1,
          environment: request.environment === "copy" ? checked?.environment : request.environment,
          ...(request.kind === "stream"
            ? {
                kind: "stream",
                ...(request.managedCloud && { reviewedSourceId: request.reviewedSourceId }),
              }
            : {}),
          ...(request.managedCloud && { managedCloud: request.managedCloud }),
          ...(recoveryOperation === undefined ? {} : { recoveryOperation }),
          ...(secret === undefined ? {} : { nodeRecoveryKey: true }),
          ...(keyName === null ? {} : { masterKeyName: keyName }),
          ...(context === undefined ? {} : { recoveryContext: context }),
          ...(snapshot === undefined
            ? {}
            : {
                snapshotVerification: snapshot.verification,
                snapshotRequestKey: snapshot.publicKey,
              }),
        },
      },
      async (dir) => {
        if (request.kind === "stream") {
          await rename(request.databasePath, join(dir, STREAM_DB));
          await chmod(join(dir, STREAM_DB), 0o600);
          await flushPath(join(dir, STREAM_DB));
          await writeFileDurable(join(dir, STREAM_ENTRIES), packArchive(request.entries), 0o600);
        } else {
          if (request.kind === "archive-file") {
            request.signal?.throwIfAborted();
            await rename(request.artifactPath, join(dir, ARTIFACT));
            await chmod(join(dir, ARTIFACT), 0o600);
            await flushPath(join(dir, ARTIFACT));
            await syncFolderHolding(request.artifactPath);
          } else await writeFileDurable(join(dir, ARTIFACT), request.artifact, 0o600);
          await writeFileDurable(join(dir, KEY), request.recoveryKey, 0o600);
          if (checked?.openedRecovery !== undefined) {
            const { sourceId, entries } = checked.openedRecovery;
            await writeFileDurable(
              join(dir, STREAM_ENTRIES),
              packArchive([{ name: "source-id", bytes: Buffer.from(sourceId) }, ...entries]),
              0o600,
            );
          }
        }
        await writeFileDurable(
          join(dir, "admin-verifiers"),
          JSON.stringify(checked?.adminVerifiers ?? []),
          0o600,
        );
        if (secret !== undefined) await writeFileDurable(join(dir, NODE_KEY), secret, 0o600);
        if (checked?.diskRoot !== undefined)
          await writeFileDurable(join(dir, DISK_ROOT_DIR), checked.diskRoot, 0o600, {
            exactMode: true,
          });
      },
    );
  } finally {
    checked?.diskRoot?.fill(0);
  }
}

/**
 * The setup wizard's bucket rebuild: prepare the copy, refuse it unless the owner confirmed its tax
 * id, run the entrypoint's own validation over it, then stage it. The download's scratch folder is removed however it ends.
 */
export async function stageStreamRestore(
  deps: PrepareStreamDeps &
    CopyTargeted<Omit<EntryValidationDeps, "skipSecrets">> & {
      statfs?: Statfs;
      venueDir?: string;
      /** The tax id the owner confirmed; null until they have seen one. */
      venueConfirmed: string | null;
      emergencyRestore?: () => Promise<boolean>;
      reviewed?: { stream: PreparedStream; requestId: string; sourceId: string };
      selectedSourceId?: string;
      recoveryOperation?: RecoveryOperationInput;
      nodeRecoverySecret?: string;
      recoveryContext?: RecoveryEntryContext;
      enrolRestoreDiskKey?: PlacementDeps["enrolRestoreDiskKey"];
    },
): Promise<void> {
  const prepared = deps.reviewed?.stream ?? (await prepareStreamRestore(deps));
  try {
    if (deps.selectedSourceId !== undefined && prepared.sourceId !== deps.selectedSourceId) {
      throw new AppError("restore.copy_changed", {});
    }
    if (!confirmsVenue(prepared.venue, deps.venueConfirmed)) {
      throw new AppError("restore.stream_venue_unconfirmed", { ...prepared.venue });
    }
    await stageRestoreRequest(
      deps.stateDir,
      {
        kind: "stream",
        ...(deps.reviewed && {
          managedCloud: { requestId: deps.reviewed.requestId, pointId: deps.cloud!.sourceDigest },
          reviewedSourceId: deps.reviewed.sourceId,
        }),
        databasePath: prepared.databasePath,
        entries: prepared.entries,
        environment: deps.environment,
        recoveryOperation: deps.recoveryOperation,
        nodeRecoverySecret: deps.nodeRecoverySecret,
        recoveryContext: deps.recoveryContext,
      },
      async (request) => {
        const validate = deps.reviewed
          ? validateDatabaseEntriesWithoutStagingNode
          : validateDatabaseEntries;
        const validated = await validate(request.entries, request.databasePath, deps);
        try {
          if (deps.venueDir !== undefined)
            await requireSuccessorGone(
              { ...deps, venueDir: deps.venueDir },
              readArtifactIdentity(validated.secretEntries).node.nodeId,
              request.recoveryContext?.successorGone === true,
            );
          const checks = await readStagingChecks(validated.databasePath);
          await requireRestoreSpace(deps, validated, { live: true, working: deps.stagingDir });
          deps.signal?.throwIfAborted();
          const diskRoot = await deps.enrolRestoreDiskKey?.(validated);
          // Keep the pending attachment through retry, but grant no right to discard a stopped box's restore.
          if (deps.emergencyRestore) {
            checks.adminVerifiers = [];
            checks.emergencyRestore = deps.emergencyRestore;
          }
          return { ...checks, diskRoot, environment: validated.manifest.environment };
        } finally {
          await validated.discard();
        }
      },
    );
  } finally {
    if (!deps.reviewed) await prepared.discard();
  }
}

export interface StagedRestoreDeps {
  statfs?: Statfs;
  stateDir: string;
  /** The directory holding `venue.db` and `node.db`. */
  venueDir: string;
  migrationsRoot: string | null;
  log: Logger;
  withModuleOperations?: RestoreOperationRunner;
  recoverySecret?: unknown;
  retireRestoreDiskKey?: RetireRestoreDiskKey;
  recoveryOperationPath?: string;
  readEnvironment?: (fallback?: DeploymentEnvironment) => Promise<DeploymentEnvironment>;
  onManagedCloudRestored?: (
    binding: { requestId: string; pointId: string },
    environment: DeploymentEnvironment,
  ) => Promise<void>;
  /** Absent, the restore's series check asks the box's host service. */
  timeServiceSynchronised?: () => Promise<boolean>;
  /** Absent, the box's own boot reading. */
  readBoot?: () => BootReading;
  /** The restore's start only; the restore command has nobody to confirm the time. */
  startClockConfirmation?: ModuleOperationHost["startClockConfirmation"];
  startClockChosenMinute?: ModuleOperationHost["startClockChosenMinute"];
}

type Restore = (deps: RestoreFileDeps) => Promise<void>;
type RestoreStream = (args: WriteStreamArgs) => Promise<void>;

/** Run a staged cold restore; the caller runs it before anything in this process opens the venue
 * database. Returns false when no request exists. */
export async function runStagedRestore(
  deps: StagedRestoreDeps,
  restore: Restore = restoreFromArtifactFile,
  restoreStream: RestoreStream = writeStreamRestore,
): Promise<boolean> {
  const phase = await readRestoreFlowPhase(deps.stateDir);
  if (phase === "unreadable") {
    if (!(await restoreDiscardPending(deps.stateDir))) return false;
    deps.log("error", "restore.flow_unreadable", {});
    throw new AppError("restore.flow_unreadable", {});
  }
  if (phase === null) return false;
  if (phase === "first-start") {
    const hold = await lockRestoreTarget(deps.venueDir);
    try {
      await dropAttachments(deps.stateDir);
    } finally {
      hold.release();
    }
    return false;
  }
  const raw = await readFile(join(deps.stateDir, RESTORE_FLOW_DIR, "record.json"), "utf8");
  const flow = (await readRestoreFlow(deps.stateDir))!;
  const candidate = flow.request ?? {};
  const snapshot =
    candidate.version === 1 &&
    candidate.kind === "stream" &&
    candidate.snapshotVerification === undefined &&
    candidate.snapshotRequestKey === undefined
      ? undefined
      : await readSnapshotRecoveryBinding(deps.stateDir, {
          environment: candidate.environment,
          managedCloud: candidate.managedCloud as ArchiveRestoreRequest["managedCloud"],
          snapshotVerification: candidate.snapshotVerification as
            SnapshotRecoveryVerification | undefined,
        });
  if (
    snapshot ||
    candidate.snapshotVerification !== undefined ||
    candidate.snapshotRequestKey !== undefined
  ) {
    try {
      parseBackupVerificationJson(raw, 65536);
      const allowed = [
        "version",
        "environment",
        "managedCloud",
        "recoveryOperation",
        "nodeRecoveryKey",
        "masterKeyName",
        "recoveryContext",
        "snapshotVerification",
        "snapshotRequestKey",
      ];
      if (
        !snapshot ||
        candidate.version !== 2 ||
        candidate.kind !== undefined ||
        candidate.snapshotRequestKey !== snapshot.publicKey ||
        (candidate.nodeRecoveryKey !== undefined &&
          (candidate.nodeRecoveryKey !== true || candidate.recoveryOperation === undefined)) ||
        (candidate.masterKeyName !== undefined &&
          (typeof candidate.masterKeyName !== "string" || candidate.nodeRecoveryKey !== true)) ||
        Object.keys(candidate).some((key) => !allowed.includes(key))
      )
        cloudRecoveryUnavailable();
      assertSnapshotRecoveryArchive(
        snapshot.verification,
        await recoveryArchiveFileSourceId(attachmentPath(deps.stateDir, ARTIFACT)),
        (await stat(attachmentPath(deps.stateDir, ARTIFACT))).size,
      );
    } catch {
      cloudRecoveryUnavailable();
    }
  }
  await assertNoStartAgainDeletion(deps.venueDir);
  // Held until this returns: another process's start removes restore working folders whenever it
  // can take this folder (`emptyScratch`), and this run makes them before placement's own hold.
  // Refused here, nothing is cleared, so the request stays staged.
  const hold = await lockRestoreTarget(deps.venueDir);
  const archiveKey = createArchiveKeySlot();
  try {
    if ((await inspectFirstSetupMarker(deps.venueDir, deps.stateDir)) !== null)
      await assertVenueFirstSetupAllowed(deps.venueDir, deps.stateDir);
    return await runHeld(deps, flow, snapshot, restore, restoreStream, archiveKey);
  } finally {
    archiveKey.clear();
    hold.release();
  }
}

async function runHeld(
  deps: StagedRestoreDeps,
  flow: RestoreFlowRecord,
  snapshot: Awaited<ReturnType<typeof readSnapshotRecoveryBinding>>,
  restore: Restore,
  restoreStream: RestoreStream,
  archiveKey: ArchiveKeySlot,
): Promise<boolean> {
  let record = flow;
  const saveRecord = async (next: RestoreFlowRecord) => {
    await updateRestoreFlow(deps.stateDir, next);
    record = next;
  };
  await removeReplacedResetMarker(deps.stateDir);
  await rm(join(deps.stateDir, RESTORE_STAGING_DIR), { recursive: true, force: true });
  if (flow.phase === "placing") {
    await clearRestorePlacement(deps);
  }
  const marker = (flow.request ?? {}) as {
    version?: unknown;
    environment?: unknown;
    kind?: unknown;
    managedCloud?: unknown;
    reviewedSourceId?: unknown;
    recoveryOperation?: unknown;
    nodeRecoveryKey?: unknown;
    masterKeyName?: unknown;
    recoveryContext?: unknown;
  };
  const live = marker.kind === "stream" && marker.managedCloud !== undefined;
  if (
    (marker.version !== 1 && !(marker.version === 2 && snapshot)) ||
    (marker.nodeRecoveryKey !== undefined &&
      (marker.nodeRecoveryKey !== true || marker.recoveryOperation === undefined)) ||
    (marker.masterKeyName !== undefined &&
      (typeof marker.masterKeyName !== "string" || marker.nodeRecoveryKey !== true)) ||
    (marker.environment !== "production" && marker.environment !== "preproduction") ||
    (marker.kind !== undefined && marker.kind !== "stream") ||
    live !== (marker.reviewedSourceId !== undefined) ||
    (marker.managedCloud !== undefined &&
      ((!live && !snapshot && marker.environment !== "preproduction") ||
        typeof marker.managedCloud !== "object" ||
        marker.managedCloud === null ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
          String((marker.managedCloud as { requestId?: unknown }).requestId),
        ) ||
        (!live &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
            String((marker.managedCloud as { pointId?: unknown }).pointId),
          ))))
  ) {
    throw new Error("invalid staged restore request");
  }
  const environment: DeploymentEnvironment = marker.environment;
  const managedCloud = marker.managedCloud as ArchiveRestoreRequest["managedCloud"];
  if (
    marker.managedCloud !== undefined &&
    environment !==
      ((await deps.readEnvironment?.(snapshot || live ? environment : undefined)) ??
        "preproduction")
  )
    cloudRecoveryUnavailable();
  const operation =
    marker.recoveryOperation === undefined
      ? isUnset(deps.recoveryOperationPath)
        ? undefined
        : await readRecoveryOperationFile(deps.recoveryOperationPath)
      : parseRecoveryOperationInput(marker.recoveryOperation);
  if (operation === null) throw new Error("invalid staged restore request");
  const context = recoveryContext(marker.recoveryContext);
  if (context !== undefined && (operation === undefined || marker.nodeRecoveryKey !== true))
    invalidRecoveryContext();
  if (live || (marker.nodeRecoveryKey === true && operation !== undefined)) {
    const source =
      marker.kind === "stream"
        ? await recoveryStreamSourceId(
            attachmentPath(deps.stateDir, STREAM_DB),
            unpackArchive(await readFile(attachmentPath(deps.stateDir, STREAM_ENTRIES))),
          )
        : await recoveryArchiveFileSourceId(attachmentPath(deps.stateDir, ARTIFACT));
    if (live && managedCloud)
      await checkLiveRecoveryBinding(
        deps.stateDir,
        managedCloud,
        environment,
        marker.reviewedSourceId,
        source,
      );
    if (marker.nodeRecoveryKey === true && operation !== undefined) assertSource(operation, source);
  }
  // The file bridges the restart; the selected database and current outside source still
  // authenticate each attempt. A marker cannot substitute an environment key for a lost file.
  const secret =
    marker.nodeRecoveryKey === true ? await readStagedNodeKey(deps.stateDir) : deps.recoverySecret;
  let withModuleOperations =
    operation === undefined
      ? deps.withModuleOperations
      : createRecoveryRestoreRunner(ALL_MODULES, operation, secret);
  const openedRecovery =
    marker.kind === "stream" ? undefined : await readOpenedArchiveRecovery(deps.stateDir);
  if (marker.kind === "stream") {
    // The staged database remains the source until placement finishes.
    await rm(attachmentPath(deps.stateDir, STREAM_PLACEMENT), { force: true });
    await requireLiveCopySpace(attachmentPath(deps.stateDir, STREAM_DB), deps.statfs);
  }
  if (context !== undefined && operation !== undefined) {
    const validation = {
      ...deps,
      environment,
      modules: ALL_MODULES,
      stagingDir: join(deps.stateDir, RESTORE_STAGING_DIR),
    };
    const copy =
      marker.kind === "stream"
        ? await (async () => {
            const parent = join(deps.stateDir, SCRATCH_DIR);
            await mkdir(parent, { recursive: true, mode: 0o700 });
            const directory = await mkdtemp(join(parent, RESTORE_ENTRY_PREFIX));
            const discard = () => rm(directory, { recursive: true, force: true });
            try {
              const databasePath = join(directory, VENUE_FILE);
              await copyFile(attachmentPath(deps.stateDir, STREAM_DB), databasePath);
              const validated = await validateDatabaseEntries(
                unpackArchive(await readFile(attachmentPath(deps.stateDir, STREAM_ENTRIES))),
                databasePath,
                validation,
              );
              return { ...validated, discard };
            } catch (error) {
              await discard();
              throw error;
            }
          })()
        : await validateArtifactFile({
            ...validation,
            archiveKey,
            artifactPath: attachmentPath(deps.stateDir, ARTIFACT),
            recoveryKey: await readFile(attachmentPath(deps.stateDir, KEY), "utf8"),
            openedRecovery,
          });
    try {
      withModuleOperations = await createRecoveryEntryRunner({
        ...validation,
        copy,
        operation,
        secret,
        context,
      });
    } finally {
      await copy.discard();
    }
  }
  const common = {
    statfs: deps.statfs,
    successorGone: context?.successorGone,
    useStagedDiskRoot: !marker.managedCloud,
    venueDir: deps.venueDir,
    stateDir: deps.stateDir,
    stagingDir: join(deps.stateDir, RESTORE_STAGING_DIR),
    migrationsRoot: deps.migrationsRoot,
    modules: ALL_MODULES,
    environment,
    log: deps.log,
    retireRestoreDiskKey: marker.managedCloud ? undefined : deps.retireRestoreDiskKey,
    ...(withModuleOperations === undefined ? {} : { withModuleOperations }),
    recordFirstStart: (source: "archive" | "stream") =>
      saveRecord({ ...record, firstStart: { source } }),
    clearFirstStart: () => saveRecord({ ...record, firstStart: undefined }),
    beforeDatabaseMove: () => saveRecord({ ...record, phase: "placing" }),
  };
  let run: () => Promise<void>;
  if (marker.kind === "stream") {
    const packed = await readFile(attachmentPath(deps.stateDir, STREAM_ENTRIES));
    const databasePath = attachmentPath(deps.stateDir, STREAM_PLACEMENT);
    await copyFile(attachmentPath(deps.stateDir, STREAM_DB), databasePath);
    await chmod(databasePath, 0o600);
    run = () =>
      restoreStream({
        ...common,
        databasePath,
        entries: unpackArchive(packed),
      });
  } else {
    const recoveryKey = await readFile(attachmentPath(deps.stateDir, KEY), "utf8");
    run = () =>
      restore({
        ...common,
        artifactPath: attachmentPath(deps.stateDir, ARTIFACT),
        recoveryKey,
        openedRecovery,
        archiveKey,
        ...(marker.managedCloud
          ? { managedCloud: marker.managedCloud as { requestId: string; pointId: string } }
          : {}),
        ...(snapshot === undefined
          ? {}
          : {
              snapshotVerification: snapshot.verification,
              snapshotRequestKey: snapshot.publicKey,
            }),
      });
  }
  await run();
  if (managedCloud) await deps.onManagedCloudRestored?.(managedCloud, environment);
  const operationPath = join(deps.stateDir, SETUP_OPERATION);
  const removed = await unlink(operationPath).then(
    () => true,
    (error: unknown) => {
      if (errnoOf(error) === "ENOENT") return false;
      throw error;
    },
  );
  if (removed) await syncFolderHolding(operationPath);
  await saveRecord({
    version: 1,
    phase: "first-start",
    firstStart: record.firstStart ?? {
      source: flow.request?.kind === "stream" ? "stream" : "archive",
    },
  });
  await dropAttachments(deps.stateDir);
  return true;
}

async function readOpenedArchiveRecovery(
  stateDir: string,
): Promise<OpenedArchiveRecovery | undefined> {
  const packed = await readFile(attachmentPath(stateDir, STREAM_ENTRIES)).catch(
    (error: unknown) => {
      if (errnoOf(error) !== "ENOENT") throw error;
    },
  );
  if (packed === undefined) return undefined;
  const [binding, ...entries] = unpackArchive(packed);
  if (binding?.name !== "source-id")
    throw new AppError("backup.artifact_invalid", { reason: "staged_source_changed" });
  return { sourceId: Buffer.from(binding.bytes).toString("utf8"), entries };
}

/** Refuses an `authority` that is not the copy's current master key here, before the restart, as
 * well as at the staged restore's start. */
async function readStagingChecks(
  databasePath: string,
  authority?: Uint8Array,
): Promise<StagingChecks> {
  const opened = await openBackupQuery(databasePath);
  try {
    const current = await readCurrentMasterKeyCheck(opened.query);
    if (
      authority !== undefined &&
      (current === null || !authorityKeyMatches(authority, current.checkValue))
    )
      throw wrongMasterKey(current?.name);
    return {
      adminVerifiers: await adminVerifiersIn(opened.query),
      masterKeyName: current?.name ?? null,
    };
  } finally {
    await opened.close();
  }
}

/** The name staged beside the master key's authority key, if any; an unreadable record names none. */
export async function readStagedMasterKeyName(stateDir: string): Promise<string | undefined> {
  try {
    const name = (await readRestoreFlow(stateDir))?.request?.masterKeyName;
    return typeof name === "string" ? name : undefined;
  } catch {
    return undefined;
  }
}

export async function readRestoreAdminVerifiers(databasePath: string): Promise<readonly string[]> {
  if (venuePageRisk(databasePath))
    throw new AppError("provisioning.database_unreachable", { attempts: 0 });
  const opened = await openBackupQuery(databasePath);
  try {
    return await adminVerifiersIn(opened.query);
  } finally {
    await opened.close();
  }
}

async function adminVerifiersIn(query: BackupQuery): Promise<readonly string[]> {
  const hashes: string[] = [];
  for (const person of await listAdminHolders(query, { status: "active" })) {
    if (person.passwordHash !== null && person.passwordHash !== "")
      hashes.push(person.passwordHash);
  }
  // An unfinished flow without a password cannot offer authenticated discard.
  if (hashes.length === 0) throw new AppError("restore.administrator_password_missing", {});
  return hashes;
}

/** The setup page's checks on an archive before staging it, `authority` (the typed master key's
 * authority key) included; answers what staging keeps of it. */
export async function validateArchiveForStaging(
  candidate: ArchiveRequest<RestoreTarget>,
  deps: Pick<ValidationDeps, "stateDir" | "migrationsRoot" | "modules"> &
    Omit<Parameters<typeof refuseIfArchiveSourceLive>[0], "validated"> &
    Pick<PlacementDeps, "enrolRestoreDiskKey" | "statfs"> & { venueDir?: string },
  authority: Buffer | undefined,
): Promise<StagingChecks & { environment: DeploymentEnvironment }> {
  const validation = {
    recoveryKey: candidate.recoveryKey,
    masterKey: candidate.masterKey,
    stateDir: deps.stateDir,
    stagingDir: join(deps.stateDir, RESTORE_STAGING_DIR),
    migrationsRoot: deps.migrationsRoot,
    modules: deps.modules,
    environment: candidate.environment,
  };
  const validated =
    candidate.kind === "archive-file"
      ? await validateArtifactFile({ ...validation, artifactPath: candidate.artifactPath })
      : await validateArtifact({ ...validation, artifact: candidate.artifact });
  try {
    if (
      candidate.kind === "archive-file" &&
      candidate.selectedSourceId !== undefined &&
      validated.sourceId !== candidate.selectedSourceId
    )
      throw new AppError("restore.copy_changed", {});
    await assertArchiveNotAhead(validated, deps);
    await refuseIfArchiveSourceLive({ ...deps, validated });
    const checks = await readStagingChecks(validated.databasePath, authority);
    if (deps.venueDir !== undefined)
      await requireSuccessorGone(
        { ...deps, venueDir: deps.venueDir },
        readArtifactIdentity(validated.secretEntries).node.nodeId,
        candidate.recoveryContext?.successorGone === true,
      );
    await requireRestoreSpace(deps, validated, { working: validation.stagingDir });
    if (candidate.kind === "archive-file") candidate.signal?.throwIfAborted();
    const diskRoot = candidate.managedCloud
      ? undefined
      : await deps.enrolRestoreDiskKey?.(validated);
    return {
      ...checks,
      openedRecovery: validated.openedRecovery,
      diskRoot,
      environment: validated.manifest.environment,
    };
  } finally {
    await validated.discard();
  }
}

export async function clearRestorePlacement(
  deps: Pick<StagedRestoreDeps, "stateDir" | "venueDir">,
): Promise<void> {
  await removeReplacedResetMarker(deps.stateDir);
  await wipeVenueDatabases(deps.venueDir, deps.stateDir);
  for (const name of [VENUE_FILE, NODE_FILE])
    await rm(join(deps.venueDir, `${name}${INCOMING_SUFFIX}`), { force: true });
  await syncFolderHolding(join(deps.venueDir, VENUE_FILE));
  await restorePreviousIdentity(deps.stateDir);
}

export async function restorePreviousIdentity(stateDir: string): Promise<void> {
  const identity = join(stateDir, TRADING_ENV_FILE);
  try {
    await rename(`${identity}${TRADING_ENV_REPLACED_SUFFIX}`, identity);
    await syncFolderHolding(identity);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
