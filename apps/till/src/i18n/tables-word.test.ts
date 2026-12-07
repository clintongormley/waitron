import { describe, expect, it } from "vitest";
import { CODE_TABLES } from "./codes.js";
import { helpEn, helpEs } from "./help-strings.js";
import { en, es } from "./strings.js";

// The till's screen of tables is "Tables" in English and "Mesas" in Spanish wherever a person sees
// its name (owner, 2026-12-07, A1900). The allowed Spanish phrase names the room, not the screen.
// Weaker than its name: only `en`/`es` in strings.ts, the help strings and the tables in
// `CODE_TABLES` are read, not text written inline in codes.ts's message functions or in components,
// nor the guide pages; and Spanish "plano" is not looked for, since it also names a table layout.
const ALLOWED: Record<"en" | "es", RegExp[]> = {
  en: [],
  es: [/(?<!\p{L})se prepare la sala(?!\p{L})/giu],
};
const OLD_WORD = { en: /\bfloors?\b/i, es: /(?<!\p{L})salas?(?!\p{L})/iu };

function codeSentences(
  value: unknown,
  language: "en" | "es",
  path: string,
  out: [string, string][],
) {
  if (value === null || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) {
    if (key === language && typeof inner === "string") out.push([path, inner]);
    else codeSentences(inner, language, `${path}.${key}`, out);
  }
}

function sentences(language: "en" | "es"): [string, string][] {
  const out: [string, string][] = [];
  const table = language === "en" ? en : es;
  const help = language === "en" ? helpEn : helpEs;
  for (const [key, text] of Object.entries(table)) out.push([`strings.${key}`, text]);
  for (const [key, text] of Object.entries(help)) out.push([`help.${key}`, text]);
  codeSentences(CODE_TABLES, language, "codes", out);
  return out;
}

function saysOldWord(language: "en" | "es", text: string): boolean {
  const rest = ALLOWED[language].reduce((left, phrase) => left.replace(phrase, ""), text);
  return OLD_WORD[language].test(rest);
}

function offending(language: "en" | "es"): [string, string][] {
  return sentences(language).filter(([, text]) => saysOldWord(language, text));
}

describe("the till's name for its screen of tables", () => {
  it("reads the codes' tables, nested tables included, and the help strings", () => {
    for (const language of ["en", "es"] as const) {
      const paths = sentences(language).map(([path]) => path);
      expect(paths).toContain("codes.CODE_MESSAGES.server.internal");
      expect(paths).toContain("codes.CORRECTION_NOT_ADMITTED.voided");
      expect(paths).toContain("help.help.floor.needs_moving");
    }
  });

  it("is Tables in English and Mesas in Spanish", () => {
    expect([
      en["tab.floor"],
      en["floor.title"],
      en["device_zones.floor"],
      en["action.back_to_floor"],
      en["drawer_close.back_to_floor"],
    ]).toEqual(["Tables", "Tables", "Tables", "Back to Tables", "Back to Tables"]);
    expect([
      es["tab.floor"],
      es["floor.title"],
      es["device_zones.floor"],
      es["action.back_to_floor"],
      es["drawer_close.back_to_floor"],
    ]).toEqual(["Mesas", "Mesas", "Mesas", "Volver a Mesas", "Volver a Mesas"]);
  });

  it("never says floor in English", () => {
    expect(offending("en")).toEqual([]);
  });

  // `\b` is ASCII-only, so it would find "sala" inside "revísala".
  it("never says sala in Spanish", () => {
    expect(offending("es")).toEqual([]);
  });

  it("names only phrases the till still holds", () => {
    for (const language of ["en", "es"] as const) {
      for (const phrase of ALLOWED[language]) {
        expect(
          sentences(language).some(([, text]) => new RegExp(phrase.source, "iu").test(text)),
        ).toBe(true);
      }
    }
  });

  it("still sees the old word beside an allowed phrase, and in the plural", () => {
    expect(saysOldWord("es", "Hasta que se prepare la sala. Volver a la sala")).toBe(true);
    expect(saysOldWord("es", "Volver a Salas")).toBe(true);
    expect(saysOldWord("en", "Back to the floors")).toBe(true);
    expect(saysOldWord("es", "Hasta que se prepare la sala.")).toBe(false);
    expect(saysOldWord("es", "revísala")).toBe(false);
  });
});
