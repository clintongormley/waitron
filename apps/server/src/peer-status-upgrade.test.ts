import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  loadKeyRing,
  sealNodeSigningKeyTx,
  setPairLinkStateTx,
  writePairLinkTx,
} from "@waitron/credentials";
import { CORE_MIGRATIONS, withNodeTransaction, writeNodeMembership } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { signEnvelope, verifyEnvelope } from "@waitron/handover";
import { endorseKey, generateNodeKeyPair, signDocumentBody } from "@waitron/membership";
import { NODE_MIGRATIONS, pinPrimaryKeyTx } from "@waitron/node-db";
import { askPeerStatus } from "./boot-peer-check.js";
import type { UpgradeStatus } from "./box-host-client.js";
import { signAsThisBox } from "./handover-signing.js";
import { readableTurn, type PairTurn } from "./pair-turn.js";
import { mountPeerStatusApi, type PeerStatusApiDeps } from "./peer-status-api.js";
import { createUpgradeAnswer, readablePeerUpgrade } from "./peer-status-upgrade.js";
import { readableFollow } from "./spare-follow.js";

/** Signed by the code at d56e79ac37: each box's question, and the other box's answer to it. */
const saved = JSON.parse(
  readFileSync(new URL("./peer-status-previous-version.json", import.meta.url), "utf8"),
) as Record<"nonce" | `${"main" | "spare"}${"Question" | "Answer"}`, string> &
  Record<"main" | "spare", { nodeId: string; publicKey: string }>;

const nothing: UpgradeStatus = { result: null, waiting: null };
const result = {
  attemptId: "attempt-1",
  finishedAt: "2026-12-30T03:10:00.000Z",
  fromVersion: "1.2.2",
  toVersion: "1.2.3",
  status: "upgraded" as const,
};
const turn: PairTurn = {
  kind: "waitron",
  version: "1.2.3",
  trialPassed: true,
  spareStep: "waiting",
};

function pinnedClock() {
  const time = { now: 0 };
  const clock = vi.spyOn(performance, "now").mockImplementation(() => time.now);
  onTestFinished(() => clock.mockRestore());
  return time;
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("what a spare says of its own upgrade", () => {
  it("is finished only once its host was read, with no open attempt", async () => {
    const time = pinnedClock();
    let status: UpgradeStatus = { ...nothing, installing: true };
    const read = createUpgradeAnswer({ upgradeStatus: async () => status }, "1.2.3");
    const unread = { version: "1.2.3", finished: false, result: null };
    expect(read()).toEqual(unread);
    await settled();
    expect(read()).toEqual(unread);
    status = { ...nothing, result };
    time.now = 10_000;
    read();
    await settled();
    expect(read()).toEqual({ version: "1.2.3", finished: true, result });
  });

  it("is not finished when the host failed, has no way to say, or the build is no release", async () => {
    const time = pinnedClock();
    let status: () => Promise<UpgradeStatus> = async () => nothing;
    const read = createUpgradeAnswer({ upgradeStatus: () => status() }, "1.2.3");
    const later = async () => {
      time.now += 10_000;
      read();
      await settled();
      return read().finished;
    };
    expect(await later()).toBe(true);
    status = async () => ({ ...nothing, unread: true });
    expect(await later()).toBe(false);
    status = async () => nothing;
    expect(await later()).toBe(true);
    status = () => Promise.reject(new Error("no socket"));
    expect(await later()).toBe(false);
    for (const other of [
      createUpgradeAnswer({}, "1.2.3"),
      createUpgradeAnswer({ upgradeStatus: async () => nothing }, null),
    ]) {
      other();
      await settled();
      expect(other().finished).toBe(false);
    }
  });

  it("reads the host at most every 10 seconds, and drops a reading older than 30", async () => {
    const time = pinnedClock();
    const host = vi.fn(async (): Promise<UpgradeStatus> => nothing);
    const read = createUpgradeAnswer({ upgradeStatus: host }, "1.2.3");
    read();
    await settled();
    time.now = 9_999;
    expect(read().finished).toBe(true);
    expect(host).toHaveBeenCalledTimes(1);
    host.mockReturnValue(new Promise(() => {}));
    time.now = 30_000;
    expect(read().finished).toBe(true);
    time.now = 30_001;
    expect(read().finished).toBe(false);
    time.now = 60_000;
    expect(read().finished).toBe(false);
    expect(host).toHaveBeenCalledTimes(2);
  });
});

describe("what a main box reads of it", () => {
  const upgrade = { version: "1.2.3", finished: true, result };
  it.each([
    [{ ...upgrade, later: "fact" }, upgrade],
    [
      { ...upgrade, version: null, finished: false, result: null },
      { version: null, finished: false, result: null },
    ],
    [
      { ...upgrade, result: { ...result, status: "paused" } },
      { ...upgrade, result: null },
    ],
  ])("reads %j", (value, read) => {
    expect(readablePeerUpgrade(value)).toEqual(read);
  });

  it.each([
    undefined,
    null,
    [upgrade],
    { ...upgrade, version: "main" },
    { ...upgrade, version: undefined },
    { ...upgrade, version: `1.2.${"3".repeat(60)}` },
    { ...upgrade, finished: 1 },
  ])("reads nothing from %j", (value) => {
    expect(readablePeerUpgrade(value)).toBeNull();
  });
});

describe("the status answer", () => {
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });

  /** This version as `role`, paired with the saved box of the other role. */
  async function paired(role: "main" | "spare", facts: Partial<PeerStatusApiDeps> = {}) {
    const own = { nodeId: saved[role].nodeId, ...generateNodeKeyPair() };
    const peer = saved[role === "main" ? "spare" : "main"];
    const stranger = { nodeId: "00000000-0000-4000-8000-0000000000cc", ...generateNodeKeyPair() };
    await withNodeTransaction(suite.node, async (tx) => {
      await sealNodeSigningKeyTx(tx, ring, own.nodeId, own.privateKey);
      await writePairLinkTx(tx, ring, own.nodeId, {
        role: role === "main" ? "streams" : "serves",
        state: role === "main" ? "streaming" : "copied",
        peerNodeId: peer.nodeId,
        peerPublicKey: peer.publicKey,
        storeUrl: "https://spare:7443",
        venueId: "venue-1",
        accessKeyId: "access",
        secretAccessKey: "secret",
      });
      if (role === "spare")
        await pinPrimaryKeyTx(tx, own.nodeId, {
          primaryNodeId: peer.nodeId,
          publicKey: peer.publicKey,
        });
    });
    const body = {
      term: 1,
      nodes: [own, peer, stranger].map(({ nodeId }) => ({
        nodeId,
        contactUrl: `https://${nodeId}`,
        standing:
          nodeId === saved.main.nodeId
            ? ("serving-primary" as const)
            : ("serving-secondary" as const),
      })),
    };
    await writeNodeMembership(suite.db, {
      body,
      signerNodeId: own.nodeId,
      signature: signDocumentBody(body, own.privateKey),
      endorsements: [peer, stranger].map((box) =>
        endorseKey(box.nodeId, box.publicKey, own.nodeId, own.privateKey),
      ),
    });
    const deps = { db: suite.db, node: suite.node, ring, nodeId: own.nodeId };
    const app = new Hono();
    mountPeerStatusApi(app, { ...deps, ...facts }, () => {});
    const ask = async (question: string) => {
      const response = await app.request("/api/node/peer-status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: question,
      });
      expect(response.status).toBe(200);
      const verdict = verifyEnvelope<Record<string, unknown>>(
        await response.json(),
        "status",
        () => own.publicKey,
      );
      if (!verdict.valid) throw new Error("the answer does not verify");
      return verdict.body;
    };
    return { deps, ask, stranger };
  }

  it("answers the previous version's main box at once, though this spare's host never does", async () => {
    const read = createUpgradeAnswer({ upgradeStatus: () => new Promise(() => {}) }, "1.2.3");
    const { ask } = await paired("spare", { readUpgrade: read });
    const answer = await ask(saved.mainQuestion);
    expect(answer.nonce).toBe(saved.nonce);
    expect(answer.upgrade).toEqual({ version: "1.2.3", finished: false, result: null });
    expect(answer).not.toHaveProperty("turn");
  });

  it("tells the turn to this pair's spare, and to no other box", async () => {
    let current: PairTurn | null = turn;
    const { ask, stranger } = await paired("main", { readTurn: () => current });
    const answer = await ask(saved.spareQuestion);
    expect(answer.nonce).toBe(saved.nonce);
    expect(answer.turn).toEqual(turn);
    expect(answer).not.toHaveProperty("upgrade");
    const { body } = JSON.parse(saved.spareQuestion) as { body: { nonce: string; atMs: number } };
    expect(await ask(JSON.stringify(signEnvelope("query", body, stranger)))).not.toHaveProperty(
      "turn",
    );
    current = null;
    expect(await ask(saved.spareQuestion)).not.toHaveProperty("turn");
  });

  it("tells no turn before the spare is sent its copy, nor from a spare", async () => {
    const main = await paired("main", { readTurn: () => turn });
    await withNodeTransaction(suite.node, (tx) =>
      setPairLinkStateTx(tx, main.deps.nodeId, "pending"),
    );
    expect(await main.ask(saved.spareQuestion)).not.toHaveProperty("turn");
    const spare = await paired("spare", { readTurn: () => turn });
    expect(await spare.ask(saved.mainQuestion)).not.toHaveProperty("turn");
  });

  it.each(["main", "spare"] as const)(
    "asks the previous version's %s box today's question, and reads its answer with the new facts unknown",
    async (other) => {
      const { deps } = await paired(other === "main" ? "spare" : "main");
      let asked = "";
      const answer = await askPeerStatus({
        sign: (body) => signAsThisBox(deps, "query", body),
        publicKeyOf: () => saved[other].publicKey,
        nonce: () => saved.nonce,
        fetch: async (_url, init) => {
          asked = String(init!.body);
          return new Response(saved[`${other}Answer`]);
        },
      })({ nodeId: saved[other].nodeId, url: "https://peer", standing: "serving-secondary" });
      const question = JSON.parse(
        saved[other === "main" ? "spareQuestion" : "mainQuestion"],
      ) as object;
      expect(Object.keys(JSON.parse(asked).body)).toEqual(
        Object.keys((question as { body: object }).body),
      );
      expect(answer).not.toBeNull();
      expect(readablePeerUpgrade(answer!.upgrade)).toBeNull();
      expect(readableTurn(answer!.turn)).toBeNull();
      expect(readableFollow(answer!.follow)).toBe(other === "spare");
    },
  );
});
