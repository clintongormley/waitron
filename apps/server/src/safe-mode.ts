import type { WaitronModule } from "@waitron/module";
import { join } from "node:path";
import { readDurableHostJson } from "@waitron/provisioning";
import { SAFE_MODE_FILE } from "@waitron/store";
import { withRecoveryLock } from "./recovery-lock.js";
import {
  readRecoveryState,
  retryStart,
  updateRecoveryState,
  writeRecoveryState,
} from "./recovery-state.js";
import { removeFileDurable } from "./fs-atomic.js";

export async function safeModeOwner(stateDir: string) {
  const file = join(stateDir, SAFE_MODE_FILE);
  const marker = await readDurableHostJson(file, 1024);
  if (!marker || typeof marker !== "object" || !("nodeId" in marker)) return;
  return marker.nodeId;
}

export function clearSafeMode(stateDir: string) {
  return removeFileDurable(join(stateDir, SAFE_MODE_FILE));
}

export async function endSafeMode(stateDir: string) {
  await updateRecoveryState(
    { read: readRecoveryState, write: writeRecoveryState, lock: withRecoveryLock },
    stateDir,
    (state) => (state.refused ? state : retryStart("pressed")(state)),
  );
  await clearSafeMode(stateDir);
}

export async function inSafeMode(stateDir: string, nodeId: string): Promise<boolean> {
  const owner = await safeModeOwner(stateDir).catch(() => null);
  if (owner === null) {
    await clearSafeMode(stateDir).catch(() => {});
    return false;
  }
  if (owner === nodeId) return true;
  if (owner !== undefined) await clearSafeMode(stateDir);
  return false;
}

// Handover, exports and backups still need every saved module's data.
export function modulesForStart(enabled: readonly WaitronModule[], safeMode: boolean) {
  const running = safeMode
    ? enabled.filter(({ name }) => name !== "bookings" && name !== "payments")
    : enabled;
  return { running, paymentsEnabled: running.some((module) => module.name === "payments") };
}
