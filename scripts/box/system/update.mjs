import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { changeOtherChipKey, startDisk } from "../disk-start.mjs";
import { passingChecks } from "./checks.mjs";
import { otherSystemRegisters } from "./start-record.mjs";
import { isDay, readState, writeState } from "./state.mjs";
import { SYSTEM_PATHS, restartIntoCopy } from "./trial.mjs";

const PATHS = {
  ...SYSTEM_PATHS,
  lock: "/opt/waitron.upgrade.lock",
  upgrades: "/opt/waitron.upgrades",
  systemDate: "/etc/waitron-system",
  /** The day to update to: whoever starts the service writes it first. */
  request: "/run/waitron-system-date",
  script: fileURLToPath(new URL("./copy.sh", import.meta.url)),
};
const FREE_BYTES = 6_000_000_000;

/** @param {string} reason @param {unknown} [cause] */
const failed = (reason, cause) =>
  Object.assign(new Error("system_update.failed", { cause }), {
    code: "system_update.failed",
    reason,
  });

/** Runs a command and returns what it printed when `stdio` asks for that. */
async function run(command, args, { env, stdio }) {
  const child = spawn(command, args, { env, stdio });
  let output = "";
  child.stdout?.setEncoding("utf8").on("data", (part) => (output += part));
  const status = await new Promise((resolve, reject) => {
    child.once("error", reject).once("close", resolve);
  });
  if (status !== 0) throw new Error(`${command} ended with ${status}`);
  return output;
}

/** The same question as `upgrade_pending` in deploy/waitron.sh. */
async function upgradeWaits(folder) {
  const attempts = await fs.readdir(folder, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  if (attempts.length === 0) return false;
  if (attempts.length > 1 || !attempts[0].isDirectory()) return true;
  const files = await fs.readdir(join(folder, attempts[0].name));
  return files.some((name) => name !== "attempt.json.tmp");
}

/** Tells `work` why the upgrade lock could not be taken, or null while it is held. */
async function withUpgradeLock(path, env, work) {
  const lock = await fs.open(path, "a", 0o600);
  try {
    // The lock belongs to the open file, which this process shares, so it outlives the tool.
    const busy = await run("flock", ["-n", "3"], {
      env,
      stdio: ["ignore", "ignore", "inherit", lock.fd],
    }).then(
      () => null,
      (error) => failed("busy", error),
    );
    return await work(busy);
  } finally {
    await lock.close();
  }
}

/**
 * Makes an updated copy of the running system, up to its disk key. The running system stays as it
 * is; a step that fails deletes the copy and is recorded.
 */
export async function prepareCopy({
  date,
  paths = PATHS,
  env = process.env,
  disk = () => startDisk({ checkOnly: true }),
  otherRegisters = otherSystemRegisters,
  changeKey = changeOtherChipKey,
  statfs = fs.statfs,
  output = "inherit",
}) {
  if (!isDay(date)) throw failed("date");
  const mounted = await run("findmnt", ["-no", "FSROOT", "/"], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const from = /^\/@rootfs-([ab])$/.exec(mounted.trim())?.[1];
  if (!from) throw failed("systems");
  const to = from === "a" ? "b" : "a";
  const record = (state, step, reason = null) =>
    writeState(paths, {
      schema: 1,
      state,
      step,
      date,
      system: to,
      reason,
      passed: null,
      at: new Date().toISOString(),
    });

  const refusal = async () => {
    if (await upgradeWaits(paths.upgrades)) return "upgrade_pending";
    const systemDate = (await fs.readFile(paths.systemDate, "utf8")).trim();
    if (!isDay(systemDate) || date <= systemDate) return "date";
    // The disk's own header says whether it is locked; /boot, which anybody can change, does not.
    const { openedBy, notLocked } = await disk().catch((error) => {
      throw failed("disk", error);
    });
    if (!notLocked && openedBy !== "chip") return "chip";
    const { bavail, bsize } = await statfs("/");
    if (Number(bavail) * Number(bsize) < FREE_BYTES) return "space";
    return { notLocked };
  };

  await withUpgradeLock(paths.lock, env, async (busy) => {
    if ((await readState(paths))?.state === "trial") throw failed("trial_open");
    let step = null;
    let reason = "check";
    try {
      if (busy) throw busy;
      const checked = await refusal();
      if (typeof checked === "string") throw failed(checked);

      const script = (name) =>
        run(
          "bash",
          [
            paths.script,
            name,
            from,
            to,
            date,
            checked.notLocked ? "not-locked" : "locked",
            paths.root,
          ],
          { env, stdio: ["ignore", output, output] },
        );
      const enter = async (nextStep, nextReason, work) => {
        [step, reason] = [nextStep, nextReason];
        await record("preparing", step);
        await work();
      };
      try {
        await enter("copy", "copy", async () => {
          await script("remove");
          await script("copy");
        });
        await enter("fetch", "download", () => script("fetch"));
        await enter("install", "install", () => script("install"));
        await enter("install", "start_files", () => script("start-files"));
        if (!checked.notLocked)
          await enter("key", "key", async () => {
            const { system, registers } = await otherRegisters();
            if (system !== to) throw new Error("the start record names another system");
            await changeKey({ registers });
          });
        await record("ready", null);
      } catch (error) {
        await script("remove").catch((left) => console.error("system_update.copy_left", left));
        throw error;
      }
    } catch (error) {
      const failure = error.code === "system_update.failed" ? error : failed(reason, error);
      await record("failed", step, failure.reason);
      throw failure;
    }
  });
}

/** Restarts the box into the copy, under the same lock. */
const restart = ({ date, paths, env = process.env, ...box }) =>
  restartIntoCopy(
    { date },
    {
      paths,
      locked: (work) =>
        withUpgradeLock(paths.lock, env, (busy) => {
          if (busy) throw busy;
          return work();
        }),
      upgradeWaiting: () => upgradeWaits(paths.upgrades),
      checks: passingChecks,
      ...box,
    },
  );

const STEPS = { prepare: prepareCopy, restart };

/** Runs the service's step for the day that was asked for. */
export async function runStep(step, { paths = PATHS, ...box } = {}) {
  if (!Object.hasOwn(STEPS, step)) throw failed("arguments");
  const date = (await fs.readFile(paths.request, "utf8")).trim();
  await STEPS[step]({ date, paths, ...box });
}

const isEntry = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  try {
    if (process.getuid() !== 0) throw failed("arguments");
    await runStep(process.argv[2]);
  } catch (error) {
    console.error("system_update.failed", { reason: error.reason, cause: error.cause ?? error });
    process.exitCode = 1;
  }
}
