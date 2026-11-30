import { currentLocale } from "@waitron/dashboard-kit";

export const GUIDE_LINKS = {
  "aeat-certificate": { page: "aeat-certificate", section: "dashboard-check" },
} as const;

export function guideHref(link: keyof typeof GUIDE_LINKS): string {
  const { page, section } = GUIDE_LINKS[link];
  const locale = currentLocale();
  const language = locale === "es" || locale.startsWith("es-") ? "es" : "en";
  return `/help/${language}/${page}#${section}`;
}
