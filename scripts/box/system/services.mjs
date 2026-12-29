import { realpathSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { passingChecks } from "./checks.mjs";
import { clearOnce, readNotes, removeMark, writeUsual } from "./notes.mjs";
import { readState, writeState } from "./state.mjs";
import { SYSTEM_PATHS } from "./trial.mjs";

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
  now = () => new Date(),
} = {}) {
  const deadline = steady() + limitMs;
  let missing = "start";
  let state;
  while (true) {
    const { trial, running } = await readNotes(paths);
    state = await readState(paths);
    if (trial && state?.state === "trial" && state.system === running) {
      const passing = await checks();
      missing = state.passed.find((name) => !passing.includes(name));
      if (missing === undefined) {
        await writeUsual(paths, running);
        await writeState(paths, { ...state, state: "updated", at: now().toISOString() });
        await removeMark(paths);
        return;
      }
    }
    if (steady() >= deadline) break;
    await sleep(2000);
  }
  const [reason] = missing.split(":");
  if (state?.state === "trial")
    await writeState(paths, { ...state, reason, at: now().toISOString() });
  throw Object.assign(new Error("system_trial.failed"), { code: "system_trial.failed", reason });
}

/** Ends what is left of a trial. The mark goes last, so a power cut here only repeats this. */
export async function settleTrial({ paths = SYSTEM_PATHS, now = () => new Date() } = {}) {
  await clearOnce(paths);
  const { running, usual } = await readNotes(paths);
  const state = await readState(paths);
  if (state?.state === "trial") {
    const accepted = running === state.system && usual === state.system;
    await writeState(paths, {
      ...state,
      state: accepted ? "updated" : "failed",
      at: now().toISOString(),
    });
  }
  await removeMark(paths);
}

const isEntry = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  try {
    if (process.argv[2] === "trial") await runTrial();
    else if (process.argv[2] === "settle") await settleTrial();
    else throw new Error("expected trial or settle");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
