import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { currentLocale } from "@waitron/dashboard-kit";

export const GUIDE_LINKS = { contracts: { page: "staff", section: "contracts" } } as const;

export function guideHref(link: keyof typeof GUIDE_LINKS) {
  return guidePageHref(GUIDE_LINKS[link], currentLocale());
}
