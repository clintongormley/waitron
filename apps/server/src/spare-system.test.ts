import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { withNodeTransaction } from "@waitron/db";
import { seedBusinessDay, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { nodeHandoverOperations } from "@waitron/node-db";
import type { BoxHostRequests, SystemReading } from "./box-host-client.js";
import type { MainAskResult } from "./main-silence-watch.js";
import type { PairTurn } from "./pair-turn.js";
import { createSpareSystem } from "./spare-system.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const NODE = "11111111-1111-4111-8111-111111111111";
const TESTED = "2026-12-25";
const TURN: PairTurn = { kind: "waitron", version: "1.2.3" };
const MINUTE = 60_000;
const idle = { state: "idle", step: null, target: null, reason: null, at: null } as const;
const ready = { ...idle, state: "ready", target: TESTED, at: "2026-12-29T01:50:00.000Z" } as const;
const failedAt = (at: string) =>
  ({ state: "failed", reason: "fetch", at: `2026-12-${at}:00.000Z` }) as const;
type SystemHost = Required<Pick<BoxHostRequests, "systemRead" | "systemPrepare" | "systemRestart">>;
const NO_ANSWER = { available: false, reason: "timeout" } as const;
const seedZone = (timeZone: string) => seedBusinessDay(suite.db, { timeZone });

beforeEach(async () => {
  await seedVenueSettings(suite.db, {});
  await seedZone("Europe/Madrid");
});

const openHandover = () =>
  withNodeTransaction(suite.node, (tx) =>
    tx.insert(nodeHandoverOperations).values({
      nodeId: NODE,
      operationId: "22222222-2222-4222-8222-222222222222",
      role: "destination",
      scenario: "controlled",
      sourceNodeId: "33333333-3333-4333-8333-333333333333",
      destinationNodeId: NODE,
      binding: {},
      fingerprint: "f".repeat(64),
      state: "prepared",
      waitingReason: null,
    }),
  );

/** A spare at 03:00 in Madrid, ten minutes after its start, whose prepared update can start. */
async function spare() {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-spare-system-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const steady = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => steady.mockRestore());
  const box = {
    now: "2026-12-29T02:00:00.000Z",
    minute: 10,
    mirror: true,
    turn: null as PairTurn | null,
    synchronised: true,
    system: { date: "2026-11-30", wentBack: false, ...ready } as SystemReading,
  };
  const host = {
    systemRead: vi.fn<SystemHost["systemRead"]>(async () => ({ available: true, ...box.system })),
    systemPrepare: vi.fn<SystemHost["systemPrepare"]>(async () => ({ available: true })),
    systemRestart: vi.fn<SystemHost["systemRestart"]>(async () => ({ available: true })),
  };
  const askMain = vi.fn(async (): Promise<MainAskResult> => "answered");
  const system = createSpareSystem({
    db: suite.db,
    node: suite.node,
    nodeId: NODE,
    stateDir,
    host,
    isMirror: () => box.mirror,
    turn: () => box.turn,
    askMain,
    synchronised: async () => box.synchronised,
    now: () => new Date(box.now),
    log: vi.fn(),
    tested: TESTED,
  });
  return {
    box,
    host,
    askMain,
    system,
    async stageCopy() {
      await mkdir(join(stateDir, "pair-copy"));
      const copy = JSON.stringify({ source: "followed-copy", sourceId: "a" });
      await writeFile(join(stateDir, "pair-copy", "ready.json"), copy);
    },
    async answered() {
      steady.mockReturnValue(box.minute * MINUTE);
      await system.answered();
      return [
        ...host.systemPrepare.mock.calls.map(() => "prepare"),
        ...host.systemRestart.mock.calls.map(() => "restart"),
      ];
    },
  };
}
type Spare = Awaited<ReturnType<typeof spare>>;
const system =
  (change: Partial<SystemReading>) =>
  ({ box }: Spare) =>
    (box.system = { ...box.system, ...change } as SystemReading);

describe("the spare's own system", () => {
  it("is prepared, and at the next look ten minutes later restarted into", async () => {
    const { box, host, answered } = await spare();
    box.system = { ...box.system, ...idle };
    expect(await answered()).toEqual(["prepare"]);
    box.system = { ...box.system, ...ready };
    box.minute = 19.9;
    expect(await answered()).toEqual(["prepare"]);
    expect(host.systemRead).toHaveBeenCalledTimes(1);
    box.minute = 20;
    expect(await answered()).toEqual(["prepare", "restart"]);
    for (const step of [host.systemPrepare, host.systemRestart])
      expect(step).toHaveBeenCalledWith({ date: TESTED }, { source: "server" });
  });

  it.each<[string, (spare: Spare) => unknown, string[]]>([
    ["at 03:00", () => {}, ["restart"]],
    ["at 04:59", ({ box }) => (box.now = "2026-12-29T03:59:59.000Z"), ["restart"]],
    ["at 02:59", ({ box }) => (box.now = "2026-12-29T01:59:59.000Z"), []],
    ["at 05:00", ({ box }) => (box.now = "2026-12-29T04:00:00.000Z"), []],
    ["in its first ten minutes", ({ box }) => (box.minute = 9.9), []],
    ["once it is the main box", ({ box }) => (box.mirror = false), []],
    ["with an open handover", openHandover, []],
    ["with a received copy that waits", ({ stageCopy }) => stageCopy(), []],
    ["while the main box names a version", ({ box }) => (box.turn = TURN), []],
    ["while its clock is not synchronised", ({ box }) => (box.synchronised = false), []],
    ["in an unknown time zone", () => seedZone("Europe/Nowhere"), []],
    ["on the tested system", system({ date: TESTED }), []],
    ["with a copy prepared for another day", system({ target: "2026-12-01" }), ["prepare"]],
    ["while it still prepares", system({ state: "preparing", step: "copy" }), []],
    ["after a preparation that failed the night before", system(failedAt("28T03:30")), ["prepare"]],
    ["after a preparation that failed this night", system(failedAt("29T02:00")), []],
    ["after an update that went back", system({ ...failedAt("28T03:30"), wentBack: true }), []],
    ["when its host is silent", ({ host }) => host.systemRead.mockResolvedValue(NO_ANSWER), []],
  ])("%s", async (_name, change, asked) => {
    const started = await spare();
    await change(started);
    expect(await started.answered()).toEqual(asked);
  });

  it.each<[string, (spare: Spare) => unknown]>([
    ["becomes the main box", ({ box }) => (box.mirror = false)],
    ["opens a handover", openHandover],
    ["receives a copy to place", ({ stageCopy }) => stageCopy()],
    ["hears a version named", ({ box }) => (box.turn = TURN)],
    ["passes 05:00", ({ box }) => (box.now = "2026-12-29T04:00:00.000Z")],
    ["finds its main box silent", ({ askMain }) => askMain.mockResolvedValue("unreachable")],
    ["cannot ask its main box", ({ askMain }) => askMain.mockRejectedValue(new Error("closed"))],
    [
      "hears a version named when it asks its main box",
      ({ box, askMain }) => askMain.mockImplementation(async () => ((box.turn = TURN), "answered")),
    ],
  ])("does not restart when it %s while its host answers", async (_name, change) => {
    const started = await spare();
    started.host.systemRead.mockImplementation(async () => {
      await change(started);
      return { available: true, ...started.box.system };
    });
    expect(await started.answered()).toEqual([]);
    expect(started.system.restarting()).toBe(false);
  });

  it("starts no second look while one runs, nor for ten minutes after it", async () => {
    const { box, host, system, answered } = await spare();
    host.systemRead.mockImplementationOnce(async () => {
      box.minute = 20;
      await answered();
      return { available: true, ...box.system };
    });
    host.systemRestart.mockResolvedValue({ available: false, reason: "refused", refusal: "busy" });
    host.systemRestart.mockResolvedValueOnce({ available: true });
    await answered();
    box.minute = 24;
    expect(await answered()).toEqual(["restart"]);
    expect(system.restarting()).toBe(true);
  });

  it.each([
    ["accepts", { available: true }, true],
    ["refuses", { available: false, reason: "refused", refusal: "not_running" }, false],
    ["fails", { available: false, reason: "refused", refusal: "host_failed" }, true],
    ["does not answer", NO_ANSWER, true],
  ] as const)(
    "is restarting from before it asks its main box, and when the host %s it: %s",
    async (_name, answer, after) => {
      const { box, host, askMain, system, answered } = await spare();
      const seen: boolean[] = [];
      askMain.mockImplementation(async () => (seen.push(system.restarting()), "answered"));
      host.systemRestart.mockImplementation(async () => (seen.push(system.restarting()), answer));
      expect(system.restarting()).toBe(false);
      expect(await answered()).toEqual(["restart"]);
      expect(seen).toEqual([true, true]);
      box.minute = 14.9;
      await answered();
      expect(system.restarting()).toBe(after);
      box.minute = 15;
      await answered();
      expect(system.restarting()).toBe(false);
    },
  );
});
