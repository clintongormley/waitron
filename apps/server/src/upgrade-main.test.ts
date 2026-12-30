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
import type { SpareUpgradeAnswer } from "./spare-follow.js";
import { listenForMainUpgrade } from "./upgrade-main.js";

const nodeId = "12345678-1000-4000-8000-000000000001";
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const suite = useVenueDb({ migrations: [NODE_MIGRATIONS] });

const link = (role: "serves" | "streams", state: "pending" | "copied" | "streaming") =>
  withNodeTransaction(suite.node, async (tx) => {
    await deletePairLinkTx(tx, nodeId);
    await writePairLinkTx(tx, ring, nodeId, {
      role,
      state,
      peerNodeId: "12345678-1000-4000-8000-000000000002",
      peerPublicKey: "key",
      storeUrl: "https://spare.waitron.local:7443",
      venueId: "venue-1",
      accessKeyId: "access",
      secretAccessKey: "secret",
    });
  });

const upgraded = {
  upgrade: { version: "1.2.3", finished: true, result: null },
  following: true,
};

async function listen(answer: SpareUpgradeAnswer | null = upgraded) {
  const dir = await mkdtemp(join(tmpdir(), "um-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "s");
  const turn = createTurnMemory();
  const box = { main: true };
  const askSpare = vi.fn(async () => answer);
  const close = await listenForMainUpgrade(path, {
    node: suite.node,
    nodeId,
    isMain: () => box.main,
    turn,
    askSpare,
  });
  onTestFinished(close);
  const say = async (line: string) => {
    const client = createConnection(path);
    client.write(line);
    let answer = "";
    for await (const chunk of client) answer += String(chunk);
    return answer;
  };
  return { path, turn, box, askSpare, say };
}

it("names a version to the spare only when the installer says one, and keeps it", async () => {
  await link("streams", "streaming");
  const { path, turn, say } = await listen();
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(await say("look\n")).toBe('{"main":true,"named":null,"ready":false}\n');
  expect(turn.current()).toBeNull();
  expect(await say("name 1.2.3\n")).toBe('{"main":true,"named":"1.2.3","ready":true}\n');
  expect(turn.current()).toEqual({ kind: "waitron", version: "1.2.3" });
  expect(await say("look\n")).toBe('{"main":true,"named":"1.2.3","ready":true}\n');
});

it.each(["name main\n", "name \n", "name 1.2.3 1.2.4\n", "hello\n", "look"])(
  "answers nothing to %j and names nothing",
  async (line) => {
    await link("streams", "streaming");
    const { turn, say } = await listen();
    expect(await say(line)).toBe("");
    expect(turn.current()).toBeNull();
  },
);

it.each<[string, SpareUpgradeAnswer | null]>([
  ["is silent", null],
  ["does not say", { ...upgraded, upgrade: null }],
  [
    "is not finished, or its host was not read",
    { ...upgraded, upgrade: { ...upgraded.upgrade, finished: false } },
  ],
  [
    "went back to the old version",
    {
      ...upgraded,
      upgrade: {
        version: "1.2.2",
        finished: true,
        result: {
          attemptId: "a",
          finishedAt: "2026-12-30T02:00:00.000Z",
          fromVersion: "1.2.2",
          toVersion: "1.2.3",
          status: "rolled-back",
        },
      },
    },
  ],
  ["runs a newer version", { ...upgraded, upgrade: { ...upgraded.upgrade, version: "1.2.4" } }],
  ["does not follow this box's sales yet", { ...upgraded, following: false }],
])("is not ready while the spare %s", async (_, answer) => {
  await link("streams", "streaming");
  const { say } = await listen(answer);
  expect(await say("name 1.2.3\n")).toBe('{"main":true,"named":"1.2.3","ready":false}\n');
});

it("asks the spare anew at each question", async () => {
  await link("streams", "streaming");
  const { askSpare, say } = await listen();
  await say("name 1.2.3\n");
  askSpare.mockResolvedValue(null);
  expect(await say("look\n")).toBe('{"main":true,"named":"1.2.3","ready":false}\n');
});

it("names nothing on a box that is not the main box of a finished pair", async () => {
  const { box, turn, askSpare, say } = await listen();
  const refused = async () => {
    expect(await say("name 1.2.3\n")).toBe('{"main":false}\n');
    expect(turn.current()).toBeNull();
    expect(askSpare).not.toHaveBeenCalled();
  };
  await refused();
  await link("serves", "copied");
  await refused();
  await link("streams", "pending");
  await refused();
  await link("streams", "streaming");
  box.main = false;
  await refused();
});
