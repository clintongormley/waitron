import { expect, it } from "vitest";
import { installerStatus } from "./installer-policy.mjs";
import { startInstaller, updateStick } from "./installer-memory.mjs";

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
  const removed = await updateStick(stillHere, uuid, async () => [other]);
  expect(removed.usbPresent).toBe(false);
  expect((await updateStick(removed, uuid, failedRead)).usbPresent).toBe(true);
  expect(
    (await updateStick(removed, uuid, async () => [{ ...stick, uuid: null }])).usbPresent,
  ).toBe(true);
  expect(
    (await updateStick(removed, uuid, async () => [{ ...stick, path: "/dev/sdb2" }])).usbPresent,
  ).toBe(true);
});
