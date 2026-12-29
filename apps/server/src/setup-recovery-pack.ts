import { isPackCoverLocale, packCoverLocaleFor } from "@waitron/recovery-pack";
import { makeMasterKeyRecoveryPack } from "./backup-recovery-pack-output.js";
import { writeBackupKeyOne } from "./backup-key-record.js";
import { setupDiskSlotWriter } from "./disk-master-key.js";
import { resolveLoginLocale } from "./login-locale.js";
import { saveNewMasterKey } from "./master-key-record.js";
import type { Database } from "@waitron/db";
import { makeNewMasterKey, type MadeMasterKey } from "@waitron/provisioning";
import { FALLBACK_LOCALE } from "@waitron/shared";
import { codeOf, type Logger } from "@waitron/server-kit";
import type { WriteDiskMasterKey } from "./disk-master-key.js";

export interface SetupMasterKey {
  publicKey: Uint8Array;
  save(): Promise<(MadeMasterKey & { recoveryPackPdf?: string }) | undefined>;
  retire(): Promise<void>;
}

export async function prepareSetupRecoveryPack(
  db: Database,
  stateDir: string,
  nodeId: string,
  writeDiskMasterKey: WriteDiskMasterKey | undefined,
  packLanguage: string | undefined,
  adminLocale: string | null | undefined,
  log: Logger,
  mode: "live" | "prepare" | "demo",
) {
  const madeAt = new Date();
  const masterKey = makeNewMasterKey(madeAt.toISOString().slice(0, 10));
  const { made } = masterKey;
  const writeDiskSlot = setupDiskSlotWriter(writeDiskMasterKey, stateDir, db);
  await writeDiskSlot(nodeId, made.masterKey, false);
  const shown = { made, madeAt: madeAt.toISOString() };
  const packLocale = isPackCoverLocale(packLanguage)
    ? packLanguage
    : packCoverLocaleFor(resolveLoginLocale(packLanguage, adminLocale ?? FALLBACK_LOCALE));
  const pack = await makeMasterKeyRecoveryPack(db, packLocale, log, shown, mode);

  return {
    publicKey: masterKey.publicKey,
    async save() {
      await writeBackupKeyOne(stateDir, masterKey);
      const key = await saveNewMasterKey(db, masterKey, madeAt, null, pack, mode === "live");
      return { ...key, ...(pack === undefined ? {} : { recoveryPackPdf: pack.pdf }) };
    },
    async retire() {
      await writeDiskSlot(nodeId, made.masterKey, true).catch((error: unknown) => {
        log("warn", "setup.disk_slot_retire_failed", { errorCode: codeOf(error) });
      });
    },
  };
}
