import { SUPPORTED_LOCALE_CODES } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { COUNTRY_PACKS, resolveInstalledStartingContentLanguages } from "./registry.js";
import {
  STARTER_CONTENT_LANGUAGES,
  resolveInstalledStarterLanguages,
  starterName,
  starterNames,
  type StarterTranslations,
} from "./starter-languages.js";

const FILE: StarterTranslations<string> = {
  Alpha: { es: "alpha-es", ca: "alpha-ca", "ca-ES-valencia": "alpha-val", gl: "alpha-gl" },
  Shared: { ca: "shared-ca" },
  Gamma: { es: "gamma-es", ca: "gamma-ca", "ca-ES-valencia": "gamma-val", gl: "gamma-gl" },
};

describe("resolveInstalledStarterLanguages", () => {
  it.each([
    ["Madrid", "es-ES", "en", ["es", "en"]],
    ["Madrid", "en-GB", "es", ["es", "en"]],
    ["A Coruña", "gl-ES", "en", ["gl", "es", "en"]],
  ] as const)(
    "%s keeps content languages with %s receipts and explicit %s working language",
    (area, receiptLocale, staffLanguage, languages) => {
      expect(
        resolveInstalledStarterLanguages({ country: "ES", area, receiptLocale, staffLanguage }),
      ).toEqual({ staffLanguage, languages });
    },
  );

  it.each([
    ["ES", "Madrid", "es-ES", "es", ["es", "en"]],
    ["ES", "Barcelona", "ca-ES", "es", ["ca", "es", "en"]],
    ["ES", "Valencia", "es-ES", "es", ["ca-ES-valencia", "es", "en"]],
    ["ES", "A Coruña", "gl-ES", "es", ["gl", "es", "en"]],
    ["ES", "Madrid", "en-GB", "en", ["es", "en"]],
    ["ES", null, "es-ES", "es", ["es", "en"]],
    ["GB", "London", null, "en", ["en"]],
    ["XX", null, "es-ES", "es", ["en"]],
    ["XX", null, null, "en", ["en"]],
  ] as const)(
    "%s / %s with %s receipts: staff %s, languages %j",
    (country, area, receiptLocale, staffLanguage, languages) => {
      expect(resolveInstalledStarterLanguages({ country, area, receiptLocale })).toEqual({
        languages,
        staffLanguage,
      });
    },
  );
});

describe("starterNames", () => {
  it("answers English and each of the venue's languages the entry has", () => {
    expect(starterNames(FILE, "Alpha", ["ca-ES-valencia", "es", "en"])).toStrictEqual({
      en: "Alpha",
      "ca-ES-valencia": "alpha-val",
      es: "alpha-es",
    });
  });

  it("uses shared Catalan under the Valencian key when no override exists", () => {
    expect(starterNames(FILE, "Shared", ["ca-ES-valencia"])).toStrictEqual({
      en: "Shared",
      "ca-ES-valencia": "shared-ca",
    });
    expect(starterName(FILE, "Shared", "ca-ES-valencia")).toBe("shared-ca");
  });

  it("includes English when the languages do not", () => {
    expect(starterNames(FILE, "Alpha", ["es"])).toStrictEqual({ en: "Alpha", es: "alpha-es" });
  });

  it("leaves out a language the entry does not have", () => {
    expect(starterNames(FILE, "Alpha", ["fr", "en"])).toStrictEqual({ en: "Alpha" });
  });

  it("answers only English for a starter with no entry", () => {
    expect(starterNames(FILE, "Beta-missing", ["es", "en"])).toStrictEqual({ en: "Beta-missing" });
  });
});

describe("starterName", () => {
  it("answers the staff language's text", () => {
    expect(starterName(FILE, "Alpha", "es")).toBe("alpha-es");
  });

  it("answers English for en", () => {
    expect(starterName(FILE, "Alpha", "en")).toBe("Alpha");
  });

  it("answers English for a starter with no entry", () => {
    expect(starterName(FILE, "Beta-missing", "es")).toBe("Beta-missing");
    expect(starterName(FILE, "Beta-missing", "en")).toBe("Beta-missing");
  });
});

describe("starter languages", () => {
  it("supports all geography defaults and explicit Basque starter names", () => {
    const languages = new Set<string>();
    for (const pack of COUNTRY_PACKS) {
      for (const area of [undefined, ...pack.administrativeAreas.map(({ name }) => name)]) {
        for (const language of resolveInstalledStartingContentLanguages({
          country: pack.countryCode,
          area,
        }).languages) {
          languages.add(language);
        }
      }
    }
    languages.delete("en");
    expect([...STARTER_CONTENT_LANGUAGES].sort()).toEqual([...languages, "eu"].sort());
  });

  it("offers only the complete screen locales", () => {
    expect(SUPPORTED_LOCALE_CODES).toEqual(["es-ES", "en-GB", "ca-ES", "ca-ES-valencia", "gl-ES"]);
  });
});

it.each(["03", "12", "46"])(
  "keeps Valencian content distinct from receipt and screen languages (%s)",
  (area) => {
    expect(resolveInstalledStartingContentLanguages({ country: "ES", area })).toMatchObject({
      defaultLanguage: "ca-ES-valencia",
      languages: ["ca-ES-valencia", "es", "en"],
    });
    for (const receiptLocale of ["es-ES", "en-GB"])
      expect(resolveInstalledStarterLanguages({ country: "ES", area, receiptLocale })).toEqual({
        staffLanguage: receiptLocale === "es-ES" ? "es" : "en",
        languages: ["ca-ES-valencia", "es", "en"],
      });
  },
);

it.each(["15", "27", "32", "36"])(
  "keeps Galician content distinct from receipt and screen languages (%s)",
  (area) => {
    expect(resolveInstalledStartingContentLanguages({ country: "ES", area })).toMatchObject({
      defaultLanguage: "gl",
      languages: ["gl", "es", "en"],
    });
    for (const receiptLocale of ["es-ES", "en-GB"])
      expect(resolveInstalledStarterLanguages({ country: "ES", area, receiptLocale })).toEqual({
        staffLanguage: receiptLocale === "es-ES" ? "es" : "en",
        languages: ["gl", "es", "en"],
      });
  },
);
