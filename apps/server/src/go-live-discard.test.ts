import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nodes } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { createTurns } from "./backup-turns.js";
import { discardLive } from "./go-live-discard.js";
import { confirmMasterKey, diskHost } from "./testing/go-live.js";
import { practiceVenue } from "./testing/practice-export.js";

const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let stateDir: string;
let folder: string;
let deps: Omit<Parameters<typeof discardLive>[0], "writeDiskMasterSlot">;
const log = vi.fn();

beforeEach(async () => {
  await practiceVenue(source);
  const [node] = await source.db.select().from(nodes);
  stateDir = await mkdtemp(join(tmpdir(), "go-live-discard-"));
  folder = join(stateDir, "scratch", "go-live");
  await mkdir(join(folder, "venue"), { recursive: true });
  log.mockClear();
  deps = { stateDir, practice: source.db, practiceNodeId: node!.id, turns: createTurns(), log };
});
afterEach(() => rm(stateDir, { recursive: true, force: true }));

it("a new master key being confirmed while a leftover slot is removed keeps its slot", async () => {
  const host = diskHost("leftover");
  await confirmMasterKey(deps, host);
  let discarded: Promise<void>;
  const kept = await confirmMasterKey(deps, host, async () => {
    discarded = discardLive({ ...deps, ...host });
    // Long enough for a clean-up that takes no turn to name the old key.
    await sleep(100);
  });
  await discarded!;
  expect(host.slots).toEqual([kept]);
  expect(existsSync(folder)).toBe(false);
});

it("the host does not answer: the folder is still deleted, and the log says that the slot stays", async () => {
  await confirmMasterKey(deps, diskHost());
  const writeDiskMasterSlot = () => Promise.reject(new AppError("box_host.busy", {}));
  await discardLive({ ...deps, writeDiskMasterSlot });
  expect(existsSync(folder)).toBe(false);
  expect(log.mock.calls).toEqual([
    ["warn", "go_live.disk_slot_left", { errorCode: "box_host.busy" }],
  ]);
});

it("a practice box that saved no recovery pack has no key to name: nothing is asked, and the log says so", async () => {
  const writeDiskMasterSlot = vi.fn();
  await discardLive({ ...deps, writeDiskMasterSlot });
  expect(writeDiskMasterSlot).not.toHaveBeenCalled();
  expect(existsSync(folder)).toBe(false);
  expect(log.mock.calls).toEqual([["warn", "go_live.disk_slot_left", { errorCode: "no_key" }]]);
});

it("deletes nothing through a scratch folder that is a link", async () => {
  const elsewhere = join(stateDir, "elsewhere");
  await mkdir(join(elsewhere, "go-live"), { recursive: true });
  await rm(join(stateDir, "scratch"), { recursive: true });
  await symlink(elsewhere, join(stateDir, "scratch"));
  await discardLive(deps);
  expect(existsSync(join(elsewhere, "go-live"))).toBe(true);
});
