import { packetMasterKeyId } from "@waitron/credentials";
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

export function openArchiveRecovery(
  packet: Uint8Array | undefined,
  outerMasterKeyId: Buffer | undefined,
  sourceId: string,
  deps: Pick<ValidationFileDeps, "masterKey" | "openedRecovery" | "skipSecrets">,
): OpenedArchiveRecovery | undefined {
  if (deps.openedRecovery !== undefined && deps.openedRecovery.sourceId !== sourceId)
    throw new AppError("backup.artifact_invalid", { reason: "staged_source_changed" });
  if (packet === undefined) return undefined;
  let recipient: Buffer;
  try {
    recipient = packetMasterKeyId(packet);
  } catch (error) {
    if (!isAppError(error)) throw error;
    throw new AppError("backup.artifact_invalid", { reason: error.code });
  }
  if (outerMasterKeyId !== undefined && !recipient.equals(outerMasterKeyId))
    throw new AppError("backup.artifact_invalid", { reason: "sealed_key_mismatch" });
  if (deps.skipSecrets) return undefined;
  const wrongKey = () =>
    new AppError("promotion.break_glass_invalid", {
      masterKeyId: recipient.toString("hex"),
    });
  let entries = deps.openedRecovery?.entries;
  if (entries === undefined) {
    if (deps.masterKey === undefined) throw wrongKey();
    try {
      entries = unsealNodeState(packet, decodeMasterKeyCode(deps.masterKey));
    } catch (error) {
      if (
        isAppError(error) &&
        (error.code === "master_key.code_invalid" ||
          (hasCode(error, "backup.artifact_invalid") &&
            error.params.reason === "sealed_packet.other_master_key"))
      )
        throw wrongKey();
      throw error;
    }
  }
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
