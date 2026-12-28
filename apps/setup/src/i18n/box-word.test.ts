import { describe, expect, it } from "vitest";
import {
  initialOwnerCa,
  initialOwnerStrings,
  initialOwnerValencia,
} from "./initial-owner-strings.js";
import {
  initialSetupCa,
  initialSetupStrings,
  initialSetupValencia,
} from "./initial-setup-strings.js";
import { catalogues, en, es } from "./strings.js";

// Setup calls the Waitron machine "the box" in English and "servidor" in Spanish, never "equipo"
// (owner, 2026-11-22). The dashboard page kept its name "Servers", so a sentence names it as a page
// or by its menu path. Weaker than its name: only the string tables below are read, not English
// written inline in screens nor the guide pages.
const ALLOWED_EN = [
  /\bmain Waitron server\b/g,
  /\bmail servers?\b/gi,
  /\bServers page\b/g,
  /\bSystem(, then | → )Servers\b/g,
];

function namesTheBoxAServer(text: string): boolean {
  return /\bservers?\b/i.test(ALLOWED_EN.reduce((left, phrase) => left.replace(phrase, ""), text));
}

function table(prefix: string, words: Record<string, string>): [string, string][] {
  return Object.entries(words).map(([key, text]) => [`${prefix}.${key}`, text]);
}

function english(): [string, string][] {
  return [
    ...table("strings", en),
    ...table("initialOwner", initialOwnerStrings.en),
    ...table("initialSetup", initialSetupStrings.en),
  ];
}

function spanish(): [string, string][] {
  return [
    ...table("strings", es),
    ...table("initialOwner", initialOwnerStrings.es),
    ...table("initialSetup", initialSetupStrings.es),
  ];
}

// The continuous copy's place is "your backup location" (owner, 2026-12-02): "bucket" (EN, ES) and
// "contenidor" (CA, VA) appear only in the field's name. Reads the tables above and their Catalan
// and Valencian twins.
const FIELD_NAME = /\b(bucket name|nombre del bucket|nom del contenidor)\b/gi;

function saysBucket(text: string): boolean {
  return /\b(buckets?|contenidors?)\b/i.test(text.replace(FIELD_NAME, ""));
}

function catalan(): [string, string][] {
  return [
    ...table("ca-ES", catalogues["ca-ES"] as Record<string, string>),
    ...table("ca-ES-valencia", catalogues["ca-ES-valencia"] as Record<string, string>),
    ...table("initialOwnerCa", initialOwnerCa),
    ...table("initialOwnerValencia", initialOwnerValencia),
    ...table("initialSetupCa", initialSetupCa),
    ...table("initialSetupValencia", initialSetupValencia),
  ];
}

describe("setup's word for the Waitron machine", () => {
  it("reads every table it claims to", () => {
    const paths = [...english(), ...spanish()].map(([path]) => path);
    expect(paths).toContain("strings.reset.heading");
    expect(paths).toContain("initialOwner.heading");
    expect(paths).toContain("initialSetup.unavailable");
  });

  it("calls it the box in English, never the server", () => {
    const offending = english().filter(([, text]) => namesTheBoxAServer(text));
    expect(offending).toEqual([]);
  });

  it("still sees the machine named beside an allowed phrase", () => {
    expect(namesTheBoxAServer("Set up this box as the main Waitron server")).toBe(false);
    expect(namesTheBoxAServer("Open Servers on the main box")).toBe(true);
    expect(namesTheBoxAServer("Check its address in Servers before trying again.")).toBe(true);
    expect(namesTheBoxAServer("leave the server, sender email, username and password blank")).toBe(
      true,
    );
    expect(namesTheBoxAServer("Open the Servers page on the main server")).toBe(true);
    expect(namesTheBoxAServer("Open System → Servers; check the mail server")).toBe(false);
  });

  it("calls it servidor in Spanish, never equipo", () => {
    const offending = spanish().filter(([, text]) => /\bequipos?\b/i.test(text));
    expect(offending).toEqual([]);
  });
});

describe("setup's word for the backup location", () => {
  it("reads the Catalan and Valencian tables too", () => {
    const paths = catalan().map(([path]) => path);
    expect(paths).toContain("ca-ES.reset.heading");
    expect(paths).toContain("ca-ES-valencia.reset.heading");
    expect(paths).toContain("initialOwnerCa.heading");
    expect(paths).toContain("initialOwnerValencia.waiting");
    expect(paths).toContain("initialSetupCa.unavailable");
    expect(paths).toContain("initialSetupValencia.unavailable");
  });

  it("says bucket or contenidor only in the field's name", () => {
    const offending = [...english(), ...spanish(), ...catalan()].filter(([, text]) =>
      saysBucket(text),
    );
    expect(offending).toEqual([]);
  });

  it("still sees bucket beside the field's name, or where the name runs on into a longer word", () => {
    expect(saysBucket("Bucket name for your bucket")).toBe(true);
    expect(saysBucket("Nom del contenidor del contenidor")).toBe(true);
    expect(saysBucket("The bucket namespace needs attention.")).toBe(true);
    expect(saysBucket("Check the bucket name; revisa el nom del contenidor.")).toBe(false);
  });
});

it("translates passkeys in Spanish", () => {
  expect(spanish().filter(([, text]) => /\bpasskeys?\b/i.test(text))).toEqual([]);
});
