import { BOX_PAGE_DISCLOSURE_STYLE } from "./box-page-disclosure-style.js";
import { PAGE_THEME_SCRIPT, PAGE_THEME_STYLE } from "./page-theme.js";
import { resolveLoginLocale } from "./login-locale.js";
import { CONNECTION_TEXT, CONNECTION_DEVICE_ES } from "./connection-bootstrap-strings.js";
import { TOUCH_FIRST_CONDITION } from "./detect-device.js";
import { DEVICE_HELP, DEVICE_ORDER, type DeviceId } from "./trust-page-devices.js";
import { DECLARATION_LINK_WORDS } from "./i18n/declaration-page.js";
import { CERTIFICATE_WORDS, NOT_SET_UP_WORDS } from "./i18n/trust-page.js";
import { TRUST_PAGE_LOGO_SVG } from "./trust-page-logo.js";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import type { TrustPageInput } from "./trust-page.js";

function escape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function connectionLocale(language: string | undefined): "en" | "es" {
  return resolveLoginLocale(language, "en-GB").startsWith("es") ? "es" : "en";
}

// The public page cannot fetch app assets before certificate trust has been established.
const STYLE = `
:root {
color-scheme: light dark;
--wt-color-bg: light-dark(#f7f7f8, #101216);
--wt-color-text: light-dark(#231f20, #eceef2);
--wt-color-text-muted: light-dark(#626366, #a1a7b3);
--wt-color-primary: light-dark(#007392, #71cfeb);
--wt-color-on-primary: light-dark(#ffffff, #001016);
--wt-color-primary-text: light-dark(#007392, #71cfeb);
--wt-color-danger: light-dark(#b3261e, #ff7f73);
--wt-color-border: light-dark(#d6d9e0, #333945);
--wt-color-focus: light-dark(#007392, #71cfeb);
--wt-space-1: 4px; --wt-space-2: 8px; --wt-space-3: 12px; --wt-space-4: 16px; --wt-space-5: 24px; --wt-space-6: 32px;
--wt-radius-md: 8px;
--wt-font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
--wt-font-size-md: 14px; --wt-font-size-lg: 18px; --wt-font-size-xl: 22px;
}
${PAGE_THEME_STYLE}
body { margin: 0; background: var(--wt-color-bg); color: var(--wt-color-text); font: var(--wt-font-size-md)/1.6 var(--wt-font-family); }
main { max-width: 680px; margin: auto; padding: var(--wt-space-5) var(--wt-space-4) var(--wt-space-6); }
h1 { font-size: var(--wt-font-size-xl); line-height: 1.3; }
h2 { font-size: var(--wt-font-size-lg); }
section { margin-block: var(--wt-space-6); }
a { color: var(--wt-color-primary-text); overflow-wrap: anywhere; }
.logo svg { width: auto; height: 26px; }
nav { display: flex; gap: var(--wt-space-4); margin-block: var(--wt-space-4); }
button, .button { display: inline-block; box-sizing: border-box; max-width: 100%; border: 0; border-radius: var(--wt-radius-md); padding: var(--wt-space-3) var(--wt-space-4); background: var(--wt-color-primary); color: var(--wt-color-on-primary); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
button:disabled { cursor: wait; }
details { border: 1px solid var(--wt-color-border); border-radius: var(--wt-radius-md); padding-inline: var(--wt-space-4); margin-block: var(--wt-space-3); }
${BOX_PAGE_DISCLOSURE_STYLE}
li { margin-block: var(--wt-space-2); }
.note { color: var(--wt-color-text-muted); }
#connection-choices { display: flex; flex-wrap: wrap; gap: var(--wt-space-3); }
.secondary { background: var(--wt-color-border); color: var(--wt-color-text); }
#connection-error { color: var(--wt-color-danger); }
.warning-words { color: var(--wt-color-danger); font-weight: 600; }
#connection-fingerprint, [data-previous-fingerprint], [data-previous-thumbprint] { overflow-wrap: anywhere; }
:focus-visible { outline: 2px solid var(--wt-color-focus); outline-offset: var(--wt-space-1); }
[hidden] { display: none !important; }
`;

function helpOrder(device: DeviceId | "unknown"): DeviceId[] {
  if (device === "unknown") return [...DEVICE_ORDER];
  return [device, ...DEVICE_ORDER.filter((id) => id !== device)];
}

/** Puts the help in the order and open state rendered for Android. */
const TOUCH_HELP_SCRIPT = `
if (${TOUCH_FIRST_CONDITION}) for (const id of ${JSON.stringify(helpOrder("android"))}) {
  const details = document.querySelector('[data-device="' + id + '"]');
  details.open = id === "android";
  document.getElementById("connection-help").append(details);
}`;

export function renderConnectionPage(
  input: TrustPageInput & { connection: NonNullable<TrustPageInput["connection"]> },
): string {
  const locale = input.locale ?? "en";
  const words = CONNECTION_TEXT[locale];
  const labels = CERTIFICATE_WORDS[locale];
  const status = input.connection;
  const recoveryLocale = locale === "es" ? "es-ES" : "en-GB";
  const operator = status.repairAllowed === false;
  const retry = status.continuationRequired === true;
  const ready = status.state === "healthy" && !operator;
  const elsewhere = !operator && status.serverOnly === true && (!ready || retry);
  const repairOffered = !ready && !operator && !elsewhere;
  const freeSpace =
    status.storageFreeBytes === undefined
      ? ""
      : `<section data-storage-warning role="status"><h2>${words.spaceLow}</h2><p>${escape(RECOVERY_PAGE_WORDS[recoveryLocale].freeSpace(`${new Intl.NumberFormat(recoveryLocale, { maximumFractionDigits: 1 }).format(status.storageFreeBytes / 1_000_000)} MB`).join(": "))}</p><p>${words.spaceAction.replace("{retry}", repairOffered ? words.spaceRetry : words.spaceCheckAgain)}</p></section>`;
  const hidden = (visible: boolean) => (visible ? "" : " hidden");
  const help = locale === "es" ? CONNECTION_DEVICE_ES : DEVICE_HELP;
  const previous = status.previousCertificate;
  const details = helpOrder(input.device)
    .map((id) => {
      const entry = help[id];
      return `<details data-device="${id}"${id === input.device ? " open" : ""}><summary>${entry.summary}</summary>
    <div data-removal${hidden(Boolean(previous))}><p>${labels.match}</p>
    <p>${labels.shared}</p>
    <p>${labels.previous}<br />
    <span data-previous-name>${escape(previous?.name ?? "")}</span> <code data-previous-fingerprint>${escape(previous?.fingerprint ?? "")}</code></p>
    ${id === "windows" ? `<p>${labels.thumbprint} <code data-previous-thumbprint>${escape(previous?.thumbprint ?? "")}</code></p>` : ""}
    <ul>${entry.removal.map((line) => `<li>${line}</li>`).join("")}</ul></div>
    <ol>${entry.install.map((line) => `<li>${line}</li>`).join("")}</ol>
    ${(entry.notes ?? []).map((line) => `<p class="note">${line}</p>`).join("")}</details>`;
    })
    .join("");
  const safeWords = JSON.stringify(words).replaceAll("<", "\\u003c");
  const script = `${input.device === "linux" ? TOUCH_HELP_SCRIPT : ""}
const words = ${safeWords};
const button = document.getElementById("connection-repair") ?? document.getElementById("connection-reconnect");
let healthy = ${ready};
let continuationRequired = ${retry};
let publicCertificateUrl;
const retainCertificate = (pem) => {
  if (typeof pem !== "string") return;
  if (publicCertificateUrl) URL.revokeObjectURL(publicCertificateUrl);
  publicCertificateUrl = URL.createObjectURL(new Blob([pem], { type: "application/x-x509-ca-cert" }));
  document.getElementById("connection-certificate").href = publicCertificateUrl;
};
retainCertificate(${JSON.stringify(input.caCertificate ?? null).replaceAll("<", "\\u003c")});
const status = document.getElementById("connection-status");
const error = document.getElementById("connection-error");
const check = document.getElementById("connection-check");
const stop = document.getElementById("connection-stop");
if (button) button.hidden = false;
check.hidden = false;
stop.hidden = false;
check.addEventListener("click", () => { location.reload(); });
stop.addEventListener("click", () => {
  document.getElementById("connection-work").hidden = true;
  stop.hidden = true;
  error.textContent = "";
  status.textContent = words.stopped;
  status.focus();
});
button?.addEventListener("click", async () => {
  if (button.disabled) return;
  button.disabled = true;
  check.disabled = true;
  stop.disabled = true;
  status.textContent = words.busy;
  error.textContent = "";
  try {
    const continuing = healthy && continuationRequired;
    const response = await fetch(continuing ? "/setup-api/connection/continue" : "/setup-api/connection/repair", { method: "POST", credentials: "omit", redirect: "error", cache: "no-store" });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (continuing) {
      if (result.restarting !== true) throw new Error();
      document.getElementById("connection-continue").hidden = false;
      button.hidden = true;
      status.textContent = words.open;
      status.focus();
      return;
    }
    if (result.state !== "healthy" || !["retained", "new-required"].includes(result.trust) || result.caAvailable !== true) throw new Error();
    healthy = true;
    continuationRequired = result.continuationRequired === true;
    retainCertificate(result.caCertificate);
    const newTrust = result.trust === "new-required";
    document.getElementById("trust-retained").hidden = newTrust;
    document.getElementById("trust-new").hidden = !newTrust;
    const previous = result.previousCertificate;
    document.getElementById("connection-identity-unavailable").hidden = !newTrust || Boolean(previous);
    document.querySelectorAll("[data-removal]").forEach((node) => {
      node.hidden = !previous;
      if (!previous) return;
      node.querySelector("[data-previous-name]").textContent = previous.name;
      node.querySelector("[data-previous-fingerprint]").textContent = previous.fingerprint;
      const thumbprint = node.querySelector("[data-previous-thumbprint]");
      if (thumbprint) thumbprint.textContent = previous.thumbprint;
    });
    document.getElementById("connection-download").hidden = false;
    document.getElementById("connection-help").hidden = false;
    document.getElementById("connection-continue").hidden = continuationRequired;
    document.getElementById("connection-certificate-name").textContent = typeof result.certificateName === "string" ? result.certificateName : "";
    document.getElementById("connection-fingerprint").textContent = typeof result.fingerprint === "string" ? result.fingerprint : "";
    status.textContent = continuationRequired ? words.certificateReady : words.ready;
    button.hidden = !continuationRequired;
    if (continuationRequired) {
      button.id = "connection-reconnect";
      button.textContent = words.reconnect;
      document.getElementById("connection-actions").prepend(button);
    }
    status.focus();
  } catch {
    error.textContent = words.failed;
    status.textContent = healthy && continuationRequired ? words.certificateReady : words.needed;
  } finally { button.disabled = false; check.disabled = false; stop.disabled = false; }
});`;
  return `<!doctype html><html lang="${locale}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Waitron — ${words.title}</title>
<style>${STYLE}</style>
<script>${PAGE_THEME_SCRIPT}</script>
</head><body data-connection-state="${status.state}"><main>
<div class="logo">${TRUST_PAGE_LOGO_SVG}</div>
<nav aria-label="${words.language}"><a href="?lang=en" lang="en"${locale === "en" ? ' aria-current="page"' : ""}>${CONNECTION_TEXT.en.languageName}</a><a href="?lang=es" lang="es"${locale === "es" ? ' aria-current="page"' : ""}>${CONNECTION_TEXT.es.languageName}</a></nav>
<h1>${words.title}</h1>${freeSpace}<p>${words.intro}</p><p class="note">${words.publicOnly}</p>
<p id="connection-status" role="status" tabindex="-1">${operator ? words.operator : elsewhere ? words.serverOnly : ready ? (retry ? words.certificateReady : words.ready) : status.state === "refused" ? words.failed : words.needed}</p>
<p id="connection-error" role="alert"></p>
<noscript><p>${words.javascript}</p></noscript>
<div id="connection-work">
${repairOffered ? `<button id="connection-repair" type="button" hidden>${words.repair}</button>` : ""}
<section${hidden(!operator)}><div id="trust-retained"${hidden(status.trust === "retained")}><h2>${words.retained}</h2><p>${words.retainedHelp}</p></div>
<div id="trust-new"${hidden(status.trust === "new-required")}><h2>${words.newTrust}</h2><p>${words.newTrustHelp}</p></div>
<div id="connection-download"${hidden(status.caAvailable)}>${input.notSetUp ? `<p class="warning-words">${escape(NOT_SET_UP_WORDS[locale])}</p>` : ""}<p id="connection-identity-unavailable"${hidden(status.trust === "new-required" && !previous)}>${labels.unavailable}</p><p><a id="connection-certificate" class="button" href="${escape(input.caDownloadPath)}" download="waitron-ca.crt">${words.download}</a></p><p class="note">${words.downloadHelp}</p><p>${labels.current}<br /><span id="connection-certificate-name">${escape(status.certificateName ?? "")}</span> <code id="connection-fingerprint">${escape(status.fingerprint ?? "")}</code></p></div>
<div id="connection-help"${hidden(status.caAvailable)}><h2>${words.install}</h2><p class="note">${words.managed}</p>${details}</div></section>
<section id="connection-actions">${ready && retry && !operator && !elsewhere ? `<button id="connection-reconnect" type="button" hidden>${words.reconnect}</button>` : ""}<p>${words.warning}</p><a id="connection-continue" class="button" href="${escape(input.httpsUrl)}" target="_blank" rel="noopener noreferrer"${hidden((ready && !retry) || operator)}>${words.continue}</a><ul>${input.reachUrls.map((url) => `<li><a href="${escape(url)}">${escape(url)}</a></li>`).join("")}</ul></section>
</div>
<p id="connection-choice-help" class="note">${words.choiceHelp}</p>
<div id="connection-choices"><button id="connection-check" class="secondary" type="button" hidden>${words.check}</button>
<button id="connection-stop" class="secondary" type="button" hidden>${words.stop}</button></div>
<p class="note"><a href="/legal/declaration" lang="es">${escape(DECLARATION_LINK_WORDS.title)}</a></p>
</main><script>${script}</script></body></html>`;
}
