import type { WaitronModule } from "@waitron/module";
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
  const owner = await safeModeOwner(stateDir).catch(() => null);
  if (owner === null) {
    await endSafeMode(stateDir).catch(() => {});
    return false;
  }
  if (owner === nodeId) return true;
  if (owner !== undefined) await endSafeMode(stateDir);
  return false;
}

// Handover, exports and backups still need every saved module's data.
export function modulesForStart(enabled: readonly WaitronModule[], safeMode: boolean) {
  const running = safeMode
    ? enabled.filter(({ name }) => name !== "bookings" && name !== "payments")
    : enabled;
  return { running, paymentsEnabled: running.some((module) => module.name === "payments") };
}
