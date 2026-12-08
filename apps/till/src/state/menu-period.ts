import { formatTimeRange } from "@waitron/shared";
import type { MenuState } from "../api/client.js";
import { fill, t } from "../i18n/t.js";

export interface MenuPeriodRow {
  label: string;
  name: string;
  detail: string | null;
}

export interface MenuPeriod {
  now: MenuPeriodRow;
  next: MenuPeriodRow | null;
}

/** The Now and Next rows of the menu box's panel; null while the zone's read is still out. */
export function menuPeriod(service: MenuState["service"] | null): MenuPeriod | null {
  if (service === null) return null;
  const label = t("menu.period_now");
  const run = service.keepOpen;
  const now: MenuPeriodRow = !service.open
    ? { label, name: t("menu.period_closed"), detail: t("menu.period_none") }
    : service.periodName === null
      ? { label, name: t("service.open"), detail: null }
      : {
          label,
          name: service.periodName,
          detail: run?.running === true ? fill(t("menu.period_until"), { time: run.endsAt }) : null,
        };
  const coming = service.nextPeriod ?? null;
  const next =
    coming === null
      ? null
      : {
          label: t("menu.period_next"),
          name: coming.name,
          detail: formatTimeRange(coming.startsAt, coming.endsAt),
        };
  return { now, next };
}
