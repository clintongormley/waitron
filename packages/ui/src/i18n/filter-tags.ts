export function removeFilterLabel(language: string, filter: string): string {
  const locale = language.toLowerCase();
  if (locale === "ca-es-valencia") return `Trau ${filter}`;
  const primary = locale.split("-")[0];
  if (primary === "ca") return `Treu ${filter}`;
  if (primary === "es") return `Quitar ${filter}`;
  return `Remove ${filter}`;
}
