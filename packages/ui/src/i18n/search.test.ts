import { expect, it } from "vitest";
import { searchListWords } from "./search.js";

it.each([
  ["en-GB", "Search", "No results"],
  ["", "Search", "No results"],
  ["ES-es", "Buscar", "Sin resultados"],
  ["ca-ES", "Cerca", "Cap resultat"],
  ["ca-ES-valencia", "Busca", "Cap resultat"],
  ["gl-ES", "Busca", "Sen resultados"],
])("uses the search list words for %j", (locale, search, noResults) => {
  expect(searchListWords(locale)).toEqual({ search, noResults });
});
