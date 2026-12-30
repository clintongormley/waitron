import { liveCopy } from "./live-copy.js";
import { saveBackupConfirmation } from "./backup-confirmation.js";
import type { LiveEvents } from "./live-api.js";
import { publishState } from "./live-publish.js";
import type { ServiceDefinition } from "./job-runner.js";
import { STREAM_DIR, STREAM_SENT_POINTERS_FILE } from "@waitron/store";
import { mkdirDurable, writeFileDurable } from "@waitron/provisioning";
import { isDeepStrictEqual } from "node:util";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  deleteCredential,
  putCredential,
  nodeSigningPublicKey,
  readPairSecret,
  tryGetCredential,
  type KeyRing,
} from "@waitron/credentials";
import {
  ensureStreamId,
  readCloudVenueId,
  readSettings,
  saveSettings,
  readNodeMembership,
  readMembershipTrustSet,
  readStreamId,
  withTransaction,
  type Database,
  type NodeDatabase,
  type Transaction,
} from "@waitron/db";
import { signBytes, verifyEndorsement } from "@waitron/membership";
import { type PairLink, readPairLink } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { TLS_CLIENT_CERT_FILE, TLS_CLIENT_KEY_FILE, VENUE_FILE, WAL_SUFFIX } from "@waitron/store";
import {
  DEFAULT_WAL_LIMIT_BYTES,
  createS3ObjectStore,
  readPointer,
  verifyPointer,
  SentPointers,
  StreamSupervisor,
  type BucketConfig,
  type ObjectStore,
  type SignedPointer,
  type SpawnFn,
  type StreamNotStarted,
  type StreamStatus,
  type StreamView,
} from "@waitron/stream";
import { boundObjectStore } from "./bounded-store.js";
import { caCertPath } from "./box-secrets.js";
import { startStorePipe, type StorePipe, type StorePipeDeps } from "./spare-pipe.js";
import { spareStoreBucket } from "./spare-store.js";
import { hasOnlyPrimary } from "./membership-fence.js";
import type { Logger } from "./logger.js";
import { credentialField } from "./credentials.js";
import { readNodeIdentityKey } from "./node-identity.js";
import type { SealedStateOutcome } from "./sealed-state.js";
import { deriveStreamKey } from "./stream-key.js";
import { StreamAccessRefused } from "./cloud-stream.js";
import { BACKUP_SETTINGS, cloudBackupEnabled } from "./backup-settings-document.js";
import { fileBytes } from "./free-bytes.js";
import { unrefTimer, type Timer } from "./unref-timer.js";
import "./errors.js";

export const STREAM_PURPOSE = "backup.stream";

/** The reason a copy set up here reads off while a restore's first start is unfinished. */
export const FIRST_START_PENDING = "first_start_pending";

export interface StreamSettings {
  streamId: string;
  bucket: BucketConfig;
}

export async function writeStreamSettings(
  tx: Transaction,
  ring: KeyRing,
  bucket: BucketConfig,
  personId: string | null,
): Promise<void> {
  if (bucket.prefix === "-") throw new AppError("backup.request_invalid", { field: "prefix" });
  await ensureStreamId(tx);
  const saved = await readSettings(tx, BACKUP_SETTINGS);
  await putCredential(tx, ring, {
    personId,
    purpose: STREAM_PURPOSE,
    value: { accessKeyId: bucket.accessKeyId, secretAccessKey: bucket.secretAccessKey },
  });
  await saveSettings(tx, BACKUP_SETTINGS, {
    doc: {
      ...saved.doc,
      stream: {
        endpoint: bucket.endpoint ?? null,
        region: bucket.region,
        bucket: bucket.bucket,
        prefix: bucket.prefix,
      },
    },
    expectedRevision: saved.revision,
    personId,
  });
}

export async function deleteStreamSettings(
  tx: Transaction,
  personId: string | null,
): Promise<void> {
  const saved = await readSettings(tx, BACKUP_SETTINGS);
  await deleteCredential(tx, { personId, purpose: STREAM_PURPOSE });
  await saveSettings(tx, BACKUP_SETTINGS, {
    doc: { ...saved.doc, stream: null },
    expectedRevision: saved.revision,
    personId,
  });
}

export async function readStreamSettings(
  db: Database,
  ring: KeyRing,
): Promise<StreamSettings | null> {
  return withTransaction(db, (tx) => readStreamSettingsIn(tx, ring));
}

export async function readStreamSettingsIn(
  tx: Transaction,
  ring: KeyRing,
): Promise<StreamSettings | null> {
  const { doc } = await readSettings(tx, BACKUP_SETTINGS);
  const value = await tryGetCredential(tx, ring, { purpose: STREAM_PURPOSE });
  if (doc.stream === null) {
    if (value !== null)
      throw new AppError("credentials.unusable", {
        purpose: STREAM_PURPOSE,
        field: "stream",
      });
    return null;
  }
  const field = (name: "endpoint" | "region" | "bucket" | "prefix") => {
    const value = doc.stream![name];
    if (value === undefined)
      throw new AppError("credentials.unusable", { purpose: STREAM_PURPOSE, field: name });
    return value;
  };
  const endpoint = field("endpoint");
  const streamId = await readStreamId(tx);
  if (streamId === null)
    throw new AppError("credentials.unusable", {
      purpose: STREAM_PURPOSE,
      field: "streamId",
    });
  return {
    streamId,
    bucket: {
      endpoint: endpoint === null ? undefined : endpoint,
      region: field("region")!,
      bucket: field("bucket")!,
      prefix: field("prefix")!,
      accessKeyId: credentialField(value ?? {}, STREAM_PURPOSE, "accessKeyId"),
      secretAccessKey: credentialField(value ?? {}, STREAM_PURPOSE, "secretAccessKey"),
    },
  };
}

export interface NewerBucketMain {
  successorNodeId: string;
  membershipTerm: number;
  contactUrl: string;
}

export interface BucketReplacement {
  streamId: string;
  nodeId: string;
  term: number;
}

type BucketMainDeps = Pick<StreamHostDeps, "db" | "node" | "ring" | "nodeId" | "store">;

async function readConfiguredPointer(
  deps: BucketMainDeps,
  signal: AbortSignal | undefined,
  openStore: typeof createS3ObjectStore,
) {
  const settings = await readStreamSettings(deps.db, deps.ring);
  if (settings === null) return null;
  return {
    stored: await readPointer(
      boundObjectStore(deps.store ?? openStore(settings.bucket), 15_000),
      settings.streamId,
      { signal },
    ),
  };
}

async function readMainPointer(
  deps: BucketMainDeps & { emergencySuccessorId?: string },
  signal: AbortSignal | undefined,
  openStore: typeof createS3ObjectStore,
) {
  const stored = (await readConfiguredPointer(deps, signal, openStore))?.stored ?? null;
  if (stored === null) return null;
  const held = await readNodeMembership(deps.db);
  if (held === null) return null;
  // A renewed emergency list can outrank the replacement's last backup.
  if (
    stored.pointer.body.nodeId !== deps.emergencySuccessorId &&
    stored.pointer.body.term <= held.body.term
  )
    return null;
  return { pointer: stored.pointer, held };
}

export async function readNewerBucketMain(
  deps: BucketMainDeps & { emergencySuccessorId?: string },
  signal?: AbortSignal,
  openStore: typeof createS3ObjectStore = createS3ObjectStore,
): Promise<NewerBucketMain | null> {
  try {
    const latest = await readMainPointer(deps, signal, openStore);
    if (latest === null) return null;
    const { pointer, held } = latest;
    if (pointer.body.nodeId === deps.nodeId) return null;
    const member = held.body.nodes.find(
      (n) => n.nodeId === pointer.body.nodeId && n.standing !== "evicted",
    );
    if (member === undefined) return null;
    const own = nodeSigningPublicKey(await readNodeIdentityKey(deps.node, deps.ring, deps.nodeId));
    const endorsed = held.endorsements.find(
      (e) =>
        e.nodeId === member.nodeId &&
        e.endorsedBy === deps.nodeId &&
        verifyEndorsement(e, own) &&
        verifyPointer(pointer, e.publicKey),
    );
    if (endorsed === undefined) return null;
    return {
      successorNodeId: member.nodeId,
      membershipTerm: pointer.body.term,
      contactUrl: member.contactUrl,
    };
  } catch {
    // An unavailable or unverified bucket cannot establish that another main exists.
    return null;
  }
}

async function ownSignedPointer(deps: BucketMainDeps, pointer: SignedPointer): Promise<boolean> {
  if (pointer.body.nodeId !== deps.nodeId) return false;
  const own = (await readMembershipTrustSet(deps.db))[deps.nodeId];
  return own !== undefined && verifyPointer(pointer, own);
}

export type StartupBucketAnswer = "unconfigured" | "clear" | "silent" | BucketReplacement;

export async function readStartupBucket(
  deps: BucketMainDeps,
  signal: AbortSignal,
): Promise<StartupBucketAnswer> {
  try {
    const configured = await readConfiguredPointer(deps, signal, createS3ObjectStore);
    if (configured === null) return "unconfigured";
    if (configured.stored === null) return "clear";
    const { pointer } = configured.stored;
    if (!(await ownSignedPointer(deps, pointer))) return "silent";
    const held = await readNodeMembership(deps.db);
    if (held === null) return "silent";
    if (pointer.body.term <= held.body.term) return "clear";
    const { streamId, nodeId, term } = pointer.body;
    return hasOnlyPrimary(held, nodeId) ? { streamId, nodeId, term } : "silent";
  } catch {
    return "silent";
  }
}

async function readBucketReplacement(
  deps: BucketMainDeps,
  signal: AbortSignal,
  openStore: typeof createS3ObjectStore,
): Promise<BucketReplacement | null> {
  try {
    const latest = await readMainPointer(deps, signal, openStore);
    if (latest === null) return null;
    const { pointer, held } = latest;
    const { streamId, nodeId, term } = pointer.body;
    return hasOnlyPrimary(held, deps.nodeId) && (await ownSignedPointer(deps, pointer))
      ? { streamId, nodeId, term }
      : null;
  } catch {
    return null;
  }
}

/** The copy's status; `toSpare` is set while it goes, or was to go, to the standby's store, which
 * is not the owner's bucket. */
export type HostStreamView = (
  StreamView | ((StreamStatus | StreamNotStarted) & { toSpare: true })
) & { toCloud?: true };

interface PairTarget {
  streamId: string;
  pair: { storeUrl: string; accessKeyId: string; secretAccessKey: string; authorityPem: string };
}

export interface StreamHostDeps {
  configureCloud?: (source: {
    sourceNodeId: string;
    pointerSignerPublicKey: string;
  }) => Promise<StreamSettings>;
  bus?: LiveEvents;
  db: Database;
  node: NodeDatabase;
  ring: KeyRing;
  nodeId: string;
  venueDir: string;
  stateDir: string;
  litestreamBin: string;
  log: Logger;
  now: () => Date;
  /** Read at each start, so a promotion is followed. */
  isPrimary: () => boolean;
  readRecoveryKey: () => Promise<
    { key: string; numbered?: { keyNumber: number; masterKeyId: string } } | undefined
  >;
  refreshSealedState: () => Promise<SealedStateOutcome>;
  /** False while a restored box's first start is unfinished (`rebuild-first-start.ts`). Read at
   * each start, so a reload after a settings save is held too. Default: always true. */
  mayStream?: () => boolean;
  /** Test seams; production leaves them unset. */
  spawn?: SpawnFn;
  store?: ObjectStore;
  walLimitBytes?: number;
  mainCheckIntervalMs?: number;
  storeLookup?: StorePipeDeps["lookup"];
}

/**
 * The one owner of the live copy's supervisor in this process. `start()` and `reload()` never throw
 * for a bucket or vault problem: a copy that cannot start is logged and reads off. The old
 * supervisor stops before the next starts.
 */
export class StreamHost {
  readonly #deps: StreamHostDeps;
  #supervisor: StreamSupervisor | undefined;
  /** The link to the spare's store, while the running supervisor streams through it. */
  #pipe: StorePipe | undefined;
  #pairedTarget: { link: PairLink; term: number } | undefined;
  #directTarget: { settings: StreamSettings; term: number } | undefined;
  #outageSince: string | undefined;
  /** Set when the settings are stored but no supervisor could start, so the status can say why. */
  #notStarted: StreamNotStarted | undefined;
  /** Whether the last start's target was the spare's store. */
  #notStartedToSpare = false;
  /** Where the last start copies to, once its settings are read. */
  #place: string | undefined;
  #lastCopy: { place: string | undefined; at: string } | undefined;
  #reloading = false;
  #reloadCount = 0;
  #stopped = false;
  #cloudRetry?: Timer;
  #cloudSince: string | undefined;

  keepVenueLog(): boolean {
    const view = this.status();
    return (
      this.copyingToCloud() &&
      view.state === "streaming" &&
      !("toSpare" in view) &&
      !view.bucketProblem
    );
  }

  async cloudAvailable(): Promise<boolean> {
    const { db, nodeId, configureCloud, isPrimary } = this.#deps;
    if (
      !configureCloud ||
      !isPrimary() ||
      !cloudBackupEnabled((await readSettings(db, BACKUP_SETTINGS)).doc)
    )
      return false;
    const membership = await readNodeMembership(db);
    return membership !== null && hasOnlyPrimary(membership, nodeId);
  }

  copyingToCloud(): boolean {
    return this.#cloudSince !== undefined;
  }
  #stopping: Promise<void> | undefined;
  #observerAbort: AbortController | undefined;
  #observer: Promise<void> | undefined;
  #pointerStore: { bucket: BucketConfig; store: ObjectStore } | undefined;
  #retiring: Promise<void> = Promise.resolve();
  /** A stopped supervisor's pointer write can still land after the next one reads the pointer. */
  readonly #sentPointers: SentPointers;
  #sentPointersLoaded: Promise<void> | undefined;

  constructor(deps: StreamHostDeps) {
    this.#deps = deps;
    this.#sentPointers = new SentPointers(async (entries) => {
      await mkdirDurable(join(deps.stateDir, STREAM_DIR), 0o700);
      await writeFileDurable(
        join(deps.stateDir, STREAM_SENT_POINTERS_FILE),
        JSON.stringify(entries),
        0o600,
      );
    });
  }

  observeNewerMain(
    stop: (evidence: NewerBucketMain) => Promise<unknown>,
    intervalMs = this.#deps.mainCheckIntervalMs ?? 15_000,
  ): void {
    this.#observe(readNewerBucketMain, stop, intervalMs);
  }

  observeReplacement(stop: (evidence: BucketReplacement) => Promise<void>): void {
    let verified: BucketReplacement | null = null;
    // A refused local write cannot undo evidence already verified before the bucket went away.
    this.#observe(
      async (deps, signal, openStore) =>
        (verified ??= await readBucketReplacement(deps, signal, openStore)),
      stop,
      this.#deps.mainCheckIntervalMs ?? 15_000,
    );
  }

  #observe<Evidence>(
    read: (
      deps: BucketMainDeps,
      signal: AbortSignal,
      openStore: typeof createS3ObjectStore,
    ) => Promise<Evidence | null>,
    stop: (evidence: Evidence) => Promise<unknown>,
    intervalMs: number,
  ): void {
    if (this.#stopped || this.#observer !== undefined) return;
    const abort = new AbortController();
    this.#observerAbort = abort;
    this.#observer = (async () => {
      while (!abort.signal.aborted) {
        const evidence = await read(this.#deps, abort.signal, (bucket) => {
          if (
            this.#pointerStore === undefined ||
            !isDeepStrictEqual(this.#pointerStore.bucket, bucket)
          )
            this.#pointerStore = { bucket, store: createS3ObjectStore(bucket) };
          return this.#pointerStore.store;
        });
        if (abort.signal.aborted) return;
        if (evidence !== null) {
          try {
            await stop(evidence);
            return;
          } catch (error) {
            if (codeOf(error) === "handover.restriction_conflict") return;
            this.#deps.log("error", "stream.main_stop_failed", { errorCode: codeOf(error) });
          }
        }
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            abort.signal.removeEventListener("abort", done);
            resolve();
          };
          const timer = setTimeout(done, intervalMs);
          abort.signal.addEventListener("abort", done, { once: true });
        });
      }
    })();
  }

  async start(): Promise<void> {
    if (this.#reloading) return;
    await this.#start();
  }

  async #start(freshCloud = false, retry = false, grant?: StreamSettings): Promise<void> {
    const reloadCount = this.#reloadCount;
    if (this.#stopped || this.#supervisor !== undefined) return;
    if (!retry) this.#notStarted = undefined;
    this.#notStartedToSpare = false;
    this.#place = undefined;
    this.#outageSince = undefined;
    const { db, ring, log } = this.#deps;
    if (!this.#deps.isPrimary()) {
      this.#notStarted = undefined;
      log("info", "stream.not_primary", {});
      return;
    }
    try {
      const link = await this.#streamingLink();
      this.#notStartedToSpare = link !== null;
      const target =
        link === null ? await readStreamSettings(db, ring) : await this.#pairTarget(link);
      const configure = this.#deps.configureCloud;
      const cloud =
        target === null &&
        configure &&
        cloudBackupEnabled((await readSettings(db, BACKUP_SETTINGS)).doc);
      const venue = cloud && (await readCloudVenueId(db));
      const place = venue ? JSON.stringify([this.#deps.nodeId, venue]) : undefined;
      const saved = venue && (await liveCopy(this.#deps.stateDir, this.#deps.nodeId, venue).read());
      if (this.#stopped || this.#reloadCount !== reloadCount) return;
      if (saved && this.#lastCopy?.place !== place) this.#lastCopy = { place, at: saved };
      this.#cloudSince = cloud ? this.#deps.now().toISOString() : undefined;
      if (target === null && !cloud) {
        this.#notStarted = undefined;
        log("info", "stream.not_configured", {});
        return;
      }
      this.#place =
        target === null
          ? place
          : "pair" in target
            ? target.pair.storeUrl
            : JSON.stringify({ ...target.bucket, accessKeyId: "", secretAccessKey: "" });
      if (this.#deps.mayStream?.() === false) {
        log("warn", "stream.first_start_pending", {});
        this.#notStartedFor(FIRST_START_PENDING);
        return;
      }
      const membership = await readNodeMembership(db);
      if (membership === null) {
        log("warn", "stream.no_membership", {});
        this.#notStartedFor("no_membership");
        return;
      }
      if (this.#stopped || this.#reloadCount !== reloadCount) return;
      if (target === null && !hasOnlyPrimary(membership, this.#deps.nodeId)) {
        this.#cloudSince = undefined;
        this.#notStarted = undefined;
        return;
      }
      const superseded = () =>
        this.#stopped || this.#supervisor !== undefined || this.#reloadCount !== reloadCount;
      // The reseal reads the same file and answers for a key that cannot be read, so it runs first.
      const keyRead = await this.#deps.readRecoveryKey().then(
        (key) => ({ key }),
        (error: unknown) => ({ key: undefined, error }),
      );
      const recoveryKey = keyRead.key;
      if (superseded()) return;
      const numbered = recoveryKey?.numbered;
      if (
        recoveryKey !== undefined &&
        (target === null || "bucket" in target) &&
        numbered === undefined
      ) {
        this.#notStartedFor("numbered_key_required");
        return;
      }
      const sealed = await this.#deps.refreshSealedState();
      if (superseded()) return;
      if (sealed === "sealed" && "error" in keyRead) throw keyRead.error;
      if (sealed !== "sealed" || recoveryKey === undefined) {
        this.#notStartedFor("reseal_required");
        return;
      }
      const readSigningKey = () => readNodeIdentityKey(this.#deps.node, ring, this.#deps.nodeId);
      const bucketSigningKey =
        target === null || "bucket" in target ? await readSigningKey() : undefined;
      // A supervisor still stopping may still have Litestream running; and a stop() or an
      // overlapping start() may land while this waits.
      await this.#retiring;
      this.#sentPointersLoaded ??= this.#loadSentPointers();
      await this.#sentPointersLoaded;
      if (superseded()) return;
      const launch = async (bucket: BucketConfig, streamId: string, cloud: boolean) => {
        const venueDbPath = join(this.#deps.venueDir, VENUE_FILE);
        const copy = liveCopy(
          this.#deps.stateDir,
          this.#deps.nodeId,
          streamId,
          cloud ? undefined : bucket,
        );
        const onLiveCopy = this.#pipe
          ? undefined
          : (at: string) => {
              this.#retiring = this.#retiring
                .then(() => copy.save(at))
                .catch((error: unknown) =>
                  log("warn", "stream.copy_time_unsaved", { errorCode: codeOf(error) }),
                );
              return this.#retiring;
            };
        const supervisor = new StreamSupervisor({
          onLiveCopy,
          toSpare: this.#pipe !== undefined,
          prepareShutdownSync: true,
          litestreamBin: this.#deps.litestreamBin,
          venueDbPath,
          configDir: join(this.#deps.stateDir, STREAM_DIR),
          bucket,
          cloud,
          freshCloud,
          streamKey: deriveStreamKey(recoveryKey.key, streamId),
          streamId,
          nodeId: this.#deps.nodeId,
          term: membership.body.term,
          sign: async (message) => signBytes(message, bucketSigningKey ?? (await readSigningKey())),
          ...(bucketSigningKey === undefined || numbered === undefined
            ? {}
            : {
                recovery: {
                  signerPublicKey: nodeSigningPublicKey(bucketSigningKey),
                  keyNumber: numbered.keyNumber,
                  masterKeyId: numbered.masterKeyId,
                },
              }),
          foldBack: () => db.checkpointTruncate(),
          walBytes: () => fileBytes(`${venueDbPath}${WAL_SUFFIX}`),
          walLimitBytes: this.#deps.walLimitBytes ?? DEFAULT_WAL_LIMIT_BYTES,
          now: this.#deps.now,
          log,
          spawn: this.#deps.spawn,
          store: this.#deps.store,
          onCommit: (listener) => db.onCommit(listener),
          sentPointers: this.#sentPointers,
          onStateChange: () => this.#publish(),
          onConfirmedUpload: async (at) => {
            await Promise.all([
              onLiveCopy?.(at),
              saveBackupConfirmation(this.#deps.stateDir, at, log),
            ]);
          },
        });
        this.#notStarted = undefined;
        this.#supervisor = supervisor;
        await supervisor.start();
        return supervisor;
      };
      if (target === null) {
        // Waiting for Cloud here would hold up the other services during startup.
        void (
          grant
            ? Promise.resolve(grant)
            : configure!({
                sourceNodeId: this.#deps.nodeId,
                pointerSignerPublicKey: nodeSigningPublicKey(bucketSigningKey!),
              })
        )
          .then(async ({ bucket, streamId }) => {
            if (superseded() || !this.#deps.isPrimary()) return;
            this.#place = JSON.stringify([this.#deps.nodeId, streamId]);
            await launch(bucket, streamId, true);
          })
          .catch((error: unknown) => {
            if (superseded()) return;
            log("error", "stream.start_failed", { errorCode: codeOf(error) });
            this.#notStartedFor(
              error instanceof StreamAccessRefused ? "access_denied" : "start_failed",
            );
            this.#cloudRetry = unrefTimer(60000, () => {
              if (!superseded()) void this.#start(freshCloud, true);
            });
          });
        return;
      }
      let bucket: BucketConfig;
      if ("bucket" in target) {
        bucket = target.bucket;
      } else {
        const { pair } = target;
        const pipe = await startStorePipe({
          storeUrl: pair.storeUrl,
          authorityPem: pair.authorityPem,
          clientCertFile: join(this.#deps.stateDir, TLS_CLIENT_CERT_FILE),
          clientKeyFile: join(this.#deps.stateDir, TLS_CLIENT_KEY_FILE),
          lookup: this.#deps.storeLookup,
          log,
        });
        if (superseded()) {
          await pipe.close();
          return;
        }
        this.#pipe = pipe;
        this.#pairedTarget = link === null ? undefined : { link, term: membership.body.term };
        bucket = spareStoreBucket(pipe.loopbackUrl, pair.accessKeyId, pair.secretAccessKey);
      }
      const supervisor = await launch(bucket, target.streamId, false);
      if (this.#supervisor === supervisor && "bucket" in target)
        this.#directTarget = { settings: target, term: membership.body.term };
    } catch (error) {
      if (this.#supervisor === undefined) await this.#closePipe();
      log("error", "stream.start_failed", { errorCode: codeOf(error) });
      this.#notStartedFor("start_failed");
    }
  }

  async checkCloudUpload(signal: AbortSignal): Promise<boolean> {
    const supervisor = this.#supervisor;
    if (!supervisor || !this.copyingToCloud()) return false;
    return supervisor.checkShutdownUpload(
      signal,
      async () =>
        this.#supervisor === supervisor &&
        this.#deps.isPrimary() &&
        cloudBackupEnabled((await readSettings(this.#deps.db, BACKUP_SETTINGS)).doc),
    );
  }

  async checkShutdownUpload(peerNodeId: string, signal: AbortSignal): Promise<boolean> {
    const supervisor = this.#supervisor;
    const target = this.#pairedTarget;
    if (supervisor === undefined || target?.link.peerNodeId !== peerNodeId) return false;
    return supervisor.checkShutdownUpload(signal, async () => {
      const [link, membership] = await Promise.all([
        this.#streamingLink(),
        readNodeMembership(this.#deps.db),
      ]);
      return (
        this.#supervisor === supervisor &&
        this.#deps.isPrimary() &&
        isDeepStrictEqual(link, target.link) &&
        membership?.body.term === target.term
      );
    });
  }

  async checkDirectShutdownUpload(settings: StreamSettings, signal: AbortSignal): Promise<boolean> {
    const supervisor = this.#supervisor;
    const target = this.#directTarget;
    if (
      supervisor === undefined ||
      target === undefined ||
      !isDeepStrictEqual(settings, target.settings)
    )
      return false;
    const { db, node, ring, nodeId } = this.#deps;
    const sameTarget = async () => {
      const [saved, link, membership] = await Promise.all([
        readStreamSettings(db, ring),
        readPairLink(node, nodeId),
        readNodeMembership(db),
      ]);
      return (
        this.#supervisor === supervisor &&
        this.#deps.isPrimary() &&
        link === null &&
        membership?.body.term === target.term &&
        membership.body.nodes.every((box) => box.nodeId === nodeId || box.standing === "evicted") &&
        isDeepStrictEqual(saved, settings)
      );
    };
    return (await sameTarget()) && supervisor.checkShutdownUpload(signal, sameTarget);
  }

  async #loadSentPointers(): Promise<void> {
    try {
      const saved: unknown = JSON.parse(
        await readFile(join(this.#deps.stateDir, STREAM_SENT_POINTERS_FILE), "utf8"),
      );
      this.#sentPointers.load(saved, this.#deps.nodeId);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        this.#deps.log("warn", "stream.pointer_history_load_failed", { errorCode: codeOf(error) });
    }
  }

  /** This box's pair link while it streams to the spare's store; the copy goes there, not to the
   * owner's bucket. */
  async #streamingLink(): Promise<PairLink | null> {
    const link = await readPairLink(this.#deps.node, this.#deps.nodeId);
    return link?.role === "streams" && link.state === "streaming" ? link : null;
  }

  async #pairTarget(link: PairLink): Promise<PairTarget> {
    const { node, ring, nodeId, stateDir } = this.#deps;
    return {
      streamId: link.venueId,
      pair: {
        storeUrl: link.storeUrl,
        accessKeyId: link.accessKeyId,
        secretAccessKey: await readPairSecret(node, ring, nodeId),
        authorityPem: await readFile(caCertPath(stateDir), "utf8"),
      },
    };
  }

  #publish(): void {
    if (this.#deps.bus) publishState(this.#deps.bus, "backup_status", this.#deps.log);
  }

  #notStartedFor(reason: string): void {
    if (this.#notStarted?.reason === reason) return;
    this.#notStarted = { state: "off", reason, stateSince: this.#deps.now().toISOString() };
    const last = this.#lastCopy;
    if (last && last.place === this.#place) this.#notStarted.lastConfirmedUploadAt = last.at;
    this.#publish();
  }

  /**
   * A shutdown: stops the copy for good; a later `start()` or `reload()` starts nothing. Resolves
   * only once every supervisor this host started has stopped, including one a reload is still
   * stopping, because the caller closes the store next.
   */
  stop(): Promise<void> {
    if (this.#stopping !== undefined) return this.#stopping;
    this.#stopped = true;
    this.#observerAbort?.abort();
    this.#stopping = Promise.all([this.#retire(), this.#observer]).then(() => {
      this.#deps.log("info", "stream.stopped", {});
    });
    return this.#stopping;
  }

  async reconnectCloud(): Promise<void> {
    if (!this.copyingToCloud()) return;
    await this.suspend();
    await this.start();
  }

  async suspend(): Promise<void> {
    this.#reloadCount += 1;
    await this.#retire();
    this.#notStarted = undefined;
  }

  /** Stops the running supervisor, if any; resolves once every stop begun so far has finished. */
  #retire(): Promise<void> {
    const supervisor = this.#supervisor;
    const pipe = this.#pipe;
    const at = supervisor?.status().lastConfirmedUploadAt;
    if (at) this.#lastCopy = { place: this.#place, at };
    this.#cloudRetry?.cancel();
    if (this.#reloading && !this.#stopped && this.copyingToCloud()) {
      this.#cloudSince = this.#deps.now().toISOString();
      this.#notStarted = undefined;
    } else this.#cloudSince = undefined;
    this.#supervisor = undefined;
    this.#pipe = undefined;
    this.#pairedTarget = undefined;
    this.#directTarget = undefined;
    this.#outageSince = undefined;
    if (supervisor !== undefined) {
      // Litestream's last writes on stopping travel through the pipe, so it closes after.
      const stopped = supervisor.stop().finally(() => pipe?.close());
      this.#retiring = Promise.all([this.#retiring, stopped]).then(() => undefined);
    }
    return this.#retiring;
  }

  async #closePipe(): Promise<void> {
    const pipe = this.#pipe;
    this.#pipe = undefined;
    this.#pairedTarget = undefined;
    await pipe?.close();
  }

  /**
   * Stop before a key write so the old generation retains secrets its recovery pack opens.
   * A failed write still restarts under the effective key. The reload gate covers both steps.
   */
  async reload(write?: () => Promise<void>, destination?: "cloud"): Promise<void> {
    if (this.#reloading) throw new AppError("backup.reload_in_progress", {});
    this.#reloading = true;
    try {
      let grant: StreamSettings | undefined;
      if (destination === "cloud") {
        const { node, ring, nodeId, configureCloud } = this.#deps;
        const turn = this.#reloadCount;
        if (!configureCloud || !(await this.cloudAvailable()))
          throw new AppError("cloud.unavailable", {});
        grant = await configureCloud({
          sourceNodeId: nodeId,
          pointerSignerPublicKey: nodeSigningPublicKey(
            await readNodeIdentityKey(node, ring, nodeId),
          ),
        });
        if (this.#stopped || turn !== this.#reloadCount || !(await this.cloudAvailable()))
          throw new AppError("cloud.unavailable", {});
      }
      this.#reloadCount += 1;
      await this.#retire();
      try {
        await write?.();
      } finally {
        await this.#start(true, false, grant);
      }
    } finally {
      this.#reloading = false;
    }
  }

  status(): HostStreamView {
    const view = this.#supervisor?.status();
    const since = this.#cloudSince;
    const cloud = since !== undefined && this.#deps.isPrimary();
    const notStarted = this.#notStarted;
    if (!view && notStarted?.reason === "access_denied") {
      return {
        state: "off",
        ...(cloud ? { toCloud: true as const } : {}),
        generation: null,
        reason: notStarted.reason,
        stateSince: notStarted.stateSince,
        bucketProblem: { reason: notStarted.reason, since: notStarted.stateSince },
        lagMs: 0,
        lastConfirmedUploadAt: notStarted.lastConfirmedUploadAt ?? null,
      };
    }
    if (cloud) {
      const last = this.#lastCopy;
      return {
        ...(view ??
          notStarted ?? {
            state: "opening",
            stateSince: since,
            generation: null,
            reason: null,
            bucketProblem: null,
            lagMs: 0,
            lastConfirmedUploadAt: null,
          }),
        ...(last && last.place === this.#place && !view ? { lastConfirmedUploadAt: last.at } : {}),
        toCloud: true,
      };
    }
    if (view === undefined) {
      if (notStarted === undefined) return { state: "off" };
      return this.#notStartedToSpare ? { ...notStarted, toSpare: true } : notStarted;
    }
    const pipe = this.#pipe;
    if (pipe === undefined) return view;
    const pipeProblem = pipe.problem();
    const problem = view.bucketProblem ?? pipeProblem;
    if (problem === null) this.#outageSince = undefined;
    else {
      const since =
        pipeProblem !== null && Date.parse(pipeProblem.since) < Date.parse(problem.since)
          ? pipeProblem.since
          : problem.since;
      if (this.#outageSince === undefined || Date.parse(since) < Date.parse(this.#outageSince))
        this.#outageSince = since;
    }
    return {
      ...view,
      bucketProblem: problem === null ? null : { ...problem, since: this.#outageSince! },
      toSpare: true,
    };
  }
}

export function streamService(host: StreamHost, isPrimary: () => boolean): ServiceDefinition {
  return {
    name: "stream",
    applies: isPrimary,
    start: () => host.start(),
    suspend: () => host.suspend(),
    stop: () => host.stop(),
    describe: () => {
      const status = host.status();
      return {
        running: status.state !== "off",
        reason:
          ("reason" in status ? status.reason : null) ??
          (status.state === "off" ? "not_configured" : null),
      };
    },
  };
}
