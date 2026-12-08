import { readNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import { readNodeSigningKey, type KeyRing } from "@waitron/credentials";
import { servingPrimaryNodeId, standingOf } from "@waitron/membership";
import { readNodeModeRow } from "@waitron/node-db";
import { AppError } from "@waitron/shared";
import "./errors.js";

/**
 * Throws `node.state_missing` when node.db holds neither a role group nor a signing key for this box,
 * and the held chart lists it in any standing but `serving-primary`, or with another box as
 * `serving-primary`. A key row this box's ring cannot open throws as `readNodeSigningKey` does.
 */
export async function refuseLostNodeState(
  db: Database,
  node: NodeDatabase,
  ring: KeyRing,
  nodeId: string,
): Promise<void> {
  if ((await readNodeModeRow(node, nodeId)) !== null) return;
  const held = await readNodeMembership(db);
  if (held === null) return;
  const standing = standingOf(held, nodeId);
  if (standing === undefined) return;
  if (standing === "serving-primary" && servingPrimaryNodeId(held) === nodeId) return;
  if ((await readNodeSigningKey(node, ring, nodeId)) !== null) return;
  throw new AppError("node.state_missing", {});
}
