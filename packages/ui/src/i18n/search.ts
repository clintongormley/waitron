export function searchClearText(language: string): string {
  return language.toLowerCase().split("-")[0] === "es" ? "Borrar búsqueda" : "Clear search";
}
