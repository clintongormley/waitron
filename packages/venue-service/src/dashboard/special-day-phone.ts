import { html, nothing } from "lit";
import type { LocalDate } from "../hours-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { format, formatLongDate, formatMonthDay } from "./hours-view.js";
import type { ZoneDay } from "./painter-zone-picker.js";
import { phoneDay } from "./season-painter-phone.js";
import { t } from "./strings.js";

type DateFacts = { date: LocalDate; closedAllDay: boolean };

export function phoneDates(options: {
  dates: readonly DateFacts[];
  chosen: DateFacts;
  locked: boolean;
  invalid?: string;
  department?: OpeningHoursModel["departments"][number];
  zone: boolean;
  day: (date: LocalDate) => ZoneDay | undefined;
  select: (date: LocalDate) => void;
  close: (checked: boolean) => void;
}) {
  const { chosen, dates, department } = options;
  return html`${
      dates.length < 2
        ? nothing
        : html`<painter-day-strip
            .selected=${chosen.date}
            .days=${dates.map(({ date, closedAllDay }) => {
              const title = formatLongDate(date);
              const day = options.day(date);
              const hours =
                day && department
                  ? phoneDay(day, department, title, options.zone, undefined)
                  : undefined;
              return {
                key: date,
                invalid: options.invalid === date,
                label: formatMonthDay(date.slice(5)),
                name: hours?.name ?? (closedAllDay ? `${title}, ${t("hours.closed")}` : title),
                blocks: hours?.blocks ?? [],
              };
            })}
            @day-pick=${(event: CustomEvent<LocalDate>) => options.select(event.detail)}
          ></painter-day-strip>`
    }
    <label class="tick calendar-tick">
      <input
        type="checkbox"
        name=${`venueClosed.${chosen.date}`}
        .checked=${chosen.closedAllDay}
        ?disabled=${options.locked}
        @change=${(event: Event) => options.close((event.target as HTMLInputElement).checked)}
      />${format("hours.close_venue_date", { date: formatMonthDay(chosen.date.slice(5)) })}
    </label>`;
}
