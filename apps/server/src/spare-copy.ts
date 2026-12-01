import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { nodeSigningPublicKey, readPairSecret, type KeyRing } from "@waitron/credentials";
import {
  nodes,
  persistNodeMembershipIfNewerTx,
  readNodeMembership,
  withTransaction,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import {
  isMembershipDocument,
  standingOf,
  verifyMembershipDocument,
  type SignedMembershipDocument,
} from "@waitron/membership";
import { manifestSets, type MigrationFiles } from "@waitron/migrations";
import {
  readPairLink,
  readPinnedPrimaryKey,
  type PairLink,
  type PinnedPrimaryKey,
} from "@waitron/node-db";
import { assertNotAhead, writeFileDurable } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { hasCode, isAppError } from "@waitron/shared";
import { connectionPair, drizzleNodeSqlite, PAIR_COPY_DIR, VENUE_FILE } from "@waitron/store";
import {
  abortableSleep,
  createS3ObjectStore,
  readPointer,
  restoreGeneration,
  verifyPointer,
  type BucketConfig,
  type ObjectStore,
} from "@waitron/stream";
import { readHeldKey } from "./backup-config.js";
import { COPY_READY_FILE } from "./handover-copy-selection.js";
import type { Logger } from "./logger.js";
import { boxExchange, type BoxLookup } from "./mirror-bundle-fetch.js";
import { readNodeIdentityKey } from "./node-identity.js";
import { isCopyIntact } from "./handover-integrity.js";
import { spareStoreBucket, type SpareStore } from "./spare-store.js";
import { deriveStreamKey } from "./stream-key.js";
import { reachDisk } from "./sync-path.js";

const INTERVAL_MS = 5_000;
const MEMBERSHIP_INTERVAL_MS = 30_000;
export const PAIR_COPY_READY_FILE = COPY_READY_FILE;

export type FirstCopyStatus =
  | { copy: "waiting" }
  | { copy: "restoring" }
  | { copy: "ready"; bytes: number; ms: number }
  | { copy: "removed" };

export interface FirstCopyDeps {
  stateDir: string;
  node: NodeDatabase;
  ring: KeyRing;
  nodeId: string;
  litestreamBin: string;
  store: SpareStore;
  /** From `copyNeededLink`. */
  link: PairLink;
  now: () => Date;
  log: Logger;
  signal: AbortSignal;
  /** Called on every attempt, so a key written to `backup.env` after the start is found. */
  readRecoveryKey: () => Promise<string | undefined>;
  migrationsRoot: string | null;
  restart: () => void;
  report: (status: FirstCopyStatus) => void;
  /** Awaited before each attempt. */
  hold?: Promise<void>;
  openStore?: (bucket: BucketConfig) => ObjectStore;
  restoreGeneration?: typeof restoreGeneration;
  checkIntegrity?: (databasePath: string, options: { signal?: AbortSignal }) => Promise<boolean>;
  intervalMs?: number;
  membership?: {
    db: Database;
    read: (signal: AbortSignal) => Promise<unknown>;
    intervalMs?: number;
  };
}

/** Settles when `hold` does, however it settles, or rejects once `signal` aborts. */
function untilAborted(hold: Promise<void>, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    const released = () => {
      signal.removeEventListener("abort", stop);
      resolve();
    };
    void hold.then(released, released);
  });
}

/** Why an attempt ended without a copy; the reason is what `spare.first_copy_waiting` logs. */
class NotYet extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Shared by joining and following: the key comes from this pair's pinned main, never its store. */
export async function readSpareGeneration(
  deps: { link: PairLink; pinnedKey: string; readRecoveryKey: () => Promise<string | undefined> },
  store: ObjectStore,
) {
  const { held, key } = await readHeldKey(deps.readRecoveryKey);
  if (key === undefined) throw new NotYet(held ? "key_too_short" : "no_key");
  const read = await readPointer(store, deps.link.venueId);
  if (read === null) throw new NotYet("no_pointer");
  if (!verifyPointer(read.pointer, deps.pinnedKey)) throw new NotYet("pointer_unverified");
  return { ...read.pointer.body, streamKey: deriveStreamKey(key, deps.link.venueId) };
}

export function signedJoinRemoval(
  candidate: unknown,
  pin: PinnedPrimaryKey,
  nodeId: string,
): candidate is SignedMembershipDocument {
  if (!isMembershipDocument(candidate) || candidate.signerNodeId !== pin.primaryNodeId)
    return false;
  return (
    verifyMembershipDocument(candidate, { [pin.primaryNodeId]: pin.publicKey }).valid &&
    standingOf(candidate, nodeId) === "evicted"
  );
}

export async function readSpareJoinMembership(
  main: { originUrl: string; boxCaPem: string },
  signal: AbortSignal,
  lookup?: BoxLookup,
): Promise<unknown> {
  try {
    const { status, text } = await boxExchange(
      new URL("/api/till", main.originUrl),
      {
        method: "GET",
        trust: { ca: main.boxCaPem, rejectUnauthorized: true },
        signal: AbortSignal.any([signal, AbortSignal.timeout(3_000)]),
        lookup,
      },
      2 * 1024 * 1024,
    );
    if (status !== 200) return null;
    const body: unknown = JSON.parse(text);
    return body !== null && typeof body === "object" && "membership" in body
      ? body.membership
      : null;
  } catch {
    return null;
  }
}

/**
 * Every `intervalMs`, restores the generation the main box's signed pointer names from this box's
 * own store into `<state>/pair-copy/venue.db`, until a copy passes its checks; then writes
 * `ready.json` beside it and asks for a restart. A pointer the key pinned at the join
 * (`box.primary_public_key`) did not sign is ignored. Rejects with the signal's reason once it aborts.
 */
export async function takeFirstCopy(deps: FirstCopyDeps): Promise<"ready" | "removed"> {
  const intervalMs = deps.intervalMs ?? INTERVAL_MS;
  const { link } = deps;
  // Both boxes derive the stream key from this pair's copy identifier.
  const { venueId: streamId } = link;
  const pin = await readPinnedPrimaryKey(deps.node, deps.nodeId);
  // Adopt pins the main box's key in the transaction that writes the link.
  if (pin === null) throw new Error("a joining spare holds no pinned main-box key");
  const pinnedKey = pin.publicKey;
  const bucket = spareStoreBucket(
    deps.store.loopbackUrl,
    link.accessKeyId,
    await readPairSecret(deps.node, deps.ring, deps.nodeId),
  );
  const objectStore = (deps.openStore ?? createS3ObjectStore)(bucket);
  const ownPublicKey = nodeSigningPublicKey(
    await readNodeIdentityKey(deps.node, deps.ring, deps.nodeId),
  );
  const folder = join(deps.stateDir, PAIR_COPY_DIR);
  const copyPath = join(folder, VENUE_FILE);
  let lastReason: string | undefined;
  let nextMembershipRead = 0;
  deps.report({ copy: "waiting" });
  for (;;) {
    deps.signal.throwIfAborted();
    if (deps.hold !== undefined) await untilAborted(deps.hold, deps.signal);
    try {
      if (await joinEnded(pin)) {
        deps.report({ copy: "removed" });
        return "removed";
      }
      const ready = await attempt();
      deps.log("info", "spare.first_copy_ready", { ...ready });
      deps.report({ copy: "ready", ...ready });
      deps.restart();
      return "ready";
    } catch (error) {
      deps.signal.throwIfAborted();
      const reason = error instanceof NotYet ? error.reason : codeOf(error);
      deps.report({ copy: "waiting" });
      const status =
        isAppError(error) && hasCode(error, "backup.stream_request_failed")
          ? error.params.status
          : null;
      if (reason !== lastReason)
        deps.log("info", "spare.first_copy_waiting", {
          reason,
          ...(status === null ? {} : { status }),
        });
      lastReason = reason;
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
    await abortableSleep(intervalMs, deps.signal);
  }

  async function joinEnded(pin: PinnedPrimaryKey): Promise<boolean> {
    const membership = deps.membership;
    if (membership === undefined || performance.now() < nextMembershipRead) return false;
    nextMembershipRead = performance.now() + (membership.intervalMs ?? MEMBERSHIP_INTERVAL_MS);
    const incoming = await membership.read(deps.signal);
    deps.signal.throwIfAborted();
    if (!signedJoinRemoval(incoming, pin, deps.nodeId)) return false;
    return withTransaction(membership.db, async (tx) => {
      const held = await readNodeMembership(tx);
      if (signedJoinRemoval(held, pin, deps.nodeId)) return true;
      return persistNodeMembershipIfNewerTx(tx, incoming);
    });
  }

  async function attempt(): Promise<{ bytes: number; ms: number }> {
    const { generation, streamKey } = await readSpareGeneration(
      { ...deps, pinnedKey },
      objectStore,
    );
    // Litestream refuses a non-empty output file.
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true, mode: 0o700 });
    deps.report({ copy: "restoring" });
    await (deps.restoreGeneration ?? restoreGeneration)({
      litestreamBin: deps.litestreamBin,
      bucket,
      streamKey,
      streamId,
      generation,
      outPath: copyPath,
    });
    deps.signal.throwIfAborted();
    if (!(await (deps.checkIntegrity ?? isCopyIntact)(copyPath, { signal: deps.signal })))
      throw new NotYet("integrity_failed");
    // `copyNeededLink` relies on the placed copy holding this row; the main box writes it before it
    // streams, so a copy without it is only a late one.
    if (!(await checkCopy(copyPath, deps.nodeId, ownPublicKey, deps.migrationsRoot)))
      throw new NotYet("own_row_missing");
    const ms = deps.now().getTime() - link.createdAt.getTime();
    await reachDisk(copyPath);
    const bytes = (await stat(copyPath)).size;
    await writeFileDurable(join(folder, PAIR_COPY_READY_FILE), "{}", 0o600);
    return { bytes, ms };
  }
}

/** Refuses a read-only handle on a copy of `venue.db` whose schema is ahead of this software. */
export async function assertCopyNotAhead(
  copy: Pick<Database, "execute">,
  migrationsRoot: string | null,
): Promise<void> {
  const files: MigrationFiles = { venue: copy, node: copy };
  // The copy is venue.db alone; node.db's sets are this box's own.
  const venueSets = manifestSets().filter((set) => set.database !== "node");
  await assertNotAhead(files, venueSets, migrationsRoot);
}

/**
 * Opened read-only, so the checks cannot change the copy. Refuses a schema ahead of this software;
 * true only when the copy's `nodes` row for this box holds this box's own key.
 */
export async function checkCopy(
  path: string,
  nodeId: string,
  ownPublicKey: string,
  migrationsRoot: string | null,
): Promise<boolean> {
  const connection = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    const copy = drizzleNodeSqlite(connectionPair(connection, connection), { schema: {} });
    await assertCopyNotAhead(copy, migrationsRoot);
    const [row] = await copy
      .select({ publicKey: nodes.publicKey })
      .from(nodes)
      .where(eq(nodes.id, nodeId));
    return row?.publicKey === ownPublicKey;
  } finally {
    connection.close();
  }
}

/**
 * This box's pair link while it awaits its first copy and its `venue.db` holds no `nodes` row for
 * it: a placed copy always holds that row, so the start that finishes joining takes no second copy.
 */
export async function copyNeededLink(deps: {
  db: Database;
  node: NodeDatabase;
  nodeId: string;
}): Promise<PairLink | undefined> {
  const link = await readPairLink(deps.node, deps.nodeId);
  if (link?.role !== "serves" || link.state !== "awaiting_copy") return undefined;
  const [row] = await deps.db.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, deps.nodeId));
  return row === undefined ? link : undefined;
}

/** The status a box still joining answers. */
export function mountLatchBoxStatus(app: Hono, read: () => FirstCopyStatus | undefined): void {
  app.get("/api/box/status", (c) => {
    const status = read();
    return status?.copy === "removed"
      ? c.json({ adoption: "ended", reason: "removed" }, 200)
      : c.json({ adoption: "pending", ...status }, 200);
  });
}
