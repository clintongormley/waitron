import { expect, it, vi } from "vitest";
import { installerStatus } from "./installer-policy.mjs";
import {
  deviceRows,
  networkPoll,
  runInstaller,
  startInstaller,
  updateStick,
} from "./installer-memory.mjs";

const uuid = "728c509a-e721-4566-b27f-465916bc6fa1";
const sourceRoot = "/dev/sdc2";
const epoch = 1_700_000_000_000;
const stick = { path: sourceRoot, uuid, tran: "usb", mountpoints: [null] };
const other = { ...stick, path: "/dev/sda2", uuid: "8dee9821-f31b-4b6c-a251-7003325bcd35" };

function disk(diskId, attachment) {
  return {
    sizeBytes: 128_000_000_000,
    observation: {
      diskId,
      attachment,
      table: "none",
      partitions: [],
      whole: { content: "none", luks: null },
      nameTag: null,
    },
  };
}

function boot(overrides = {}) {
  return startInstaller({
    sourceRoot,
    uuid,
    epoch,
    clockFloorMs: epoch + 192,
    rootType: "tmpfs",
    hardware: { tpm: "enabled", secureBoot: "user-mode" },
    inventory: async () => [disk("usb-stick", "installer"), disk("nvme-target", "internal")],
    devices: async () => [stick, other],
    ...overrides,
  });
}

it("checks the original partition and drive size before offering removal", async () => {
  let checked;
  const decision = await boot({
    inventory: async (source) => {
      checked = source;
      return [disk("usb-stick", "installer"), disk("nvme-target", "internal")];
    },
  });
  expect(checked).toBe(sourceRoot);
  expect(decision.action).toBe("find-network");
  expect(installerStatus(decision.state).safeToRemove).toBe(true);
  const small = await boot({
    inventory: async () => [
      disk("usb-stick", "installer"),
      { ...disk("nvme-target", "internal"), sizeBytes: 120_000_000_000 },
    ],
  });
  expect(installerStatus(small.state)).toMatchObject({
    safeToRemove: false,
    stopReason: "disk-too-small",
  });
});

async function failedRead() {
  throw new Error("could not list drives");
}

it.each([
  ["a root still on disk", { rootType: "ext4" }],
  ["a changed clock file", { clockFloorMs: epoch + 1000 }],
  [
    "a mounted USB partition",
    { devices: async () => [stick, { ...other, mountpoints: ["/mnt"] }] },
  ],
  ["a second copy of the stick", { devices: async () => [stick, { ...other, uuid }] }],
  [
    "a different stick at the saved path",
    { devices: async () => [{ ...other, path: sourceRoot }] },
  ],
  ["the boot UUID at another path", { devices: async () => [{ ...stick, path: other.path }] }],
  ["a non-USB source", { devices: async () => [{ ...stick, tran: "nvme" }] }],
  ["early removal", { devices: async () => [other] }],
  ["failed inventory", { inventory: failedRead }],
  ["failed mount check", { devices: failedRead }],
])("withholds the removal signal after %s", async (_, overrides) => {
  const { state } = await boot(overrides);
  expect(installerStatus(state).safeToRemove).toBe(false);
  expect(state.ramReady).toBe(false);
});

it("tracks the boot filesystem across an unrelated unplug, a read failure and a new device name", async () => {
  const { state } = await boot();
  const stillHere = await updateStick(state, uuid, async () => [stick]);
  expect(stillHere.usbPresent).toBe(true);
  const removed = await updateStick(stillHere, uuid, async () => [
    { tran: "usb", uuid: null, children: [other] },
    other,
    { tran: "nvme", uuid: null },
  ]);
  expect(removed.usbPresent).toBe(false);
  expect((await updateStick(removed, uuid, async () => [])).usbPresent).toBe(true);
  expect((await updateStick(removed, uuid, failedRead)).usbPresent).toBe(true);
  expect(
    (await updateStick(removed, uuid, async () => [{ ...stick, uuid: null }])).usbPresent,
  ).toBe(true);
  expect(
    (await updateStick(removed, uuid, async () => [{ ...stick, path: "/dev/sdb2" }])).usbPresent,
  ).toBe(true);
});

it("distinguishes an unreadable survey from an empty one", async () => {
  const failed = await boot({ inventory: failedRead });
  expect(installerStatus(failed.state).stopReason).toBe("observation-invalid");
  const empty = await boot({ inventory: async () => [] });
  expect(installerStatus(empty.state).stopReason).toBe("disk-none");
});

it("retries discovery and a failed network tick without restarting discovery after it succeeds", async () => {
  let starts = 0;
  let ticks = 0;
  const poll = networkPoll(
    {
      async find() {
        if (++starts === 1) throw new Error("network unavailable");
        return null;
      },
      async tick() {
        if (++ticks === 1) throw new Error("hotspot busy");
        return { kind: "online" };
      },
    },
    1,
  );
  for (let i = 0; i < 5; i++) await poll();
  expect({ starts, ticks }).toEqual({ starts: 2, ticks: 2 });
});

it("withholds removal when a mapped volume under a USB partition is mounted", async () => {
  const volumes = (mount) =>
    deviceRows([
      {
        tran: "usb",
        mountpoints: [null],
        children: [{ ...stick, tran: null, children: [{ mountpoints: [mount] }] }],
      },
    ]);
  const removal = async (mount) =>
    installerStatus((await boot({ devices: async () => volumes(mount) })).state).safeToRemove;
  expect(await removal("/mnt")).toBe(false);
  expect(await removal(null)).toBe(true);
});

const host = vi.hoisted(() => ({
  exec: vi.fn(),
  source: vi.fn(),
  inventory: vi.fn(),
  pause: vi.fn(),
  find: vi.fn(),
}));
vi.mock("node:child_process", () => ({
  execFile: Object.assign(vi.fn(), { [Symbol.for("nodejs.util.promisify.custom")]: host.exec }),
}));
vi.mock("node:fs/promises", () => ({ readFile: host.source }));
vi.mock("node:timers/promises", () => ({ setTimeout: host.pause }));
vi.mock("./installer-clock.mjs", () => ({ clockFloorMs: () => epoch }));
vi.mock("./installer-hardware.mjs", () => ({
  readInstallerHardware: async () => ({ tpm: "enabled", secureBoot: "user-mode" }),
}));
vi.mock("./installer-inventory.mjs", () => ({ readInstallerInventory: host.inventory }));
vi.mock("./installer-wifi.mjs", () => ({ createInstallerWifi: () => ({ find: host.find }) }));

it("surveys only the requested source in the inventory child", async () => {
  using log = vi.spyOn(console, "log").mockImplementation(() => {});
  const disks = [disk("usb-stick", "installer")];
  host.source.mockClear();
  host.inventory.mockReturnValue(disks);
  await runInstaller("inventory", sourceRoot);
  expect(host.inventory).toHaveBeenCalledWith({ sourceRoot });
  expect(log).toHaveBeenCalledWith(JSON.stringify(disks));
  expect(host.source).not.toHaveBeenCalled();
});

it("refuses a disk root and reports removal and return only after a memory boot", async () => {
  using log = vi.spyOn(console, "log").mockImplementation(() => {});
  host.source.mockResolvedValue([sourceRoot, uuid, epoch / 1000, ""].join("\n"));
  let root = "ext4";
  const reads = [[stick], [stick], [other], [stick]];
  host.exec.mockImplementation(async (command, args) => {
    if (command === "findmnt") return { stdout: root + "\n" };
    if (command === "lsblk") return { stdout: JSON.stringify({ blockdevices: reads.shift() }) };
    if (command === process.execPath && args[1] === "inventory" && args[2] === sourceRoot)
      return {
        stdout: JSON.stringify([disk("usb-stick", "installer"), disk("target", "internal")]),
      };
    throw new Error("unexpected command");
  });
  await expect(runInstaller()).rejects.toThrow('"safeToRemove":false');
  expect(log).not.toHaveBeenCalled();
  expect(host.find).not.toHaveBeenCalled();
  root = "tmpfs";
  host.find.mockResolvedValue({ kind: "online" });
  host.pause
    .mockResolvedValueOnce()
    .mockResolvedValueOnce()
    .mockRejectedValue(new Error("end of survey"));
  await expect(runInstaller()).rejects.toThrow("end of survey");
  expect(log.mock.calls).toEqual([
    ["installer.ram-ready", expect.stringContaining('"safeToRemove":true')],
    ["installer.usbPresent", false],
    ["installer.usbPresent", true],
  ]);
  expect(host.find).toHaveBeenCalledTimes(1);
});
