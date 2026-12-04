export function guidePageHref(target: { page: string; section?: string }, locale: string): string {
  const language = locale === "es" || locale.startsWith("es-") ? "es" : "en";
  const section = target.section ? `#${target.section}` : "";
  return `/help/${language}/${target.page}${section}`;
}
