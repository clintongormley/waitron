import { describe, expect, it } from "vitest";
import { PACK_WORDS, PART_WORDS, type PackLocale } from "./pack-words.js";

// The pack calls the Waitron machine "the box" in English and "servidor" in Spanish, never
// "equipo" (owner, 2026-11-22). Weaker than its name: only `PACK_WORDS` and `PART_WORDS` are read,
// and a function's words only for the sample arguments below.
function sentences(value: unknown, path: string, out: [string, string][]): void {
  if (typeof value === "string") out.push([path, value]);
  else if (typeof value === "function") {
    const args = Array.from({ length: value.length }, (_, index) => `${index + 1}`);
    out.push([path, String((value as (...args: string[]) => unknown)(...args))]);
  } else if (value !== null && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) sentences(inner, `${path}.${key}`, out);
  }
}

function words(locale: PackLocale): [string, string][] {
  const out: [string, string][] = [];
  sentences(PACK_WORDS[locale], "pack", out);
  sentences(PART_WORDS[locale], "part", out);
  return out;
}

describe("the recovery pack's word for the Waitron machine", () => {
  it("reads both tables, nested ones and functions included", () => {
    const paths = words("en").map(([path]) => path);
    expect(paths).toContain("pack.part.bucket");
    expect(paths).toContain("part.bucket.steps.0");
    expect(paths).toContain("part.keyChangedOn");
  });

  it("calls it the box in English, never the server", () => {
    expect(words("en").filter(([, text]) => /\bservers?\b/i.test(text))).toEqual([]);
  });

  it("calls it servidor in Spanish, never equipo", () => {
    expect(words("es").filter(([, text]) => /\bequipos?\b/i.test(text))).toEqual([]);
  });
});

// The continuous copy's place is "your backup location" (owner, 2026-12-02): "bucket" appears only
// in the field's name. Same tables, same limits as above.
function saysBucket(text: string): boolean {
  return /\bbuckets?\b/i.test(text.replace(/\b(bucket name|nombre del bucket)\b/gi, ""));
}

describe("the recovery pack's word for the backup location", () => {
  it("says bucket only in the field's name", () => {
    expect([...words("en"), ...words("es")].filter(([, text]) => saysBucket(text))).toEqual([]);
  });

  it("still sees bucket beside the field's name, or where the name runs on into a longer word", () => {
    expect(saysBucket("Bucket name for your bucket")).toBe(true);
    expect(saysBucket("The bucket namespace needs attention.")).toBe(true);
    expect(saysBucket("Check the bucket name; revisa el nombre del bucket.")).toBe(false);
  });
});
