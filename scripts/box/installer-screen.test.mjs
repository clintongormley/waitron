import { createNetworkState, nextNetworkStep } from "./installer-network.mjs";
import { installerScreen } from "./installer-screen.mjs";
import { expect, it } from "vitest";
import { WAITRON_LAYOUTS } from "./disk-state.mjs";
import { createInstallerState, nextInstallerStep, installerStatus } from "./installer-policy.mjs";

const blank = {
  diskId: "internal-1",
  attachment: "internal",
  table: "none",
  partitions: [],
  whole: { content: "none", luks: null },
  nameTag: null,
};
const layout = WAITRON_LAYOUTS[0];
const header = {
  state: "valid",
  subsystem: layout.subsystem,
  uuid: "2f0e8c1a-5b7d-4e3f-9a6c-1d2b3c4d5e6f",
};
const installed = {
  ...blank,
  table: "gpt",
  partitions: [
    {
      typeGuid: layout.typeGuid,
      name: layout.partitionName,
      content: "luks2",
      luks: [header, header],
    },
  ],
};
const step = (state, kind, fields = {}) =>
  nextInstallerStep(state, { kind, atMs: state.atMs, ...fields }).state;
function observe(disks, hardware = {}, venueTag = null) {
  const start = createInstallerState({ atMs: 100, clockFloorMs: 1, eraseWord: "ERASE" });
  return step(start, "observed", {
    observation: { disks, tpm: "enabled", secureBoot: "user-mode", ...hardware },
    venueTag,
  });
}

it("keeps the local Live warning and blocked reinstall reason during a return pause", () => {
  const tag = { name: "Bar <West>", live: true };
  const found = observe([installed], { secureBoot: "setup-mode" }, tag);
  expect(installerStatus(found).stage).toBe("waitron-found");
  expect(installerScreen(found)).toEqual({
    stage: "waitron-found",
    disk: null,
    keyboardConnected: false,
    usbPresent: true,
    stopReason: null,
    hardware: "secure-boot-off",
    releaseVersion: null,
    removal: null,
    remainingMs: 15000,
    network: null,
    returnNotice: { tag, reinstallBlockedBy: "secure-boot-off" },
  });
  const paused = step(found, "key", { atMs: 200 });
  expect(installerScreen(step(paused, "tick", { atMs: 1200 }))).toMatchObject({
    stage: "reinstall-screen",
    remainingMs: 119000,
    returnNotice: { tag, reinstallBlockedBy: "secure-boot-off" },
  });
  expect(installerScreen(step(paused, "tick", { atMs: 120200 }))).toMatchObject({
    stage: "booting",
    returnNotice: null,
    remainingMs: null,
  });
  expect(installerStatus(found)).not.toHaveProperty("returnNotice");
});

it("distinguishes an unreadable tag from an ordinary non-Live venue", () => {
  for (const tag of [null, { name: "West", live: false }])
    expect(installerScreen(observe([installed], {}, tag)).returnNotice).toEqual({
      tag,
      reinstallBlockedBy: null,
    });
});

it("keeps the disk refusal alongside the hardware cause without offering return", () => {
  expect(
    installerScreen(observe([blank, { ...blank, diskId: "internal-2" }], { tpm: "absent" })),
  ).toMatchObject({
    stage: "refused",
    stopReason: "disk-multiple",
    hardware: "no-tpm",
    returnNotice: null,
    removal: null,
  });
});

const ready = () => step(observe([blank]), "ram-ready");
const online = (state) => step(state, "online", { requestId: state.requestId });
function release(outcome, releaseVersion = null) {
  const clock = online(ready());
  const download = step(clock, "clock-set", { requestId: clock.requestId, ok: true, utcMs: 100 });
  return step(download, "release-checked", {
    requestId: download.requestId,
    outcome,
    releaseVersion,
  });
}

it("distinguishes internal stops before, during and after writing", () => {
  const countdown = release("verified");
  const writing = step(countdown, "tick", { atMs: countdown.deadlineMs });
  const written = step(writing, "write-finished", { ok: true });
  for (const [state, writingStarted] of [
    [countdown, false],
    [writing, true],
    [written, true],
  ]) {
    expect(installerScreen(online(state))).toMatchObject({
      stopReason: "sequence-invalid",
      writingStarted,
    });
  }
});

it("only offers removal while the stick is present, and requires it after writing", () => {
  const loading = observe([blank]);
  expect(installerScreen(loading)).toMatchObject({ stage: "loading", removal: null });
  expect(installerScreen(step(loading, "usb-removed"))).toMatchObject({
    stopReason: "usb-removed-early",
    usbPresent: false,
    removal: null,
  });
  const countdown = release("verified");
  expect(installerScreen(countdown)).toMatchObject({
    stage: "erase-countdown",
    remainingMs: 60000,
    removal: "allowed",
  });
  const removed = step(countdown, "usb-removed");
  expect(installerScreen(removed).removal).toBeNull();
  const writing = step(removed, "tick", { atMs: countdown.deadlineMs });
  const waiting = step(step(writing, "usb-inserted"), "write-finished", { ok: true });
  expect(installerScreen(waiting)).toMatchObject({ stage: "remove-usb", removal: "required" });
  expect(installerScreen(step(waiting, "usb-removed"))).toMatchObject({
    stage: "booting",
    removal: null,
  });
});

it("drops a failed Wi-Fi attempt as soon as the installer moves on", () => {
  let network = createNetworkState({ atMs: 0 });
  for (const event of [
    { kind: "tick" },
    { kind: "join-requested", ssidHex: "56656e7565" },
    { kind: "join-result", joinId: 1, ok: false },
  ])
    network = nextNetworkStep(network, { atMs: 60000, ...event }).state;
  const finding = ready();
  expect(installerScreen(finding, network).network).toEqual({
    stage: "hotspot",
    failure: "join-failed",
  });
  expect(installerScreen(online(finding), network)).toMatchObject({
    stage: "clock",
    network: null,
  });
});

it("retains the affected release when the installer is too old", () => {
  expect(installerScreen(release("installer-too-old", "1.2.3"))).toMatchObject({
    stage: "refused",
    stopReason: "installer-too-old",
    releaseVersion: "1.2.3",
    removal: null,
  });
});

it.each(["ntfs", "bitlocker"])(
  "distinguishes %s from an empty disk with no keyboard",
  (content) => {
    const disk = {
      ...blank,
      table: "gpt",
      partitions: [
        { typeGuid: "ebd0a0a2-b9e5-4433-87c0-68b6b72699c7", name: "", content, luks: null },
      ],
    };
    expect(installerScreen(observe([disk]), null, { keyboardConnected: true })).toMatchObject({
      disk: "windows",
      keyboardConnected: true,
    });
    expect(installerScreen(ready())).toMatchObject({ disk: "blank", keyboardConnected: false });
  },
);

it("reports a failed return only after boot was attempted and tracks the stick", () => {
  const found = observe([installed]);
  const failure = { bootFailed: true };
  expect(
    installerScreen(step(found, "tick", { atMs: found.deadlineMs }), null, failure).removal,
  ).toBeNull();
  expect(installerScreen(found, null, failure).stopReason).toBeNull();
  const boot = step(step(found, "ram-ready"), "tick", { atMs: found.deadlineMs });
  expect(installerScreen(boot, null, failure)).toMatchObject({
    stage: "refused",
    stopReason: "boot-failed",
    removal: "allowed",
    usbPresent: true,
  });
  const out = step(step(found, "ram-ready"), "usb-removed");
  expect(
    installerScreen(step(out, "tick", { atMs: found.deadlineMs }), null, failure),
  ).toMatchObject({
    stopReason: "boot-failed",
    removal: null,
    usbPresent: false,
  });
});
