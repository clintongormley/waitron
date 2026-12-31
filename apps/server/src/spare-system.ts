import { type Database, type NodeDatabase, readVenueClock } from "@waitron/db";
import { readOpenHandoverOperation } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { TESTED_SYSTEM_DATE } from "../../../scripts/box/system/tested-date.mjs";
import type { BoxHostRequests } from "./box-host-client.js";
import { readStagedCopy } from "./handover-copy-selection.js";
import type { Logger } from "./logger.js";
import { localTimeOf } from "./menu-publication-time.js";
import type { MainAskResult } from "./main-silence-watch.js";
import type { PairTurn } from "./pair-turn.js";

const LOOK_MS = 10 * 60_000;
const RESTART_MS = 5 * 60_000;
const SERVER = { source: "server" } as const;

/** A spare's update of its own system: prepared, then restarted into, at night. */
export function createSpareSystem(deps: {
  db: Database;
  node: NodeDatabase;
  nodeId: string;
  stateDir: string;
  host: Pick<BoxHostRequests, "systemRead" | "systemPrepare" | "systemRestart">;
  isMirror: () => boolean;
  /** The Waitron version the main box names, or `null`. */
  turn: () => PairTurn | null;
  /** Asks the main box now; its answer also sets `turn`. */
  askMain: () => Promise<MainAskResult>;
  synchronised: () => Promise<boolean>;
  now: () => Date;
  log: Logger;
  tested?: string;
}) {
  const { db, host, log, tested = TESTED_SYSTEM_DATE } = deps;
  let nextLookAt = performance.now() + LOOK_MS;
  let restartAskedAt = -Infinity;

  // `turn` first: silence heard while the rest is read would clear what the main box just named.
  const mayClose = async () =>
    deps.turn() === null &&
    (await readStagedCopy(deps.stateDir)) === null &&
    (await readOpenHandoverOperation(deps.node, deps.nodeId)) === null &&
    deps.isMirror();

  const nextStep = async (timeZone: string) => {
    if (!(await mayClose()) || !(await deps.synchronised())) return null;
    const system = await host.systemRead?.(SERVER);
    if (!system?.available || system.date >= tested) return null;
    const dayOf = (at: Date) => localTimeOf(at, timeZone).date;
    switch (system.state) {
      case "preparing":
      case "restarting":
      case "checking":
        return null;
      case "failed":
        if (system.wentBack || dayOf(new Date(system.at)) === dayOf(deps.now())) return null;
    }
    return system.state === "ready" && system.target === tested ? "restart" : "prepare";
  };

  const look = async () => {
    const { timeZone } = await db.withWriteLock(() => readVenueClock(db));
    // From 03:00 until 05:00.
    const isNight = () => /^0[34]:/.test(localTimeOf(deps.now(), timeZone).time);
    const step = isNight() ? await nextStep(timeZone) : null;
    if (step === null) return;
    // Marked before the main box is asked: its night installer names the version before it asks this
    // spare, so whichever asks second sees that the other is about to close.
    if (step === "restart") restartAskedAt = performance.now();
    let may = false;
    try {
      may = (await deps.askMain()) === "answered" && (await mayClose()) && isNight();
    } finally {
      if (!may) restartAskedAt = -Infinity;
    }
    if (!may) return;
    const ask = step === "restart" ? host.systemRestart : host.systemPrepare;
    const answer = await ask?.({ date: tested }, SERVER);
    const refusal = answer?.available === false && "refusal" in answer ? answer.refusal : null;
    // After `host_failed` the restart may have begun all the same.
    if (refusal !== null && refusal !== "host_failed") restartAskedAt = -Infinity;
    log("info", "spare_system.asked", { step, accepted: answer?.available === true, refusal });
  };

  return {
    /** The main box has just answered. Never rejects. */
    async answered() {
      if (performance.now() < nextLookAt) return;
      nextLookAt = Infinity;
      await look().catch((error: unknown) =>
        log("warn", "spare_system.look_failed", { errorCode: codeOf(error) }),
      );
      nextLookAt = performance.now() + LOOK_MS;
    },
    restarting: () => performance.now() - restartAskedAt < RESTART_MS,
  };
}
