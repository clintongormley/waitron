import { mkdtemp, rm, stat } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { deletePairLinkTx, loadKeyRing, writePairLinkTx } from "@waitron/credentials";
import { withNodeTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { NODE_MIGRATIONS } from "@waitron/node-db";
import { createTurnMemory } from "./pair-turn.js";
import { listenForSpareUpgrade } from "./upgrade-spare.js";

const nodeId = "12345678-1000-4000-8000-000000000001";
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const suite = useVenueDb({ migrations: [NODE_MIGRATIONS] });

const link = (role: "serves" | "streams") =>
  withNodeTransaction(suite.node, async (tx) => {
    await deletePairLinkTx(tx, nodeId);
    await writePairLinkTx(tx, ring, nodeId, {
      role,
      state: role === "serves" ? "copied" : "streaming",
      peerNodeId: "12345678-1000-4000-8000-000000000002",
      peerPublicKey: "key",
      storeUrl: "https://main.waitron.local:7443",
      venueId: "venue-1",
      accessKeyId: "access",
      secretAccessKey: "secret",
    });
  });

async function listen() {
  const dir = await mkdtemp(join(tmpdir(), "us-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "s");
  const turn = createTurnMemory(10_000);
  const box = { mirror: true, silent: false, closing: false };
  const close = await listenForSpareUpgrade(path, {
    node: suite.node,
    nodeId,
    isMirror: () => box.mirror,
    turn: turn.current,
    mainSilent: () => box.silent,
    mainCloses: () => box.closing,
  });
  onTestFinished(close);
  const ask = async () => {
    let answer = "";
    for await (const chunk of createConnection(path)) answer += String(chunk);
    return answer;
  };
  return { path, turn, box, ask };
}

it("tells the installer that this box is no spare, has nothing to install, or may install a version", async () => {
  const { path, turn, box, ask } = await listen();
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  turn.set({ kind: "waitron", version: "1.2.3" });
  expect(await ask()).toBe('{"spare":false}\n');
  await link("streams");
  expect(await ask()).toBe('{"spare":false}\n');
  await link("serves");
  expect(await ask()).toBe('{"spare":true,"version":"1.2.3"}\n');
  turn.set(null);
  expect(await ask()).toBe('{"spare":true,"version":null}\n');
  box.silent = true;
  expect(await ask()).toBe('{"spare":true,"version":null,"silent":true}\n');
  box.closing = true;
  expect(await ask()).toBe('{"spare":true,"version":null,"silent":true,"closing":true}\n');
  turn.set({ kind: "waitron", version: "1.2.3" });
  box.mirror = false;
  expect(await ask()).toBe('{"spare":false}\n');
});

it("has nothing to install once the main box's word has grown old", async () => {
  await link("serves");
  const { turn, ask } = await listen();
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  onTestFinished(() => clock.mockRestore());
  turn.set({ kind: "waitron", version: "1.2.3" });
  now = 10_000;
  expect(await ask()).toBe('{"spare":true,"version":"1.2.3"}\n');
  now = 10_001;
  expect(await ask()).toBe('{"spare":true,"version":null}\n');
});

it("gives no answer when it cannot read its own link", async () => {
  await link("serves");
  const { ask } = await listen();
  const select = vi.spyOn(suite.node, "select").mockImplementation(() => {
    throw new Error("unreadable");
  });
  onTestFinished(() => select.mockRestore());
  expect(await ask()).toBe("");
});
