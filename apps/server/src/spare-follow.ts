import "./errors.js";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { readPairSecret, type KeyRing } from "@waitron/credentials";
import {
  decodeSettingsRow,
  readNodeMembership,
  VENUE_SETTINGS,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import { routableServers, servingPrimaryNodeId } from "@waitron/membership";
import { readPairLink, readPinnedPrimaryKey } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { isLocked, openBackupQuery, SPARE_FOLLOW_DIR, VENUE_FILE } from "@waitron/store";
import {
  createS3ObjectStore,
  followGeneration,
  parseGenerationName,
  type FollowArgs,
  type FollowProgress,
  type Follower,
  type ObjectStore,
  type SpawnFn,
} from "@waitron/stream";
import { askPeerStatus, readVenueAuthority, type AskPeerStatusDeps } from "./boot-peer-check.js";
import type { CloudConnection } from "./cloud-client.js";
import { emergencySpareFromReply, type EmergencySpareBinding } from "./cloud-emergency-spare.js";
import { readablePeerUpgrade, type PeerUpgrade } from "./peer-status-upgrade.js";
import type { PeerStatusBody } from "./peer-status-api.js";
import { createTurns } from "./backup-turns.js";
import { peerKeyOf, signAsThisBox } from "./handover-signing.js";
import { boundObjectStore } from "./bounded-store.js";
import type { Logger } from "./logger.js";
import { readSpareGeneration } from "./spare-copy.js";
import { diskKeyIdInCopy } from "./disk-root.js";
import { sleep } from "./spare-join.js";
import { spareStoreBucket, type SpareStore } from "./spare-store.js";

export interface SpareFollowView extends Omit<FollowProgress, "generation"> {
  generation: string | null;
  peerNodeId: string;
  clockAt: string | null;
}
export interface SpareFollowFacts {
  lagMs: number | null;
  phase: "upload" | "apply";
  clock: { boxAt: string; peerAt: string } | null;
}
/** What a spare answered to a question asked for an upgrade. */
export interface SpareUpgradeAnswer {
  upgrade: PeerUpgrade | null;
  /** It follows the copy this box is sending now. */
  following: boolean;
}
export function readableFollow(value: unknown): value is FollowProgress & { clockAt?: string } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const txid = (x: unknown) => x === null || (typeof x === "string" && /^[0-9a-f]{16}$/.test(x));
  const date = (x: unknown) =>
    x === null ||
    (typeof x === "string" && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x);
  return (
    typeof v.generation === "string" &&
    parseGenerationName(v.generation) !== null &&
    typeof v.state === "string" &&
    ["rebuilding", "following", "unknown"].includes(v.state) &&
    txid(v.appliedTXID) &&
    txid(v.uploadedTXID) &&
    (v.lagMs === null ||
      (typeof v.lagMs === "number" && Number.isFinite(v.lagMs) && v.lagMs >= 0)) &&
    date(v.lastAppliedAt) &&
    (v.clockAt === undefined || (typeof v.clockAt === "string" && date(v.clockAt))) &&
    (v.state !== "following" ||
      (typeof v.appliedTXID === "string" &&
        typeof v.uploadedTXID === "string" &&
        v.appliedTXID <= v.uploadedTXID &&
        v.lagMs !== null))
  );
}
interface SpareFollowDeps {
  db: Database;
  node: NodeDatabase;
  ring: KeyRing;
  nodeId: string;
  stateDir: string;
  litestreamBin: string;
  mirror: boolean;
  store?: SpareStore;
  readRecoveryKey: () => Promise<string | undefined>;
  now: () => Date;
  log: Logger;
  readStream?: () => { state: string; generation?: string | null; lagMs?: number };
  lookup?: AskPeerStatusDeps["lookup"];
  intervalMs?: number;
  spawn?: SpawnFn;
  follow?: (args: FollowArgs) => Promise<Follower>;
  openStore?: typeof createS3ObjectStore;
  cloud?: Pick<CloudConnection, "emergencySpareSource" | "rememberEmergencySpare">;
  ask?: (
    peer: {
      nodeId: string;
      url: string;
      standing: import("@waitron/membership").NodeStanding;
    },
    binding?: EmergencySpareBinding,
  ) => Promise<{
    follow?: unknown;
    upgrade?: unknown;
    emergencySpare?: PeerStatusBody["emergencySpare"];
  } | null>;
}

async function cloudVenueIdInCopy(path: string): Promise<string | null> {
  // The live copy needs SQLite's usual locking and journal handling.
  const { query, close } = await openBackupQuery(path);
  try {
    for await (const row of query.rows(
      "select version, doc, revision from settings where module = ?",
      [VENUE_SETTINGS.module],
    )) {
      const { version, doc, revision } = row;
      return decodeSettingsRow(
        { version: Number(version), doc: JSON.parse(String(doc)), revision: Number(revision) },
        VENUE_SETTINGS,
      ).doc.cloudVenueId;
    }
    return null;
  } finally {
    await close();
  }
}

export function startSpareFollow(deps: SpareFollowDeps) {
  const stopping = new AbortController(),
    interval = deps.intervalMs ?? 5000;
  let stopped = false,
    follower: Follower | undefined,
    binding: string | undefined;
  let sourceStore:
    { key: string; bucket: ReturnType<typeof spareStoreBucket>; store: ObjectStore } | undefined;
  let local: FollowProgress | null = null,
    localAt = 0;
  let remote:
    | {
        binding: string;
        at: number;
        progress: FollowProgress;
        clockAt: string | null;
        observedAt: string;
      }
    | undefined;
  let remoteUpgrade: { binding: string; at: number; upgrade: PeerUpgrade } | undefined;
  const folder = join(deps.stateDir, SPARE_FOLLOW_DIR),
    outPath = join(folder, VENUE_FILE);
  // A switch's stop takes a turn between passes, so no pass replaces the output it reads.
  const turns = createTurns();
  const clear = async () => {
    local = null;
    await follower?.stop();
    follower = undefined;
    binding = undefined;
  };
  async function context() {
    const link = await readPairLink(deps.node, deps.nodeId);
    const chart = await readNodeMembership(deps.db);
    const stream = deps.readStream?.();
    const key = JSON.stringify([link, chart?.signature, stream?.generation]);
    return { link, chart, stream, key };
  }
  async function pass() {
    if (stopped) return;
    const { link, chart, stream, key } = await context();
    if (deps.mirror) {
      if (
        link?.role !== "serves" ||
        deps.store === undefined ||
        chart === null ||
        servingPrimaryNodeId(chart) !== link.peerNodeId
      )
        return clear();
      const pin = await readPinnedPrimaryKey(deps.node, deps.nodeId);
      if (pin?.primaryNodeId !== link.peerNodeId) return clear();
      const storeKey = JSON.stringify(link);
      if (sourceStore?.key !== storeKey) {
        const bucket = spareStoreBucket(
          deps.store.loopbackUrl,
          link.accessKeyId,
          await readPairSecret(deps.node, deps.ring, deps.nodeId),
        );
        sourceStore = {
          key: storeKey,
          bucket,
          store: boundObjectStore((deps.openStore ?? createS3ObjectStore)(bucket), 5000),
        };
      }
      const { bucket, store } = sourceStore;
      const source = await readSpareGeneration(
        { link, pinnedKey: pin.publicKey, readRecoveryKey: deps.readRecoveryKey },
        store,
      );
      if (source.nodeId !== link.peerNodeId || source.term !== chart.body.term) return clear();
      const nextBinding = `${key}:${source.generation}:${source.streamKey}`;
      if (binding !== nextBinding) {
        await clear();
        await rm(folder, { recursive: true, force: true });
        await mkdir(folder, { recursive: true, mode: 0o700 });
        if (stopped) return;
        follower = await (deps.follow ?? followGeneration)({
          litestreamBin: deps.litestreamBin,
          bucket,
          streamKey: source.streamKey,
          generation: source.generation,
          outPath,
          now: deps.now,
          signal: stopping.signal,
          ...(deps.spawn === undefined ? {} : { spawn: deps.spawn }),
          store,
        });
        binding = nextBinding;
      }
      if (!stopped) {
        local = await follower!.read();
        localAt = performance.now();
        const exited = follower!.exit();
        if (exited !== null) {
          deps.log("warn", "spare.follow_exited", exited);
          await clear();
        }
      }
    } else {
      if (
        link?.role !== "streams" ||
        link.state !== "streaming" ||
        chart === null ||
        servingPrimaryNodeId(chart) !== deps.nodeId
      ) {
        remote = undefined;
        return;
      }
      if (remote?.binding !== key) remote = undefined;
      const peer = routableServers(chart).find((n) => n.nodeId === link.peerNodeId);
      if (peer === undefined) {
        remote = undefined;
        return;
      }
      const { cloud } = deps;
      const logNominationError = (error: unknown): undefined => {
        deps.log("info", "cloud.emergency_spare_read_failed", { errorCode: codeOf(error) });
      };
      const source =
        cloud && authority && peer.url.startsWith("https:") && peer.standing === "serving-secondary"
          ? await cloud.emergencySpareSource().catch(logNominationError)
          : undefined;
      const nomination = source
        ? { ...source, sourceNodeId: deps.nodeId, nodeId: peer.nodeId }
        : undefined;
      const answer = deps.ask
        ? await deps.ask(peer, nomination)
        : await askPeerStatus({
            sign: (body) => signAsThisBox(deps, "query", body),
            query: nomination && { ...nomination, purpose: "cloud-emergency-spare" },
            publicKeyOf: await peerKeyOf(deps, chart),
            authorityOf: () => authority,
            lookup: deps.lookup,
            timeoutMs: 5000,
          })(peer);
      if (cloud && nomination && answer?.emergencySpare !== undefined) {
        const spare = emergencySpareFromReply(
          nomination,
          answer.emergencySpare,
          link.peerPublicKey,
        );
        if (spare || answer.emergencySpare === null)
          await cloud.rememberEmergencySpare(nomination, spare).catch(logNominationError);
      }
      const upgrade = readablePeerUpgrade(answer?.upgrade);
      remoteUpgrade = upgrade ? { binding: key, at: performance.now(), upgrade } : undefined;
      const follow = answer?.follow;
      if (
        !readableFollow(follow) ||
        follow.generation !== stream?.generation ||
        parseGenerationName(follow.generation)?.term !== chart.body.term
      ) {
        remote = undefined;
        return;
      }
      remote = {
        binding: key,
        at: performance.now(),
        progress: follow,
        clockAt: follow.clockAt ?? null,
        observedAt: deps.now().toISOString(),
      };
    }
  }
  let authority: string | undefined;
  const running = (async () => {
    authority = await readVenueAuthority(deps.stateDir);
    while (!stopped) {
      try {
        await turns(pass);
      } catch (error) {
        remote = undefined;
        remoteUpgrade = undefined;
        await clear();
        if (!stopped) deps.log("info", "spare.follow_waiting", { errorCode: codeOf(error) });
      }
      await sleep(interval, stopping.signal);
    }
  })();
  async function reading() {
    const contextNow = await context();
    const fresh = <T extends { binding: string; at: number }>(kept: T | undefined) =>
      kept?.binding === contextNow.key && performance.now() - kept.at <= 2 * interval
        ? kept
        : undefined;
    return { ...contextNow, cached: fresh(remote), upgrade: fresh(remoteUpgrade)?.upgrade };
  }
  function readFollowed<T>(read: (path: string) => Promise<T>): Promise<T | undefined> {
    return turns(async () => {
      if (stopped || local?.state !== "following" || follower?.exit() !== null) return;
      const { key } = await context();
      if (!binding?.startsWith(`${key}:`)) return;
      try {
        return await read(outPath);
      } catch (error) {
        if (!isLocked(error)) throw error;
      }
    });
  }
  return {
    /** What the spare last said of its own upgrade; `null` when that is not known. */
    upgrade: async (): Promise<PeerUpgrade | null> => (await reading()).upgrade ?? null,
    /** Asks the spare now; `null` when the question failed. */
    async askUpgrade(): Promise<SpareUpgradeAnswer | null> {
      try {
        await turns(pass);
      } catch {
        return null;
      }
      if (stopped) return null;
      const { upgrade, cached } = await reading();
      return { upgrade: upgrade ?? null, following: cached?.progress.state === "following" };
    },
    readDiskKeyId: () => readFollowed(diskKeyIdInCopy),
    readCloudVenueId: () => readFollowed(cloudVenueIdInCopy),
    async facts(): Promise<SpareFollowFacts | null> {
      const { link, stream, cached } = await reading();
      if (link?.role !== "streams") return null;
      const apply = cached?.progress.lagMs ?? null;
      const upload = stream?.lagMs ?? 0;
      return {
        lagMs: apply === null ? null : Math.max(upload, apply),
        phase: apply !== null && apply >= upload ? "apply" : "upload",
        clock:
          cached?.clockAt == null ? null : { boxAt: cached.observedAt, peerAt: cached.clockAt },
      };
    },
    progress: () => (performance.now() - localAt <= 2 * interval ? local : null),
    async status(): Promise<SpareFollowView | null> {
      const { link, stream, cached } = await reading();
      if (link?.role !== "streams") return null;
      if (cached === undefined)
        return {
          peerNodeId: link.peerNodeId,
          state: "unknown",
          generation: stream?.generation ?? null,
          appliedTXID: null,
          uploadedTXID: null,
          lagMs: null,
          lastAppliedAt: null,
          clockAt: null,
        };
      const progress = cached.progress;
      return {
        ...progress,
        peerNodeId: link.peerNodeId,
        clockAt: cached.clockAt,
        lagMs: progress.lagMs === null ? null : Math.max(stream?.lagMs ?? 0, progress.lagMs),
      };
    },
    async stopForSwitch(options: {
      catchUpMs: number;
    }): Promise<
      | { kind: "stopped"; generation: string; appliedTXID: string; path: string }
      | { kind: "catching-up"; progress: FollowProgress | null }
    > {
      const deadline = performance.now() + options.catchUpMs;
      for (;;) {
        const answer = await turns(async () => {
          const current = follower;
          if (stopped || current === undefined) return null;
          const seen = await current.read();
          if (
            seen.state !== "following" ||
            seen.appliedTXID === null ||
            seen.appliedTXID !== seen.uploadedTXID
          )
            return seen;
          stopped = true;
          stopping.abort();
          local = null;
          follower = undefined;
          binding = undefined;
          await current.stop();
          if (current.exit()?.exitCode !== 0) throw new AppError("handover.copy_damaged", {});
          const appliedTXID = await readFile(`${outPath}-txid`, "utf8").then(
            (text) => text.trim(),
            () => "",
          );
          if (!/^[0-9a-f]{16}$/.test(appliedTXID)) throw new AppError("handover.copy_damaged", {});
          return {
            kind: "stopped" as const,
            generation: seen.generation,
            appliedTXID,
            path: outPath,
          };
        });
        if (answer !== null && "kind" in answer) return answer;
        const left = deadline - performance.now();
        if (left <= 0 || stopped) return { kind: "catching-up", progress: answer };
        await sleep(Math.min(interval, left), stopping.signal);
      }
    },
    async stop() {
      stopped = true;
      stopping.abort();
      await running;
      await clear();
      remote = undefined;
      remoteUpgrade = undefined;
    },
  };
}
