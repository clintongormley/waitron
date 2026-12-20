import { describe, expect, it } from "vitest";
import { outputLanguage } from "./output-language.js";

describe("outputLanguage", () => {
  it.each([
    ["en-GB", "en"],
    ["es-ES", "es"],
    ["ca-ES", "ca-ES"],
    ["ca-ES-valencia", "ca-ES-valencia"],
    ["fr-FR", "en"],
    ["es-419", "es"],
    ["ca", "en"],
  ] as const)("answers %s with %s", (locale, language) => {
    expect(outputLanguage(locale)).toBe(language);
  });
});
