import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RESTRICTED_DOWNLOAD_WORDS } from "./restricted-page.js";
import { REPLACED_PAGE_WORDS, SHUTDOWN_WAIT_WORDS, WAITING_PAGE_WORDS } from "./waiting-page.js";

const regionalLocales = ["ca-ES", "ca-ES-valencia"] as const;

describe("waiting page wording", () => {
  // Reads the module's source as text; it does not observe what loads at runtime.
  it("imports only types", () => {
    const source = readFileSync(new URL("./waiting-page.ts", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^\s*import\b/.test(line));
    expect(imports.length).toBeGreaterThan(0);
    for (const line of imports) expect(line).toMatch(/^import type\b/);
  });

  it("gives every language the same parts", () => {
    for (const words of Object.values(WAITING_PAGE_WORDS)) {
      expect(words.title).toHaveLength(2);
      expect(words.body).toHaveLength(2);
      expect(words.otherBox).not.toBe("");
    }
  });

  it.each(regionalLocales)("uses singular and plural wait times in %s", (locale) => {
    const { carryOn } = WAITING_PAGE_WORDS[locale];
    const download = RESTRICTED_DOWNLOAD_WORDS[locale];
    expect(carryOn.throttled(1)).toMatch(/\bun minut\b/);
    expect(carryOn.throttled(2)).toMatch(/\b2 minuts\b/);
    expect(download.throttled(1)).toMatch(/\bun minut\b/);
    expect(download.throttled(2)).toMatch(/\b2 minuts\b/);
  });

  it.each(regionalLocales)("explains what sign-in does on the stopped page in %s", (locale) => {
    expect(SHUTDOWN_WAIT_WORDS[locale].body).toContain("Inicia la sessió");
  });

  it.each(regionalLocales)("says the venue was unchanged after sign-in refusal in %s", (locale) => {
    expect(WAITING_PAGE_WORDS[locale].carryOn.signInRefused).toContain("No s’ha canviat res.");
    expect(RESTRICTED_DOWNLOAD_WORDS[locale].signInRefused).toContain("No s’ha canviat res.");
  });

  it.each(regionalLocales)("names the replacement guide's language in %s", (locale) => {
    expect(REPLACED_PAGE_WORDS[locale].guide).toContain("(en anglès)");
  });
});
