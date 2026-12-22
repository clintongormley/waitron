import { guideLanguage } from "@waitron/shared";

export function guidePageHref(target: { page: string; section?: string }, locale: string): string {
  const language = guideLanguage(locale);
  const section = target.section ? `#${target.section}` : "";
  return `/help/${language}/${target.page}${section}`;
}
