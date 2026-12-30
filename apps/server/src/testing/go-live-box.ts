import { createHash, randomUUID } from "node:crypto";
import { cpSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import {
  nodes,
  openVenueDatabase,
  persons,
  readNodeMembership,
  type VenueDatabase,
} from "@waitron/db";
import { readNodeModeRow } from "@waitron/node-db";
import { createNameWait } from "@waitron/provisioning";
import { request as venue } from "../../test/first-fiscal.js";
import { createAdminShutdown } from "../admin-shutdown.js";
import { createTurns } from "../backup-turns.js";
import { startServer } from "../boot.js";
import { loadBoxEnv } from "../box-env.js";
import { loadConfig } from "../config.js";
import { currentDiskKeyId, writeDiskRoot } from "../disk-root.js";
import { createGoLiveKeep } from "../go-live-keep.js";
import type { BuiltLive } from "../go-live-build.js";
import { readDetails } from "../go-live-refusals.js";
import { NO_CLOUD, createGoLive, type GoLiveDeps, type GoLiveKeep } from "../go-live.js";
import type { EntryDeps } from "../node-entry-deps.js";
import { runEntry } from "../node-entry.js";
import { readRecoveryState, writeRecoveryState } from "../recovery-state.js";
import { checkUpgradeSale } from "../upgrade-sale.js";
import { copyMigrationsRoot, httpsVia } from "./boot-harness.js";
import { freePorts } from "./free-ports.js";
import { saveCertificate } from "./go-live-agency.js";
import { diskHost, sell } from "./go-live.js";
import { createHourTestClock } from "./hour-test-clock.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./synchronised-box-host.js";
import { useTestProducer } from "./test-producer.js";

useTestProducer();
const timeService = createServer((socket) => {
  const answer = JSON.stringify({ ok: true, ...clockServiceAnswer(true) });
  socket.on("data", () => socket.end(`${answer}\n`));
});
/** The box, once this module has set it up for the test file that imports it. */
export let [root, stateDir, slot, socketPath, nodeId] = ["", "", "", "", ""];
let personId = "";
export let env: Record<string, string>;
export const openBox = () => openVenueDatabase(join(stateDir, "venue"));
export const boxEnv = () => loadBoxEnv(env, stateDir);
export const config = async () => loadConfig(await boxEnv(), join(root, "migrations"), stateDir);
/** Runs on from one Go live to the next, as time does. */
const clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
export async function fetched<T>(path: string, asked: RequestInit, take: (answer: Response) => T) {
  const { via, close } = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
  const url = `https://127.0.0.1:${env.WAITRON_HTTP_PORT}${path}`;
  return fetch(url, { ...via, ...asked })
    .then(take)
    .finally(close);
}
/** What the running server answers. */
export const ask = (path = "/health", asked: RequestInit = {}): Promise<number> =>
  fetched(path, asked, ({ status }) => status);
export const read = (path: string, asked: RequestInit): Promise<unknown> =>
  fetched(path, asked, (answer) => answer.json());
/** What the running server answers, with its status. The body is null when it sends no JSON. */
export const answer = (path: string, asked: RequestInit = {}) =>
  fetched(path, asked, async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
/** Starts the real server on the folder as it is, and stops it once it has answered. */
export async function started(...asked: Parameters<typeof ask>): Promise<number> {
  const server = await startServer(await boxEnv(), env, { boxHost: synchronisedBoxHost() });
  return ask(...asked).finally(() => server.close());
}

/** The box's own entry, whose start moves the files that a Go live saved. */
export const entry = (deps: Pick<EntryDeps, "startServer"> & Partial<EntryDeps>) =>
  runEntry({
    ...{ args: [], baseEnv: env, stateDir, venueDir: join(stateDir, "venue"), spareBytes: 0 },
    ...{ loadBoxEnv, readRecoveryState, writeRecoveryState, scheduleStayedUp: () => {} },
    ...{ migrationsRoot: join(root, "migrations"), installShutdownHandlers: () => {} },
    log: () => {},
    serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
    serveRecovery: () => Promise.reject(new Error("the failed-start page")),
    ...deps,
  });
/** One sale by the box as it is, with no server running. */
export const sale = async () => checkUpgradeSale(await config(), await boxEnv(), { socketPath });

/** The path and hash of each file in `folder` that `kept` names. */
export async function fileHashes(kept: (name: string) => boolean, folder = stateDir) {
  const names = (await readdir(folder, { recursive: true })).sort();
  const hashes = names.filter(kept).map(async (name) => {
    const bytes = await readFile(join(folder, name)).catch(() => "folder");
    return [name, createHash("sha256").update(bytes).digest("hex")];
  });
  return Object.fromEntries(await Promise.all(hashes)) as Record<string, string>;
}

beforeAll(async () => {
  vi.spyOn(process, "kill").mockReturnValue(true);
  root = await mkdtemp(join(tmpdir(), "go-live-box-"));
  [stateDir, socketPath] = [join(root, "state"), join(root, "host.sock")];
  await copyMigrationsRoot(join(root, "migrations"));
  await mkdir(stateDir);
  await new Promise<void>((done) => timeService.listen(socketPath, done));
  env = {
    ...{ WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: join(stateDir, "venue") },
    ...{ WAITRON_MIGRATIONS_DIR: join(root, "migrations"), WAITRON_HTTP_LANDING_PORT: "0" },
    // Production refuses to start without these two.
    ...{ WAITRON_MANAGEMENT_RP_ID: "waitron.local" },
    ...{ WAITRON_MANAGEMENT_ORIGIN: "https://waitron.local" },
    ...{ WAITRON_HTTP_HOST: "127.0.0.1", WAITRON_HTTP_PORT: String((await freePorts(1))[0]) },
  };
  const email = {
    ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
    ...{ user: "", password: "", from: "owner@example.test" },
  };
  const body = JSON.stringify({ mode: "prepare", venue, email });
  const post = { method: "POST", headers: { "Content-Type": "application/json" }, body };
  expect(await started("/setup-api/provision", post)).toBe(200);
  const practice = await openBox();
  nodeId = (await practice.venue.select().from(nodes))[0]!.id;
  personId = (await practice.venue.select().from(persons))[0]!.id;
  const keyId = (await currentDiskKeyId(practice.venue))!;
  slot = `${nodeId}/${keyId}`;
  await saveCertificate(practice.venue, loadKeyRing(await boxEnv()));
  await practice.close();
  // Setup writes it only where the disk is encrypted.
  await writeDiskRoot(stateDir, keyId, Buffer.alloc(32, 7));
  await started();
  await rename(stateDir, join(root, "practice"));
}, 120_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await new Promise((done) => timeService.close(done));
  await rm(root, { recursive: true, force: true });
});

export const CUTS = ["during the wait", "after the disk slot", "after the check"] as const;
/** Runs Go live, to the end or until the power goes: then the folder and the disk's slots are left
 * as they were at that instant. A failure instead would have the run tidy up. */
export async function goLive(
  slots: string[],
  cut?: (typeof CUTS)[number],
  save: (keep: GoLiveKeep, built: BuiltLive, practice: VenueDatabase) => Promise<void> = (
    keep,
    built,
  ) => keep.save(built),
  cloud: GoLiveDeps["cloud"] = NO_CLOUD,
) {
  const practice = await openBox();
  // Both looks must pass a box as setup leaves it.
  expect(await readNodeModeRow(practice.node, nodeId)).toBeNull();
  expect((await readNodeMembership(practice.venue))!.body.nodes).toHaveLength(1);
  if (cut !== undefined) await sell(practice.venue, "preproduction");
  const host = diskHost(...slots);
  const left = { slots: host.slots };
  const at = (moment: typeof cut) => {
    if (moment !== cut) return;
    cpSync(stateDir, join(root, "left"), { recursive: true });
    left.slots = [...host.slots];
    throw new Error("cut");
  };
  const nothing = async () => {};
  const keep = createGoLiveKeep({ stateDir, venueDir: join(stateDir, "venue") }, () => {});
  const deps: GoLiveDeps = {
    ...{ practice, practiceNodeId: nodeId, environment: {}, build: "test", log: () => {} },
    baseEnv: env,
    ...{ ring: loadKeyRing(await boxEnv()), config: await config(), turns: createTurns() },
    ...{ nameWait: createNameWait(clock.monotonic), testClock: clock },
    ...{ release: { bundled: true, version: "1.2.3" }, now: () => new Date(clock.wall()) },
    shutdown: createAdminShutdown({ check: nothing, save: nothing, clear: nothing }),
    leftovers: async () => ({ bytes: 0 }),
    cloud,
    ...{ timeServiceSynchronised: async () => true, writeDiskMasterKey: host.writeDiskMasterKey },
    writeDiskMasterSlot: async (slot) => {
      await host.writeDiskMasterSlot(slot);
      if (!slot.retire) at("after the disk slot");
    },
    wait: async (ms) => (clock.advance(ms), at("during the wait")),
  };
  const before = await readDetails(deps);
  const run = createGoLive(deps).run(
    { before, letters: "", personId, sessionId: randomUUID() },
    { ...keep, save: async (built) => (at("after the check"), save(keep, built, practice)) },
  );
  const live = await run
    .catch((error: Error) => expect(error.message).toBe("cut"))
    .finally(() => practice.close());
  if (cut !== undefined) {
    await rm(stateDir, { recursive: true });
    await rename(join(root, "left"), stateDir);
  }
  return { ...left, live };
}
