import { describe, expect, it } from "vitest";
import { OUTPUT_LANGUAGES, isOutputLanguage, outputLanguage } from "./output-language.js";

describe("outputLanguage", () => {
  it.each([
    ["en-GB", "en"],
    ["es-ES", "es"],
    ["ca-ES", "ca-ES"],
    ["ca-ES-valencia", "ca-ES-valencia"],
    ["fr-FR", "en"],
    ["es-419", "es"],
    ["ES", "en"],
    ["es", "en"],
    ["en-US", "en"],
    ["ca", "en"],
  ] as const)("answers %s with %s", (locale, language) => {
    expect(outputLanguage(locale)).toBe(language);
  });

  it("answers Galician with English until the Galician work adds its downloads", () => {
    expect(outputLanguage("gl-ES")).toBe("en");
  });
});

describe("isOutputLanguage", () => {
  it("accepts each output language and nothing else", () => {
    expect(OUTPUT_LANGUAGES).toEqual(["en", "es", "ca-ES", "ca-ES-valencia"]);
    for (const language of OUTPUT_LANGUAGES) expect(isOutputLanguage(language)).toBe(true);
    for (const tag of ["en-GB", "es-ES", "ES", "ca", "ca-es", "", null])
      expect(isOutputLanguage(tag)).toBe(false);
  });
});
