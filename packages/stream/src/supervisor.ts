import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { AppError, hasCode, isAppError } from "@waitron/shared";
import { loggableErrorName } from "./bucket-error-names.js";
import { bucketClockOffset, levelFolder, newestOf, newestUpload } from "./bucket-times.js";
import { isPreconditionFailure } from "./conditional.js";
import "./errors.js";
import { CommitLog, computeLag } from "./freshness.js";
import { claimGeneration, generationPrefix, markerKey, pruneGenerations } from "./generations.js";
import {
  LITESTREAM_VERSION,
  SYNC_SOCKET_ENV,
  litestreamConfig,
  litestreamEnv,
  litestreamMetaDir,
  replicaUrl,
} from "./litestream.js";
import {
  KILL_GRACE_MS,
  readCommandLine,
  checkReplicatedPosition,
  litestreamExecutable,
  spawnLitestream,
  type ChildHandle,
  type SpawnFn,
} from "./litestream-process.js";
import { serveCredentials } from "./litestream-credentials.js";
import { generationName, isKeySegment } from "./names.js";
import type { ListedObject, ObjectStore } from "./object-store.js";
import {
  pointerKey,
  pointerMessage,
  readPointer,
  writePointer,
  type BucketPointerRecovery,
  type SentPointers,
  type SignedPointer,
  type StreamPointer,
} from "./pointer.js";
import { CONFIG_FILE, writerConfig, cloudOpening, openingProbe } from "./supervisor-resume.js";
import { probeBucket } from "./probe.js";
import { createS3ObjectStore, type BucketConfig } from "./s3-store.js";
import { abortableSleep } from "./store-call.js";

export type StreamLog = (
  level: "info" | "warn" | "error",
  event: string,
  fields?: Record<string, unknown>,
) => void;

export type StreamState = "off" | "opening" | "streaming" | "paused" | "refused";

export interface StreamStatus {
  state: StreamState;
  /** The generation this box is writing, or opening; null before one is claimed. */
  generation: string | null;
  /** Why the state is what it is, as a short tag (`side_file_limit`, `pointer_changed`, …). */
  reason: string | null;
  /** When `state` last changed, by this box's clock. */
  stateSince: string;
  /** Set while the bucket refuses this box's key or fails the safe-write check; its reason. */
  bucketProblem: { reason: string; since: string } | null;
  /**
   * How long the oldest commit not yet seen in the bucket has waited; 0 when nothing waits.
   * Computed whatever the state: a supervisor that stopped by itself still counts the commits it
   * hears, and only `stop()` ends the hearing.
   */
  lagMs: number;
  /** The newest file seen in the live generation, by the bucket's clock. */
  lastConfirmedUploadAt: string | null;
  /** First daily prune unable to read this generation's clock marker; absent once read. */
  pruneBlockedSince?: string;
}

/**
 * A copy whose bucket settings are stored here, or could not be read, and that has no supervisor
 * running; `reason` says why.
 */
export interface StreamNotStarted {
  state: "off";
  reason: string;
  stateSince: string;
  /** The last copy seen there since this process started. */
  lastConfirmedUploadAt?: string;
}

/**
 * What the server's readers take: a supervisor's status; a copy set up but not started; or plain
 * off, when no copy is set up on this box or it is not the one that sends it.
 */
export type StreamView = StreamStatus | StreamNotStarted | { state: "off" };

type StreamCore = Omit<StreamStatus, "lagMs" | "lastConfirmedUploadAt">;

/** Everything the supervisor needs; it opens no database and reads no settings itself. */
export interface SupervisorDeps {
  litestreamBin: string;
  preserveBucketProblemSince?: boolean;
  /** Give each replication process a private socket to confirm its uploaded position for shutdown. */
  prepareShutdownSync?: boolean;
  onStateChange?: () => void;
  /** Absolute path of `venue.db`. */
  venueDbPath: string;
  /** A directory the supervisor may write Litestream's configuration into. */
  configDir: string;
  bucket: BucketConfig;
  cloud?: boolean;
  freshCloud?: boolean;
  streamKey: string;
  recovery?: BucketPointerRecovery;
  streamId: string;
  nodeId: string;
  /** The membership term this box holds: written into every generation name and the pointer. */
  term: number;
  /** Signs `message` with this node's membership key; the base64 signature. */
  sign(message: string): Promise<string>;
  /** Folds the side file back into `venue.db`; `reclaimed` is false while something still reads it. */
  foldBack(): Promise<{ reclaimed: boolean }>;
  /** The side file's size in bytes, 0 when there is none. */
  walBytes(): Promise<number>;
  walLimitBytes: number;
  now(): Date;
  /**
   * Milliseconds from a clock that correcting the time of day does not move; default
   * {@link steadyMs}. Freshness is measured on it.
   */
  monotonic?: () => number;
  log: StreamLog;
  spawn?: SpawnFn;
  store?: ObjectStore;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Default {@link STOP_WAIT_MS}. */
  stopWaitMs?: number;
  /** Reads a PID's command line; default {@link readCommandLine}. */
  readCommandLine?: (pid: number) => Promise<string | null>;
  /** Subscribes to the venue database's commits; returns the unsubscribe. */
  onCommit(listener: () => void): () => void;
  /** Shared by every supervisor one process starts for this venue; see `SentPointers`. */
  sentPointers: SentPointers;
}

/** How often, while streaming, the side file is measured. */
export const TICK_MS = 60_000;
/**
 * How often, while opening, the bucket is asked whether the first full copy has landed, and the side
 * file is measured.
 */
export const OPEN_POLL_MS = 2_000;
/** How long an opening that failed waits before trying again. */
export const OPEN_RETRY_MS = 30_000;
/** Waits before each restart of a Litestream that exited; the last one repeats. */
export const RESTART_BACKOFF_MS: readonly number[] = [
  1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000,
];
/** A Litestream that ran this long before exiting starts its backoff from the beginning again. */
export const HEALTHY_RUN_MS = 60_000;
/** How long `litestream version` may take. */
const VERSION_TIMEOUT_MS = 10_000;
/** How long `stop()` waits for the run to end before leaving it behind. */
const STOP_WAIT_MS = 1_000;
/** How often old generations are pruned, at most. */
export const PRUNE_EVERY_MS = 24 * 60 * 60_000;
/** A generation untouched for this long, and not the live one, is deleted. */
export const PRUNE_WINDOW_MS = 168 * 60 * 60_000;
/** Level 0's retention as the configuration sets it (`l0-retention: 5m`, `./litestream.ts`). */
export const L0_RETENTION_MS = 5 * 60_000;
/** How often, while streaming, the bucket's safe-write check is repeated. */
const PROBE_EVERY_MS = 24 * 60 * 60_000;
/**
 * How often a bucket that failed a read, or has a problem named, is checked again, and how often
 * a bucket that stays unreadable is logged.
 */
const CLASSIFY_EVERY_MS = 10 * 60_000;
/**
 * How often, while streaming, the bucket is read with no change waiting, no failed read and no
 * problem named.
 */
const QUIET_READ_EVERY_MS = 10 * 60_000;
/** A read of the bucket unanswered this long is given up on, and the next tick starts another. */
export const READ_DEADLINE_MS = 5 * 60_000;
/** Beside the configuration: the PID of the Litestream this supervisor started. */
const PID_FILE = "litestream.pid";

/**
 * The side file size at which Litestream is stopped and the file folded back: below the
 * largest side file anything here has been measured trading against.
 */
export const DEFAULT_WAL_LIMIT_BYTES = 256 * 1024 * 1024;

/**
 * Litestream's exit as one word from a fixed list. Its output can carry the bucket, the endpoint and
 * the access key id, and the recovery page shows the log's tail unauthenticated
 * (`apps/server/src/recovery-surface.ts`), so the output itself is never logged. `disk_full` is Go's
 * text for ENOSPC; no run has filled a disk under Litestream, so a real full disk may read otherwise.
 */
export function exitCategory(code: number | null, output: string): string {
  if (/no space left on device/i.test(output)) return "disk_full";
  if (/access denied|AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch|\b403\b/i.test(output)) {
    return "bucket_refused";
  }
  if (/no such host|connection refused|i\/o timeout|context deadline exceeded/i.test(output)) {
    return "bucket_unreachable";
  }
  if (code === null) return "signal";
  return "other";
}

/** False when there is no such process (or it is not ours to signal). */
const sendSignal = (pid: number, signal: NodeJS.Signals | 0): boolean => {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
};

/**
 * A file whose range starts at transaction 1, at any level, is a full copy (LTX's `IsSnapshot`), and
 * a restore follows the chain on from it. Keys are `<level as 4 hex digits>/<min>-<max>.ltx` under
 * the generation.
 */
const FULL_COPY = /^[0-9a-f]{4}\/0{15}1-[0-9a-f]{16}\.ltx$/;

const replicateArgs = (configPath: string): string[] => ["replicate", "-config", configPath];

const codeOf = (error: unknown): string => (isAppError(error) ? error.code : "unknown");

type FailureFields = { errorCode: string; status?: number; errorName?: string };

/**
 * When the bucket answered, the line carries its HTTP status and the error's name as
 * `loggableErrorName` passes it. A 2xx status means the request was answered and the failure was
 * found inside the answer.
 */
function failureFields(error: unknown): FailureFields {
  const errorCode = codeOf(error);
  if (isAppError(error) && hasCode(error, "backup.stream_request_failed")) {
    const { status, name } = error.params;
    if (typeof status === "number")
      return { errorCode, status, errorName: loggableErrorName(name) };
  }
  return { errorCode };
}

/**
 * `process.hrtime`'s clock in milliseconds. Node's documentation for it: "These times are relative
 * to an arbitrary time in the past, and not related to the time of day and therefore not subject to
 * clock drift" (`doc/api/process.md`, v26.x).
 */
export const steadyMs = (): number => Number(process.hrtime.bigint()) / 1e6;

type ShutdownReplica = { socket: string; stopped: AbortController };

interface Keeper {
  stop(): Promise<void>;
}

/**
 * Streams `venue.db` into a generation this box opened, and keeps it streaming.
 *
 * Opening: claim the generation with a create-only marker, start Litestream into it,
 * wait until a full copy is visible in the bucket, then move `current.json` only if it is unchanged
 * since it was read at the start. A pointer that changed to anything but a pointer this process sent
 * (see `#movePointer`) stops the supervisor, which reads `refused`. Nothing on the sale path waits for any of it: `start()`
 * returns once the work is scheduled.
 *
 * It restarts an exited Litestream with a backoff. From the moment Litestream starts, the side file
 * is measured on a timer whatever the bucket is doing; at the limit Litestream is stopped, the file
 * folded back and the bucket waited for. The SAME generation then resumes from
 * Litestream's kept local state, unless its first full copy had not landed, when the next attempt
 * opens a new one.
 *
 * The run checks its signal after every wait and throws once stopped, so a bucket call that answers
 * after `stop()` gave up on it starts nothing.
 */
export class StreamSupervisor {
  readonly #deps: SupervisorDeps;
  readonly #store: ObjectStore;
  readonly #spawn: SpawnFn;
  readonly #sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly #stopWaitMs: number;
  readonly #monotonic: () => number;
  readonly #sentPointers: SentPointers;
  #status: StreamCore;
  #controller: AbortController | undefined;
  #run: Promise<void> = Promise.resolve();
  #keeper: Keeper | undefined;
  #shutdownReplica: ShutdownReplica | undefined;
  /** Settles once every Litestream a pause, a failure or stop() began stopping has exited. */
  #retiring: Promise<void> = Promise.resolve();
  #versionExit: Promise<unknown> = Promise.resolve();
  #env: Readonly<Record<string, string>> = {};
  #lastPruneAt = Number.NEGATIVE_INFINITY;
  #pruning = false;
  readonly #commits = new CommitLog();
  /** Set by `start()`, which `stop()` requires before it does anything. */
  #unsubscribe!: () => void;
  /** The newest file seen in the live generation, by the bucket's clock. */
  #newestUploadAt: Date | null = null;
  /** The bucket's clock minus {@link SupervisorDeps.monotonic}'s reading. */
  #skewMs = 0;
  /** True once {@link #skewMs} is the bucket's clock, read for the live generation. */
  #bucketClockRead = false;
  /** The live generation's marker write, by the steady clock, so a failed read can be retried. */
  #markerWrite: { key: string; started: number; ended: number } | null = null;
  #lastProbeAt = 0;
  #lastClassifyAt = Number.NEGATIVE_INFINITY;
  /** Numbers each bucket check the stream starts, so a late answer can tell a newer one began. */
  #checkSeq = 0;
  /** When a bucket that cannot be read was last logged; null while reads succeed. */
  #unreadableLoggedAt: number | null = null;

  constructor(deps: SupervisorDeps) {
    this.#deps = deps;
    this.#store = deps.store ?? createS3ObjectStore(deps.bucket);
    this.#spawn = deps.spawn ?? spawnLitestream;
    this.#sleep = deps.sleep ?? abortableSleep;
    this.#stopWaitMs = deps.stopWaitMs ?? STOP_WAIT_MS;
    this.#monotonic = deps.monotonic ?? steadyMs;
    this.#sentPointers = deps.sentPointers;
    this.#status = {
      state: "off",
      generation: null,
      reason: null,
      stateSince: deps.now().toISOString(),
      bucketProblem: null,
    };
  }

  status(): StreamStatus {
    return {
      ...this.#status,
      lagMs: this.#lagWith(this.#newestUploadAt).lagMs,
      lastConfirmedUploadAt: this.#newestUploadAt?.toISOString() ?? null,
    };
  }

  async checkShutdownUpload(
    signal: AbortSignal,
    sameTarget: () => Promise<boolean> = async () => true,
  ): Promise<boolean> {
    const replica = this.#shutdownReplica;
    const generation = this.#status.generation;
    if (replica === undefined || this.#keeper === undefined || this.#status.state !== "streaming")
      return false;
    const checked = await checkReplicatedPosition(
      this.#spawn,
      this.#deps.litestreamBin,
      this.#deps.configDir,
      replica.socket,
      this.#deps.venueDbPath,
      AbortSignal.any([signal, replica.stopped.signal]),
    );
    return (
      checked &&
      (await sameTarget()) &&
      this.#shutdownReplica === replica &&
      this.#keeper !== undefined &&
      this.#status.generation === generation &&
      this.#status.state === "streaming" &&
      !signal.aborted
    );
  }

  /** Schedules the work and returns: nothing here waits for the bucket. */
  async start(): Promise<void> {
    if (this.#controller !== undefined) return;
    // The store calls this as soon as the commit is made, so the steady clock's reading here is the
    // commit's time.
    this.#unsubscribe = this.#deps.onCommit(() => this.#commits.record(this.#monotonic()));
    const controller = new AbortController();
    this.#controller = controller;
    this.#run = this.#main(controller.signal).catch(async (error: unknown) => {
      if (!controller.signal.aborted) await this.#fail(error);
    });
  }

  /** Ends the run and Litestream with it; the status keeps `supervisor_failed` as its reason. */
  async #fail(error: unknown): Promise<void> {
    this.#deps.log("error", "stream.supervisor_failed", { errorCode: codeOf(error) });
    this.#controller?.abort();
    await this.#stopChild();
    this.#set("off", "supervisor_failed");
  }

  /** Stops Litestream and the run. */
  async stop(): Promise<void> {
    const controller = this.#controller;
    if (controller === undefined) return;
    controller.abort();
    this.#unsubscribe();
    await this.#stopChild();
    await Promise.race([this.#run, delay(this.#stopWaitMs, undefined, { ref: false })]);
    await this.#stopChild();
    await this.#versionExit;
    this.#set("off", "stopped");
  }

  async #main(signal: AbortSignal): Promise<void> {
    await this.#stopLeftover();
    signal.throwIfAborted();
    if (!this.#configurationIsSafe()) return;
    if (!(await this.#binaryIsPinned(signal))) return;
    const credentials = this.#deps.bucket.credentials;
    const provider = credentials && (await serveCredentials(credentials));
    try {
      if (provider) Object.assign(this.#env, provider.env);
      const generation = await this.#open(signal);
      if (generation === null) return;
      await this.#stream(generation, signal);
    } finally {
      // Litestream can renew access during its final upload after the stop signal.
      if (provider) await this.#stopChild().finally(() => provider.close());
    }
  }

  /**
   * Every check on what reaches Litestream, made once before anything touches the bucket: they
   * depend only on the settings, so a refusal is final, where retrying it would claim a new, empty
   * generation on every attempt. A generation name is always one key segment, so a sample name
   * stands for every one this run opens.
   */
  #configurationIsSafe(): boolean {
    const { bucket, venueDbPath, streamId, nodeId, term } = this.#deps;
    try {
      if (!isKeySegment(streamId))
        throw new AppError("backup.stream_name_invalid", { field: "streamId", value: streamId });
      this.#env = litestreamEnv(bucket, this.#deps.streamKey);
      const sample = generationName(term, nodeId, this.#deps.now());
      litestreamConfig({ dbPath: venueDbPath, replicaUrl: replicaUrl(bucket, sample) });
      return true;
    } catch (error) {
      const field =
        isAppError(error) &&
        (hasCode(error, "backup.stream_config_unsafe") ||
          hasCode(error, "backup.stream_name_invalid"))
          ? error.params.field
          : undefined;
      this.#deps.log("error", "stream.config_unsafe", { errorCode: codeOf(error), field });
      this.#refuse("config_unsafe");
      return false;
    }
  }

  async #binaryIsPinned(signal: AbortSignal): Promise<boolean> {
    for (let firstTry = true; ; firstTry = false) {
      const probe = this.#spawn(this.#deps.litestreamBin, ["version"], {});
      this.#versionExit = probe.exited;
      const timeout = new AbortController();
      const late = this.#sleep(VERSION_TIMEOUT_MS, AbortSignal.any([signal, timeout.signal]));
      const code = await Promise.race([probe.exited, late.then(() => "timeout" as const)]);
      timeout.abort();
      const timedOut = code === "timeout";
      if (timedOut) probe.kill();
      signal.throwIfAborted();
      if (code === 0 && probe.output().trim() === LITESTREAM_VERSION) return true;
      if (firstTry || !timedOut) {
        // A fixed reason only, never the binary's own words.
        this.#deps.log(timedOut ? "warn" : "error", "stream.litestream_unavailable", {
          exitCode: code,
          reason: timedOut ? "timeout" : code === 0 ? "version_mismatch" : "not_runnable",
        });
      }
      // A shutdown may have left changes that no upload has confirmed yet.
      if (firstTry && timedOut) this.#commits.record(this.#monotonic());
      this.#set(timedOut ? "opening" : "off", timedOut ? null : "litestream_unavailable");
      if (!timedOut) return false;
      await probe.exited;
      await this.#sleep(OPEN_RETRY_MS, signal);
      signal.throwIfAborted();
    }
  }

  /** Opens a generation and moves the pointer to it; null when refused. */
  async #open(signal: AbortSignal): Promise<string | null> {
    const { streamId, nodeId, term, recovery } = this.#deps;
    for (;;) {
      signal.throwIfAborted();
      this.#set("opening", null, null);
      let moving: Promise<unknown> = Promise.resolve();
      try {
        const { probe, offset } = await openingProbe(this.#store, this.#monotonic, signal);
        signal.throwIfAborted();
        if (!probe.ok) {
          this.#noteBucketProblem(probe.reason);
          await this.#sleep(OPEN_RETRY_MS, signal);
          continue;
        }
        this.#noteBucketProblem(null);
        this.#lastProbeAt = this.#monotonic();
        const previous = await readPointer(this.#store, streamId, {
          signal,
          requireRecovery: recovery !== undefined,
        });
        signal.throwIfAborted();
        if (previous !== null && previous.pointer.body.term > term) {
          this.#refuse("pointer_newer_term");
          return null;
        }
        if (this.#deps.cloud && previous !== null) {
          const opening = await cloudOpening(this.#deps, previous.pointer);
          if (opening === "refuse") {
            this.#refuse("pointer_changed");
            return null;
          }
          if (opening === "resume") {
            const { body } = previous.pointer;
            // A shutdown may have left changes that no upload has confirmed yet.
            this.#commits.record(this.#monotonic());
            this.#skewMs = offset;
            this.#bucketClockRead = true;
            await this.#startChild(body.generation, false, signal);
            this.#set("streaming", null, body.generation);
            this.#deps.log("info", "stream.resumed", { generation: body.generation });
            return body.generation;
          }
        }
        const generation = generationName(term, nodeId, this.#deps.now());
        const claimStarted = this.#instant();
        try {
          await claimGeneration(this.#store, streamId, generation, { signal });
        } catch (error) {
          if (!isPreconditionFailure(error)) throw error;
          await this.#sleep(1_000, signal);
          continue;
        }
        const claimEnded = this.#instant();
        signal.throwIfAborted();
        this.#newestUploadAt = null;
        await this.#measureSkew(generation, claimStarted, claimEnded, signal);
        await this.#startChild(generation, true, signal);
        this.#set("opening", null, generation);
        const overLimit = await this.#fullCopyOrLimit(generation, signal);
        if (overLimit !== null) {
          // No full copy and the pointer never moved: the next attempt opens a new generation.
          await this.#pause(generation, overLimit, signal);
          continue;
        }
        const body: StreamPointer = {
          streamId,
          term,
          nodeId,
          generation,
          writtenAt: this.#deps.now().toISOString(),
          ...(recovery === undefined ? {} : { recovery }),
        };
        const signature = await this.#unlessStopped(signal, this.#deps.sign(pointerMessage(body)));
        const pointer: SignedPointer = { body, signature };
        const moved = await this.#watchingLimit(
          generation,
          (within) => (moving = this.#movePointer(pointer, previous?.etag ?? null, within)),
          signal,
        );
        if (moved !== true) {
          await this.#stopChild();
          this.#refuse(moved);
          return null;
        }
        signal.throwIfAborted();
        this.#set("streaming", null, generation);
        this.#deps.log("info", "stream.streaming", { generation });
        return generation;
      } catch (error) {
        if (signal.aborted) throw error;
        if (
          isAppError(error) &&
          hasCode(error, "backup.stream_pointer_invalid") &&
          (error.params.reason === "other_venue" || error.params.reason === "recovery")
        ) {
          this.#refuse("folder_in_use");
          return null;
        }
        this.#deps.log("warn", "stream.open_failed", failureFields(error));
        await this.#stopChild();
        await moving.catch(() => undefined);
        await this.#sleep(OPEN_RETRY_MS, signal);
      }
    }
  }

  /**
   * Null once the first full copy is in the bucket; the side file's size if it reached the limit
   * first, when the wait on the bucket is cancelled.
   */
  async #fullCopyOrLimit(generation: string, signal: AbortSignal): Promise<number | null> {
    const attempt = new AbortController();
    const within = AbortSignal.any([signal, attempt.signal]);
    try {
      return await Promise.race([
        this.#waitForFullCopy(generation, within).then(() => null),
        this.#untilOverLimit(OPEN_POLL_MS, within),
      ]);
    } finally {
      attempt.abort();
    }
  }

  async #waitForFullCopy(generation: string, signal: AbortSignal): Promise<void> {
    const prefix = generationPrefix(generation);
    for (;;) {
      let listed: ListedObject[] = [];
      try {
        listed = await this.#store.list(prefix, { signal });
      } catch (error) {
        signal.throwIfAborted();
        this.#deps.log("warn", "stream.list_failed", failureFields(error));
      }
      signal.throwIfAborted();
      if (listed.some((object) => FULL_COPY.test(object.key.slice(prefix.length)))) {
        this.#newestUploadAt = newestOf(listed, this.#newestUploadAt);
        return;
      }
      await this.#unlessStopped(signal, this.#sleep(OPEN_POLL_MS, signal));
    }
  }

  /** Absence permits a create-only retry; recorded bytes identify a late write by this box. */
  async #movePointer(
    pointer: SignedPointer,
    previousEtag: string | null,
    signal: AbortSignal,
  ): Promise<true | "pointer_changed" | "pointer_missing"> {
    let expected = previousEtag;
    let retriedAtOnce = false;
    this.#sentPointers.add(pointer);
    try {
      await this.#sentPointers.persist?.(this.#sentPointers.snapshot());
    } catch (error) {
      this.#deps.log("warn", "stream.pointer_history_save_failed", failureFields(error));
    }
    for (;;) {
      signal.throwIfAborted();
      try {
        const retryAgainst = await writePointer(
          this.#store,
          this.#deps.streamId,
          pointer,
          expected,
          this.#sentPointers,
          { signal },
        );
        if (retryAgainst === undefined) return true;
        expected = retryAgainst;
        if (!retriedAtOnce) {
          retriedAtOnce = true;
          continue;
        }
      } catch (error) {
        signal.throwIfAborted();
        this.#deps.log("warn", "stream.pointer_write_failed", failureFields(error));
        const refused =
          isPreconditionFailure(error) ||
          (isAppError(error) &&
            hasCode(error, "backup.stream_request_failed") &&
            error.params.operation === "put" &&
            error.params.status === 404);
        if (refused) {
          // A failed read never proves absence, nor permits another refused create.
          let current: Awaited<ReturnType<ObjectStore["get"]>>;
          for (;;) {
            try {
              current = await this.#store.get(pointerKey(), { signal });
              signal.throwIfAborted();
              break;
            } catch (readError) {
              signal.throwIfAborted();
              this.#deps.log("warn", "stream.pointer_read_failed", failureFields(readError));
              await this.#sleep(OPEN_RETRY_MS, signal);
            }
          }
          if (current !== null) {
            if (current.etag === expected) {
              await this.#sleep(OPEN_RETRY_MS, signal);
              continue;
            }
            if (!this.#sentPointers.includes(current.body)) return "pointer_changed";
            expected = current.etag;
          } else {
            if (expected === null) return "pointer_missing";
            expected = null;
          }
          if (!retriedAtOnce) {
            retriedAtOnce = true;
            continue;
          }
        }
      }
      await this.#sleep(OPEN_RETRY_MS, signal);
    }
  }

  /**
   * `work`'s answer. `work` must not start or stop Litestream: at the limit, this pauses and resumes
   * the generation while `work` carries on. `work` is aborted if this throws.
   */
  async #watchingLimit<T>(
    generation: string,
    work: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const attempt = new AbortController();
    const within = AbortSignal.any([signal, attempt.signal]);
    const done = work(within).then((value) => ({ value }));
    try {
      for (;;) {
        const watch = new AbortController();
        const outcome = await Promise.race([
          done,
          this.#untilOverLimit(OPEN_POLL_MS, AbortSignal.any([within, watch.signal])),
        ]).finally(() => watch.abort());
        signal.throwIfAborted();
        if (typeof outcome !== "number") return outcome.value;
        await this.#pauseAndResume(generation, outcome, signal);
      }
    } finally {
      attempt.abort();
    }
  }

  async #stream(generation: string, signal: AbortSignal): Promise<void> {
    let reading: { since: number; cancel: AbortController } | undefined;
    let lastReadAt = Number.NEGATIVE_INFINITY;
    // Not awaited, like the prune: a bucket that never answers must not hold the tick. One read of
    // the bucket at a time, until it has gone unanswered past the deadline and is cancelled.
    const readBucket = () => {
      const now = this.#monotonic();
      if (reading !== undefined && now - reading.since < READ_DEADLINE_MS) return;
      if (reading !== undefined) {
        reading.cancel.abort();
        this.#noteUnreadable({ errorCode: "timeout" });
      }
      if (now - lastReadAt < this.#readIntervalMs()) return;
      lastReadAt = now;
      const mine = { since: now, cancel: new AbortController() };
      reading = mine;
      const read = AbortSignal.any([signal, mine.cancel.signal]);
      void this.#readBucket(generation, signal, read).finally(() => {
        if (reading === mine) reading = undefined;
      });
    };
    for (;;) {
      const walBytes = await this.#untilOverLimit(TICK_MS, signal, () => {
        this.#pruneDaily(generation, signal);
        readBucket();
      });
      // Only these ticks hold a read to its deadline, and a pause stops them.
      reading?.cancel.abort();
      await this.#pauseAndResume(generation, walBytes, signal);
    }
  }

  #readIntervalMs(): number {
    if (this.#unreadableLoggedAt !== null || this.#status.bucketProblem !== null) return 0;
    if (this.#commits.pending().length === 0) return QUIET_READ_EVERY_MS;
    return this.#deps.cloud ? 5 * 60_000 : 0;
  }

  /**
   * Reads the live generation's newest file and forgets the commits it covers, then
   * checks the bucket when that is due: after a failed read, or with a problem named, at most every
   * ten minutes; otherwise daily. `read` is cancelled once the run has stopped, once the stream
   * pauses, or once a newer read has replaced this one; a listing answered after that changes nothing
   * and starts no check: it may be older than the newer read's.
   */
  async #readBucket(generation: string, signal: AbortSignal, read: AbortSignal): Promise<void> {
    const answer = await this.#newestUpload(generation, read);
    if (read.aborted) return;
    if (answer.ok) {
      this.#unreadableLoggedAt = null;
      this.#newestUploadAt = answer.newest;
    } else {
      this.#noteUnreadable(answer.failure);
    }
    this.#commits.settle(this.#lagWith(this.#newestUploadAt).coveredUpTo);
    const now = this.#monotonic();
    if (!answer.ok || this.#status.bucketProblem !== null) {
      await this.#classifyBucket(false, signal);
    } else if (now - this.#lastProbeAt >= PROBE_EVERY_MS) {
      this.#lastProbeAt = now;
      await this.#classifyBucket(true, signal);
    }
  }

  /**
   * Level 0 each time; level 1 as well once a commit has waited longer than level 0 is sure to keep
   * a file, since it may have been compacted and tidied between two reads.
   */
  async #newestUpload(
    generation: string,
    signal: AbortSignal,
  ): Promise<{ ok: true; newest: Date | null } | { ok: false; failure: FailureFields }> {
    try {
      let newest = await newestUpload(
        this.#store,
        generation,
        { level: 0, floor: this.#newestUploadAt },
        { signal },
      );
      if (this.#lagWith(newest).lagMs > L0_RETENTION_MS) {
        newest = await newestUpload(
          this.#store,
          generation,
          { level: 1, floor: newest },
          { signal },
        );
      }
      return { ok: true, newest };
    } catch (error) {
      return { ok: false, failure: failureFields(error) };
    }
  }

  #noteUnreadable(failure: FailureFields): void {
    const now = this.#monotonic();
    if (this.#unreadableLoggedAt !== null && now - this.#unreadableLoggedAt < CLASSIFY_EVERY_MS) {
      return;
    }
    this.#unreadableLoggedAt = now;
    this.#deps.log("warn", "stream.freshness_unreadable", failure);
  }

  #lagWith(newestUploadAt: Date | null): { lagMs: number; coveredUpTo: number | null } {
    return computeLag({
      pending: this.#commits.pending(),
      newestUploadAt,
      skewMs: this.#skewMs,
      now: this.#monotonic(),
    });
  }

  #instant(): { wall: number; steady: number } {
    return { wall: this.#deps.now().getTime(), steady: this.#monotonic() };
  }

  /**
   * The bucket's clock minus the steady clock, from the marker this box has just written: its
   * `lastModified` against the middle of the write. When the marker cannot be read, this box's
   * time of day at the write stands in for the bucket's.
   */
  async #measureSkew(
    generation: string,
    started: { wall: number; steady: number },
    ended: { wall: number; steady: number },
    signal: AbortSignal,
  ): Promise<void> {
    const steady = (started.steady + ended.steady) / 2;
    this.#skewMs = (started.wall + ended.wall) / 2 - steady;
    this.#bucketClockRead = false;
    const key = markerKey(generation);
    this.#markerWrite = { key, started: started.steady, ended: ended.steady };
    try {
      const offset = await bucketClockOffset(this.#store, key, started.steady, ended.steady, {
        signal,
      });
      if (offset !== null) {
        this.#skewMs = offset;
        this.#bucketClockRead = true;
      }
    } catch (error) {
      signal.throwIfAborted();
      this.#deps.log("warn", "stream.freshness_unreadable", failureFields(error));
    }
  }

  /**
   * A bucket that answers with a refusal is unusable (its key, or its safe write); one that gives no
   * answer at all is unreachable, which the lag already shows. An answer arriving after stop, or
   * after a newer check has started, is dropped, leaving the newer check to answer. A newer READ does
   * not drop it, since the read that replaces this one usually starts no check of its own.
   */
  async #classifyBucket(force: boolean, signal: AbortSignal): Promise<void> {
    const now = this.#monotonic();
    if (!force && now - this.#lastClassifyAt < CLASSIFY_EVERY_MS) return;
    this.#lastClassifyAt = now;
    const mine = ++this.#checkSeq;
    const wanted = () => !signal.aborted && mine === this.#checkSeq;
    try {
      const probe = await probeBucket(this.#store, undefined, {}, { signal });
      if (!wanted()) return;
      this.#noteBucketProblem(probe.ok ? null : probe.reason);
    } catch (error) {
      if (!wanted()) return;
      this.#deps.log("warn", "stream.bucket_unreachable", { errorCode: codeOf(error) });
    }
  }

  /**
   * Measures the side file every `everyMs` until it reaches the limit, whatever the bucket is doing,
   * and answers the size measured.
   */
  async #untilOverLimit(
    everyMs: number,
    signal: AbortSignal,
    eachTick: () => void = () => {},
  ): Promise<number> {
    for (;;) {
      await this.#sleep(everyMs, signal);
      signal.throwIfAborted();
      eachTick();
      const walBytes = await this.#sideFileBytes(signal);
      if (walBytes >= this.#deps.walLimitBytes) return walBytes;
    }
  }

  /** Restarts Litestream into the same generation, from its kept local state, after the pause. */
  async #pauseAndResume(generation: string, walBytes: number, signal: AbortSignal): Promise<void> {
    const state = this.#status.state;
    await this.#pause(generation, walBytes, signal);
    await this.#startChild(generation, false, signal);
    this.#set(state, null, generation);
    this.#deps.log("info", "stream.resumed", { generation });
  }

  /**
   * Stops Litestream and folds the side file back, retrying each tick while it is still over the
   * limit, then waits for the bucket. Restarting Litestream over a side file a reader still holds
   * would only grow it again. Each kind of fold-back trouble, and a refused bucket question, is
   * logged once per pause.
   */
  async #pause(generation: string, walBytes: number, signal: AbortSignal): Promise<void> {
    const limitBytes = this.#deps.walLimitBytes;
    this.#deps.log("warn", "stream.paused", { generation, walBytes, limitBytes });
    this.#set("paused", "side_file_limit", generation);
    await this.#stopChild();
    const noted = new Set<string>();
    let bytes = walBytes;
    for (;;) {
      if (bytes >= limitBytes) {
        await this.#unlessStopped(signal, this.#foldBack(noted));
        bytes = await this.#sideFileBytes(signal);
      }
      if (
        bytes < limitBytes &&
        (await this.#unlessStopped(signal, this.#bucketAnswers(generation, signal, noted)))
      ) {
        return;
      }
      await this.#unlessStopped(signal, this.#sleep(TICK_MS, signal));
      bytes = await this.#sideFileBytes(signal);
    }
  }

  #sideFileBytes(signal: AbortSignal): Promise<number> {
    return this.#unlessStopped(signal, this.#deps.walBytes());
  }

  /** `work`'s answer, unless the run was stopped while it was awaited. */
  async #unlessStopped<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
    const value = await work;
    signal.throwIfAborted();
    return value;
  }

  /**
   * Deletes this venue's generations older than a week, never `live`, at most once a day. Litestream
   * tidies only the generation it writes. Ages are the bucket's own times measured against the
   * bucket's clock, so a step or a wrong setting of this box's clock deletes nothing early or late;
   * nothing is pruned while the bucket's clock cannot be read. Not awaited: a bucket that never
   * answers must not hold the tick, which is where the side-file limit is checked. One prune at a
   * time.
   */
  #pruneDaily(live: string, signal: AbortSignal): void {
    const steady = this.#monotonic();
    if (this.#pruning || steady - this.#lastPruneAt < PRUNE_EVERY_MS) return;
    this.#lastPruneAt = steady;
    this.#pruning = true;
    void this.#readBucketClock(signal)
      .then((read) =>
        read
          ? pruneGenerations(
              this.#store,
              live,
              new Date(this.#monotonic() + this.#skewMs),
              PRUNE_WINDOW_MS,
              { signal },
            )
          : [],
      )
      .then((deleted) => {
        if (deleted.length > 0) {
          this.#deps.log("info", "stream.generations_pruned", { count: deleted.length });
        }
      })
      .catch((error: unknown) => {
        if (!signal.aborted) this.#deps.log("warn", "stream.prune_failed", failureFields(error));
      })
      .finally(() => {
        this.#pruning = false;
      });
  }

  /** True once the bucket's clock is known: measured at opening, or read again from the marker now. */
  async #readBucketClock(signal: AbortSignal): Promise<boolean> {
    if (this.#bucketClockRead) return true;
    const write = this.#markerWrite;
    if (write === null) return false;
    let offset: number | null;
    try {
      offset = await bucketClockOffset(this.#store, write.key, write.started, write.ended, {
        signal,
      });
    } catch (error) {
      signal.throwIfAborted();
      if (this.#markerWrite === write)
        this.#status.pruneBlockedSince ??= this.#deps.now().toISOString();
      throw error;
    }
    if (this.#markerWrite !== write) return false;
    if (offset === null) {
      this.#status.pruneBlockedSince ??= this.#deps.now().toISOString();
      return false;
    }
    delete this.#status.pruneBlockedSince;
    this.#skewMs = offset;
    this.#bucketClockRead = true;
    return true;
  }

  /**
   * Stops a Litestream a server that died left running: the PID recorded beside the configuration,
   * and only when that PID's command line is exactly the one this supervisor starts Litestream with,
   * since the PID may since belong to anything.
   */
  async #stopLeftover(): Promise<void> {
    const pidPath = join(this.#deps.configDir, PID_FILE);
    let pid: number;
    try {
      pid = Number.parseInt(await readFile(pidPath, "utf8"), 10);
    } catch {
      return;
    }
    await rm(pidPath, { force: true });
    if (!Number.isSafeInteger(pid) || pid <= 1) return;
    // Paired children resolve a relative binary path before entering the socket directory.
    // Match both spellings with this box's configuration path.
    const { litestreamBin, configDir } = this.#deps;
    const args = replicateArgs(join(configDir, CONFIG_FILE));
    const ours = [litestreamBin, litestreamExecutable(litestreamBin, configDir)].map((bin) =>
      [bin, ...args].join(" "),
    );
    const isOurs = async () => {
      const command = await (this.#deps.readCommandLine ?? readCommandLine)(pid);
      return command !== null && ours.includes(command);
    };
    if (!(await isOurs())) return;
    if (!sendSignal(pid, "SIGTERM")) return;
    this.#deps.log("warn", "stream.leftover_stopped", { pid });
    // Not cut short by stop(): the PID record is already removed, so no later start would find it.
    const grace = new AbortController().signal;
    for (let waited = 0; waited < KILL_GRACE_MS && sendSignal(pid, 0); waited += 100) {
      await this.#sleep(100, grace);
    }
    // The PID may have been reused during the grace: signal it only if it is still ours.
    if (await isOurs()) sendSignal(pid, "SIGKILL");
  }

  /** Logs each event in `noted` once only. */
  async #foldBack(noted: Set<string>): Promise<void> {
    const note = (level: "warn" | "error", event: string, fields: Record<string, unknown>) => {
      if (noted.has(event)) return;
      noted.add(event);
      this.#deps.log(level, event, fields);
    };
    try {
      const { reclaimed } = await this.#deps.foldBack();
      if (!reclaimed) note("warn", "stream.fold_back_busy", {});
    } catch (error) {
      note("error", "stream.fold_back_failed", { errorCode: codeOf(error) });
    }
  }

  /**
   * False when the listing is refused, logged the first time in a pause (`noted`), or unanswered
   * after {@link READ_DEADLINE_MS}, logged every time. The deadline bounds what the S3 store's own
   * limit (`BUCKET_IDLE_MS`) does not, an answer that keeps arriving or a body that stalls after
   * early headers, and cancels the listing when it passes, as a stop does.
   */
  async #bucketAnswers(
    generation: string,
    signal: AbortSignal,
    noted: Set<string>,
  ): Promise<boolean> {
    const deadline = new AbortController();
    const asking = AbortSignal.any([signal, deadline.signal]);
    const listed = async () => {
      try {
        await this.#store.list(`${generationPrefix(generation)}${levelFolder(0)}`, {
          signal: asking,
        });
        return true;
      } catch (error) {
        // A refusal after the deadline or a stop answers a question nobody is still asking.
        if (!asking.aborted && !noted.has("stream.pause_check_failed")) {
          noted.add("stream.pause_check_failed");
          this.#deps.log("warn", "stream.pause_check_failed", failureFields(error));
        }
        return false;
      }
    };
    try {
      const answer = await Promise.race([
        listed(),
        this.#sleep(READ_DEADLINE_MS, asking).then(() => "timeout" as const),
      ]);
      if (answer !== "timeout") return answer;
      // The sleep also ends when the run is stopped, which is no deadline.
      if (!signal.aborted) {
        this.#deps.log("warn", "stream.pause_check_failed", { errorCode: "timeout" });
      }
      return false;
    } finally {
      deadline.abort();
    }
  }

  /** Writes the configuration and starts Litestream; a new generation starts from no local state. */
  async #startChild(generation: string, fresh: boolean, signal: AbortSignal): Promise<void> {
    const { configDir, venueDbPath } = this.#deps;
    await mkdir(configDir, { recursive: true, mode: 0o700 });
    const configPath = join(configDir, CONFIG_FILE);
    await writeFile(configPath, writerConfig(this.#deps, generation), { mode: 0o600 });
    // Litestream's own record of what it has uploaded describes the PREVIOUS generation; left in
    // place, it fills the new one from that position onwards and no full copy is ever written there.
    if (fresh) await rm(litestreamMetaDir(venueDbPath), { recursive: true, force: true });
    signal.throwIfAborted();
    this.#keeper = this.#keep(configPath);
  }

  #keep(configPath: string): Keeper {
    const wake = new AbortController();
    const pidPath = join(this.#deps.configDir, PID_FILE);
    let current: ChildHandle | undefined;
    const loop = (async () => {
      let attempt = 0;
      while (!wake.signal.aborted) {
        const startedAt = this.#deps.now().getTime();
        const replica = this.#deps.prepareShutdownSync
          ? {
              socket: `sync-${randomBytes(8).toString("hex")}.sock`,
              stopped: new AbortController(),
            }
          : undefined;
        let code: number | null;
        try {
          // Resolve the socket relative to the private config directory to fit sockaddr_un.
          const cwd = replica === undefined ? undefined : this.#deps.configDir;
          const env =
            replica === undefined ? this.#env : { ...this.#env, [SYNC_SOCKET_ENV]: replica.socket };
          current = this.#spawn(this.#deps.litestreamBin, replicateArgs(configPath), env, { cwd });
          this.#shutdownReplica = replica;
          if (current.pid !== undefined) await this.#recordPid(pidPath, current.pid);
          code = await current.exited;
        } finally {
          this.#shutdownReplica = undefined;
          if (replica !== undefined) {
            replica.stopped.abort();
            await rm(join(this.#deps.configDir, replica.socket), { force: true }).catch(
              (error: unknown) => {
                this.#deps.log("warn", "stream.sync_socket_cleanup_failed", {
                  errorCode: codeOf(error),
                });
              },
            );
          }
        }
        if (wake.signal.aborted) return;
        if (this.#deps.now().getTime() - startedAt >= HEALTHY_RUN_MS) attempt = 0;
        const delay = RESTART_BACKOFF_MS[Math.min(attempt, RESTART_BACKOFF_MS.length - 1)]!;
        attempt += 1;
        this.#deps.log("warn", "stream.litestream_exited", {
          exitCode: code,
          category: exitCategory(code, current.output()),
          restartInMs: delay,
        });
        await this.#sleep(delay, wake.signal);
      }
    })().catch((error: unknown) => {
      // Not awaited: failing stops this keeper, and its stop() waits for this loop.
      void this.#fail(error);
    });
    return {
      stop: async () => {
        wake.abort();
        current?.kill();
        await current?.exited;
        await loop;
        await rm(pidPath, { force: true }).catch((error: unknown) => {
          this.#deps.log("warn", "stream.pid_record_failed", { errorCode: codeOf(error) });
        });
      },
    };
  }

  /** A record that cannot be written costs only the leftover sweep after a crash. */
  async #recordPid(pidPath: string, pid: number): Promise<void> {
    try {
      await writeFile(pidPath, `${pid}\n`, { mode: 0o600 });
    } catch (error) {
      this.#deps.log("warn", "stream.pid_record_failed", { errorCode: codeOf(error) });
    }
  }

  async #stopChild(): Promise<void> {
    const keeper = this.#keeper;
    this.#keeper = undefined;
    if (keeper !== undefined) {
      this.#retiring = Promise.all([this.#retiring, keeper.stop()]).then(() => undefined);
    }
    await this.#retiring;
  }

  #set(state: StreamState, reason: string | null, generation = this.#status.generation): void {
    const changed =
      state !== this.#status.state ||
      reason !== this.#status.reason ||
      generation !== this.#status.generation;
    const stateSince =
      state === this.#status.state ? this.#status.stateSince : this.#deps.now().toISOString();
    this.#status = { ...this.#status, state, reason, generation, stateSince };
    if (changed) this.#deps.onStateChange?.();
  }

  #refuse(reason: string): void {
    this.#deps.log("error", "stream.refused", { reason });
    this.#set("refused", reason);
  }

  #noteBucketProblem(reason: string | null): void {
    const current = this.#status.bucketProblem;
    if (reason === null) {
      if (current !== null) this.#status = { ...this.#status, bucketProblem: null };
      return;
    }
    if (current?.reason === reason) return;
    this.#deps.log("warn", "stream.bucket_unusable", { reason });
    this.#status = {
      ...this.#status,
      bucketProblem: {
        reason,
        since: this.#deps.preserveBucketProblemSince
          ? (current?.since ?? this.#deps.now().toISOString())
          : this.#deps.now().toISOString(),
      },
    };
  }
}
