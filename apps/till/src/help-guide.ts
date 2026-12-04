import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { currentLocale } from "./i18n/t.js";

export const GUIDE_LINKS = {
  "table-service.set-menus": { page: "table-service", section: "set-menus" },
  "table-service.pay-window": { page: "table-service", section: "pay-window" },
  "table-service.give-money-back": { page: "table-service", section: "give-money-back" },
  "products.nutrition-at-the-till": { page: "products", section: "nutrition-at-the-till" },
  "kitchen-service.kitchen-screen": { page: "kitchen-service", section: "kitchen-screen" },
  "kitchen-service.corrections": { page: "kitchen-service", section: "corrections" },
  "kitchen-service.pass-screen": { page: "kitchen-service", section: "pass-screen" },
  "kitchen-service.after-period": { page: "kitchen-service", section: "after-period" },
  "table-service.service-steps": { page: "table-service", section: "service-steps" },
  "table-service.deferred-payment": { page: "table-service", section: "deferred-payment" },
} as const;

export type GuideLink = keyof typeof GUIDE_LINKS;

export function guideHref(link: GuideLink, locale: string = currentLocale()): string {
  return guidePageHref(GUIDE_LINKS[link], locale);
}
