import { getConnInfo } from "@hono/node-server/conninfo";
import type {
  AgentPhase,
  AgentSetupSnapshot,
  AgentStatus,
  BluetoothUnavailableReason,
} from "@waitron/print-agent";
import { Hono, type Context } from "hono";
import { languageDetector } from "hono/language";
import { isIP } from "node:net";
import type { BluetoothAvailability } from "./bluetooth-availability.js";
import { addressLabels } from "./i18n/address-label.js";

const addressLanguage = languageDetector({
  supportedLanguages: ["en", "es"],
  order: ["header"],
  caches: [],
});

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
--wt-focus-ring: 2px solid var(--wt-color-focus);
--wt-focus-offset: 2px;
--wt-tap-min: 44px;
--wt-field-line-width: 1px;
--wt-field-line-width-active: 2px;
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
label:has(+ input[aria-invalid="true"]) { color: var(--wt-color-danger); }
input[aria-invalid="true"] { box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-danger); }
@media (pointer: fine) { input { font-size: var(--wt-field-text-font-size-fine); } }
input:focus-visible, button:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
button { min-width: var(--wt-tap-min); min-height: var(--wt-tap-min); margin-block-start: var(--wt-space-4); padding: var(--wt-space-2) var(--wt-space-4); border: 0; border-radius: var(--wt-radius-md); background: var(--wt-color-primary); color: var(--wt-color-on-primary); font: inherit; font-weight: var(--wt-font-weight-bold); cursor: pointer; }
button:hover { background: var(--wt-color-primary-hover); }
@media (forced-colors: active) {
input { border-bottom: var(--wt-field-line-width) solid CanvasText; }
input[aria-invalid="true"] { border-bottom-width: var(--wt-field-line-width-active); }
button { border: var(--wt-field-line-width) solid ButtonText; }
}`;

const PAGE_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="74.7 372.5 416.8 52.1" width="208" height="26" aria-hidden="true"><g fill="currentColor"><path d="M117.3,384.4l-5.6,13.9-8.9-22.7c-1-1.9-2.6-3-6.2-3.1h-21.9s0,2.8,0,2.8c0,0,7.1,0,9.1,5.2,1.8,4.3,17.3,44,17.3,44h15.8c3.8-.3,6.1-2.1,7.7-6l3.1-7.7c-4-10.2-10.4-26.4-10.4-26.4Z"/><polygon points="245.1 424.1 252.2 424.1 264.3 397.1 276.4 424.1 283.4 424.1 264.5 380.7 245.1 424.1"/><rect x="293.9" y="382.2" width="6.9" height="41.9"/><polygon points="312.5 388.6 327.6 388.6 327.6 424.1 334.6 424.1 334.6 388.6 350.9 388.6 350.9 382.2 312.5 382.2 312.5 388.6"/><path d="M395.7,398.8v-7.4c0-5.6-4.1-9.3-10.4-9.3h-22.5v41.9h7v-16.6c0,0,9.3,0,9.3,0l10.2,16.7h8.2l-10.3-16.7c4.9-.4,8.5-3.9,8.5-8.6ZM386.3,401c-2.6,0-16.6,0-16.6,0v-12.4h15.6c2.9,0,3.5,1.1,3.5,2.8v7.4c0,.5-.2,2.2-2.5,2.2Z"/><path d="M434.5,382.1h-12.9c-6,0-9.9,4-9.9,10.2v21.5c0,7.7,6,10.4,11.1,10.4h11.1c6,0,10.2-4.2,10.2-10.1v-21.8c0-6.3-3.7-10.2-9.7-10.2ZM418.7,392.3c0-3.4,1.7-3.8,2.9-3.8h12.9c1.2,0,2.8,0,2.8,3.7v21.8c0,.9-.2,3.7-3.2,3.7h-11.1c-4.2,0-4.2-2.8-4.2-4v-21.5Z"/><polygon points="484.6 382.2 484.6 407.5 460 381.7 460.1 424.1 467 424.1 467 399.2 491.5 424.6 491.5 382.2 484.6 382.2"/><polygon points="225.7 408.2 213.2 381.7 200.6 408.2 188.5 382.2 181.4 382.2 200.4 424.5 213.1 397.7 225.6 424.5 245 382.2 237.9 382.2 225.7 408.2"/></g><polygon class="wt-logo-sky" fill="#71cfeb" points="138.1 384.5 133.4 372.6 121.9 372.6 117.3 384.4 127.7 410.8 138.1 384.5"/><path class="wt-logo-teal" fill="#007392" d="M154,372.6l-10.3,26-5.6-14.1-10.5,26.3c1.4,3.6,2.5,6.4,3,7.6,1.6,4,3.9,5.9,7.7,6.2h15.9s20.6-51.9,20.6-51.9h-20.9Z"/></svg>`;

function layout(body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Waitron print agent</title>
<style>${PAGE_STYLE}</style>
</head>
<body><main>
<header class="box-page-header">${PAGE_LOGO}</header>
<h1>Waitron print agent</h1>
${body}
</main></body>
</html>`;
}

function formCard(deps: SetupDeps, savedUrl: string, language: string, error?: string): string {
  const name = escapeHtml(deps.defaultName);
  const label = addressLabels[language as keyof typeof addressLabels];
  if (deps.envLocked) {
    return `<p>This agent's box address is set by its container and cannot be changed here.</p>
<dl><dt lang="${language}">${label}</dt><dd>${escapeHtml(savedUrl)}</dd></dl>`;
  }
  return `<p>Enter the address of the venue's box to connect this print agent.</p>
<form method="post" action="/setup">
  <label for="serverUrl" lang="${language}">${label}</label>
  <input id="serverUrl" name="serverUrl" type="url" placeholder="https://box.local" value="${escapeHtml(savedUrl)}" required${error ? ' aria-invalid="true" aria-describedby="serverUrl-error"' : ""}>
  ${error ? `<p id="serverUrl-error">${escapeHtml(error)}</p>` : ""}
  <label for="name">Name</label>
  <input id="name" name="name" type="text" value="${name}">
  <button type="submit">Save</button>
</form>`;
}

function statusCard(status: AgentStatus & { phase: Exclude<AgentPhase, "unconfigured"> }): string {
  const server = escapeHtml(status.current ?? status.serverUrl ?? "the box");
  switch (status.phase) {
    case "pending": {
      const body =
        status.verificationCode !== undefined
          ? `<p>Waiting for approval — verification code <strong>${escapeHtml(status.verificationCode)}</strong></p>
<p class="muted">Match this number in the dashboard to accept the agent.</p>`
          : `<p>Waiting for approval.</p>`;
      return body;
    }
    case "pairing_closed":
      return `<p>Ask the manager to open Add an agent on the Printers page of the dashboard, then wait — this agent keeps asking.</p>`;
    case "running": {
      const lastJob =
        status.lastJobAt !== undefined
          ? new Date(status.lastJobAt).toISOString()
          : "no jobs printed yet";
      const lastError =
        status.lastError !== undefined
          ? `<dt>Last error</dt><dd>${escapeHtml(status.lastError)}</dd>`
          : "";
      return `<p>Connected and printing.</p>
<dl>
<dt>Following</dt><dd>${server}</dd>
<dt>Last job</dt><dd>${escapeHtml(lastJob)}</dd>
${lastError}
</dl>`;
    }
    case "unauthorized":
      return `<p>This agent no longer has approval. Save the box address below and approve the new join in the dashboard.</p>`;
    case "unreachable": {
      const detail =
        status.lastError !== undefined
          ? `<p class="muted">${escapeHtml(status.lastError)}</p>`
          : "";
      return `<p>Can't reach ${server} right now — retrying.</p>${detail}`;
    }
    case "spare_box":
      return `<p>This box is the venue's spare and cannot reach the main box. This agent prints again when it can, or when this box becomes the main box.</p>`;
  }
}

function connectionCard(status: AgentStatus): string {
  if (status.phase === "unconfigured") {
    return `<p>Checking the venue connection.</p>`;
  }
  return statusCard(status as AgentStatus & { phase: Exclude<AgentPhase, "unconfigured"> });
}

function countdown(resetAt: number, now: number): string {
  const remainingSeconds = Math.max(0, Math.ceil((resetAt - now) / 1_000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = String(remainingSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function resetCard(snapshot: AgentSetupSnapshot, now: number): string {
  if (snapshot.resetAt === undefined) {
    return `<h2>Connect to another venue's box</h2>
<p>This agent cannot reach its venue. Starting a reset gives the current box five minutes to recover before this agent forgets its approval.</p>
<form method="post" action="/network/reset"><button type="submit">Join a new network</button></form>`;
  }
  return `<h2>Network reset pending</h2>
<p>Resetting in ${countdown(snapshot.resetAt, now)}.</p>
<form method="post" action="/network/reset/cancel"><button type="submit">Cancel reset</button></form>`;
}

function bluetoothSentence(reason: BluetoothUnavailableReason): string {
  switch (reason) {
    case "dbus_unreachable":
      return "the computer's system message bus (D-Bus) refused this agent. Check that the agent runs under its own AppArmor profile, waitron-print-agent: sudo bash waitron.sh install loads it and names it in .env as WAITRON_PRINT_AGENT_APPARMOR.";
    case "bluez_not_answering":
      return "the computer's Bluetooth service is not answering. Check that the Bluetooth service (bluetoothd) is running on this computer.";
    case "no_controller":
      return "this agent can see no Bluetooth adapter. Check that this computer has one.";
    case "failed":
      return "asking the computer's Bluetooth service failed. The agent's log has the details.";
  }
}

function bluetoothCard(bluetooth: BluetoothAvailability | undefined): string {
  if (bluetooth === undefined || bluetooth.available) return "";
  return section(`<h2>Bluetooth</h2>
<p>Bluetooth printers can't be found: ${bluetoothSentence(bluetooth.reason)}</p>`);
}

function renderRoot(deps: SetupDeps, snapshot: AgentSetupSnapshot, language: string): string {
  const sections: string[] = [];
  if (!snapshot.joined) {
    if (snapshot.status.phase !== "unconfigured") sections.push(connectionCard(snapshot.status));
    const form = formCard(deps, snapshot.config?.serverUrl ?? "", language);
    sections.push(sections.length === 0 ? form : section(form));
  } else {
    sections.push(connectionCard(snapshot.status));
    // The spare is not lost, and a reset would make it forget its approval for nothing.
    const offerReset = snapshot.status.phase !== "spare_box" || snapshot.resetAt !== undefined;
    if (snapshot.outOfTouch && offerReset) sections.push(section(resetCard(snapshot, deps.now())));
  }
  sections.push(bluetoothCard(deps.bluetooth?.()));
  return layout(sections.join(""));
}

function forbidden(c: Context): Response {
  return c.text(
    "This setup page is not available on the network while the print agent is connected.",
    403,
  );
}

export function createSetupApp(deps: SetupDeps): Hono {
  const app = new Hono();

  app.get("/", addressLanguage, async (c) => {
    const snapshot = await deps.snapshot();
    if (networkRefused(snapshot, c)) return forbidden(c);
    c.header("Vary", "Accept-Language");
    return c.html(renderRoot(deps, snapshot, c.var.language));
  });

  app.post("/setup", addressLanguage, async (c) => {
    const snapshot = await deps.snapshot();
    if (networkRefused(snapshot, c)) return forbidden(c);
    if (snapshot.joined) return c.text("The print agent is already joined.", 409);
    if (deps.envLocked) {
      return c.text("The box address is fixed by this agent's container.", 405);
    }
    const form = await c.req.parseBody();
    const rawUrl = typeof form.serverUrl === "string" ? form.serverUrl.trim() : "";
    const rawName = typeof form.name === "string" ? form.name.trim() : "";
    const origin = normaliseOrigin(rawUrl);
    if (origin === null) {
      c.header("Vary", "Accept-Language");
      return c.html(
        layout(
          formCard(deps, rawUrl, c.var.language, `That is not a valid http(s) address: ${rawUrl}`) +
            bluetoothCard(deps.bluetooth?.()),
        ),
        400,
      );
    }
    const configured = await deps.configure({
      serverUrl: origin,
      name: rawName === "" ? deps.defaultName : rawName,
    });
    if (!configured) return c.text("The print agent setup state changed. Try again.", 409);
    return c.redirect("/", 303);
  });

  app.post("/network/reset", async (c) => {
    const snapshot = await deps.snapshot();
    if (networkRefused(snapshot, c)) return forbidden(c);
    if (
      !snapshot.joined ||
      !snapshot.outOfTouch ||
      snapshot.resetAt !== undefined ||
      snapshot.status.phase === "spare_box"
    ) {
      return c.text("A network reset is not available now.", 409);
    }
    if (!(await deps.beginNetworkReset())) {
      return c.text("The print agent setup state changed. Try again.", 409);
    }
    return c.redirect("/", 303);
  });

  app.post("/network/reset/cancel", async (c) => {
    const snapshot = await deps.snapshot();
    if (networkRefused(snapshot, c)) return forbidden(c);
    if (!snapshot.joined || snapshot.resetAt === undefined) {
      return c.text("There is no network reset to cancel.", 409);
    }
    if (!(await deps.cancelNetworkReset())) {
      return c.text("The print agent setup state changed. Try again.", 409);
    }
    return c.redirect("/", 303);
  });

  app.get("/status.json", async (c) => {
    const snapshot = await deps.snapshot();
    if (networkRefused(snapshot, c)) return forbidden(c);
    const bluetooth = deps.bluetooth?.();
    return c.json(bluetooth === undefined ? snapshot.status : { ...snapshot.status, bluetooth });
  });

  return app;
}
