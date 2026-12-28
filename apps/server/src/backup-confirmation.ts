import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKUP_CONFIRMATION_FILE } from "@waitron/store";
import { createTurns } from "./backup-turns.js";
import { writeFileDurable } from "./fs-atomic.js";
import type { Logger } from "./logger.js";

const inTurn = createTurns();

export async function savedBackupConfirmation(
  stateDir: string,
): Promise<string | null | undefined> {
  try {
    const value: unknown = JSON.parse(
      await readFile(join(stateDir, BACKUP_CONFIRMATION_FILE), "utf8"),
    );
    return typeof value === "string" && Date.parse(value) <= Date.now() ? value : undefined;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

export function saveBackupConfirmation(stateDir: string, at: string, log: Logger): Promise<void> {
  return inTurn(async () => {
    const saved = await savedBackupConfirmation(stateDir);
    if (Date.parse(at) > Date.now() || (saved && Date.parse(saved) >= Date.parse(at))) return;
    await writeFileDurable(join(stateDir, BACKUP_CONFIRMATION_FILE), JSON.stringify(at), 0o600);
  }).catch(() => log("warn", "backup.confirmation_unsaved", {}));
}

export async function lastOutsideBackup(stateDir: string, cloud: () => Promise<number | null>) {
  const [saved, stored] = await Promise.all([
    savedBackupConfirmation(stateDir),
    cloud().catch(() => null),
  ]);
  if (stored !== null && stored <= Date.now() && (!saved || stored > Date.parse(saved)))
    return new Date(stored).toISOString();
  return saved ?? undefined;
}
