import type { StreamView } from "@waitron/stream";
import type { BackupStatus } from "./backup-status.js";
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
    return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

export function saveBackupConfirmation(stateDir: string, at: string, log: Logger): Promise<void> {
  return inTurn(async () => {
    const saved = await savedBackupConfirmation(stateDir);
    if (saved && Date.parse(saved) >= Date.parse(at)) return;
    await writeFileDurable(join(stateDir, BACKUP_CONFIRMATION_FILE), JSON.stringify(at), 0o600);
  }).catch(() => log("warn", "backup.confirmation_unsaved", {}));
}

// Null means every outside destination reported an empty history. Missing evidence is unknown.
export async function lastOutsideBackup(
  stateDir: string,
  input: {
    outside: string[];
    stream: StreamView;
    cloud: () => Promise<number | null>;
    history: () => Promise<BackupStatus>;
  },
): Promise<string | null | undefined> {
  const { outside, stream } = input;
  const [saved, cloud, history] = await Promise.all([
    savedBackupConfirmation(stateDir),
    input.cloud().catch(() => undefined),
    outside.length ? input.history().catch(() => undefined) : undefined,
  ]);
  let latest = saved;
  const consider = (at: string | null | undefined) => {
    if (at && (!latest || Date.parse(at) > Date.parse(latest))) latest = at;
  };
  if (cloud != null) consider(new Date(cloud).toISOString());
  if ("lastConfirmedUploadAt" in stream) consider(stream.lastConfirmedUploadAt);
  let complete = outside.length > 0 && cloud !== undefined && !("reason" in stream);
  for (const id of outside) {
    const destination = history?.configured
      ? history.destinations.find((d) => d.id === id)
      : undefined;
    if (destination?.readErrorCode !== null) complete = false;
    consider(destination?.lastBackupStartedAt);
  }
  return latest ?? (complete && saved === null ? null : undefined);
}
