import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  currentLocale,
  makeT,
  pickLocale,
  registerCatalogue,
  resolveNameTable,
  setLocale,
  subscribeLocale,
  t,
  wordsLocale,
  type NameTable,
} from "./i18n.js";

const previousLocale = currentLocale();
beforeEach(() => {
  registerCatalogue({ en: { "x.hi": "Hi" }, es: { "x.hi": "Hola" } });
  setLocale("es-ES");
});
afterEach(() => {
  setLocale(previousLocale);
});

it("resolves the region-stripped locale, then English, then the key", () => {
  expect(t("x.hi")).toBe("Hola"); // es-ES -> es
  expect(t("x.hi", "en-GB")).toBe("Hi"); // en-GB -> en
  expect(t("x.missing")).toBe("x.missing"); // unknown key degrades to the key, never undefined
});

it("merges staged dashboard catalogues and falls back per key from Valencian to Catalan to English", () => {
  registerCatalogue({
    en: { "regional.close": "English close label" },
    es: { "regional.close": "Spanish close label" },
    "ca-ES": { "regional.first": "Catalan first label" },
    "ca-ES-valencia": { "regional.first": "Valencian first label" },
  });
  registerCatalogue({
    en: {},
    es: {},
    "ca-ES": { "regional.second": "Catalan second label" },
    "ca-ES-valencia": { "regional.third": "Valencian third label" },
  });
  expect(t("regional.first", "ca-ES-valencia")).toBe("Valencian first label");
  expect(t("regional.first", "ca-ES")).toBe("Catalan first label");
  expect(t("regional.second", "ca-ES-valencia")).toBe("Catalan second label");
  expect(t("regional.third", "ca-ES-valencia")).toBe("Valencian third label");
  expect(t("regional.close", "ca-ES-valencia")).toBe("English close label");
  expect(t("regional.close", "es-ES")).toBe("Spanish close label");
});

it("selects the most specific available dashboard name without borrowing a Valencian name for Catalan", () => {
  const table: NameTable = {
    booked: {
      en: "English booking",
      es: "Spanish booking",
      "ca-ES": "Catalan booking",
      "ca-ES-valencia": "Valencian booking",
    },
    arrived: { en: "English arrival", es: "Spanish arrival", "ca-ES": "Catalan arrival" },
    waiting: { en: "English wait", es: "Spanish wait", "ca-ES-valencia": "Valencian wait" },
  };
  expect(resolveNameTable(table, "booked", "ca-ES-valencia")).toBe("Valencian booking");
  expect(resolveNameTable(table, "arrived", "ca-ES-valencia")).toBe("Catalan arrival");
  expect(resolveNameTable(table, "waiting", "ca-ES")).toBe("English wait");
});

it("names the locale whose words t shows, and English where that locale has none", () => {
  registerCatalogue({
    en: { "x.english_only": "English only" },
    es: {},
    "ca-ES": { "x.catalan": "Catalan label" },
  });
  expect(wordsLocale("x.hi")).toBe("es-ES");
  expect(wordsLocale("x.hi", "en-GB")).toBe("en-GB");
  expect(wordsLocale("x.english_only", "es-ES")).toBe("en");
  expect(wordsLocale("x.catalan", "ca-ES")).toBe("ca-ES");
  expect(wordsLocale("x.catalan", "ca-ES-valencia")).toBe("ca-ES-valencia");
  expect(wordsLocale("x.hi", "ca-ES")).toBe("en");
  expect(wordsLocale("x.hi", "fr")).toBe("en");
  expect(wordsLocale("toString", "es-ES")).toBe("en");
});

it("falls back to the English base for a locale with no catalogue", () => {
  expect(t("x.hi", "fr")).toBe("Hi"); // fr has no catalogue -> catalogues.en
});

it("uses Galician module words and falls back per missing key", () => {
  registerCatalogue({
    en: { "preview.first": "First label", "preview.second": "Second label" },
    es: {},
    "gl-ES": { "preview.first": "Galician first label" },
  });

  expect(t("preview.first", "gl-ES")).toBe("Galician first label");
  expect(t("preview.second", "gl-ES")).toBe("Second label");
  expect(wordsLocale("preview.first", "gl-ES")).toBe("gl-ES");
  expect(wordsLocale("preview.second", "gl-ES")).toBe("en");
});

it("provides shared table controls in Basque without a dashboard catalogue", () => {
  expect(t("table.filters", "eu-ES")).toBe("Iragazkiak");
  expect(t("table.customise_columns", "eu-ES")).toBe("Pertsonalizatu zutabeak");
});

it("provides shared table controls in Galician without a dashboard catalogue", () => {
  expect(t("table.filters", "gl-ES")).toBe("Filtros");
  expect(t("table.customise_columns", "gl-ES")).toBe("Personaliza as columnas");
});

it("defaults t to the active locale, which setLocale swaps", () => {
  expect(currentLocale()).toBe("es-ES");
  expect(t("x.hi")).toBe("Hola");
  setLocale("en");
  expect(currentLocale()).toBe("en");
  expect(t("x.hi")).toBe("Hi");
});

it("makeT returns a t bound to the caller's key union", () => {
  const tk = makeT<"x.hi">();
  expect(tk("x.hi")).toBe("Hola");
  expect(tk("x.hi", "en")).toBe("Hi");
});

it("pickLocale strips the region, then degrades to English", () => {
  const entry = { en: "En", es: "Es" };
  expect(pickLocale(entry)).toBe("Es"); // default es-ES -> es
  expect(pickLocale(entry, "en-GB")).toBe("En"); // en-GB -> en
  expect(pickLocale(entry, "fr")).toBe("En"); // unknown language -> English base
});

describe("resolveNameTable", () => {
  const table: NameTable = { booked: { en: "Booked", es: "Reservada" } };

  it("resolves a known token, region-stripped, then degrades to English", () => {
    expect(resolveNameTable(table, "booked")).toBe("Reservada"); // default es-ES -> es
    expect(resolveNameTable(table, "booked", "en-GB")).toBe("Booked"); // en-GB -> en
    expect(resolveNameTable(table, "booked", "fr")).toBe("Booked"); // unknown language -> English base
  });

  it("renders an unknown token as itself, never undefined", () => {
    expect(resolveNameTable(table, "not_a_token")).toBe("not_a_token");
  });

  it("renders a prototype-chain token as itself, not the inherited member", () => {
    for (const token of ["toString", "constructor", "hasOwnProperty", "valueOf"]) {
      expect(resolveNameTable(table, token)).toBe(token);
    }
  });
});

it("notifies subscribers on setLocale and stops after unsubscribe", () => {
  let calls = 0;
  const off = subscribeLocale(() => {
    calls += 1;
  });
  setLocale("en-GB");
  expect(calls).toBe(1);
  off();
  setLocale("es-ES");
  expect(calls).toBe(1);
});

it("strips every subtag after the language, and leaves a locale with no dash whole", () => {
  const entry = { en: "En", es: "Es" };
  expect(pickLocale(entry, "es-ES-valencia")).toBe("Es");
  expect(pickLocale(entry, "es")).toBe("Es");
  expect(t("x.hi", "es-419")).toBe("Hola");
  expect(t("x.hi", "-es")).toBe("Hi"); // an empty language has no catalogue
});

it("resolves the language before the first dash even when a line terminator follows it", () => {
  const entry = { en: "En", es: "Es" };
  for (const locale of ["es-\nES", "es-\rES", "es-\u2028ES", "es-\u2029ES"]) {
    expect(t("x.hi", locale)).toBe("Hola");
    expect(pickLocale(entry, locale)).toBe("Es");
  }
});

it("resolves a crafted 200,000-character locale within one second", () => {
  const crafted = `${"-".repeat(200_000)}\n`;
  const started = performance.now();
  expect(t("x.hi", crafted)).toBe("Hi");
  expect(pickLocale({ en: "En", es: "Es" }, crafted)).toBe("En");
  expect(performance.now() - started).toBeLessThan(1000);
});

it.each(["__proto__", "constructor", "toString"])(
  "ignores inherited locale and key %s",
  (value) => {
    expect(t("x.hi", value)).toBe("Hi");
    expect(t("toString", value)).toBe("toString");
    expect(t(value, "en-GB")).toBe(value);
    expect(pickLocale({ en: "English", es: "Spanish" }, value)).toBe("English");
  },
);
