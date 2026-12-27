import { readdirSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SETUP_PLACEHOLDER_HTML } from "../setup-api.js";
import { renderTrustPage } from "../trust-page.js";
import { holderStalledText } from "./recovery-page.js";

// The Waitron machine is "the box" in English and "servidor" in Spanish, never "equipo" (owner,
// 2026-11-22). Weaker than its name: it walks the tables here and in ui-core/src/email/i18n,
// skips functions that throw on placeholder arguments and checks the visible text of the trust
// page and setup placeholder. It misses other inline pages, logs and command-line output.
const OTHER_SERVERS = [
  /\b(mail|SMTP|time)[- ]servers?\b/gi,
  /\bthe Servers page\b/g,
  // The guide frame's link to the Servers guide, named as the dashboard page is.
  /^Servers$/g,
];
// "Equipo" meaning another computer: a Windows PC a certificate is installed on.
const OTHER_EQUIPOS = [/\btodo el equipo\b/g];

// The spare box has one name in each language (watcher, 2026-12-24, A2380).
const OTHER_SPARE_NAMES = /\bservidor (en espera|de recanvi)\b|\bstandby\b/i;

const tables: Record<string, Record<string, unknown>> = {};

beforeAll(async () => {
  for (const [prefix, folder] of Object.entries({
    "./": new URL("./", import.meta.url),
    "email/": new URL("../../../../packages/ui-core/src/email/i18n/", import.meta.url),
  }))
    for (const file of readdirSync(folder).sort())
      if (file.endsWith(".ts") && !file.endsWith(".test.ts"))
        tables[prefix + file] = (await import(new URL(file, folder).href)) as Record<
          string,
          unknown
        >;
});

function collect(value: unknown, path: string, out: [string, string][], depth = 0): void {
  if (depth > 6) return;
  // An error code such as `server.boot_incomplete` is a name, not words.
  if (typeof value === "string") {
    if (!/^[a-z_]+(\.[a-z_]+)+$/.test(value)) out.push([path, value]);
  } else if (typeof value === "function") {
    try {
      const args = Array.from({ length: Math.max(value.length, 1) }, () => "X");
      collect((value as (...a: unknown[]) => unknown)(...args), `${path}()`, out, depth + 1);
    } catch {
      // A function that needs a real argument is not read; the header says so.
    }
  } else if (Array.isArray(value))
    value.forEach((v, i) => collect(v, `${path}[${i}]`, out, depth + 1));
  else if (value !== null && typeof value === "object")
    for (const [key, v] of Object.entries(value)) collect(v, `${path}.${key}`, out, depth + 1);
}

function visibleText(html: string): string {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function trustPages(): [string, string][] {
  const base = {
    reachUrls: ["https://waitron.local"],
    caDownloadPath: "/ca.crt",
    httpsUrl: "https://waitron.local/",
    device: "unknown" as const,
  };
  return [true, false].flatMap((caAvailable) =>
    [undefined, "https://192.168.1.2"].flatMap((ownAddress) =>
      [false, true].map((notSetUp): [string, string] => [
        `trustPage(${caAvailable},${ownAddress},${notSetUp})`,
        visibleText(renderTrustPage({ ...base, caAvailable, ownAddress, notSetUp })),
      ]),
    ),
  );
}

function allTexts(): [string, string][] {
  const out: [string, string][] = [];
  for (const [file, exports] of Object.entries(tables))
    for (const [name, value] of Object.entries(exports)) collect(value, `${file}:${name}`, out);
  for (const kind of ["server", "restore", "rejoin", "provisioning", "script"] as const)
    collect(holderStalledText(kind), `holderStalledText(${kind})`, out);
  out.push(["setup:SETUP_PLACEHOLDER_HTML", visibleText(SETUP_PLACEHOLDER_HTML)]);
  return [...out, ...trustPages()];
}

function namesTheBoxAServer(text: string): boolean {
  return /\bservers?\b/i.test(
    OTHER_SERVERS.reduce((rest, phrase) => rest.replace(phrase, ""), text),
  );
}

function namesTheBoxAnEquipo(text: string): boolean {
  return /\bequipo?s?\b/i.test(
    OTHER_EQUIPOS.reduce((rest, phrase) => rest.replace(phrase, ""), text),
  );
}

describe("the server's pages' word for the Waitron machine", () => {
  it("reads every table it claims to", () => {
    const paths = allTexts().map(([path]) => path);
    for (const expected of [
      "./recovery-page.ts:OPERATOR_WORDS",
      "./waiting-page.ts:WAITING_PAGE_WORDS",
      "./restricted-page.ts:RESTRICTED_PAGE_WORDS",
      "./start-again-page.ts:START_AGAIN_PAGE_WORDS",
      "./start-clock-waiting.ts:START_CLOCK_WAITING_WORDS",
      "./box-emails.ts:BOX_EMAIL_WORDS",
      "email/account-email.ts:ACCOUNT_EMAIL_WORDS",
      "email/backup.ts:BACKUP_STOPPED_EMAIL_WORDS",
      "email/attendance-email.ts:ATTENDANCE_EMAIL_WORDS",
      "email/monthly-hours-email.ts:MONTHLY_HOURS_EMAIL_WORDS",
      "email/role-membership-email.ts:ROLE_MEMBERSHIP_EMAIL_WORDS",
      "email/security-change-email.ts:SECURITY_CHANGE_EMAIL_WORDS",
      "email/email-changed-email.ts:EMAIL_CHANGED_WORDS",
      "email/invoice-email-notice.ts:INVOICE_EMAIL_NOTICE_WORDS",
      "./trust-page.ts:NOT_SET_UP_WORDS",
      "./connection-bootstrap-page.ts:CONNECTION_TEXT",
      "setup:SETUP_PLACEHOLDER_HTML",
      "trustPage(false,undefined,false)",
      "holderStalledText(server)",
    ])
      expect(paths.some((path) => path.startsWith(expected))).toBe(true);
  });

  it("calls it the box in English, never the server", () => {
    const offending = allTexts().filter(([, text]) => namesTheBoxAServer(text));
    expect(offending).toEqual([]);
  });

  it("calls it servidor in Spanish, Catalan and Valencian", () => {
    const offending = allTexts().filter(([, text]) => namesTheBoxAnEquipo(text));
    expect(offending).toEqual([]);
  });

  it("calls the spare box the spare, or servidor de reserva, in every language", () => {
    const texts = allTexts();
    expect(texts.some(([, text]) => text.includes("servidor de reserva"))).toBe(true);
    expect(texts.filter(([, text]) => OTHER_SPARE_NAMES.test(text))).toEqual([]);
  });

  it("still sees the machine named beside an allowed phrase", () => {
    expect(namesTheBoxAServer("Ask the mail server, then the main server")).toBe(true);
    expect(namesTheBoxAServer("Open the Servers page; ask the time server")).toBe(false);
    expect(namesTheBoxAnEquipo("Instalada para todo el equipo de este equipo")).toBe(true);
    expect(namesTheBoxAnEquipo("Instalada para todo el equipo")).toBe(false);
  });
});

// The continuous copy's place is "your backup location" (owner, 2026-12-02): "bucket" appears only
// in the field's name. Same texts, same limits as above.
function saysBucket(text: string): boolean {
  return /\bbuckets?\b/i.test(text.replace(/\b(bucket name|nombre del bucket)\b/gi, ""));
}

describe("the server's pages' word for the backup location", () => {
  it("says bucket only in the field's name", () => {
    expect(allTexts().filter(([, text]) => saysBucket(text))).toEqual([]);
  });

  it("still sees bucket beside the field's name, or where the name runs on into a longer word", () => {
    expect(saysBucket("Bucket name for your bucket")).toBe(true);
    expect(saysBucket("The bucket namespace needs attention.")).toBe(true);
    expect(saysBucket("Check the bucket name; revisa el nombre del bucket.")).toBe(false);
  });
});

it("translates passkeys in Spanish", () => {
  expect(
    allTexts().filter(([key, text]) => /\.es(-ES)?(\.|$)/.test(key) && /\bpasskeys?\b/i.test(text)),
  ).toEqual([]);
});
