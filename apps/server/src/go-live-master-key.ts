import { asc } from "drizzle-orm";
import { diskKeyFromRoot, masterKeyId } from "@waitron/credentials";
import {
  insertMasterKey,
  masterKeys,
  savePackRecord,
  withTransaction,
  type Database,
} from "@waitron/db";
import { loadBackupKey } from "./backup-config.js";
import { readBackupSettings, writeBackupKey } from "./backup-env-writer.js";
import { backupKeyFacts } from "./backup-key-record.js";
import { readDiskRoot } from "./disk-root.js";
import type { LiveBuildDeps } from "./go-live-build.js";
import type { SetupMasterKey } from "./setup-recovery-pack.js";

/** Gives live practice's master key and backup key, so that practice's recovery pack opens live's
 * backups until live has its own. Undefined when practice holds no whole backup key made from its
 * current master key. */
export async function practiceMasterKey(
  { practice, config, turns, writeDiskMasterSlot }: LiveBuildDeps,
  live: { venue: Database; stateDir: string; nodeId: string },
): Promise<SetupMasterKey | undefined> {
  const keys = await practice.venue.select().from(masterKeys).orderBy(asc(masterKeys.number));
  const current = keys.at(-1);
  if (current === undefined) return undefined;
  const env = (await readBackupSettings(config.stateDir)) ?? {};
  if (!backupKeyFacts(env, current.publicKey)?.fromCurrentMasterKey) return undefined;
  const held = loadBackupKey(env);
  if (held === undefined) return undefined;
  const keyId = masterKeyId(current.publicKey).toString("hex");
  const root = writeDiskMasterSlot && (await readDiskRoot(config.stateDir, keyId));
  if (root !== undefined) {
    // Without a slot of live's own, enrolling its new key could remove the only one a pack opens.
    const diskKey = diskKeyFromRoot(root, live.nodeId).toString("hex");
    root.fill(0);
    const slot = { boxId: live.nodeId, masterKeyId: keyId, diskKey, retire: false };
    // Practice's key beside live's box id could make the host remove practice's slot.
    await turns(() => writeDiskMasterSlot!({ ...slot, currentMasterKeyId: "fresh-setup" }));
  }
  return {
    publicKey: current.publicKey,
    async save() {
      await writeBackupKey(live.stateDir, held);
      await withTransaction(live.venue, async (tx) => {
        let carriedKey = 0;
        for (const key of keys) carriedKey = await insertMasterKey(tx, { ...key, madeBy: null });
        await savePackRecord(tx, { pending: true, carriedKey });
      });
      return undefined;
    },
    retire: async () => {},
  };
}
