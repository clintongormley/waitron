import { readFileSync } from "node:fs";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { signEnvelope, verifyEnvelope } from "@waitron/handover";
import { generateNodeKeyPair } from "@waitron/membership";
import { askPeerStatus } from "./boot-peer-check.js";
import type { UpgradeStatus } from "./box-host-client.js";
import { readableTurn } from "./pair-turn.js";
import { createUpgradeAnswer, readablePeerUpgrade } from "./peer-status-upgrade.js";
import { readableFollow } from "./spare-follow.js";

/** Signed by the code before `upgrade` and `turn`: each box's question and the other's answer. */
const saved = JSON.parse(
  readFileSync(new URL("../test/peer-status-before-upgrade-vector.json", import.meta.url), "utf8"),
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

  it("carries its system's date only from a reading of its host that still counts", async () => {
    const time = pinnedClock();
    const host = { upgradeStatus: async () => ({ ...nothing, system: "2026-12-28" }) };
    const read = createUpgradeAnswer(host, "1.2.3");
    expect(read()).not.toHaveProperty("system");
    await settled();
    expect(read().system).toBe("2026-12-28");
    time.now = 30_001;
    expect(read()).not.toHaveProperty("system");
  });

  it("is not finished while it restarts into its own system", async () => {
    let restarting = false;
    const host = { upgradeStatus: async () => nothing };
    const read = createUpgradeAnswer(host, "1.2.3", () => restarting);
    read();
    await settled();
    expect(read().finished).toBe(true);
    restarting = true;
    expect(read().finished).toBe(false);
  });

  it("is not finished on a build that is no release", async () => {
    const read = createUpgradeAnswer({ upgradeStatus: async () => nothing }, null);
    read();
    await settled();
    expect(read().finished).toBe(false);
  });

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
    { ...upgrade, version: null, finished: false },
    { ...upgrade, version: null, finished: false },
  ],
  [
    { ...upgrade, result: { ...result, status: "paused" } },
    { ...upgrade, result: null },
  ],
  [
    { ...upgrade, system: "2026-12-28" },
    { ...upgrade, system: "2026-12-28" },
  ],
  [{ ...upgrade, system: "yesterday" }, upgrade],
  [{ ...upgrade, system: null }, upgrade],
  [undefined, null],
  [{ ...upgrade, version: 1 }, null],
  [{ ...upgrade, version: "main" }, null],
])("a main box reads %j as %j", (value, read) => {
  expect(readablePeerUpgrade(value)).toEqual(read);
});

it.each(["main", "spare"] as const)(
  "asks an older %s box only what its older partner asked it, and reads its answer with the new facts unknown",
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
    const asker = other === "main" ? "spare" : "main";
    const question = JSON.parse(saved[`${asker}Question`]);
    expect(verifyEnvelope(question, "query", () => saved[asker].publicKey).valid).toBe(true);
    expect(Object.keys(JSON.parse(asked).body)).toEqual(Object.keys(question.body));
    expect(answer).not.toBeNull();
    expect(readablePeerUpgrade(answer!.upgrade)).toBeNull();
    expect(readableTurn(answer!.turn)).toBeNull();
    expect(readableFollow(answer!.follow)).toBe(other === "spare");
  },
);
