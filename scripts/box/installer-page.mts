import {
  BOX_FORM_STYLE,
  BOX_LANGUAGES,
  languageLabel,
  renderBoxPage,
} from "../../apps/server/src/guide-pages.ts";
import { escapeHtml } from "../../apps/server/src/html-page.ts";
import { qrSvg } from "../../packages/shared/src/qr.ts";
import { dangerIconMarkup } from "../../packages/ui-core/src/danger-icon-paths.ts";
import { installerSsid } from "./installer-network.mjs";
import { words, languages } from "./i18n/installer-page.mjs";
import type { installerScreen } from "./installer-screen.mjs";

type Screen = ReturnType<typeof installerScreen>;
const choices: { code: Parameters<typeof languageLabel>[0]; label: string }[] =
  BOX_LANGUAGES.filter(({ code }) => languages.includes(code)).map(({ code, label }) => ({
    code,
    label,
  }));
if (!choices.some(({ code }) => code === "eu-ES"))
  choices.push({ code: "eu-ES", label: "Euskara" });
choices.sort((a, b) => a.code.localeCompare(b.code));
const SIGN = `.stop h1, .stop > svg { color: var(--wt-color-danger); }
.warn > svg { color: var(--wt-color-warning); }
`;
const BIG = `${BOX_FORM_STYLE}${SIGN}
body { min-height: 100vh; box-sizing: border-box; padding: 4vh 4vw; display: grid; }
main { inline-size: 100%; max-inline-size: none; padding: 5vh 5vw; display: grid; grid-template-rows: auto 1fr; }
.box-page-header { border: 0; margin: 0; padding: 0; }
.box-page-header svg { inline-size: 15vw; }
.box-languages { font-size: 1.25vw; gap: 1.6vw; align-items: center; }
.box-languages button { min-width: var(--wt-tap-min); min-height: var(--wt-tap-min); }
.box-languages kbd { font: inherit; color: var(--wt-color-text-muted); }
.screen { display: grid; grid-template-columns: 1fr auto; gap: 5vw; align-items: center; }
.screen.alone { grid-template-columns: minmax(0, 62vw); }
h1 { margin: 0; text-wrap: balance; font-size: 2.8vw; line-height: 1.25; font-weight: var(--wt-font-weight-bold); overflow-wrap: anywhere; }
.how { margin: 1.6vw 0 0; font-size: 1.7vw; line-height: 1.4; text-wrap: pretty; }
.muted { color: var(--wt-color-text-muted); }
.big { margin: 1.2vw 0 0; font-size: 5vw; line-height: 1.15; font-weight: var(--wt-font-weight-bold); font-variant-numeric: tabular-nums; }
.stop > svg, .warn > svg { inline-size: 4vw; block-size: 4vw; display: block; margin-block-end: 1vw; }
.box-form { max-width: none; font-size: 1.5vw; --wt-text-control-font-size: 1.5vw; }
.box-form.recovery-actions, .box-form .recovery-actions { margin-block-start: 2.4vw; gap: 1vw; }
.box-form button { min-height: max(var(--wt-tap-min), 4vw); padding: .8vw 2vw; margin: 0; }
.code { background: var(--wt-color-paper); border-radius: var(--wt-radius-lg); padding: .5vw; }
.code svg { display: block; inline-size: 24vw; block-size: auto; }
`;
const SMALL = `${BOX_FORM_STYLE}${SIGN}
.box-languages { flex-wrap: wrap; font-size: .8125rem; row-gap: 0; }
.box-languages button { min-width: var(--wt-tap-min); min-height: var(--wt-tap-min); }
h1 { overflow-wrap: anywhere; text-wrap: balance; }
.how { font-size: 1rem; margin: 0 0 var(--wt-space-3); }
.stop > svg, .warn > svg { inline-size: var(--wt-space-6); block-size: var(--wt-space-6); display: block; margin-block: var(--wt-space-2) 0; }
`;
const reasons: Record<string, string> = {
  "disk-none": "noDisk",
  "disk-multiple": "twoDisks",
  "disk-too-small": "smallDisk",
  "observation-invalid": "diskUnread",
  "release-signature": "badDownload",
  "release-checksum": "badDownload",
  "release-too-large": "badDownload",
  "usb-removed-early": "usbEarly",
  "boot-failed": "cannotStart",
  "installer-too-old": "oldUsb",
  "write-failed": "installFailed",
  "sequence-invalid": "stopped",
};
const warning = dangerIconMarkup("warning");

function content(s: Screen, code: string, input: boolean, phone: boolean) {
  const t = words(code);
  const h = (label: string) => `<h1>${label}</h1>`;
  const p = (label: string) => `<p class="how">${label}</p>`;
  const big = (label: string) => `<p class="big">${label}</p>`;
  const seconds = big(`${s.remainingSeconds} s`);
  const usb = s.removal === "allowed" ? p(t("usbOut")) : "";
  const actions = (buttons: string) => `<div class="box-form recovery-actions">${buttons}</div>`;
  const button = (key: string) =>
    input ? actions(`<button type="button" class="secondary">${t(key)}</button>`) : "";
  const tag = phone ? null : s.returnNotice?.tag;
  const has = h(tag ? t("has", { name: escapeHtml(tag.name) }) : t("hasPublic"));
  const stop = (label: string, detail: string) =>
    `<div class="stop">${warning}${h(label)}${p(detail)}</div>`;
  switch (s.stage) {
    case "network":
      if (s.network?.stage === "hotspot")
        return (
          h(t("waitingInternet")) +
          p(t("cableOrCode")) +
          `<p class="big" style="font-size:3vw">Wi-Fi: ${installerSsid}</p>` +
          usb
        );
      return h(t("waitingInternet")) + p(t("cable")) + usb;
    case "not-locked": {
      const goOn = `<button type="button" data-choice="continue">${t("goOn")}</button>`;
      const cancel = `<button type="button" class="secondary" data-choice="power-off">${t("cancel")}</button>`;
      const next = phone
        ? actions(goOn)
        : input
          ? actions(cancel + goOn)
          : s.network?.stage === "hotspot"
            ? p(t("goOnHotspot")) + p(`<b>Wi-Fi: ${installerSsid}</b>`)
            : s.address
              ? p(t("goOnPhone"))
              : p(t("cable"));
      const reason = s.notLocked === "no-tpm" ? "noChip" : "noSecureBoot";
      return `<div class="warn">${warning}${h(t(reason))}${p(t("stolen"))}${next}</div>`;
    }
    case "clock":
      return h(t("preparing")) + usb;
    case "downloading":
      return h(t("downloading")) + usb;
    case "download-retry":
    case "clock-retry":
      return (
        h(t(s.stage === "clock-retry" ? "clockRetry" : "downloadRetry")) + p(t("again")) + seconds
      );
    case "erase-countdown":
      return h(t(s.disk === "windows" ? "eraseWindows" : "willInstall")) + seconds + button("stop");
    case "writing":
      return h(t("installing")) + p(t("keepOn"));
    case "remove-usb":
      return h(t("installed")) + big(t("takeUsb")) + p(t("restarts"));
    case "booting":
      return p(t("restarts"));
    case "waitron-found": {
      const reason = s.returnNotice?.reinstallBlockedBy;
      const detail = p(t(reason === "disk-too-small" ? "noReinstallSmall" : "noReinstallUnread"));
      return has + p(t("startsIn")) + seconds + (reason ? detail : button("reinstall"));
    }
    case "reinstall-screen":
      return has + p((tag?.live ? t("live") + " " : "") + t("loses"));
    case "awaiting-erase-word":
      return stop(t("unknownDisk"), t("nothing"));
    case "erase-stopped":
    case "powering-off":
      return h(t("stopped")) + p(t("nothing"));
    case "refused": {
      const reason = s.stopReason!;
      const label = t(reasons[reason], { v: escapeHtml(s.releaseVersion ?? "") });
      return (
        stop(label, t(s.writingStarted ? "maybe" : "nothing")) +
        (reason === "boot-failed" ? usb : "")
      );
    }
    default:
      return h(t("preparing")) + p(t("keepUsb"));
  }
}

const controls = `<script>
{
const buttons = [...document.querySelectorAll(".box-languages button")];
const panel = document.querySelector(".screen > div");
const ownChoices = panel.querySelector("[data-choice]");
const { phone, stage } = panel.parentElement.dataset;
function focusAction() { (panel.querySelector("[data-choice=continue]") ?? panel.querySelector("button"))?.focus(); }
function choose(button) {
 button.closest("nav").setAttribute("aria-label", button.dataset.label);
 document.documentElement.lang = button.lang;
 for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
 const held = panel.contains(document.activeElement) && document.activeElement.dataset.choice;
 panel.replaceChildren(document.getElementById(button.lang).content.cloneNode(true));
 if (held) panel.querySelector("[data-choice=" + held + "]").focus();
 else if (!ownChoices) focusAction();
 try { sessionStorage.setItem("installer-language", button.lang); } catch {}
}
for (const b of buttons) b.onclick = () => choose(b);
try {
 const lang = sessionStorage.getItem("installer-language");
 const saved = buttons.find(b => b.lang === lang);
 if (saved) choose(saved);
 else if (lang && document.getElementById(lang)?.content) {
   document.documentElement.lang = lang;
   panel.replaceChildren(document.getElementById(lang).content.cloneNode(true));
 }
} catch {}
let focused;
try {
 const [page, control] = (sessionStorage.getItem("installer-focus") ?? "").split("|");
 if (page === stage) focused = document.querySelector(control);
 else sessionStorage.removeItem("installer-focus");
} catch {}
if (phone === undefined) {
 if (focused) focused.focus();
 else focusAction();
 if (ownChoices) document.addEventListener("focusin", ({ target }) => {
  const control = target.dataset.choice ? "[data-choice=" + target.dataset.choice + "]" : ".box-languages [lang=" + target.lang + "]";
  try { sessionStorage.setItem("installer-focus", stage + "|" + control); } catch {}
 });
}
function press() { document.dispatchEvent(new Event("installer-key")); }
panel.onclick = event => {
 const button = event.target.closest("button");
 if (button?.dataset.choice) document.dispatchEvent(new CustomEvent("installer-choice", { detail: button.dataset.choice }));
 else if (button) press();
};
if (ownChoices) document.addEventListener("keydown", event => {
 if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
});
if (document.querySelector(".box-languages kbd")) document.addEventListener("keydown", event => {
 const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
 if (step) {
  event.preventDefault();
  const current = buttons.findIndex(b => b.lang === document.documentElement.lang);
  const next = buttons[(current + step + buttons.length) % buttons.length];
  if (buttons.includes(document.activeElement)) next.focus();
  choose(next);
 } else if (!ownChoices && panel.querySelector("button")) {
  event.preventDefault();
  if (!event.repeat) press();
 }
});
}
</script>`;

/** `phone` is the page anyone on the network can open: it never names the venue, stops anything or
 * switches the box off. */
export function installerPage(
  screen: Screen,
  { pointer = false, phone = false, language = "es-ES" } = {},
) {
  const input = phone || screen.keyboardConnected || pointer;
  const action = !phone && (screen.showStopKey || pointer);
  const first = choices.find(({ code }) => code === language)?.code ?? "es-ES";
  const hint = screen.keyboardConnected && !phone ? '<kbd aria-hidden="true">← →</kbd>' : "";
  const header = input
    ? `<nav class="box-languages" aria-label="${languageLabel(first)}">${hint}${choices.map(({ code, label }) => `<button type="button" lang="${code}" data-label="${languageLabel(code)}" aria-pressed="${code === first}">${label}</button>`).join("")}</nav>`
    : "";
  const asking = screen.stage === "not-locked";
  const hotspot = screen.network?.stage === "hotspot";
  const link =
    phone || (asking && action)
      ? null
      : hotspot
        ? "WIFI:T:nopass;S:" + installerSsid + ";;"
        : asking
          ? screen.address
          : null;
  const qr = link ? `<div class="code">${qrSvg(link)}</div>` : "";
  const body = `<div class="screen${qr ? "" : " alone"}" data-stage="${screen.stage}"${phone ? " data-phone" : ""}><div>${content(screen, first, action, phone)}</div>${qr}</div>`;
  const bodyEnd =
    choices
      .map(
        ({ code }) => `<template id="${code}">${content(screen, code, action, phone)}</template>`,
      )
      .join("") + controls;
  return renderBoxPage(first, "Waitron", body, phone ? SMALL : BIG, {
    documentTitle: "Waitron",
    savedTheme: false,
    header,
    bodyEnd,
  });
}
