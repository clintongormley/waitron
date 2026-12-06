export function searchClearText(language: string): string {
  const locale = language.toLowerCase();
  if (locale === "ca-es-valencia") return "Esborra la busca";
  const primary = locale.split("-")[0];
  if (primary === "ca") return "Esborra la cerca";
  return primary === "es" ? "Borrar búsqueda" : "Clear search";
}
