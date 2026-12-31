import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { currentLocale } from "@waitron/dashboard-kit";

export const GUIDE_LINKS = {
  "floor-plans": { page: "table-service", section: "floor-plan-sets" },
  periods: { page: "opening-hours", section: "periods" },
  staffing: { page: "opening-hours", section: "staffing" },
  seasons: { page: "opening-hours", section: "seasons" },
  "booking-hours": { page: "opening-hours", section: "booking-hours" },
  "calendar-marks": { page: "opening-hours", section: "calendar-marks" },
  "opening-hours": { page: "opening-hours", section: "select-days" },
} as const;

export function guideHref(link: keyof typeof GUIDE_LINKS): string {
  return guidePageHref(GUIDE_LINKS[link], currentLocale());
}
