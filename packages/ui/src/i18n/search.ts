export function searchClearText(language: string): string {
  const locale = language.toLowerCase();
  if (locale === "ca-es-valencia") return "Esborra la busca";
  const primary = locale.split("-")[0];
  if (primary === "ca") return "Esborra la cerca";
  return primary === "es" ? "Borrar búsqueda" : "Clear search";
}

export function searchListWords(language: string): { search: string; noResults: string } {
  const locale = language.toLowerCase();
  if (locale === "ca-es-valencia") return { search: "Busca", noResults: "Cap resultat" };
  const primary = locale.split("-")[0];
  if (primary === "ca") return { search: "Cerca", noResults: "Cap resultat" };
  if (primary === "es") return { search: "Buscar", noResults: "Sin resultados" };
  if (primary === "gl") return { search: "Busca", noResults: "Sen resultados" };
  return { search: "Search", noResults: "No results" };
}
