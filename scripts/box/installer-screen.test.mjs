import { describe, expect, it } from "vitest";
import { languageLabel } from "../../apps/server/src/guide-pages.ts";
import { qrSvg } from "../../packages/shared/src/qr.ts";
import { createInstallerState } from "./installer-policy.mjs";
import { installerScreen } from "./installer-screen.mjs";
import { installerPage } from "./installer-page.mts";
import { languages, words } from "./i18n/installer-page.mjs";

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
  expect(show("observation-invalid")).toContain(es("noReinstallUnread"));
  expect(show("disk-too-small")).not.toContain(">" + es("reinstall") + "</button>");
});

it("never names the restaurant on a phone, and gives it no Stop or Reinstall", () => {
  for (const stage of ["waitron-found", "reinstall-screen", "erase-countdown"]) {
    const returnNotice = { tag: { name: "Bar West", live: true }, reinstallBlockedBy: null };
    const html = installerPage(
      { ...initial, stage, returnNotice, showStopKey: true, remainingSeconds: 9 },
      { phone: true },
    );
    expect(html).not.toContain("Bar West");
    for (const t of languages.map(words))
      for (const text of [t("live"), t("stop") + "</button>", t("reinstall") + "</button>"])
        expect(html).not.toContain(">" + text);
    expect(html).toContain(es(stage === "erase-countdown" ? "willInstall" : "hasPublic"));
  }
});

describe("asking before the disk is left not locked", () => {
  const address = "http://192.168.1.20/";
  const code = '<div class="code"><svg';
  const buttons = (html) =>
    [
      ...html.split("<template")[0].matchAll(/<button [^>]*data-choice="([^"]+)"[^>]*>([^<]+)/g),
    ].map(([, choice, label]) => [choice, label]);
  const ask = (extra, options) =>
    installerPage({ ...initial, stage: "not-locked", notLocked: "no-tpm", ...extra }, options);

  it.each([
    ["no-tpm", "noChip"],
    ["secure-boot-off", "noSecureBoot"],
  ])("gives the reason and what it means for %s in every language", (notLocked, key) => {
    const html = ask({ notLocked });
    for (const lang of languages)
      expect(html).toContain(
        `<h1>${words(lang)(key)}</h1><p class="how">${words(lang)("stolen")}</p>`,
      );
  });

  it.each([
    ["a keyboard", { keyboardConnected: true, showStopKey: true }, {}],
    ["a mouse or touch", {}, { pointer: true }],
  ])("offers Cancel and Continue with %s, and no code", (_name, extra, options) => {
    const html = ask({ ...extra, address, network: { stage: "hotspot" } }, options);
    expect(buttons(html)).toEqual([
      ["power-off", es("cancel")],
      ["continue", es("goOn")],
    ]);
    expect(html).not.toContain(code);
    for (const key of ["goOnPhone", "goOnHotspot", "cable"]) expect(html).not.toContain(es(key));
  });

  it("without input shows the hotspot, else the address, else asks for a cable", () => {
    const hotspot = ask({ address, network: { stage: "hotspot" } });
    expect(hotspot).toContain(es("goOnHotspot"));
    expect(hotspot).toContain("Wi-Fi: Waitron-Instalar");
    expect(hotspot).toContain(qrSvg("WIFI:T:nopass;S:Waitron-Instalar;;"));
    const cable = ask({ address, network: { stage: "online" } });
    expect(cable).toContain(es("goOnPhone"));
    expect(cable).toContain(qrSvg(address));
    const neither = ask({ network: { stage: "probing" } });
    expect(neither).toContain(
      `<p class="how">${es("stolen")}</p><p class="how">${es("cable")}</p></div>`,
    );
    expect(neither).not.toContain(code);
    for (const html of [hotspot, cable]) expect(html).not.toContain(es("cable"));
    for (const key of ["goOnPhone", "goOnHotspot"]) expect(neither).not.toContain(es(key));
    for (const html of [hotspot, cable, neither]) expect(buttons(html)).toEqual([]);
  });

  it("gives a phone Continue only, in its own language, with no code", () => {
    const html = ask(
      { address, network: { stage: "hotspot" }, keyboardConnected: true, showStopKey: true },
      { phone: true, language: "eu-ES" },
    );
    expect(html).toContain('<html lang="eu-ES">');
    expect(html).toContain("<title>Waitron</title>");
    expect(buttons(html)).toEqual([["continue", words("eu-ES")("goOn")]]);
    expect(html).toContain(
      'lang="eu-ES" data-label="' + languageLabel("eu-ES") + '" aria-pressed="true"',
    );
    expect(html).not.toContain("← →");
    expect(html).not.toContain(code);
    for (const lang of languages)
      for (const key of ["cancel", "goOnPhone", "goOnHotspot", "cable"])
        expect(html).not.toContain(words(lang)(key));
  });

  it("starts in Spanish for a language it does not have, and never writes it into the page", () => {
    const html = ask({}, { phone: true, language: '"><script>x' });
    expect(html).toContain('<html lang="es-ES">');
    expect(html).not.toContain("<script>x");
  });
});
