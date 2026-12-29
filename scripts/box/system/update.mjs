import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { lstatSync, realpathSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { URL, fileURLToPath } from "node:url";
import { changeOtherChipKey, startDisk } from "../disk-start.mjs";
import { SYSTEM_FAILURES } from "../host-protocol.mjs";
import { passingChecks } from "./checks.mjs";
import { clearOnce, readNotes, removeMark, writeMark, writeOnce, writeUsual } from "./notes.mjs";
import { otherSystemRegisters } from "./start-record.mjs";
import { SYSTEM_PATHS, isDay, readState, writeState } from "./state.mjs";

const SCRIPT = fileURLToPath(new URL("./copy.sh", import.meta.url));
const FREE_BYTES = 6_000_000_000;

const code = "system_update.failed";
const failed = (reason) => Object.assign(new Error(`${code}: ${reason}`), { code, reason });

const run = (command, ...args) =>
  execFileSync(command, args, { stdio: ["ignore", "inherit", "inherit"] });

/** The same question as `upgrade_pending` in deploy/waitron.sh. */
async function upgradeWaits(folder) {
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return false;
  const [attempt, ...others] = await fs.readdir(folder, { withFileTypes: true });
  if (others.length > 0 || !attempt?.isDirectory()) return attempt !== undefined;
  // An attempt that finished can leave its empty folder and this file.
  const files = await fs.readdir(join(folder, attempt.name));
  return files.some((name) => name !== "attempt.json.tmp");
}

/** The protocol refuses a whole reading over a reason it does not know. */
const known = (reason) => (SYSTEM_FAILURES.includes(reason) ? reason : null);

/** Whether a trial is open, by its mark or its record. */
export const trialOpen = async (paths) =>
  Boolean((await readNotes(paths)).mark) || (await readState(paths))?.state === "trial";

/** Whether Waitron itself passed: without that, a trial would accept a copy that cannot sell. */
export const canSell = (passed) =>
  ["container:app", "waitron"].every((name) => passed.includes(name));

/** The record of the copy of `date`, unless a restart into it must be refused. */
export async function readyCopy({ date, paths, refused, to }) {
  if (refused) throw failed(refused);
  const state = await readState(paths);
  if (state?.state !== "ready" || state.date !== date || state.system !== to)
    throw failed("not_ready");
  return state;
}

/**
 * Makes an updated copy of the running system, up to its disk key. The running system stays as it
 * is; a step that fails deletes the copy and is recorded.
 */
async function prepare({
  date,
  paths,
  refused,
  from,
  to,
  disk = () => startDisk({ checkOnly: true }),
  otherRegisters = otherSystemRegisters,
  changeKey = changeOtherChipKey,
  statfs = fs.statfs,
}) {
  let step = null;
  const record = (state, reason = null) =>
    writeState(paths, { state, step, date, system: to, reason, passed: null });
  const enter = (next) => {
    step = next;
    return record("preparing");
  };
  if (await trialOpen(paths)) throw failed("trial_open");
  try {
    if (refused) throw failed(refused);
    if (date <= (await fs.readFile(paths.systemDate, "utf8")).trim()) throw failed("date");
    // The disk's own header says whether it is locked; /boot, which anybody can change, does not.
    const { openedBy, notLocked } = await disk();
    if (!notLocked && openedBy !== "chip") throw failed("chip");
    const { bavail, bsize } = await statfs("/");
    if (bavail * bsize < FREE_BYTES) throw failed("space");
    // Otherwise the next start could choose the system that is removed below.
    await writeUsual(paths, from);

    const script = (name) =>
      run("bash", SCRIPT, name, from, to, paths.root, date, notLocked ? "not-locked" : "locked");
    try {
      await enter("copy");
      script("remove");
      script("copy");
      await enter("fetch");
      script("fetch");
      await enter("install");
      script("install");
      script("start-files");
      if (!notLocked) {
        await enter("key");
        const { system, registers } = await otherRegisters();
        if (system !== to) throw new Error("the start record names another system");
        await changeKey({ registers });
      }
      step = null;
      await record("ready");
    } catch (error) {
      console.error(error);
      script("remove");
      throw error;
    }
  } catch (error) {
    await record("failed", known(error.reason) ?? step ?? "check");
    throw error;
  }
}

/** Restarts the box into the prepared copy, for one trial start. */
async function restart({
  date,
  paths,
  refused,
  from,
  to,
  checks = passingChecks,
  waitMs = 60_000,
  sleep = delay,
}) {
  const state = await readyCopy({ date, paths, refused, to });
  const until = performance.now() + waitMs;
  let passed = await checks();
  while (!canSell(passed)) {
    if (performance.now() >= until) throw failed("not_running");
    await sleep(2000);
    passed = await checks();
  }
  try {
    await writeUsual(paths, from);
    run("bash", SCRIPT, "settings", from, to, paths.root);
    // The mark comes first and goes last: with it, the next start ends whatever a power cut left.
    await writeMark(paths, to);
    await writeState(paths, { ...state, state: "trial", passed });
    await writeOnce(paths, to);
    run("sync");
    run("systemctl", "reboot");
  } catch (error) {
    await clearOnce(paths);
    await writeState(paths, { ...state, state: "failed", reason: "restart" });
    await removeMark(paths);
    throw error;
  }
}

/**
 * Runs `work` under the upgrade lock with the running system, the other one, and why a restart must
 * be refused, if it must.
 */
export async function underLock(paths, work) {
  const { running: from } = await readNotes(paths);
  if (!from) throw failed("arguments");
  const to = from === "a" ? "b" : "a";
  const lock = await fs.open(paths.lock, "a", 0o600);
  try {
    // The lock belongs to the open file, which this process shares, so it outlives the tool.
    const { status } = spawnSync("flock", ["-n", "3"], { stdio: ["ignore", "ignore", 2, lock.fd] });
    if (status !== 0) throw failed("busy");
    // A folder that cannot be read counts as waiting, as it does there.
    const refused = (await upgradeWaits(paths.upgrades).catch(() => true)) && "upgrade_pending";
    await work({ from, to, refused });
  } finally {
    await lock.close();
  }
}

/**
 * Records why a step stopped, if the record is still the one its accepted request left. That match
 * makes it safe without the lock: a request is refused while either step runs or waits to run, so
 * whoever holds the lock is not the other step. Never back to "ready": a Waitron upgrade deletes
 * the record because the copy is then out of date.
 */
async function recordRefusal(left, paths, { reason }) {
  const state = await readState(paths);
  if (state?.state !== left || reason === "not_ready") return;
  await writeState(paths, { ...state, state: "failed", reason: known(reason) });
}

/** Runs the service's step for the day that was asked for, under the upgrade lock. */
export async function runStep(step, { paths = SYSTEM_PATHS, ...box } = {}) {
  const date = (await fs.readFile(paths.request, "utf8")).trim();
  if (!isDay(date)) throw failed("arguments");
  try {
    await underLock(paths, (found) =>
      ({ prepare, restart })[step]({ date, paths, ...found, ...box }),
    );
  } catch (error) {
    await recordRefusal({ prepare: "preparing", restart: "ready" }[step], paths, error);
    throw error;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  await runStep(process.argv[2]);
