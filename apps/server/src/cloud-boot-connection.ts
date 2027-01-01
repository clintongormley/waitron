import {
  buildMenuDocument,
  listMenuPublications,
  liveVersions,
  publishMenu,
  readCustomerMenuOnlineSettings,
  saveCustomerMenuOnlineSettings,
} from "@waitron/menu";
import { AppError } from "@waitron/shared";
import {
  isAtLeastDaily,
  readArchiveSettings,
  readArchiveSettingsIn,
  writeArchiveSettings,
} from "./archive-settings.js";
import { DEFAULT_DESTINATION_TIMEOUT_MS } from "./backup-config.js";
import type { Turns } from "./backup-turns.js";

import {
  readNodeMembership,
  readCloudVenueId,
  saveCloudVenueId,
  forgetCloudVenueId,
  type Database,
  menus,
  type Transaction,
  type PreparationSource,
  readVenueSettings,
  saveVenueFields,
  withTransaction,
} from "@waitron/db";
import { eq } from "drizzle-orm";
import { routableServers, standingOf } from "@waitron/membership";
import { readPairLink } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { verifiedCloudReplacement, type Replacement } from "./cloud-startup.js";
import { createCloudConnection } from "./cloud-client.js";
import type { CloudConnectionOptions } from "./cloud-client-types.js";
import type { ServerConfig } from "./config.js";
import { peerKeyOf } from "./handover-signing.js";
import type { JobDefinition } from "./job-runner.js";
import type { Logger } from "./logger.js";
import { applyCloudEmergencyChart } from "./node-membership-api.js";
import type { PeerStatusApiDeps } from "./peer-status-api.js";
import { errnoOf } from "./errno.js";

/** Whether the saved spare may still take over from this box. */
function emergencySpareCheck(
  config: Pick<ServerConfig, "tunnelControlDir">,
  peer: PeerStatusApiDeps,
  isPrimary: () => boolean,
): CloudConnectionOptions["validateEmergencySpare"] {
  if (!config.tunnelControlDir) return;
  return async (spare) => {
    if (!isPrimary() || spare.sourceNodeId !== peer.nodeId) return false;
    const link = await readPairLink(peer.node, peer.nodeId);
    if (
      link?.role !== "streams" ||
      link.state !== "streaming" ||
      link.peerNodeId !== spare.nodeId ||
      link.peerPublicKey !== spare.localPublicKey
    )
      return false;
    const chart = await readNodeMembership(peer.db);
    return (
      chart !== null &&
      standingOf(chart, peer.nodeId) === "serving-primary" &&
      standingOf(chart, spare.nodeId) === "serving-secondary" &&
      routableServers(chart).some(
        ({ nodeId, url }) => nodeId === spare.nodeId && url.startsWith("https:"),
      ) &&
      (await peerKeyOf(peer, chart))(spare.nodeId) === spare.localPublicKey &&
      isPrimary()
    );
  };
}

export function createCloudBootConnection(
  config: Pick<ServerConfig, "stateDir" | "managementOrigin" | "tunnelControlDir" | "environment">,
  origin: string | undefined,
  venue: Pick<
    CloudConnectionOptions,
    "readVenueId" | "readVenueName" | "recordVenueId" | "forgetVenueId"
  >,
  signIn: CloudConnectionOptions["signIn"],
  customerMenuTls: CloudConnectionOptions["customerMenuTls"],
  peer: PeerStatusApiDeps & { log: Logger },
  membership: Parameters<typeof applyCloudEmergencyChart>[0],
  isPrimary: () => boolean,
  backup?: {
    stopReplaced?: (evidence: Replacement) => Promise<void>;
    reconnectStream: () => Promise<void>;
    turns: Turns;
    reload: () => Promise<void>;
  },
) {
  if (!origin) return;
  const { log } = peer;
  return createCloudConnection({
    ...venue,
    onStreamReconnect: () => {
      // The writer needs the connection turn still held by the pairing request.
      void backup
        ?.turns(backup.reconnectStream)
        .catch((error: unknown) =>
          log("error", "stream.start_failed", { errorCode: codeOf(error) }),
        );
    },
    nodeId: peer.nodeId,
    preparation:
      config.environment === "production" && backup
        ? preparationGoLive(peer, backup.turns, backup.reload)
        : undefined,
    stateDir: config.stateDir,
    managementOrigin: config.managementOrigin,
    tunnelDir: config.tunnelControlDir,
    environment: config.environment === "production" ? "production" : "test",
    customerMenuTls,
    origin,
    signIn: signIn && { ...signIn, currentNodeId: () => (isPrimary() ? peer.nodeId : undefined) },
    onReplacementChart: async (chart) => {
      const evidence = await verifiedCloudReplacement(peer, chart);
      if (evidence && isPrimary()) await backup?.stopReplaced?.(evidence);
    },
    onEmergencyChart: (chart) => applyCloudEmergencyChart(membership, chart, log),
    onEmergencyHintsError: (error) =>
      log("warn", "cloud.emergency_state_failed", {
        errorCode: codeOf(error),
        errno: errnoOf(error) ?? null,
      }),
    onEmergencySpareRefused: () => log("info", "cloud.emergency_spare_refused", {}),
    validateEmergencySpare: emergencySpareCheck(config, peer, isPrimary),
  });
}

export function cloudVenueSettings(db: () => Database) {
  return {
    readVenueId: () => readCloudVenueId(db()),
    readVenueName: async () => (await readVenueSettings(db())).doc.name,
    recordVenueId: (id: string) => withTransaction(db(), (tx) => saveCloudVenueId(tx, id)),
    forgetVenueId: () => withTransaction(db(), forgetCloudVenueId),
  };
}

async function importedMenu(
  tx: Transaction,
  menu: PreparationSource["menus"][number] & { hash: string },
) {
  const [row] = await tx
    .select({ name: menus.name, active: menus.active, address: menus.onlineAddress })
    .from(menus)
    .where(eq(menus.id, menu.id));
  const name = row?.name ?? menu.id;
  if (!row?.active) return { name, state: "deleted", atPrintedAddress: false } as const;
  const atPrintedAddress = row.address === menu.address;
  if ((await liveVersions(tx, [menu.id], "metadata")).has(menu.id))
    return { name, state: "live", atPrintedAddress } as const;
  const unchanged =
    !(await listMenuPublications(tx, menu.id)).editions.some((e) => e.state === "queued") &&
    (await buildMenuDocument(tx, menu.id)).workingHash === menu.hash;
  return { name, state: unchanged ? "unchanged" : "changed", atPrintedAddress } as const;
}

/** Imported menus whose printed address will open no menu after the switch to live sales. */
export async function menusLosingTheirAddress(db: Database, source: PreparationSource) {
  const rows = await db
    .select({
      id: menus.id,
      name: menus.name,
      active: menus.active,
      address: menus.onlineAddress,
      online: menus.onlineEnabled,
    })
    .from(menus);
  return source.menus.flatMap(({ id, address, online }) => {
    if (!online || address === null) return [];
    const holder = rows.find((row) => row.active && row.address === address);
    if (holder && (holder.id === id || holder.online)) return [];
    return [{ menu: rows.find((row) => row.id === id)?.name ?? id, address }];
  });
}

export function preparationGoLive(
  { db, ring, nodeId }: Pick<PeerStatusApiDeps, "db" | "ring" | "nodeId">,
  turns: Turns,
  reload: () => Promise<void>,
) {
  return {
    nodeId,
    resume: async (available: () => Promise<boolean>) => {
      if (!(await readArchiveSettings(db, ring))?.cloud) return true;
      if (!(await available())) return false;
      await turns(reload);
      return true;
    },
    read: (checkMenus = true) =>
      withTransaction(db, async (tx) => {
        const source = (await readVenueSettings(tx)).doc.preparation;
        if (checkMenus)
          for (const menu of source?.menus ?? []) {
            if (!menu.published) continue;
            const { name, state } = await importedMenu(tx, menu);
            if (state === "changed")
              throw new AppError("cloud.menu_changed", { menuId: menu.id, menu: name });
          }
        return source;
      }),
    finish: (venueId: string, personId: string) =>
      turns(async () => {
        await withTransaction(db, async (tx) => {
          const source = (await readVenueSettings(tx)).doc.preparation;
          if (!source || source.venueId !== venueId || source.nodeId !== nodeId)
            throw new AppError("cloud.binding_conflict", {});
          const skipped: string[] = [];
          for (const menu of source.menus) {
            if (!menu.published) continue;
            const { name, state, atPrintedAddress } = await importedMenu(tx, menu);
            if (state === "changed") {
              skipped.push(name);
              continue;
            }
            if (state === "unchanged") await publishMenu(tx, menu.id, menu.hash, personId);
            if (menu.online && !atPrintedAddress) skipped.push(name);
            else if (menu.online)
              await saveCustomerMenuOnlineSettings(tx, menu.id, {
                ...(await readCustomerMenuOnlineSettings(tx, menu.id)),
                enabled: true,
                address: menu.address,
              });
          }
          if (source.cloudBackups) {
            const held = await readArchiveSettingsIn(tx, ring);
            await writeArchiveSettings(
              tx,
              ring,
              {
                enabled: true,
                cloud: true,
                destinations: held?.destinations ?? [],
                schedule:
                  held && isAtLeastDaily(held.schedule)
                    ? held.schedule
                    : { kind: "wall-clock", days: "daily", at: "auto" },
                retention: held?.retention ?? { count: 7, days: 30 },
                destinationTimeoutMs: held?.destinationTimeoutMs ?? DEFAULT_DESTINATION_TIMEOUT_MS,
                ...(held?.restoredAt === undefined ? {} : { restoredAt: held.restoredAt }),
              },
              personId,
            );
          }
          await saveVenueFields(
            tx,
            {
              cloudVenueId: venueId,
              preparation: undefined,
              skippedMenus: skipped.length ? skipped : undefined,
            },
            personId,
          );
        });
      }),
  };
}

export function bootCloud(
  safeMode: boolean,
  ...args: Parameters<typeof createCloudBootConnection>
) {
  if (!safeMode) return { cloudConnection: createCloudBootConnection(...args) };
  const [config, origin, venue, , , peer, membership, isPrimary, backup] = args;
  const stop = backup?.stopReplaced;
  if (!origin || !stop) return {};
  const { log } = peer;
  const environment = config.environment === "production" ? "production" : "test";
  const connection = () =>
    createCloudConnection({
      ...venue,
      stateDir: config.stateDir,
      origin,
      environment,
      validateEmergencySpare: emergencySpareCheck(config, peer, isPrimary),
    });
  let wentLive = false;
  const takeover: JobDefinition = {
    name: "cloud.takeover",
    applies: isPrimary,
    minSleepMs: 60_000,
    maxSleepMs: 60_000,
    backoff: { firstMs: 60_000, maxMs: 60_000 },
    async pass({ signal }) {
      try {
        const chart = await connection().startupReplacement(signal, () => {
          wentLive = true;
        });
        if (chart !== undefined && !signal.aborted && isPrimary()) {
          const proof =
            environment === "production" && (await verifiedCloudReplacement(peer, chart));
          if (!proof) await applyCloudEmergencyChart(membership, chart, log);
          else if (isPrimary()) await stop(proof);
        }
      } catch (error) {
        if (!signal.aborted)
          log("warn", "cloud.emergency_read_failed", { errorCode: codeOf(error) });
      }
      return { nextDueAt: null };
    },
  };
  return {
    takeover,
    savedStatus:
      environment === "test"
        ? async () =>
            wentLive ? { installation: { wentLive: true as const } } : connection().status()
        : undefined,
  };
}
