import { stepSpan } from "../day-paint.js";
import type { PaintPot } from "./paint-row.js";
import { specialRows } from "./special-day-hours.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatWeekday } from "@waitron/shared";
import { copyDay, type Paint } from "../paint-model.js";
import type { PaintColumn } from "./paint-grid.js";
import { columnMenu, CopyChooser, type PaintGridHost } from "./paint-grid-parts.js";
import { fieldFeedbackStyles } from "@waitron/ui";
import { paintGridFill } from "./painter-parts.js";
import { css, html, nothing, type TemplateResult } from "lit";
import type { LocalDate } from "../hours-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { format, formatLongDate, formatShortDate, formatMonthDay } from "./hours-view.js";
import type { ZoneDay } from "./painter-zone-picker.js";
import { phoneDay } from "./season-painter-phone.js";
import { t } from "./strings.js";

type DateFacts = { date: LocalDate; closedAllDay: boolean };

export function phoneDates(options: {
  dates: readonly DateFacts[];
  chosen: DateFacts;
  shownDate: (date: LocalDate) => LocalDate;
  locked: boolean;
  invalid?: string;
  shut: ReadonlySet<LocalDate>;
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
            .days=${dates.map(({ date }) => {
              const title = formatShortDate(options.shownDate(date), true);
              const day = options.day(date);
              const hours =
                day && department
                  ? phoneDay(day, department, title, options.zone, undefined)
                  : undefined;
              return {
                key: date,
                invalid: options.invalid === date,
                label: formatShortDate(options.shownDate(date), false),
                name:
                  hours?.name ??
                  (options.shut.has(date) ? `${title}, ${t("hours.closed")}` : title),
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
      />${format("hours.close_venue_date", { date: formatShortDate(options.shownDate(chosen.date), false) })}
    </label>`;
}

export function departmentTick(
  date: LocalDate,
  shown: LocalDate,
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
      aria-label=${`${label}, ${formatLongDate(shown)}`}
      .checked=${checked}
      ?disabled=${disabled}
      @change=${(event: Event) => change((event.target as HTMLInputElement).checked)}
    />${phone ? label : t("hours.closed")}</label
  >`;
}

export const specialPhoneStyles = [
  css`
    div[slot="hint"] {
      margin-top: var(--wt-space-4);
    }
    :host {
      display: contents;
    }
    .body:not(.phone-week),
    .edit-layout {
      display: flex;
      gap: var(--wt-space-2);
      min-height: 0;
    }
    .body {
      flex-direction: column;
    }
    .edit-layout {
      flex: 1 1 0;
    }
    .panel {
      ${fieldFeedbackStyles}
      flex: none;
      inline-size: calc(var(--wt-space-6) * 9);
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-4);
      overflow-y: auto;
      /* Keep the Name field's outer focus ring inside the scroller. */
      padding: var(--wt-space-1);
    }
    .dates {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-2);
    }
    paint-grid {
      flex: 1 1 0;
      min-width: 0;
      min-height: 0;
      container-type: size;
      --paint-grid-fill: ${paintGridFill(2)};
    }
    p {
      margin: 0;
    }
    .notice {
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
    }
    .closure-ticks {
      display: flex;
      flex-direction: column;
    }
    .owner-row {
      grid-template-columns: 108px minmax(0, 1fr);
    }
    .venue-closures {
      padding-inline: var(--wt-space-1);
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--wt-space-4);
      white-space: nowrap;
      overflow-x: auto;
    }
    .tick:has(input:disabled) {
      color: var(--wt-color-text-muted);
      cursor: default;
    }
    .tick {
      display: inline-flex;
      align-items: center;
      gap: var(--wt-space-3);
      min-block-size: var(--wt-tap-min);
      cursor: pointer;
    }
  `,
  css`
    @media (width < 720px), (height < 480px) {
      wt-button[slot="actions"]::part(button) {
        border-inline-width: 0;
        line-height: 1.2;
        padding-block: var(--wt-space-1);
        padding-inline: var(--wt-space-2);
      }
      .body.phone-week {
        display: grid;
        margin-block-end: calc(-1 * var(--wt-space-5));
        container-type: size;
        overflow-y: auto;
      }
      .dates {
        align-self: start;
      }
      .body[data-date-picker] {
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      .edit-layout {
        flex: none;
        flex-direction: column;
      }
      .day-heading:has(+ .tick) {
        margin-block-end: 0;
      }
      .panel {
        padding-inline: 0;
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
  `,
];

export const columnLabel = (date: LocalDate) =>
  `${formatWeekday(date, currentLocale(), "short")} ${formatMonthDay(date.slice(5))}`;

export function venueClosures(
  shownDate: (date: LocalDate) => LocalDate,
  dates: readonly DateFacts[],
  locked: boolean,
  close: (date: LocalDate, checked: boolean) => void,
) {
  if (!dates.length) return nothing;
  return html`<div
    class="owner-row"
    role="group"
    aria-labelledby="venue-label"
    tabindex=${locked ? "0" : nothing}
  >
    <span class="owner-label" id="venue-label">${t("hours.close_whole_venue")}</span>
    <div class="venue-closures">
      ${dates.map(
        ({ date, closedAllDay }) => html`
          <label class="tick calendar-tick">
            <input
              type="checkbox"
              name=${`venueClosed.${date}`}
              aria-label=${`${t("hours.close_whole_venue")}, ${formatLongDate(shownDate(date))}`}
              .checked=${closedAllDay}
              ?disabled=${locked}
              @change=${(event: Event) => close(date, (event.target as HTMLInputElement).checked)}
            />${formatShortDate(shownDate(date), false)}</label
          >
        `,
      )}
    </div>
  </div>`;
}

export const paintCrossesStart = (paint: readonly Paint[], cutover: string) =>
  paint.some((block) => {
    const [start, end] = stepSpan(block, cutover);
    return start >= end;
  });
export function copyDayRefusal(paint: readonly Paint[], destination: PaintColumn, cutover: string) {
  return paintCrossesStart(paint, destination.cutover ?? cutover)
    ? format("paint.copy_crosses_start", { date: destination.label })
    : undefined;
}

export function dateChooser(
  host: PaintGridHost,
  options: {
    columns: () => readonly PaintColumn[];
    days: () => ReadonlyMap<string, readonly Paint[]>;
    refusal: (paint: readonly Paint[], destination: PaintColumn) => string | undefined;
    apply: (date: string, day: Paint[]) => void;
  },
) {
  return new CopyChooser(host, {
    modal: true,
    columns: options.columns,
    trigger: () => host.renderRoot.querySelector<HTMLElement>(".day-heading wt-row-actions"),
    refusal: (from, to) => {
      const day = options.days().get(from) ?? [];
      for (const column of options.columns()) {
        if (!to.includes(column.key)) continue;
        const message = options.refusal(day, column);
        if (message) return message;
      }
    },
    copy: (from, to) => {
      const copied = copyDay(options.days(), from, to);
      for (const date of to) options.apply(date, copied.get(date)!);
    },
  });
}

export function phoneHours(options: {
  invalidStart?: string;
  closed: boolean;
  date: LocalDate;
  department: OpeningHoursModel["departments"][number];
  zone: boolean;
  day: ZoneDay;
  periods: readonly PaintPot[];
  changes: readonly Paint[];
  season: readonly Paint[];
  chosen: string | null;
  edit?: (hour: Paint, adding?: boolean) => void;
  clear: () => void;
  copy?: () => void;
  chooser: CopyChooser;
  help: TemplateResult;
  tick: TemplateResult | typeof nothing;
}) {
  const { day, department, zone, edit, help, tick, clear, copy, chooser } = options;
  const title = columnLabel(options.date);
  const add =
    edit &&
    ((startsAt: string, endsAt: string) =>
      edit({ startsAt, endsAt, periodId: options.chosen }, true));
  const rows = options.closed
    ? [{ name: t("hours.closed"), muted: true }]
    : specialRows(
        options.season,
        options.changes,
        day.dayCutover,
        options.periods,
        zone,
        edit,
        add,
      );
  const invalid = rows.find((row) => row.startsAt && row.startsAt === options.invalidStart);
  if (invalid) invalid.invalid = true;
  const open =
    !options.closed &&
    phoneDay(
      day,
      department,
      title,
      zone,
      undefined,
      undefined,
      add && ((start, end) => add(start, end!)),
    ).add;
  return html`<div class="day-heading">
      <h3>${title} ${help}</h3>
      ${open ? html`<wt-button variant="secondary" data-test="add-hours" @click=${open}>${t("paint.add_hours")}</wt-button>` : nothing}
      ${edit ? columnMenu(title, { followSeason: true, clear, copy }) : nothing}
    </div>
    ${chooser.render()}${tick}
    <painter-day-list .rows=${rows}></painter-day-list>`;
}
