import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { probe } from "./installer-cable.mjs";
import { clockFloorMs } from "./installer-clock.mjs";
import { readInstallerHardware } from "./installer-hardware.mjs";
import { readInstallerInventory } from "./installer-inventory.mjs";
import { createInstallerState, installerStatus, nextInstallerStep } from "./installer-policy.mjs";
import { installerObserved } from "./installer-reinstall.mjs";
import { createInstallerWifi } from "./installer-wifi.mjs";

const exec = promisify(execFile);
const now = () => Math.floor(performance.now());

async function devices() {
  const { stdout } = await exec("lsblk", ["--json", "--tree", "-o", "PATH,TRAN,UUID,MOUNTPOINTS"]);
  return deviceRows(JSON.parse(stdout).blockdevices);
}

export function deviceRows(disks) {
  return disks.flatMap((disk) => [
    disk,
    ...deviceRows((disk.children ?? []).map((part) => ({ ...part, tran: disk.tran }))),
  ]);
}

export async function startInstaller(options) {
  const { sourceRoot, uuid, epoch, clockFloorMs, rootType, hardware, inventory, devices } = options;
  const state = createInstallerState({ atMs: now(), clockFloorMs, eraseWord: "ERASE" });
  const disks = await inventory(sourceRoot).catch((error) => {
    console.error("installer.inventory-failed", error.message);
    return null;
  });
  const observed = nextInstallerStep(state, await installerObserved(now, hardware, disks));
  if (
    observed.state.phase !== "loading" ||
    rootType !== "tmpfs" ||
    epoch !== Math.floor(clockFloorMs / 1000) * 1000 ||
    !uuid
  )
    return observed;
  const rows = await devices().catch(() => []);
  const matches = rows.filter((row) => row.uuid === uuid);
  if (
    matches.length !== 1 ||
    matches[0].path !== sourceRoot ||
    matches[0].tran !== "usb" ||
    rows.some((row) => row.tran === "usb" && row.mountpoints.some(Boolean))
  )
    return observed;
  return nextInstallerStep(observed.state, { kind: "ram-ready", atMs: now() });
}

export async function updateStick(state, uuid, read = devices) {
  const rows = await read().catch(() => null);
  const present =
    !rows?.length ||
    rows.some(
      (row) => row.uuid === uuid || (row.tran === "usb" && !row.uuid && !row.children?.length),
    );
  return nextInstallerStep(state, { kind: present ? "usb-inserted" : "usb-removed", atMs: now() })
    .state;
}

export function networkPoll(wifi, requestId) {
  let discover = () => wifi.find(requestId);
  let online;
  return async () => {
    if (online) return;
    try {
      online = await discover();
      discover = () => wifi.tick();
    } catch (error) {
      console.error("installer.network-failed", error.message);
    }
  };
}

export async function runInstaller(mode, source) {
  if (mode === "inventory") {
    console.log(JSON.stringify(readInstallerInventory({ sourceRoot: source })));
    return;
  }
  const [sourceRoot, uuid, seconds] = (await readFile("/run/installer-source", "utf8")).split("\n");
  const decision = await startInstaller({
    sourceRoot,
    uuid,
    epoch: Number(seconds) * 1000,
    clockFloorMs: clockFloorMs(),
    rootType: (await exec("findmnt", ["-rn", "-o", "FSTYPE", "/"])).stdout.trim(),
    hardware: await readInstallerHardware(),
    inventory: async (source) =>
      JSON.parse(
        (await exec(process.execPath, [import.meta.filename, "inventory", source])).stdout,
      ),
    devices,
  });
  let { state } = decision;
  const status = installerStatus(state);
  if (!status.safeToRemove) throw new Error(JSON.stringify(status));
  console.log("installer.ram-ready", JSON.stringify(status));
  const poll = networkPoll(createInstallerWifi({ probe }), decision.requestId);
  for (;;) {
    const next = await updateStick(state, uuid);
    if (state.usbPresent !== next.usbPresent) console.log("installer.usbPresent", next.usbPresent);
    state = next;
    await poll();
    await delay(1000);
  }
}

if (import.meta.main) await runInstaller(process.argv[2], process.argv[3]);
