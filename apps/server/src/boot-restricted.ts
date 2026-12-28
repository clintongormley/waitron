import type { ServerConfig } from "./config.js";
import type { VenueDatabase } from "@waitron/db";
import type { KeyRing } from "@waitron/credentials";
import type { Logger } from "./logger.js";
import type { RestrictedStartDeps } from "./restricted-start.js";
import { startReturnRecordsDuty } from "./return-records.js";
import type { HeardHoldings } from "./old-box-holdings.js";
import { startResetOrderDuty } from "./reset-order-duty.js";
import { readReplacedResetPhase } from "./replaced-reset.js";
import type { WaitronModule } from "@waitron/module";
import type { cloudVenueSettings } from "./cloud-boot-connection.js";
import type { Hono } from "hono";
import { readNodeMembership } from "@waitron/db";
import { corsForVenue } from "./cors.js";
import type { HealthState } from "./health.js";
import {
  restrictedDownloadDeps,
  restrictedPageRoute,
  type RestrictedPageDeps,
} from "./restricted-page.js";
import { oldBoxDataRoute } from "./old-box-data-page.js";
import { mountOldBoxDataPeerApi } from "./old-box-data-peer-api.js";
import { oneBuildAtATime } from "./old-box-data-turn.js";
import { startRestricted } from "./restricted-start.js";
import { mountPeerStatusApi } from "./peer-status-api.js";
import { mountHandoverSourceApi } from "./handover-source-api.js";
import { mountHandoverStatusApi } from "./handover-status-api.js";
import { mountNodeMembershipApi } from "./node-membership-api.js";
import type { StartServerSeams } from "./start-server-seams.js";

export function startRestrictedBox({
  app,
  config,
  store,
  ring,
  seams,
  log,
  health,
  undoOnFailure,
  node,
  enabledAtStart,
  signalRestart,
  allowOrigin,
  cloudOrigin,
  cloudVenue,
  listenBox,
}: {
  app: Hono;
  config: ServerConfig;
  store: VenueDatabase;
  ring: KeyRing;
  seams: StartServerSeams;
  log: Logger;
  health: HealthState;
  undoOnFailure: Array<() => Promise<void>>;
  node: NonNullable<ServerConfig["node"]>;
  enabledAtStart: readonly WaitronModule[];
  signalRestart: () => void;
  allowOrigin: Parameters<typeof corsForVenue>[0];
  cloudOrigin: string | undefined;
  cloudVenue: ReturnType<typeof cloudVenueSettings>;
  listenBox: RestrictedStartDeps["listen"];
}) {
  const db = store.venue;
  let heardHoldings: () => HeardHoldings | null = () => null;
  const returnRecords = startReturnRecordsDuty({
    db,
    node: store.node,
    ring,
    nodeId: node.nodeId,
    modules: enabledAtStart,
    stateDir: config.stateDir,
    lookup: seams.boxLookup,
    log,
    mainHoldings: () => heardHoldings(),
  });
  undoOnFailure.push(() => returnRecords.stop());
  const resetOrder = startResetOrderDuty({
    db,
    node: store.node,
    ring,
    nodeId: node.nodeId,
    modules: enabledAtStart,
    stateDir: config.stateDir,
    venueDir: config.venueDir,
    returnPass: () => returnRecords.passNow(),
    lookup: seams.boxLookup,
    log,
    restart: signalRestart,
  });
  undoOnFailure.push(() => resetOrder.stop());
  heardHoldings = () => resetOrder.mainHoldings();
  health.takesNoSales = true;
  const restrictedPage: RestrictedPageDeps = {
    venue: db,
    node: store.node,
    nodeId: node.nodeId,
    log,
    returnState: returnRecords.state,
    resetOrdered: () => resetOrder.answer()?.order != null,
    resetPhase: () => readReplacedResetPhase(config.stateDir),
  };
  const oldBoxDataTurn = oneBuildAtATime();
  return startRestricted({
    app,
    returnRecords,
    resetOrder,
    nodeId: node.nodeId,
    environment: config.environment,
    readMembership: () => readNodeMembership(db),
    cors: corsForVenue(allowOrigin),
    routes: [
      restrictedPageRoute(restrictedPage),
      oldBoxDataRoute({
        ...restrictedDownloadDeps(restrictedPage),
        modules: enabledAtStart,
        totpKeyRing: ring,
        passkey: {
          rpId: config.managementRpId,
          managementOrigin: config.managementOrigin,
          nodeId: restrictedPage.nodeId,
        },
        mainHoldings: () => resetOrder.mainHoldings(),
        mainCopy: () => resetOrder.mainCopy(),
        turn: oldBoxDataTurn,
      }),
      (restrictedApp) =>
        mountOldBoxDataPeerApi(
          restrictedApp,
          {
            db,
            node: store.node,
            ring,
            nodeId: node.nodeId,
            modules: enabledAtStart,
            resetOrdered: restrictedPage.resetOrdered,
            turn: oldBoxDataTurn,
          },
          log,
        ),
      (restrictedApp) =>
        mountPeerStatusApi(
          restrictedApp,
          { db, node: store.node, ring, nodeId: node.nodeId },
          log,
          { config, origin: cloudOrigin, venue: cloudVenue },
        ),
      (restrictedApp) =>
        mountNodeMembershipApi(restrictedApp, { db, node: store.node, nodeId: node.nodeId }, log),
      (restrictedApp) =>
        mountHandoverStatusApi(
          restrictedApp,
          { db, node: store.node, ring, nodeId: node.nodeId },
          log,
        ),
      (restrictedApp) =>
        mountHandoverSourceApi(
          restrictedApp,
          {
            venue: db,
            node: store.node,
            stateDir: config.stateDir,
            ring,
            nodeId: node.nodeId,
            modules: enabledAtStart,
          },
          log,
        ),
    ],
    log,
    listen: listenBox,
  });
}
