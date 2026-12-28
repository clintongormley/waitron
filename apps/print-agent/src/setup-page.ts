import { getConnInfo } from "@hono/node-server/conninfo";
import type { AgentSetupSnapshot, AgentStatus } from "@waitron/print-agent";
import { Hono, type Context } from "hono";
import {
  FALLBACK_LOCALE,
  matchLocale,
  outputLanguage,
  parseAcceptLanguage,
  SUPPORTED_LOCALE_CODES,
} from "@waitron/shared";
import { isIP } from "node:net";
import type { BluetoothAvailability } from "./bluetooth-availability.js";
import { setupPageWords, type SetupPageWords } from "./i18n/setup-page.js";

function wordsFor(c: Context): SetupPageWords {
  c.header("Vary", "Accept-Language");
  const locale: string = matchLocale(
    parseAcceptLanguage(c.req.header("Accept-Language")),
    SUPPORTED_LOCALE_CODES,
    FALLBACK_LOCALE,
  );
  return setupPageWords[locale === "eu-ES" ? locale : outputLanguage(locale)];
}

export interface SetupDeps {
  snapshot: () => Promise<AgentSetupSnapshot>;
  configure: (input: { serverUrl: string; name: string }) => Promise<boolean>;
  beginNetworkReset: () => Promise<boolean>;
  cancelNetworkReset: () => Promise<boolean>;
  /** True when `WAITRON_PRINT_AGENT_SERVER_URL` pins the address: the form is read-only and POST is refused. */
  envLocked: boolean;
  defaultName: string;
  now: () => number;
  bluetooth?: () => BluetoothAvailability | undefined;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normaliseOrigin(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function peerAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

function isLoopback(address: string | undefined): boolean {
  if (address === undefined) return false;
  const withoutZone = address.split("%", 1)[0]!;
  if (withoutZone === "::1") return true;
  const ipv4 = withoutZone.toLowerCase().startsWith("::ffff:")
    ? withoutZone.slice("::ffff:".length)
    : withoutZone;
  return isIP(ipv4) === 4 && ipv4.split(".")[0] === "127";
}

function networkRefused(snapshot: AgentSetupSnapshot, c: Context): boolean {
  return snapshot.joined && !snapshot.outOfTouch && !isLoopback(peerAddress(c));
}

function section(inner: string): string {
  return `<div class="agent-section">${inner}</div>`;
}

// Compare the standalone stylesheet and logo with the box shell in scripts/guide-page-tokens.test.ts.
const PAGE_STYLE = `:root {
color-scheme: light dark;
--wt-color-bg: light-dark(#f7f7f8, #101216);
--wt-color-surface: light-dark(#ffffff, #191c22);
--wt-color-border: light-dark(#d6d9e0, #333945);
--wt-color-text: light-dark(#231f20, #eceef2);
--wt-color-text-muted: light-dark(#626366, #a1a7b3);
--wt-color-primary: light-dark(#007392, #71cfeb);
--wt-color-focus: light-dark(#007392, #71cfeb);
--wt-color-on-primary: light-dark(#ffffff, #001016);
--wt-color-primary-hover: light-dark(#09607a, #8ae2fd);
--wt-color-danger: light-dark(#b3261e, #ff7f73);
--wt-color-field-fill: light-dark(#edf5f8, #24313a);
--wt-color-field-underline: light-dark(#7c9097, #647c84);
--wt-color-field-value: light-dark(#231f20, #eceef2);
--wt-space-1: 4px;
--wt-space-2: 8px;
--wt-space-3: 12px;
--wt-space-4: 16px;
--wt-space-5: 24px;
--wt-space-6: 32px;
--wt-radius-md: 8px;
--wt-radius-lg: 16px;
--wt-state-outline: 2px solid var(--wt-color-focus);
--wt-focus-ring: var(--pointer-focus-ring, var(--wt-state-outline));
--wt-focus-offset: 2px;
--wt-tap-min: 44px;
--wt-field-line-width: 1px;
--wt-field-line-width-active: 2px;
--wt-field-max-width: none;
--wt-form-max-width: 576px;
--wt-font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
--wt-font-size-sm: 12px;
--wt-font-size-md: 14px;
--wt-font-size-lg: 18px;
--wt-font-size-xl: 22px;
--wt-font-weight-bold: 600;
--wt-text-control-font-size: max(16px, 1em, var(--wt-font-size-md));
--wt-field-text-font-size-fine: max(1em, var(--wt-font-size-md));
}
body {
margin: 0;
padding: var(--wt-space-5) var(--wt-space-4);
background: var(--wt-color-bg);
color: var(--wt-color-text);
font-family: var(--wt-font-family);
font-size: var(--wt-font-size-md);
line-height: 1.5;
}
main {
box-sizing: border-box;
max-inline-size: 720px;
margin-inline: auto;
padding: var(--wt-space-5) var(--wt-space-6) var(--wt-space-6);
background: var(--wt-color-surface);
border: 1px solid var(--wt-color-border);
border-radius: var(--wt-radius-lg);
}
.box-page-header {
margin-block-end: var(--wt-space-2);
padding-block-end: var(--wt-space-4);
border-block-end: 1px solid var(--wt-color-border);
}
.box-page-header svg { display: block; inline-size: 224px; max-inline-size: 100%; block-size: auto; }
h1 { font-size: var(--wt-font-size-xl); margin: var(--wt-space-2) 0 var(--wt-space-4); }
h2 { font-size: var(--wt-font-size-lg); margin: 0 0 var(--wt-space-2); }
p, dd { overflow-wrap: anywhere; }
.agent-section { margin-block-start: var(--wt-space-5); }
.muted { color: var(--wt-color-text-muted); }
#serverUrl-error { color: var(--wt-color-danger); font-size: var(--wt-font-size-sm); margin: var(--wt-space-1) 0 0; }
dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: var(--wt-space-2) var(--wt-space-4); margin: 0; }
dt { color: var(--wt-color-text-muted); }
dd { margin: 0; }
@media (max-width: 480px) {
body { padding: var(--wt-space-2); }
main { padding: var(--wt-space-4); border-radius: var(--wt-radius-md); }
main > form:last-child, .agent-section:last-child > form:last-child { margin-block-end: var(--wt-space-5); }
dl { grid-template-columns: minmax(0, 1fr); }
dd:not(:last-child) { margin-block-end: var(--wt-space-2); }
}
form { max-inline-size: var(--wt-form-max-width); }
label { display: block; margin: var(--wt-space-4) 0 var(--wt-space-1); font-size: var(--wt-font-size-sm); color: var(--wt-color-text-muted); }
input { box-sizing: border-box; inline-size: 100%; min-height: var(--wt-tap-min); padding: var(--wt-space-2) var(--wt-space-3); border: 0; border-radius: var(--wt-radius-md) var(--wt-radius-md) 0 0; background: var(--wt-color-field-fill); color: var(--wt-color-field-value); box-shadow: inset 0 calc(-1 * var(--wt-field-line-width)) 0 var(--wt-color-field-underline); font: inherit; font-size: var(--wt-text-control-font-size); }
input::placeholder { color: var(--wt-color-text-muted); opacity: 1; }
label .required, label:has(+ input[aria-invalid="true"]) { color: var(--wt-color-danger); }
input[aria-invalid="true"] { box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-danger); }
@media (pointer: fine) { input { font-size: var(--wt-field-text-font-size-fine); } }
input:focus-visible, button:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
button { min-width: var(--wt-tap-min); min-height: var(--wt-tap-min); margin-block-start: var(--wt-space-4); padding: var(--wt-space-2) var(--wt-space-4); border: 0; border-radius: var(--wt-radius-md); background: var(--wt-color-primary); color: var(--wt-color-on-primary); font: inherit; font-weight: var(--wt-font-weight-bold); cursor: pointer; }
button:hover { background: var(--wt-color-primary-hover); }
button.secondary { background: var(--wt-color-surface); color: var(--wt-color-text); border: var(--wt-field-line-width) solid var(--wt-color-border); }
button.secondary:hover { border-color: var(--wt-color-primary); }

  .form-message {
    --form-message-text: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    --form-message-sign: calc(1.25 * var(--form-message-text));
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    width: 100%;
    max-width: var(--wt-field-max-width);
    margin: var(--wt-form-message-margin, var(--wt-space-4) 0 var(--wt-space-3));
    color: var(--wt-color-danger);
    font-size: var(--form-message-text);
    font-weight: var(--wt-font-weight-bold);
    /* 1.35, to a whole pixel, so the line's height is whole and what scrolls past it lands on
       whole pixels. */
    line-height: round(up, calc(1.35 * var(--form-message-text)), 1px);
    text-align: start;
    text-wrap: pretty;
  }
  .form-message > [data-danger-icon] {
    flex: none;
    width: var(--form-message-sign);
    height: var(--form-message-sign);
    margin-block-start: max(0px, (1lh - var(--form-message-sign)) / 2);
  }
  .form-message > span {
    overflow-wrap: anywhere;
  }
  .form-message a {
    display: inline-block;
    overflow-wrap: anywhere;
  }
.form-message + form > button:first-child { margin-block-start: 0; }
.form-message:last-child { margin-block-end: 0; }
@media (forced-colors: active) {
input { border-bottom: var(--wt-field-line-width) solid CanvasText; }
input[aria-invalid="true"] { border-bottom-width: var(--wt-field-line-width-active); }
button { border: var(--wt-field-line-width) solid ButtonText; }
}`;

const PAGE_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="162.1 655.9 244.2 30.5" width="208" height="26" aria-hidden="true"><g fill="currentColor"><path d="M187,662.9l-3.3,8.1-5.2-13.3c-.6-1.1-1.5-1.8-3.6-1.8h-12.8s0,1.6,0,1.6c0,0,4.1,0,5.4,3.1,1,2.5,10.1,25.7,10.1,25.7h9.3c2.2-.2,3.6-1.2,4.5-3.5l1.8-4.5c-2.4-6-6.1-15.5-6.1-15.5Z"/><polygon points="261.9 686 266 686 273.1 670.2 280.2 686 284.3 686 273.2 660.6 261.9 686"/><rect x="290.4" y="661.4" width="4.1" height="24.5"/><polygon points="301.4 665.2 310.2 665.2 310.2 686 314.3 686 314.3 665.2 323.9 665.2 323.9 661.5 301.4 661.5 301.4 665.2"/><path d="M350.1,671.2v-4.3c0-3.3-2.4-5.4-6.1-5.4h-13.2v24.5h4.1v-9.7s5.4,0,5.4,0l6,9.8h4.8l-6-9.8c2.9-.2,5-2.3,5-5ZM344.6,672.5c-1.5,0-9.7,0-9.7,0v-7.2h9.1c1.7,0,2,.7,2,1.7v4.3c0,.3-.1,1.3-1.4,1.3Z"/><path d="M372.9,661.4h-7.5c-3.5,0-5.8,2.4-5.8,6v12.6c0,4.5,3.5,6.1,6.5,6.1h6.5c3.5,0,6-2.4,6-5.9v-12.8c0-3.7-2.2-6-5.7-6ZM363.6,667.4c0-1.7,1.3-2.2,2.1-2.2h6.7c.7,0,2.1.4,2.1,2.2v12.8c0,.5-.3,2.2-2,2.2h-6.4c-2.5,0-2.5-1.6-2.5-2.3v-12.6Z"/><polygon points="402.2 661.4 402.2 676.3 387.8 661.2 387.8 686 391.9 686 391.9 671.4 406.3 686.3 406.3 661.4 402.2 661.4"/><polygon points="250.5 676.7 243.2 661.2 235.8 676.7 228.7 661.5 224.6 661.5 235.7 686.2 243.1 670.5 250.4 686.2 261.8 661.4 257.7 661.4 250.5 676.7"/></g><polygon class="wt-logo-sky" fill="#71cfeb" points="199.3 662.9 196.5 656 189.8 656 187 662.9 193.1 678.3 199.3 662.9"/><path class="wt-logo-teal" fill="#007392" d="M208.6,656l-6,15.2-3.3-8.2-6.1,15.4c.8,2.1,1.5,3.8,1.8,4.4.9,2.3,2.3,3.4,4.5,3.6h9.3s12.1-30.4,12.1-30.4h-12.2Z"/></svg>`;

type Refusal = "alreadyJoined" | "resetUnavailable" | "noReset";

function formLine(words: string): string {
  return `<p class="form-message" role="alert"><svg data-danger-icon viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 21h20L12 3ZM12 9v5m0 3h.01"/></svg><span>${escapeHtml(words)}</span></p>`;
}

const REFUSAL_SCRIPT = `<script>
history.replaceState(null, "", "/");
function clearRefusal() { document.querySelector(".form-message")?.remove(); }
document.addEventListener("input", clearRefusal);
document.addEventListener("submit", clearRefusal);
</script>`;

function layout(body: string, words: SetupPageWords, script = ""): string {
  return `<!doctype html>
<html lang="${words.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${words.title}</title>
<style>${PAGE_STYLE}</style>
</head>
<body><main>
<header class="box-page-header">${PAGE_LOGO}</header>
<h1>${words.title}</h1>
${body}
</main>${script}</body>
</html>`;
}

function formCard(
  deps: SetupDeps,
  savedUrl: string,
  words: SetupPageWords,
  invalid = false,
  line = "",
  name = deps.defaultName,
): string {
  if (deps.envLocked) {
    return `<p>${words.addressFixed}</p>
<dl><dt lang="${words.lang}">${words.addressLabel}</dt><dd>${escapeHtml(savedUrl)}</dd></dl>${line}`;
  }
  const explain = invalid && savedUrl !== "";
  return `<p>${words.addressPrompt}</p>${line}
<form method="post" action="/setup" novalidate>
  <label for="serverUrl" lang="${words.lang}">${words.addressLabel} <span class="required" aria-hidden="true">*</span></label>
  <input id="serverUrl" name="serverUrl" type="url" placeholder="https://box.local" value="${escapeHtml(savedUrl)}" required${invalid ? ' autofocus aria-invalid="true"' : ""}${explain ? ' aria-describedby="serverUrl-error"' : ""}>
  ${explain ? `<p id="serverUrl-error">${words.invalidAddress}</p>` : ""}
  <label for="name">${words.name}</label>
  <input id="name" name="name" type="text" value="${escapeHtml(name)}">
  <button type="submit">${words.save}</button>
</form>`;
}

function connectionCard(status: AgentStatus, words: SetupPageWords): string {
  const server = escapeHtml(status.current ?? status.serverUrl ?? words.box);
  switch (status.phase) {
    case "unconfigured":
      return `<p>${words.checking}</p>`;
    case "pending": {
      const body =
        status.verificationCode !== undefined
          ? `<p>${words.verification} <strong>${escapeHtml(status.verificationCode)}</strong></p>
<p class="muted">${words.matchCode}</p>`
          : `<p>${words.waiting}</p>`;
      return body;
    }
    case "pairing_closed":
      return `<p>${words.pairingClosed}</p>`;
    case "running": {
      const lastJob =
        status.lastJobAt !== undefined ? new Date(status.lastJobAt).toISOString() : words.noJobs;
      const lastError =
        status.lastError !== undefined
          ? `<dt>${words.lastError}</dt><dd>${escapeHtml(status.lastError)}</dd>`
          : "";
      return `<p>${words.connected}</p>
<dl>
<dt>${words.following}</dt><dd>${server}</dd>
<dt>${words.lastJob}</dt><dd>${escapeHtml(lastJob)}</dd>
${lastError}
</dl>`;
    }
    case "unauthorized":
      return `<p>${words.unauthorized}</p>`;
    case "unreachable": {
      const detail =
        status.lastError !== undefined
          ? `<p class="muted">${escapeHtml(status.lastError)}</p>`
          : "";
      return `<p>${words.cannotReach(server)}</p>${detail}`;
    }
    case "spare_box":
      return `<p>${words.spare}</p>`;
  }
}

function countdown(resetAt: number, now: number): string {
  const remainingSeconds = Math.max(0, Math.ceil((resetAt - now) / 1_000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = String(remainingSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function resetCard(
  snapshot: AgentSetupSnapshot,
  now: number,
  words: SetupPageWords,
  line: string,
): string {
  if (snapshot.resetAt === undefined) {
    return `<h2>${words.resetTitle}</h2>
<p>${words.resetExplanation}</p>
${line}<form method="post" action="/network/reset"><button type="submit">${words.joinNetwork}</button></form>`;
  }
  return `<h2>${words.resetPending}</h2>
<p>${words.resetting(countdown(snapshot.resetAt, now))}</p>
${line}<form method="post" action="/network/reset/cancel"><button class="secondary" type="submit">${words.cancelReset}</button></form>`;
}

function bluetoothCard(
  bluetooth: BluetoothAvailability | undefined,
  words: SetupPageWords,
): string {
  if (bluetooth === undefined || bluetooth.available) return "";
  return section(`<h2>Bluetooth</h2>
<p>${words.bluetoothUnavailable} ${words.bluetoothReason[bluetooth.reason]}</p>`);
}

function renderRoot(
  deps: SetupDeps,
  snapshot: AgentSetupSnapshot,
  words: SetupPageWords,
  refusal?: Refusal,
): string {
  const sections: string[] = [];
  const connectedCard = snapshot.joined || snapshot.status.phase !== "unconfigured";
  if (connectedCard) sections.push(connectionCard(snapshot.status, words));

  // The spare is not lost, and a reset would make it forget its approval for nothing.
  const offerReset =
    snapshot.joined &&
    snapshot.outOfTouch &&
    (snapshot.status.phase !== "spare_box" || snapshot.resetAt !== undefined);
  const besideButton =
    offerReset && refusal === (snapshot.resetAt === undefined ? "resetUnavailable" : "noReset");
  const line =
    refusal === undefined ? "" : formLine(besideButton ? words.requestFailed : words[refusal]);
  if (connectedCard && !besideButton) sections.push(line);
  if (!snapshot.joined) {
    const form = formCard(
      deps,
      snapshot.config?.serverUrl ?? "",
      words,
      false,
      connectedCard ? "" : line,
    );
    sections.push(connectedCard ? section(form) : form);
  } else if (offerReset) {
    sections.push(section(resetCard(snapshot, deps.now(), words, besideButton ? line : "")));
  }
  sections.push(bluetoothCard(deps.bluetooth?.(), words));
  return layout(sections.join(""), words, refusal === undefined ? "" : REFUSAL_SCRIPT);
}

function refused(
  c: Context,
  deps: SetupDeps,
  snapshot: AgentSetupSnapshot,
  words: SetupPageWords,
  reason: Refusal,
) {
  if (networkRefused(snapshot, c)) return c.text(words.networkRefused, 403);
  return c.html(renderRoot(deps, snapshot, words, reason), 409);
}

export function createSetupApp(deps: SetupDeps): Hono {
  const app = new Hono();

  app.get("/", async (c) => {
    const snapshot = await deps.snapshot();
    const words = wordsFor(c);
    if (networkRefused(snapshot, c)) return c.text(words.networkRefused, 403);
    return c.html(renderRoot(deps, snapshot, words));
  });

  app.post("/setup", async (c) => {
    const snapshot = await deps.snapshot();
    const words = wordsFor(c);
    if (networkRefused(snapshot, c)) return c.text(words.networkRefused, 403);
    if (snapshot.joined) return refused(c, deps, snapshot, words, "alreadyJoined");
    if (deps.envLocked) {
      return c.text(words.addressReadOnly, 405);
    }
    const form = await c.req.parseBody();
    const rawUrl = typeof form.serverUrl === "string" ? form.serverUrl.trim() : "";
    const rawName = typeof form.name === "string" ? form.name.trim() : "";
    const origin = normaliseOrigin(rawUrl);
    if (origin === null) {
      return c.html(
        layout(
          formCard(deps, rawUrl, words, true, "", rawName) +
            bluetoothCard(deps.bluetooth?.(), words),
          words,
        ),
        400,
      );
    }
    const configured = await deps.configure({
      serverUrl: origin,
      name: rawName === "" ? deps.defaultName : rawName,
    });
    if (!configured) return refused(c, deps, await deps.snapshot(), words, "alreadyJoined");
    return c.redirect("/", 303);
  });

  app.post("/network/reset", async (c) => {
    const snapshot = await deps.snapshot();
    const words = wordsFor(c);
    if (networkRefused(snapshot, c)) return c.text(words.networkRefused, 403);
    if (
      !snapshot.joined ||
      !snapshot.outOfTouch ||
      snapshot.resetAt !== undefined ||
      snapshot.status.phase === "spare_box"
    ) {
      return refused(c, deps, snapshot, words, "resetUnavailable");
    }
    if (!(await deps.beginNetworkReset())) {
      return refused(c, deps, await deps.snapshot(), words, "resetUnavailable");
    }
    return c.redirect("/", 303);
  });

  app.post("/network/reset/cancel", async (c) => {
    const snapshot = await deps.snapshot();
    const words = wordsFor(c);
    if (networkRefused(snapshot, c)) return c.text(words.networkRefused, 403);
    if (!snapshot.joined || snapshot.resetAt === undefined) {
      return refused(c, deps, snapshot, words, "noReset");
    }
    if (!(await deps.cancelNetworkReset())) {
      return refused(c, deps, await deps.snapshot(), words, "noReset");
    }
    return c.redirect("/", 303);
  });

  app.get("/status.json", async (c) => {
    const snapshot = await deps.snapshot();
    if (networkRefused(snapshot, c)) return c.text(setupPageWords.en.networkRefused, 403);
    const bluetooth = deps.bluetooth?.();
    return c.json(bluetooth === undefined ? snapshot.status : { ...snapshot.status, bluetooth });
  });

  return app;
}
