import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { currentLocale } from "./i18n/t.js";

export const GUIDE_LINKS = {
  "appearance.look": { page: "appearance", section: "look" },
  "content.languages": { page: "content-and-images", section: "languages" },
  "backups.overview": { page: "backups" },
  "staff.access-roles": { page: "staff", section: "access-roles" },
  "staff.device-profiles": { page: "staff", section: "device-profiles" },
  "servers.reconciliation": { page: "servers", section: "reconciliation" },
  "modules.set-up": { page: "modules", section: "set-up" },
  "modules.resolve-held-payment": { page: "modules", section: "resolve-held-payment" },
  "servers.handover": { page: "servers", section: "hand-over" },
  "servers.handed-over": { page: "servers", section: "handed-over" },
  "email.set-up": { page: "email", section: "set-up" },
  "email.google-workspace": { page: "email", section: "google-workspace" },
  "email.remove": { page: "email", section: "remove" },
  "email.test-results": { page: "email", section: "test-results" },
  "venue.address": { page: "table-service", section: "venue-address" },
  "venue.business-details": { page: "table-service", section: "business-details" },
  "venue.time-zone": { page: "time-zone", section: "confirm" },
  "opening-hours.business-day-start": { page: "opening-hours", section: "business-day-start" },
  "products.selling-unit": { page: "products", section: "selling-unit" },
  "products.units": { page: "products", section: "units" },
  "products.vat": { page: "products", section: "vat" },
  "products.course": { page: "products", section: "course" },
  "products.variants": { page: "products", section: "variants" },
  "modifiers.kinds": { page: "modifiers", section: "kinds" },
  "products.set-menus": { page: "products", section: "set-menus" },
  "products.patch-live-menu": { page: "products", section: "patch-live-menu" },
  "staff.own-data": { page: "staff", section: "own-data" },
  "box-status.free-space": { page: "box-status", section: "free-space" },
  "box-status.retry-now": { page: "box-status", section: "retry-now" },
  "box-status.clock-own-device": { page: "box-status", section: "clock-own-device" },
  "box-status.clock-waiting": { page: "box-status", section: "clock-waiting" },
  "box-status.network": { page: "box-status", section: "network" },
  "box-status.restart": { page: "box-status", section: "restart" },
  "data-protection.staff-notice": { page: "data-protection", section: "staff-notice" },
  "printers.print-agents": { page: "printers", section: "print-agents" },
  "printers.add-printer": { page: "printers", section: "add-printer" },
  "printers.calibrate": { page: "printers", section: "calibrate" },
  "printers.printer-details": { page: "printers", section: "printer-details" },
  "printers.print-queue": { page: "printers", section: "print-queue" },
  "devices.add-a-device": { page: "devices", section: "add-a-device" },
  "devices.no-matching-number": { page: "devices", section: "no-matching-number" },
  "card-readers.add-reader": { page: "card-readers", section: "add-reader" },
  "invoices.overview": { page: "invoices" },
  "sales.takings-by-department": { page: "sales", section: "takings-by-department" },
  "sales.drawer-close-history": { page: "sales", section: "drawer-close-history" },
  "table-service.bill-switcher": { page: "table-service", section: "bill-switcher" },
} as const;

export type GuideLink = keyof typeof GUIDE_LINKS;

export function guideHref(link: GuideLink, locale: string = currentLocale()): string {
  return guidePageHref(GUIDE_LINKS[link], locale);
}
