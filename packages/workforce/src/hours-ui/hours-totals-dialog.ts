import type { YearHours } from "../hours-year.js";
import { lastDay } from "../hours-owed.js";
import { css, html, nothing } from "lit";
import type { PersonMonth, RunHolidays } from "../hours-totals-types.js";
import {
  addDay,
  capitaliseFirst,
  formatDateRange,
  formatDayAndMonth,
  formatDayLength,
  formatMoney,
  formatMonthName,
  formatPercent,
  formatMonthTitle,
  formatMonthInSentence,
  centsToDecimal,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-sum-lines.js";
import { hoursText } from "./strings.js";

export const totalsStyles = css`
  wt-modal[data-person-totals] {
    --wt-dialog-surface: var(--wt-color-bg);
  }
  .person-totals {
    display: grid;
    gap: var(--wt-space-5);
  }
  wt-card > [slot="header"] {
    color: var(--wt-color-text);
  }
  wt-card .figure {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-4);
    margin-top: var(--wt-space-2);
    font-variant-numeric: tabular-nums;
  }
  wt-card .figure span {
    white-space: nowrap;
  }
  wt-card .warning,
  wt-card .muted {
    margin-top: var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }
  wt-card .warning {
    color: var(--wt-color-warning);
  }
`;

export function holidayCard(
  h: RunHolidays,
  countFrom: string,
  today: string,
  locale: string,
  ended = false,
) {
  const t = hoursText.bind(null, locale);
  const days = (n: number, signed = false) => {
    const sign = n < 0 ? "−" : signed && n > 0 ? "+" : "";
    return t(Math.abs(n) === 1 ? "hours.one_day" : "hours.many_days", { n: sign + Math.abs(n) });
  };
  const year = String(h.year);
  const title = t("hours.holiday_title", { year });
  const lines = [
    ...h.cameIn.map((item) => ({
      label: t("hours.holiday_from", { year: String(item.year) }),
      value: days(item.days, true),
    })),
    ...h.correctedSince.map((item) => ({
      label: t("hours.holiday_adjustment", { year: String(item.year) }),
      value: days(item.days, true),
    })),
    { label: t("hours.holiday_for", { year }), value: days(h.forYear) },
  ];
  for (const [key, count] of [
    ["hours.holiday_taken", -h.taken],
    ["hours.holiday_booked", -h.booked],
    ["hours.holiday_payroll", -h.payroll],
    ["hours.holiday_corrected", h.corrected],
  ] as const) {
    if (count) lines.push({ label: t(key), value: days(count, true) });
  }
  const known = h.unknown !== h.year;
  return html`<wt-card raised>
    <div slot="header">${title}</div>
    <wt-sum-lines
      .label=${title}
      .lines=${lines}
      .totalLabel=${t("hours.holiday_left")}
      .total=${known ? days(h.left) : "—"}
    ></wt-sum-lines>
    ${
      known && h.left > 0 && !ended
        ? html`<div class=${today >= addDay(h.by, -28) ? "warning" : "muted"}>
            ${t("hours.holiday_by", { date: formatDateRange(h.by, h.by, locale) })}
          </div>`
        : nothing
    }
    ${h.earlier.map((item) => html`<div class="warning">${t("hours.holiday_earlier", { year: String(item.year), days: days(item.days) })}</div>`)}
    ${h.unknown === null ? nothing : html`<div class="muted">${t("hours.holiday_unknown", { year: String(h.unknown), date: formatDateRange(countFrom, countFrom, locale) })}</div>`}
  </wt-card>`;
}

function figure(label: string, value: string) {
  return html`<div class="figure">${label} <span>${value}</span></div>`;
}

export function monthCard(
  m: PersonMonth,
  countFrom: string,
  locale: string,
  tips?: number,
  difference: string | null = hoursText(locale, "hours.month_difference"),
) {
  const t = hoursText.bind(null, locale);
  const title = formatMonthTitle(m.month, locale);
  const days = (n: number) => t(n === 1 ? "hours.one_day" : "hours.many_days", { n: String(n) });
  const time = (n: number, signed = false) =>
    (signed && n > 0 ? "+" : "") + formatDayLength(n, locale);
  const lines = [{ label: t("hours.total_worked"), value: time(m.workedMinutes) }];
  const add = (label: string, minutes: number, signed = false) => {
    if (minutes) lines.push({ label, value: time(minutes, signed) });
  };
  if (m.beforeCountFromMinutes)
    add(
      t("hours.before_date", { date: formatDateRange(countFrom, countFrom, locale) }),
      -m.beforeCountFromMinutes,
    );
  const excludedRotaMinutes = difference === null ? 0 : m.withoutHoursRotaMinutes;
  if (difference !== null) add(t("hours.without_hours"), -m.withoutHoursMinutes);
  add(
    m.rotaUntil
      ? t("hours.rota_until", { date: formatDayAndMonth(m.rotaUntil, locale) })
      : t("hours.rota"),
    m.rotaMinutes - excludedRotaMinutes,
  );
  add(t("hours.contract"), -m.contractMinutes);
  const holidays = m.publicHolidays;
  add(
    t(holidays.days === 1 ? "hours.public_one" : "hours.public_many", { n: String(holidays.days) }),
    holidays.minutes,
    true,
  );
  for (const item of m.leave) {
    const label =
      item.kind === "holiday" && item.days === 1
        ? t("hours.month_holiday_one")
        : t(`hours.month_${item.kind}`, { days: days(item.days) });
    add(label, item.minutes, true);
  }
  return html`<wt-card raised>
    <div slot="header">${title}</div>
    ${
      difference === null
        ? lines.map(({ label, value }) => figure(label, value))
        : html`<wt-sum-lines
            .label=${title}
            .lines=${lines}
            .totalLabel=${difference}
            .total=${m.differenceMinutes === null ? "—" : time(m.differenceMinutes, true)}
          ></wt-sum-lines>`
    }
    ${excludedRotaMinutes ? figure(t("hours.excluded_shifts"), time(excludedRotaMinutes)) : nothing}
    ${m.payrollMinutes ? figure(t("hours.extra_payroll"), time(m.payrollMinutes)) : nothing}
    ${m.payrollDays ? figure(t("hours.days_payroll"), days(m.payrollDays)) : nothing}
    ${tips === undefined ? nothing : figure(t("hours.tips"), formatMoney(centsToDecimal(tips), locale))}
  </wt-card>`;
}

export function yearCard(
  y: YearHours,
  year: string,
  countFrom: string,
  locale: string,
  ended = false,
) {
  const t = hoursText.bind(null, locale);
  const title = t("hours.year_title", { year });
  const time = (n: number) => formatDayLength(n, locale);
  const signed = (n: number) => (n > 0 ? "+" : "") + time(n);
  const days = (n: number) => t(n === 1 ? "hours.one_day" : "hours.many_days", { n: String(n) });
  const until = (month: string) => {
    const day = lastDay(month);
    return formatDateRange(day, day, locale, false);
  };
  const lines = [
    { label: t(ended ? "hours.total_worked" : "hours.year_worked"), value: time(y.workedMinutes) },
  ];
  if (y.withoutHoursMinutes)
    lines.push({ label: t("hours.without_hours"), value: time(-y.withoutHoursMinutes) });
  const countedRota = y.rotaMinutes - y.withoutHoursRotaMinutes;
  if (countedRota)
    lines.push({
      label: y.rotaUntil
        ? t("hours.rota_until", { date: formatDateRange(y.rotaUntil, y.rotaUntil, locale, false) })
        : t("hours.rota"),
      value: time(countedRota),
    });
  lines.push({
    label: t("hours.year_contract", { days: days(y.contractHolidayDays) }),
    value: time(-y.contractMinutes),
  });
  const balance = y.workedMinutes - y.withoutHoursMinutes + countedRota - y.contractMinutes;
  return html`<wt-card raised>
    <div slot="header">${title}</div>
    ${y.since ? html`<div class="muted">${t("hours.year_since", { date: formatDateRange(y.since, y.since, locale) })}</div>` : nothing}
    <wt-sum-lines
      .label=${title}
      .lines=${lines}
      .totalLabel=${t(balance > 0 ? "hours.year_over" : ended ? "hours.year_under" : "hours.year_left")}
      .total=${time(Math.abs(balance))}
    ></wt-sum-lines>
    ${y.withoutHoursRotaMinutes ? figure(t("hours.excluded_shifts"), time(y.withoutHoursRotaMinutes)) : nothing}
    <div class="muted">
      ${!ended && balance < 0 && y.holidayBalanceKnown && y.holidayDays ? t("hours.year_holiday", { days: days(y.holidayDays), time: time(y.holidayLeftMinutes) }) : nothing}
      ${y.beforeMinutes === null ? nothing : figure(t("hours.before_date", { date: formatDateRange(countFrom, countFrom, locale) }), signed(y.beforeMinutes))}
      ${y.yearClosed ? figure(t("hours.year_until", { date: until(y.yearClosed.month) }), signed(y.yearClosed.minutes)) : nothing}
      ${y.yearOpenMonths.map(({ month, minutes }) => figure(t("hours.year_open", { month: capitaliseFirst(formatMonthName(Number(month.slice(5)), locale), locale) }), signed(minutes)))}
      ${y.mostMinutes === null || y.toleranceBasisPoints === null ? nothing : figure(t("hours.year_limit", { percent: formatPercent(y.toleranceBasisPoints / 100, locale) }), time(y.mostMinutes))}
    </div>
  </wt-card>`;
}

type Balance = Pick<
  import("../hours-owed.js").HoursOwed,
  "lines" | "totalMinutes" | "owed" | "makeUp" | "monthEnd"
>;

export function owedCard(b: Balance, countFrom: string, today: string, locale: string) {
  const t = hoursText.bind(null, locale);
  const date = (day: string) => formatDateRange(day, day, locale);
  const time = (minutes: number) => formatDayLength(minutes, locale);
  const short = b.totalMinutes < 0;
  const title = t(short ? "hours.makeup_title" : "hours.owed_title");
  const label = (line: Balance["lines"][number]) => {
    switch (line.kind) {
      case "month":
        return formatMonthTitle(line.month, locale);
      case "before":
        return t("hours.before_date", { date: date(countFrom) });
      case "payroll":
        return t("hours.owed_payroll", { month: formatMonthInSentence(line.month, locale) });
      case "correction":
        return t("hours.holiday_corrected");
      case "lapsed":
        return t("hours.owed_lapsed", { date: date(line.on) });
    }
  };
  const lines = b.lines.map((line) => ({
    label: label(line),
    value: (line.minutes > 0 ? "+" : "") + time(line.minutes),
  }));
  const end = b.monthEnd;
  return html`<wt-card raised>
    <div slot="header">${title}</div>
    <wt-sum-lines
      .label=${title}
      .lines=${lines}
      .totalLabel=${t(short ? "hours.total_today" : "hours.owed_today")}
      .total=${time(Math.abs(b.totalMinutes))}
    ></wt-sum-lines>
    ${end ? html`<div class="muted">${figure(t(end.differenceMinutes > 0 ? "hours.forecast_over" : "hours.forecast_short", { month: formatMonthName(Number(end.month.slice(5)), locale), time: time(Math.abs(end.differenceMinutes)) }), time(short ? -end.totalMinutes : end.totalMinutes))}</div>` : nothing}
    ${(short ? b.makeUp : b.owed).map(({ minutes, by }) => (by ? html`<div class=${today >= addDay(by, -28) ? "warning" : "muted"}>${figure(t(short ? "hours.makeup_by" : "hours.owed_by", { date: date(by) }), time(minutes))}</div>` : nothing))}
  </wt-card>`;
}

export function totalsContent(
  data: import("../hours-totals-types.js").PersonHoursTotals,
  locale: string,
  pastDifference: string,
  own = false,
) {
  const { month, runs, today, tips } = data;
  const year = month.month.slice(0, 4);
  const countsInYear = (run: (typeof runs)[number]) => run.countFrom.slice(0, 4) <= year;
  const difference = !data.hasContract
    ? null
    : month.month === today.slice(0, 7)
      ? hoursText(locale, "hours.month_difference")
      : pastDifference;
  return html`<div class="person-totals">
    ${runs.length || own ? monthCard(month, runs[0]?.countFrom ?? month.month + "-01", locale, tips, difference) : nothing}
    ${
      runs.length
        ? runs.map(
            (run) => html`
              ${owedCard(run.owed, run.countFrom, today, locale)}
              ${holidayCard(run.holidays, run.countFrom, today, locale, !!run.ending && run.ending < today)}
              ${countsInYear(run) ? yearCard(run.year, year, run.countFrom, locale, year < today.slice(0, 4) || (!!run.ending && run.ending < today)) : nothing}
            `,
          )
        : nothing
    }
    ${
      runs.some(countsInYear)
        ? nothing
        : html`<wt-card raised
            ><div slot="header">${hoursText(locale, "hours.year_title", { year })}</div>
            ${figure(hoursText(locale, "hours.total_worked"), formatDayLength(data.yearWorkedMinutes, locale))}</wt-card
          >`
    }
  </div>`;
}
