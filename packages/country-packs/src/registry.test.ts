import { contentLanguageChoices, contentLanguageCode, languageDisplayName } from "@waitron/shared";
import { SPAIN_DOCUMENT_ISSUER_NAMES, SPAIN_RECEIPT_SAMPLE_ITEMS } from "@waitron/country-es";
import { VALENCIA_DEMO_TEXT, GALICIA_DEMO_TEXT } from "@waitron/country-packs/demo/testing";
import {
  RECIPIENT_IDENTIFIER_POLICY,
  countryNameFor,
  documentCountryNameFor,
  receiptCountryNameFor,
} from "./registry.js";
import { normalizeRecipientCountryCode } from "./recipient-countries.js";
import { findAdministrativeArea, resolveFiscalJurisdiction } from "@waitron/country";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as registry from "./registry.js";
import {
  COUNTRY_PACKS,
  FISCAL_TERRITORIES,
  VENUE_SETUP_COUNTRY_PACKS,
  chargesTakeawayVat,
  findFiscalModules,
  getCountryPack,
  guestBillLabelsFor,
  getVenueSetupCountryPack,
  isValidVenueTelephone,
  receiptLabelsFor,
  receiptSampleItemsFor,
  resolveInstalledContentLanguageRules,
  resolveInstalledContentLanguageNote,
  resolveInstalledCountryLocale,
  resolveInstalledReceiptLanguageRules,
  resolveInstalledStartingContentLanguages,
  vatRatesFor,
} from "./registry.js";
import { basisPointsToDecimal, rateOn, stringToBasisPoints } from "@waitron/shared";

describe("required content-language wording", () => {
  it.each([
    ["ES", "Barcelona", "Catalonia", "Cataluña", "Catalunya", "Cataluña", "Katalunia"],
    [
      "ES",
      "Valencia",
      "the Valencian Community",
      "la Comunitat Valenciana",
      "la Comunitat Valenciana",
      "Comunidade Valenciana",
      "Valentziako Erkidegoa",
    ],
    ["ES", "A Coruña", "Galicia", "Galicia", "Galícia", "Galicia", "Galizia"],
    [
      "ES",
      "Illes Balears",
      "the Balearic Islands",
      "las Illes Balears",
      "les Illes Balears",
      "Illas Baleares",
      "Balear Uharteak",
    ],
    ["ES", "Madrid", "Spain", "España", "Espanya", "España", "Espainia"],
    ["ES", null, "Spain", "España", "Espanya", "España", "Espainia"],
    ["GB", null, null, null, null, null, null],
    ["XX", null, null, null, null, null, null],
  ])("looks up the area for %s / %s", (country, area, en, es, catalan, galician, basque) => {
    expect(resolveInstalledContentLanguageNote({ country, area })?.area ?? null).toEqual(
      en === null
        ? null
        : {
            en,
            es,
            "ca-ES": catalan,
            "ca-ES-valencia": catalan,
            "gl-ES": galician,
            "eu-ES": basque,
          },
    );
  });
});

describe("installed country packs", () => {
  it("has one pack per unique country code", () => {
    expect(COUNTRY_PACKS.map(({ countryCode }) => countryCode)).toEqual(["ES", "GB"]);
    expect(new Set(COUNTRY_PACKS.map(({ countryCode }) => countryCode)).size).toBe(
      COUNTRY_PACKS.length,
    );
    expect(getCountryPack(" es ")?.countryCode).toBe("ES");
    expect(getCountryPack("XX")).toBeUndefined();
    expect(VENUE_SETUP_COUNTRY_PACKS.map(({ countryCode }) => countryCode)).toEqual(["ES"]);
    expect(getVenueSetupCountryPack(" es ")?.countryCode).toBe("ES");
    expect(getVenueSetupCountryPack("GB")).toBeUndefined();
  });

  it("carries no display name", () => {
    for (const pack of COUNTRY_PACKS) expect(Object.keys(pack)).not.toContain("name");
  });

  it("exposes only supported fiscal territories with complete module selections", () => {
    expect(FISCAL_TERRITORIES).toEqual(["ES-common", "GB-vat"]);
    expect(findFiscalModules("ES-common")).toEqual({ filing: "verifactu", tax: "vat" });
    expect(findFiscalModules("GB-vat")).toEqual({ filing: "none", tax: "none" });
    expect(findFiscalModules("ES-canary")).toBeUndefined();
    expect(findFiscalModules("missing")).toBeUndefined();
    expect(Object.isFrozen(findFiscalModules("ES-common"))).toBe(true);
  });

  it("says which fiscal regions charge takeaway at a different VAT rate", () => {
    expect(chargesTakeawayVat("ES", "ES-common")).toBe(true);
    expect(chargesTakeawayVat("ES", "ES-canary")).toBe(false);
    expect(chargesTakeawayVat("GB", "GB-vat")).toBe(false);
    expect(chargesTakeawayVat("XX", "ES-common")).toBe(false);
    expect(chargesTakeawayVat("ES", "missing")).toBe(false);
  });

  it("gives an area its pack's dine-in and pickable rates and takeaway default", () => {
    const common = getCountryPack("ES")!.fiscalJurisdictions.find(({ id }) => id === "ES-common")!;
    expect(vatRatesFor("ES", "ES-common")).toEqual({
      dineIn: common.dineInVatRates,
      pickable: common.pickableVatRates,
      defaultTakeaway: common.defaultTakeawayVatRate,
    });
    expect(vatRatesFor("ES", "ES-canary")).toBeUndefined();
    expect(vatRatesFor("XX", "ES-common")).toBeUndefined();
    expect(vatRatesFor("ES", "missing")).toBeUndefined();
  });

  it("gives every supported area with modules complete, consistent rate lists in one spelling", () => {
    const supported = COUNTRY_PACKS.flatMap((pack) =>
      pack.fiscalJurisdictions
        .filter(({ supported, modules }) => supported && modules !== undefined)
        .map(({ id }) => [pack.countryCode, id] as const),
    );
    expect(supported.length).toBeGreaterThan(0);
    const oneSpelling = (rate: string) => basisPointsToDecimal(stringToBasisPoints(rate));
    for (const [country, territory] of supported) {
      const rates = vatRatesFor(country, territory);
      expect(rates, territory).toBeDefined();
      const { dineIn, pickable, defaultTakeaway } = rates!;
      expect(() => rateOn(dineIn, "2000-01-01"), territory).not.toThrow();
      for (const { rate } of dineIn) expect(pickable, territory).toContain(rate);
      expect(pickable, territory).toContain(defaultTakeaway);
      for (const rate of [...dineIn.map(({ rate }) => rate), ...pickable, defaultTakeaway]) {
        expect(rate, territory).toBe(oneSpelling(rate));
      }
    }
  });

  it.each(["15", "27", "32", "36"])(
    "Galicia suggests Spanish in %s unless staff chose otherwise",
    (area) => {
      const locales = ["gl-ES", "es-ES", "en-GB"] as const;
      const venue = { country: "ES", area, fallback: "en-GB" } as const;
      expect(resolveInstalledCountryLocale(locales, venue)).toBe("es-ES");
      for (const override of ["es-ES", "gl-ES"])
        expect(resolveInstalledCountryLocale(locales, { ...venue, override })).toBe(override);
      const receipts = resolveInstalledReceiptLanguageRules(venue);
      expect(receipts.defaultLocale).toBe("es-ES");
      expect(receipts.choices).toContain("gl-ES");
    },
  );

  it("resolves venue locales through installed country and area preferences", () => {
    expect(
      resolveInstalledCountryLocale(["es-ES", "en-GB"], {
        country: "ES",
        area: "Barcelona",
        fallback: "en-GB",
      }),
    ).toBe("es-ES");
    const available = ["ca-ES", "ca-ES-valencia", "es-ES", "en-GB"];
    for (const area of ["03", "07", "08", "12", "17", "25", "43", "46"]) {
      expect(
        resolveInstalledCountryLocale(available, { country: "ES", area, fallback: "en-GB" }),
        area,
      ).toBe("es-ES");
    }
    expect(
      resolveInstalledCountryLocale(available, {
        country: "ES",
        area: "46",
        override: "ca-ES-valencia",
        fallback: "en-GB",
      }),
    ).toBe("ca-ES-valencia");
    expect(resolveInstalledCountryLocale(["en-GB"], { country: "GB", fallback: "en-GB" })).toBe(
      "en-GB",
    );
    expect(resolveInstalledCountryLocale(["en-GB"], { country: "XX", fallback: "en-GB" })).toBe(
      "en-GB",
    );
    expect(
      resolveInstalledCountryLocale(["es-ES", "en-GB"], {
        override: "es-ES",
        fallback: "en-GB",
      }),
    ).toBe("es-ES");
    expect(resolveInstalledCountryLocale(["fr-FR"], { country: "XX", fallback: "fr-FR" })).toBe(
      "fr-FR",
    );
    expect(resolveInstalledCountryLocale(["fr-FR"], { country: "XX", fallback: "en-GB" })).toBe(
      "fr-FR",
    );
    expect(resolveInstalledCountryLocale([], { country: "XX", fallback: "en-GB" })).toBe("en-GB");
    expect(
      resolveInstalledCountryLocale(["es-ES", "en-GB"], {
        country: "ES",
        fallback: "en-GB",
      }),
    ).toBe("es-ES");
  });
});

describe("content-language rules", () => {
  const SPAIN_OFFICIAL = ["es", "ca", "ca-ES-valencia", "gl", "eu"];

  it("requires Catalan and Spanish for a Barcelona venue, as language codes", () => {
    expect(
      resolveInstalledContentLanguageRules({ country: "ES", area: "Barcelona" }),
    ).toStrictEqual({ required: ["ca", "es"], official: SPAIN_OFFICIAL });
  });

  it("carries the area's foreign-language notice for a Valencia venue", () => {
    const rules = resolveInstalledContentLanguageRules({ country: "ES", area: "46" });
    expect(rules.required).toEqual(["ca-ES-valencia", "es"]);
    expect(rules.official).toEqual(SPAIN_OFFICIAL);
    expect(rules.foreignLanguageNotice?.minimumForeign).toBe(1);
    expect(Object.keys(rules.foreignLanguageNotice!.text).sort()).toEqual([
      "ca-ES",
      "ca-ES-valencia",
      "en",
      "es",
      "gl-ES",
    ]);
  });

  it("requires Galician and Spanish for an A Coruña venue", () => {
    const rules = resolveInstalledContentLanguageRules({ country: "ES", area: "A Coruña" });
    expect(rules.required).toEqual(["gl", "es"]);
    expect(rules.foreignLanguageNotice?.minimumForeign).toBe(2);
  });

  it("requires Spanish for a Madrid venue", () => {
    expect(resolveInstalledContentLanguageRules({ country: "ES", area: "Madrid" })).toStrictEqual({
      required: ["es"],
      official: SPAIN_OFFICIAL,
    });
  });

  it.each([null, undefined, "missing", "99", "01", "20", "48", "31"])(
    "keeps Spanish enabled for a Spanish venue in %s",
    (area) => {
      expect(resolveInstalledContentLanguageRules({ country: "ES", area })).toStrictEqual({
        required: ["es"],
        official: SPAIN_OFFICIAL,
      });
    },
  );

  it("requires nothing and names no official language for a country with none, or no country", () => {
    for (const country of ["GB", "XX", null])
      expect(resolveInstalledContentLanguageRules({ country, area: "London" })).toStrictEqual({
        required: [],
        official: [],
      });
  });
});

describe("starting content languages", () => {
  it.each([
    [
      { country: "ES", area: "Madrid" },
      { defaultLanguage: "es", languages: ["es", "en"], required: ["es"] },
    ],
    [
      { country: "ES", area: "Barcelona" },
      { defaultLanguage: "ca", languages: ["ca", "es", "en"], required: ["ca", "es"] },
    ],
    [
      { country: "ES", area: "46" },
      {
        defaultLanguage: "ca-ES-valencia",
        languages: ["ca-ES-valencia", "es", "en"],
        required: ["ca-ES-valencia", "es"],
      },
    ],
    [
      { country: "ES", area: "07" },
      { defaultLanguage: "ca", languages: ["ca", "es", "en"], required: ["ca", "es"] },
    ],
    [
      { country: "ES", area: "A Coruña" },
      { defaultLanguage: "gl", languages: ["gl", "es", "en"], required: ["gl", "es"] },
    ],
    [
      { country: "ES", area: "Bizkaia" },
      { defaultLanguage: "es", languages: ["es", "en"], required: ["es"] },
    ],
    [
      { country: "ES", area: null },
      { defaultLanguage: "es", languages: ["es", "en"], required: ["es"] },
    ],
    [
      { country: "GB", area: null },
      { defaultLanguage: "en", languages: ["en"], required: [] },
    ],
    [
      { country: "XX", area: "Barcelona" },
      { defaultLanguage: "en", languages: ["en"], required: [] },
    ],
  ])("starts a new venue in %o with these content languages", (input, expected) => {
    expect(resolveInstalledStartingContentLanguages(input)).toStrictEqual(expected);
  });

  it("requires a language, and switches English on without requiring it, wherever a venue can be set up", () => {
    for (const pack of VENUE_SETUP_COUNTRY_PACKS)
      for (const area of pack.administrativeAreas) {
        if (resolveFiscalJurisdiction(pack, area.code)?.supported !== true) continue;
        const starting = resolveInstalledStartingContentLanguages({
          country: pack.countryCode,
          area: area.code,
        });
        expect(starting.required.length, area.name).toBeGreaterThan(0);
        expect(starting.required, area.name).not.toContain("en");
        expect(starting.languages, area.name).toContain("en");
        expect(starting.languages[0], area.name).toBe(starting.defaultLanguage);
      }
  });
});

describe("receipt-language rules", () => {
  const SPAIN_OFFICIAL = ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"];

  it("fixes a Barcelona venue's receipts to Catalan and carries the reason", () => {
    const rules = resolveInstalledReceiptLanguageRules({ country: "ES", area: "Barcelona" });
    expect(rules.choices).toEqual(SPAIN_OFFICIAL);
    expect(rules.defaultLocale).toBe("ca-ES");
    expect(rules.fixed?.locale).toBe("ca-ES");
    expect(Object.keys(rules.fixed!.reason).sort()).toEqual([
      "ca-ES",
      "ca-ES-valencia",
      "en",
      "es",
      "gl-ES",
    ]);
  });

  it("offers a Madrid venue the official receipt languages, Spanish by default, nothing fixed", () => {
    expect(resolveInstalledReceiptLanguageRules({ country: "es", area: "Madrid" })).toStrictEqual({
      choices: SPAIN_OFFICIAL,
      defaultLocale: "es-ES",
    });
  });

  it("offers nothing for a country with no installed pack, or no country, and defaults to Spanish", () => {
    for (const country of ["XX", null])
      expect(resolveInstalledReceiptLanguageRules({ country, area: "Barcelona" })).toStrictEqual({
        choices: [],
        defaultLocale: "es-ES",
      });
  });
});

describe("receipt labels", () => {
  // Compared with the pack's own entries rather than spelled out: the words are Spanish-domain
  // vocabulary, which this package's English-only guard refuses (`scripts/english-only.test.ts`).
  const spain = getCountryPack("ES")!.receiptLabels!;

  it("A965 labels selects exact English resources and keeps bare or unknown locales Spanish", () => {
    expect(receiptLabelsFor("en-GB").invoice).toBe("Invoice");
    expect(receiptLabelsFor("en-GB")).toBe(spain["en-GB"]);
    expect(receiptLabelsFor("es-ES")).toBe(spain["es-ES"]);
    for (const locale of ["es", "en", "ca", "gl", "eu", "fr-FR", "en-US", "ca-ES-valencia-extra"])
      expect(receiptLabelsFor(locale), locale).toBe(spain["es-ES"]);
  });

  it("finds a locale's sample dishes in the pack that has them, and Spanish ones otherwise", () => {
    expect(receiptSampleItemsFor("ca-ES")).toEqual(SPAIN_RECEIPT_SAMPLE_ITEMS["ca-ES"]);
    expect(receiptSampleItemsFor("fr-FR")).toEqual(SPAIN_RECEIPT_SAMPLE_ITEMS["es-ES"]);
  });

  it("finds a locale's labels in the pack that has them", () => {
    expect(receiptLabelsFor("ca-ES")).toBe(spain["ca-ES"]);
    expect(receiptLabelsFor("ca-ES").date).toBe("Data");
    expect(receiptLabelsFor("ca-ES-valencia")).toBe(spain["ca-ES-valencia"]);
    expect(receiptSampleItemsFor("ca-ES-valencia")).toEqual(
      getCountryPack("ES")!.receiptSampleItems!["ca-ES-valencia"],
    );
    expect(receiptLabelsFor("es-ES")).toBe(spain["es-ES"]);
    expect(receiptLabelsFor("es-ES").date).not.toBe("Data");
  });

  it("finds a locale's guest's bill words as it finds its receipt labels, Spain's Spanish ones otherwise", () => {
    const guest = getCountryPack("ES")!.guestBillLabels!;
    for (const locale of ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])
      expect(guestBillLabelsFor(locale), locale).toBe(guest[locale]);
    for (const locale of ["es", "en", "ca", "gl", "eu", "fr-FR", "en-US", "ca-ES-valencia-extra"])
      expect(guestBillLabelsFor(locale), locale).toBe(guest["es-ES"]);
  });

  it.each(["constructor", "__proto__", "toString"])(
    "gives Spain's Spanish words for %s, a name every object inherits",
    (locale) => {
      const pack = getCountryPack("ES")!;
      expect(receiptLabelsFor(locale)).toBe(spain["es-ES"]);
      expect(guestBillLabelsFor(locale)).toBe(pack.guestBillLabels!["es-ES"]);
      expect(receiptSampleItemsFor(locale)).toBe(pack.receiptSampleItems!["es-ES"]);
    },
  );

  it("prints Spain's Spanish labels for a locale no installed pack labels", () => {
    for (const locale of ["es", "fr-FR"]) expect(receiptLabelsFor(locale)).toBe(spain["es-ES"]);
  });
});

describe("holiday calendars", () => {
  it("installs Spain's holiday data and two local holidays a year, and none for Great Britain", () => {
    const spain = getCountryPack("ES")!;
    expect(spain.holidayCalendar?.localEntryLimit).toBe(2);
    expect(getCountryPack("GB")!.holidayCalendar).toBeUndefined();
  });

  it("finds a stored province's region through the installed pack", () => {
    const spain = getCountryPack("es")!;
    for (const stored of ["Sevilla", "41"]) {
      const code = findAdministrativeArea(spain, stored)!.code;
      expect(spain.holidayCalendar!.regionForProvince(code)).toBe("01");
    }
    expect(findAdministrativeArea(spain, "Nowhere")).toBeUndefined();
  });
});

describe("installed demo geography", () => {
  it.each([
    "08",
    "17",
    "25",
    "43",
    "07",
    "Barcelona",
    "Girona",
    "Gerona",
    "Lleida",
    "Lérida",
    "Tarragona",
    "Balears, Illes",
    "Illes Balears",
  ])("resolves %s without changing the company or department identity", async (area) => {
    const registry = await import("./registry.js");
    expect(registry).toHaveProperty("resolveInstalledDemoIdentity", expect.any(Function));
    const result = registry.resolveInstalledDemoIdentity({ country: " es ", area });
    expect(result).toStrictEqual({
      ...getCountryPack("ES")!.demo,
      dataSet: "casa-delgado-ca",
      venueName: "Can Delgado",
    });
  });
  it.each([undefined, null, "Madrid", "28", "unknown", "constructor", "__proto__"])(
    "retains the country default for %s",
    async (area) => {
      const registry = await import("./registry.js");
      expect(registry).toHaveProperty("resolveInstalledDemoIdentity", expect.any(Function));
      expect(registry.resolveInstalledDemoIdentity({ country: "ES", area })).toStrictEqual(
        getCountryPack("ES")!.demo,
      );
      expect(registry.resolveInstalledDemoIdentity({ country: "GB", area })).toStrictEqual(
        getCountryPack("GB")!.demo,
      );
    },
  );
  it("does not manufacture an identity for an unknown or absent country", async () => {
    const registry = await import("./registry.js");
    expect(registry).toHaveProperty("resolveInstalledDemoIdentity", expect.any(Function));
    expect(registry.resolveInstalledDemoIdentity({ country: "XX", area: "08" })).toBeUndefined();
    expect(registry.resolveInstalledDemoIdentity({ area: "08" })).toBeUndefined();
    expect(getVenueSetupCountryPack("GB")).toBeUndefined();
  });
});

it.each([
  "03",
  "12",
  "46",
  "Alicante",
  "Alacant",
  VALENCIA_DEMO_TEXT.castellonAlias,
  VALENCIA_DEMO_TEXT.castelloAlias,
  "Valencia",
  VALENCIA_DEMO_TEXT.city,
  VALENCIA_DEMO_TEXT.province,
])("resolves the Valencian demo from stored province %s", async (area) => {
  const { resolveInstalledDemoIdentity } = await import("./registry.js");
  expect(resolveInstalledDemoIdentity({ country: "ES", area })).toStrictEqual({
    ...getCountryPack("ES")!.demo,
    dataSet: "casa-delgado-valencia",
    venueName: VALENCIA_DEMO_TEXT.venueName,
  });
});

it.each(["15", "27", "32", "36", ...GALICIA_DEMO_TEXT.provinceAliases])(
  "resolves the Galician demo from stored province %s",
  async (area) => {
    const { resolveInstalledDemoIdentity } = await import("./registry.js");
    expect(resolveInstalledDemoIdentity({ country: "ES", area })).toStrictEqual({
      ...getCountryPack("ES")!.demo,
      dataSet: "casa-delgado-gl",
      venueName: "A Casa Delgado",
    });
  },
);

describe("recipient country names", () => {
  it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "names ES in receipt language %s",
    (locale) => {
      expect(receiptCountryNameFor("ES", locale)).toBe(getCountryPack("ES")!.countryNames![locale]);
    },
  );
  it.each(["unknown", "es", "constructor", "toString"])(
    "keeps Spain receipts Spanish for %s",
    (locale) => {
      expect(receiptCountryNameFor("ES", locale)).toBe(
        getCountryPack("ES")!.countryNames!["es-ES"],
      );
    },
  );
  it("names countries in the screen language and falls back to English", () => {
    expect(countryNameFor("ES", "en-GB")).toBe("Spain");
    expect(countryNameFor("ES", "unknown")).toBe("Spain");
  });
  it.each(["XX"])("keeps the country code for an unlabelled country %s", (code) => {
    expect(countryNameFor(code, "en-GB")).toBe(code);
    expect(receiptCountryNameFor(code, "es-ES")).toBe(code);
  });
  it("names a country in British English where American English differs", () => {
    expect(countryNameFor("VI", "en-GB")).toBe("US Virgin Islands");
    expect(countryNameFor("VI", "en-US")).toBe("U.S. Virgin Islands");
  });
  it("keeps a stored country name with an accented letter as stored", () => {
    const stored = getCountryPack("ES")!.countryNames!["es-ES"]!;
    expect(stored).toMatch(/[^\p{ASCII}]/u);
    expect(countryNameFor(stored, "en-GB")).toBe(stored);
  });
});

it("keeps the country name Spanish for the screen's bare-language alias", () => {
  expect(countryNameFor("ES", "es")).toBe(getCountryPack("ES")!.countryNames!["es-ES"]);
});

describe("recipient countries without installed packs", () => {
  it.each([
    ["FR", "France"],
    ["GB", "United Kingdom"],
    ["IE", "Ireland"],
    ["HK", "Hong Kong SAR China"],
  ])("names %s on English screens without installing a venue pack", (code, name) => {
    expect(countryNameFor(code, "en-GB")).toBe(name);
    expect(countryNameFor(code, "invalid_locale")).toBe(name);
    expect(countryNameFor(code, "unknown")).toBe(name);
  });
  it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "names a French address in receipt language %s rather than a recipient pack default",
    (locale) => {
      const name = new Intl.DisplayNames([locale], { type: "region" }).of("FR");
      expect(receiptCountryNameFor("FR", locale)).toBe(name);
      expect(countryNameFor("FR", locale)).toBe(name);
    },
  );
  it.each(["es", "unknown", "invalid_locale", ""])(
    "uses the actual Spanish receipt-word fallback for a foreign address at %s",
    (locale) => {
      const name = new Intl.DisplayNames(["es-ES"], { type: "region" }).of("FR");
      expect(receiptCountryNameFor("FR", locale)).toBe(name);
    },
  );
  it.each(["XX", "ZZ", "EU", "ESP", "123", ""])("keeps unassigned stored code %s raw", (code) => {
    expect(countryNameFor(code, "en-GB")).toBe(code);
    expect(receiptCountryNameFor(code, "ca-ES")).toBe(code);
  });
});

describe("identity-document issuing country names", () => {
  const SPECIAL = ["QU", "XB", "XG", "XN", "XU"];
  it("names exactly the issuing codes that are not postal countries", () => {
    const special = RECIPIENT_IDENTIFIER_POLICY.documentCountryCodes.filter(
      (code) => normalizeRecipientCountryCode(code) === undefined,
    );
    expect(special).toEqual(SPECIAL);
    expect(Object.keys(SPAIN_DOCUMENT_ISSUER_NAMES.en).sort()).toEqual(SPECIAL);
    expect(Object.keys(SPAIN_DOCUMENT_ISSUER_NAMES.es).sort()).toEqual(SPECIAL);
  });
  it.each(SPECIAL)("names %s in English and Spanish rather than showing the code", (code) => {
    const english = documentCountryNameFor(code, "en-GB");
    const spanish = documentCountryNameFor(code, "es-ES");
    expect(english).not.toBe(code);
    expect(spanish).not.toBe(code);
    expect(spanish).not.toBe(english);
    expect(documentCountryNameFor(code, "es")).toBe(spanish);
    expect(documentCountryNameFor(code, "unknown")).toBe(english);
    expect(documentCountryNameFor(code, "invalid_locale")).toBe(english);
    expect(documentCountryNameFor(code, "ca-ES")).toBe(english);
  });
  it("names the European Central Bank in both languages", () => {
    expect(documentCountryNameFor("XB", "en-GB")).toBe("European Central Bank");
    expect(documentCountryNameFor("XB", "es-ES")).toBe(SPAIN_DOCUMENT_ISSUER_NAMES.es.XB);
  });
  it.each(["en-GB", "es-ES", "ca-ES"])(
    "names an ordinary country as the postal list does in %s",
    (locale) => {
      expect(documentCountryNameFor("FR", locale)).toBe(countryNameFor("FR", locale));
    },
  );
  it("leaves the special codes out of the postal country names", () => {
    expect(countryNameFor("XB", "en-GB")).toBe("XB");
  });
});

it("names countries in English for a stored English receipt with English words", () => {
  expect(receiptCountryNameFor("ES", "en-GB")).toBe("Spain");
  expect(receiptCountryNameFor("FR", "en-GB")).toBe("France");
});

describe("country time-zone policy", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["ES", "Europe/Madrid", "Europe/Madrid"],
    [" es ", " Atlantic/Canary ", "Atlantic/Canary"],
    ["GB", "GB", "Europe/London"],
    ["GB", "Europe/Belfast", "Europe/London"],
  ])("allows %s creation with %s", (country, value, expected) => {
    expect(registry.requireCountryTimeZone(country, value)).toBe(expected);
  });

  it.each([
    ["ES", undefined, "missing"],
    ["ES", null, "missing"],
    ["ES", "", "missing"],
    ["ES", "   ", "missing"],
    ["ES", "Invalid/Zone", "invalid"],
    ["ES", "+02:00", "invalid"],
    ["ES", 12, "invalid"],
    ["ES", "Europe/London", "country"],
    ["ES", "US/Eastern", "country"],
    ["GB", "Europe/Madrid", "country"],
    ["XX", "Europe/London", "country"],
  ])("refuses %s creation with %j for %s", (country, value, reason) => {
    expect(() => registry.requireCountryTimeZone(country, value)).toThrowError(
      expect.objectContaining({ code: "venue.time_zone_invalid", params: { reason } }),
    );
  });

  it("does not enable unsupported fiscal territories when a zone is allowed", () => {
    expect(registry.requireCountryTimeZone("ES", "Atlantic/Canary")).toBe("Atlantic/Canary");
    expect(findFiscalModules("ES-canary")).toBeUndefined();
    expect(getVenueSetupCountryPack("GB")).toBeUndefined();
  });

  it("propagates formatter failure instead of classifying the venue as repairable", () => {
    const failure = new Error("formatter unavailable");
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function () {
      throw failure;
    });
    expect(() => registry.requireCountryTimeZone("ES", "Europe/Madrid")).toThrow(failure);
  });
});

it("supplies pack-owned short variant names to the language picker", () => {
  expect(getCountryPack("ES")!.contentLanguageNames).toMatchObject({
    "ca-ES-valencia": { en: "Valencian", es: "valenciano", ca: "valencià" },
    gl: { gl: "galego" },
    eu: { eu: "euskara" },
  });
  const presentation = registry.installedContentLanguagePresentation();
  expect(contentLanguageChoices("en-GB", presentation)).toContainEqual({
    code: "ca-ES-valencia",
    name: "Valencian",
  });
  expect(languageDisplayName("ca-ES-valencia", "es-ES", false, presentation)).toBe("valenciano");
});

it.each(["ca-ES", "ca-ES-valencia"])("names Valencian in the %s language picker", (locale) => {
  const presentation = registry.installedContentLanguagePresentation();
  expect(contentLanguageChoices(locale, presentation)).toContainEqual({
    code: "ca-ES-valencia",
    name: "Valencià",
  });
  expect(languageDisplayName("ca-ES-valencia", locale, false, presentation)).toBe("valencià");
});

it("names each Spanish receipt language in its own language", () => {
  const presentation = registry.installedContentLanguagePresentation();
  const own = (tag: string) => languageDisplayName(tag, tag, true, presentation);
  expect(["ca-ES-valencia", "gl-ES", "eu-ES"].map(own)).toEqual(["Valencià", "Galego", "Euskara"]);
});

it("names every Spanish receipt language in Galician", () => {
  const presentation = registry.installedContentLanguagePresentation();
  const spain = getCountryPack("ES")!;
  const choices = spain.invoiceLocales.map((tag) => {
    expect(spain.contentLanguageNames?.[contentLanguageCode(tag)]?.gl, tag).toBeDefined();
    return languageDisplayName(tag, "gl-ES", true, presentation);
  });
  expect(choices).toEqual(["Castelán", "Catalán", "Valenciano", "Galego", "Éuscaro"]);
});

describe("venue telephone validation", () => {
  it.each([
    ["512 345 678", "ES", false],
    ["+34 512 345 678", "ES", false],
    ["00 34 512 345 678", "ES", false],
    ["+00 34 512 345 678", "ES", false],
    ["600 123 456", "ES", true],
    ["+34 612-345-678", "ES", true],
    ["0034 612-345-678", "ES", true],
    ["+44 7700 900123", "ES", true],
    ["0044 7700 900123", "ES", true],
    ["+44 ABC 900123", "ES", false],
    ["512 345 678", "GB", true],
    ["512 345 678", "XX", true],
    ["512 345 678", undefined, true],
  ])("checks %s for %s: %s", (number, country, valid) => {
    expect(isValidVenueTelephone(number, country)).toBe(valid);
  });
});
