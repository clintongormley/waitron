import { html, nothing, type TemplateResult } from "lit";
import { settingsCard, settingsRows } from "@waitron/ui";
import { numberFormat, formatAbsoluteDate, formatDayLength } from "@waitron/shared";
import type { PersonHoursTotals, RunHolidays } from "../hours-totals-types.js";
import { hoursText } from "./strings.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";

export function holidayCarry(
  locale: string,
  { left, earlier }: Pick<RunHolidays, "left" | "earlier">,
) {
  const { format } = numberFormat(locale, {});
  const own = left - earlier.reduce((sum, row) => sum + row.days, 0);
  const lines = [...earlier].reverse().map((row, index) =>
    hoursText(locale, index === 0 ? "hours.and_from" : "hours.from_year", {
      count: format(row.days),
      year: String(row.year),
    }).replaceAll(" ", "\u00a0"),
  );
  const carry = lines.length
    ? html`<div style="color: var(--wt-color-warning)">${lines.join(", ")}</div>`
    : nothing;
  return { own, carry, lines };
}

export function balanceCard(data: PersonHoursTotals, locale: string, action: TemplateResult) {
  const words = hoursText.bind(null, locale);
  const runs = data.runs.filter((run) => run.startsOn <= data.today);
  const length = (n: number) => formatDayLength(Math.abs(n), locale).replaceAll(" ", "\u00a0");
  const dateLabel = (day: string) => formatAbsoluteDate(day, locale).replaceAll(" ", "\u00a0");
  return settingsCard({
    id: "balance",
    heading: words("hours.balance_title"),
    action,
    editing: false,
    body: html`${runs.length ? nothing : words("hours.no_contract")}${runs.map(
      ({ owed, holidays, ending }, index) => {
        const { totalMinutes } = owed;
        const first = owed.owed[0];
        let time = length(totalMinutes);
        if (first?.by && totalMinutes > 0) {
          const date = dateLabel(first.by);
          const minutes = owed.owed.reduce(
            (sum, row) => (row.by === first.by ? sum + row.minutes : sum),
            0,
          );
          time +=
            ", " +
            (minutes === totalMinutes
              ? words("hours.by_date", { date })
              : words("hours.of_which_due", { hours: length(minutes), date }));
        }
        const { forYear, unknown, year } = holidays;
        const { own, carry } = holidayCarry(locale, holidays);
        const days = words(forYear === 1 ? "hours.day" : "hours.days", {
          count: String(forYear),
        });
        const remaining = words("hours.days_remaining", {
          left: String(own).replace("-", "−"),
          days,
        });
        const note = unknown === null ? "" : words("hours.days_unknown", { year: String(unknown) });
        return html`${ending && ending < data.today ? html`<div class=${index ? "ended-date subsequent" : "ended-date"}>${words("hours.ended_date", { date: dateLabel(ending) })}</div>` : nothing}${settingsRows(
          [
            {
              label: totalMinutes < 0 ? words("hours.make_up_today") : words("hours.off_today"),
              dataTest: "off",
              value: time,
            },
            {
              label: words("hours.holidays_today"),
              dataTest: "holidays",
              value: html`${unknown === year ? note : [remaining, note].filter(Boolean).join(" · ")}
              ${carry}`,
            },
          ],
        )}`;
      },
    )}`,
  });
}

export function totalsModal(
  closeLabel: string,
  open: boolean,
  opener: HTMLElement | null,
  heading: string,
  close: () => void,
  body: unknown,
  action: unknown = nothing,
  error = "",
  track?: import("lit/directive.js").DirectiveResult,
) {
  return html`<wt-modal
    ${track}
    size="standard"
    data-person-totals
    .open=${open}
    .opener=${opener}
    .heading=${heading}
    @wt-close=${close}
  >
    ${body}
    <wt-form-actions slot="footer" .error=${error}
      ><wt-button slot="cancel" variant="secondary" @click=${close}>${closeLabel}</wt-button
      >${action}</wt-form-actions
    >
  </wt-modal>`;
}
