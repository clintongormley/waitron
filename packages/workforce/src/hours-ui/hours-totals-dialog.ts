import { buttonRowStyles, fitButtonRow } from "@waitron/ui/src/button-row-styles.js";
import type { YearHours } from "../hours-year.js";
import { lastDay } from "../hours-owed.js";
import { css, html, nothing, type TemplateResult } from "lit";
import type { PersonMonth, RunHolidays, RunTotals } from "../hours-totals-types.js";
import {
  addDay,
  capitaliseFirst,
  conjunctionList,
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
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-sum-lines.js";
import type { SumLine } from "@waitron/ui/src/components/wt-sum-lines.js";
import { bookingDates, holidayDaysText, hoursText, payrollChangeLabel } from "./strings.js";

export const totalsStyles = css`
  wt-modal[data-person-totals] {
    --wt-dialog-surface: var(--wt-color-bg);
  }
  .ended-date {
    color: var(--wt-color-warning);
  }
  .ended-date.subsequent {
    margin-block: var(--wt-space-3) var(--wt-space-1);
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
  wt-card .figure span,
  wt-card .day-change {
    white-space: nowrap;
  }
  wt-card .warning,
  wt-card .muted {
    margin-top: var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }
  ${buttonRowStyles}
  .pay-choices {
    margin-block: var(--wt-space-3) var(--wt-space-4);
  }
  .ended-pay {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
  }
  .ended-pay wt-button {
    flex: none;
  }
  @media (max-width: 640px) {
    .ended-pay {
      flex-direction: column;
      align-items: start;
    }
  }
  wt-card .later-bookings {
    margin-top: var(--wt-space-5);
  }
  wt-card .later-bookings + div:has(wt-button) {
    margin-top: var(--wt-space-4);
  }
  wt-card > wt-button[data-correct] {
    margin-top: var(--wt-space-3);
  }
  wt-card .warning {
    color: var(--wt-color-warning);
  }
`;

function unknownDays(h: RunHolidays, countFrom: string, locale: string) {
  const t = hoursText.bind(null, locale);
  return h.unknown === null
    ? nothing
    : html`<div class="muted">
        ${t("hours.holiday_unknown", { year: String(h.unknown), date: formatDateRange(countFrom, countFrom, locale) })}
      </div>`;
}

function correctionDetail(row: NonNullable<Run["corrections"]>[number]) {
  return [row.reason, row.by].filter(Boolean).join(" · ");
}

export function holidayPreview(
  parts: readonly {
    year: number;
    from: string;
    through: string;
    days: number;
    before: number | null;
    after: number | null;
  }[],
  cardYear: number,
  locale: string,
  todayLabel: string,
) {
  const days = holidayDaysText.bind(null, locale);
  const balance = (n: number | null) => (n === null ? "—" : days(n));
  const left = hoursText(locale, "hours.holidays_left");
  return parts.map((part) => {
    const counted = part.year === cardYear;
    const label = hoursText(locale, "hours.leave_released", {
      dates: bookingDates(part.from, part.through, locale),
    });
    const lines: SumLine[] = [];
    if (counted) lines.push({ label: todayLabel, value: balance(part.before) });
    if (counted && part.before !== null && part.after !== null) {
      const carried = part.after - part.before - part.days;
      if (carried > 0)
        lines.push({
          label: hoursText(locale, "hours.holiday_from", { year: String(part.year - 1) }),
          value: days(carried, true),
        });
    }
    lines.push({ label, value: days(part.days, counted) });
    return html`<wt-sum-lines
      .label=${hoursText(locale, "hours.holiday_title", { year: String(part.year) })}
      .lines=${lines}
      .totalLabel=${left}
      .total=${counted ? balance(part.after) : ""}
    ></wt-sum-lines>`;
  });
}

export function holidayCard(
  h: RunHolidays,
  countFrom: string,
  today: string,
  locale: string,
  ended = false,
  removal?: Removal,
  corrections: Run["corrections"] = [],
  change?: Choice["changeLeave"],
) {
  const t = hoursText.bind(null, locale);
  const days = holidayDaysText.bind(null, locale);
  const year = String(h.year);
  const title = t("hours.holiday_title", { year });
  const counted = corrections.filter((row) =>
    h.correctionChanges?.some((change) => change.id === row.id),
  );
  const corrected = (row: (typeof corrections)[number]) =>
    t("hours.corrected_on", { date: formatDateRange(row.on, row.on, locale) }) +
    " · " +
    t("hours.days_left_of", { year: String(row.holidayYear) });
  const changes = (current: boolean): SumLine[] =>
    counted
      .filter((row) => (row.holidayYear === h.year) === current)
      .map((row) => ({
        label: corrected(row),
        value: days(h.correctionChanges!.find((change) => change.id === row.id)!.days, true),
        detail: correctionDetail(row),
      }));
  const lines: SumLine[] = [
    ...h.cameIn.map((item) => ({
      label: t("hours.holiday_from", { year: String(item.year) }),
      value: days(item.days, true),
    })),
    ...(counted.length
      ? changes(false)
      : h.correctedSince.map((item) => ({
          label: t("hours.holiday_adjustment", { year: String(item.year) }),
          value: days(item.days, true),
        }))),
    { label: t("hours.holiday_for", { year }), value: days(h.forYear) },
  ];
  let paid = h.payroll;
  const previous = [];
  for (const row of removal?.run.removable ?? []) {
    if (row.days === null) continue;
    const label = t("hours.owed_payroll", {
      month: formatMonthName(Number(row.month.slice(5)), locale),
    });
    if (row.holidayYear !== h.year) {
      const value = days(row.days);
      previous.push(
        html`<div>${label} ${value} ${removeButton(removal!, row.id, label, value, locale)}</div>`,
      );
      continue;
    }
    paid -= row.days;
    const value = days(-row.days);
    lines.push({ label, value, action: removeButton(removal!, row.id, label, value, locale) });
  }
  if (h.taken) lines.push({ label: t("hours.holiday_taken"), value: days(-h.taken, true) });
  const later = new Map<string, SumLine[]>();
  if (change && h.bookings) {
    for (const row of h.bookings) {
      const partYear = row.from.slice(0, 4);
      const dates = formatDateRange(row.startsOn, row.endsOn, locale);
      const line = {
        label: t("hours.holiday_booked") + " " + bookingDates(row.from, row.through, locale),
        value: days(partYear === year ? -row.days : row.days),
        action: html`<wt-button
          variant="link"
          align="start"
          aria-label=${t("hours.change_holiday", { dates })}
          .disabled=${removal?.choice.busy ?? false}
          .loading=${removal?.choice.openingLeave === row.absenceId}
          @click=${(event: Event) => change(row.absenceId, event.currentTarget as HTMLElement, h.year)}
          >${t("hours.change_booking")}</wt-button
        >`,
      };
      if (partYear === year) lines.push(line);
      else {
        const group = later.get(partYear) ?? [];
        group.push(line);
        later.set(partYear, group);
      }
    }
  } else if (h.booked)
    lines.push({ label: t("hours.holiday_booked"), value: days(-h.booked, true) });
  if (paid) lines.push({ label: t("hours.holiday_payroll"), value: days(-paid, true) });
  if (counted.length) lines.push(...changes(true));
  else if (h.corrected)
    lines.push({ label: t("hours.holiday_corrected"), value: days(h.corrected, true) });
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
    ${unknownDays(h, countFrom, locale)}
    ${Array.from(
      later,
      ([year, parts]) =>
        html`<wt-sum-lines
          class="later-bookings"
          .label=${t("hours.holiday_title", { year })}
          .lines=${parts}
        ></wt-sum-lines>`,
    )}
    ${previous}
    ${corrections
      .filter((row) => row.side === "holidays" && !counted.includes(row))
      .map(
        (row) => html`
          <div class="muted">
            ${corrected(row)} ·
            <span class="day-change">${days(row.fromAmount)} → ${days(row.toAmount)}</span>
            <div>${correctionDetail(row)}</div>
          </div>
        `,
      )}
    ${removal ? correctButton(removal, locale, true) : nothing}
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
  const part =
    t("hours.part_payroll") === t("hours.extra_payroll") ? 0 : (m.partTimePayrollMinutes ?? 0);
  const extra = m.payrollMinutes - part;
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
    add(t(`hours.month_${item.kind}`, { days: days(item.days) }), item.minutes, true);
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
    ${extra ? figure(t("hours.extra_payroll"), time(extra)) : nothing}
    ${part ? figure(t("hours.part_payroll"), time(part)) : nothing}
    ${m.payrollChanges?.map(({ month, minutes, partTime }, _, changes) => {
      const both = changes.some((row) => row.month === month && row.partTime !== partTime);
      const from = formatMonthInSentence(month, locale).replaceAll(" ", "\u00a0");
      return figure(payrollChangeLabel(locale, !!partTime, both, from), time(minutes, true));
    })}
    ${m.payrollDays ? figure(t("hours.days_payroll"), days(m.payrollDays)) : nothing}
    ${tips === undefined ? nothing : figure(t("hours.tips"), formatMoney(centsToDecimal(tips), locale))}
  </wt-card>`;
}

function paidHours(paidYear: NonNullable<RunTotals["paidYear"]>, locale: string, added = 0) {
  const time = (n: number) => formatDayLength(n, locale).replaceAll(" ", "\u00a0");
  const { limitMinutes } = paidYear;
  const total = paidYear.minutes + added;
  const used =
    total % 60 === 0 && limitMinutes % 60 === 0 ? time(total).replace(/\sh$/, "") : time(total);
  const limit = time(limitMinutes);
  const color =
    total > limitMinutes
      ? "var(--wt-color-danger)"
      : total * 10 >= limitMinutes * 9
        ? "var(--wt-color-warning)"
        : "";
  return {
    color,
    over: total > limitMinutes,
    ratio: used + " / " + limit,
    time: time(total),
    limit,
  };
}

export function paidHoursWarning(
  paidYear: NonNullable<RunTotals["paidYear"]>,
  locale: string,
  added: number,
) {
  const { color, over, ratio, time, limit } = paidHours(paidYear, locale, added);
  if (!color) return nothing;
  const year = String(paidYear.year);
  const text = hoursText.bind(null, locale);
  return html`<div style="color: ${color}">
    ${
      over
        ? text("hours.pay_over", {
            time,
            year,
            limit,
            source:
              paidYear.profile ?? text(paidYear.custom ? "hours.custom_rule" : "hours.full_time"),
          })
        : text("hours.pay_near", { ratio, year })
    }
  </div>`;
}

export function yearCard(
  y: YearHours,
  year: string,
  countFrom: string,
  locale: string,
  ended = false,
  paidYear?: RunTotals["paidYear"],
) {
  const t = hoursText.bind(null, locale);
  const shown = y.paid ?? paidYear;
  const paid = shown?.year === Number(year) && shown.minutes ? paidHours(shown, locale) : null;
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
    label: !y.contractHolidayDays
      ? t("hours.year_without_public")
      : t("hours.year_contract", { days: days(y.contractHolidayDays) }),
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
    </div>
    ${paid ? html`<div class="figure">${t("hours.year_paid", { year })} <span style="color: ${paid.color}">${paid.ratio}</span></div>` : nothing}
    <div class="muted">
      ${y.mostMinutes === null || y.toleranceBasisPoints === null ? nothing : figure(t(y.allowanceMinutes ? "hours.year_back" : "hours.year_limit", { year, percent: formatPercent(y.toleranceBasisPoints / 100, locale) }), time(y.allowanceMinutes || y.mostMinutes))}
    </div>
  </wt-card>`;
}

type Balance = Pick<
  import("../hours-owed.js").HoursOwed,
  "lines" | "totalMinutes" | "owed" | "makeUp" | "monthEnd"
>;

type Run = import("../hours-totals-types.js").PersonHoursTotals["runs"][number];
type Choice = {
  openingLeave?: string;
  changeLeave?: (absenceId: string, opener: HTMLElement, cardYear: number) => void;
  correct: (run: Run, opener: HTMLElement, holidays: boolean) => void;
  add: (run: Run, opener: HTMLElement, answersQuestion: boolean) => void;
  remove: (id: string, employmentId: string) => void;
  keep: (employmentId: string, months: readonly string[]) => void;
  busy: boolean;
};

function correctButton({ run, choice }: Removal, locale: string, holidays: boolean) {
  if (!run.correctionDays) return nothing;
  return html`<wt-button
    variant="secondary"
    aria-label=${hoursText(locale, holidays ? "hours.correct_days" : run.owed.totalMinutes < 0 ? "hours.correct_short" : "hours.correct_time")}
    data-correct=${holidays ? "holidays" : "time"}
    .disabled=${choice.busy}
    @click=${(e: Event) => choice.correct(run, e.currentTarget as HTMLElement, holidays)}
    >${hoursText(locale, "hours.correct")}</wt-button
  >`;
}

function addButton(run: Run, choice: Choice, locale: string, answersQuestion: boolean) {
  return html`<wt-button
    variant="secondary"
    data-add-payroll=${run.employmentIds.at(-1)}
    .disabled=${choice.busy}
    @click=${(event: Event) => choice.add(run, event.currentTarget as HTMLElement, answersQuestion)}
    >${hoursText(locale, "hours.pay_add")}</wt-button
  >`;
}

export function owedToday(
  totalMinutes: number,
  h: Pick<RunHolidays, "year" | "left" | "unknown">,
  locale: string,
) {
  const t = hoursText.bind(null, locale);
  const amounts: string[] = [];
  if (totalMinutes > 0) amounts.push(formatDayLength(totalMinutes, locale));
  if (h.unknown !== h.year && h.left > 0) {
    const days = t(h.left === 1 ? "hours.one_day" : "hours.many_days", { n: String(h.left) });
    amounts.push(t("hours.pay_holiday", { days }));
  }
  return amounts.length ? conjunctionList(amounts, locale) : "";
}

function endedCard(run: Run, choice: Choice | undefined, locale: string) {
  const { ending, holidays: h, owed, countFrom } = run;
  const t = hoursText.bind(null, locale);
  const amount = owedToday(owed.totalMinutes, h, locale);
  if (!ending || (choice && (ending < countFrom || (!amount && h.unknown === null))))
    return nothing;
  return html`<wt-card raised>
    <div slot="header">${t("hours.ended")}</div>
    <div class="ended-pay">
      <div>
        <div class="warning">
          ${t("hours.ended_on", { date: formatDateRange(ending, ending, locale) })}
          ${choice && amount ? t("hours.still_owed", { amount }) : nothing}
        </div>
        ${unknownDays(h, countFrom, locale)}
      </div>
      ${choice ? addButton(run, choice, locale, false) : nothing}
    </div>
  </wt-card>`;
}

type Removal = { run: Run; choice: Choice };

function removeButton(
  { choice, run }: Removal,
  id: string,
  label: string,
  value: string,
  locale: string,
) {
  const remove = hoursText(locale, "hours.pay_remove");
  return html`<wt-button
    variant="link"
    align="start"
    aria-label=${[remove, label, value].join(" ")}
    .disabled=${choice.busy}
    @click=${() => choice.remove(id, run.employmentIds.at(-1)!)}
    >${remove}</wt-button
  >`;
}

function payrollChoice(run: Run, choice: Choice, locale: string) {
  const question = run.owed.question;
  const id = run.employmentIds.at(-1)!;
  const t = hoursText.bind(null, locale);
  if (!question) return nothing;
  const months = question.months.map((m) => formatMonthName(Number(m.slice(5)), locale));
  return html` <div class="warning">
      ${t(question.reduced ? "hours.pay_left" : "hours.pay_question", {
        time: formatDayLength(question.minutes, locale),
        months: conjunctionList(months, locale),
      })}
    </div>
    <div class="button-row pay-choices" ${fitButtonRow()}>
      ${addButton(run, choice, locale, true)}
      <wt-button
        variant="secondary"
        .loading=${choice.busy}
        @click=${() => choice.keep(id, question.months)}
        >${t("hours.keep_time")}</wt-button
      >
    </div>`;
}

export function owedCard(
  b: Balance,
  countFrom: string,
  today: string,
  locale: string,
  choice: TemplateResult | typeof nothing = nothing,
  after: TemplateResult | typeof nothing = nothing,
  removal?: Removal,
  corrections: Run["corrections"] = [],
) {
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
      case "payroll": {
        const month = formatMonthName(Number(line.month.slice(5)), locale);
        return line.reduction
          ? t("hours.pay_reduced", {
              month,
              original: time(line.reduction.original).replaceAll(" ", "\u00a0"),
              less: time(line.reduction.less).replaceAll(" ", "\u00a0"),
            })
          : t("hours.owed_payroll", { month });
      }
      case "correction":
        return t("hours.holiday_corrected");
      case "lapsed":
        return t("hours.owed_lapsed", { date: date(line.on) });
    }
  };
  const lines = b.lines.map((line) => {
    const correction =
      line.kind === "correction" ? corrections.find((row) => row.id === line.id) : undefined;
    const text = correction ? t("hours.corrected_on", { date: date(correction.on) }) : label(line);
    const detail = correction && correctionDetail(correction);
    const value = (line.minutes > 0 ? "+" : "") + time(line.minutes);
    const action =
      removal && line.kind === "payroll" && removal.run.removable?.some((row) => row.id === line.id)
        ? removeButton(removal, line.id, text, value, locale)
        : undefined;
    return { label: text, value, action, detail };
  });
  const end = b.monthEnd;
  return html`<wt-card
    raised
    tabindex="-1"
    data-owed=${removal?.run.employmentIds.at(-1) ?? nothing}
  >
    <div slot="header">${title}</div>
    ${choice}
    <wt-sum-lines
      .label=${title}
      .lines=${lines}
      .totalLabel=${t(short ? "hours.total_today" : "hours.owed_today")}
      .total=${time(Math.abs(b.totalMinutes))}
    ></wt-sum-lines>
    ${end ? html`<div class="muted">${figure(t(end.differenceMinutes > 0 ? "hours.forecast_over" : "hours.forecast_short", { month: formatMonthName(Number(end.month.slice(5)), locale), time: time(Math.abs(end.differenceMinutes)) }), time(short ? -end.totalMinutes : end.totalMinutes))}</div>` : nothing}
    ${(short ? b.makeUp : b.owed).map(({ minutes, by }) => (by ? html`<div class=${today >= addDay(by, -28) ? "warning" : "muted"}>${figure(t(short ? "hours.makeup_by" : "hours.owed_by", { date: date(by) }), time(minutes))}</div>` : nothing))}
    ${
      after !== nothing || removal?.run.correctionDays
        ? html`<div class="button-row pay-choices tools" ${fitButtonRow()}>
            ${after}
            ${removal && !(short && removal.run.ending && removal.run.ending < today) ? correctButton(removal, locale, false) : nothing}
          </div>`
        : nothing
    }
  </wt-card>`;
}

export function totalsContent(
  data: import("../hours-totals-types.js").PersonHoursTotals,
  locale: string,
  pastDifference: string,
  own = false,
  choice?: Choice,
) {
  const { month, runs, today, tips } = data;
  const actions = !own && data.payroll ? choice : undefined;
  const year = month.month.slice(0, 4);
  const countsInYear = (run: (typeof runs)[number]) => run.countFrom.slice(0, 4) <= year;
  const difference = !data.hasContract
    ? null
    : month.month === today.slice(0, 7)
      ? hoursText(locale, "hours.month_difference")
      : pastDifference;
  const ended = (run: Run) =>
    run.ending && run.ending < today ? endedCard(run, actions, locale) : nothing;
  return html`<div class="person-totals">
    ${actions ? runs.map(ended) : own && runs[0] ? ended(runs[0]) : nothing}
    ${runs.length || own ? monthCard(month, runs[0]?.countFrom ?? month.month + "-01", locale, tips, difference) : nothing}
    ${
      runs.length
        ? runs.map(
            (run, index) => html`
              ${own && index > 0 ? ended(run) : nothing}
              ${owedCard(run.owed, run.countFrom, today, locale, actions ? payrollChoice(run, actions, locale) : nothing, actions && run.owed.forPayroll.canAddSeparately ? addButton(run, actions, locale, false) : nothing, !own && choice ? { run, choice } : undefined, run.corrections)}
              ${holidayCard(run.holidays, run.countFrom, today, locale, !!run.ending && run.ending < today, !own && choice ? { run, choice } : undefined, run.corrections, own ? undefined : choice?.changeLeave)}
              ${countsInYear(run) ? yearCard(run.year, year, run.countFrom, locale, year < today.slice(0, 4) || (!!run.ending && run.ending < today), run.paidYear) : nothing}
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
