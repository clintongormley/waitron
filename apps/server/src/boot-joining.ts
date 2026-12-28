import type { ServerConfig } from "./config.js";
import type { VenueDatabase } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import type { Logger } from "./logger.js";
import { SERVER_PEM_FILE } from "@waitron/store";
import { join } from "node:path";
import type { Hono } from "hono";
import { readNodeMembership } from "@waitron/db";
import { readMirrorLink, readPinnedPrimaryKey, readPairLink } from "@waitron/node-db";
import { readTillMembership } from "./boot-peer-check.js";
import { startSpareStore, type SpareStore } from "./spare-store.js";
import {
  copyNeededLink,
  mountLatchBoxStatus,
  signedJoinRemoval,
  takeFirstCopy,
  type FirstCopyStatus,
} from "./spare-copy.js";
import { startStoreListener } from "./spare-pipe.js";
import { readPairSecret } from "@waitron/credentials";
import { codeOf } from "@waitron/server-kit";
import type { HealthState } from "./health.js";
import { mountPeerStatusApi } from "./peer-status-api.js";
import { mountNodeMembershipApi } from "./node-membership-api.js";
import { canResetRemovedSpare, stageRemovedSpareReset } from "./reset-request.js";
import { mountRemovedSparePage } from "./removed-spare-page.js";
import { runFinishAdoption } from "./finish-adoption.js";
import { startMdnsResponder } from "./mdns.js";
import { boxHostnameFor, labelContactUrl } from "./box-name.js";
import { caCertPath } from "./box-secrets.js";
import { landingHostFor, startLandingListener } from "./landing-listener.js";
import { closeListener } from "./close-listener.js";
import { loadRecoveryKey } from "./backup-config.js";
import { loadBoxEnv } from "./box-env.js";
import { makeStartedServer, startTradingListener } from "./boot-listener.js";
import type { StartServerSeams } from "./start-server-seams.js";

export function joiningStart({
  app,
  config,
  store,
  ring,
  seams,
  log,
  health,
  undoOnFailure,
  ownNodeId,
  now,
  base,
  restart,
  checkLeaf,
  ownNameOnly,
  boxAddresses,
  boxLookup,
}: {
  app: Hono;
  config: ServerConfig;
  store: VenueDatabase;
  ring: KeyRing;
  seams: StartServerSeams;
  log: Logger;
  health: HealthState;
  undoOnFailure: Array<() => Promise<void>>;
  ownNodeId: string;
  now: () => Date;
  base: NodeJS.ProcessEnv;
  restart: () => void;
  checkLeaf: () => Promise<void>;
  ownNameOnly: readonly string[];
  boxAddresses: () => string[];
  boxLookup: StartServerSeams["boxLookup"];
}) {
  const db = store.venue;
  // Only a spare whose pair link serves its main box runs the store that box streams to, behind a
  // listener admitting that box's client certificate alone. Each stop is registered on
  // `undoOnFailure` here, so the caller registers neither. Called after `checkLeaf` where the start
  // runs it: the listener reads the leaf once, when it starts.
  const startServedStore = async (): Promise<SpareStore | undefined> => {
    const link = await readPairLink(store.node, ownNodeId);
    if (link?.role !== "serves") return undefined;
    const spareStore = await startSpareStore({
      bin: config.versitygwBin,
      stateDir: config.stateDir,
      accessKeyId: link.accessKeyId,
      secretAccessKey: await readPairSecret(store.node, ring, ownNodeId),
      loopbackPort: config.spareStoreLoopbackPort,
      log,
    });
    undoOnFailure.push(() => spareStore.stop());
    const leafFile = join(config.stateDir, SERVER_PEM_FILE);
    const listener = await startStoreListener({
      port: config.spareStorePort,
      host: config.httpHost,
      certFile: leafFile,
      keyFile: leafFile,
      caFile: caCertPath(config.stateDir),
      peerHostname: boxHostnameFor(link.peerNodeId),
      upstreamPort: config.spareStoreLoopbackPort,
      log,
    });
    undoOnFailure.push(() => listener.close());
    return {
      loopbackUrl: spareStore.loopbackUrl,
      async stop() {
        await listener.close();
        await spareStore.stop();
      },
    };
  };
  const startJoining = async () => {
    const copyLink = await copyNeededLink({ db, node: store.node, nodeId: ownNodeId });
    const pin = copyLink && (await readPinnedPrimaryKey(store.node, ownNodeId));
    const removed = pin && signedJoinRemoval(await readNodeMembership(db), pin, ownNodeId);
    let copyStatus: FirstCopyStatus | undefined = removed ? { copy: "removed" } : undefined;
    mountLatchBoxStatus(app, () => copyStatus);
    mountPeerStatusApi(app, { db, node: store.node, ring, nodeId: ownNodeId, joining: true }, log);
    mountNodeMembershipApi(app, { db, node: store.node, nodeId: ownNodeId }, log);
    const finishWorker = runFinishAdoption({
      ownerDb: db,
      node: store.node,
      ring,
      nodeId: ownNodeId,
      stateDir: config.stateDir,
      restart,
      log,
    });
    // A rejection before close() must not become a process-level unhandled rejection.
    finishWorker.catch((err) =>
      log("error", "adoption.worker_rejected", { errorCode: codeOf(err) }),
    );
    undoOnFailure.push(() => finishWorker.catch(() => {}));
    await checkLeaf();
    const latchStore = removed ? undefined : await startServedStore();
    const copyAbort = new AbortController();
    const main = copyLink && (await readMirrorLink(store.node, ownNodeId));
    if (main)
      mountRemovedSparePage(app, {
        removed: () => copyStatus?.copy === "removed",
        mainOrigin: main.originUrl,
        ownOrigin: labelContactUrl(config.managementOrigin, ownNodeId).contactUrl,
        stage: async () => {
          if (!(await canResetRemovedSpare(config.stateDir, db, store.node, ownNodeId)))
            return false;
          await stageRemovedSpareReset(config.stateDir, ownNodeId);
          return true;
        },
        restart,
        log,
      });
    const firstCopy =
      latchStore &&
      copyLink &&
      takeFirstCopy({
        stateDir: config.stateDir,
        node: store.node,
        ring,
        nodeId: ownNodeId,
        litestreamBin: config.litestreamBin,
        store: latchStore,
        link: copyLink,
        now,
        log,
        signal: copyAbort.signal,
        readRecoveryKey: async () => loadRecoveryKey(await loadBoxEnv(base, config.stateDir)),
        migrationsRoot: config.migrationsRoot,
        restart,
        report: (status) => (copyStatus = status),
        membership: main
          ? {
              db,
              intervalMs: seams.spareCopy?.membershipIntervalMs,
              read: (signal) =>
                readTillMembership(main.originUrl, main.boxCaPem, signal, boxLookup),
            }
          : undefined,
        ...(seams.spareCopy?.hold === undefined ? {} : { hold: seams.spareCopy.hold }),
      }).catch((error: unknown) => {
        if (!copyAbort.signal.aborted)
          log("error", "spare.first_copy_failed", { errorCode: codeOf(error) });
      });
    const stopFirstCopy = async () => {
      copyAbort.abort();
      await firstCopy;
    };
    undoOnFailure.push(stopFirstCopy);
    const server = startTradingListener(config, app, now, log);
    undoOnFailure.push(() => closeListener(server));
    const mdns = startMdnsResponder({
      names: () => ownNameOnly,
      makeSocket: seams.mdnsSocket,
      devMode: config.devMode,
      httpHost: config.httpHost,
      getAddresses: boxAddresses,
      log,
    });
    undoOnFailure.push(() => mdns.stop());
    return makeStartedServer(
      server,
      health,
      log,
      {
        stopWork: async () => {
          await finishWorker.catch(() => {});
          await stopFirstCopy();
          await latchStore?.stop();
        },
        settleRequests: () => Promise.resolve(),
        closePools: () => store.close(),
      },
      mdns,
      startLandingListener(landingHostFor(config, true), log),
    );
  };
  return { startServedStore, startJoining };
}
