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
import {
  endorseKey,
  generateNodeKeyPair,
  signDocumentBody,
  type MembershipDocumentBody,
} from "@waitron/membership";
import { NODE_MIGRATIONS, pinPrimaryKeyTx } from "@waitron/node-db";
import { askPeerStatus } from "./boot-peer-check.js";
import type { UpgradeStatus } from "./box-host-client.js";
import { readableTurn, type PairTurn } from "./pair-turn.js";
import {
  mountPeerStatusApi,
  type PeerStatusApiDeps,
  type PeerStatusBody,
} from "./peer-status-api.js";
import { createUpgradeAnswer, readablePeerUpgrade } from "./peer-status-upgrade.js";
import { readableFollow } from "./spare-follow.js";

/** Signed by the code before `upgrade` and `turn`: each box's question and the other's answer. */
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
const upgrade = { version: "1.2.3", finished: true, result };
const turn: PairTurn = { kind: "waitron", version: "1.2.3" };

function pinnedClock() {
  const time = { now: 0 };
  const clock = vi.spyOn(performance, "now").mockImplementation(() => time.now);
  onTestFinished(() => clock.mockRestore());
  return time;
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("what a spare says of its own upgrade", () => {
  const unread = { version: "1.2.3", finished: false, result: null };

  it("is finished only while its host answers, with no open attempt", async () => {
    const time = pinnedClock();
    const host = vi.fn<() => Promise<UpgradeStatus>>();
    const read = createUpgradeAnswer({ upgradeStatus: host }, "1.2.3");
    const after = async (status: Promise<UpgradeStatus>) => {
      host.mockReturnValueOnce(status);
      time.now += 10_000;
      read();
      await settled();
      return read();
    };
    expect(await after(Promise.resolve({ ...nothing, installing: true }))).toEqual(unread);
    expect(await after(Promise.resolve({ ...nothing, result }))).toEqual(upgrade);
    expect(await after(Promise.resolve({ ...nothing, unread: true }))).toEqual(unread);
    expect(await after(Promise.resolve({ ...nothing, result }))).toEqual(upgrade);
    expect(await after(Promise.reject(new Error("no socket")))).toEqual(unread);
  });

  it.each([
    [{}, "1.2.3"],
    [{ upgradeStatus: async () => nothing }, null],
  ])(
    "is not finished on a host that cannot say, or a build that is no release",
    async (host, v) => {
      const read = createUpgradeAnswer(host, v);
      read();
      await settled();
      expect(read().finished).toBe(false);
    },
  );

  it("reads the host at most every 10 seconds, and drops a reading older than 30", async () => {
    const time = pinnedClock();
    const host = vi.fn(async (): Promise<UpgradeStatus> => nothing);
    const read = createUpgradeAnswer({ upgradeStatus: host }, "1.2.3");
    expect(read().finished).toBe(false);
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

it.each([
  [{ ...upgrade, later: "fact" }, upgrade],
  [
    { ...upgrade, version: null },
    { ...upgrade, version: null },
  ],
  [
    { ...upgrade, result: { ...result, status: "paused" } },
    { ...upgrade, result: null },
  ],
  [undefined, null],
  [{ ...upgrade, version: 1 }, null],
  [{ ...upgrade, version: "main" }, null],
  [{ ...upgrade, finished: 1 }, null],
])("a main box reads %j as %j", (value, read) => {
  expect(readablePeerUpgrade(value)).toEqual(read);
});

it.each(["main", "spare"] as const)(
  "asks the previous version's %s box what it asked, and reads its answer with the new facts unknown",
  async (other) => {
    const own = { nodeId: "own", ...generateNodeKeyPair() };
    let asked = "";
    const answer = await askPeerStatus({
      sign: async (body) => signEnvelope("query", body, own),
      publicKeyOf: () => saved[other].publicKey,
      nonce: () => saved.nonce,
      fetch: async (_url, init) => {
        asked = String(init!.body);
        return new Response(saved[`${other}Answer`]);
      },
    })({ nodeId: saved[other].nodeId, url: "https://peer", standing: "serving-secondary" });
    const factsIn = (question: string) => Object.keys(JSON.parse(question).body);
    expect(factsIn(asked)).toEqual(factsIn(saved.mainQuestion));
    expect(answer).not.toBeNull();
    expect(readablePeerUpgrade(answer!.upgrade)).toBeNull();
    expect(readableTurn(answer!.turn)).toBeNull();
    expect(readableFollow(answer!.follow)).toBe(other === "spare");
  },
);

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
    const body: MembershipDocumentBody = {
      term: 1,
      nodes: [own, peer, stranger].map(({ nodeId }) => ({
        nodeId,
        contactUrl: `https://${nodeId}`,
        standing: nodeId === saved.main.nodeId ? "serving-primary" : "serving-secondary",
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
    const app = new Hono();
    const deps = { db: suite.db, node: suite.node, ring, nodeId: own.nodeId };
    mountPeerStatusApi(app, { ...deps, ...facts }, () => {});
    const ask = async (question: string) => {
      const response = await app.request("/api/node/peer-status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: question,
      });
      expect(response.status).toBe(200);
      const verdict = verifyEnvelope(await response.json(), "status", () => own.publicKey);
      expect(verdict).toMatchObject({ valid: true, body: { nonce: saved.nonce } });
      return (verdict as { body: Partial<PeerStatusBody> }).body;
    };
    return { ask, stranger };
  }

  it("answers the previous version's main box at once, though this spare's host never does", async () => {
    const readUpgrade = createUpgradeAnswer(
      { upgradeStatus: () => new Promise(() => {}) },
      "1.2.3",
    );
    const { ask } = await paired("spare", { readUpgrade, readTurn: () => turn });
    const answer = await ask(saved.mainQuestion);
    expect(answer.upgrade).toEqual({ version: "1.2.3", finished: false, result: null });
    expect(answer).not.toHaveProperty("turn");
  });

  it("tells the turn only to this pair's spare, once it is sent its copy", async () => {
    const { ask, stranger } = await paired("main", { readTurn: () => turn });
    const answer = await ask(saved.spareQuestion);
    expect(answer.turn).toEqual(turn);
    expect(answer).not.toHaveProperty("upgrade");
    const { body } = JSON.parse(saved.spareQuestion);
    const asStranger = JSON.stringify(signEnvelope("query", body, stranger));
    expect(await ask(asStranger)).not.toHaveProperty("turn");
    await withNodeTransaction(suite.node, (tx) =>
      setPairLinkStateTx(tx, saved.main.nodeId, "pending"),
    );
    expect(await ask(saved.spareQuestion)).not.toHaveProperty("turn");
  });
});
