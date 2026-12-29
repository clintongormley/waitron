import { join } from "node:path";
import { readDurableHostJson } from "@waitron/provisioning";
import { SAFE_MODE_FILE } from "@waitron/store";
import { removeFileDurable } from "./fs-atomic.js";

export async function inSafeMode(stateDir: string, nodeId: string): Promise<boolean> {
  const file = join(stateDir, SAFE_MODE_FILE);
  const marker = await readDurableHostJson(file, 1024);
  if (!marker || typeof marker !== "object" || !("nodeId" in marker)) return false;
  if (marker.nodeId === nodeId) return true;
  await removeFileDurable(file);
  return false;
}
