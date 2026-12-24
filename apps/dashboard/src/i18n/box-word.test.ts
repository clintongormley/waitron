import { expect, it } from "vitest";
import { ALERT_MESSAGES, ALERT_WORDS } from "./alert-messages.js";
import { CODE_MESSAGES, SET_MENU_FIELDS } from "./codes.js";
import { catalogues, en, es } from "./strings.js";

// The Waitron machine is "the box" in English and "el servidor" in Spanish (owner, 2026-11-22).
// Weaker than its name: reads only the tables below, not domain.ts's name tables, words written
// inline in codes.ts's message functions or in components, nor other packages' dashboard strings.
const OTHER_SERVERS = [/\b(mail|SMTP|time)[- ]servers?\b/gi, /\bthe Servers page\b/g];
// The page's own title, which the owner kept.
const PAGE_TITLES = new Set(["nav.servers", "servers.title"]);
const SERVER = /\bservers?\b/i;

const EQUIPO = /\bequipos?\b/i;
// Each phrase means a staff team, a piece of equipment, or the computer a printer is plugged into.
// One occurrence of each is allowed, so another "equipo" added to the entry is still seen.
const OTHER_EQUIPOS: Record<string, string[]> = {
  "nav.group.team": ["Equipo"],
  "code:device.equipment_held": ["ese equipo"],
};

function texts(locale: "en" | "es"): [string, string][] {
  return [
    ...Object.entries(locale === "en" ? en : es),
    ...Object.entries(CODE_MESSAGES).map(([code, words]): [string, string] => [
      `code:${code}`,
      words[locale],
    ]),
    ...Object.entries(SET_MENU_FIELDS).map(([field, words]): [string, string] => [
      `set-menu-field:${field}`,
      words[locale],
    ]),
    ...alertTexts(locale),
  ];
}

function alertTexts(locale: "en" | "es"): [string, string][] {
  const texts: [string, string][] = [];
  for (const [code, message] of Object.entries(ALERT_MESSAGES)) {
    texts.push([`alert:${code}`, message[locale]]);
    if (message.items) texts.push([`alert:${code}.items`, message.items[locale]]);
    if (message.one) texts.push([`alert:${code}.one`, message.one[locale]]);
    for (const [name, variant] of Object.entries(message.variants ?? {}))
      texts.push([`alert:${code}.${name}`, variant[locale]]);
  }
  for (const [table, { words, otherwise }] of Object.entries(ALERT_WORDS)) {
    for (const [name, word] of Object.entries(words))
      texts.push([`alert-word:${table}.${name}`, word[locale]]);
    texts.push([`alert-word:${table}.otherwise`, otherwise[locale]]);
  }
  return texts;
}

function namesTheBoxAServer(key: string, text: string): boolean {
  if (PAGE_TITLES.has(key) && text === "Servers") return false;
  return SERVER.test(OTHER_SERVERS.reduce((rest, phrase) => rest.replace(phrase, ""), text));
}

function namesTheBoxEquipo(key: string, text: string): boolean {
  const phrases = OTHER_EQUIPOS[key] ?? [];
  return EQUIPO.test(phrases.reduce((rest, phrase) => rest.replace(phrase, ""), text));
}

it("reads every table, nested alert wording included", () => {
  const keys = texts("en").map(([key]) => key);
  expect(keys).toEqual(
    expect.arrayContaining([
      "servers.title",
      "code:backup.spare_stream_active",
      "set-menu-field:setPrice",
      "disk_stop.open_box_status",
      "alert:payment.capture_mismatch.items",
      "alert:backup.archives_deleted.one",
      "alert:backup.run_stopped.spaceLow",
      "alert-word:spare_copy_phase.upload",
    ]),
  );
});

it("calls the Waitron machine the box in English", () => {
  const offending = texts("en")
    .filter(([key, text]) => namesTheBoxAServer(key, text))
    .map(([key, text]) => `${key}: ${text}`);
  expect(offending).toEqual([]);
});

it("calls the Waitron machine el servidor in Spanish, never el equipo", () => {
  const offending = texts("es")
    .filter(([key, text]) => namesTheBoxEquipo(key, text))
    .map(([key, text]) => `${key}: ${text}`);
  expect(offending).toEqual([]);
});

// The spare box has one name, "servidor de reserva" (watcher, 2026-12-24, A2380).
it("calls the spare box servidor de reserva in every language but English", () => {
  const words = JSON.stringify([catalogues, CODE_MESSAGES, ALERT_MESSAGES, ALERT_WORDS]);
  expect(words).toContain("servidor de reserva");
  expect(words.match(/[^"]*servidor (?:en espera|de recanvi)[^"]*/gi) ?? []).toEqual([]);
});

it("calls the spare box the spare in English, never the standby", () => {
  const english = texts("en");
  expect(english.some(([, text]) => /\bspare box\b/.test(text))).toBe(true);
  expect(english.filter(([, text]) => /\bstandby\b/i.test(text))).toEqual([]);
});

it("still sees the machine named beside an allowed phrase", () => {
  expect(namesTheBoxAServer("x", "Open the Servers page on the main server")).toBe(true);
  expect(namesTheBoxAServer("x", "Open Servers on the main box")).toBe(true);
  expect(namesTheBoxAServer("x", "Check the mail server and the Servers page")).toBe(false);
  expect(namesTheBoxAServer("nav.servers", "Servers on this server")).toBe(true);
  expect(namesTheBoxEquipo("nav.group.team", "Equipo")).toBe(false);
  expect(namesTheBoxEquipo("nav.group.team", "Equipo de este equipo")).toBe(true);
});

// "Bucket" is the storage provider's word: a sentence says "backup location" or "storage", and
// "bucket" stays only in the field's own name and in placeholders (owner, 2026-12-02, A1796).
const BUCKET_NAME = [/\{[^}]*\}/g, /\bbucket names?\b/gi, /\bnombres? del? (?:los )?buckets?\b/gi];

function saysBucket(text: string): boolean {
  return /bucket/i.test(BUCKET_NAME.reduce((rest, phrase) => rest.replace(phrase, ""), text));
}

it("says bucket only when naming the bucket name field", () => {
  const offending = [...texts("en"), ...texts("es")]
    .filter(([, text]) => saysBucket(text))
    .map(([key, text]) => `${key}: ${text}`);
  expect(offending).toEqual([]);
});

it("still sees bucket beside the field's name, a placeholder, or in a longer word", () => {
  expect(saysBucket("Bucket name for your bucket")).toBe(true);
  expect(saysBucket("{bucket} is your bucket")).toBe(true);
  expect(saysBucket("The bucket namespace needs attention.")).toBe(true);
  expect(saysBucket("Your S3bucket is full")).toBe(true);
  expect(saysBucket("Bucket names for {bucket}; los nombres de los buckets")).toBe(false);
});

it("translates passkeys in Spanish", () => {
  expect(texts("es").filter(([, text]) => /\bpasskeys?\b/i.test(text))).toEqual([]);
});
