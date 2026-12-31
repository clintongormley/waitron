import { codeOf } from "@waitron/server-kit";
import type { StartedServer } from "./boot.js";
import { readHandoverRestriction, type HandoverRestriction } from "@waitron/node-db";
import type { KeyRing } from "@waitron/credentials";
import { readNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import type { WaitronModule } from "@waitron/module";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { closeListener } from "./close-listener.js";
import type { ServerConfig } from "./config.js";
import { mountGuidePages } from "./guide-pages.js";
import { mountHandoverPage } from "./handover-page-mount.js";
import { mountHandoverStatusApi } from "./handover-status-api.js";
import type { HealthState } from "./health.js";
import type { Logger } from "./logger.js";
import { isFenced } from "./membership-fence.js";
import { emailWhileWaitingForSpare } from "./spare-wait-email.js";
import { startMdnsResponder, type MdnsSocket } from "./mdns.js";
import { mountNodeMembershipApi } from "./node-membership-api.js";
import { mountPeerStatusApi } from "./peer-status-api.js";
import { readBoxAddresses } from "./restricted-page.js";
import { readReplacedResetPhase } from "./replaced-reset.js";
import {
  closeSupersededOperation,
  emergencyStop,
  recordSupersededAtStart,
  type StartPeerCheckOutcome,
} from "./start-peer-check.js";
import {
  readNewerBucketMain,
  type StartupBucketAnswer,
  type StreamHostDeps,
} from "./stream-host.js";
import type { Replacement } from "./cloud-startup.js";
import { startWaiting, WAIT_RECHECK_MS } from "./waiting-start.js";

const INITIAL_BUCKET_ASK_MS = 5_000;
const BUCKET_WAIT_MS = 60_000;

export interface WaitingDeps {
  db: Database;
  node: NodeDatabase;
  nodeId: string;
  ring: KeyRing;
  config: ServerConfig;
  log: Logger;
  now: () => Date;
  health: HealthState;
  modules: readonly WaitronModule[];
  cors: MiddlewareHandler;
  pageCheck: MiddlewareHandler;
  restoreApp?: () => Hono;
  store?: StreamHostDeps["store"];
  intervalMs?: number;
  secure?: (c: Context) => boolean;
  mdnsSocket?: () => MdnsSocket;
  boxAddresses: () => string[];
  ownNameOnly: readonly string[];
  ownAndVenueNames: readonly string[];
  listenTrading: (app: Hono) => Parameters<typeof closeListener>[0];
  listenLanding: () => { close(): Promise<void> } | undefined;
  closeStore: () => Promise<void>;
  restart: () => void;
}

type Wait =
  | { kind: "shutdown"; clear: () => Promise<void> }
  | {
      kind: "peer";
      restoreOnlyUrl?: string;
      emergency?: HandoverRestriction;
      waitingOn: readonly string[];
      reply?: StartPeerCheckOutcome["reply"];
      pauseSales?: true;
      held: Awaited<ReturnType<typeof readNodeMembership>>;
      check: () => Promise<StartPeerCheckOutcome>;
    }
  | {
      kind: "bucket";
      deadline: AbortSignal;
      check: (signal: AbortSignal) => Promise<StartPeerCheckOutcome>;
    };

export function openStartupWait(deps: WaitingDeps, wait: Wait) {
  const { db, node, nodeId, ring, config, log } = deps;
  const held = wait.kind === "peer" ? wait.held : null;
  const fenced = isFenced(held, nodeId);
  const emergency = wait.kind === "peer" ? wait.emergency : undefined;
  const successor = emergency
    ? undefined
    : held?.body.nodes.find((row) => row.standing === "serving-primary" && row.nodeId !== nodeId);
  return startWaiting({
    health: deps.health,
    now: deps.now,
    venueDir: config.venueDir,
    nodeId,
    environment: config.environment,
    readMembership: () => readNodeMembership(db),
    cors: deps.cors,
    pageCheck: deps.pageCheck,
    reply: wait.kind === "peer" ? wait.reply : undefined,
    pauseSales: wait.kind === "peer" ? wait.pauseSales : undefined,
    spareIds: held?.body.nodes
      .filter((row) => row.standing === "serving-secondary")
      .map((row) => row.nodeId),
    waitingOn: wait.kind === "peer" ? wait.waitingOn : [],
    addressesOf: (ids) => readBoxAddresses(db, ids),
    ...(wait.kind === "bucket"
      ? { bucketDeadline: wait.deadline }
      : {
          carryOn: {
            emergency,
            restoreOnlyUrl: wait.kind === "peer" ? wait.restoreOnlyUrl : undefined,
            restoreApp: wait.kind === "peer" ? deps.restoreApp : undefined,
            successorUrl: successor?.contactUrl,
            db,
            ...(wait.kind === "shutdown" ? { shutdown: wait.clear } : {}),
            credentialKeyRing: ring,
            modules: deps.modules,
            readNewerMain: () =>
              readNewerBucketMain({
                db,
                node,
                ring,
                nodeId,
                store: deps.store,
                emergencySuccessorId: emergency?.successorNodeId,
              }),
            ...(deps.secure === undefined ? {} : { secure: deps.secure }),
            passkey: {
              rpId: config.managementRpId,
              managementOrigin: config.managementOrigin,
              nodeId,
            },
          },
        }),
    routes: [
      (app) => mountGuidePages(app, {}, log),
      (app) => mountPeerStatusApi(app, { db, node, ring, nodeId }, log),
      (app) => {
        mountHandoverStatusApi(app, { db, node, ring, nodeId }, log);
        if (!fenced && config.setupAppDir !== undefined)
          mountHandoverPage(app, { root: config.setupAppDir, node, nodeId }, log);
      },
      (app, hooks) =>
        mountNodeMembershipApi(
          app,
          { db, node, ring, nodeId, stepDown: hooks.stepDown, selling: () => !fenced },
          log,
        ),
    ],
    node,
    emailManagers:
      wait.kind === "peer" ? (...args) => emailWhileWaitingForSpare(deps, ...args) : undefined,
    recheck: wait.kind === "shutdown" ? undefined : wait.check,
    intervalMs: deps.intervalMs ?? WAIT_RECHECK_MS,
    listen: (app, steppingDown) => {
      const server = deps.listenTrading(app);
      const mdns = startMdnsResponder({
        names: () => (steppingDown() ? deps.ownNameOnly : deps.ownAndVenueNames),
        makeSocket: deps.mdnsSocket,
        devMode: config.devMode,
        httpHost: config.httpHost,
        getAddresses: deps.boxAddresses,
        log,
      });
      const landing = deps.listenLanding();
      return {
        close: async () => {
          await mdns.stop().catch(() => {});
          await landing?.close().catch(() => {});
          await closeListener(server);
        },
      };
    },
    closeStore: deps.closeStore,
    restart: deps.restart,
    log,
  });
}

export async function waitForStartupBucket(
  deps: WaitingDeps,
  read: (signal: AbortSignal) => Promise<StartupBucketAnswer | Replacement>,
  announceWaiting: (server: ReturnType<typeof startWaiting>["server"]) => void,
  waitMs = BUCKET_WAIT_MS,
) {
  const deadline = AbortSignal.timeout(waitMs);
  const first = await read(AbortSignal.any([deadline, AbortSignal.timeout(INITIAL_BUCKET_ASK_MS)]));
  if (first !== "silent" || deadline.aborted) return { answer: first };

  let replacement: Replacement | undefined;
  const waiting = openStartupWait(deps, {
    kind: "bucket",
    deadline,
    check: async (signal) => {
      const answer = await read(signal);
      if (typeof answer !== "string") replacement = answer;
      return { result: answer === "silent" ? "wait" : "proceed", successorNodeId: null };
    },
  });
  announceWaiting(waiting.server);
  const end = await waiting.ended;
  if (end.kind === "stopped") return { stopped: waiting.server };
  return { answer: replacement ?? (end.kind === "timed-out" ? "silent" : "clear") } as const;
}

export async function startupRecovery(
  db: Database,
  node: NodeDatabase,
  nodeId: string,
  stateDir: string,
  log: Logger,
) {
  const stop = await readHandoverRestriction(node, nodeId);
  const heldAtStop = stop && (await readNodeMembership(db));
  const restoreOnlyUrl =
    stop?.kind === "superseded" &&
    stop.operationId === null &&
    heldAtStop &&
    heldAtStop.body.term < stop.membershipTerm &&
    !heldAtStop.body.revoked?.includes(nodeId) &&
    heldAtStop.body.nodes.some((row) => row.nodeId === nodeId && row.standing === "serving-primary")
      ? heldAtStop.body.nodes.find(
          (row) => row.nodeId === stop.successorNodeId && row.standing === "serving-secondary",
        )?.contactUrl
      : undefined;
  const canRecover = async (record: typeof stop) =>
    record !== null &&
    ((restoreOnlyUrl !== undefined &&
      record.successorNodeId === stop?.successorNodeId &&
      record.operationId === null) ||
      emergencyStop(record, await readNodeMembership(db))) &&
    (await readReplacedResetPhase(stateDir)) === null;
  if (stop) {
    await closeSupersededOperation({ node, nodeId }, log);
  }
  return { stop, restoreOnlyUrl, canRecover };
}

export async function waitForStartupPeer(
  startupWait: WaitingDeps,
  recovery: Awaited<ReturnType<typeof startupRecovery>>,
  checkAtStart: () => Promise<StartPeerCheckOutcome>,
  restrictedStart: () => StartedServer,
  announceWaiting: (server: StartedServer) => void,
): Promise<{ server: StartedServer } | { canCheckBucket: boolean; carriedOnWithoutPeer: boolean }> {
  const { db, node, nodeId, restart, log } = startupWait;
  const { stop, restoreOnlyUrl, canRecover } = recovery;
  let carriedOnWithoutPeer = false;
  const watchReplacement = () => {
    return watchSilentPeer(
      restrictedStart(),
      checkAtStart,
      async () => canRecover(await readHandoverRestriction(node, nodeId)),
      restart,
      log,
      startupWait.intervalMs,
    );
  };
  let outcome = await checkAtStart();
  if (stop && !silentPeer(outcome)) return { server: watchReplacement() };
  const canCheckBucket = outcome.result === "proceed" && outcome.hasCountedPeer !== true;
  if (outcome.result === "wait") {
    const waitingStart = openStartupWait(startupWait, {
      kind: "peer",
      emergency: stop ?? undefined,
      restoreOnlyUrl,
      waitingOn: outcome.waitingOn ?? [],
      reply: outcome.reply,
      pauseSales: outcome.pauseSales,
      held: await readNodeMembership(db),
      check: checkAtStart,
    });
    announceWaiting(waitingStart.server);
    const end = await waitingStart.ended;
    if (end.kind === "stopped") return { server: waitingStart.server };
    carriedOnWithoutPeer = end.kind === "carried-on";
    if (stop && !carriedOnWithoutPeer) return { server: watchReplacement() };
    outcome = end.kind === "checked" ? end.outcome : { result: "proceed", successorNodeId: null };
  }
  if (outcome.result === "superseded" && outcome.successorNodeId !== null) {
    // The check saved any newer chart in venue.db first; the restriction goes to node.db after.
    const held = await readNodeMembership(db);
    await recordSupersededAtStart(
      { node, nodeId },
      outcome.successorNodeId,
      held?.body.term ?? 0,
      outcome.plannedOperationId,
    );
    return {
      server: (await canRecover(await readHandoverRestriction(node, nodeId)))
        ? watchReplacement()
        : restrictedStart(),
    };
  }
  // `superseded` with no successor comes only from a newer chart that fences this box, which the
  // check handed to `saveVerifiedMembership`; once saved, the chart read below fences it (Ruling R7).
  return { canCheckBucket, carriedOnWithoutPeer };
}

export function silentPeer(answer: StartPeerCheckOutcome) {
  return answer.result === "wait" && !answer.peerAnswered;
}

function watchSilentPeer(
  server: StartedServer,
  checkAtStart: () => Promise<StartPeerCheckOutcome>,
  eligible: () => Promise<boolean>,
  restart: () => void,
  log: Logger,
  intervalMs?: number,
): StartedServer {
  let misses = 0;
  let closed = false;
  let pending: Promise<void> | undefined;
  const schedule = () =>
    setTimeout(() => {
      pending = poll();
    }, intervalMs ?? WAIT_RECHECK_MS);
  const poll = async () => {
    try {
      const answer = await checkAtStart();
      misses = silentPeer(answer) ? misses + 1 : 0;
      if (misses >= 2 && (await eligible())) {
        if (!closed) restart();
        return;
      }
    } catch (error) {
      misses = 0;
      log("warn", "waiting_start.recheck_failed", { errorCode: codeOf(error) });
    }
    if (!closed) timer = schedule();
  };
  let timer = schedule();
  return {
    ...server,
    close: async () => {
      closed = true;
      clearTimeout(timer);
      await pending;
      await server.close();
    },
  };
}
