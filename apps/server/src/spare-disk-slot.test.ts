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

async function slotsWrittenBy(
  keys: (string | undefined)[],
  rootFor: string | null,
): Promise<{ masterKeyId: string; retire: boolean }[]> {
  const stateDir = await mkdtemp(join(tmpdir(), "spare-disk-slot-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  if (rootFor !== null) await writeDiskRoot(stateDir, rootFor, Buffer.alloc(32, 1));
  const written: { masterKeyId: string; retire: boolean }[] = [];
  const job = spareDiskSlotJob({
    stateDir,
    nodeId: "00000000-0000-4000-8000-00000000b800",
    isMirror: () => true,
    readSpareDiskKeyId: async () => (keys.length > 1 ? keys.shift() : keys[0]),
    diskTurn: createTurns(),
    writeSlot: async ({ masterKeyId, retire }) => {
      written.push({ masterKeyId, retire });
    },
  });
  await job.pass({ now: new Date(), signal: new AbortController().signal });
  return written;
}

const KEY = "1111111111111111";
const NEWER = "2222222222222222";

it("writes no slot while the spare follows no key", async () => {
  expect(await slotsWrittenBy([undefined], KEY)).toEqual([]);
});

it("writes no slot for a followed key whose root it does not hold yet", async () => {
  expect(await slotsWrittenBy([KEY], null)).toEqual([]);
});

it("writes no slot when the followed key changes while its root is read", async () => {
  expect(await slotsWrittenBy([KEY, NEWER], KEY)).toEqual([]);
});

it("retires no slot when the followed key changes while the new slot is written", async () => {
  expect(await slotsWrittenBy([KEY, KEY, NEWER], KEY)).toEqual([
    { masterKeyId: KEY, retire: false },
  ]);
});
