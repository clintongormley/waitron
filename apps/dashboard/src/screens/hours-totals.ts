import type { HoursTotals } from "@waitron/dashboard-modules";
import {
  addDay,
  formatAbsoluteDate,
  formatDayAndMonth,
  formatDayLength,
  numberFormat,
} from "@waitron/shared";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { html, nothing } from "lit";
import { currentLocale, fill, t } from "../i18n/t.js";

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

const warning = (text: string) => html`<div style="color: var(--wt-color-warning)">${text}</div>`;

export function balanceFigures(
  today: string,
  month: string,
  balance: NonNullable<HoursTotals["people"][number]["balance"]>,
) {
  const { totalMinutes, owed, makeUp, yearMinutes, pastLimit } = balance;
  const locale = currentLocale();
  const length = (minutes: number) => formatDayLength(Math.abs(minutes), locale);
  const holidays = holidayFigures(today, balance.holidays);
  const yearText = signedHours(yearMinutes);
  const yearAlert = pastLimit
    ? fill(yearMinutes > 0 ? "hours.year_over" : "hours.year_under", {
        hours: length(yearMinutes),
        year: month.slice(0, 4),
      })
    : "";
  const due = new Map<string, number>();
  for (const { by, minutes } of totalMinutes < 0 ? makeUp : owed) {
    if (by && today >= addDay(by, -28)) due.set(by, (due.get(by) ?? 0) + minutes);
  }
  const alerts = [];
  const dates = [];
  for (const by of [...due.keys()].sort()) {
    const minutes = due.get(by)!;
    const hours = length(minutes);
    const date = formatAbsoluteDate(by, locale);
    dates.push(
      warning(
        minutes === Math.abs(totalMinutes)
          ? fill("hours.by_date", { date })
          : fill("hours.part_due", { hours, date }),
      ),
    );
    alerts.push(
      fill(totalMinutes < 0 ? "hours.make_up_due" : "hours.off_due", {
        hours,
        date: formatDayAndMonth(by, locale),
      }),
    );
  }
  const total =
    totalMinutes < 0
      ? fill("hours.make_up", { hours: length(totalMinutes) })
      : length(totalMinutes);
  return {
    timeOff: totalMinutes === 0 ? "—" : html`${total} ${dates}`,
    holidays: holidays.cell,
    year: pastLimit ? warning(yearText) : yearText,
    phone: phoneRowJoined([...alerts, holidays.phone, yearAlert], " · "),
  };
}

function signedHours(minutes: number) {
  return (minutes > 0 ? "+" : "") + formatDayLength(minutes, currentLocale());
}

export function totalsPhoneRow(
  today: string,
  month: string,
  person: HoursTotals["people"][number],
) {
  const { name, workedMinutes, rotaMinutes, differenceMinutes, balance } = person;
  const locale = currentLocale();
  const work = fill("hours.worked_time", { hours: formatDayLength(workedMinutes, locale) });
  const rota =
    month === today.slice(0, 7) && rotaMinutes > 0
      ? fill("hours.rota_time", { hours: formatDayLength(rotaMinutes, locale) })
      : "";
  const alert = balance ? balanceFigures(today, month, balance).phone : nothing;
  return {
    title: name,
    end:
      differenceMinutes === null
        ? html`<span style="color: var(--wt-color-text-muted)">${t("hours.no_contract")}</span>`
        : signedHours(differenceMinutes),
    detail: html`${phoneRowJoined([work, rota], ", ")}
    ${alert === nothing ? nothing : html`<span style="display:block;color:var(--wt-color-warning)">${alert}</span>`}`,
  };
}
