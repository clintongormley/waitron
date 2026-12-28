import { masterKeyId, packetMasterKeyId } from "@waitron/credentials";
import { openBackupQuery, type BackupQuery } from "@waitron/store";
import { AppError, decodeMasterKeyCode, hasCode, isAppError } from "@waitron/shared";
import { TRADING_ENV_ENTRY } from "./archive-entries.js";
import { OPTIONAL_BACKUP_STATE } from "./backup-optional-state.js";
import { unsealNodeState } from "./sealed-state.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import type { ValidationFileDeps } from "./restore.js";
import type { ArchiveEntry } from "./backup-archive.js";
import "./errors.js";

export interface OpenedArchiveRecovery {
  readonly sourceId: string;
  readonly entries: ArchiveEntry[];
}

const REQUIRED_SEALED_NAMES = RECOVERY_FILES.map((name) => `secrets/${name}`).filter(
  (name) => name !== TRADING_ENV_ENTRY,
);
export const SEALED_NAMES = new Set([
  ...REQUIRED_SEALED_NAMES,
  ...OPTIONAL_BACKUP_STATE.map((name) => `secrets/${name}`),
]);

export async function archiveMasterKey(copy: BackupQuery, recipient: Buffer) {
  for await (const row of copy.rows("select name, public_key from master_keys")) {
    if (row.public_key instanceof Uint8Array && masterKeyId(row.public_key).equals(recipient))
      return row;
  }
}

async function archivedKeyName(
  databasePath: string,
  recipient: Buffer,
): Promise<string | undefined> {
  const copy = await openBackupQuery(databasePath, { immutable: true });
  try {
    const name = (await archiveMasterKey(copy.query, recipient))?.name;
    return typeof name === "string" && name !== "" ? name : undefined;
  } finally {
    await copy.close();
  }
}

export async function openArchiveRecovery(
  packet: Uint8Array,
  outerMasterKeyId: Buffer | undefined,
  sourceId: string,
  databasePath: string,
  deps: Pick<ValidationFileDeps, "masterKey" | "openedRecovery" | "skipSecrets">,
): Promise<OpenedArchiveRecovery | undefined> {
  if (deps.openedRecovery !== undefined && deps.openedRecovery.sourceId !== sourceId)
    throw new AppError("backup.artifact_invalid", { reason: "staged_source_changed" });
  const recipient = recoveryRecipient(packet);
  if (outerMasterKeyId !== undefined && !recipient.equals(outerMasterKeyId))
    throw new AppError("backup.artifact_invalid", { reason: "sealed_key_mismatch" });
  if (deps.skipSecrets) return undefined;
  const entries =
    deps.openedRecovery?.entries ??
    (await openRecoveryEntries(packet, deps.masterKey, recipient, () =>
      archivedKeyName(databasePath, recipient).catch(() => undefined),
    ));
  const names = new Set<string>();
  for (const { name } of entries) {
    if (names.has(name) || !SEALED_NAMES.has(name))
      throw new AppError("restore.unsafe_entry_path", { name });
    names.add(name);
  }
  for (const name of REQUIRED_SEALED_NAMES) {
    if (!names.has(name)) throw new AppError("restore.archive_incomplete", { missing: name });
  }
  return { sourceId, entries };
}

export async function openRecoveryEntries(
  packet: Uint8Array,
  code: string | undefined,
  recipient: Buffer,
  name: () => Promise<string | undefined>,
) {
  const wrongKey = async () => {
    const keyName = await name();
    return new AppError("promotion.break_glass_invalid", {
      masterKeyId: recipient.toString("hex"),
      ...(keyName === undefined ? {} : { keyName }),
    });
  };

  if (code === undefined) throw await wrongKey();
  try {
    return unsealNodeState(packet, decodeMasterKeyCode(code));
  } catch (error) {
    if (
      isAppError(error) &&
      (error.code === "master_key.code_invalid" ||
        (hasCode(error, "backup.artifact_invalid") &&
          error.params.reason === "sealed_packet.other_master_key"))
    )
      throw await wrongKey();
    throw error;
  }
}

export function recoveryRecipient(packet: Uint8Array) {
  try {
    return packetMasterKeyId(packet);
  } catch (error) {
    if (!isAppError(error)) throw error;
    throw new AppError("backup.artifact_invalid", { reason: error.code });
  }
}
