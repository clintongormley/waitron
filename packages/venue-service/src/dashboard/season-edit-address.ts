import { encodePathSegment, type UrlStateController } from "@waitron/ui";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { hoursPath } from "./opening-hours-paths.js";
import { t } from "./strings.js";

export const editDenied = "season.edit_not_allowed";

export function seasonNotice(message: string) {
  return message === editDenied ? t(editDenied) : message;
}

export function calendarPath(pathname: string) {
  const parts = pathname.replace(/\/$/, "").split("/");
  for (let i = parts.length - 2; i >= 2; i -= 2) {
    if (parts[i] === "edit-season") parts.splice(i, 2);
  }
  return parts.join("/");
}

export function editSeasonHref(base: string | undefined, id: string) {
  const url = new URL(base ?? hoursPath(), location.href);
  url.pathname += "/edit-season/" + encodePathSegment(id);
  return url.href;
}

export class SeasonEditAddress extends ItemAddress {
  constructor(controller: UrlStateController) {
    super(controller, "opening-hours", "edit-season");
  }

  restore(model: OpeningHoursModel, readOnly: boolean, refuse: (message: string) => void) {
    const id = this.id;
    if (id === null) return;
    if (!readOnly && model.seasons.some((season) => season.id === id)) return { edit: id };
    void Promise.resolve(this.clear(id)).then(() => {
      if (this.onList && this.id === null) refuse(readOnly ? editDenied : t("season.not_found"));
    });
  }
}
