import type { PaintPeriod } from "./paint-grid.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { addDays } from "../hours-rules.js";
import { formatTimeRange, formatWeekday } from "@waitron/shared";
import "@waitron/ui/src/components/wt-combobox.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { WEEK_DISPLAY_ORDER } from "../hours-types.js";
import { paintStretch, samePaint } from "../paint-model.js";
import { clockAt } from "../day-paint.js";
import { columnMenu, type CopyChooser } from "./paint-grid-parts.js";
import { quarterSteps } from "./paint-grid-add-hours.js";
import { placeOnDay, zoneOwnHours } from "../zone-own-hours.js";
import { zoneCaption, type ZoneDay } from "./painter-zone-picker.js";
import { weekdayLabel } from "./season-week-view.js";
import { t } from "./strings.js";
import { closedGap, type PainterDayRow } from "./painter-day-list.js";
import "./painter-day-strip.js";

const A_SUNDAY = "2024-01-07";

type Department = OpeningHoursModel["departments"][number];

export const phoneStyles = css`
  .phone-week,
  .day-choices {
    display: grid;
    align-content: start;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-2);
  }
  .phone-week {
    overflow-y: auto;
    margin-inline: calc(var(--wt-help-badge-target) / -2);
    padding-inline: calc(var(--wt-help-badge-target) / 2);
  }
  .day-choices > [slot="picker"] {
    justify-self: start;
    max-width: 100%;
  }
  .day-choices .chip {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .day-help {
    position: relative;
  }
  @media (height < 480px) {
    .day-choices {
      gap: var(--wt-space-1);
    }
    .phone-week {
      column-gap: calc(var(--wt-space-4) + var(--wt-space-1));
    }
  }
  .day-heading {
    display: flex;
    align-items: center;
    margin-block-end: var(--wt-space-2);
    gap: var(--wt-space-1);
  }
  .staffing-hours {
    margin-inline-end: auto;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .staffing-hours h3 {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-lg);
  }
  .day-choices .staffing-hours h3 {
    font-size: var(--wt-font-size-md);
    margin-block-start: var(--wt-space-1);
  }
  .staffing-hours span {
    white-space: nowrap;
  }
  .staffing-hours + wt-button {
    flex-shrink: 0;
  }
  .phone-week h3 {
    margin: 0;
    margin-inline-end: auto;
  }
  @media (orientation: landscape) and (width >= 640px) {
    .phone-week {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin-block-end: calc(-1 * var(--wt-space-5));
    }
  }
`;

type Edit = (startsAt: string, endsAt?: string) => void;
export function phoneDay(
  day: ZoneDay,
  department: { periods: readonly PaintPeriod[] },
  title: string,
  zone: boolean,
  other: ZoneDay["ranges"][number] | undefined,
  refusedRow?: number,
  edit?: Edit,
  empty = t("hours.closed"),
  quartersOnly = false,
) {
  const bounds = {
    dayCutover: day.dayCutover,
    endMinute: 1440,
  };
  const { ranges, closed } = zoneOwnHours(day.ranges, day.closures, bounds);
  const place = placeOnDay(bounds);
  const outside = day.ranges.length
    ? day.closures
        .map(place)
        .filter((c) => !closed.some((part) => part.start < c.end && part.end > c.start))
    : [];
  const hours = [...ranges, ...closed, ...outside].sort((a, b) => a.start - b.start);
  const rows: PainterDayRow[] = [];
  const blocks = [];
  const shut = empty;
  for (const [index, hour] of hours.entries()) {
    const previous = hours[index - 1];
    if (previous && previous.end < hour.start) {
      rows.push({
        ...closedGap(
          previous.endsAt,
          hour.startsAt,
          !zone && edit ? () => edit(previous.endsAt, hour.startsAt) : undefined,
        ),
        name: empty,
      });
    }
    const times = formatTimeRange(hour.startsAt, hour.endsAt);
    const period = department.periods.find(({ id }) => "periodId" in hour && id === hour.periodId);
    if (period) {
      blocks.push({ start: hour.start, end: hour.end, colour: period.colour });
      rows.push({
        name: period.name,
        startsAt: hour.startsAt,
        times,
        colour: period.colour,
        invalid: !zone && day.ranges[refusedRow ?? -1]?.startsAt === hour.startsAt,
        muted: zone,
        open: !zone && edit ? () => edit(hour.startsAt) : undefined,
      });
    } else {
      const original = day.closures.find((c) => {
        const placed = place(c);
        return placed.start <= hour.start && placed.end >= hour.end;
      });
      rows.push({
        name: shut,
        times,
        invalid: !!original && day.closures[refusedRow ?? -1] === original,
        striped: true,
        startsAt: original?.startsAt,
        open: edit && original ? () => edit(original.startsAt) : undefined,
      });
    }
  }
  if (!rows.length) rows.push({ name: shut, muted: true });
  const name = [title, ...rows.map((row) => [row.name, row.times].join(" ").trim())].join(", ");
  const last = ranges.at(-1) ?? day.ranges.map(place).at(-1);
  const add =
    edit && (!zone || last)
      ? () => {
          if (zone && last)
            return edit(clockAt(Math.max(last.start, last.end - 60), day.dayCutover), last.endsAt);
          if (
            other &&
            !samePaint(day.ranges, paintStretch(day.ranges, other, day.dayCutover, true))
          )
            return edit(other.startsAt, other.endsAt);
          const steps = quarterSteps(day.dayCutover, quartersOnly);
          const first = steps[0]!;
          const limit = steps.at(-1)!;
          let start = last?.end ?? first;
          if (start === limit) {
            start = first;
            for (const range of ranges) {
              if (range.start > start) break;
              start = range.end;
            }
            if (start === limit) start = first;
          }
          const end = steps.find((step) => step > start)!;
          edit(clockAt(start, day.dayCutover), clockAt(end, day.dayCutover));
        }
      : undefined;
  return {
    add,
    name,
    blocks,
    rows,
    title,
  };
}

interface PhoneArea {
  departments: readonly Department[];
  department: Department;
  zoneId: string | undefined;
  days: (department: Department, zone?: string) => ZoneDay[];
  pick: (value: string) => void;
  disabled?: boolean;
}

export function phoneArea(options: Omit<PhoneArea, "days"> & { days?: PhoneArea["days"] }) {
  const { department, zoneId, days } = options;
  const areas = options.departments
    .filter((d) => d.active)
    .flatMap((d) => [
      { value: d.id, label: d.name },
      ...(days
        ? d.zones.map((zone) => {
            const caption = zoneCaption(days(d, zone.id), d.name);
            return {
              value: `zone:${zone.id}`,
              label: zone.name,
              depth: 1,
              ...(caption.differs ? { description: caption.text } : {}),
            };
          })
        : []),
    ]);
  return html`<wt-combobox
    data-test="owner-picker"
    name="department"
    ?disabled=${options.disabled}
    hide-label
    search="never"
    preserve-order
    label=${t("painter.department")}
    .options=${areas}
    .value=${zoneId ? `zone:${zoneId}` : department.id}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      options.pick(event.detail.value);
    }}
  ></wt-combobox>`;
}

export const stripWeekday = (weekday: number) =>
  formatWeekday(addDays(A_SUNDAY, weekday), currentLocale(), "narrow");

export function phoneWeek(
  options: PhoneArea & {
    controls: TemplateResult;
    help: TemplateResult | typeof nothing;
    selected: string;
    chosen: string | null;
    refused?: { column?: string; row?: number };
    chooser: CopyChooser;
    clear: () => void;
    edit?: Edit;
    select: (key: string) => void;
  },
) {
  const { department, zoneId, days, selected } = options;
  const schedule = days(department, zoneId);
  const week = schedule.map((day, i) => {
    const weekday = WEEK_DISPLAY_ORDER[i]!;
    const invalid = options.refused?.column === String(weekday);
    return {
      invalid,
      key: String(weekday),
      label: stripWeekday(weekday),
      ...phoneDay(
        day,
        department,
        weekdayLabel(weekday),
        zoneId !== undefined,
        schedule
          .flatMap((d) => (d === day ? [] : d.ranges))
          .find((r) => r.periodId === options.chosen),
        invalid ? options.refused?.row : undefined,
        options.edit,
      ),
    };
  });
  const day = week.find((d) => d.key === selected)!;
  return html`<div class="phone-week">
    <div class="day-choices">
      ${options.controls} ${phoneArea(options)}
      <div class="day-help">
        <painter-day-strip
          .days=${week}
          .selected=${selected}
          @day-pick=${(event: CustomEvent<string>) => options.select(event.detail)}
        ></painter-day-strip>
        ${options.help}
      </div>
    </div>
    <div>
      <div class="day-heading">
        <h3>${day.title}</h3>
        ${day.add ? html`<wt-button variant="secondary" data-test="add-hours" @click=${day.add}>${t(zoneId ? "paint.add_closed" : "paint.add_hours")}</wt-button>` : nothing}
        ${options.edit ? columnMenu(day.title, { copy: () => void options.chooser.open(selected), clear: options.clear }) : nothing}
      </div>
      ${options.chooser.render()}
      <painter-day-list .rows=${day.rows}></painter-day-list>
    </div>
  </div>`;
}
