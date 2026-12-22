import { describe, expect, it } from "vitest";
import { isPackCoverLocale, packCoverLocaleFor } from "./pack-words.js";

describe("pack cover locales", () => {
  it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])("%s is a cover locale", (locale) => {
    expect(isPackCoverLocale(locale)).toBe(true);
  });

  it.each([["fr"], [42], [undefined]])("%s is not a cover locale", (locale) => {
    expect(isPackCoverLocale(locale)).toBe(false);
  });

  it.each([
    ["es-MX", "es"],
    ["fr-FR", "en"],
    ["ca-ES", "ca-ES"],
    ["ca-ES-valencia", "ca-ES-valencia"],
    ["gl-ES", "gl-ES"],
  ])("%s draws the cover in %s", (locale, cover) => {
    expect(packCoverLocaleFor(locale)).toBe(cover);
  });
});
