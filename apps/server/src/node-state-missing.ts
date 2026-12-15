import { readNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import { readNodeSigningKey, type KeyRing } from "@waitron/credentials";
import { servingPrimaryNodeId, standingOf } from "@waitron/membership";
import { readNodeModeRow } from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import { hasRelinquishmentMark } from "./stop-mark.js";
import "./errors.js";

export async function refuseLostNodeState(
  db: Database,
  node: NodeDatabase,
  ring: KeyRing,
  nodeId: string,
  stateDir: string,
): Promise<void> {
  if ((await readNodeModeRow(node, nodeId)) !== null) return;
  // Until the successor's chart arrives, the former main can still be named primary.
  if (!(await hasRelinquishmentMark(stateDir, nodeId))) {
    const held = await readNodeMembership(db);
    if (held === null) return;
    const standing = standingOf(held, nodeId);
    if (standing === undefined) return;
    if (standing === "serving-primary" && servingPrimaryNodeId(held) === nodeId) return;
  }
  if ((await readNodeSigningKey(node, ring, nodeId)) !== null) return;
  throw new AppError("node.state_missing", {});
}
