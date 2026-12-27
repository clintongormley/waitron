import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-banner.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { format, formatShortDate } from "./hours-view.js";

export function menuWarning(menus: OpeningHoursModel["menus"], id?: string | null) {
  const menu = menus.find((m) => m.id === id);
  if (menu?.firstSaleDay === undefined) return nothing;
  const name = menu.name;
  const message =
    menu.firstSaleDay === null
      ? format("period.unpublished", { name })
      : format("period.not_yet", { name, date: formatShortDate(menu.firstSaleDay, true) });
  return html`<wt-banner tone="warning"><span slot="message">${message}</span></wt-banner>`;
}
