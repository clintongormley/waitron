import { readFile } from "node:fs/promises";
import {
  DEMO_BASELINE_FIXTURE_ROOTS,
  GALICIA_DEMO_TEXT,
} from "@waitron/country-packs/demo/testing";
const catalan = (
  JSON.parse(
    await readFile(
      new URL("catalan-names.json", DEMO_BASELINE_FIXTURE_ROOTS["casa-delgado-es"]),
      "utf8",
    ),
  ) as { plain: Record<string, string> }
).plain;
import { describe, expect, it } from "vitest";
import { CALENDAR_COLOURS } from "@waitron/shared";
import { resolveFiscalJurisdiction } from "@waitron/country";
import type { CountryDemoIdentity, CountryPack, DemoPlainText } from "@waitron/country";
import { COUNTRY_PACKS, VENUE_SETUP_COUNTRY_PACKS, getCountryPack } from "@waitron/country-packs";
import { ALL_MODULES } from "../../src/modules.js";
import { CASA_DELGADO, DELI_TAKEAWAY, MENU_DEL_DIA, PRODUCT_OPTION_LISTS } from "./testing/data.js";
import { DEMO_TABLES, DEMO_ZONES } from "./testing/data.js";
import { DEMO_STAFF } from "./testing/data.js";
import { DEMO_ADJUSTMENT_REASONS } from "./testing/data.js";
import {
  DEMO_DATA_SETS,
  demoContentLanguages,
  demoDataSet,
  demoDataSetFor,
  demoLanguagesFor,
  demoPlainText,
  inLanguages,
  type DemoDataSet,
} from "./data-set.js";

type Text = Readonly<Record<string, string>>;

/** Every customer-facing text a data set carries, each with where it sits. */
function customerTexts(set: DemoDataSet): [string, Text][] {
  const texts: [string, Text][] = [];
  const { restaurant, deli, lunch, drinksCustomerName } = set.menus;
  texts.push(["drinks menu", drinksCustomerName]);
  for (const [menuName, menu] of Object.entries({ restaurant, deli, lunch })) {
    texts.push([`${menuName} menu`, menu.customerName]);
    for (const category of menu.categories) {
      texts.push([`${menuName} section ${category.name.en}`, category.name]);
      for (const product of category.products) {
        const where = `${menuName} ${product.image}`;
        texts.push([where, product.customerName]);
        if (product.description !== undefined)
          texts.push([`${where} description`, product.description]);
        if (product.unit !== undefined) {
          texts.push([`${where} unit name`, product.unit.name]);
          texts.push([`${where} unit abbreviation`, product.unit.abbreviation]);
        }
        for (const variant of product.variants ?? [])
          texts.push([`${where} variant ${variant.customerName.en}`, variant.customerName]);
      }
    }
  }
  for (const { productImage, lists } of set.productOptionLists) {
    for (const list of lists) {
      texts.push([`${productImage} option list ${list.name}`, list.customerName]);
      for (const label of list.labels)
        texts.push([`${productImage} option ${list.name}/${label.name}`, label.customerName]);
    }
  }
  for (const { productImage, lists } of set.productExtraLists)
    for (const list of lists)
      texts.push([`${productImage} extras list ${list.name}`, list.customerName]);
  for (const reason of set.adjustmentReasons)
    texts.push([`adjustment reason ${reason.names.en}`, reason.names]);
  return texts;
}

describe("demo data sets", () => {
  it.each([
    ["casa-delgado-ca", "en"],
    ["casa-delgado-ca", "es"],
    ["casa-delgado-valencia", "en"],
    ["casa-delgado-valencia", "es"],
    ["casa-delgado-gl", "en"],
    ["casa-delgado-gl", "es"],
  ] as const)("selects %s station text in the %s seed language", (id, locale) => {
    const set = demoDataSet(id);
    expect(demoPlainText(set.stations.kitchen, set, locale)).toBe(set.stations.kitchen[locale]);
  });

  it("gives every country pack distinct named colours for its top-level categories", () => {
    for (const pack of COUNTRY_PACKS.filter((pack) => pack.demo !== undefined)) {
      const set = demoDataSetFor(pack.demo!);
      const categories = [set.menus.restaurant, set.menus.deli, set.menus.lunch].flatMap(
        (menu) => menu.categories,
      );
      for (const category of categories)
        expect(CALENDAR_COLOURS, `${pack.countryCode}: ${category.name.en}`).toContain(
          category.color,
        );
      expect(new Set(categories.map((category) => category.color)).size).toBe(categories.length);
    }
  });

  it("gives every country pack the same four bar sections and their drinks, bottled beer and Coca-Cola Zero included", () => {
    for (const pack of COUNTRY_PACKS.filter((pack) => pack.demo !== undefined)) {
      const set = demoDataSetFor(pack.demo!);
      const sections = set.menus.restaurant.categories.filter(
        (category) => category.station === "bar",
      );
      expect(
        sections.map((section) => [section.name, section.products.map((product) => product.image)]),
      ).toEqual([
        [
          {
            en: "Cocktails",
            es: "Cócteles",
            ca: "Còctels",
            "ca-ES-valencia": "Còctels",
            gl: "Cócteles",
          },
          ["negroni.png"],
        ],
        [
          {
            en: "Wine and beer",
            es: "Vino y cerveza",
            ca: "Vi i cervesa",
            "ca-ES-valencia": "Vi i cervesa",
            gl: "Viño e cervexa",
          },
          ["vino-tinto.png", "cana-cerveza.png", "botellin-cerveza.png"],
        ],
        [
          {
            en: "Soft drinks",
            es: "Refrescos",
            ca: "Refrescos",
            "ca-ES-valencia": "Refrescos",
            gl: "Refrescos",
          },
          ["refresco-cola.png", "agua-mineral.png", "zumo-naranja.png", "coca-cola-zero-lata.png"],
        ],
        [
          { en: "Coffee", es: "Café", ca: "Cafè", "ca-ES-valencia": "Café", gl: "Café" },
          ["cafe-solo.png"],
        ],
      ]);
    }
  });

  it("resolves every country pack's demo data set", () => {
    const named = COUNTRY_PACKS.flatMap((pack) => {
      const id = pack.demo?.dataSet;
      return id === undefined ? [] : [id];
    });
    expect(named.length).toBeGreaterThan(0);
    for (const id of named) expect(demoDataSet(id).id).toBe(id);
  });

  it("refuses an id no data set has", () => {
    expect(() => demoDataSet("no-such-set")).toThrow(/no-such-set/);
  });

  it("refuses an id an object inherits rather than one a data set has", () => {
    for (const id of ["toString", "constructor", "__proto__"]) {
      expect(() => demoDataSet(id)).toThrow(`demoDataSet: no demo data set "${id}"`);
    }
  });

  it("holds Casa Delgado's existing data unchanged", () => {
    const set = DEMO_DATA_SETS["casa-delgado-es"]!;
    expect(set.menus.restaurant).toBe(CASA_DELGADO);
    expect(set.menus.deli).toBe(DELI_TAKEAWAY);
    expect(set.menus.lunch).toBe(MENU_DEL_DIA);
    expect(set.productOptionLists).toBe(PRODUCT_OPTION_LISTS);
    expect(set.floor.zones).toBe(DEMO_ZONES);
    expect(set.floor.tables).toBe(DEMO_TABLES);
    expect(set.staff).toBe(DEMO_STAFF);
    expect(set.adjustmentReasons).toBe(DEMO_ADJUSTMENT_REASONS);
    expect(set.menus.drinksName).toEqual({
      en: "Drinks",
      es: "Bebidas",
      ca: catalan.drinks,
      "ca-ES-valencia": catalan.drinks,
      gl: GALICIA_DEMO_TEXT.drinksMenu,
    });
    expect(set).not.toHaveProperty("watcherName");
    expect(set.floor.departmentNames).toEqual({
      restaurant: {
        en: "Restaurant and bar",
        es: "Restaurante y bar",
        ca: catalan.restaurant,
        "ca-ES-valencia": catalan.restaurant,
        gl: GALICIA_DEMO_TEXT.restaurantDepartment,
      },
      deli: {
        en: "Deli",
        es: "Charcutería",
        ca: catalan.deli,
        "ca-ES-valencia": catalan.deli,
        gl: GALICIA_DEMO_TEXT.deliDepartment,
      },
    });
    expect(set.floor.upstairsBarZone).toEqual({
      en: "Upstairs bar",
      es: "Bar de arriba",
      ca: catalan.upstairs,
      "ca-ES-valencia": catalan.upstairs,
      gl: GALICIA_DEMO_TEXT.upstairsBar,
    });
    expect(set.floor.deliCounterZone).toEqual({
      en: "Deli counter",
      es: "Mostrador de charcutería",
      ca: catalan.counter,
      "ca-ES-valencia": catalan.counter,
      gl: GALICIA_DEMO_TEXT.counter,
    });
  });

  it("keeps only the venue's languages", () => {
    expect(inLanguages({ es: "Pan", en: "Bread", ca: "Pa" }, ["es", "en"])).toEqual({
      es: "Pan",
      en: "Bread",
    });
    expect(inLanguages({ es: "Pan" }, ["es", "gl"])).toEqual({ es: "Pan" });
  });

  it("keeps the text's own key order, which the stored JSON follows", () => {
    expect(Object.keys(inLanguages({ en: "Bread", es: "Pan" }, ["es", "en"]))).toEqual([
      "en",
      "es",
    ]);
  });

  it.each([
    ["Madrid", { defaultLanguage: "es", languages: ["es", "en"], required: ["es"] }],
    // The Balearic Islands
    ["07", { defaultLanguage: "ca", languages: ["ca", "es", "en"], required: ["ca", "es"] }],
    // Barcelona
    ["08", { defaultLanguage: "ca", languages: ["ca", "es", "en"], required: ["ca", "es"] }],
    // Valencia
    [
      "46",
      {
        defaultLanguage: "ca-ES-valencia",
        languages: ["ca-ES-valencia", "es", "en"],
        required: ["ca-ES-valencia", "es"],
      },
    ],
    // A Coruña
    ["15", { defaultLanguage: "gl", languages: ["gl", "es", "en"], required: ["gl", "es"] }],
  ])("gives a demo in %s these content languages", (area, expected) => {
    expect(demoContentLanguages({ country: "ES", area })).toEqual(expected);
  });

  it("carries every language the demo can enable where a venue can be set up", () => {
    expect(VENUE_SETUP_COUNTRY_PACKS.length).toBeGreaterThan(0);
    for (const pack of VENUE_SETUP_COUNTRY_PACKS) {
      expect(pack.demo, `${pack.countryCode} demo identity`).toBeDefined();
      const set = demoDataSetFor(pack.demo!);
      const areas =
        pack.administrativeAreas.length === 0
          ? [{ code: null, name: "no administrative area" }]
          : pack.administrativeAreas;
      for (const area of areas) {
        if (resolveFiscalJurisdiction(pack, area.code)?.supported !== true) continue;
        const { languages } = demoLanguagesFor(set, { country: pack.countryCode, area: area.code });
        const missing = languages.filter((language) => !set.contentLanguages.includes(language));
        expect.soft(missing, `${pack.countryCode} ${area.name}`).toEqual([]);
        for (const [where, text] of customerTexts(set)) {
          for (const language of languages) {
            expect
              .soft(
                text[language]?.trim(),
                `${pack.countryCode} ${area.name}: ${where} in ${language}`,
              )
              .toBeTruthy();
          }
        }
      }
    }
  });
});

/** What stops `pack` being offered at setup, in any mode: the venue screen has one country list.
 * A Demo needs the pack's identity, and the operation description its hidden field is filled
 * from, which is the filing module's default. */
function setupProblems(pack: CountryPack): string[] {
  const problems: string[] = [];
  if (pack.demo === undefined) problems.push(`${pack.countryCode}: no demo identity`);
  for (const jurisdiction of pack.fiscalJurisdictions) {
    if (!jurisdiction.supported || jurisdiction.modules === undefined) continue;
    const filing = jurisdiction.modules.filing;
    const fiscal = ALL_MODULES.find((module) => module.fiscal?.id === filing)?.fiscal;
    if (fiscal?.venueFields?.defaults?.operationDescription === undefined) {
      problems.push(
        `${pack.countryCode} ${jurisdiction.id}: ${filing} has no operation description`,
      );
    }
  }
  return problems;
}

describe("a country with no demo data", () => {
  it("writes a United Kingdom demo in English alone", () => {
    expect(
      demoLanguagesFor(DEMO_DATA_SETS["casa-delgado-es"]!, { country: "GB", area: null }),
    ).toEqual({ defaultLanguage: "en", languages: ["en"], required: [] });
  });

  it("writes a set that is not the pack's own in English, keeping the area's required languages on", () => {
    expect(
      demoLanguagesFor(
        { ...DEMO_DATA_SETS["casa-delgado-es"]!, id: "not-spains" },
        { country: "ES", area: "08" },
      ),
    ).toEqual({ defaultLanguage: "en", languages: ["en", "ca", "es"], required: ["ca", "es"] });
    expect(
      demoLanguagesFor(DEMO_DATA_SETS["casa-delgado-es"]!, { country: "ES", area: "08" }),
    ).toEqual({ defaultLanguage: "ca", languages: ["ca", "es", "en"], required: ["ca", "es"] });
  });

  it("seeds the pack's own data set, or Casa Delgado when the identity names none", () => {
    const spain = getCountryPack("ES")!.demo!;
    const identity: CountryDemoIdentity = {
      legalName: spain.legalName,
      taxId: spain.taxId,
      venueName: spain.venueName,
      departmentTradingNames: spain.departmentTradingNames,
    };
    expect(demoDataSetFor(spain)).toBe(DEMO_DATA_SETS["casa-delgado-es"]);
    expect(demoDataSetFor(identity)).toBe(DEMO_DATA_SETS["casa-delgado-es"]);
  });

  it("offers at setup only packs a Demo can be seeded for", () => {
    expect(VENUE_SETUP_COUNTRY_PACKS.length).toBeGreaterThan(0);
    expect(VENUE_SETUP_COUNTRY_PACKS.flatMap(setupProblems)).toEqual([]);
  });

  it("names both problems of a United Kingdom pack offered at setup", () => {
    expect(setupProblems({ ...getCountryPack("GB")!, availableForVenueSetup: true })).toEqual([
      "GB: no demo identity",
      "GB GB-vat: none has no operation description",
    ]);
  });
});

it("uses the seed language even with regional text and refuses a missing selected language", () => {
  const regional = DEMO_DATA_SETS["casa-delgado-ca"]!;
  const text = { en: "English label", es: "Spanish label", ca: "Regional label" };
  expect(demoPlainText(text, regional, "en")).toBe("English label");
  expect(demoPlainText(text, regional, "es")).toBe("Spanish label");
  expect(
    demoPlainText(
      { en: "English label", es: "Spanish label" },
      DEMO_DATA_SETS["casa-delgado-es"]!,
      "es",
    ),
  ).toBe("Spanish label");
  expect(() =>
    demoPlainText(
      { es: "Spanish label", ca: "Regional label" } as unknown as DemoPlainText,
      regional,
      "en",
    ),
  ).toThrow("missing en text (casa-delgado-ca)");
});
