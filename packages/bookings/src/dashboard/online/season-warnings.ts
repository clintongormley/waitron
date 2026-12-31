import { html } from "lit";
import "@waitron/ui/src/components/wt-banner.js";
import { currentLocale } from "@waitron/dashboard-kit";
import {
  businessDayAt,
  calendarDateKey,
  formatClockTime,
  formatDayAndMonth,
  formatWeekdayDate,
  type BusinessDayClock,
} from "@waitron/shared";
import { byStart, seasonOnSorted } from "@waitron/venue-service/painter";
import { opensAt, type Opens } from "../../online/opens.js";
import { tf } from "../strings.js";

export function seasonWarnings(
  seasons: readonly { id: string; name: string; startsOn: string }[],
  painted: readonly string[],
  opens: Opens,
  now: Date,
  clock: BusinessDayClock,
  paintPath: (seasonId: string) => string,
) {
  if (!painted.length) return [];
  const today = businessDayAt(clock, now);
  const sorted = byStart(seasons);
  const current = seasonOnSorted(sorted, today);
  if (!current) return [];
  const next = sorted[(sorted.indexOf(current) + 1) % sorted.length]!;
  const locale = currentLocale();
  return (next === current ? [current] : [current, next]).map((season) => {
    const { name, startsOn } = season;
    if (painted.includes(name)) return null;
    const year = Number(today.slice(0, 4));
    const thisYear = year + "-" + startsOn;
    const start =
      season === current
        ? (thisYear > today ? year - 1 : year) + "-" + startsOn
        : (thisYear <= today ? year + 1 : year) + "-" + startsOn;
    const at = opensAt(opens, start, clock);
    const message =
      at <= now
        ? tf("booking.season_open", {
            name,
            from: formatDayAndMonth(start, locale).replace(/\.$/, ""),
          })
        : tf("booking.season_later", {
            name,
            date: formatWeekdayDate(calendarDateKey(at, clock.timeZone), locale),
            time: formatClockTime(at, clock.timeZone),
          });
    return html`<wt-banner
      tone="warning"
      action-label=${tf("booking.paint_season", { name })}
      action-href=${paintPath(season.id)}
      ><span slot="message">${message}</span></wt-banner
    >`;
  });
}
