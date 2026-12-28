import type { LiveEvents } from "./live-api.js";
import { publishState } from "./live-publish.js";
// The supervisor owns its venue handle so a settings reload cannot close boot's request handle.
// A stored archive under the current key is recorded in process; its mtime cannot prove the key.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { openVenueDatabase, type SingletonRole, type VenueDatabase } from "@waitron/db";
import type { FileUploadCall } from "@waitron/stream";
import type { WaitronModule } from "@waitron/module";
import { archiveInWorker, VENUE_FILE } from "@waitron/store";
import { AppError } from "@waitron/shared";
import { codeOf } from "@waitron/server-kit";
import { archiveNamespace } from "./archive-settings.js";
import { waitForShutdownDrain, type ShutdownArchive } from "./admin-shutdown.js";
import { prepareShutdownDownload, rehearseShutdownBackup } from "./admin-shutdown-backup.js";
import { lastOutsideBackup, saveBackupConfirmation } from "./backup-confirmation.js";
import { backupArchiveKey } from "./backup-keys.js";
import { buildBackupBackend } from "./backup-backends.js";
import type {
  BackupConfig,
  BackupConfigUnusable,
  BackupSchedule,
  loadBackupKey,
} from "./backup-config.js";
import type { LoadFailure } from "./backup-settings-evidence.js";
import { foldersOnDisk, installationStartOrNull, type DeletableArchive } from "./backup-room.js";
import {
  deleteBackupRoomNote,
  writeBackupRoomNote,
  type BackupRoomNoteClockStep,
} from "./backup-room-note.js";
import { weeklyCloudDueMs } from "./backup-schedule-weekly.js";
import { MAX_SLEEP_MS, nextFireMs, type ScheduleClock } from "./backup-schedule.js";
import {
  STATUS_READ_TIMEOUT_MS,
  readDestinationStatus,
  unreadDestination,
  type DestinationStatus,
  type PlannedAfter,
} from "./backup-status.js";
import { StatusClients } from "./backup-status-clients.js";
import { keyFingerprint } from "./backup-key-fingerprint.js";
import { backupKeyFrameInput } from "./backup-key-record.js";
import {
  captureBackupDownload,
  createBackupSchedule,
  type ActiveBackupRun,
  type BackupSchedulePass,
  type DestinationResult,
  type LatestClockStep,
} from "./backup-sweep.js";
import type { JobDefinition } from "./job-runner.js";
import type { BackupOutcomeHolder } from "./alert-sources.js";
import type { BackupDestination, StorageBackend } from "./storage-backend.js";
import type { DeploymentEnvironment } from "./config.js";
import type { DeviceOf } from "./disk-usage.js";
import { errnoOf } from "./errno.js";
import type { StagingTurn } from "./backup-staging-turn.js";
import type { Statfs } from "./free-bytes.js";
import type { Logger } from "./logger.js";
import { BACKUP_STAGING_DIR } from "./start-space.js";
import {
  cloudArchiveAvailable,
  cloudDisconnected,
  type CloudArchiveTarget,
} from "./cloud-archive-target.js";
import type { CloudConnectionStatus } from "./cloud-client.js";
import "./errors.js";

/** Where a destination is and which access key id it uses, never the secret that opens it. */
export type DestinationView =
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

export function destinationView(d: BackupDestination): DestinationView {
  if (d.kind === "local-fs") return { id: d.id, kind: "local-fs", dir: d.dir };
  return {
    id: d.id,
    kind: "s3",
    endpoint: d.bucket.endpoint ?? null,
    region: d.bucket.region,
    bucket: d.bucket.bucket,
    prefix: d.bucket.prefix,
    accessKeyId: d.bucket.accessKeyId,
    namespace: archiveNamespace(d.bucket.prefix),
    credentialPresent: true,
  };
}

/** A SYNC, config-derived snapshot of the backup duty — no I/O. The routes and the box-status shell
 * read this; `status()` layers the async freshness on top. */
export interface BackupRuntimeStatus {
  enabled: boolean;
  isPrimary: boolean;
  revision: string | null;
  /** A dashboard record is stored switched off. */
  storedDisabled: boolean;
  /** Why the dashboard's stored settings could not be used, which leaves archives off; the error's
   * code, never its message. */
  loadErrorCode: string | null;
  destinations: DestinationView[];
  cloud?: boolean;
  schedule: BackupSchedule | undefined;
  retention: { count: number; days: number } | undefined;
  /** Short hash PREFIX of the running recovery key — NEVER the key itself. */
  keyFingerprint: string | undefined;
  keyRotatedAt: string | undefined;
  /** The effective running recovery key, for `GET recovery-key`. Never logged. */
  recoveryKey: string | undefined;
}

/** A destination's freshness plus what the sweep under the reported settings did there:
 * `storedUnderCurrentKey` once it stored, and the latest upload and pruning codes. */
export type SupervisedDestinationStatus = DestinationStatus & {
  storedUnderCurrentKey: boolean;
  uploadErrorCode: string | null;
  pruneErrorCode: string | null;
};

export type SupervisedBackupStatus =
  | { configured: false; loadErrorCode?: string }
  | { configured: true; destinations: SupervisedDestinationStatus[] };

type SweepRecord = Omit<SupervisedDestinationStatus, keyof DestinationStatus>;

/** What one config's sweep has done, per destination. Replaced, never cleared, when a reload adopts
 * a config, so a status read holding the old one keeps the settings and the record together. */
type SweepRecords = Map<string, SweepRecord>;

/** The kept load failures, newest first, and when the settings last loaded without one. */
export interface BackupLoadHistory {
  failures: Readonly<LoadFailure>[];
  lastCleanLoadAt: string | null;
  /** Whether the latest load this history records failed, by the order of the loads, not their
   * times. */
  latestLoadFailed: boolean;
}

const KEPT_LOAD_FAILURES = 5;

const NO_RECORD: SweepRecord = {
  storedUnderCurrentKey: false,
  uploadErrorCode: null,
  pruneErrorCode: null,
};

export interface BackupSupervisorDeps {
  bus?: LiveEvents;
  /** Re-reads the box-env files from DISK each reload — closing over a boot-time value would make
   * hot-reload a no-op. */
  buildConfig: () => Promise<BackupConfig | BackupConfigUnusable | undefined>;
  /** The live singleton role, read fresh each reload/status so a promotion is followed. */
  readSingletonRole: () => SingletonRole;
  /** `config.venueDir`. The supervisor opens it ITSELF rather than taking boot's handle — see this
   * file's header. */
  venueDir: string;
  modules: readonly WaitronModule[];
  environment: DeploymentEnvironment;
  stateDir: string;
  nodeId: string;
  jitterSeed: string;
  /** The venue's wall clock (tz + business-day cutover). */
  readClock: () => Promise<ScheduleClock>;
  /** In-memory outcome holder: each destination's last result, and a run that stopped before any
   * destination. Passed straight to the sweep; optional so tests that
   * ignore alerts omit it. */
  outcomes?: BackupOutcomeHolder;
  log: Logger;
  /** DI for tests; defaults to `openVenueDatabase`. */
  openVenue?: (directory: string) => Promise<VenueDatabase>;
  onScheduled?: (at: number | null, cloud: boolean) => void;
  cloudTarget?: CloudArchiveTarget;
  liveCopy?: () => boolean;
  readCloudStatus?: () => Promise<CloudConnectionStatus>;
  /** DI for tests; defaults to `buildBackupBackend`. */
  buildBackend?: (dest: BackupDestination) => StorageBackend;
  /** DI for tests; defaults to `readDestinationStatus`'s own limit. */
  statusReadTimeoutMs?: number;
  now?: () => Date;
  /** DI for tests; defaults to `steadyNow`. */
  steadyNow?: () => number;
  onReloaded?: () => void;
  stagingTurn?: StagingTurn;
  /** Passed to each run as `installationStartedAt`; absent, a run deletes no old backup. */
  readInstallationStart?: () => Promise<Date | null>;
  /** Passed to each run as `latestClockStep`; absent, no archive is held across a step. */
  latestClockStep?: () => Promise<LatestClockStep>;
  /** Passed to each run as `onArchivesDeleted`. */
  recordArchivesDeleted?: (deleted: readonly DeletableArchive[], at: Date) => Promise<void>;
  /** DI for tests; passed to each run. */
  statfs?: Statfs;
  /** DI for tests; decides which folders the note names as on the venue's disk. */
  deviceOf?: DeviceOf;
}

/** The size of the venue database file, without its write-ahead file; a missing file counts as
 * empty. */
export async function venueStagingEstimate(venueDir: string): Promise<number> {
  try {
    return (await stat(join(venueDir, VENUE_FILE))).size;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return 0;
  }
}

export { keyFingerprint } from "./backup-key-fingerprint.js";

export class BackupSupervisor {
  readonly #deps: BackupSupervisorDeps;
  readonly #buildBackend: (dest: BackupDestination) => StorageBackend;
  #controller: AbortController | undefined;
  #running: Promise<BackupSchedulePass> | undefined;
  #download: { controller: AbortController; pending: Promise<unknown> } | undefined;
  #schedule: ReturnType<typeof createBackupSchedule> | undefined;
  #loadedAsPrimary = false;
  #backends: StorageBackend[] = [];
  #db: VenueDatabase | undefined;
  #config: BackupConfig | undefined;
  #unopened:
    Pick<BackupRuntimeStatus, "revision" | "destinations" | "cloud" | "schedule"> | undefined;
  #loadErrorCode: string | null = null;
  #loadFailures: LoadFailure[] = [];
  #lastCleanLoadAt: string | null = null;
  #reloading = false;
  /** Shutdown is terminal, including a reload still opening its resources. */
  #stopped = false;
  #sweep: SweepRecords = new Map();
  readonly #statusClients: StatusClients;
  #noteTurns: Promise<void> = Promise.resolve();

  constructor(deps: BackupSupervisorDeps) {
    this.#deps = deps;
    this.#buildBackend = deps.buildBackend ?? buildBackupBackend;
    this.#statusClients = new StatusClients(
      (dest) => this.#buildBackend(dest),
      (backend) => this.#closeBackends([backend]),
    );
  }

  /** Latched: a concurrent reload throws `backup.reload_in_progress` rather than racing two
   * teardowns. */
  async reload({ resumeCloudDeadline = false } = {}): Promise<void> {
    if (this.#reloading) throw new AppError("backup.reload_in_progress", {});
    this.#reloading = true;
    try {
      // Every reload clears it first, so a reload that throws or leaves backups off leaves none
      // unless the deletion itself fails, which is logged.
      await this.#inNoteTurn(() => this.#deleteNote());
      const outcomes = this.#deps.outcomes;
      if (this.#schedule?.activeRun?.kind === "manual" && outcomes) {
        const at = this.#now().toISOString();
        outcomes.runStopped = { code: "backup.settings_changed", at, since: at };
      }
      await this.#teardown();
      if (this.#stopped) return;
      const loaded = await this.#deps.buildConfig();
      if (this.#stopped) return; // a stop() landed during buildConfig — don't adopt this config
      let cfg: BackupConfig | undefined;
      if (loaded !== undefined && "loadErrorCode" in loaded) {
        const detail = loaded.loadErrorDetail;
        this.#deps.log("error", "backup.archive_settings_unusable", {
          errorCode: loaded.loadErrorCode,
          ...(detail === undefined ? {} : { detail }),
        });
        this.#loadErrorCode = loaded.loadErrorCode;
        this.#loadFailures = [
          Object.freeze({
            at: this.#now().toISOString(),
            code: loaded.loadErrorCode,
            detail: detail === undefined ? null : Object.freeze({ ...detail }),
            recordDigest: loaded.record?.digest ?? null,
            recordWrittenAt: loaded.record?.writtenAt ?? null,
          }),
          ...this.#loadFailures,
        ].slice(0, KEPT_LOAD_FAILURES);
        cfg = undefined;
      } else {
        this.#loadErrorCode = null;
        this.#lastCleanLoadAt = this.#now().toISOString();
        cfg = loaded;
      }
      this.#unopened = undefined;
      this.#config = cfg;
      this.#statusClients.keepOnly(cfg?.enabled === true ? cfg.destinations : []);
      this.#sweep = new Map();
      this.#loadedAsPrimary = this.#deps.readSingletonRole() === "primary";
      if (
        cfg === undefined ||
        !cfg.enabled ||
        cfg.recoveryKey === undefined ||
        cfg.keyNumber === undefined ||
        cfg.masterKeyId === undefined ||
        cfg.masterKeyDay === undefined ||
        !this.#loadedAsPrimary
      ) {
        // #config is kept so `current()` can report the destinations/schedule; enabled stays false
        // because `#db` is undefined (nothing was opened) — a non-primary reads disabled.
        this.#deps.log("info", "backup.disabled", {});
        return;
      }
      const openVenue = this.#deps.openVenue ?? openVenueDatabase;
      let db: VenueDatabase | undefined;
      try {
        // A venue directory that will not open leaves backup OFF rather than throwing out of reload.
        db = await openVenue(this.#deps.venueDir);
      } catch (err) {
        if (db !== undefined) await db.close().catch(() => {});
        const { revision, destinations, cloud, schedule } = this.current();
        this.#unopened = { revision, destinations, ...(cloud && { cloud }), schedule };
        this.#deps.log("error", "backup.disabled_open_failed", { errorCode: codeOf(err) });
        this.#config = undefined;
        this.#statusClients.keepOnly([]);
        return;
      }
      if (this.#stopped) {
        await db?.close().catch(() => {});
        return;
      }
      const venue = db;
      // Unlike a venue that will not open, this rethrows, so a save answers `reloadErrorCode`.
      const backends: StorageBackend[] = [];
      try {
        for (const dest of cfg.destinations) backends.push(this.#buildBackend(dest));
      } catch (err) {
        this.#closeBackends(backends);
        await venue.close().catch(() => {});
        throw err;
      }
      this.#db = venue;
      const controller = new AbortController();
      this.#controller = controller;
      this.#backends = backends;
      this.#schedule = createBackupSchedule({
        backends: this.#backends,
        resumeCloudDeadline,
        cloud:
          cfg.cloud && this.#deps.cloudTarget
            ? {
                target: this.#deps.cloudTarget,
                readClock: this.#deps.readClock,
                liveCopy: this.#deps.liveCopy,
              }
            : undefined,
        ...this.#captureInputs(venue),
        backupKey: backupKeyFrameInput({
          key: cfg.recoveryKey,
          keyNumber: cfg.keyNumber,
          masterKeyId: cfg.masterKeyId,
          masterKeyDay: cfg.masterKeyDay,
        }),
        schedule: cfg.schedule,
        retain: cfg.retain,
        retainDays: cfg.retainDays,
        restoredAt: cfg.restoredAt,
        destinationTimeoutMs: cfg.destinationTimeoutMs,
        jitterSeed: this.#deps.jitterSeed,
        readClock: this.#deps.readClock,
        steadyNow: this.#deps.steadyNow,
        outcomes: this.#deps.outcomes,
        onRunStoppedChanged: () => this.#publish(),
        onRunChanged: () => this.#publish(),
        installationStartedAt: this.#deps.readInstallationStart,
        latestClockStep: this.#deps.latestClockStep,
        onArchivesDeleted: this.#deps.recordArchivesDeleted,
        signal: controller.signal,
        onScheduled: (at) => this.#deps.onScheduled?.(at, cfg.cloud === true),
        onDestinationResult: (result) => {
          // A replaced sweep is aborted before `reload()` waits for it, and its in-flight tick can
          // still report a store under the OLD key during that wait.
          if (!controller.signal.aborted) this.#recordResult(result);
        },
        onUploaded: (id) => {
          if (!controller.signal.aborted) this.#recordUpload(id);
        },
        onConfirmed: async (id, capturedAt) => {
          if (cfg.destinations.some((d) => d.id === id && d.kind === "s3"))
            await saveBackupConfirmation(this.#deps.stateDir, capturedAt, this.#deps.log);
        },
      });
      await this.#inNoteTurn(() => this.#writeNote(backends));
    } finally {
      this.#reloading = false;
      this.#publish();
      this.#deps.onReloaded?.();
    }
  }

  async pass(now: Date, signal: AbortSignal): Promise<BackupSchedulePass> {
    const retry = () => ({ nextDueAt: new Date(now.getTime() + 60_000) });
    if (this.#reloading) return retry();
    if (this.#stopped || signal.aborted) return { nextDueAt: null };
    if (!this.#loadedAsPrimary) {
      try {
        await this.reload();
      } catch (error) {
        if (error instanceof AppError && error.code === "backup.reload_in_progress") return retry();
        throw error;
      }
    }
    if (this.#schedule === undefined) return { nextDueAt: null };
    const running = this.#schedule.pass(now, AbortSignal.any([signal, this.#controller!.signal]));
    this.#running = running;
    try {
      return await running;
    } finally {
      if (this.#running === running) this.#running = undefined;
    }
  }

  runNow(): Promise<void> {
    if (this.#deps.readSingletonRole() !== "primary") throw new AppError("backup.not_primary", {});
    if (this.#reloading) throw new AppError("backup.reload_in_progress", {});
    if (this.#stopped || this.#schedule === undefined || this.#controller === undefined) {
      throw new AppError("backup.not_enabled", {});
    }
    const running = this.#schedule.start("manual", this.#controller.signal);
    if (running === undefined) throw new AppError("backup.run_in_progress", {});
    return running;
  }

  async runForUpgrade(signal: AbortSignal): Promise<boolean> {
    const schedule = this.#schedule;
    const controller = this.#controller;
    if (!schedule || !controller || this.#reloading || this.#stopped) return false;
    const active = AbortSignal.any([signal, controller.signal]);
    await waitForShutdownDrain(schedule.running, active);
    active.throwIfAborted();
    if (this.#deps.readSingletonRole() !== "primary") return false;

    // A clock correction can repeat a timestamp. Each upload replaces its sweep record.
    const before = new Map(this.#sweep);
    const run = schedule.start("manual", active);
    if (!run) return false;
    await run;
    active.throwIfAborted();
    const stored = (id: string) => {
      const result = this.#sweep.get(id);
      return result !== before.get(id) && result?.uploadErrorCode === null;
    };
    return (
      (this.#config?.cloud === true && stored("cloud")) ||
      this.#config?.destinations.some((d) => d.kind === "s3" && stored(d.id)) === true
    );
  }

  async runForShutdown(
    signal: AbortSignal,
    migrationsRoot: string | null,
    onUploadTimeout?: FileUploadCall["onUploadTimeout"],
    onFailedDestination?: (location: string) => void,
  ): Promise<void> {
    if (this.#deps.readSingletonRole() !== "primary") throw new AppError("backup.not_primary", {});
    if (this.#reloading) throw new AppError("backup.reload_in_progress", {});
    const schedule = this.#schedule;
    const cfg = this.#config;
    const controller = this.#controller;
    const recoveryKey = cfg?.recoveryKey;
    if (
      this.#stopped ||
      !schedule ||
      !cfg ||
      recoveryKey === undefined ||
      !controller ||
      cfg.cloud ||
      this.#backends.length === 0
    )
      throw new AppError("backup.not_enabled", {});
    const stopping = AbortSignal.any([signal, controller.signal]);
    await waitForShutdownDrain(schedule.running, stopping);
    stopping.throwIfAborted();
    const failedDestinations = new Set<string>();
    const running = schedule.start("manual", stopping, {
      checkSavedArchive: (archive, signal) =>
        rehearseShutdownBackup(archive, {
          ...this.#deps,
          recoveryKey,
          migrationsRoot,
          destinationTimeoutMs: cfg.destinationTimeoutMs,
          signal,
          onReadBackFailure: (id) => failedDestinations.add(id),
        }),
      onUploadTimeout,
      onDestinationResult(result) {
        if (!result.stored) failedDestinations.add(result.id);
      },
    });
    if (running === undefined) throw new AppError("backup.run_in_progress", {});
    try {
      await running;
    } catch (error) {
      const failed = cfg.destinations.find((dest) => failedDestinations.has(dest.id));
      if (failed !== undefined && !stopping.aborted) {
        const view = destinationView(failed);
        onFailedDestination?.(
          view.kind === "local-fs" ? view.dir : `${view.bucket}/${view.namespace}`,
        );
      }
      throw error;
    }
    stopping.throwIfAborted();
  }

  async runForShutdownDownload(
    attempt: AbortSignal,
    key: NonNullable<ReturnType<typeof loadBackupKey>>,
    migrationsRoot: string | null,
  ): Promise<ShutdownArchive> {
    if (this.#deps.readSingletonRole() !== "primary") throw new AppError("backup.not_primary", {});
    if (this.#reloading) throw new AppError("backup.reload_in_progress", {});
    if (this.#stopped || this.#schedule) throw new AppError("backup.not_enabled", {});
    const controller = new AbortController();
    const signal = AbortSignal.any([attempt, controller.signal]);
    return this.#runDownload(controller, async () => {
      signal.throwIfAborted();
      const archive = await this.#withVenue((venue) =>
        prepareShutdownDownload(
          backupArchiveKey(this.#now(), { nodeId: this.#deps.nodeId }),
          (downloadPath) =>
            captureBackupDownload({
              ...this.#captureInputs(venue),
              backupKey: backupKeyFrameInput(key),
              downloadPath,
              signal,
            }),
          { ...this.#deps, recoveryKey: key.key, migrationsRoot, signal },
        ),
      );
      if (signal.aborted) await archive.remove();
      signal.throwIfAborted();
      return archive;
    });
  }

  /** Writes one backup file at `downloadPath`, whatever the backup settings; a reload stops it. The
   * caller deletes what is there after any answer but `"made"`. */
  async captureDownload(input: {
    attempt: AbortSignal;
    key: NonNullable<ReturnType<typeof loadBackupKey>>;
    downloadPath: string;
    spaceFloorBytes: number;
  }): Promise<"made" | "older_key" | "settings_changed"> {
    const { attempt, key, downloadPath, spaceFloorBytes } = input;
    if (this.#deps.readSingletonRole() !== "primary") throw new AppError("backup.not_primary", {});
    if (this.#stopped) throw new AppError("backup.not_enabled", {});
    if (this.#reloading) return "settings_changed";
    const running = this.#config?.recoveryKey;
    if (running !== undefined && running !== key.key) return "older_key";
    const controller = new AbortController();
    const signal = AbortSignal.any([attempt, controller.signal]);
    try {
      await this.#runDownload(controller, () =>
        this.#withVenue((venue) =>
          captureBackupDownload({
            ...this.#captureInputs(venue),
            backupKey: backupKeyFrameInput(key),
            downloadPath,
            spaceFloorBytes,
            signal,
          }),
        ),
      );
    } catch (error) {
      if (!controller.signal.aborted || this.#stopped) throw error;
    }
    return controller.signal.aborted ? "settings_changed" : "made";
  }

  async #withVenue<T>(work: (venue: VenueDatabase) => Promise<T>): Promise<T> {
    const venue = await (this.#deps.openVenue ?? openVenueDatabase)(this.#deps.venueDir);
    try {
      return await work(venue);
    } finally {
      await venue.close().catch(() => {});
    }
  }

  /** One download at a time; a reload or a stop aborts `controller` and waits for `work`. */
  async #runDownload<T>(controller: AbortController, work: () => Promise<T>): Promise<T> {
    if (this.#download) throw new AppError("backup.run_in_progress", {});
    const pending = Promise.resolve().then(work);
    this.#download = { controller, pending };
    try {
      return await pending;
    } finally {
      this.#download = undefined;
    }
  }

  #captureInputs(venue: VenueDatabase) {
    const { modules, environment, venueDir, stateDir, nodeId, stagingTurn, statfs, now, log } =
      this.#deps;
    return {
      db: venue.venue,
      node: venue.node,
      modules,
      environment,
      resolvers: {},
      stateDir,
      venueDir,
      nodeId,
      stagingDir: join(stateDir, BACKUP_STAGING_DIR),
      stagingTurn,
      statfs,
      now,
      log,
      archive: (outFile: string, signal: AbortSignal) =>
        archiveInWorker(join(venueDir, VENUE_FILE), outFile, signal),
      stagingEstimateBytes: () => venueStagingEstimate(venueDir),
    };
  }

  /** Rewrites the note with the box's latest clock step while backups run. Never throws. */
  async noteClockStep(): Promise<void> {
    await this.#inNoteTurn(async () => {
      if (this.#schedule === undefined || this.#stopped || this.#reloading) return;
      await this.#writeNote(this.#backends);
    });
  }

  /** Note deletes and writes run one at a time, so a step's rewrite cannot land after a reload
   * deleted the note. `work` must never reject. */
  #inNoteTurn(work: () => Promise<void>): Promise<void> {
    this.#noteTurns = this.#noteTurns.then(work);
    return this.#noteTurns;
  }

  /** Leaves no note when the installation start or the clock step is unknown, or a `stop()` lands
   * meanwhile: the start must not delete by stamp alone with either unknown. */
  async #writeNote(backends: readonly StorageBackend[]): Promise<void> {
    const { nodeId, readInstallationStart } = this.#deps;
    if (readInstallationStart === undefined) return;
    let installationStartedAt: Date | null;
    let clockStep: BackupRoomNoteClockStep | undefined;
    let folders;
    try {
      installationStartedAt = await installationStartOrNull(readInstallationStart, this.#deps.log);
      if (installationStartedAt === null) return await this.#deleteNote();
      try {
        const step = (await this.#deps.latestClockStep?.()) ?? null;
        if (step === "setting") return await this.#deleteNote();
        clockStep =
          step === null
            ? undefined
            : {
                confirmedAt: new Date(step.confirmedAt).toISOString(),
                retainDays: this.#config!.retainDays,
              };
      } catch (err) {
        this.#deps.log("warn", "backup.clock_step_unreadable", {
          errorCode: codeOf(err),
          errno: errnoOf(err),
        });
        return await this.#deleteNote();
      }
      ({ folders } = await foldersOnDisk(backends, this.#deps.venueDir, this.#deps.deviceOf));
    } catch (err) {
      this.#deps.log("warn", "backup.room_note_write_failed", { errno: errnoOf(err) ?? null });
      return await this.#deleteNote();
    }
    if (this.#stopped) return await this.#deleteNote();
    // `foldersOnDisk` names each folder by the id of a backend that has a `localDir`.
    const configured = new Map(backends.map((b) => [b.id, b.localDir]));
    await writeBackupRoomNote({
      stateDir: this.#deps.stateDir,
      venueDir: this.#deps.venueDir,
      nodeId,
      installationStartedAt,
      clockStep,
      folders: folders.map((f) => ({ ...f, configuredDir: configured.get(f.destination)! })),
      now: () => this.#now(),
      log: this.#deps.log,
    });
    if (this.#stopped) await this.#deleteNote();
  }

  async #deleteNote(): Promise<void> {
    try {
      await deleteBackupRoomNote(this.#deps.stateDir);
    } catch (err) {
      this.#deps.log("error", "backup.room_note_delete_failed", { errno: errnoOf(err) ?? null });
    }
  }

  current(): BackupRuntimeStatus {
    const cfg = this.#config;
    const isPrimary = this.#deps.readSingletonRole() === "primary";
    return {
      enabled: cfg !== undefined && isPrimary && this.#db !== undefined,
      isPrimary,

      revision: cfg?.revision ?? null,
      storedDisabled: cfg !== undefined && !cfg.enabled,
      loadErrorCode: this.#loadErrorCode,
      destinations: cfg?.destinations.map(destinationView) ?? [],
      ...(cfg?.cloud ? { cloud: true } : {}),
      schedule: cfg?.schedule,
      retention: cfg === undefined ? undefined : { count: cfg.retain, days: cfg.retainDays },
      keyFingerprint: cfg?.recoveryKey === undefined ? undefined : keyFingerprint(cfg.recoveryKey),
      keyRotatedAt: cfg?.keyRotatedAt,
      recoveryKey: cfg?.recoveryKey,
    };
  }

  get openFailed(): boolean {
    return this.#unopened !== undefined;
  }

  watchSettings(): BackupRuntimeStatus {
    return { ...this.current(), ...this.#unopened };
  }

  get runStartedAt(): string | undefined {
    return this.#schedule?.activeRun?.startedAt;
  }

  plannedAfter(
    schedule = this.#config?.schedule ?? this.#unopened?.schedule,
  ): PlannedAfter | undefined {
    if (!schedule) return undefined;
    // One read shared by every destination: the alerts route calls this inside a transaction, where
    // queries must not run side by side.
    let clock: Promise<ScheduleClock> | undefined;
    return async (last) =>
      nextFireMs(schedule, await (clock ??= this.#deps.readClock()), last, this.#deps.jitterSeed);
  }

  get running(): boolean {
    return this.#schedule?.activeRun !== undefined;
  }

  /** The limit each status read of a destination answers by. */
  get statusReadTimeoutMs(): number {
    return this.#deps.statusReadTimeoutMs ?? STATUS_READ_TIMEOUT_MS;
  }

  /** The clock the kept load failures are timed by. */
  now(): Date {
    return this.#now();
  }

  /** A copy: its entries are frozen and the list is new on every call. */
  loadHistory(): BackupLoadHistory {
    return {
      failures: [...this.#loadFailures],
      lastCleanLoadAt: this.#lastCleanLoadAt,
      latestLoadFailed: this.#loadErrorCode !== null,
    };
  }

  lastOutsideBackup() {
    return lastOutsideBackup(
      this.#deps.stateDir,
      async () => this.#deps.cloudTarget?.readLastStoredAt?.() ?? null,
    );
  }

  /** `current()` plus the async per-destination freshness read and the derived `archiveUnderCurrentKey`. */
  async status(): Promise<
    BackupRuntimeStatus & {
      backupStatus: SupervisedBackupStatus;
      archiveUnderCurrentKey: boolean;
      activeRun?: ActiveBackupRun;
      runStoppedCode?: string;
    }
  > {
    const base = this.current();
    const cfg = this.#config;
    // Taken with the settings: a reload during the read replaces `#sweep`, not this one.
    const sweep = this.#sweep;
    const activeRun = this.#schedule?.activeRun;
    const runStoppedCode = this.#deps.outcomes?.runStopped?.code;
    const archiveUnderCurrentKey = () => [...sweep.values()].some((r) => r.storedUnderCurrentKey);
    if (cfg === undefined || !cfg.enabled || (!cfg.cloud && cfg.destinations.length === 0))
      return {
        ...base,
        backupStatus:
          base.loadErrorCode === null
            ? { configured: false }
            : { configured: false, loadErrorCode: base.loadErrorCode },
        archiveUnderCurrentKey: archiveUnderCurrentKey(),
      };
    const now = this.#now();
    const planned = this.plannedAfter(cfg.schedule)!;
    const { writtenAt } = cfg;
    const firstNotDue = async () =>
      writtenAt !== undefined &&
      (await planned(new Date(writtenAt)).then(
        (due) => now.getTime() < due,
        () => false,
      ));
    const supervised = async (read: DestinationStatus): Promise<SupervisedDestinationStatus> => ({
      ...read,
      ...(read.lastBackupAt === null &&
      read.readErrorCode === null &&
      (activeRun !== undefined || (await firstNotDue()))
        ? { awaitingFirst: true }
        : {}),
      ...(this.#deps.outcomes?.failed.get(read.id)?.refused ? { keyRefused: true } : {}),
      ...(sweep.get(read.id) ?? NO_RECORD),
    });
    const destinations = await Promise.all(
      cfg.destinations.map(async (dest) =>
        supervised(await this.#readDestination(dest, cfg.staleAfterMs, now, planned)),
      ),
    );
    if (cfg.cloud) {
      destinations.push(await supervised(await this.#readCloudDestination(cfg.staleAfterMs, now)));
    }
    return {
      ...base,
      ...(activeRun === undefined ? {} : { activeRun }),
      ...(runStoppedCode === undefined ? {} : { runStoppedCode }),
      backupStatus: { configured: true, destinations },
      archiveUnderCurrentKey: archiveUnderCurrentKey(),
    };
  }

  async cloudTiming() {
    const saved = await this.#deps.cloudTarget?.readCaptureState?.();
    const schedule = this.#config?.schedule ?? this.#unopened?.schedule;
    if (saved?.storedAt == null) return;
    if (!saved.weeklyVenueId || !schedule) return { storedAt: saved.storedAt };
    const lost = saved.replacementDueAt !== undefined;
    const good = lost ? saved.confirmedAt : saved.storedAt;
    return {
      storedAt: saved.storedAt,
      lost,
      lastGood: good === undefined ? undefined : new Date(good).toISOString(),
      due:
        saved.replacementDueAt ??
        weeklyCloudDueMs(
          schedule,
          await this.#deps.readClock(),
          new Date(saved.storedAt),
          saved.weeklyVenueId,
          this.#deps.jitterSeed,
        ),
    };
  }

  async #readCloudDestination(staleAfterMs: number, now: Date): Promise<DestinationStatus> {
    try {
      const status = await this.#deps.readCloudStatus?.();
      if (cloudDisconnected(status)) {
        const last = await this.#deps.cloudTarget?.readLastStoredAt?.().catch(() => null);
        return {
          // `lastBackupStartedAt` stays null: a removal asks it whether a backup was made since a
          // takeover, and the box's own old record is no answer.
          ...unreadDestination("cloud", "backup.cloud_disconnected"),
          ...(last == null
            ? {}
            : {
                lastBackupAt: new Date(last).toISOString(),
                ageSeconds: Math.max(0, Math.floor((now.getTime() - last) / 1000)),
              }),
          ...(status?.installation?.wentLive ? { cloudElsewhere: true } : {}),
        };
      }
      if (!cloudArchiveAvailable(status)) {
        return unreadDestination("cloud", "cloud.unavailable");
      }
      const timing = await this.cloudTiming();
      if (timing?.due !== undefined) {
        const last = timing.lastGood ?? null;
        return {
          ...unreadDestination("cloud", null),
          lastBackupAt: last,
          lastBackupStartedAt: last,
          ageSeconds: last
            ? Math.max(0, Math.floor((now.getTime() - Date.parse(last)) / 1000))
            : null,
          stale:
            now.getTime() - timing.due > 86_400_000 ||
            timing.storedAt - now.getTime() > staleAfterMs,
        };
      }
      const storedAt = timing?.storedAt;
      if (storedAt == null) return unreadDestination("cloud", null);
      const ageMs = now.getTime() - storedAt;
      return {
        id: "cloud",
        lastBackupAt: new Date(storedAt).toISOString(),
        // The cloud records the capture's `capturedAt`, the run's start, as its stored time.
        lastBackupStartedAt: new Date(storedAt).toISOString(),
        ageSeconds: Math.max(0, Math.floor(ageMs / 1000)),
        stale: ageMs > staleAfterMs || ageMs < -staleAfterMs,
        readErrorCode: null,
      };
    } catch (error) {
      return unreadDestination("cloud", codeOf(error));
    }
  }

  /** Answers by the read limit, on the status reads' own client for `dest`. */
  #readDestination(
    dest: BackupDestination,
    staleAfterMs: number,
    now: Date,
    planned: PlannedAfter,
  ): Promise<DestinationStatus> {
    return this.#statusClients.read(dest, (backend) =>
      readDestinationStatus(
        backend,
        staleAfterMs,
        now,
        this.#deps.nodeId,
        this.#deps.statusReadTimeoutMs,
        planned,
      ),
    );
  }

  #publish(): void {
    if (this.#deps.bus) publishState(this.#deps.bus, "backup_status", this.#deps.log);
  }

  /** Counted as stored before its pruning finishes; the pruning code stands until that pruning's
   * result arrives. */
  #recordUpload(id: string): void {
    this.#sweep.set(id, {
      storedUnderCurrentKey: true,
      uploadErrorCode: null,
      pruneErrorCode: this.#sweep.get(id)?.pruneErrorCode ?? null,
    });
    this.#publish();
  }

  /** A store stays counted for the rest of the sweep; an upload code is cleared only by a later
   * store, and a pruning code only by a later store whose pruning succeeded. */
  #recordResult(result: DestinationResult): void {
    const prev = this.#sweep.get(result.id);
    const cloud = result.id === "cloud";
    this.#sweep.set(result.id, {
      storedUnderCurrentKey: !cloud && ((prev?.storedUnderCurrentKey ?? false) || result.stored),
      uploadErrorCode: result.uploadErrorCode,
      pruneErrorCode: result.stored ? result.pruneErrorCode : (prev?.pruneErrorCode ?? null),
    });
    this.#publish();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    this.#statusClients.closeAll();
    await this.#teardown();
  }

  /** Abort the sweep, await its settle, and close its database handle — the reload-safe teardown, so
   * a reconfigure never leaks the old connection nor leaves a tick running against a closing one. */
  async #teardown(): Promise<void> {
    this.#controller?.abort();
    this.#download?.controller.abort();
    const pass = this.#running;
    const run = this.#schedule?.running;
    await Promise.allSettled([pass, run, this.#download?.pending]);
    if (this.#schedule !== undefined) this.#deps.onScheduled?.(null, false);
    this.#closeBackends(this.#backends.splice(0));
    if (this.#db !== undefined) await this.#db.close().catch(() => {});
    this.#controller = undefined;
    this.#running = undefined;
    this.#schedule = undefined;
    this.#db = undefined;
  }

  #closeBackends(backends: StorageBackend[]): void {
    for (const backend of backends) {
      try {
        backend.close();
      } catch (err) {
        this.#deps.log("warn", "backup.destination_close_failed", {
          destination: backend.id,
          errorCode: codeOf(err),
        });
      }
    }
  }

  #now(): Date {
    return (this.#deps.now ?? (() => new Date()))();
  }
}

export function backupsJob(supervisor: BackupSupervisor, isPrimary: () => boolean): JobDefinition {
  return {
    name: "backups.scheduled",
    applies: isPrimary,
    minSleepMs: 1_000,
    maxSleepMs: MAX_SLEEP_MS,
    backoff: { firstMs: 60_000, maxMs: MAX_SLEEP_MS },
    pass: ({ now, signal }) => supervisor.pass(now, signal),
    onStop: () => supervisor.stop(),
  };
}
