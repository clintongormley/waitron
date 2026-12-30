import { css, html, nothing, type TemplateResult } from "lit";
import { formatTimeRange } from "@waitron/shared";
import "@waitron/ui/src/components/wt-combobox.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { WEEK_DISPLAY_ORDER } from "../hours-types.js";
import { clockAt } from "../day-paint.js";
import { columnMenu, type CopyChooser } from "./paint-grid-parts.js";
import { quarterSteps } from "./paint-grid-add-hours.js";
import { placeOnDay, zoneOwnHours } from "../zone-own-hours.js";
import { zoneCaption, type ZoneDay } from "./painter-zone-picker.js";
import { weekdayLabel } from "./season-week-view.js";
import { t } from "./strings.js";
import type { PainterDayRow } from "./painter-day-list.js";
import "./painter-day-list.js";
import "./painter-day-strip.js";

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
  .day-heading {
    display: flex;
    align-items: center;
    margin-block-end: var(--wt-space-2);
    gap: var(--wt-space-1);
  }
  .phone-week h3 {
    margin: 0;
    margin-inline-end: auto;
  }
  @media (orientation: landscape) and (width >= 640px) {
    .phone-week {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin-block-end: calc(-1 * var(--wt-space-3));
    }
  }
`;

type Edit = (startsAt: string, endsAt?: string) => void;
function phoneDay(
  day: ZoneDay,
  department: Department,
  weekday: number,
  zone: boolean,
  refusedRow?: number,
  edit?: Edit,
) {
  const bounds = {
    dayCutover: day.dayCutover,
    endMinute: 1440,
  };
  const { ranges, closed } = zoneOwnHours(day.ranges, day.closures, bounds);
  const hours = [...ranges, ...closed].sort((a, b) => a.start - b.start);
  const rows: PainterDayRow[] = [];
  const blocks = [];
  const shut = t("hours.closed");
  for (const [index, hour] of hours.entries()) {
    const previous = hours[index - 1];
    if (previous && previous.end < hour.start) {
      rows.push({
        name: shut,
        times: formatTimeRange(previous.endsAt, hour.startsAt),
        open: !zone && edit ? () => edit(previous.endsAt, hour.startsAt) : undefined,
        muted: true,
      });
    }
    const times = formatTimeRange(hour.startsAt, hour.endsAt);
    const period = department.periods.find(({ id }) => "periodId" in hour && id === hour.periodId);
    if (period) {
      blocks.push({ start: hour.start, end: hour.end, colour: period.colour });
      rows.push({
        name: period.name,
        times,
        colour: period.colour,
        invalid: !zone && day.ranges[refusedRow ?? -1]?.startsAt === hour.startsAt,
        muted: zone,
        open: !zone && edit ? () => edit(hour.startsAt) : undefined,
      });
    } else {
      const original = day.closures.find((c) => {
        const placed = placeOnDay(bounds)(c);
        return placed.start <= hour.start && placed.end >= hour.end;
      });
      rows.push({
        name: shut,
        times,
        invalid: !!original && day.closures[refusedRow ?? -1] === original,
        striped: true,
        open: edit && original ? () => edit(original.startsAt) : undefined,
      });
    }
  }
  if (!rows.length) rows.push({ name: shut, muted: true });
  const title = weekdayLabel(weekday);
  const name = [title, ...rows.map((row) => [row.name, row.times].join(" ").trim())].join(", ");
  const first = zone ? day.ranges[0] : undefined;
  const add =
    edit && (!zone || first)
      ? () =>
          edit(
            first?.startsAt ?? day.dayCutover,
            first?.endsAt ?? clockAt(quarterSteps(day.dayCutover)[1]!, day.dayCutover),
          )
      : undefined;
  return { add, key: String(weekday), label: title[0]!, name, blocks, rows, title };
}

export function phoneWeek(options: {
  controls: TemplateResult;
  help: TemplateResult | typeof nothing;
  departments: readonly Department[];
  department: Department;
  zoneId: string | undefined;
  days: (department: Department, zone?: string) => ZoneDay[];
  pick: (value: string) => void;
  selected: string;
  refused?: { column?: string; row?: number };
  chooser: CopyChooser;
  clear: () => void;
  edit?: Edit;
  select: (key: string) => void;
}) {
  const { department, zoneId, days, selected } = options;
  const areas = options.departments
    .filter((d) => d.active)
    .flatMap((d) => [
      { value: d.id, label: d.name },
      ...d.zones.map((zone) => ({
        value: `zone:${zone.id}`,
        label: zone.name,
        depth: 1,
        description: zoneCaption(days(d, zone.id), d.name).text,
      })),
    ]);
  const week = days(department, zoneId).map((day, i) => {
    const weekday = WEEK_DISPLAY_ORDER[i]!;
    const invalid = options.refused?.column === String(weekday);
    return {
      invalid,
      ...phoneDay(
        day,
        department,
        weekday,
        zoneId !== undefined,
        invalid ? options.refused?.row : undefined,
        options.edit,
      ),
    };
  });
  const day = week.find((d) => d.key === selected)!;
  return html`<div class="phone-week">
    <div class="day-choices">
      ${options.controls}
      <wt-combobox
        name="department"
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
      ></wt-combobox>
      <div class="day-help">
        ${options.help}
        <painter-day-strip
          .days=${week}
          .selected=${selected}
          @day-pick=${(event: CustomEvent<string>) => options.select(event.detail)}
        ></painter-day-strip>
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
