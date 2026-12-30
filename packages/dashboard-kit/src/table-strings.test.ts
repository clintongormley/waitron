import { afterEach, expect, it } from "vitest";
import { setLocale } from "./i18n.js";
import { holderNames, tableNoMatches } from "./table-strings.js";

afterEach(() => {
  setLocale("es-ES");
});

it("says the search or the filters hide every row, in English", () => {
  expect(tableNoMatches("en")).toBe("Nothing matches your search or filters.");
});

it("says the search or the filters hide every row, in Spanish", () => {
  expect(tableNoMatches("es")).toBe("Nada coincide con tu búsqueda ni con tus filtros.");
});

it.each([
  ["eu-ES", "Ez dago bilaketarekin edo iragazkiekin bat datorren emaitzarik."],
  ["ca-ES", "Cap resultat coincideix amb la cerca o els filtres."],
  ["ca-ES-valencia", "Cap resultat coincidix amb la busca o els filtres."],
  ["gl-ES", "Non hai resultados para esta busca nin para estes filtros."],
])("explains an empty search result in %s", (locale, message) => {
  expect(tableNoMatches(locale)).toBe(message);
});

it("strips a region from the locale", () => {
  expect(tableNoMatches("es-ES")).toBe("Nada coincide con tu búsqueda ni con tus filtros.");
});

it("falls back to English for a language it has no sentence for", () => {
  expect(tableNoMatches("fr")).toBe("Nothing matches your search or filters.");
});

it("reads the active locale when none is passed", () => {
  setLocale("en-GB");
  expect(tableNoMatches()).toBe("Nothing matches your search or filters.");
  setLocale("es-ES");
  expect(tableNoMatches()).toBe("Nada coincide con tu búsqueda ni con tus filtros.");
});

it("names the holders, and past the cut-off says how many more", () => {
  const names = (count: number) => Array.from({ length: count }, (_, index) => `P${index + 1}`);
  expect(holderNames([], 5, "en")).toBe("No people");
  expect(holderNames([], 5, "es")).toBe("Sin personas");
  expect(holderNames(["Ana", "Marc"], 5, "en")).toBe("Ana, Marc");
  expect(holderNames(names(5), 5, "en")).toBe("P1, P2, P3, P4, P5");
  expect(holderNames(names(6), 5, "en")).toBe("P1, P2, P3, P4, P5 plus 1 more");
  expect(holderNames(names(12), 5, "en")).toBe("P1, P2, P3, P4, P5 plus 7 more");
  expect(holderNames(names(12), 5, "es")).toBe("P1, P2, P3, P4, P5 y 7 más");
});
