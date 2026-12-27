import { html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatAbsoluteTime } from "@waitron/shared";
import "@waitron/ui/src/components/wt-banner.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { format } from "./hours-view.js";

export function menuWarning(menus: OpeningHoursModel["menus"], id?: string | null) {
  const menu = menus.find((m) => m.id === id);
  if (menu?.firstSale === undefined) return nothing;
  const { name, firstSale: sale } = menu;
  const message =
    sale === null
      ? format("period.unpublished", { name })
      : format("period.not_yet", {
          name,
          date: formatAbsoluteTime(sale.at, currentLocale(), sale).replaceAll(" ", "\u00a0"),
        });
  return html`<wt-banner tone="warning" style="border-radius: var(--wt-radius-md)"
    ><span slot="message" style="font-weight: var(--wt-font-weight-normal)"
      >${message}</span
    ></wt-banner
  >`;
}
