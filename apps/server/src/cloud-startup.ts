import { nodeSigningPublicKey } from "@waitron/credentials";
import { readNodeMembership } from "@waitron/db";
import { verifyMembershipDocument } from "@waitron/membership";
import type { cloudVenueSettings } from "./cloud-boot-connection.js";
import { createCloudConnection } from "./cloud-client.js";
import type { ServerConfig } from "./config.js";
import { hasOnlyPrimary } from "./membership-fence.js";
import { readNodeIdentityKey } from "./node-identity.js";
import { readCloudChart } from "./node-membership-api.js";
import type { PeerStatusApiDeps } from "./peer-status-api.js";
import { readStartupBucket, type StreamHostDeps } from "./stream-host.js";

export type Replacement = { nodeId: string; term: number };
export async function verifiedCloudReplacement(
  peer: PeerStatusApiDeps,
  encoded: unknown,
): Promise<Replacement | undefined> {
  const chart = readCloudChart(encoded);
  const { nodeId, node, ring, db } = peer;
  if (!chart || chart.signerNodeId !== nodeId) return;
  const key = nodeSigningPublicKey(await readNodeIdentityKey(node, ring, nodeId));
  if (!verifyMembershipDocument(chart, { [nodeId]: key }).valid) return;
  const held = await readNodeMembership(db);
  if (held && hasOnlyPrimary(held, nodeId) && chart.body.term > held.body.term)
    return { nodeId, term: chart.body.term };
}

export function startupSources(
  peer: PeerStatusApiDeps & {
    config: Pick<ServerConfig, "environment" | "stateDir">;
    store?: StreamHostDeps["store"];
  },
  origin: string | undefined,
  venue: ReturnType<typeof cloudVenueSettings>,
) {
  const { stateDir, environment } = peer.config;
  const cloud =
    origin && environment === "production"
      ? createCloudConnection({
          ...venue,
          stateDir,
          origin,
          environment,
        })
      : undefined;
  return async (signal: AbortSignal) => {
    const held = cloud && (await readNodeMembership(peer.db));
    if (!cloud || !held || !hasOnlyPrimary(held, peer.nodeId))
      return readStartupBucket(peer, signal);
    const cancel = new AbortController();
    const both = AbortSignal.any([signal, cancel.signal]);
    const bucket = readStartupBucket(peer, both);
    const remote = cloud
      .startupReplacement(both)
      .then(async (chart) =>
        chart === undefined
          ? ("clear" as const)
          : ((await verifiedCloudReplacement(peer, chart)) ?? ("clear" as const)),
      )
      .catch(() => "silent" as const);
    const first = await Promise.race([bucket, remote]);
    if (typeof first === "object") {
      cancel.abort();
      return first;
    }
    const [local, answer] = await Promise.all([bucket, remote]);
    if (typeof local === "object") return local;
    if (typeof answer === "object") return answer;
    return local === "silent" || answer === "silent" ? ("silent" as const) : ("clear" as const);
  };
}
