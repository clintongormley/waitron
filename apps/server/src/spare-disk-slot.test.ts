import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DISK_ROOT_DIR } from "@waitron/store";
import { expect, it, onTestFinished } from "vitest";
import { createTurns } from "./backup-turns.js";
import { writeDiskRoot } from "./disk-root.js";
import { spareDiskSlotJob } from "./spare-disk-slot.js";

it("keeps a newer root received while the host retires the previous slot", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "spare-disk-slot-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const previous = "1111111111111111";
  const next = "2222222222222222";
  await writeDiskRoot(stateDir, previous, Buffer.alloc(32, 1));
  const diskTurn = createTurns();
  let followedKey = previous;
  const retired: string[] = [];
  const job = spareDiskSlotJob({
    stateDir,
    nodeId: "00000000-0000-4000-8000-00000000b800",
    isMirror: () => true,
    readSpareDiskKeyId: async () => followedKey,
    diskTurn,
    writeSlot: async ({ masterKeyId, retire }) => {
      if (!retire) return;
      retired.push(masterKeyId);
      if (masterKeyId === previous) {
        followedKey = next;
        await diskTurn(() => writeDiskRoot(stateDir, next, Buffer.alloc(32, 2)));
      }
    },
  });
  const context = { now: new Date(), signal: new AbortController().signal };
  await job.pass(context);
  expect(await readdir(join(stateDir, DISK_ROOT_DIR))).toContain(next);
  await job.pass(context);
  expect(retired).toEqual([previous, next]);
  expect(await readdir(join(stateDir, DISK_ROOT_DIR))).toEqual([next]);
});
