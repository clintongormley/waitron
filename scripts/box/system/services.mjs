import { realpathSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { passingChecks } from "./checks.mjs";
import { clearOnce, readNotes, removeMark, writeUsual } from "./notes.mjs";
import { SYSTEM_PATHS, readState, writeState } from "./state.mjs";

/** Under the service's ten minutes by one slow round of checks, so that the reason is recorded. */
const TRIAL_MS = 8 * 60_000;

/**
 * Accepts the system on trial once every check that passed before the restart passes again. It
 * starts before /opt and /boot are mounted, so it waits for both. If it throws, its service
 * restarts the box.
 */
export async function runTrial({
  paths = SYSTEM_PATHS,
  checks = passingChecks,
  limitMs = TRIAL_MS,
  steady = () => performance.now(),
  sleep = delay,
} = {}) {
  const deadline = steady() + limitMs;
  let missing = "start";
  let state;
  while (true) {
    const { mark, running } = await readNotes(paths);
    state = await readState(paths);
    if (mark === running && state?.state === "trial" && state.system === running) {
      const passing = await checks();
      missing = state.passed.find((name) => !passing.includes(name));
      if (missing === undefined) {
        await writeUsual(paths, running);
        await writeState(paths, { ...state, state: "updated" });
        return removeMark(paths);
      }
    }
    if (steady() >= deadline) break;
    await sleep(2000);
  }
  if (state?.state === "trial")
    await writeState(paths, { ...state, reason: missing.split(":")[0] });
  throw new Error(`the trial failed: ${missing}`);
}

/** Ends what is left of a trial. The mark goes last, so a power cut here only repeats this. */
export async function settleTrial({ paths = SYSTEM_PATHS } = {}) {
  const { running, usual, mark } = await readNotes(paths);
  const state = await readState(paths);
  if (!mark && state?.state !== "trial") return;
  await clearOnce(paths);
  if (state?.state === "trial") {
    const accepted = running === state.system && usual === state.system;
    await writeState(paths, { ...state, state: accepted ? "updated" : "failed" });
  }
  await removeMark(paths);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  await { trial: runTrial, settle: settleTrial }[process.argv[2]]();
