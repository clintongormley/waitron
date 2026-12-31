import { type Database, type NodeDatabase, readVenueClock } from "@waitron/db";
import { readOpenHandoverOperation } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { TESTED_SYSTEM_DATE } from "../../../scripts/box/system/tested-date.mjs";
import type { BoxHostRequests } from "./box-host-client.js";
import { readStagedCopy } from "./handover-copy-selection.js";
import type { Logger } from "./logger.js";
import { localTimeOf } from "./menu-publication-time.js";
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
  synchronised: () => Promise<boolean>;
  now: () => Date;
  log: Logger;
  tested?: string;
}) {
  const { db, host, log, tested = TESTED_SYSTEM_DATE } = deps;
  let nextLookAt = performance.now() + LOOK_MS;
  let restartAskedAt = -Infinity;

  const mayClose = async () =>
    (await readStagedCopy(deps.stateDir)) === null &&
    (await readOpenHandoverOperation(deps.node, deps.nodeId)) === null &&
    deps.isMirror() &&
    deps.turn() === null;

  /** Every condition for a step is here. */
  const nextStep = async () => {
    const { timeZone } = await db.withWriteLock(() => readVenueClock(db));
    const { date: today, time } = localTimeOf(deps.now(), timeZone);
    if (time < "03:00" || time >= "05:00") return null;
    if (!(await mayClose()) || !(await deps.synchronised())) return null;
    const system = await host.systemRead?.(SERVER);
    if (!system?.available || system.date >= tested) return null;
    switch (system.state) {
      case "preparing":
      case "restarting":
      case "checking":
        return null;
      case "failed":
        if (system.wentBack || localTimeOf(new Date(system.at), timeZone).date === today)
          return null;
    }
    if (!(await mayClose())) return null;
    return system.state === "ready" && system.target === tested ? "restart" : "prepare";
  };

  const look = async () => {
    const step = await nextStep();
    if (step === null) return;
    if (step === "restart") restartAskedAt = performance.now();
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
      const now = performance.now();
      if (now < nextLookAt) return;
      nextLookAt = now + LOOK_MS;
      await look().catch((error: unknown) =>
        log("warn", "spare_system.look_failed", { errorCode: codeOf(error) }),
      );
    },
    restarting: () => performance.now() - restartAskedAt < RESTART_MS,
  };
}
