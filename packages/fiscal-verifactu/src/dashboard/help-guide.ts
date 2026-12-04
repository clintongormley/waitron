import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { currentLocale } from "@waitron/dashboard-kit";

export const GUIDE_LINKS = {
  "aeat-certificate": { page: "aeat-certificate", section: "diagnosis" },
} as const;

export function guideHref(link: keyof typeof GUIDE_LINKS): string {
  return guidePageHref(GUIDE_LINKS[link], currentLocale());
}
