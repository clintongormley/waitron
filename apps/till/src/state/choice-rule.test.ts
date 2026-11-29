import { describe, expect, it } from "vitest";
import { choiceRule } from "./choice-rule.js";

const extras = (minPicks: number, maxPicks: number | null) =>
  ({ kind: "extras", minPicks, maxPicks }) as const;

describe("choiceRule", () => {
  it.each([
    ["en-GB", "Choose one"],
    ["es-ES", "Elige uno"],
  ])("asks for one answer from an options list in %s", (locale, rule) => {
    expect(choiceRule({ kind: "options" }, locale)).toBe(rule);
  });

  it.each([
    ["en-GB", "Choose one"],
    ["es-ES", "Elige uno"],
  ])("asks for one size from the variants in %s", (locale, rule) => {
    expect(choiceRule({ kind: "variants" }, locale)).toBe(rule);
  });

  it.each([
    [0, null, "en-GB", "Optional"],
    [0, null, "es-ES", "Opcional"],
    [0, 1, "en-GB", "Choose up to one"],
    [0, 1, "es-ES", "Elige hasta uno"],
    [0, 2, "en-GB", "Choose up to 2"],
    [0, 2, "es-ES", "Elige hasta 2"],
    [1, 1, "en-GB", "Choose one"],
    [1, 1, "es-ES", "Elige uno"],
    [2, 2, "en-GB", "Choose 2"],
    [2, 2, "es-ES", "Elige 2"],
    [1, null, "en-GB", "Choose at least 1"],
    [3, null, "en-GB", "Choose at least 3"],
    [3, null, "es-ES", "Elige al menos 3"],
    [1, 3, "en-GB", "Choose 1 to 3"],
    [2, 4, "es-ES", "Elige de 2 a 4"],
  ])("words an extras list of minimum %s and maximum %s in %s", (min, max, locale, rule) => {
    expect(choiceRule(extras(min, max), locale)).toBe(rule);
  });
});
