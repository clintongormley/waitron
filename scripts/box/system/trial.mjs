import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { runDiskCommand } from "../disk-start.mjs";
import { clearOnce, readNotes, removeMark, writeMark, writeOnce, writeUsual } from "./notes.mjs";
import { readState, writeState } from "./state.mjs";

export const SYSTEM_PATHS = Object.freeze({
  boot: "/boot",
  cmdline: "/proc/cmdline",
  root: "/",
  run: "/run",
  state: "/opt/waitron.system-update.json",
});

// Changed by people on the running system, perhaps days after it was copied.
const SETTINGS = ["etc/NetworkManager/system-connections", "var/lib/bluetooth"];

/** @param {'not-ready'|'upgrade-waiting'|'restart'} reason @param {unknown} [cause] */
const refused = (reason, cause) =>
  Object.assign(new Error("system_restart.refused", { cause }), {
    code: "system_restart.refused",
    reason,
  });

async function copySettings(system, paths, run) {
  const source = (await run("findmnt", ["-nro", "SOURCE", "/"])).trim().replace(/\[.*\]$/, "");
  const copy = await fs.mkdtemp(join(paths.run, "waitron-system-copy-"));
  try {
    await run("mount", ["-o", `subvol=@rootfs-${system}`, source, copy]);
    try {
      for (const path of SETTINGS) {
        const settings = join(paths.root, path);
        await fs.rm(join(copy, path), { recursive: true, force: true });
        if (existsSync(settings)) await run("cp", ["-a", settings, join(copy, path)]);
      }
    } finally {
      await run("umount", [copy]);
    }
  } finally {
    await fs.rmdir(copy);
  }
}

/**
 * Restarts the box into the prepared copy, for one trial start.
 * @param {{date:string}} input  the tested date the copy must hold
 * @param {{
 *   locked:<T>(work:() => Promise<T>) => Promise<T>,
 *   upgradeWaiting:() => Promise<boolean>,
 *   checks:() => Promise<string[]>,
 *   paths?:typeof SYSTEM_PATHS,
 *   command?:(name:string, args:string[]) => Promise<{status:number, stdout:string}>,
 *   now?:() => Date,
 * }} box  `locked` holds the upgrade lock around its work; `checks` names the checks that pass now
 */
export async function restartIntoCopy(
  { date },
  {
    locked,
    upgradeWaiting,
    checks,
    paths = SYSTEM_PATHS,
    command = runDiskCommand,
    now = () => new Date(),
  },
) {
  const run = async (name, args) => {
    const { status, stdout } = await command(name, args);
    if (status !== 0) throw new Error(`${name} failed`);
    return stdout;
  };
  await locked(async () => {
    if (await upgradeWaiting()) throw refused("upgrade-waiting");
    const state = await readState(paths);
    const { running } = await readNotes(paths);
    const other = running === "a" ? "b" : "a";
    if (
      running === null ||
      state?.state !== "ready" ||
      state.date !== date ||
      state.system !== other
    )
      throw refused("not-ready");
    const save = (change) => writeState(paths, { ...state, ...change, at: now().toISOString() });
    try {
      await writeUsual(paths, running);
      await copySettings(other, paths, run);
      const passed = await checks();
      // The mark comes first and goes last: with it, the next start ends whatever a power cut left.
      await writeMark(paths, other);
      await save({ state: "trial", passed });
      await writeOnce(paths, other);
      await run("sync", []);
      await run("systemctl", ["reboot"]);
    } catch (error) {
      await clearOnce(paths);
      await save({ state: "failed", reason: "restart" });
      await removeMark(paths);
      throw refused("restart", error);
    }
  });
}
