import { html, nothing } from "lit";
import type { ManagerHours } from "@waitron/dashboard-modules";
import {
  calendarDateKey,
  formatDayAndMonth,
  formatClockTime,
  formatAbsoluteDate,
} from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
export function monthlyClose(close: ManagerHours["monthClose"] | undefined) {
  if (!close) return nothing;
  const instant = close.closedAt ?? close.scheduledCloseAt;
  if (!instant) return nothing;
  const day = calendarDateKey(instant, close.timeZone);
  const sameYear = day.slice(0, 4) === calendarDateKey(Date.now(), close.timeZone).slice(0, 4);
  const date = sameYear
    ? formatDayAndMonth(day, currentLocale())
    : formatAbsoluteDate(day, currentLocale());
  const time = formatClockTime(instant, close.timeZone);
  const closeTime = fill(
    time.startsWith("01:") ? "hours.close_time_one" : "hours.close_time_other",
    { time },
  );
  return html`<div data-month-close role="group" aria-label=${t("hours.month_close")}>
    <p>
      ${close.closedAt ? html`<wt-icon name="padlock"></wt-icon>` : nothing}
      ${fill(close.closedAt ? "hours.closed_at" : "hours.closes_at", { date, time: closeTime })}
      ${close.canEdit && !close.closedAt ? html`<wt-button variant="ghost" href="/venue-settings/view/venue" aria-label=${t("hours.change_close")}>${t("action.change")}</wt-button>` : nothing}
    </p>
    ${close.holidayCoverageComplete ? nothing : html`<p>${t("hours.close_holiday_coverage")}</p>`}
  </div>`;
}
