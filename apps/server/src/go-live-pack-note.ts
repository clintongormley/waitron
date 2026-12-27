import { join } from "node:path";
import type { Database, Transaction } from "@waitron/db";
import { readDurableHostJson } from "@waitron/provisioning";
import { GO_LIVE_PACK_NOTE_FILE, VENUE_DIR_NAME, VENUE_FILE } from "@waitron/store";
import { currentDiskKeyId, diskKeyIdInCopy } from "./disk-root.js";
import { removeFileDurable, writeFileDurable } from "./fs-atomic.js";

const noteIn = (stateDir: string) => join(stateDir, GO_LIVE_PACK_NOTE_FILE);

/** Notes that nobody has the recovery pack of the live restaurant in `folder`, which is closed. */
export async function writePackNote(stateDir: string, folder: string): Promise<void> {
  // An ordinary read leaves side files, which the swap would then move in too.
  const databasePath = join(folder, VENUE_DIR_NAME, VENUE_FILE);
  const masterKeyId = await diskKeyIdInCopy(databasePath, { immutable: true });
  await writeFileDurable(noteIn(stateDir), JSON.stringify({ masterKeyId }), 0o600);
}

export const removePackNote = (stateDir: string) => removeFileDurable(noteIn(stateDir));

/** Whether the note stands for the current master key of `db`; a damaged one always does. */
export async function packNotReceived(
  stateDir: string,
  db: Database | Transaction,
): Promise<boolean> {
  let note: { masterKeyId?: unknown } | null;
  try {
    note = (await readDurableHostJson(noteIn(stateDir), 1024)) as typeof note;
  } catch {
    return true;
  }
  if (note === null) return false;
  const { masterKeyId } = note;
  const isKeyId = typeof masterKeyId === "string" && /^[0-9a-f]{16}$/.test(masterKeyId);
  return !isKeyId || masterKeyId === (await currentDiskKeyId(db));
}
