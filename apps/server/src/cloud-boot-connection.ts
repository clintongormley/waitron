import { readNodeMembership } from "@waitron/db";
import { routableServers, standingOf } from "@waitron/membership";
import { readPairLink } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { createCloudConnection } from "./cloud-client.js";
import type { CloudConnectionOptions } from "./cloud-client-types.js";
import type { ServerConfig } from "./config.js";
import { peerKeyOf } from "./handover-signing.js";
import type { Logger } from "./logger.js";
import { applyCloudEmergencyChart } from "./node-membership-api.js";
import type { PeerStatusApiDeps } from "./peer-status-api.js";
import { errnoOf } from "./errno.js";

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
) {
  if (!origin) return;
  const { log } = peer;
  return createCloudConnection({
    ...venue,
    stateDir: config.stateDir,
    managementOrigin: config.managementOrigin,
    tunnelDir: config.tunnelControlDir,
    environment: config.environment === "production" ? "production" : "test",
    customerMenuTls,
    origin,
    signIn: signIn && { ...signIn, currentNodeId: () => (isPrimary() ? peer.nodeId : undefined) },
    onEmergencyChart: (chart) => applyCloudEmergencyChart(membership, chart, log),
    onEmergencyHintsError: (error) =>
      log("warn", "cloud.emergency_state_failed", {
        errorCode: codeOf(error),
        errno: errnoOf(error) ?? null,
      }),
    onEmergencySpareRefused: () => log("info", "cloud.emergency_spare_refused", {}),
    validateEmergencySpare:
      config.environment === "preproduction" && config.tunnelControlDir
        ? async (spare) => {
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
          }
        : undefined,
  });
}
