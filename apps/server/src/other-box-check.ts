import { join } from "node:path";
import type { NodeDatabase, NodeTransaction } from "@waitron/db";
import {
  readHandoverRestriction,
  readNodeMode,
  readOpenHandoverOperation,
  readPairLink,
} from "@waitron/node-db";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import {
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  GO_LIVE_SWAP_FILE,
  PENDING_ADOPTION_FILE,
  REPLACED_RESET_FILE,
  RESET_REQUEST_FILE,
} from "@waitron/store";
import { fileExists } from "./box-tls-install.js";
import { hasRelinquishmentMark, hasReplacementMark } from "./stop-mark.js";

type Node = NodeDatabase | NodeTransaction;

export async function replacedOrHandedOver(stateDir: string, nodeId: string): Promise<boolean> {
  return (await hasReplacementMark(stateDir)) || (await hasRelinquishmentMark(stateDir, nodeId));
}

export async function changeUnfinished(stateDir: string): Promise<boolean> {
  return (await hasChangeMarker(stateDir)) || (await readRestoreFlowPhase(stateDir)) !== null;
}

export async function hasChangeMarker(stateDir: string): Promise<boolean> {
  for (const name of [
    ENVIRONMENT_RECOVERY_MOVE_FILE,
    GO_LIVE_SWAP_FILE,
    RESET_REQUEST_FILE,
    PENDING_ADOPTION_FILE,
    REPLACED_RESET_FILE,
  ]) {
    if (await fileExists(join(stateDir, name))) return true;
  }
  return false;
}

export async function notServingPrimary(node: Node, nodeId: string): Promise<boolean> {
  const role = await readNodeMode(node, nodeId);
  return (
    role.mode !== "primary" ||
    role.singletonRole !== "primary" ||
    (await readHandoverRestriction(node, nodeId)) !== null
  );
}

export async function pairedOrHandingOver(node: Node, nodeId: string): Promise<boolean> {
  return (
    (await readPairLink(node, nodeId)) !== null ||
    (await readOpenHandoverOperation(node, nodeId)) !== null
  );
}
