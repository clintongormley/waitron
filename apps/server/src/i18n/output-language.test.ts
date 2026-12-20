import { describe, expect, it } from "vitest";
import { englishOrSpanish } from "./output-language.js";

describe("englishOrSpanish", () => {
  it.each([
    ["en", "en"],
    ["es", "es"],
    ["ca-ES", "en"],
    ["ca-ES-valencia", "en"],
  ] as const)("answers %s with %s", (language, narrowed) => {
    expect(englishOrSpanish(language)).toBe(narrowed);
  });
});
