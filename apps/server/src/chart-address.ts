import { readNodeMembership } from "@waitron/db";
import { servingPrimaryNodeId } from "@waitron/membership";
import { readHandoverRestriction, readOpenHandoverOperation, readPairLink } from "@waitron/node-db";
import { ownContactUrl } from "./box-name.js";
import { originOf } from "./boot-peer-check.js";
import { mintNextMembershipDocument, type MintDeps } from "./membership-mint.js";

export async function proposePrimaryChartAddress(
  deps: MintDeps & {
    nodeId: string;
    advertisedOrigin: string;
  },
) {
  const { db, node, nodeId } = deps;
  const link = await readPairLink(node, nodeId);
  if (link?.role !== "streams" || link.state !== "streaming") return;
  if (
    (await readOpenHandoverOperation(node, nodeId)) ||
    (await readHandoverRestriction(node, nodeId))
  )
    return;

  const contactUrl = ownContactUrl(deps.advertisedOrigin, nodeId);
  const origin = originOf(contactUrl);
  const held = await readNodeMembership(db);
  if (held === null || servingPrimaryNodeId(held) !== nodeId) return;
  const peer = held.body.nodes.find(
    (entry) => entry.nodeId === link.peerNodeId && entry.standing === "serving-secondary",
  );
  if (
    peer === undefined ||
    held.body.nodes.some(
      (entry) => entry.standing !== "evicted" && originOf(entry.contactUrl) === origin,
    )
  )
    return;
  const document = await mintNextMembershipDocument(deps, {
    heldDocument: held,
    nodes: held.body.nodes.map((entry) =>
      entry.nodeId === nodeId ? { ...entry, contactUrl } : entry,
    ),
    signerNodeId: nodeId,
    verifyHeld: "stored-keys",
  });
  return { peer, held, document };
}
