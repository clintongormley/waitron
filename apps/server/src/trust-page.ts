import { BOX_PAGE_DISCLOSURE_STYLE } from "./box-page-disclosure-style.js";
import { renderBoxPage } from "./guide-pages.js";
import type {
  BoxTlsInspection,
  CertificateDetails,
  PreviousCertificate,
} from "./box-tls-repair.js";
import { renderConnectionPage } from "./connection-bootstrap-page.js";
import { CONNECTION_DEVICE_ES, CONNECTION_TEXT } from "./connection-bootstrap-strings.js";
import { TOUCH_FIRST_CONDITION } from "./detect-device.js";
import { DECLARATION_LINK_WORDS } from "./i18n/declaration-page.js";
import { CERTIFICATE_WORDS, NOT_SET_UP_WORDS, TRUST_PAGE_WORDS } from "./i18n/trust-page.js";
import { DEVICE_HELP, DEVICE_ORDER, type DeviceHelp, type DeviceId } from "./trust-page-devices.js";
import type { VenueNameState } from "./mdns.js";

const STYLE = `${BOX_PAGE_DISCLOSURE_STYLE}
section { margin-block: var(--wt-space-6); }
li { margin-block: var(--wt-space-2); }
.note { color: var(--wt-color-text-muted); font-size: var(--wt-font-size-sm); }
.accent, .warning-words { color: var(--wt-color-danger); }
.warning-words { font-weight: var(--wt-font-weight-bold); }
.button { display: inline-block; padding: var(--wt-space-3) var(--wt-space-4); border-radius: var(--wt-radius-md); font-weight: var(--wt-font-weight-bold);
  text-decoration: none; background: var(--wt-color-primary); color: var(--wt-color-on-primary); }
.qr svg { max-inline-size: min(100%, 224px); block-size: auto; }
summary:focus-visible { outline: var(--wt-focus-ring); outline-offset: var(--wt-focus-offset); }
`;

export const CA_CONTENT_TYPE = "application/x-x509-ca-cert";
export const CA_FILENAME = "waitron-ca.crt";

export interface TrustPageInput extends CertificateDetails {
  caCertificate?: string;
  connection?: BoxTlsInspection & {
    repairAllowed?: boolean;
    /** The repair is offered, but only to a request from the server itself, and this is not one. */
    serverOnly?: boolean;
    continuationRequired?: boolean;
    storageFreeBytes?: number;
  };
  locale?: "en" | "es";
  reachUrls: string[];
  caAvailable: boolean;
  caDownloadPath: string;
  qrSvg?: string;
  httpsUrl: string;
  /** The server's guess, from `detectTrustDevice`; the page may replace "linux" in the browser. "unknown" opens none. */
  device: DeviceId | "unknown";
  /**
   * This box's own HTTPS origin, offered first because another box answers `httpsUrl`'s name; with
   * `notSetUp`, the page leads with it for a person adding a spare.
   */
  ownAddress?: string;
  /** Set only on a box with no node identity (`WAITRON_NODE_ID` unset). */
  notSetUp?: boolean;
}

/** `waitron.local` may reach another box, so a person joining this one is sent to its own address. */
export function ownAddressFor(
  state: VenueNameState | undefined,
  ipUrls: readonly string[],
  requestHostname: string,
): string | undefined {
  if (state !== "other-box-answers") return undefined;
  return ipUrls.find((url) => new URL(url).hostname === requestHostname) ?? ipUrls[0];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

type Locale = keyof typeof TRUST_PAGE_WORDS;

function notes(help: DeviceHelp): string {
  return (help.notes ?? []).map((n) => `<p class="note">${n}</p>`).join("");
}

function thumbprint(locale: Locale, previous: PreviousCertificate): string {
  return `<p>${CERTIFICATE_WORDS[locale].thumbprint} <code>${escapeHtml(previous.thumbprint)}</code></p>`;
}

function removalList(help: DeviceHelp): string {
  return `<ul>${help.removal.map((r) => `<li>${r}</li>`).join("")}</ul>`;
}

function deviceDetails(
  id: DeviceId,
  help: DeviceHelp,
  locale: Locale,
  previous: PreviousCertificate | undefined,
): string {
  const install = help.install.map((i) => `<li>${i}</li>`).join("");
  const removal = previous
    ? `<p class="note">${TRUST_PAGE_WORDS[locale].removeFirst}</p>${id === "windows" ? thumbprint(locale, previous) : ""}${removalList(help)}`
    : "";
  return `<details><summary>${help.summary}</summary>
    ${removal}<ol>${install}</ol>${notes(help)}</details>`;
}

function installSection(
  device: DeviceId | "unknown",
  devices: Record<DeviceId, DeviceHelp>,
  locale: Locale,
  previous: PreviousCertificate | undefined,
): string {
  const words = TRUST_PAGE_WORDS[locale];
  const number = previous ? 3 : 2;
  const managed = `<p class="note">${words.managed}</p>`;
  const details = (id: DeviceId) => deviceDetails(id, devices[id], locale, previous);
  if (device === "unknown")
    return `<section><h2>${number}. ${words.install}</h2>${managed}
      <div class="device-guides">${DEVICE_ORDER.map(details).join("")}</div></section>`;
  const help = devices[device];
  const steps = help.install.map((i) => `<li>${i}</li>`).join("");
  return `<section><h2>${number}. ${help.heading}</h2><ol>${steps}</ol>${notes(help)}</section>
    <details class="others"><summary>${words.otherDevices}</summary>${managed}
    ${DEVICE_ORDER.filter((d) => d !== device)
      .map(details)
      .join("")}</details>`;
}

const TOUCH_STEPS_SCRIPT = `if(${TOUCH_FIRST_CONDITION})document.getElementById("steps").replaceChildren(document.getElementById("touch-steps").content)`;

function certificateSteps(
  device: DeviceId | "unknown",
  input: TrustPageInput,
  locale: Locale,
): string {
  const words = TRUST_PAGE_WORDS[locale];
  const labels = CERTIFICATE_WORDS[locale];
  const devices = locale === "es" ? CONNECTION_DEVICE_ES : DEVICE_HELP;
  const previous = input.previousCertificate;
  const removal = previous
    ? `<section><h2>1. ${words.remove}</h2><p>${words.removeIntro}</p><p>${labels.shared}</p>
      <p>${labels.previous}<br />${escapeHtml(previous.name)} <code>${escapeHtml(previous.fingerprint)}</code></p>
      ${device === "windows" ? thumbprint(locale, previous) : ""}
      ${device === "unknown" ? `<p class="note">${words.findDevice}</p>` : `${removalList(devices[device])}<p>${words.reopen}</p>`}</section>`
    : "";
  return `${removal}<section><h2>${previous ? 2 : 1}. ${words.get}</h2>
       ${previous ? "" : `<p>${labels.unavailable}</p>`}
       ${input.certificateName && input.fingerprint ? `<p>${labels.current}<br />${escapeHtml(input.certificateName)} <code>${escapeHtml(input.fingerprint)}</code></p>` : ""}
       <p><a class="button" href="${escapeHtml(input.caDownloadPath)}" download="${CA_FILENAME}">${words.download}</a></p>
       <p class="note">${words.downloadHelp(CA_FILENAME)}</p></section>
       ${installSection(device, devices, locale, previous)}`;
}

/**
 * An Android tablet can be answered `linux` (`detect-device.ts`), so a touch-first device is shown
 * Android's steps. That is a guess too: "Using a different device?" still lists Linux. Without the
 * script, the Linux steps stay.
 */
function stepsOrTouchSteps(
  device: DeviceId | "unknown",
  input: TrustPageInput,
  locale: Locale,
): string {
  const steps = certificateSteps(device, input, locale);
  if (device !== "linux") return steps;
  return `<div id="steps">${steps}</div>
    <template id="touch-steps">${certificateSteps("android", input, locale)}</template>
    <script>${TOUCH_STEPS_SCRIPT}</script>`;
}

/** No external assets: certificate recovery must remain readable without internet access. */
export function renderTrustPage(input: TrustPageInput): string {
  if (input.connection) return renderConnectionPage({ ...input, connection: input.connection });
  const { caAvailable, qrSvg, device, ownAddress, notSetUp, locale = "en" } = input;
  const words = TRUST_PAGE_WORDS[locale];
  const reachUrls = ownAddress
    ? [ownAddress, ...input.reachUrls.filter((url) => url !== ownAddress)]
    : input.reachUrls;
  const httpsUrl = ownAddress
    ? ownAddress + input.httpsUrl.slice(new URL(input.httpsUrl).origin.length)
    : input.httpsUrl;
  // Only a box in setup mode is one a person adding a spare would open.
  const spareLead = ownAddress !== undefined && notSetUp === true;
  const lead = spareLead
    ? `<p>${words.spareLead(`<a href="${escapeHtml(httpsUrl)}">${escapeHtml(ownAddress)}</a>`)}</p>\n`
    : "";
  const urlItems = reachUrls
    .map((u) => `<li><a href="${escapeHtml(u)}">${escapeHtml(u)}</a></li>`)
    .join("");

  const otherLocale = locale === "es" ? "en" : "es";
  const warning =
    notSetUp && !ownAddress
      ? `<p class="warning-words">${escapeHtml(NOT_SET_UP_WORDS[locale])}</p><p class="warning-words" lang="${otherLocale}">${escapeHtml(NOT_SET_UP_WORDS[otherLocale])}</p>\n`
      : "";
  const steps = caAvailable
    ? `${warning}${stepsOrTouchSteps(device, input, locale)}`
    : `<section><h2>1. ${words.get}</h2><p>${words.unavailable}</p></section>`;

  return renderBoxPage(
    locale,
    words.title,
    `<h1>${words.heading}</h1>
${lead}<p>${words.intro(spareLead)}</p>
${steps}
<section class="go"><h2>${caAvailable ? (input.previousCertificate ? 4 : 3) : 2}. ${words.open}</h2>
<p>${words.openHelp}</p>
<p class="continue"><a class="button" href="${escapeHtml(httpsUrl)}">${CONNECTION_TEXT[locale].continue}</a></p>
<ul>${urlItems}</ul></section>
${qrSvg ? `<section class="qr"><h2>${words.qr}</h2><figure>${qrSvg}</figure></section>` : ""}
<p class="note"><a href="/legal/declaration" lang="es">${escapeHtml(DECLARATION_LINK_WORDS.title)}</a></p>`,
    STYLE,
    { documentTitle: words.title },
  );
}
