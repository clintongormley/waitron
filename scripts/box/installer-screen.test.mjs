import { expect, it } from "vitest";
import { createInstallerState } from "./installer-policy.mjs";
import { installerScreen } from "./installer-screen.mjs";
import { installerPage } from "./installer-page.mts";
import { words } from "./i18n/installer-page.mjs";

const initial = installerScreen(
  createInstallerState({ atMs: 0, clockFloorMs: 1700000000000, eraseWord: "ERASE" }),
);
const page = (stage, extra = {}) => installerPage({ ...initial, stage, ...extra });
const es = words("es-ES");

it("starts in Spanish without controls unless there is something to press", () => {
  const html = installerPage(initial);
  expect(html).toContain('<html lang="es-ES">');
  expect(html).toContain(es("keepUsb"));
  expect(html).not.toContain("<nav");
  expect(
    installerPage(initial, { pointer: true }).match(/<button [^>]*aria-pressed="/g),
  ).toHaveLength(6);
  expect(
    page("erase-countdown", { keyboardConnected: true, disk: "windows", remainingSeconds: 52 }),
  ).toContain("52 s");
});

it.each([
  ["disk-none", "noDisk"],
  ["disk-multiple", "twoDisks"],
  ["disk-too-small", "smallDisk"],
  ["observation-invalid", "diskUnread"],
  ["release-signature", "badDownload"],
  ["release-checksum", "badDownload"],
  ["release-too-large", "badDownload"],
  ["usb-removed-early", "usbEarly"],
  ["boot-failed", "cannotStart"],
  ["no-tpm", "noChip"],
  ["secure-boot-off", "noSecureBoot"],
])("shows the reason for %s", (stopReason, key) => {
  expect(page("refused", { stopReason })).toContain(es(key));
});

it.each(["sequence-invalid", "write-failed", "boot-failed"])(
  "warns about possible erasure for %s after writing",
  (stopReason) => {
    const html = page("refused", { stopReason, writingStarted: true });
    expect(html).toContain(es("maybe"));
    expect(html).not.toContain(es("nothing"));
    expect(page("refused", { stopReason, writingStarted: false })).toContain(es("nothing"));
  },
);

it("keeps the name as text and only labels a live installation as live", () => {
  const show = (live) =>
    page("reinstall-screen", { returnNotice: { tag: { name: "<Bar>", live } } });
  expect(show(true)).toContain("&lt;Bar&gt;");
  expect(show(true)).toContain(es("live"));
  expect(show(false)).not.toContain(es("live"));
});

it("shows the USB line only when removal is allowed or required", () => {
  expect(page("network", { removal: "allowed" })).toContain(es("usbOut"));
  expect(page("network", { removal: null })).not.toContain(es("usbOut"));
  expect(page("remove-usb", { removal: "required" })).toContain(es("takeUsb"));
});

it("shows the hotspot code only while the hotspot is open", () => {
  const code = '<div class="code"><svg';
  expect(page("network", { network: { stage: "hotspot" } })).toContain(code);
  expect(page("network")).not.toContain(code);
});

it.each([
  ["clock-retry", "clockRetry"],
  ["download-retry", "downloadRetry"],
  ["writing", "keepOn"],
  ["erase-countdown", "willInstall"],
])("shows the matching instruction for %s", (stage, key) => {
  expect(page(stage, { disk: "blank", remainingSeconds: 45 })).toContain(es(key));
});

it("names the release that needs a newer USB", () => {
  expect(page("refused", { stopReason: "installer-too-old", releaseVersion: "2.4.0" })).toContain(
    es("oldUsb", { v: "2.4.0" }),
  );
});

it("offers Reinstall only when available and explains a disk refusal", () => {
  const show = (reinstallBlockedBy) =>
    installerPage(
      {
        ...initial,
        stage: "waitron-found",
        remainingSeconds: 15,
        returnNotice: { reinstallBlockedBy },
      },
      { pointer: true },
    );
  expect(show(null)).toContain(">" + es("reinstall") + "</button>");
  expect(show("disk-too-small")).toContain(es("noReinstallSmall"));
  expect(show("disk-too-small")).not.toContain(">" + es("reinstall") + "</button>");
});
