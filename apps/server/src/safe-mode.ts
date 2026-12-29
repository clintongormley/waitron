import { join } from "node:path";
import { readDurableHostJson } from "@waitron/provisioning";
import { SAFE_MODE_FILE } from "@waitron/store";
import { removeFileDurable } from "./fs-atomic.js";

export async function safeModeOwner(stateDir: string) {
  const file = join(stateDir, SAFE_MODE_FILE);
  const marker = await readDurableHostJson(file, 1024);
  if (!marker || typeof marker !== "object" || !("nodeId" in marker)) return;
  return marker.nodeId;
}

export function endSafeMode(stateDir: string) {
  return removeFileDurable(join(stateDir, SAFE_MODE_FILE));
}

export async function inSafeMode(stateDir: string, nodeId: string): Promise<boolean> {
  const owner = await safeModeOwner(stateDir);
  if (owner === nodeId) return true;
  if (owner !== undefined) await endSafeMode(stateDir);
  return false;
}
