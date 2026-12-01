import { persistNodeMembershipIfNewerTx, readNodeMembership, withTransaction } from "@waitron/db";
import { servingPrimaryNodeId } from "@waitron/membership";
import { readHandoverRestriction, readOpenHandoverOperation, readPairLink } from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import { ownContactUrl } from "./box-name.js";
import { originOf } from "./boot-peer-check.js";
import {
  MAX_CHART_WRITE_ROUNDS,
  mintNextMembershipDocument,
  type MintDeps,
} from "./membership-mint.js";

export async function refreshPrimaryChartAddress(
  deps: MintDeps & {
    nodeId: string;
    advertisedOrigin: string;
  },
): Promise<void> {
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
  for (let round = 0; round < MAX_CHART_WRITE_ROUNDS; round += 1) {
    const held = await readNodeMembership(db);
    if (held === null || servingPrimaryNodeId(held) !== nodeId) return;
    if (
      !held.body.nodes.some(
        (entry) => entry.nodeId === link.peerNodeId && entry.standing === "serving-secondary",
      )
    )
      return;
    if (held.body.nodes.some((entry) => originOf(entry.contactUrl) === origin)) return;
    const next = await mintNextMembershipDocument(deps, {
      heldDocument: held,
      nodes: held.body.nodes.map((entry) =>
        entry.nodeId === nodeId ? { ...entry, contactUrl } : entry,
      ),
      signerNodeId: nodeId,
      verifyHeld: "stored-keys",
    });
    if (await withTransaction(db, (tx) => persistNodeMembershipIfNewerTx(tx, next))) return;
  }
  throw new AppError("membership.write_contended", { attempts: MAX_CHART_WRITE_ROUNDS });
}
