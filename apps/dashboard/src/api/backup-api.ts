import { markPackUsed } from "@waitron/dashboard-kit/src/replacement-pack.js";
import {
  BOX_WORK_LIMIT_MS,
  FILE_TIME_LIMIT_MS,
  type DashboardRequest,
  type RequestOptions,
  type MadeRecoveryPack,
  type RecoveryPackStatus,
  makeRecoveryPack,
  getRecoveryPackStatus,
  markRecoveryPackReceived,
} from "@waitron/dashboard-kit";
import type { PackCoverLocale } from "@waitron/recovery-pack";
import { CloudApi } from "./cloud-api.js";

// ── Backup admin types ───────────────────────────────────────────────────────────────────────

export type BackupSchedule =
  | { kind: "interval"; ms: number }
  | {
      kind: "wall-clock";
      days: "daily" | number[];
      at: { hour: number; minute: number } | "auto";
    };

export type BackupDestinationStatus = {
  id: string;
  dueAt?: string;
  lastBackupAt: string | null;
  ageSeconds: number | null;
  stale: boolean;
  /** Why this destination could not be read; it then reads stale, with null times unless this box
   * still holds the last time stored in a Waitron Cloud it is no longer connected to. */
  readErrorCode: string | null;
  /** No backup of this box's is known there (for Waitron Cloud, by this box's own record), and a
   * backup is running or the first one planned since the settings were last saved is not due yet. */
  awaitingFirst?: true;
  /** The storage refused the access key at the last backup there. */
  keyRefused?: true;
  /** The restaurant went live on another box, so this one cannot connect to Cloud again. */
  cloudElsewhere?: true;
  /** This destination stored an archive since the running backup config was applied. */
  storedUnderCurrentKey: boolean;
  uploadErrorCode: string | null;
  pruneErrorCode: string | null;
};

export type BackupFreshness =
  | { configured: false; loadErrorCode?: string }
  | { configured: true; destinations: BackupDestinationStatus[] };
/** LOCAL copy of the server's `DestinationView` (`apps/server/src/backup-supervisor.ts`). */
export type BackupDestinationView =
  | { id: string; kind: "local-fs"; dir: string }
  | {
      id: string;
      kind: "s3";
      endpoint: string | null;
      region: string;
      bucket: string;
      prefix: string;
      accessKeyId: string;
      namespace: string;
      credentialPresent: true;
    };
/** Never carries the recovery key: the server strips it (`projectStatus`,
 * `apps/server/src/backup-api.ts`). */
export interface BackupStatusView {
  stream?: StreamStatusView;
  venueName?: string;
  enabled: boolean;
  isPrimary: boolean;
  revision: string | null;
  /** A dashboard record is stored switched off. */
  storedDisabled: boolean;
  /** Why the stored settings could not be used, which leaves archives off. */
  loadErrorCode: string | null;
  destinations: BackupDestinationView[];
  cloud?: boolean;
  cloudWeekly?: "now" | "paused";
  cloudBackups?: "available" | "unavailable";
  schedule?: BackupSchedule;
  retention?: { count: number; days: number };
  keyFingerprint?: string;
  keyRotatedAt?: string;
  backupStatus: BackupFreshness;
  activeRun?: { kind: "manual" | "scheduled"; startedAt: string };
  runStoppedCode?: string;
  archiveUnderCurrentKey: boolean;
  /** Whether the box holds a recovery key at all, archives on or off. */
  recoveryKeySet: boolean;
  /** The held key is under the length floor. */
  recoveryKeyTooShort: boolean;
}
/** LOCAL copy of the destination kinds `POST /api/backup/apply` reads
 * (`apps/server/src/archive-settings.ts`). */
export type ArchiveChoice =
  | { kind: "local-fs"; dir: string }
  | { kind: "stream-bucket" }
  | {
      kind: "custom-s3";
      endpoint?: string;
      region: string;
      bucket: string;
      prefix?: string;
      accessKeyId: string;
      secretAccessKey?: string;
    };
/** Apply, disable and rotate answer the full status; a reload that failed after the write is
 * reported here, and the write still stands. */
export type BackupWriteAnswer = BackupStatusView & { reloadErrorCode?: string };

export interface BackupApplyBody {
  destinations: ArchiveChoice[];
  cloud?: boolean;
  schedule: BackupSchedule;
  retention: { count: number; days: number };
}
/** LOCAL copy of `@waitron/stream`'s `StreamStatus`: a supervisor's state, running or stopped. */
export interface StreamSupervisorStatus {
  state: "off" | "opening" | "streaming" | "paused" | "refused";
  generation: string | null;
  reason: string | null;
  stateSince: string;
  bucketProblem: { reason: string; since: string } | null;
  lagMs: number;
  lastConfirmedUploadAt: string | null;
}
/** LOCAL copy of `@waitron/stream`'s `StreamView`: a supervisor's status; a copy whose
 * settings are stored but that has no supervisor, with why; or plain off. */
export type StreamStatusView = (
  | StreamSupervisorStatus
  | { state: "off"; reason: string; stateSince: string; lastConfirmedUploadAt?: string }
  | { state: "off" }
) & { toSpare?: true; toCloud?: true };
/** LOCAL copy of `LoadFailureDetail` (`apps/server/src/backup-settings-evidence.ts`). */
export type BackupLoadFailureDetail = { reason: string } | { keyVersion: number } | { min: number };
/** One failure to load the saved backup settings, as the box kept it. */
export interface BackupLoadFailure {
  at: string;
  code: string;
  detail: BackupLoadFailureDetail | null;
  recordDigest: string | null;
  recordWrittenAt: string | null;
}

export type BackupEvidenceDestination =
  | { kind: "folder"; dir: string; look: "folder" | "missing" | "not_a_folder" | "unknown" }
  | {
      kind: "bucket";
      endpoint: string | null;
      region: string;
      bucket: string;
      accessKeyId: string;
      archiveFolder: string;
    };
/** `GET /api/backup/settings-evidence` — LOCAL copy of the server's `SettingsEvidence`
 * (`apps/server/src/backup-settings-evidence.ts`). Never carries a secret. */
export interface BackupSettingsEvidence {
  readAt: string;
  /** Newest first. */
  failures: BackupLoadFailure[];
  lastCleanLoadAt: string | null;
  /** By the order the box recorded its loads in, not by comparing `lastCleanLoadAt` with a
   * failure's `at`: the box clock can move backwards. */
  latestLoadFailed: boolean;
  record: { keyVersion: number | null; writtenAt: string; digest: string } | null;
  /** Also true when the record that failed has been deleted since (`record` is null). */
  rewrittenSinceLastFailure: boolean;
  boxKeyNumbers: { current: number; previous?: number };
  now:
    | { state: "absent" }
    | { state: "unreadable"; code: string; detail: BackupLoadFailureDetail | null }
    | { state: "readable"; destinations: BackupEvidenceDestination[] };
  recoveryKey: { held: boolean; tooShort: boolean; fingerprint?: string };
}

export { isInstant, type MadeRecoveryPack, type RecoveryPackStatus } from "@waitron/dashboard-kit";
/** `GET /api/backup/stream` — LOCAL copy of `apps/server/src/stream-api.ts`'s `StreamSettingsView`.
 * Never carries the secret access key. */
export interface StreamSettingsView {
  cloudAvailable?: true;
  isPrimary: boolean;
  configured: boolean;
  bucket: {
    endpoint: string | null;
    region: string;
    bucket: string;
    prefix: string;
    accessKeyId: string;
  } | null;
  status: StreamStatusView;
  /** True for a key under the length floor too, which has no fingerprint. */
  recoveryKeySet: boolean;
  keyFingerprint: string | null;
  /** Changes on every stored change, a secret-only one included; null when nothing is stored. */
  revision: string | null;
}
/** The bucket form's body: a blank `endpoint` means an Amazon bucket, a blank `prefix` the bucket
 * root. */
export interface StreamBucketBody {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface RefundAuditItem {
  charge?: { amount: string; settledAt: string };
  reason:
    | "not_checked"
    | "confirmed"
    | "amount_agreement"
    | "amount"
    | "ambiguous"
    | "missing_local"
    | "missing_provider"
    | "void"
    | "outside"
    | "read_failed"
    | "not_found"
    | "missing_events"
    | "missing_reference"
    | "invalid"
    | "pending";
  processorRef: string | null;
  providerRefundRef: string | null;
  paymentRef: string | null;
  workingOrderId: string | null;
  externalMachine: string | null;
  externalRef: string | null;
  providerAmount: string | null;
  localAmount: string | null;
  providerAt: string | null;
  localAt: string | null;
}

export interface BackupAuditView {
  pairedAudit: {
    complete: boolean;
    matched: number;
    toCheck: number;
    rows: {
      settledAt: string;
      amount: string;
      readerName: string;
      billNumber: number | null;
      orderNumber: number;
      tableName: string | null;
      statuses: (
        | "matched"
        | "resolved"
        | "refunded_before_check"
        | "partly_refunded_before_check"
        | "refunded_at_sumup"
        | "not_checked"
        | "missing_local"
        | "drift"
        | "orphan"
        | "unsettled"
        | "lost_settlement"
      )[];
    }[];
  };
  refundAudit: {
    complete: boolean;
    checkedAt: string[];
    matches: RefundAuditItem[];
    agreements: RefundAuditItem[];
    exceptions: RefundAuditItem[];
    outside: RefundAuditItem[];
  };
  day: string;
  timeZone: string;
  complete: boolean;
  backupMatches: {
    references: string[];
    amount: string;
    settledAt: string;
    paymentRef: string;
    workingOrderId: string;
    externalMachine: string | null;
    externalRef: string | null;
  }[];
  backupUnmatched: ({
    references: string[];
    amount: string;
    settledAt: string;
    reason: "ambiguous" | "unmatched";
  } & (
    | { kind: "charge" }
    | {
        kind: "recorded";
        paymentRef: string;
        workingOrderId: string;
        externalMachine: string | null;
        externalRef: string | null;
      }
  ))[];
}

/** LOCAL copy of `BackupDownloadRefusal` (`apps/server/src/backup-download.ts`). */
export type BackupDownloadRefusal =
  | "over_limit"
  | "no_room"
  | "no_key"
  | "older_key"
  | "settings_changed"
  | "box_restarted"
  | "unknown";
type AskedDownload = { id: string; askedByYou: boolean };
/** LOCAL copy of `BackupDownloadAnswer` (`apps/server/src/backup-download-api.ts`). */
export type BackupDownloadDto =
  | { status: "idle" }
  | { status: "idle"; cause: "no_key" | "older_key" }
  | ({ status: "making" } & AskedDownload)
  | ({
      status: "ready";
      name: string;
      bytes: number;
      until: string;
      fileRequestedByYou: boolean;
    } & AskedDownload)
  | ({
      status: "refused";
      cause: BackupDownloadRefusal;
      neededBytes?: number;
      availableBytes?: number;
    } & AskedDownload);

export type DismissibleTask = "cards" | "email" | "backups";
export type OpenTask =
  | DismissibleTask
  | "stripe"
  | "pack"
  | "tills"
  | "email_unprinted"
  | { row: "contact" | "contact_unprinted"; department: { id: string; name: string } };

/** The box downloads a backup from each place in turn; the window's Cancel stops it sooner. */
const BACKUP_CHECK_LIMIT_MS = 7_200_000;

export class BackupApi extends CloudApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }
  #boxWork<T>(path: string, method: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.#request<T>(path, method, body, { ...options, timeLimitMs: BOX_WORK_LIMIT_MS });
  }
  getBackupStatus(): Promise<BackupStatusView> {
    return this.#request<BackupStatusView>("/api/backup/status", "GET");
  }
  getBackupSettingsEvidence(): Promise<BackupSettingsEvidence> {
    return this.#request<BackupSettingsEvidence>("/api/backup/settings-evidence", "GET");
  }
  exportConfiguration(passphrase: string): Promise<Blob> {
    return this.#request<Blob>(
      "/management-api/configuration-export",
      "POST",
      { passphrase },
      { as: "blob", timeLimitMs: FILE_TIME_LIMIT_MS },
    );
  }
  getStillToDo(): Promise<OpenTask[]> {
    return this.#request("/management-api/still-to-do", "GET", undefined, { activity: "none" });
  }
  dismissTask(row: DismissibleTask, dismissed: boolean): Promise<{ ok: true }> {
    return this.#request("/management-api/still-to-do", "PUT", { row, dismissed });
  }
  reportSetupPackUse(masterKey: string): Promise<boolean> {
    return markPackUsed(masterKey);
  }
  makeRecoveryPack(
    body: { locale: PackCoverLocale } & (
      { masterKey: string } | { newMasterKey: true; pendingOnly?: true }
    ),
  ): Promise<MadeRecoveryPack> {
    return makeRecoveryPack(this.#request, body);
  }
  checkBackup(masterKey: string, signal: AbortSignal): Promise<{ archiveAt: string }> {
    return this.#request(
      "/api/backup/check",
      "POST",
      { masterKey },
      { signal, timeLimitMs: BACKUP_CHECK_LIMIT_MS },
    );
  }
  getRecoveryPackStatus(): Promise<RecoveryPackStatus> {
    return getRecoveryPackStatus(this.#request);
  }
  markRecoveryPackReceived(
    packNumber: number,
    masterKey: string,
    signal?: AbortSignal,
  ): Promise<{ backupKeyChanged: false } | undefined> {
    return markRecoveryPackReceived(this.#request, packNumber, masterKey, signal);
  }
  applyBackup(body: BackupApplyBody): Promise<BackupWriteAnswer> {
    return this.#boxWork<BackupWriteAnswer>("/api/backup/apply", "POST", body);
  }
  runBackupNow(): Promise<void> {
    return this.#request<void>("/api/backup/run-now", "POST");
  }
  getBackupDownload(): Promise<BackupDownloadDto> {
    return this.#request<BackupDownloadDto>("/api/backup/download", "GET");
  }
  startBackupDownload(): Promise<BackupDownloadDto> {
    return this.#request<BackupDownloadDto>("/api/backup/download", "POST");
  }
  cancelBackupDownload(id: string): Promise<BackupDownloadDto> {
    return this.#request<BackupDownloadDto>(
      `/api/backup/download/${encodeURIComponent(id)}/cancel`,
      "POST",
    );
  }
  deleteBackupDownload(id: string): Promise<BackupDownloadDto> {
    return this.#request<BackupDownloadDto>(
      `/api/backup/download/${encodeURIComponent(id)}`,
      "DELETE",
    );
  }
  disableBackup(): Promise<BackupWriteAnswer> {
    return this.#boxWork<BackupWriteAnswer>("/api/backup/disable", "POST");
  }
  /** Moves backups to the next backup key of the typed master key, sent as typed. */
  rotateBackupKey(body: { masterKey: string }): Promise<BackupWriteAnswer> {
    return this.#boxWork<BackupWriteAnswer>("/api/backup/rotate", "POST", body);
  }
  getStreamSettings(): Promise<StreamSettingsView> {
    return this.#request<StreamSettingsView>("/api/backup/stream", "GET");
  }
  /** Tests the bucket, stores the settings and switches the copy on. */
  saveStreamSettings(body: StreamBucketBody): Promise<StreamSettingsView> {
    return this.#boxWork<StreamSettingsView>("/api/backup/stream", "PUT", body);
  }
  /** Runs the bucket checks and stores nothing. */
  testStreamBucket(body: StreamBucketBody): Promise<{ ok: true }> {
    return this.#boxWork<{ ok: true }>("/api/backup/stream/test", "POST", body);
  }
  /** What is already in the bucket stays there. */
  turnOffStream(destination?: "cloud"): Promise<StreamSettingsView> {
    return this.#boxWork<StreamSettingsView>(
      destination === "cloud" ? "/api/backup/stream?destination=cloud" : "/api/backup/stream",
      "DELETE",
    );
  }
  /** Starts a copy that stopped by itself with the settings it already holds. */
  restartStream(): Promise<StreamSettingsView> {
    return this.#boxWork<StreamSettingsView>("/api/backup/stream/restart", "POST");
  }
  getBackupAudit(day?: string): Promise<BackupAuditView> {
    return this.#request(
      `/management-api/payments/backup-audit${day ? `?day=${encodeURIComponent(day)}` : ""}`,
      "GET",
      undefined,
      { passive: true },
    );
  }
}
