import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { masterKeyId } from "@waitron/credentials";
import { isAppError } from "@waitron/shared";
import { BACKUP_ENV_FILE, parseEnvFile } from "@waitron/store";
import { errnoOf } from "./errno.js";
import { removeAndSync } from "./folder-sync.js";
import { readSetupFlowRecord, updateSetupFlowSection } from "./setup-flow-record.js";

async function backupId(stateDir: string) {
  try {
    const text = await readFile(join(stateDir, BACKUP_ENV_FILE), "utf8");
    return parseEnvFile(text).WAITRON_BACKUP_MASTER_KEY_ID;
  } catch (error) {
    if (errnoOf(error) === "ENOENT") return undefined;
    throw error;
  }
}

export async function stageBrowserBackupKey(stateDir: string, publicKey: Uint8Array) {
  const prior = await backupId(stateDir);
  const next = masterKeyId(publicKey).toString("hex");
  // A failed replacement can leave either key on disk.
  await updateSetupFlowSection(stateDir, "browserBackupIds", (ids) =>
    prior && ids?.includes(prior) ? [next, prior] : [next],
  );
}

export async function deleteStagedBackupKey(stateDir: string): Promise<void> {
  const record = await readSetupFlowRecord(stateDir).catch((error: unknown) => {
    if (isAppError(error) && error.code === "setup.attempt_invalid") return null;
    throw error;
  });
  const nodeKey = record?.nodeKey;
  const publicKey =
    typeof nodeKey === "object" && nodeKey !== null
      ? (nodeKey as { masterKeyPublicKey?: unknown }).masterKeyPublicKey
      : undefined;
  const ids = [...(record?.browserBackupIds ?? [])];
  if (typeof publicKey === "string")
    ids.push(masterKeyId(Buffer.from(publicKey, "base64")).toString("hex"));
  if (!ids.length) return;
  const id = await backupId(stateDir);
  if (id && ids.includes(id)) await removeAndSync(join(stateDir, BACKUP_ENV_FILE), "file");
}
