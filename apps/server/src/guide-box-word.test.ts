import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { guideRoot } from "./guide-catalogue.js";

// The Waitron machine is "the box" in English and "servidor" in Spanish, never "equipo" (owner,
// 2026-11-22). Weaker than its name: it reads the guide pages' text for those two words only, so a
// "caja" that means the box, or a sentence that names the box some other way, passes.
const OTHER_SERVERS = [
  /\*\*Set up this box as the main Waitron server\*\*/g,
  /\b(e?mail|SMTP|time)[\s-]+servers?\b/gi,
  /\b(the|its|box[’']s)\s+(\*\*)?Servers(\*\*)?\s+page\b/g,
  /\*\*System\s+→\s+Servers\*\*/g,
  /^# Servers$/gm,
  /\bservers\.md\b/g,
  /\{#[^}]*\}/g,
];

// "Equipo" meaning a staff team, each allowed once in its file.
const OTHER_EQUIPOS: Record<string, string[]> = {
  "staff.md": [
    "roles de acceso del equipo",
    "**Equipo** →",
    "**Equipo**",
    "abre **Equipo** y elige **Aprobaciones**",
  ],
};

const root = guideRoot();

function pages(lang: string): [string, string][] {
  return readdirSync(join(root, lang))
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => [file, readFileSync(join(root, lang, file), "utf8")]);
}

function serverLines(text: string): string[] {
  return hits(
    OTHER_SERVERS.reduce((acc, allowed) => acc.replace(allowed, "~"), text),
    /\bservers?\b/i,
  );
}

function hits(text: string, word: RegExp): string[] {
  return text.split("\n").filter((line) => word.test(line));
}

function escaped(phrase: string): RegExp {
  return new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
}

const glSetup = new URL("../../setup/src/i18n/strings/restore-gl.ts", import.meta.url);
const glField = readFileSync(glSetup, "utf8").match(
  /"restore_bucket\.field\.bucket":\s*"([^"]+)"/,
)![1]!;
const glWord = glField.split(" ").at(-1)!;

// "Bucket" is the storage provider's word: a page says it only to name the field a person fills in
// (owner, 2026-12-02, A1796). Section anchors and link targets keep their old ids.
function bucketLines(text: string): string[] {
  return hits(
    text
      .replace(/\{#[^}]*\}|\]\([^)]*\)/g, "~")
      .replace(new RegExp(`\\b${escaped(glField).source}\\b`, "gi"), "~")
      .replace(/\b(bucket\s+name|nombre\s+del\s+bucket|nom\s+del\s+contenidor)\b/gi, "~"),
    new RegExp(`bucket|contenidor|${escaped(glWord).source}`, "i"),
  );
}

describe("the user guides call the Waitron machine the box", () => {
  it.each(pages("en"))("en/%s says box, not server", (_file, text) => {
    expect(serverLines(text)).toEqual([]);
  });

  it("still sees the machine named beside an allowed phrase", () => {
    expect(serverLines("Choose **Set up this box as the main Waitron server**.")).toEqual([]);
    expect(serverLines("Choose the main server.")).not.toEqual([]);
    expect(serverLines("Open **Servers** to check the pair.")).not.toEqual([]);
    expect(serverLines("Ask the mail server, then the main server.")).not.toEqual([]);
    expect(serverLines("Open **System → Servers** on the main server.")).not.toEqual([]);
    expect(serverLines("Open the **Servers** page; ask the time server.")).toEqual([]);
  });

  it.each(pages("es"))("es/%s says servidor, not equipo", (file, text) => {
    const rest = (OTHER_EQUIPOS[file] ?? []).reduce(
      (acc, phrase) => acc.replace(escaped(phrase), "~"),
      text,
    );
    expect(hits(rest, /\bequipos?\b/i)).toEqual([]);
  });

  it("names only phrases each page still holds", () => {
    const es = new Map(pages("es"));
    for (const [file, phrases] of Object.entries(OTHER_EQUIPOS))
      for (const phrase of phrases) expect(es.get(file), phrase).toMatch(escaped(phrase));
  });
});

describe("the user guides' name for the spare box", () => {
  it.each(["en", "es", "ca", "ca-ES-valencia", "gl"])("%s has one name for it", (lang) => {
    const text = pages(lang)
      .map(([, page]) => page)
      .join("\n");
    expect(text).toMatch(lang === "en" ? /\bspare\s+box\b/ : /\bservidor\s+de\s+reserva\b/);
    expect(text).not.toMatch(/\bservidor\s+(?:en\s+espera|de\s+recanvi)\b|\bstandby\b/i);
  });
});

describe("the user guides' word for the backup location", () => {
  it.each(
    ["en", "es", "ca", "ca-ES-valencia", "gl"].flatMap((lang) =>
      pages(lang).map(([file, text]) => [`${lang}/${file}`, text]),
    ),
  )("%s says bucket only for the bucket name", (_file, text) => {
    expect(bucketLines(text)).toEqual([]);
  });

  it("still sees bucket beside the field's name, or in a longer word", () => {
    expect(bucketLines(`**${glField}**`)).toEqual([]);
    expect(bucketLines(glWord)).not.toEqual([]);
    expect(bucketLines("El teu contenidor")).not.toEqual([]);
    expect(bucketLines("**Nom del contenidor**")).toEqual([]);
    expect(bucketLines("Type the **Bucket name** of your bucket.")).not.toEqual([]);
    expect(bucketLines("The bucket namespace needs attention.")).not.toEqual([]);
    expect(bucketLines("Your S3bucket is full.")).not.toEqual([]);
    expect(
      bucketLines("See [Backups](backups.md#bucket-copy) for your bucket (soon)."),
    ).not.toEqual([]);
    expect(bucketLines("Type the **Bucket name** in the bucket\nname field.")).toEqual([]);
  });
});

// The till's screen of tables has a new name in both languages (owner, 2026-12-07, A1900). Weaker
// than its name: it finds only the old bold label, not the old name written in plain text.
describe("the user guides' name for the till's screen of tables", () => {
  it.each([
    ...pages("en").map(([file, text]) => [`en/${file} never says **Floor**`, text, "**Floor**"]),
    ...pages("es").map(([file, text]) => [`es/${file} never says **Sala**`, text, "**Sala**"]),
  ])("%s", (_name, text, old) => {
    expect(hits(text, escaped(old))).toEqual([]);
  });

  it("still sees the old bold label, and not the dashboard's Floor plans", () => {
    expect(hits("Tap **Floor**, then a table.", escaped("**Floor**"))).not.toEqual([]);
    expect(hits("Open **Sala**.", escaped("**Sala**"))).not.toEqual([]);
    expect(hits("Open **Floor plans**.", escaped("**Floor**"))).toEqual([]);
  });
});

it.each(pages("es"))("%s translates passkeys in Spanish", (_file, text) => {
  expect(text).not.toMatch(/\bpasskeys?\b/i);
});
