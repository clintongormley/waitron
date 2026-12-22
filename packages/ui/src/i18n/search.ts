const english = { clear: "Clear search", search: "Search", noResults: "No results" };
export const searchWords: Readonly<Record<string, typeof english>> = {
  en: english,
  es: { clear: "Borrar búsqueda", search: "Buscar", noResults: "Sin resultados" },
  ca: { clear: "Esborra la cerca", search: "Cerca", noResults: "Cap resultat" },
  "ca-es-valencia": { clear: "Esborra la busca", search: "Busca", noResults: "Cap resultat" },
  gl: { clear: "Borra a busca", search: "Busca", noResults: "Sen resultados" },
};

function words(language: string) {
  const locale = language.toLowerCase();
  const key = locale === "ca-es-valencia" ? locale : locale.split("-")[0]!;
  return Object.hasOwn(searchWords, key) ? searchWords[key]! : english;
}

export function searchClearText(language: string): string {
  return words(language).clear;
}

export function searchListWords(language: string): { search: string; noResults: string } {
  const { search, noResults } = words(language);
  return { search, noResults };
}
