import { describe, expect, it } from "vitest";
import { ALLERGEN_CODES, CEREAL_KINDS, NUT_KINDS } from "../menu-document/allergens.js";
import { allergenKindName } from "./nutrition-names.js";
import { allergenLabel, allergenName, dietName, nutritionWords } from "./nutrition-names.js";

describe("staff nutrition names", () => {
  it("preserves the Basque kitchen ticket names for every allergen and kind", () => {
    const names = ALLERGEN_CODES.map((code) => [code, allergenName(code, "eu-ES")]);
    const kinds = [...CEREAL_KINDS, ...NUT_KINDS].map((kind) => [
      kind,
      allergenKindName(kind, "eu-ES"),
    ]);
    expect(Object.fromEntries([...names, ...kinds])).toEqual({
      gluten: "Glutena duten zerealak",
      crustaceans: "Krustazeoak",
      eggs: "Arrautzak",
      fish: "Arraina",
      peanuts: "Kakahueteak",
      soybeans: "Soja",
      milk: "Esnea",
      nuts: "Oskoldun fruitu lehorrak",
      celery: "Apioa",
      mustard: "Ziapea",
      sesame: "Sesamo-haziak",
      sulphites: "Sufre dioxidoa eta sulfitoak",
      lupin: "Lupinuak",
      molluscs: "Moluskuak",
      wheat: "Garia",
      rye: "Zekalea",
      barley: "Garagarra",
      oats: "Oloa",
      spelt: "Espelta",
      kamut: "Khorasan garia",
      almonds: "Arbendolak",
      hazelnuts: "Hurrak",
      walnuts: "Intxaurrak",
      cashews: "Anakardoak",
      pecans: "Pekan-intxaurrak",
      brazil_nuts: "Brasilgo intxaurrak",
      pistachios: "Pistatxoak",
      macadamia: "Makadamia edo Queenslandeko intxaurrak",
    });
  });

  it.each(["eu", "eu-ES"])("uses Basque staff labels in %s", (locale) => {
    expect(allergenLabel("gluten", { kinds: ["wheat"] }, locale)).toBe(
      "Glutena duten zerealak (Garia)",
    );
    expect(allergenLabel("nuts", { kinds: ["almonds"] }, locale)).toBe(
      "Oskoldun fruitu lehorrak (Arbendolak)",
    );
    expect(dietName("vegan", locale)).toBe("Beganoa");
    expect(dietName("vegetarian", locale)).toBe("Begetarianoa");
    expect(dietName("no_meat", locale)).toBe("Haragirik gabe");
    expect(dietName("no_fish", locale)).toBe("Arrainik gabe");
  });

  it("keeps the staff English fallback for unsupported locales", () => {
    expect(allergenName("milk", "fr")).toBe("Milk");
    expect(dietName("vegetarian", "fr")).toBe("Vegetarian");
  });

  it("keeps guest wording separate from the Catalan staff and ticket names", () => {
    expect(nutritionWords("ca").sulphites).toBe("Anhídrid sulfurós i sulfits");
    expect(nutritionWords("ca").macadamia).toBe("Nous de macadàmia");
    expect(allergenName("sulphites", "ca-ES")).toBe("Diòxid de sofre i sulfits");
  });

  it("uses Valencian allergen overrides and the shared Catalan diet wording", () => {
    expect(allergenLabel("nuts", { kinds: ["almonds"] }, "ca-ES-valencia")).toBe(
      "Fruits de corfa (Ametles)",
    );
    expect(dietName("vegetarian", "ca-ES-valencia")).toBe("Vegetarià");
  });

  it.each(["gl", "gl-ES"])("uses the Galician staff allergen names in %s", (locale) => {
    expect(allergenLabel("gluten", { kinds: ["barley"] }, locale)).toBe(
      "Cereais con glute (Cebada)",
    );
  });

  it.each(["gl", "gl-ES"])(
    "shares the four agreed Galician allergen names with guests in %s",
    (locale) => {
      const guestWords = nutritionWords("gl");
      expect({
        lupin: allergenName("lupin", locale),
        barley: allergenKindName("barley", locale),
        cashews: allergenKindName("cashews", locale),
        brazil_nuts: allergenKindName("brazil_nuts", locale),
      }).toEqual({
        lupin: guestWords.lupin,
        barley: guestWords.barley,
        cashews: guestWords.cashews,
        brazil_nuts: guestWords.brazil_nuts,
      });
    },
  );

  it.each(["gl", "gl-ES"])("uses the Galician diet wording in %s", (locale) => {
    expect(dietName("no_fish", locale)).toBe("Sen peixe");
  });

  it.each(["ca", "ca-ES-valencia"])("names every allergen and kind in %s", (locale) => {
    for (const code of ALLERGEN_CODES) {
      expect(allergenName(code, locale), code).toMatch(/\S/);
    }
    for (const kind of [...CEREAL_KINDS, ...NUT_KINDS]) {
      expect(allergenKindName(kind, locale), kind).toMatch(/\S/);
    }
  });

  it.each(["es", "es-ES"])("names dietary declarations in Spanish for %s", (locale) => {
    expect(dietName("no_fish", locale)).toBe("Sin pescado");
  });

  it("uses Spanish allergen names and the English diet fallback for an unlisted Spanish locale", () => {
    expect(allergenName("milk", "es-MX")).toBe("Leche");
    expect(dietName("no_fish", "es-MX")).toBe("No fish");
  });

  it("keeps unknown kinds as entered in a localised label", () => {
    expect(allergenLabel("nuts", { kinds: ["almonds", "toString"] }, "es-ES")).toBe(
      "Frutos de cáscara (Almendras, toString)",
    );
  });
});

describe("allergen names", () => {
  it.each(["constructor", "toString", "__proto__", "es-ES\n"])(
    "falls back to the English allergen name for unsupported locale %j",
    (locale) => {
      expect(allergenName("milk", locale)).toBe("Milk");
    },
  );

  it("names all EU-14 codes in English and Spanish", () => {
    for (const c of ALLERGEN_CODES) {
      expect(nutritionWords("en")[c]).toBeTruthy();
      expect(nutritionWords("es")[c]).toBeTruthy();
    }
  });

  it("resolves by locale and falls back to en then the raw code", () => {
    expect(allergenName("milk", "es")).toBe("Leche");
    expect(allergenName("milk", "fr")).toBe("Milk");
    expect(allergenName("unknown", "es")).toBe("unknown");
  });

  it.each(["constructor", "toString", "__proto__", "wheat", "vegan"])(
    "renders non-allergen key %s as the raw code",
    (code) => {
      expect(allergenName(code, "en")).toBe(code);
      expect(allergenName(code, "es-ES")).toBe(code);
    },
  );

  it("strips a BCP-47 region subtag before the lookup (es-ES → Spanish)", () => {
    expect(allergenName("milk", "es-ES")).toBe("Leche");
  });
});
