import { guideLanguage } from "@waitron/shared";
import { guideRoot, readGuide } from "./guide-catalogue.js";
import { describe, expect, it } from "vitest";
import {
  CA_CONTENT_TYPE,
  CA_FILENAME,
  ownAddressFor,
  renderTrustPage,
  type TrustPageInput,
} from "./trust-page.js";
import { DEVICE_HELP, DEVICE_ORDER } from "./trust-page-devices.js";
import { CONNECTION_DEVICE_ES, CONNECTION_TEXT } from "./i18n/connection-bootstrap-page.js";
import { DECLARATION_LINK_WORDS } from "./i18n/declaration-page.js";
import { NOT_SET_UP_WORDS, TRUST_PAGE_WORDS } from "./i18n/trust-page.js";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";

const base: TrustPageInput = {
  reachUrls: ["https://waitron.local", "https://192.168.1.50"],
  caAvailable: true,
  previousCertificate: { name: "waitron-setup-ca", fingerprint: "CC:DD", thumbprint: "ABCD" },
  caDownloadPath: "/ca.crt",
  httpsUrl: "https://waitron.local",
  device: "unknown",
};

/** An open section's heading, allowing the step number the page prefixes to it. */
const heading = (text: string): RegExp =>
  new RegExp(`<h2>[^<]*${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</h2>`);

describe("renderTrustPage", () => {
  it.each([true, false])(
    "links the declaration at its foot (certificate available: %s)",
    (caAvailable) => {
      const html = renderTrustPage({ ...base, caAvailable });
      expect(html).toContain(
        `<p class="note"><a href="/legal/declaration" lang="es">${DECLARATION_LINK_WORDS.title}</a></p>\n</main>`,
      );
    },
  );

  it("renders the CA download link at the given path, reach URLs and the https link", () => {
    const html = renderTrustPage({ ...base, caDownloadPath: "/setup-api/ca.crt" });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain('href="/setup-api/ca.crt"');
    expect(html).toContain("https://waitron.local");
  });

  it("honours a different caDownloadPath (the landing origin uses /ca.crt)", () => {
    const html = renderTrustPage(base);
    expect(html).toContain('href="/ca.crt"');
    expect(html).not.toContain("/setup-api/ca.crt");
  });

  it("omits the download link when no server CA is present", () => {
    const html = renderTrustPage({ ...base, caAvailable: false });
    expect(html).not.toContain('href="/ca.crt"');
  });

  it("exposes the CA content-type and filename", () => {
    expect(CA_CONTENT_TYPE).toBe("application/x-x509-ca-cert");
    expect(CA_FILENAME).toBe("waitron-ca.crt");
  });
});

describe("the guessed device", () => {
  it.each(DEVICE_ORDER)("walks %s through remove, get, install, open", (device) => {
    const html = renderTrustPage({ ...base, device });
    const help = DEVICE_HELP[device];
    expect(html).toMatch(heading("1. Remove this box’s previous certificate"));
    expect(html).toContain(help.removal[0]);
    expect(html).toMatch(heading("2. Get the certificate"));
    expect(html).toMatch(heading(`3. ${help.heading}`));
    expect(html).toContain(help.install[0]);
    expect(html).toMatch(heading("4. Open Waitron"));
    expect(html).not.toContain("Already installed a Waitron certificate?");
    expect(html).toContain("Using a different device?");
    for (const other of DEVICE_ORDER.filter((d) => d !== device))
      expect(html).toContain(DEVICE_HELP[other].summary);
  });

  it("tells the operator to reopen this page after removing the old certificate", () => {
    const html = renderTrustPage({ ...base, device: "macos" });
    expect(html).toContain("Then quit your browser completely and reopen this page.");
  });

  it("falls back to the full closed list when the headers name no device it knows", () => {
    const html = renderTrustPage(base);
    for (const device of DEVICE_ORDER) expect(html).toContain(DEVICE_HELP[device].summary);
    for (const device of DEVICE_ORDER)
      expect(html).not.toMatch(heading(`3. ${DEVICE_HELP[device].heading}`));
    expect(html).not.toContain("Using a different device?");
    expect(html).toMatch(heading("1. Remove this box’s previous certificate"));
    expect(html).toContain("Find your device in step 3");
    expect(html).toMatch(heading("3. Install it on your device"));
  });

  it("opens no Mac steps on an iPhone", () => {
    const html = renderTrustPage({ ...base, device: "ios" });
    expect(html).toMatch(heading(`3. ${DEVICE_HELP.ios.heading}`));
    expect(html).not.toMatch(heading(`3. ${DEVICE_HELP.macos.heading}`));
  });
});

describe("the Spanish guide", () => {
  it("gives the detected device's removal and installation steps", () => {
    const html = renderTrustPage({ ...base, locale: "es", device: "macos" });
    const mac = CONNECTION_DEVICE_ES.macos;
    expect(html).toMatch(heading("1. Elimina el certificado anterior de este servidor"));
    expect(html).toContain("espera a que se restablezca y se vuelva a unir al local");
    expect(html).toContain(mac.removal[0]);
    expect(html).toMatch(heading(`3. ${mac.heading}`));
    expect(html).toContain(mac.install[0]);
  });

  it("offers the closed device list when no device is detected", () => {
    const html = renderTrustPage({ ...base, locale: "es" });
    expect(html).toMatch(heading(`3. ${TRUST_PAGE_WORDS.es.install}`));
    expect(html).toContain(`<details><summary>${CONNECTION_DEVICE_ES.ios.summary}</summary>`);
    expect(html).toContain(`<p class="note">${TRUST_PAGE_WORDS.es.removeFirst}</p>`);
  });

  it("explains when there is no certificate to download", () => {
    const html = renderTrustPage({ ...base, locale: "es", caAvailable: false });
    expect(html).toContain(TRUST_PAGE_WORDS.es.unavailable);
    expect(html).not.toContain('href="/ca.crt"');
  });

  it("puts the Spanish setup warning first and marks the English warning", () => {
    const html = renderTrustPage({ ...base, locale: "es", notSetUp: true });
    const warnings = html.match(/<p class="warning-words"[^>]*>[^<]+<\/p>/g);
    expect(warnings).toEqual([
      `<p class="warning-words">${NOT_SET_UP_WORDS.es}</p>`,
      `<p class="warning-words" lang="en">${NOT_SET_UP_WORDS.en}</p>`,
    ]);
    expect(html).toContain(`${warnings?.join("")}\n<section><h2>1.`);
  });
});

describe("the words at the top", () => {
  it("marks the word securely, and says what the certificate is for", () => {
    const html = renderTrustPage(base);
    expect(html).toMatch(
      /<h1>Connect <span class="accent">securely<\/span> to this Waitron box<\/h1>/,
    );
    expect(html).toContain(
      "You need to install the Waitron secure certificate before entering passwords and sensitive information into this website:",
    );
    expect(html).not.toContain("tax-agency");
  });
});

it("names the button Android shows as well as the desktop one", () => {
  const words = renderTrustPage(base).replace(/\s+/g, " ");
  expect(words).toContain(
    "choose <strong>Keep</strong> or <strong>Download</strong>, or the file never reaches the disk.",
  );
});

it("says what to do when the download does not start", () => {
  const words = renderTrustPage(base).replace(/\s+/g, " ");
  expect(words).toContain(
    "If the download does not start, delete the old <code>waitron-ca.crt</code> from your downloads and try again.",
  );
});

it("speaks of this device, not this computer", () => {
  for (const device of ["unknown", ...DEVICE_ORDER] as const) {
    const html = renderTrustPage({ ...base, device });
    expect(html).toContain("If you have installed a Waitron certificate on this device before");
    expect(html).not.toContain("this computer");
  }
});

it("judges the page the link opens, not the one the operator is reading", () => {
  const html = renderTrustPage({ ...base, device: "windows" });
  // `deploy/waitron.sh` prints an HTTP entry point, and installing a certificate authority does not
  // make an HTTP page secure, so THIS page reads "Not secure" however well the install went.
  expect(html).toContain(
    "Open Waitron with the link below, then check the address bar of the page it opens.",
  );
  // Not a bare /reopen this page/i: every device's steps legitimately end with that phrase.
  expect(html).not.toContain("Reopen this page. If your address bar");
  expect(html).not.toContain("start again from the beginning of this page");
});

it("shows the browser's own warning words when telling the operator to start again", () => {
  const html = renderTrustPage({ ...base, device: "windows" });
  expect(html).toContain('<span class="warning-words">Not secure</span>');
  expect(html).toContain("come back here and start again from step 1.");
});

// Every hand-copied token pair in the page's stylesheet, light then dark.
const pair = (token: string): string =>
  `light-dark(${SERVER_THEME_DEFAULTS.light[token]}, ${SERVER_THEME_DEFAULTS.dark[token]})`;
it.each([
  ["--wt-color-primary", "background: var(--box-button-fill, var(--wt-color-primary))"],
  ["--wt-color-on-primary", "var(--box-button-ink, var(--wt-color-on-primary))"],
  ["--wt-color-primary-text", "a { color: var(--wt-color-primary-text);"],
  ["--wt-color-focus", "a:focus-visible { outline: var(--wt-focus-ring);"],
  ["--wt-color-text-muted", ".note { color: var(--wt-color-text-muted);"],
  ["--wt-color-danger", ".accent, .warning-words { color: var(--wt-color-danger); }"],
])("keeps %s in step with the design tokens", (token, declaration) => {
  const html = renderTrustPage(base);
  expect(html).toContain(`${token}: ${pair(token)};`);
  expect(html).toContain(declaration);
});

it("drops the troubleshooting box the owner did not want", () => {
  expect(renderTrustPage(base)).not.toContain("If you cannot open or download");
});

it("shows the Waitron logo without fetching anything", () => {
  const html = renderTrustPage(base);
  expect(html.match(/aria-label="Waitron"/g)).toHaveLength(1);
  expect(html).toMatch(/<main>\s*<header class="box-page-header">.*aria-label="Waitron"/);
  expect(html).not.toMatch(/<(img|link)\b|<script[^>]+\bsrc=/);
});

it("shows a QR only when one was rendered, and says nothing when there is none", () => {
  const without = renderTrustPage(base);
  expect(without).not.toContain("Open this page on another device");
  expect(without).not.toMatch(/No QR code/i);
  const withQr = renderTrustPage({ ...base, qrSvg: "<svg id='qr'></svg>" });
  expect(withQr).toContain("<svg id='qr'></svg>");
  expect(withQr).toContain("Open this page on another device");
  expect(withQr).not.toContain("This QR opens the box address.");
});

it.each([
  ["plain", {}],
  ["with the spare's lead line", { ownAddress: "https://192.168.1.50", notSetUp: true }],
  ["in setup mode", { notSetUp: true }],
])("calls it a box, never a server (%s)", (_name, extra) => {
  const html = renderTrustPage({ ...base, ...extra });
  const visible = html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ");
  expect(visible).not.toMatch(/\bservers?\b/i);
  expect(html).not.toContain("numeric network address");
});

it("gives operator-certificate guidance without referring to missing instructions", () => {
  const html = renderTrustPage({ ...base, caAvailable: false });
  expect(html).not.toContain("4. Open Waitron");
  expect(html).not.toContain("The instructions above include replacement");
  expect(html).toContain("This page cannot replace a separately installed certificate.");
  expect(html).not.toContain("Using a different device?");
  expect(html).not.toContain("Remove this box’s previous certificate");
});

it("does not describe a plain HTTP recovery destination as secure", () => {
  const html = renderTrustPage({
    ...base,
    reachUrls: ["http://waitron.local"],
    caAvailable: false,
    httpsUrl: "http://waitron.local",
    qrSvg: "<svg></svg>",
  });
  expect(html).toContain('href="http://waitron.local">Continue to Waitron</a>');
  expect(html).not.toContain("secure site");
  expect(html).not.toContain("Install the certificate on that device first");
});

it("gives a safe device alternative when certificate removal or installation is blocked", () => {
  const html = renderTrustPage({ ...base, device: "linux" });
  expect(html).toContain("If the name or fingerprint differs, leave that entry alone.");
  expect(html).toContain("If installation is blocked, use a venue device that permits it.");
  expect(html).not.toMatch(/ask whoever|an administrator may have to/);
});

describe("a page opened while another box answers waitron.local", () => {
  const inSetup: TrustPageInput = { ...base, notSetUp: true };
  const LEAD =
    "Adding a spare? You don't need this box's certificate: open this address " +
    '(<a href="https://192.168.1.50">https://192.168.1.50</a>) and accept your browser\'s warning.';

  it("leads with the spare's way in, above the certificate steps, and keeps those steps", () => {
    const html = renderTrustPage({ ...inSetup, ownAddress: "https://192.168.1.50" });
    expect(html).toContain(LEAD);
    expect(html.indexOf(LEAD)).toBeLessThan(
      html.indexOf("1. Remove this box’s previous certificate"),
    );
    const plain = renderTrustPage(base);
    const stepsOf = (page: string) =>
      page.slice(page.indexOf("<section><h2>1."), page.indexOf('<section class="go">'));
    expect(stepsOf(html)).toBe(stepsOf(plain));
  });

  it("sends the button and the first link to this box's own address, keeping waitron.local after it", () => {
    const html = renderTrustPage({ ...inSetup, ownAddress: "https://192.168.1.50" });
    expect(html).toContain(
      '<a class="box-button secondary" href="https://192.168.1.50">Continue to Waitron</a>',
    );
    expect(html).toContain(
      '<ul><li><a href="https://192.168.1.50">https://192.168.1.50</a></li>' +
        '<li><a href="https://waitron.local">https://waitron.local</a></li></ul>',
    );
  });

  it("gives the Spanish spare instructions and sends Continue to this box", () => {
    const ownAddress = "https://192.168.1.50";
    const html = renderTrustPage({ ...inSetup, locale: "es", ownAddress });
    const link = `<a href="${ownAddress}">${ownAddress}</a>`;
    expect(html).toContain(`<p>${TRUST_PAGE_WORDS.es.spareLead(link)}</p>`);
    expect(html).toContain(`<p>${TRUST_PAGE_WORDS.es.intro(true)}</p>`);
    expect(html).toContain(`<p>${TRUST_PAGE_WORDS.es.openHelp}</p>`);
    expect(html).toContain(
      `<a class="box-button secondary" href="${ownAddress}">${CONNECTION_TEXT.es.continue}</a>`,
    );
  });

  it("keeps the till's path on this box's own address", () => {
    const html = renderTrustPage({
      ...inSetup,
      httpsUrl: "https://waitron.local:8080/app/",
      reachUrls: ["https://waitron.local:8080", "https://192.168.1.50:8080"],
      ownAddress: "https://192.168.1.50:8080",
    });
    expect(html).toContain(
      '<a class="box-button secondary" href="https://192.168.1.50:8080/app/">Continue to Waitron</a>',
    );
  });

  it("sends the lead line's link where Continue goes, naming the address", () => {
    const html = renderTrustPage({
      ...inSetup,
      httpsUrl: "https://waitron.local:8080/app/",
      reachUrls: ["https://waitron.local:8080", "https://192.168.1.50:8080"],
      ownAddress: "https://192.168.1.50:8080",
    });
    expect(html).toContain(
      'open this address (<a href="https://192.168.1.50:8080/app/">https://192.168.1.50:8080</a>)',
    );
  });

  it("makes the certificate a choice only after the lead line", () => {
    const SENTENCE =
      "install the Waitron secure certificate before entering passwords and sensitive information into this website:";
    const led = renderTrustPage({ ...inSetup, ownAddress: "https://192.168.1.50" });
    expect(led).toContain(`warning.</p>\n<p>Otherwise, you need to ${SENTENCE}</p>`);
    const plain = renderTrustPage(base);
    expect(plain).toContain(`<p>You need to ${SENTENCE}</p>`);
    expect(plain).not.toContain("Otherwise");
  });

  it("escapes the address it leads with", () => {
    const html = renderTrustPage({ ...inSetup, ownAddress: 'https://x"<y' });
    expect(html).toContain('href="https://x&quot;&lt;y"');
    expect(html).not.toContain('https://x"<y');
  });

  it("on a box that is set up, sends Continue to its own address without the spare's lead", () => {
    const html = renderTrustPage({ ...base, ownAddress: "https://192.168.1.50" });
    expect(html).toContain(
      '<a class="box-button secondary" href="https://192.168.1.50">Continue to Waitron</a>',
    );
    expect(html).not.toContain("Adding a spare");
    expect(html).toContain(`<p>${TRUST_PAGE_WORDS.en.intro(false)}</p>`);
  });

  it("is today's page when there is no own address to offer", () => {
    const html = renderTrustPage({ ...base, ownAddress: undefined });
    expect(html).toBe(renderTrustPage(base));
    expect(html).not.toContain("Adding a spare");
  });
});

describe("ownAddressFor", () => {
  const ips = ["https://192.168.1.50:8080", "https://10.0.0.7:8080"];

  it("prefers the address the person opened the page on", () => {
    expect(ownAddressFor("other-box-answers", ips, "10.0.0.7")).toBe("https://10.0.0.7:8080");
  });

  it("falls back to the first address when the page was opened by name", () => {
    expect(ownAddressFor("other-box-answers", ips, "waitron.local")).toBe(
      "https://192.168.1.50:8080",
    );
  });

  it("offers nothing when the box has no address of its own", () => {
    expect(ownAddressFor("other-box-answers", [], "waitron.local")).toBeUndefined();
  });

  it.each(["no-other-box", "not-asked", "ask-failed", undefined] as const)(
    "offers nothing unless another box answers (%s)",
    (state) => {
      expect(ownAddressFor(state, ips, "10.0.0.7")).toBeUndefined();
    },
  );
});

describe("a box that is not set up yet", () => {
  it.each(Object.keys(NOT_SET_UP_WORDS))("uses the condition quoted in the %s guide", (locale) => {
    const guide = readGuide(guideRoot(), guideLanguage(locale), "going-live");
    const condition = guide?.match(/[“«]([^”»]+)[”»]/)?.[1];
    expect(condition).toBeDefined();
    expect(NOT_SET_UP_WORDS[locale as keyof typeof NOT_SET_UP_WORDS]).toContain(condition);
  });

  it("warns in English and Spanish before the first certificate step", () => {
    const html = renderTrustPage({ ...base, notSetUp: true });
    const en = `<p class="warning-words">${NOT_SET_UP_WORDS.en}</p>`;
    const es = `<p class="warning-words" lang="es">${NOT_SET_UP_WORDS.es}</p>`;
    expect(html).toContain(`${en}${es}`);
    expect(html).toContain(
      "If this venue already uses Waitron for real sales, do not install this certificate.",
    );
    const stepOne = heading("Remove this box’s previous certificate").exec(html)?.[0];
    expect(stepOne).toBeDefined();
    expect(html.indexOf(es)).toBeLessThan(html.indexOf(stepOne!));
  });

  it.each([undefined, false])("says nothing of it when notSetUp is %s", (notSetUp) => {
    const html = renderTrustPage({ ...base, notSetUp });
    expect(html).not.toContain(NOT_SET_UP_WORDS.en);
    expect(html).not.toContain(NOT_SET_UP_WORDS.es);
  });

  it("says nothing of it when there is no certificate to install", () => {
    const html = renderTrustPage({ ...base, notSetUp: true, caAvailable: false });
    expect(html).not.toContain(NOT_SET_UP_WORDS.en);
    expect(html).not.toContain(NOT_SET_UP_WORDS.es);
  });

  it("says nothing of it when another server answers the venue's name", () => {
    const html = renderTrustPage({ ...base, notSetUp: true, ownAddress: "https://192.168.1.50" });
    expect(html).toContain("Adding a spare?");
    expect(html).not.toContain(NOT_SET_UP_WORDS.en);
    expect(html).not.toContain(NOT_SET_UP_WORDS.es);
  });
});

import { CONNECTION_DEVICES } from "./i18n/connection-bootstrap-page.js";
it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "shows %s device steps and warns in Spanish second",
  (locale) => {
    const html = renderTrustPage({ ...base, locale, notSetUp: true });
    expect(html).toContain(TRUST_PAGE_WORDS[locale].heading);
    expect(html).toContain(NOT_SET_UP_WORDS[locale]);
    expect(html.indexOf(NOT_SET_UP_WORDS.es)).toBeGreaterThan(
      html.indexOf(NOT_SET_UP_WORDS[locale]),
    );
    for (const id of DEVICE_ORDER)
      expect(html).toContain(CONNECTION_DEVICES[locale][id].install[0]!);
  },
);
