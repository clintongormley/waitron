import { diskKeyFromRoot } from "@waitron/credentials";
import type { Database } from "@waitron/db";
import type { Turns } from "./backup-turns.js";
import type { DiskMasterSlot } from "./box-host-client.js";
import { currentDiskKeyId, pruneDiskRoots, readDiskRoot } from "./disk-root.js";
import type { JobDefinition } from "./job-runner.js";

const CHECK_MS = 30_000;

export function spareDiskSlotJob(deps: {
  db: Database;
  stateDir: string;
  nodeId: string;
  isMirror: () => boolean;
  writeSlot: (slot: DiskMasterSlot) => Promise<unknown>;
  diskTurn: Turns;
}): JobDefinition {
  let appliedKeyId: string | undefined;
  return {
    name: "spare.disk_slot",
    applies: deps.isMirror,
    minSleepMs: 1_000,
    maxSleepMs: CHECK_MS,
    backoff: { firstMs: CHECK_MS, maxMs: CHECK_MS },
    async pass({ signal }) {
      const next = { nextDueAt: null, waitMs: CHECK_MS };
      const usable = () => !signal.aborted && deps.isMirror();
      const keyId = await currentDiskKeyId(deps.db);
      if (keyId === undefined || keyId === appliedKeyId || !usable()) return next;
      const root = await readDiskRoot(deps.stateDir, keyId);
      if (root === undefined) return next;
      try {
        if ((await currentDiskKeyId(deps.db)) !== keyId || !usable()) return next;
        const key = diskKeyFromRoot(root, deps.nodeId);
        const slot = {
          boxId: deps.nodeId,
          masterKeyId: keyId,
          diskKey: key.toString("hex"),
          retire: false,
          currentMasterKeyId: appliedKeyId ?? null,
        };
        key.fill(0);
        await deps.writeSlot(slot);
        if ((await currentDiskKeyId(deps.db)) !== keyId || !usable()) return next;
        await deps.writeSlot({ ...slot, retire: true });
        // A newer received root may arrive while the host is busy. Keep it for the next pass.
        await deps.diskTurn(async () => {
          if ((await currentDiskKeyId(deps.db)) !== keyId || !usable()) return;
          await pruneDiskRoots(deps.stateDir, keyId);
          appliedKeyId = keyId;
        });
      } finally {
        root.fill(0);
      }
      return next;
    },
  };
}
