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
import type { PairTurn } from "./pair-turn.js";
import { createSpareSystem } from "./spare-system.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const NODE = "11111111-1111-4111-8111-111111111111";
const TESTED = "2026-12-25";
const TURN: PairTurn = { kind: "waitron", version: "1.2.3" };
const MINUTE = 60_000;
const idle = { state: "idle", step: null, target: null, reason: null, at: null } as const;
const ready = { ...idle, state: "ready", target: TESTED, at: "2026-12-29T01:50:00.000Z" } as const;
const failedAt = (at: string) => ({ ...ready, state: "failed", reason: "fetch", at }) as const;
type SystemHost = Required<Pick<BoxHostRequests, "systemRead" | "systemPrepare" | "systemRestart">>;

beforeEach(async () => {
  await seedVenueSettings(suite.db, {});
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid" });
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
  const log = vi.fn();
  const system = createSpareSystem({
    db: suite.db,
    node: suite.node,
    nodeId: NODE,
    stateDir,
    host,
    isMirror: () => box.mirror,
    turn: () => box.turn,
    synchronised: async () => box.synchronised,
    now: () => new Date(box.now),
    log,
    tested: TESTED,
  });
  return {
    box,
    host,
    log,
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
    [
      "in an unknown time zone",
      () => seedBusinessDay(suite.db, { timeZone: "Europe/Nowhere" }),
      [],
    ],
    ["on the tested system", ({ box }) => (box.system = { ...box.system, date: TESTED }), []],
    [
      "with a copy prepared for another day",
      ({ box }) => (box.system = { ...box.system, ...ready, target: "2026-12-01" }),
      ["prepare"],
    ],
    [
      "while it still prepares",
      ({ box }) => (box.system = { ...box.system, ...ready, state: "preparing", step: "copy" }),
      [],
    ],
    [
      "after a preparation that failed the night before",
      ({ box }) => (box.system = { ...box.system, ...failedAt("2026-12-28T03:30:00.000Z") }),
      ["prepare"],
    ],
    [
      "after a preparation that failed this night",
      ({ box }) => (box.system = { ...box.system, ...failedAt("2026-12-29T02:00:00.000Z") }),
      [],
    ],
    [
      "after an update that went back",
      ({ box }) =>
        (box.system = {
          ...box.system,
          ...failedAt("2026-12-28T03:30:00.000Z"),
          wentBack: true,
        }),
      [],
    ],
    [
      "when its host does not answer",
      ({ host }) => host.systemRead.mockResolvedValue({ available: false, reason: "timeout" }),
      [],
    ],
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
  ])("does not restart when it %s while its host answers", async (_name, change) => {
    const started = await spare();
    started.host.systemRead.mockImplementation(async () => {
      await change(started);
      return { available: true, ...started.box.system };
    });
    expect(await started.answered()).toEqual([]);
    expect(started.system.restarting()).toBe(false);
  });

  it.each([
    ["accepts", { available: true }, true],
    ["refuses", { available: false, reason: "refused", refusal: "not_running" }, false],
    ["fails", { available: false, reason: "refused", refusal: "host_failed" }, true],
    ["does not answer", { available: false, reason: "timeout" }, true],
  ] as const)(
    "is restarting from before the request, and when the host %s it: %s",
    async (_name, answer, after) => {
      const { box, host, system, answered } = await spare();
      host.systemRestart.mockImplementation(async () => {
        expect(system.restarting()).toBe(true);
        return answer;
      });
      expect(system.restarting()).toBe(false);
      expect(await answered()).toEqual(["restart"]);
      box.minute = 14.9;
      await answered();
      expect(system.restarting()).toBe(after);
      box.minute = 15;
      await answered();
      expect(system.restarting()).toBe(false);
    },
  );
});
