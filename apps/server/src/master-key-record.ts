import { masterKeyMatches } from "@waitron/credentials";
import {
  insertMasterKey,
  readCurrentMasterKey,
  removePackRecord,
  savePackRecord,
  withTransaction,
  type Database,
  type MasterKeyRecord,
  type Transaction,
} from "@waitron/db";
import type { MadeMasterKey, NewMasterKey } from "@waitron/provisioning";
import { AppError, decodeMasterKeyCode, isAppError } from "@waitron/shared";
import type { SetupPack } from "./backup-recovery-pack-output.js";
import "./errors.js";

/**
 * The typed key's bytes and the venue's current master key's row; `promotion.break_glass_invalid`,
 * naming that key when there is one, for a wrong or malformed key or when the venue has none.
 */
export async function checkTypedMasterKey(
  db: Database | Transaction,
  typed: string,
): Promise<{ bytes: Uint8Array; current: MasterKeyRecord }> {
  const current = await readCurrentMasterKey(db);
  let bytes: Uint8Array | null = null;
  try {
    bytes = decodeMasterKeyCode(typed);
  } catch (error) {
    if (!isAppError(error)) throw error;
  }
  if (current === null || bytes === null || !masterKeyMatches(bytes, current.checkValue)) {
    throw new AppError(
      "promotion.break_glass_invalid",
      current === null ? {} : { keyName: current.name },
    );
  }
  return { bytes, current };
}

/** Writes the key's public facts, never the key. */
async function insertNewMasterKey(
  tx: Transaction,
  key: NewMasterKey,
  madeAt: Date,
  madeBy: string | null,
): Promise<void> {
  await insertMasterKey(tx, {
    name: key.made.masterKeyName,
    checkValue: key.checkValue,
    publicKey: key.publicKey,
    madeAt,
    madeBy,
  });
}

/** {@link insertNewMasterKey} in a venue.db transaction of its own, with the record of the pack
 * that showed the key, when one was drawn; with none, no record is left, since any saved one
 * names a pack that showed an earlier key. */
export async function saveNewMasterKey(
  db: Database,
  key: NewMasterKey,
  madeAt: Date,
  madeBy: string | null,
  pack?: Pick<SetupPack, "record" | "revision">,
): Promise<MadeMasterKey> {
  await withTransaction(db, async (tx) => {
    await insertNewMasterKey(tx, key, madeAt, madeBy);
    if (pack === undefined) await removePackRecord(tx);
    else await savePackRecord(tx, pack.record, pack.revision);
  });
  return key.made;
}
