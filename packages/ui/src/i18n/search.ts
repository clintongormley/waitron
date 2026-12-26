const english = {
  removeFilter: "Remove",
  clear: "Clear search",
  search: "Search",
  noResults: "No results",
};
export const searchWords: Readonly<Record<string, typeof english>> = {
  en: english,
  es: {
    removeFilter: "Quitar",
    clear: "Borrar búsqueda",
    search: "Buscar",
    noResults: "Sin resultados",
  },
  ca: {
    removeFilter: "Treu",
    clear: "Esborra la cerca",
    search: "Cerca",
    noResults: "Cap resultat",
  },
  "ca-es-valencia": {
    removeFilter: "Trau",
    clear: "Esborra la busca",
    search: "Busca",
    noResults: "Cap resultat",
  },
  eu: {
    removeFilter: "Kendu",
    clear: "Garbitu bilaketa",
    search: "Bilatu",
    noResults: "Ez dago emaitzarik",
  },
  gl: {
    removeFilter: "Retira",
    clear: "Borra a busca",
    search: "Busca",
    noResults: "Sen resultados",
  },
};

export function searchControls(language: string) {
  const locale = language.toLowerCase();
  const key = locale === "ca-es-valencia" ? locale : locale.split("-")[0]!;
  return Object.hasOwn(searchWords, key) ? searchWords[key]! : english;
}

export function searchClearText(language: string): string {
  return searchControls(language).clear;
}

export function searchListWords(language: string): { search: string; noResults: string } {
  const { search, noResults } = searchControls(language);
  return { search, noResults };
}
