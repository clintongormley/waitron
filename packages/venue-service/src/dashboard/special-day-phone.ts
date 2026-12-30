import { css, html, nothing } from "lit";
import type { LocalDate } from "../hours-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { format, formatLongDate, formatShortDate } from "./hours-view.js";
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
              const title = formatShortDate(date, true);
              const day = options.day(date);
              const hours =
                day && department
                  ? phoneDay(day, department, title, options.zone, undefined)
                  : undefined;
              return {
                key: date,
                invalid: options.invalid === date,
                label: formatShortDate(date, false),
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
      />${format("hours.close_venue_date", { date: formatShortDate(chosen.date, false) })}
    </label>`;
}

export function departmentTick(
  date: LocalDate,
  department: string,
  checked: boolean,
  disabled: boolean,
  phone: boolean,
  change: (checked: boolean) => void,
) {
  const label = format("painter.department_closed", { department });
  return html`<label class="tick calendar-tick">
    <input
      type="checkbox"
      name=${`closed.${date}`}
      aria-label=${`${label}, ${formatLongDate(date)}`}
      .checked=${checked}
      ?disabled=${disabled}
      @change=${(event: Event) => change((event.target as HTMLInputElement).checked)}
    />${phone ? label : t("hours.closed")}</label
  >`;
}

export const specialPhoneStyles = css`
  @media (width < 720px), (height < 480px) {
    wt-button[slot="actions"]::part(button) {
      padding-inline: var(--wt-space-2);
    }
    .body {
      container-type: size;
      overflow-y: auto;
    }
    .body > * {
      flex-shrink: 0;
    }
    .body[data-date-picker] {
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    .edit-layout {
      flex: none;
      flex-direction: column;
    }
    .panel {
      inline-size: auto;
      overflow-y: visible;
    }
    .dates:has(painter-day-list) {
      block-size: auto;
    }
    .dates {
      flex: none;
      block-size: min(100cqb, var(--wt-space-6) * 16);
    }
  }
`;
