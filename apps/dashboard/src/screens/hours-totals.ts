import type { HoursTotals } from "@waitron/dashboard-modules";
import { addDay, formatAbsoluteDate, numberFormat } from "@waitron/shared";
import { html, nothing } from "lit";
import { currentLocale, fill } from "../i18n/t.js";

type Holidays = NonNullable<HoursTotals["people"][number]["balance"]>["holidays"];

export function holidayFigures(today: string, holidays: Holidays) {
  const { year, left, by, earlier, unknown } = holidays;
  const own = left - earlier.reduce((sum, row) => sum + row.days, 0);
  const due = unknown !== year && own > 0 && today >= addDay(by, -28);
  const locale = currentLocale();
  const { format } = numberFormat(locale, {});
  const days = (count: number) =>
    fill(Math.abs(count) === 1 ? "hours.day" : "hours.days", { count: format(count) });
  const alerts = due ? [fill("hours.holiday_left", { days: days(own) })] : [];
  const warning = (text: string) => html`<div style="color: var(--wt-color-warning)">${text}</div>`;
  const carried = earlier.map((row) => {
    const year = String(row.year);
    const line = fill("hours.and_from", { count: format(row.days), year });
    alerts.push(alerts.length ? line : fill("hours.holiday_from", { days: days(row.days), year }));
    return warning(line);
  });
  const cell = html`
    ${unknown === year ? nothing : due ? warning(days(own)) : html`<div>${days(own)}</div>`}
    ${due ? warning(fill("hours.by_date", { date: formatAbsoluteDate(by, locale) })) : nothing}
    ${carried}
    ${unknown === null ? nothing : html`<div style="color: var(--wt-color-text-muted)">${fill("hours.days_unknown", { year: String(unknown) })}</div>`}
  `;
  return { cell, phone: alerts.join(", ") };
}
