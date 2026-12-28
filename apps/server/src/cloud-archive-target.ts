import { mkdirDurable, publishFileDurable, writeFileDurable } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { CLOUD_SNAPSHOTS_DIR, SCRATCH_DIR } from "@waitron/store";
import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { artifactHeaderBytes } from "./artifact-cipher.js";
import { encryptArtifactFile } from "./artifact-cipher-file.js";
import { compressArchive } from "./backup-compression.js";
import type { ScheduleClock } from "./backup-schedule.js";
import {
  CLOUD_GRANT_MARGIN_MS,
  MAX_CLOUD_ARCHIVE_BYTES,
  MAX_CLOUD_EXPANDED_BYTES,
} from "./cloud-backup-limits.js";
import type { CloudCaptureGrant, CloudCaptureMetadata } from "./cloud-backup.js";
import type { CloudConnection, CloudConnectionStatus } from "./cloud-client.js";
import { dayIn } from "./cloud-billing.js";
import { digestFile } from "./handover-capture.js";
import "./errors.js";

const RENEW_GRANT_BELOW_MS = 14 * 60_000 + CLOUD_GRANT_MARGIN_MS;

interface Pending {
  id: string;
  createdAt: number;
  attemptedAt?: number;
  keyVersion?: number;
  uploaded?: boolean;
  month?: string;
  metadata?: CloudCaptureMetadata;
}
interface State {
  version: 1;
  installationId: string;
  venueId: string;
  lastMonth: string;
  storedAt?: number;
  publishedId?: string;
  checkedDay?: string;
  confirmedAt?: number;
  replacementDueAt?: number;
  pending?: Pending;
}
interface CloudArchiveInput {
  entries: () => AsyncIterable<Uint8Array>;
  plaintextBytes: number;
  modules: Record<string, number>;
  at: Date;
  clock: ScheduleClock;
  signal: AbortSignal;
}

export type CloudArchiveOutcome = { stored: boolean; errorCode: string | null };

export interface CloudArchiveTarget {
  readonly id: "cloud";
  checkWeekly?(clock: ScheduleClock, signal: AbortSignal): Promise<boolean>;
  readCaptureState?(signal?: AbortSignal): Promise<
    | null
    | {
        storedAt: number | null;
        pending: boolean;
        weeklyVenueId?: string;
        pendingAt?: number;
        replacementDueAt?: number;
        confirmedAt?: number;
      }
    | undefined
  >;
  /** The last stored time this box's file holds, whether or not Cloud is still connected. */
  readLastStoredAt?(): Promise<number | null>;
  reconcile?(signal: AbortSignal): Promise<CloudArchiveOutcome | undefined>;
  roomNeeded(plaintextBytes: number): Promise<number>;
  store(input: CloudArchiveInput): Promise<CloudArchiveOutcome>;
}

interface CloudArchiveDeps {
  onConfirmed?: (at: string) => Promise<void>;
  stateDir: string;
  connection:
    | (Pick<CloudConnection, "status" | "reserveCapture" | "publishCapture"> &
        Partial<Pick<CloudConnection, "checkCapture" | "refresh">>)
    | undefined;
  sourceNodeId: string;
  isPrimary(): boolean;
  now?: () => Date;
  upload(
    grant: CloudCaptureGrant,
    file: string,
    metadata: CloudCaptureMetadata,
    signal: AbortSignal,
  ): Promise<void>;
}

function unavailable(): never {
  throw new AppError("cloud.unavailable", {});
}

async function* boundedCompressedArchive(input: CloudArchiveInput) {
  let bytes = artifactHeaderBytes(1);
  for await (const chunk of compressArchive(input.entries(), input.signal)) {
    bytes += chunk.byteLength;
    if (bytes > MAX_CLOUD_ARCHIVE_BYTES) unavailable();
    yield chunk;
  }
}

const uuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
async function readState(dir: string): Promise<State | undefined> {
  let bytes: Buffer;
  try {
    const stat = await lstat(join(dir, "state.json"));
    if (!stat.isFile() || stat.size > 65536) unavailable();
    bytes = await readFile(join(dir, "state.json"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  const s = JSON.parse(bytes.toString()) as State & { nextAt?: number };
  if (
    !s ||
    s.version !== 1 ||
    !uuid(s.installationId) ||
    !uuid(s.venueId) ||
    (s.nextAt !== undefined && !Number.isFinite(s.nextAt)) ||
    (s.storedAt !== undefined &&
      (typeof s.storedAt !== "number" || !Number.isFinite(new Date(s.storedAt).getTime()))) ||
    (s.publishedId !== undefined && !uuid(s.publishedId)) ||
    (s.checkedDay !== undefined && typeof s.checkedDay !== "string") ||
    [s.confirmedAt, s.replacementDueAt].some(
      (t) =>
        t !== undefined && (!Number.isSafeInteger(t) || !Number.isFinite(new Date(t).getTime())),
    ) ||
    typeof s.lastMonth !== "string"
  )
    unavailable();
  const p = s.pending;
  if (p) {
    if (!uuid(p.id) || !Number.isFinite(p.createdAt)) unavailable();
    if (p.attemptedAt !== undefined && !Number.isFinite(p.attemptedAt)) unavailable();
    if (p.uploaded !== undefined && (typeof p.uploaded !== "boolean" || !p.metadata)) unavailable();
    const m = p.metadata;
    if (
      m &&
      (!Number.isSafeInteger(p.keyVersion) ||
        p.keyVersion! < 1 ||
        typeof p.month !== "string" ||
        !Number.isSafeInteger(m.size) ||
        m.size < 1 ||
        m.size > MAX_CLOUD_ARCHIVE_BYTES ||
        !/^([0-9a-f]{64})$/.test(m.digest) ||
        !Number.isFinite(Date.parse(m.capturedAt)) ||
        !["daily", "monthly"].includes(m.retention) ||
        !uuid(m.sourceNodeId) ||
        !m.modules ||
        typeof m.modules !== "object" ||
        Object.values(m.modules).some((v) => !Number.isSafeInteger(v) || v < 0))
    )
      unavailable();
  }
  delete s.nextAt;
  return s;
}
function monthAt(at: Date, clock: ScheduleClock) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: clock.timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(at);
  return (
    parts.find((p) => p.type === "year")!.value + "-" + parts.find((p) => p.type === "month")!.value
  );
}
/** An unpublished capture is abandoned a day after it was made, or once it was made more than a day
 * ahead of now, as before a backward step. */
const pendingExpired = (p: { createdAt: number }, t: number) => {
  const age = t - p.createdAt;
  return age >= 86400000 || age < -86400000;
};
export function cloudArchiveAvailable(status: CloudConnectionStatus | undefined): boolean {
  return (
    status?.state === "complete" &&
    status.demo !== true &&
    status.registration !== undefined &&
    status.installation?.state === "active" &&
    status.installation.services.some(
      (service) => service.service === "retained_snapshots" && service.state !== "unconfigured",
    )
  );
}

/** Whether this box has no Cloud connection left, as opposed to a Cloud it cannot reach. */
export function cloudDisconnected(status: CloudConnectionStatus | undefined): boolean {
  return status?.state === "not_connected" || status?.installation?.state === "revoked";
}

export function createCloudArchiveTarget(deps: CloudArchiveDeps): CloudArchiveTarget {
  const dir = join(deps.stateDir, CLOUD_SNAPSHOTS_DIR);
  const file = join(dir, "archive.enc");
  const statePath = join(dir, "state.json");
  const now = deps.now ?? (() => new Date());
  let running = false;

  const target: CloudArchiveTarget = {
    id: "cloud",
    async checkWeekly(clock, signal) {
      const connection = deps.connection;
      if (!connection?.checkCapture || running || signal.aborted || !deps.isPrimary()) return false;
      running = true;
      try {
        const status = await connection.status();
        const saved = await readState(dir);
        if (
          !status.installation?.weekly ||
          !cloudArchiveAvailable(status) ||
          !saved ||
          (!saved.publishedId && saved.replacementDueAt === undefined) ||
          saved.storedAt === undefined ||
          saved.installationId !== status.registration?.installationId ||
          saved.venueId !== status.registration.venueId
        )
          return false;
        const at = now();
        const day = dayIn(at.toISOString(), clock.timeZone);
        if (saved.checkedDay === day) return false;
        // A lost file has no ID left to check if staging its replacement failed.
        const presence = saved.publishedId
          ? await connection.checkCapture(saved.publishedId, signal).catch(() => "unknown")
          : "gone";
        if (signal.aborted || !deps.isPrimary()) return false;
        saved.checkedDay = day;
        const lost = presence === "failed" || presence === "gone";
        if (lost) {
          saved.replacementDueAt ??= at.getTime();
          if (saved.confirmedAt === saved.storedAt) delete saved.confirmedAt;
          delete saved.publishedId;
        } else if (presence === "present") {
          saved.confirmedAt = saved.storedAt;
          delete saved.replacementDueAt;
        }
        await writeFileDurable(statePath, JSON.stringify(saved), 0o600);
        return lost;
      } finally {
        running = false;
      }
    },
    async readCaptureState(signal) {
      let status = await deps.connection?.status();
      const offline = status?.installation?.weekly && status.installation.state === "unavailable";
      if (offline && signal) {
        status = await deps.connection?.refresh?.(signal).catch(() => deps.connection?.status());
        if (!cloudArchiveAvailable(status)) return null;
      }
      const registration = status?.registration;
      if (!registration || (!offline && !cloudArchiveAvailable(status))) return;
      const saved = await readState(dir);
      if (
        saved?.installationId !== registration.installationId ||
        saved.venueId !== registration.venueId
      )
        return;
      return {
        storedAt: saved.storedAt ?? null,
        pending: saved.pending !== undefined,
        ...(status?.installation?.weekly && {
          weeklyVenueId: registration.venueId,
          pendingAt: saved.pending?.attemptedAt ?? saved.pending?.createdAt,
          confirmedAt: saved.confirmedAt,
          replacementDueAt: saved.replacementDueAt,
        }),
      };
    },
    async readLastStoredAt() {
      return (await readState(dir))?.storedAt ?? null;
    },
    async roomNeeded(plaintextBytes) {
      if (plaintextBytes > MAX_CLOUD_EXPANDED_BYTES) return 0;
      const gzipOverhead = 32 + Math.ceil(plaintextBytes / 1024);
      const ciphertextBytes = Math.min(
        MAX_CLOUD_ARCHIVE_BYTES,
        plaintextBytes + gzipOverhead + artifactHeaderBytes(1),
      );
      const status = await deps.connection?.status().catch(() => undefined);
      if (!cloudArchiveAvailable(status)) return 0;
      let waiting = 0;
      try {
        const info = await lstat(file);
        if (info.isFile()) waiting = info.size;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      return ciphertextBytes + waiting;
    },
    reconcile: (signal) => delivery.run(signal),
    async store(input) {
      return (await delivery.run(input.signal, input)) ?? unavailable();
    },
  };
  const delivery = {
    async run(
      signal: AbortSignal,
      input?: CloudArchiveInput,
    ): Promise<CloudArchiveOutcome | undefined> {
      const { connection } = deps;
      if (running || !connection) return { stored: false, errorCode: "cloud.unavailable" };
      const allowed = () => {
        if (signal.aborted || !deps.isPrimary()) unavailable();
      };
      running = true;
      try {
        allowed();
        const status = await connection.status();
        allowed();
        await mkdirDurable(dir, 0o700);
        if (!(await lstat(dir)).isDirectory()) unavailable();
        await chmod(dir, 0o700);
        await rm(join(dir, "staging"), { recursive: true, force: true });
        await rm(join(dir, "archive.enc.tmp"), { force: true });
        await rm(join(dir, "state.json.tmp"), { force: true });
        let saved = await readState(dir);
        const registration = status.registration;
        if (
          status.installation?.state === "revoked" ||
          !registration ||
          (saved &&
            (saved.installationId !== registration.installationId ||
              saved.venueId !== registration.venueId))
        ) {
          await rm(file, { force: true });
          await rm(statePath, { force: true });
          saved = undefined;
        }
        if (!registration || !cloudArchiveAvailable(status)) unavailable();
        const state: State = saved ?? {
          version: 1,
          installationId: registration.installationId,
          venueId: registration.venueId,
          lastMonth: "",
        };
        const save = () => writeFileDurable(statePath, JSON.stringify(state), 0o600);
        const clearPending = async () => {
          delete state.pending;
          await save();
          await rm(file, { force: true });
        };
        const complete = async (pending: Pending, metadata: CloudCaptureMetadata) => {
          if (metadata.retention === "monthly") state.lastMonth = pending.month!;
          state.publishedId = pending.id;
          state.storedAt = Date.parse(metadata.capturedAt);
          await clearPending();
          await deps.onConfirmed?.(metadata.capturedAt);
        };
        const reserve = async (pending: Pending) => {
          allowed();
          const grant = await connection.reserveCapture(pending.id, signal);
          allowed();
          if (
            grant.id !== pending.id ||
            grant.installationId !== state.installationId ||
            grant.venueId !== state.venueId ||
            (pending.keyVersion !== undefined && grant.keyVersion !== pending.keyVersion)
          )
            unavailable();
          return grant;
        };
        const deliver = async (pending: Pending) => {
          let grant = await reserve(pending);
          let metadata = pending.metadata;
          if (!metadata) {
            if (!input) unavailable();
            await rm(file, { force: true });
            const scratch = join(deps.stateDir, SCRATCH_DIR);
            await mkdir(scratch, { recursive: true, mode: 0o700 });
            const working = await mkdtemp(join(scratch, "cloud-capture-"));
            let sha256: string;
            let bytes: number;
            try {
              const temporary = join(working, "archive.enc");
              await encryptArtifactFile(
                boundedCompressedArchive(input),
                temporary,
                grant.recoveryKey,
                signal,
              );
              allowed();
              ({ sha256, bytes } = await digestFile(temporary, signal));
              if (bytes <= artifactHeaderBytes(1) || bytes > MAX_CLOUD_ARCHIVE_BYTES) unavailable();
              await publishFileDurable(temporary, file);
            } finally {
              await rm(working, { recursive: true, force: true });
            }
            const month = monthAt(input.at, input.clock);
            pending.month = month;
            pending.keyVersion = grant.keyVersion;
            metadata = {
              digest: sha256,
              size: bytes,
              capturedAt: input.at.toISOString(),
              retention: state.lastMonth === month ? "daily" : "monthly",
              sourceNodeId: deps.sourceNodeId,
              modules: input.modules,
            };
            pending.metadata = metadata;
            await save();
            if (Date.parse(grant.expiresAt) - now().getTime() < RENEW_GRANT_BELOW_MS)
              grant = await reserve(pending);
          }
          allowed();
          try {
            await deps.upload(grant, file, metadata, signal);
          } catch (error) {
            if (error instanceof AppError && error.reason === "archive_too_large")
              await clearPending();
            throw error;
          }
          allowed();
          pending.uploaded = true;
          await save();
          await connection.publishCapture(pending.id, metadata, signal);
          await complete(pending, metadata);
        };

        const previous = state.pending;
        if (previous && !input && !pendingExpired(previous, now().getTime())) {
          previous.attemptedAt = now().getTime();
          await save();
        }
        const success = { stored: true, errorCode: null };
        if (previous?.metadata) {
          const metadata = previous.metadata;
          allowed();
          let published = false;
          try {
            await connection.publishCapture(previous.id, metadata, signal);
            published = true;
          } catch (error) {
            allowed();
            if (pendingExpired(previous, now().getTime())) await clearPending();
            else if (previous.uploaded) throw error;
            else {
              await deliver(previous);
              if (!input) return success;
            }
          }
          if (published) {
            await complete(previous, metadata);
            if (!input) return success;
          }
        } else if (previous && pendingExpired(previous, now().getTime())) {
          await clearPending();
        }
        if (!input) return;
        if (input.plaintextBytes < 1 || input.plaintextBytes > MAX_CLOUD_EXPANDED_BYTES)
          unavailable();
        let pending = state.pending;
        if (!pending) {
          pending = { id: randomUUID(), createdAt: now().getTime() };
          state.pending = pending;
          await save();
        }
        await deliver(pending);
        return success;
      } catch (error) {
        return { stored: false, errorCode: codeOf(error) };
      } finally {
        running = false;
      }
    },
  };
  return target;
}
