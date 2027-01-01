import "@waitron/ui/src/components/wt-data-table.js";
import { encodePathSegment, rowLinkColumn } from "@waitron/ui";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { tableNoMatches } from "@waitron/dashboard-kit";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import type { HoursTotals } from "@waitron/dashboard-modules";
import {
  addDay,
  centsToDecimal,
  formatMoney,
  formatMonthTitle,
  formatAbsoluteDate,
  formatDayAndMonth,
  formatDayLength,
  numberFormat,
} from "@waitron/shared";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { html, nothing } from "lit";
import { currentLocale, fill, t } from "../i18n/t.js";

type Holidays = NonNullable<HoursTotals["people"][number]["balance"]>["holidays"];

const together = (text: string) => text.replaceAll(" ", "\u00a0");

export function personTotalsTitle(name: string): string {
  const values = { name };
  return hoursText(currentLocale(), "hours.person_totals", values);
}

export function holidayFigures(today: string, holidays: Holidays, ended = false) {
  const { year, left, by, earlier, unknown } = holidays;
  const own = left - earlier.reduce((sum, row) => sum + row.days, 0);
  const due = !ended && unknown !== year && own > 0 && today >= addDay(by, -28);
  const locale = currentLocale();
  const { format } = numberFormat(locale, {});
  const days = (count: number) =>
    fill(Math.abs(count) === 1 ? "hours.day" : "hours.days", { count: format(count) });
  const alerts = due ? [fill("hours.holiday_left", { days: together(days(own)) })] : [];
  const carried = [...earlier].reverse().map((row, index) => {
    const year = String(row.year);
    const line = together(
      fill(index === 0 ? "hours.and_from" : "hours.from_year", {
        count: format(row.days),
        year,
      }),
    );
    alerts.push(alerts.length ? line : fill("hours.holiday_from", { days: days(row.days), year }));
    return line;
  });
  const carry = carried.length ? warning(carried.join(", ")) : nothing;
  const cell = html`
    ${unknown === year ? nothing : due || (ended && own > 0) ? warning(days(own)) : html`<div>${days(own)}</div>`}
    ${due ? warning(fill("hours.by_date", { date: together(formatAbsoluteDate(by, locale)) })) : nothing}
    ${carry}
    ${unknown === null ? nothing : html`<div style="color: var(--wt-color-text-muted)">${fill("hours.days_unknown", { year: String(unknown) })}</div>`}
  `;
  return { cell, phone: alerts.join(", "), own, carry };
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
  const holidays = holidayFigures(today, balance.holidays, balance.ended);
  const choice = balance.payChoice ? hoursText(locale, "hours.pay_choice") : "";
  const ended = hoursText(locale, "hours.ended");
  const yearText = yearMinutes === null ? "—" : together(signedHours(yearMinutes));
  const yearAlert =
    pastLimit && yearMinutes !== null
      ? fill(yearMinutes > 0 ? "hours.year_over" : "hours.year_under", {
          hours: length(yearMinutes),
          year: month.slice(0, 4),
        })
      : "";
  const due = new Map<string, number>();
  for (const { by, minutes } of totalMinutes < 0 ? makeUp : owed) {
    if (!balance.ended && by && today >= addDay(by, -28)) due.set(by, (due.get(by) ?? 0) + minutes);
  }
  const alerts = [];
  const dates = [];
  for (const by of [...due.keys()].sort()) {
    const minutes = due.get(by)!;
    const hours = length(minutes);
    const date = together(formatAbsoluteDate(by, locale));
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
        date: together(formatDayAndMonth(by, locale)),
      }),
    );
  }
  const total =
    totalMinutes < 0
      ? fill("hours.make_up", { hours: together(length(totalMinutes)) })
      : length(totalMinutes);
  return {
    timeOff: html`${totalMinutes === 0 ? "—" : total} ${choice ? warning(choice) : nothing}
    ${balance.endedDue?.map((day) => warning(hoursText(locale, "hours.ended_date", { date: together(formatAbsoluteDate(day, locale)) })))}
    ${dates}`,
    holidays: holidays.cell,
    year: pastLimit ? warning(yearText) : yearText,
    phone: balance.endedDue?.length
      ? ended
      : phoneRowJoined([choice, ...alerts, holidays.phone, yearAlert], " · "),
  };
}

function signedHours(minutes: number) {
  return (minutes > 0 ? "+" : "") + formatDayLength(minutes, currentLocale());
}

const noContract = () =>
  html`<span style="color: var(--wt-color-text-muted)">${together(t("hours.no_contract"))}</span>`;

function payrollDetails(person: Person) {
  const locale = currentLocale();
  return (person.payrollChanges ?? []).map(
    ({ month, minutes, partTime }) =>
      hoursText(locale, partTime ? "hours.part_payroll" : "hours.extra_payroll") +
      " · " +
      together(formatMonthTitle(month, locale) + " " + signedHours(minutes)),
  );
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
    end: !person.hasContract
      ? noContract()
      : differenceMinutes === null
        ? "—"
        : signedHours(differenceMinutes),
    detail: html`${phoneRowJoined([phoneRowJoined([work, rota], ", "), ...payrollDetails(person)], " · ")}
    ${alert === nothing ? nothing : html`<span style="display:block;color:var(--wt-color-warning)">${alert}</span>`}`,
  };
}

type Person = HoursTotals["people"][number];

export function totalsColumns(
  today: string,
  month: string,
  showTips: boolean,
): DataTableColumn<Person>[] {
  const locale = currentLocale();
  const length = (minutes: number) => together(formatDayLength(minutes, locale));
  const difference =
    month === today.slice(0, 7) ? t("hours.forecast") : t("hours.total_difference");
  const year = fill("hours.year_difference", { year: month.slice(0, 4) });
  const figures = new Map<Person, ReturnType<typeof balanceFigures>>();
  function balance(row: Person) {
    if (!row.balance) return;
    if (!figures.has(row)) figures.set(row, balanceFigures(today, month, row.balance));
    return figures.get(row);
  }
  const columns: DataTableColumn<Person>[] = [
    {
      key: "name",
      label: t("person.name"),
      cell: (r) => phoneRowJoined([r.name, ...payrollDetails(r)], " · "),
      searchValue: (r) => r.name,
    },
  ];
  function amount(
    key: string,
    label: string,
    cell: DataTableColumn<Person>["cell"],
    choosable: "shown" | "hidden" = "shown",
  ) {
    columns.push({ key, label, cell, numeric: true, choosable });
  }
  amount("worked", t("hours.worked_column"), (r) => length(r.workedMinutes));
  amount("contract", t("hours.contract_column"), (r) =>
    !r.hasContract ? noContract() : r.differenceMinutes === null ? "—" : length(r.contractMinutes),
  );
  amount("difference", difference, (r) =>
    r.differenceMinutes === null ? "—" : together(signedHours(r.differenceMinutes)),
  );
  amount("year", year, (r) => balance(r)?.year ?? "—");
  amount("owed", t("hours.off_today"), (r) => balance(r)?.timeOff ?? "—");
  amount("holidays", t("hours.holidays_today"), (r) => balance(r)?.holidays ?? "—");
  if (showTips)
    amount("tips", t("overview.tips"), (r) =>
      r.tips === undefined ? "—" : formatMoney(String(centsToDecimal(r.tips)), locale),
    );
  amount(
    "extra",
    t("hours.payroll_extra"),
    (r) => (r.balance ? length(r.balance.payrollExtraMinutes) : "—"),
    "hidden",
  );
  amount(
    "days",
    t("hours.payroll_days"),
    (r) => (r.balance ? numberFormat(locale, {}).format(r.balance.payrollHolidayDays) : "—"),
    "hidden",
  );
  amount("night", t("hours.night_hours"), (r) => length(r.nightWorkedMinutes), "hidden");
  amount("public", t("hours.public_hours"), (r) => length(r.publicHolidayWorkedMinutes), "hidden");
  return columns;
}

export function totalsTable(
  { today, people }: HoursTotals,
  month: string,
  open: (id: string, opener: HTMLElement) => void,
) {
  return html`<wt-data-table
    aria-label=${t("hours.totals")}
    style="--wt-table-cell-padding-inline: var(--wt-space-2)"
    wrap-to-fit
    searchable
    searchLabel=${t("hours.search_names")}
    viewKey="waitron.hours.totals"
    emptyMessage=${t("hours.empty_totals")}
    noMatchesMessage=${tableNoMatches()}
    customiseColumnsLabel=${t("table.customise_columns")}
    customiseLabel=${t("table.customise")}
    restoreColumnsLabel=${t("table.restore_columns")}
    doneLabel=${t("table.done")}
    moveColumnLabel=${t("table.move_column")}
    showColumnLabel=${t("table.show_column")}
    hideColumnLabel=${t("table.hide_column")}
    alwaysShownColumnLabel=${t("table.column_always_shown")}
    lastShownColumnLabel=${t("table.column_last_shown")}
    columnPositionLabel=${t("table.column_position")}
    .rows=${[...people].sort((a, b) => a.name.localeCompare(b.name, currentLocale()))}
    .columns=${[
      ...totalsColumns(
        today,
        month,
        people.some((person) => person.tips !== undefined),
      ),
      rowLinkColumn<Person>(t("hours.totals")),
    ]}
    .rowHref=${(person: Person) => "/hours/tab/totals/month/" + month + "/totals-person/" + encodePathSegment(person.personId)}
    .rowClick=${(person: Person, opener: HTMLElement) => open(person.personId, opener)}
    .rowClickLabel=${(person: Person) => personTotalsTitle(person.name)}
    .phoneRow=${(person: Person) => totalsPhoneRow(today, month, person)}
    .rowKey=${(person: Person) => person.personId}
  ></wt-data-table>`;
}
