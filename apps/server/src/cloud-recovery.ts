import { liveAccess } from "./cloud-recovery-live.js";
import type { PrepareStreamDeps } from "./restore-stream.js";
import { readCloudResponseBytes, signCloudPayload } from "./cloud-signed-request.js";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import { generateKeyPairSync, randomInt, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, rm, stat, type FileHandle } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { isDeepStrictEqual } from "node:util";
import { AppError } from "@waitron/shared";
import { Agent } from "node:https";
import { join } from "node:path";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import {
  parseBackupVerificationJson,
  type BackupVerificationTarget,
} from "./backup-verification-protocol.js";
import { currentBackupVerificationTarget } from "./backup-verification-target.js";
import {
  assertSnapshotRecoveryTarget,
  cloudRecoveryUnavailable as refuseLocally,
  approvedResult,
  recoveryMonths,
  livePoint,
  readCloudRecoveryState,
  saveCloudRecoveryState,
  stageCloudRecovery,
  readSnapshotRecoveryVerification,
  sameSnapshotRecoveryVerification,
  snapshotRecoveryTarget,
  type SavedCloudRecoveryState as SavedState,
  type SnapshotRecoveryVerification,
} from "./cloud-recovery-v2.js";
import {
  MAX_CLOUD_ARCHIVE_BYTES,
  CLOUD_GRANT_MARGIN_MS,
  watchCloudTransfer,
} from "./cloud-backup-limits.js";
import { errnoOf } from "./errno.js";
import { freeBytes } from "./free-bytes.js";
import { recoveryArchiveFileSourceId } from "./recovery-source.js";
import { ARCHIVE_DOWNLOAD_PREFIX, RESTORE_STAGING_DIR } from "./restore-staging-dirs.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import type { DeploymentEnvironment } from "./config.js";
import type { RestoreTarget } from "./restore-gate.js";
import type { ArchiveFileRestoreRequest } from "./restore-request.js";
import "./errors.js";

const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const validDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
class ExpiredRequest extends Error {}
class ConnectionFailure extends Error {}
class SelectionRequired extends Error {}
type SelectionNotice = "stale" | "fixed" | "approve_again";
class SelectionRefusal extends Error {
  constructor(readonly notice: SelectionNotice | "awaiting_owner") {
    super(notice);
  }
}
type RecoveryAction = "start" | "status" | "info" | "read" | "restored" | "points" | "select";
function unavailable(): never {
  throw new AppError("cloud.unavailable", {});
}
function conflict(): never {
  throw new AppError("setup.operation_conflict", {});
}

export interface CloudRecoveryPoint {
  id: string;
  venueId: string;
  capturedAt: string;
  modules: Record<string, number>;
  digest: string;
  size: number;
  objectKey: string;
  verification: "verified";
  kind: "snapshot";
  retention?: "daily" | "weekly" | "monthly";
  deleting: false;
  deletedAt: null;
}
export interface CloudRecoveryView {
  monthsToCheck?: ReturnType<typeof recoveryMonths>["monthsToCheck"];
  checking?: string;
  version?: 2;
  requestId: string;
  code: string;
  openCloudUrl: string;
  expiresAt: string;
  state: "awaiting_owner" | "approved" | "expired";
  point?: PointSummary;
  points?: PointSummary[];
  selectionNotice?: SelectionNotice;
}
type PointSummary = Pick<CloudRecoveryPoint, "id" | "venueId" | "capturedAt" | "modules"> & {
  kind?: "continuous" | "weekly" | "monthly";
};
function pointSummary(p: CloudRecoveryPoint | PointSummary): PointSummary {
  const { id, venueId, capturedAt, modules } = p;
  const kind = p.kind === "snapshot" ? p.retention : p.kind;
  return {
    id,
    venueId,
    capturedAt,
    modules,
    ...(kind === "continuous" || kind === "weekly" || kind === "monthly" ? { kind } : {}),
  };
}
interface Grant {
  point: CloudRecoveryPoint;
  location: { endpoint: string; bucket: string; region: string };
  credentials: { accessKeyId: string; secretAccessKey: string; sessionToken: string };
  recoveryKey: string;
  expiresAt: string;
  operationExpiresAt: string;
}
export interface CloudRecoveryOptions<E extends RestoreTarget = DeploymentEnvironment> {
  stateDir: string;
  origin: string;
  environment: E;
  fetch?: typeof fetch;
  storageCa?: string;
  snapshotProtocol?: 2;
  live?: boolean;
  target?: () => BackupVerificationTarget;
  download?: (grant: Grant, artifactPath: string) => Promise<void>;
}

export async function reportSavedCloudRestore(
  options: Pick<CloudRecoveryOptions, "stateDir" | "origin" | "environment" | "fetch">,
): Promise<void> {
  const state = await readCloudRecoveryState(options.stateDir);
  if (!state) return;
  let target: BackupVerificationTarget | undefined;
  const protocol =
    state?.version === 2
      ? {
          snapshotProtocol: 2 as const,
          target: () => (target ??= currentBackupVerificationTarget()),
        }
      : {};
  await createCloudRecoveryClient({ ...options, ...protocol }).reportRestored();
}

function point(value: unknown): CloudRecoveryPoint {
  if (
    !record(value) ||
    !uuid(value.id) ||
    !uuid(value.venueId) ||
    !validDate(value.capturedAt) ||
    value.kind !== "snapshot" ||
    value.verification !== "verified" ||
    value.deleting !== false ||
    value.deletedAt !== null ||
    value.objectKey !== `snapshots/${value.id}` ||
    typeof value.digest !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.digest) ||
    !Number.isSafeInteger(value.size) ||
    Number(value.size) < 1 ||
    Number(value.size) > MAX_CLOUD_ARCHIVE_BYTES ||
    !record(value.modules) ||
    Object.values(value.modules).some((v) => !Number.isSafeInteger(v) || Number(v) < 0)
  )
    unavailable();
  return value as unknown as CloudRecoveryPoint;
}
async function downloadArchive(
  grant: Grant,
  artifactPath: string,
  ca?: string,
  stop?: AbortSignal,
): Promise<void> {
  let client: S3Client | undefined;
  const transfer = watchCloudTransfer(stop);
  let file: FileHandle | undefined;
  // Only this box's own file sets it: errors from storage carry errno codes too.
  let localFailure: unknown;
  const local = (error: unknown): never => {
    localFailure = error;
    throw error;
  };
  try {
    const url = new URL(grant.location.endpoint);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !grant.location.bucket ||
      !grant.location.region ||
      !grant.credentials.accessKeyId ||
      !grant.credentials.secretAccessKey ||
      !grant.credentials.sessionToken
    )
      unavailable();
    if (Date.parse(grant.expiresAt) - Date.now() <= CLOUD_GRANT_MARGIN_MS) unavailable();
    client = new S3Client({
      endpoint: grant.location.endpoint,
      region: grant.location.region,
      credentials: grant.credentials,
      forcePathStyle: true,
      maxAttempts: 1,
      requestHandler: { httpsAgent: new Agent({ ca, rejectUnauthorized: true }) },
    });
    const { signal } = transfer;
    signal.throwIfAborted();
    const response = await client.send(
      new GetObjectCommand({ Bucket: grant.location.bucket, Key: grant.point.objectKey }),
      { abortSignal: signal },
    );
    if (response.ContentLength !== grant.point.size || !response.Body) unavailable();
    const destination = (file = await open(artifactPath, "wx", 0o600).catch(local));
    await pipeline(
      response.Body as AsyncIterable<Uint8Array>,
      async function (chunks: AsyncIterable<Uint8Array>) {
        let size = 0;
        for await (const chunk of chunks) {
          transfer.progress();
          size += chunk.length;
          if (size > grant.point.size) unavailable();
          for (let offset = 0; offset < chunk.length;)
            offset += (await destination.write(chunk, offset).catch(local)).bytesWritten;
        }
      },
      { signal },
    );
    file = undefined;
    await destination.close().catch(local);
  } catch {
    if (localFailure === undefined) return unavailable();
    if (["ENOSPC", "EDQUOT"].includes(errnoOf(localFailure) ?? ""))
      throw new AppError("restore.archive_resource_limit", {});
    return refuseLocally();
  } finally {
    transfer.close();
    await file?.close().catch(() => undefined);
    client?.destroy();
  }
}

export interface CloudDownload {
  scratch: string;
  requestId: string;
  point: CloudRecoveryPoint | { id: string };
  verification?: SnapshotRecoveryVerification;
  until: number;
}
export interface CloudDownloadSlot {
  current(): CloudDownload | undefined;
  take(): CloudDownload | undefined;
  keep(file: CloudDownload): Promise<void>;
}

export function createCloudRecoveryClient<E extends RestoreTarget>(
  options: CloudRecoveryOptions<E>,
) {
  if (options.environment !== "preproduction" && options.snapshotProtocol !== 2) refuseLocally();
  const fetchImpl = options.fetch ?? fetch;
  let slot: CloudDownloadSlot | undefined;
  async function discard() {
    const entry = slot?.take();
    if (entry) await rm(entry.scratch, { recursive: true, force: true });
  }
  let active = false;
  async function locked<T>(fn: () => Promise<T>): Promise<T> {
    if (active) refuseLocally();
    active = true;
    const prior = slot?.current();
    try {
      return await fn();
    } catch (error) {
      if (error instanceof ConnectionFailure) return unavailable();
      if (
        prior &&
        !prior.verification &&
        !(
          error instanceof AppError &&
          [
            "cloud.unavailable",
            "restore.copy_changed",
            "restore.stream_source_live",
            "restore.stream_pointer_unverified",
            "setup.operation_conflict",
          ].includes(error.code)
        )
      )
        throw error;
      if (slot?.current() === prior) await discard().catch(() => {});
      throw error;
    } finally {
      active = false;
    }
  }
  function currentTarget(): BackupVerificationTarget {
    try {
      if (!options.target || options.snapshotProtocol !== 2) refuseLocally();
      return snapshotRecoveryTarget(options.target());
    } catch {
      return refuseLocally();
    }
  }
  function assertCurrent(state: SavedState) {
    if (state.version === 2) {
      if (currentTarget().digest !== state.target.digest) refuseLocally();
    } else if (options.snapshotProtocol !== undefined || options.target !== undefined)
      refuseLocally();
  }
  async function read(): Promise<SavedState | undefined> {
    const state = await readCloudRecoveryState(options.stateDir);
    if (
      state &&
      (state.origin !== options.origin ||
        (options.environment !== "copy" && state.environment !== options.environment))
    )
      refuseLocally();
    return state;
  }
  async function readForSetup(): Promise<SavedState | undefined> {
    const state = await read();
    if (state?.phase === "staged") {
      const phase = await readRestoreFlowPhase(options.stateDir);
      if (phase === "unreadable") return refuseLocally();
      if (phase !== "staged" && phase !== "placing") {
        delete state.phase;
        state.environment = options.environment;
        await save(state);
      }
    }
    return state;
  }
  async function save(value: SavedState) {
    await saveCloudRecoveryState(options.stateDir, value);
  }
  function fresh(): SavedState {
    const key = generateKeyPairSync("ed25519");
    const binding =
      options.snapshotProtocol === 2
        ? {
            version: 2 as const,
            protocol: "backup-data-restore/v1" as const,
            target: currentTarget(),
            ...(options.live ? { live: null } : {}),
          }
        : options.target === undefined
          ? { version: 1 as const }
          : refuseLocally();
    return {
      ...binding,
      origin: options.origin,
      environment: options.environment,
      requestId: randomUUID(),
      code: String(randomInt(100000000)).padStart(8, "0"),
      privateKey: key.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
      publicKey: key.publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
    };
  }
  function proof(state: SavedState, action: RecoveryAction, value = "", issuedAt = Date.now()) {
    assertCurrent(state);
    const bytes =
      state.version === 2
        ? Buffer.from(
            JSON.stringify(
              action === "start" || action === "status"
                ? [
                    "waitron-cloud-recovery-request-v2",
                    options.origin,
                    state.requestId,
                    action,
                    state.publicKey,
                    state.code,
                    state.target.digest,
                    issuedAt,
                    ...(state.live !== undefined ? ["live"] : []),
                  ]
                : [
                    "waitron-cloud-recovery-v2",
                    options.origin,
                    state.requestId,
                    action,
                    value,
                    state.target.digest,
                    issuedAt,
                  ],
            ),
          )
        : Buffer.from(
            JSON.stringify(
              action === "start" || action === "status"
                ? [
                    "waitron-cloud-recovery-request-v1",
                    options.origin,
                    state.requestId,
                    action,
                    state.publicKey,
                    state.code,
                    issuedAt,
                  ]
                : [
                    "waitron-cloud-recovery-v1",
                    options.origin,
                    state.requestId,
                    action,
                    value,
                    issuedAt,
                  ],
            ),
          );
    return {
      payload: bytes.toString("base64url"),
      signature: signCloudPayload(bytes, state.privateKey),
    };
  }
  async function post(
    state: SavedState,
    action: RecoveryAction,
    value = "",
    issuedAt = Date.now(),
  ): Promise<unknown> {
    let body: string;
    try {
      body = JSON.stringify(
        state.version === 2
          ? {
              version: 2,
              ...(action === "start" || action === "status" ? {} : { id: state.requestId }),
              target: state.target,
              ...proof(state, action, value, issuedAt),
            }
          : action === "start" || action === "status"
            ? proof(state, action)
            : { id: state.requestId, ...proof(state, action, value) },
      );
    } catch {
      return refuseLocally();
    }
    const choosing = action === "points" || action === "select";
    const checkingInitialChoice = state.version === 2 && action === "info" && !state.pointId;
    const send = () =>
      fetchImpl(`${options.origin}/api/recovery/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(30_000),
      });
    let result: unknown;
    try {
      const response = await (action === "select" ? send().catch(send) : send()).catch(() => {
        throw new ConnectionFailure();
      });
      if (response.status >= 500 || response.status === 408 || response.status === 429)
        throw new ConnectionFailure();
      if (response.status === 410 && (choosing || action === "status" || action === "info"))
        throw new ExpiredRequest();
      if (!response.ok && !choosing && !checkingInitialChoice) unavailable();
      const replyBytes = await readCloudResponseBytes(
        response,
        state.version === 2 ? 65536 : 16384,
      ).catch(() => {
        throw new ConnectionFailure();
      });
      const raw = replyBytes.toString();
      result = state.version === 2 ? parseBackupVerificationJson(raw, 65536) : JSON.parse(raw);
      if (!response.ok) {
        const code = record(result) ? result.error : undefined;
        if (checkingInitialChoice && response.status === 409 && code === "selection_required")
          throw new SelectionRequired();
        if (choosing && response.status === 409 && code === "approval_required")
          throw new SelectionRefusal("awaiting_owner");
        if (action === "select") {
          if (response.status === 400 && code === "invalid_input")
            throw new SelectionRefusal("stale");
          if (response.status === 403 && code === "proof_required")
            throw new SelectionRefusal("approve_again");
          if (response.status === 409 && code === "conflict") throw new SelectionRefusal("fixed");
        }
        unavailable();
      }
      if (state.version === 2 && (!record(result) || result.version !== 2)) unavailable();
    } catch (error) {
      if (
        error instanceof ConnectionFailure ||
        error instanceof ExpiredRequest ||
        error instanceof SelectionRequired ||
        error instanceof SelectionRefusal
      )
        throw error;
      return unavailable();
    }
    assertCurrent(state);
    return result;
  }
  function view(
    state: SavedState,
    mode: CloudRecoveryView["state"],
    p?: PointSummary | CloudRecoveryPoint,
    deadline?: string,
  ): CloudRecoveryView {
    return {
      ...(state.version === 2 ? { version: state.version } : {}),
      requestId: state.requestId,
      code: state.code,
      openCloudUrl: `${options.origin}/recover#request=${state.requestId}`,
      expiresAt: deadline ?? state.expiresAt ?? new Date(Date.now() + 15 * 60_000).toISOString(),
      state: mode,
      ...(p ? { point: pointSummary(p) } : {}),
    };
  }
  function checkedVerification(
    state: SavedState,
    response: Record<string, unknown>,
    p: CloudRecoveryPoint,
    previous: SnapshotRecoveryVerification | null | undefined = state.version === 2
      ? state.snapshotVerification
      : undefined,
  ): SnapshotRecoveryVerification | undefined {
    if (state.version === 1) return undefined;
    const target = currentTarget();
    let verification: SnapshotRecoveryVerification;
    try {
      verification = readSnapshotRecoveryVerification(response.verification);
      assertSnapshotRecoveryTarget(verification, target);
    } catch {
      return unavailable();
    }
    if (
      verification.pointId !== p.id ||
      verification.archiveSha256 !== p.digest ||
      verification.archiveBytes !== p.size ||
      (previous && !sameSnapshotRecoveryVerification(previous, verification))
    )
      unavailable();
    return verification;
  }
  async function listPoints(state: SavedState): Promise<CloudRecoveryView> {
    try {
      const { reply: result, deadline } = approvedResult(await post(state, "points"));
      if (!uuid(result.venueId) || !Array.isArray(result.points) || result.points.length > 50)
        return unavailable();
      const points = result.points.map(point);
      if (points.some((p) => p.venueId !== result.venueId)) return unavailable();
      const summaries = points.map(pointSummary);
      if (state.version === 2 && state.live !== undefined && result.live !== undefined)
        summaries.unshift(livePoint(result.live, result.venueId).summary);
      summaries.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
      return {
        ...view(state, "approved", undefined, deadline),
        points: summaries,
        ...recoveryMonths(result.monthsToCheck, result.venueId, summaries),
      };
    } catch (error) {
      if (error instanceof ExpiredRequest) return view(state, "expired");
      if (error instanceof SelectionRefusal && error.notice === "awaiting_owner")
        return view(state, "awaiting_owner");
      throw error;
    }
  }

  async function choiceState() {
    const state = await readForSetup();
    if (state?.version !== 2 || state.phase) return refuseLocally();
    return state;
  }
  async function statusOf(state: SavedState, action: "start" | "status") {
    let result: unknown;
    try {
      result = await post(state, action);
    } catch (error) {
      if (!(error instanceof ExpiredRequest)) throw error;
      state.expiresAt ??= new Date().toISOString();
      await save(state);
      return view(state, "expired", undefined, new Date().toISOString());
    }
    if (
      !record(result) ||
      result.requestId !== state.requestId ||
      !validDate(result.expiresAt) ||
      typeof result.state !== "string" ||
      !["awaiting_owner", "approved"].includes(result.state) ||
      result.operationId !== (result.state === "approved" ? state.requestId : null) ||
      (state.expiresAt && state.expiresAt !== result.expiresAt)
    )
      unavailable();
    state.expiresAt = result.expiresAt;
    await save(state);
    if (result.state === "awaiting_owner") return view(state, "awaiting_owner");
    let info: unknown;
    try {
      info = await post(state, "info");
    } catch (error) {
      if (error instanceof SelectionRequired) return view(state, "approved");
      if (state.version === 2 && state.live && !(error instanceof ExpiredRequest)) {
        const list = await listPoints(state);
        if (list.state !== "approved") return list;
        if (!list.points?.some((p) => p.id === state.pointId))
          return { ...list, selectionNotice: "stale" } as const;
      }
      if (error instanceof ExpiredRequest)
        return view(state, "expired", undefined, new Date().toISOString());
      throw error;
    }
    const { reply, deadline } = approvedResult(info);
    const stale = () =>
      ({ ...view(state, "approved", undefined, deadline), selectionNotice: "stale" }) as const;
    if (
      state.version === 2 &&
      state.live !== undefined &&
      record(reply.source) &&
      reply.source.kind === "continuous"
    ) {
      const selected = livePoint(reply.source, state.live?.venueId ?? "");
      if (!state.live || selected.summary.id !== state.pointId) return stale();
      if (!isDeepStrictEqual(selected.live, state.live)) unavailable();
      return view(state, "approved", selected.summary, deadline);
    }
    const p = point(reply.point);
    if (state.pointId && state.pointId !== p.id) {
      if (state.version === 1) return unavailable();
      return stale();
    }
    const verification = checkedVerification(state, reply, p);
    state.pointId = p.id;
    if (state.version === 2) state.snapshotVerification = verification;
    await save(state);
    return view(state, "approved", p, deadline);
  }
  async function approvedInfo(state: SavedState): Promise<unknown> {
    try {
      return await post(state, "info");
    } catch (error) {
      if (error instanceof ExpiredRequest) conflict();
      throw error;
    }
  }
  async function withSelectedArchive<T>(
    expectedPointId: string,
    use: (request: ArchiveFileRestoreRequest<E>, state: SavedState) => Promise<T>,
    stop?: AbortSignal,
  ): Promise<T> {
    if (stop?.aborted) unavailable();
    const state = await readForSetup();
    if (!state || state.phase) refuseLocally();
    const current = await statusOf(state, "status");
    if (current.selectionNotice === "stale") unavailable();
    if (current.state !== "approved" || !current.point || expectedPointId !== current.point.id)
      conflict();
    const info = await approvedInfo(state);
    if (!record(info)) unavailable();
    const p = point(info.point);
    if (
      p.id !== current.point.id ||
      state.pointId !== p.id ||
      !validDate(info.operationExpiresAt) ||
      Date.parse(info.operationExpiresAt) <= Date.now()
    )
      unavailable();
    const verification = checkedVerification(state, info, p);
    const result = await post(state, "read", p.digest);
    if (
      !record(result) ||
      !record(result.location) ||
      !record(result.credentials) ||
      typeof result.recoveryKey !== "string" ||
      !result.recoveryKey ||
      !validDate(result.expiresAt) ||
      Date.parse(result.expiresAt) <= Date.now() ||
      !validDate(result.operationExpiresAt) ||
      Date.parse(result.operationExpiresAt) <= Date.now()
    )
      unavailable();
    const granted = point(result.point);
    if (JSON.stringify(granted) !== JSON.stringify(p)) unavailable();
    checkedVerification(state, result, granted);
    const grant = result as unknown as Grant;
    const stagingDir = join(options.stateDir, RESTORE_STAGING_DIR);
    const held = slot?.current();
    if (
      held &&
      (held.requestId !== state.requestId ||
        !isDeepStrictEqual(held.point, p) ||
        !verification ||
        !held.verification ||
        !sameSnapshotRecoveryVerification(held.verification, verification) ||
        held.until <= Date.now())
    )
      await discard();
    let scratch = slot?.take()?.scratch;
    let deadline = 0;
    try {
      if (!scratch) {
        try {
          await mkdir(stagingDir, { recursive: true, mode: 0o700 });
          const free = await freeBytes(stagingDir);
          if (free === null || free - START_FREE_SPACE_FLOOR < p.size)
            throw new AppError("restore.archive_resource_limit", {});
          scratch = await mkdtemp(join(stagingDir, ARCHIVE_DOWNLOAD_PREFIX));
        } catch (error) {
          if (["ENOSPC", "EDQUOT"].includes(errnoOf(error) ?? ""))
            throw new AppError("restore.archive_resource_limit", {});
          throw error;
        }
        const destination = join(scratch, "archive");
        if (options.download) await options.download(grant, destination);
        else await downloadArchive(grant, destination, options.storageCa, stop);
      }
      if (stop?.aborted) unavailable();
      const artifactPath = join(scratch, "archive");
      if (
        (await stat(artifactPath)).size !== p.size ||
        (await recoveryArchiveFileSourceId(artifactPath)) !== p.digest
      )
        unavailable();
      const after = await approvedInfo(state).catch((error: unknown) => {
        if (error instanceof ConnectionFailure)
          deadline = Date.parse(result.operationExpiresAt as string);
        throw error;
      });
      if (
        !record(after) ||
        JSON.stringify(point(after.point)) !== JSON.stringify(p) ||
        !validDate(after.operationExpiresAt) ||
        Date.parse(after.operationExpiresAt) <= Date.now()
      )
        unavailable();
      checkedVerification(state, after, p);
      assertCurrent(state);
      if (stop?.aborted) unavailable();
      deadline = Date.parse(after.operationExpiresAt);
      return await use(
        {
          kind: "archive-file",
          artifactPath,
          recoveryKey: grant.recoveryKey,
          environment: options.environment,
          managedCloud: { requestId: state.requestId, pointId: p.id },
          ...(verification === undefined ? {} : { snapshotVerification: verification }),
        },
        state,
      );
    } finally {
      if (
        slot &&
        scratch &&
        verification &&
        !stop?.aborted &&
        !state.phase &&
        deadline > Date.now()
      ) {
        await slot.keep({
          scratch,
          requestId: state.requestId,
          point: p,
          verification,
          until: deadline,
        });
        scratch = undefined;
      }
      if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
    }
  }
  return {
    useDownloadSlot(downloads: CloudDownloadSlot) {
      slot = downloads;
    },
    async replacementApproval(): Promise<{
      requestId: string;
      code: string;
      openCloudUrl: string;
    }> {
      return locked(async () => {
        const state = await read();
        if (!state?.pointId || (state.phase !== "restored" && state.phase !== "reported"))
          refuseLocally();
        return {
          requestId: state.requestId,
          code: state.code,
          openCloudUrl: `${options.origin}/recover#request=${state.requestId}`,
        };
      });
    },
    async replacementIdentity(): Promise<{
      requestId: string;
      pointId: string;
      publicKey: string;
      privateKey: string;
      phase: "restored" | "reported";
      live?: { venueId: string; sourceNodeId: string };
    }> {
      return locked(async () => {
        const state = await read();
        if (!state?.pointId || (state.phase !== "restored" && state.phase !== "reported"))
          refuseLocally();
        return {
          requestId: state.requestId,
          pointId: state.pointId,
          ...(state.version === 2 && state.live ? { live: state.live } : {}),
          publicKey: state.publicKey,
          privateKey: state.privateKey,
          phase: state.phase,
        };
      });
    },
    async binding(): Promise<{ requestId: string; pointId?: string }> {
      return locked(async () => {
        const state = await read();
        if (!state) refuseLocally();
        return { requestId: state.requestId, pointId: state.pointId };
      });
    },
    async start(): Promise<CloudRecoveryView> {
      return locked(async () => {
        let state = await readForSetup();
        if (!state) {
          state = fresh();
          await save(state);
        }
        if (state.phase) refuseLocally();
        const current = await statusOf(state, "start");
        if (!current.point || current.point.id !== slot?.current()?.point.id) await discard();
        return current;
      });
    },
    async status(): Promise<CloudRecoveryView> {
      return locked(async () => {
        const state = await readForSetup();
        if (!state) refuseLocally();
        const current = await statusOf(state, "status");
        if (!current.point || current.point.id !== slot?.current()?.point.id) await discard();
        return current;
      });
    },
    async points(): Promise<CloudRecoveryView> {
      return locked(async () => listPoints(await choiceState()));
    },
    async select(pointId: string, venueId: string): Promise<CloudRecoveryView> {
      return locked(async () => {
        await discard();
        const state = await choiceState();
        let result: unknown;
        try {
          if (!uuid(pointId)) {
            if (state.live === undefined || !/^[0-9a-f]{64}$/.test(pointId)) unavailable();
            const list = await listPoints(state);
            if (list.state !== "approved") return list;
            const choice = list.points?.find((p) => p.id === pointId);
            if (!choice) return { ...list, selectionNotice: "stale" };
            if (choice.venueId !== venueId) unavailable();
          }
          result = await post(state, "select", pointId);
        } catch (error) {
          if (error instanceof ExpiredRequest) return view(state, "expired");
          if (!(error instanceof SelectionRefusal)) throw error;
          if (error.notice === "awaiting_owner") return view(state, "awaiting_owner");
          if (error.notice === "stale") {
            const fresh = await listPoints(state);
            return fresh.state === "approved" ? { ...fresh, selectionNotice: "stale" } : fresh;
          }
          return { ...view(state, "approved"), selectionNotice: error.notice };
        }
        const { reply, deadline } = approvedResult(result);
        if (!uuid(pointId)) {
          const selected = livePoint(reply.source, venueId);
          if (selected.summary.id !== pointId) unavailable();
          state.live = selected.live;
          state.pointId = pointId;
          delete state.snapshotVerification;
          await save(state);
          return view(state, "approved", selected.summary, deadline);
        }
        if (reply.checking !== undefined) {
          if (reply.checking !== pointId) unavailable();
          return { ...view(state, "approved", undefined, deadline), checking: pointId };
        }
        const selected = point(reply.point);
        if (selected.id !== pointId || selected.venueId !== venueId) return unavailable();
        state.snapshotVerification = checkedVerification(state, reply, selected, null);
        if (state.live) state.live = null;
        state.pointId = selected.id;
        await save(state);
        return view(state, "approved", selected, deadline);
      });
    },
    async startAgain(): Promise<CloudRecoveryView> {
      return locked(async () => {
        await discard();
        const old = await readForSetup();
        if (old) {
          if (old.phase) refuseLocally();
          const previous = await statusOf(old, "status");
          if (previous.state !== "expired") conflict();
        }
        const state = fresh();
        await save(state);
        return statusOf(state, "start");
      });
    },
    async readLive<T>(
      sourceDigest: string,
      use: (input: {
        environment: E;
        bucket: PrepareStreamDeps["bucket"];
        cloud: NonNullable<PrepareStreamDeps["cloud"]>;
        requestId: string;
        until: number;
      }) => Promise<T>,
      purpose?: "stage",
    ): Promise<T> {
      return locked(async () => {
        const state = await choiceState();
        const selected = state.live;
        if (!selected || state.pointId !== sourceDigest) conflict();
        const { venueId, sourceNodeId, recoverableAt } = selected;
        const { bucket, until, ...identity } = await liveAccess(venueId, async () => {
          const issuedAt = Date.now();
          const { reply, deadline } = approvedResult(
            await post(state, "read", sourceDigest, issuedAt),
          );
          const current = livePoint(reply.source, venueId);
          if (current.summary.id !== sourceDigest || !isDeepStrictEqual(current.live, selected))
            unavailable();
          return { code: reply.recoveryKit, until: Date.parse(deadline), issuedAt };
        });
        const run = () =>
          use({
            environment: options.environment,
            bucket,
            until,
            requestId: state.requestId,
            cloud: { ...identity, sourceDigest, sourceNodeId, recoverableAt },
          });
        if (!purpose) return run();
        const { reply } = approvedResult(await approvedInfo(state));
        const current = livePoint(reply.source, venueId);
        if (current.summary.id !== sourceDigest || !isDeepStrictEqual(current.live, selected))
          unavailable();
        return stageCloudRecovery(options.stateDir, state, run);
      });
    },
    async preview<T>(
      review: (request: ArchiveFileRestoreRequest<E>) => Promise<T>,
      expectedPointId: string,
      stop?: AbortSignal,
    ): Promise<T> {
      return locked(() => withSelectedArchive(expectedPointId, (request) => review(request), stop));
    },
    async restore(
      stage: (request: ArchiveFileRestoreRequest<E>) => Promise<void>,
      expectedPointId: string,
    ): Promise<void> {
      return locked(() =>
        withSelectedArchive(expectedPointId, (request, state) =>
          stageCloudRecovery(options.stateDir, state, () => stage(request)),
        ),
      );
    },
    async markRestored(binding: { requestId: string; pointId: string }): Promise<void> {
      return locked(async () => {
        const state = await read();
        if (
          !state ||
          !["staged", "restored", "reported"].includes(state.phase ?? "") ||
          state.requestId !== binding.requestId ||
          state.pointId !== binding.pointId
        )
          refuseLocally();
        if (state.phase !== "staged") return;
        state.phase = "restored";
        await save(state);
      });
    },
    async reportRestored(): Promise<void> {
      return locked(async () => {
        const state = await read();
        if (!state || state.phase !== "restored" || !state.pointId) return;
        const info = await post(state, "info");
        if (!record(info)) unavailable();
        let digest = state.pointId;
        if (state.version === 2 && state.live) {
          const current = livePoint(info.source, state.live.venueId);
          if (current.summary.id !== digest || !isDeepStrictEqual(current.live, state.live))
            unavailable();
        } else {
          const p = point(info.point);
          if (p.id !== state.pointId) unavailable();
          checkedVerification(state, info, p);
          digest = p.digest;
        }
        const result = await post(state, "restored", digest);
        if (!record(result) || result.status !== "restored") unavailable();
        state.phase = "reported";
        await save(state);
      });
    },
  };
}
