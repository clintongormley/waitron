import { createHash, randomUUID } from "node:crypto";
import { cpSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { nodes, openVenueDatabase, persons, readNodeMembership } from "@waitron/db";
import { readNodeModeRow } from "@waitron/node-db";
import { createNameWait } from "@waitron/provisioning";
import { request as venue } from "../test/first-fiscal.js";
import { createAdminShutdown } from "./admin-shutdown.js";
import { createTurns } from "./backup-turns.js";
import { startServer } from "./boot.js";
import { loadBoxEnv } from "./box-env.js";
import { loadConfig } from "./config.js";
import { currentDiskKeyId, writeDiskRoot } from "./disk-root.js";
import { createGoLiveKeep } from "./go-live-keep.js";
import { resumeGoLiveSwap } from "./go-live-swap-start.js";
import { createGoLive } from "./go-live.js";
import { copyMigrationsRoot, httpsVia } from "./testing/boot-harness.js";
import { freePorts } from "./testing/free-ports.js";
import { CERTIFICATE } from "./testing/go-live-agency.js";
import { diskHost, sell } from "./testing/go-live.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { useTestProducer } from "./testing/test-producer.js";
import { checkUpgradeSale } from "./upgrade-sale.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

useTestProducer();
const LONG = { timeout: 120_000 };
const timeService = createServer((socket) => {
  const answer = JSON.stringify({ ok: true, ...clockServiceAnswer(true) });
  socket.on("data", () => socket.end(`${answer}\n`));
});
let [root, stateDir, socketPath, nodeId, personId, slot] = ["", "", "", "", "", ""];
let env: Record<string, string>;
const open = () => openVenueDatabase(join(stateDir, "venue"));
const boxEnv = () => loadBoxEnv(env, stateDir);
const config = async () => loadConfig(await boxEnv(), join(root, "migrations"), stateDir);
/** Starts the real server on the folder as it is, and stops it once it has answered. */
async function started(path = "/health", asked: RequestInit = {}): Promise<number> {
  const server = await startServer(await boxEnv(), env, { boxHost: synchronisedBoxHost() });
  const { via, close } = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
  try {
    const url = `https://127.0.0.1:${env.WAITRON_HTTP_PORT}${path}`;
    return (await fetch(url, { ...via, ...asked })).status;
  } finally {
    await close();
    await server.close();
  }
}

beforeAll(async () => {
  vi.spyOn(process, "kill").mockReturnValue(true);
  root = await mkdtemp(join(tmpdir(), "go-live-cuts-"));
  [stateDir, socketPath] = [join(root, "state"), join(root, "host.sock")];
  await copyMigrationsRoot(join(root, "migrations"));
  await mkdir(stateDir);
  await new Promise<void>((done) => timeService.listen(socketPath, done));
  env = {
    ...{ WAITRON_STATE_DIR: stateDir, WAITRON_VENUE_DIR: join(stateDir, "venue") },
    ...{ WAITRON_MIGRATIONS_DIR: join(root, "migrations"), WAITRON_HTTP_LANDING_PORT: "0" },
    ...{ WAITRON_HTTP_HOST: "127.0.0.1", WAITRON_HTTP_PORT: String((await freePorts(1))[0]) },
  };
  const email = {
    ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
    ...{ user: "", password: "", from: "owner@example.test" },
  };
  const body = JSON.stringify({ mode: "prepare", venue, email });
  const post = { method: "POST", headers: { "Content-Type": "application/json" }, body };
  expect(await started("/setup-api/provision", post)).toBe(200);
  const practice = await open();
  nodeId = (await practice.venue.select().from(nodes))[0]!.id;
  personId = (await practice.venue.select().from(persons))[0]!.id;
  const keyId = (await currentDiskKeyId(practice.venue))!;
  slot = `${nodeId}/${keyId}`;
  await practice.close();
  // Setup writes it only where the disk is encrypted.
  await writeDiskRoot(stateDir, keyId, Buffer.alloc(32, 7));
  await started();
  await rename(stateDir, join(root, "practice"));
}, LONG.timeout);
afterAll(async () => {
  vi.restoreAllMocks();
  await new Promise((done) => timeService.close(done));
  await rm(root, { recursive: true, force: true });
});

const KEPT = ["backup.env", "disk-root", "flows", "module-records", "trading.env"];
/** The path and hash of each file of practice that Go live leaves alone. */
async function keptFiles() {
  const names = (await readdir(stateDir, { recursive: true })).sort();
  const kept = names.filter((name) => KEPT.includes(name.split("/")[0]!));
  const hashes = kept.map(async (name) => {
    const bytes = await readFile(join(stateDir, name)).catch(() => "folder");
    return [name, createHash("sha256").update(bytes).digest("hex")];
  });
  return Object.fromEntries(await Promise.all(hashes)) as Record<string, string>;
}

const CUTS = ["during the wait", "after the disk slot", "after the check"] as const;
/** Runs Go live, to the end or until the power goes: then the folder and the disk's slots are left
 * as they were at that instant. A failure instead would have the run tidy up. */
async function goLive(slots: string[], cut?: (typeof CUTS)[number]) {
  const practice = await open();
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
  const clock = createHourTestClock(Math.floor(Date.now() / 60_000) * 60_000);
  const nothing = async () => {};
  const keep = createGoLiveKeep({ stateDir, venueDir: join(stateDir, "venue") }, () => {});
  const run = createGoLive({
    ...{ practice, practiceNodeId: nodeId, environment: {}, build: "test", log: () => {} },
    ...{ ring: loadKeyRing(await boxEnv()), config: await config(), turns: createTurns() },
    ...{ nameWait: createNameWait(clock.monotonic), testClock: clock },
    ...{ release: { bundled: true, version: "1.2.3" }, now: () => new Date(clock.wall()) },
    shutdown: createAdminShutdown({ check: nothing, save: nothing, clear: nothing }),
    cloud: { status: async () => ({ state: "not_connected" }) as never },
    ...{ timeServiceSynchronised: async () => true, writeDiskMasterSlot: host.writeDiskMasterSlot },
    writeDiskMasterKey: (...asked) =>
      host.writeDiskMasterKey(...asked).then(() => at("after the disk slot")),
    wait: async (ms) => (clock.advance(ms), at("during the wait")),
  }).run(
    { personId, sessionId: randomUUID(), venue, aeatCert: CERTIFICATE },
    { ...keep, save: async (built) => (at("after the check"), keep.save(built)) },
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

it.each(CUTS)("power cut %s: practice sells on, and Go live then works", LONG, async (cut) => {
  await rm(stateDir, { recursive: true, force: true });
  cpSync(join(root, "practice"), stateDir, { recursive: true });
  const before = await keptFiles();
  // Only live makes `module-records`.
  for (const name of KEPT) expect(name in before, name).toBe(name !== "module-records");
  const { slots } = await goLive([slot], cut);
  expect(slots).toHaveLength(cut === "during the wait" ? 1 : 2);
  expect(await readdir(join(stateDir, "scratch"))).toEqual(["go-live"]);

  expect(await started()).toBe(200);
  expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
  expect(await keptFiles()).toEqual(before);
  const practice = await config();
  expect(practice).toMatchObject({ onboardingIntent: "prepare", node: { nodeId } });
  const sale = await checkUpgradeSale(practice, await boxEnv(), { socketPath });
  // After the one recorded before the cut.
  expect(sale.fiscalRecords).toBe(2);

  const again = await goLive(slots);
  expect(again.slots).toEqual([slot, expect.stringContaining(again.live!.nodeId)]);
  const deps = { stateDir, venueDir: join(stateDir, "venue"), log: () => {} };
  // It moves live in and checks each of its files, `trading.env` among them.
  const swap = await resumeGoLiveSwap(deps as unknown as EntryDeps);
  expect(swap).toMatchObject({ to: "live", liveNodeId: again.live!.nodeId });
});
