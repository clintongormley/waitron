import { readRestoreFlow } from "./restore-flow.js";
import { AppError } from "@waitron/shared";
import { MAX_CLOUD_ARCHIVE_BYTES } from "./cloud-backup-limits.js";
import { mkdirDurable, writeFileDurable } from "@waitron/provisioning";
import type { RestoreTarget } from "./restore-gate.js";
import { CLOUD_DIR, CLOUD_RECOVERY_FILE } from "@waitron/store";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { currentBackupVerificationTarget } from "./backup-verification-target.js";
import type { DeploymentEnvironment } from "./config.js";
import {
  validateBackupVerificationTarget,
  parseBackupVerificationJson,
  type BackupVerificationTarget,
} from "./backup-verification-protocol.js";

export interface SnapshotRecoveryVerification {
  protocol: "backup-data-restore/v1";
  target: BackupVerificationTarget;
  policyDigest: string;
  requestDigest: string;
  archiveSha256: string;
  archiveBytes: number;
  pointId: string;
}
interface RecoveryIdentity {
  origin: string;
  environment: RestoreTarget;
  requestId: string;
  publicKey: string;
  privateKey: string;
  code: string;
  expiresAt?: string;
  pointId?: string;
  phase?: "staged" | "restored" | "reported";
}
export type SavedCloudRecoveryState = RecoveryIdentity &
  (
    | { version: 1 }
    | {
        version: 2;
        protocol: "backup-data-restore/v1";
        target: BackupVerificationTarget;
        // Null signs the live opt-in even before selection or when choosing a snapshot.
        live?: null | { venueId: string; sourceNodeId: string; recoverableAt: string };
        snapshotVerification?: SnapshotRecoveryVerification;
      }
  );
export function cloudRecoveryUnavailable(): never {
  throw new Error("Cloud recovery is unavailable. Try again.");
}
export class SnapshotPlacementRefused extends Error {
  constructor() {
    super("Cloud recovery is unavailable. Try again.");
  }
}
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const date = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
function keys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  if (
    required.some((k) => !Object.hasOwn(value, k)) ||
    Object.keys(value).some((k) => !required.includes(k) && !optional.includes(k))
  )
    cloudRecoveryUnavailable();
}
export function snapshotRecoveryTarget(value: unknown): BackupVerificationTarget {
  try {
    const target = validateBackupVerificationTarget(value);
    // The saved approval contains both the requested and verified target.
    if (Buffer.byteLength(JSON.stringify(target)) > 30000) cloudRecoveryUnavailable();
    return target;
  } catch {
    return cloudRecoveryUnavailable();
  }
}
export function readSnapshotRecoveryVerification(value: unknown): SnapshotRecoveryVerification {
  if (!record(value)) cloudRecoveryUnavailable();
  keys(value, [
    "protocol",
    "target",
    "policyDigest",
    "requestDigest",
    "archiveSha256",
    "archiveBytes",
    "pointId",
  ]);
  const target = snapshotRecoveryTarget(value.target);
  if (
    value.protocol !== "backup-data-restore/v1" ||
    value.policyDigest !== target.policyDigest ||
    !hash(value.requestDigest) ||
    !hash(value.archiveSha256) ||
    !uuid(value.pointId) ||
    typeof value.archiveBytes !== "number" ||
    !Number.isSafeInteger(value.archiveBytes) ||
    value.archiveBytes < 1 ||
    value.archiveBytes > MAX_CLOUD_ARCHIVE_BYTES
  )
    cloudRecoveryUnavailable();
  return Object.freeze({
    protocol: "backup-data-restore/v1",
    target,
    policyDigest: target.policyDigest,
    requestDigest: value.requestDigest,
    archiveSha256: value.archiveSha256,
    archiveBytes: value.archiveBytes,
    pointId: value.pointId,
  });
}
/**
 * Whether `box` can take a copy `checker` checked. The build names in `runtime` are not compared.
 * A module's checks (`policyDigest`) name its tables, so they may change with its number.
 */
function takesCopyCheckedBy(
  box: BackupVerificationTarget,
  checker: BackupVerificationTarget,
): boolean {
  return checker.modules.every((checked) => {
    const own = box.modules.find((module) => module.name === checked.name);
    return (
      own !== undefined &&
      own.packageVersion === checked.packageVersion &&
      own.migrationTable === checked.migrationTable &&
      own.semanticsVersion === checked.semanticsVersion &&
      isDeepStrictEqual(own.requires, checked.requires) &&
      (own.schema > checked.schema ||
        (own.schema === checked.schema &&
          own.migrationDigest === checked.migrationDigest &&
          own.policyDigest === checked.policyDigest))
    );
  });
}
export function assertSnapshotRecoveryTarget(
  verification: SnapshotRecoveryVerification,
  current: BackupVerificationTarget,
): void {
  const admitted = readSnapshotRecoveryVerification(verification);
  if (!takesCopyCheckedBy(snapshotRecoveryTarget(current), admitted.target))
    cloudRecoveryUnavailable();
}
/** Only the build that made the request may stage or place the copy, whoever checked it. */
function assertRequestedByThisBuild(requested: BackupVerificationTarget): void {
  let digest: string;
  try {
    digest = currentBackupVerificationTarget().digest;
  } catch {
    return cloudRecoveryUnavailable();
  }
  if (requested.digest !== digest) cloudRecoveryUnavailable();
}
export function sameSnapshotRecoveryVerification(
  a: SnapshotRecoveryVerification,
  b: SnapshotRecoveryVerification,
): boolean {
  return (
    a.protocol === b.protocol &&
    a.pointId === b.pointId &&
    a.archiveSha256 === b.archiveSha256 &&
    a.archiveBytes === b.archiveBytes &&
    a.requestDigest === b.requestDigest &&
    a.target.digest === b.target.digest &&
    a.policyDigest === b.policyDigest
  );
}
export async function readSnapshotRecoveryBinding(
  stateDir: string,
  input: {
    environment: unknown;
    managedCloud?: { requestId: string; pointId: string };
    snapshotVerification?: SnapshotRecoveryVerification;
  },
): Promise<
  | {
      verification: SnapshotRecoveryVerification;
      publicKey: string;
      bindEnvironment: (environment: DeploymentEnvironment) => Promise<void>;
    }
  | undefined
> {
  if (input.snapshotVerification === undefined) {
    try {
      const path = join(stateDir, CLOUD_RECOVERY_FILE);
      const info = await lstat(path);
      if (!info.isFile() || info.size > 65536) cloudRecoveryUnavailable();
      const raw = await readFile(path, "utf8");
      const cached = parseBackupVerificationJson(raw, 65536);
      // A recognised v1 cache carries no target approval; its key cannot bind a local restore.
      if (
        Buffer.byteLength(raw) <= 8192 &&
        record(cached) &&
        cached.version === 1 &&
        !["protocol", "target", "snapshotVerification", "live"].some((key) =>
          Object.hasOwn(cached, key),
        )
      )
        return undefined;
    } catch (error) {
      if (record(error) && error.code === "ENOENT") return undefined;
      return cloudRecoveryUnavailable();
    }
  }
  const state = await readCloudRecoveryState(stateDir);
  if (state?.version !== 2 && input.snapshotVerification === undefined) return undefined;
  if (
    state?.pointId === undefined &&
    input.snapshotVerification === undefined &&
    input.managedCloud === undefined
  )
    return undefined;
  if (state?.version !== 2 || !input.snapshotVerification || !input.managedCloud)
    cloudRecoveryUnavailable();
  if (!record(input.managedCloud)) cloudRecoveryUnavailable();
  keys(input.managedCloud, ["requestId", "pointId"]);
  const verification = readSnapshotRecoveryVerification(input.snapshotVerification);
  if (
    !state.snapshotVerification ||
    state.environment !== input.environment ||
    state.requestId !== input.managedCloud.requestId ||
    state.pointId !== input.managedCloud.pointId ||
    verification.pointId !== state.pointId ||
    !sameSnapshotRecoveryVerification(state.snapshotVerification, verification)
  )
    cloudRecoveryUnavailable();
  assertRequestedByThisBuild(state.target);
  return {
    verification,
    publicKey: state.publicKey,
    async bindEnvironment(environment) {
      if (state.environment !== "copy" || state.phase !== "staged") cloudRecoveryUnavailable();
      await saveCloudRecoveryState(stateDir, { ...state, environment });
    },
  };
}
export function assertSnapshotRecoveryArchive(
  verification: SnapshotRecoveryVerification,
  sha256: string | undefined,
  bytes: number | undefined,
): void {
  if (verification.archiveSha256 !== sha256 || verification.archiveBytes !== bytes)
    cloudRecoveryUnavailable();
}
export async function saveCloudRecoveryState(stateDir: string, value: SavedCloudRecoveryState) {
  const raw = JSON.stringify(value);
  if (value.version === 2 && Buffer.byteLength(raw) > 65536) cloudRecoveryUnavailable();
  await mkdirDurable(join(stateDir, CLOUD_DIR), 0o700);
  await writeFileDurable(join(stateDir, CLOUD_RECOVERY_FILE), raw, 0o600);
}
export async function readCloudRecoveryState(
  stateDir: string,
): Promise<SavedCloudRecoveryState | undefined> {
  try {
    const path = join(stateDir, CLOUD_RECOVERY_FILE);
    const info = await lstat(path);
    if (!info.isFile() || info.size > 65536 || info.mode & 0o077) cloudRecoveryUnavailable();
    const raw = await readFile(path, "utf8");
    const value: unknown = JSON.parse(raw);
    if (
      !record(value) ||
      (value.version !== 1 && value.version !== 2) ||
      (value.version === 1 && Buffer.byteLength(raw) > 8192) ||
      typeof value.origin !== "string" ||
      (value.environment !== "preproduction" &&
        (value.version !== 2 ||
          (value.environment !== "production" && value.environment !== "copy"))) ||
      !uuid(value.requestId) ||
      typeof value.code !== "string" ||
      !/^\d{8}$/.test(value.code) ||
      typeof value.publicKey !== "string" ||
      typeof value.privateKey !== "string"
    )
      cloudRecoveryUnavailable();
    const live = value.live;
    if (live !== undefined && live !== null) {
      if (!record(live)) cloudRecoveryUnavailable();
      keys(live, ["venueId", "sourceNodeId", "recoverableAt"]);
      if (
        value.version !== 2 ||
        !uuid(live.venueId) ||
        !uuid(live.sourceNodeId) ||
        !date(live.recoverableAt) ||
        !hash(value.pointId) ||
        value.snapshotVerification !== undefined
      )
        cloudRecoveryUnavailable();
    }
    const privateKey = createPrivateKey({
      key: Buffer.from(value.privateKey, "base64url"),
      format: "der",
      type: "pkcs8",
    });
    if (
      privateKey.asymmetricKeyType !== "ed25519" ||
      createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64url") !==
        value.publicKey ||
      (value.expiresAt !== undefined && !date(value.expiresAt)) ||
      (!live && value.pointId !== undefined && !uuid(value.pointId)) ||
      (value.phase !== undefined &&
        (typeof value.phase !== "string" ||
          !["staged", "restored", "reported"].includes(value.phase)))
    )
      cloudRecoveryUnavailable();
    if (value.version === 1) {
      if (
        ["target", "protocol", "snapshotVerification", "live"].some((key) =>
          Object.hasOwn(value, key),
        )
      )
        cloudRecoveryUnavailable();
      return value as unknown as SavedCloudRecoveryState;
    }
    parseBackupVerificationJson(raw, 65536);
    keys(
      value,
      [
        "version",
        "origin",
        "environment",
        "requestId",
        "publicKey",
        "privateKey",
        "code",
        "protocol",
        "target",
      ],
      ["expiresAt", "pointId", "phase", "snapshotVerification", "live"],
    );
    if (value.protocol !== "backup-data-restore/v1") cloudRecoveryUnavailable();
    const target = snapshotRecoveryTarget(value.target);
    const verification =
      value.snapshotVerification === undefined
        ? undefined
        : readSnapshotRecoveryVerification(value.snapshotVerification);
    if (
      (!live && value.pointId !== undefined && verification === undefined) ||
      (value.phase !== undefined && value.pointId === undefined) ||
      (verification !== undefined &&
        (verification.pointId !== value.pointId ||
          !takesCopyCheckedBy(target, verification.target)))
    )
      cloudRecoveryUnavailable();
    return {
      ...value,
      target,
      ...(verification === undefined ? {} : { snapshotVerification: verification }),
    } as unknown as SavedCloudRecoveryState;
  } catch (error) {
    if (record(error) && error.code === "ENOENT") return undefined;
    return cloudRecoveryUnavailable();
  }
}
export async function readSavedSnapshotRecoveryTarget(stateDir: string): Promise<{
  requestId: string;
  pointId: string | undefined;
  target: BackupVerificationTarget;
} | null> {
  const state = await readCloudRecoveryState(stateDir);
  return state?.version === 2 && !state.live
    ? { requestId: state.requestId, pointId: state.pointId, target: state.target }
    : null;
}

export function approvedResult(result: unknown) {
  if (
    !record(result) ||
    !date(result.operationExpiresAt) ||
    Date.parse(result.operationExpiresAt) <= Date.now()
  )
    throw new AppError("cloud.unavailable", {});
  return { reply: result, deadline: result.operationExpiresAt };
}

export function recoveryMonths(rows: unknown, venueId: string, points: { id: string }[]) {
  if (rows === undefined) return {};
  const ids = new Set(points.map((p) => p.id));
  if (!Array.isArray(rows) || rows.length + points.length > 50 || ids.size !== points.length)
    throw new AppError("cloud.unavailable", {});
  const monthsToCheck = rows.map((row: unknown) => {
    if (
      !record(row) ||
      !uuid(row.id) ||
      ids.has(row.id) ||
      row.venueId !== venueId ||
      !date(row.capturedAt) ||
      (row.status !== "unchecked" &&
        row.status !== "checking" &&
        row.status !== "failed" &&
        row.status !== "damaged")
    )
      throw new AppError("cloud.unavailable", {});
    ids.add(row.id);
    return { id: row.id, venueId, capturedAt: row.capturedAt, status: row.status } as const;
  });
  return { monthsToCheck };
}

export function livePoint(source: unknown, venueId: string) {
  if (
    !record(source) ||
    source.kind !== "continuous" ||
    !uuid(source.sourceNodeId) ||
    !date(source.recoverableAt) ||
    !hash(source.sourceDigest)
  )
    throw new AppError("cloud.unavailable", {});
  return {
    summary: {
      kind: "continuous" as const,
      id: source.sourceDigest,
      venueId,
      capturedAt: source.recoverableAt,
      modules: {},
    },
    live: { venueId, sourceNodeId: source.sourceNodeId, recoverableAt: source.recoverableAt },
  };
}

export async function checkLiveRecoveryBinding(
  stateDir: string,
  binding: { requestId: string; pointId: string },
  environment: unknown,
  reviewed: unknown,
  actual: string,
  bind?: DeploymentEnvironment,
) {
  if (reviewed !== actual) throw new AppError("restore.copy_changed", {});
  const state = await readCloudRecoveryState(stateDir);
  if (
    state?.version !== 2 ||
    !state.live ||
    state.environment !== environment ||
    state.requestId !== binding.requestId ||
    state.pointId !== binding.pointId ||
    !state.phase
  )
    cloudRecoveryUnavailable();
  assertRequestedByThisBuild(state.target);
  if (environment === "copy") {
    if (!bind || state.phase !== "staged") cloudRecoveryUnavailable();
    await saveCloudRecoveryState(stateDir, { ...state, environment: bind });
  }
}

export async function stageCloudRecovery<T>(
  stateDir: string,
  state: SavedCloudRecoveryState,
  stage: () => Promise<T>,
): Promise<T> {
  const binding = { requestId: state.requestId, pointId: state.pointId };
  try {
    // A published restore needs its mark even if setup stops before stage returns.
    state.phase = "staged";
    await saveCloudRecoveryState(stateDir, state);
    return await stage();
  } catch (error) {
    const saved = await readRestoreFlow(stateDir).then(
      (flow) => isDeepStrictEqual(flow?.request?.managedCloud, binding),
      () => true,
    );
    if (!saved) {
      delete state.phase;
      await saveCloudRecoveryState(stateDir, state).catch(() => undefined);
    }
    throw error;
  }
}
