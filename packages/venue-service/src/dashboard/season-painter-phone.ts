import { css, html } from "lit";
import { formatTimeRange } from "@waitron/shared";
import "@waitron/ui/src/components/wt-combobox.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { WEEK_DISPLAY_ORDER } from "../hours-types.js";
import { zoneOwnHours } from "../zone-own-hours.js";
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
  }
  .phone-week h3 {
    margin: 0 0 var(--wt-space-2);
  }
  @media (orientation: landscape) and (width >= 640px) {
    .phone-week {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;

function phoneDay(day: ZoneDay, department: Department, weekday: number, zone: boolean) {
  const { ranges, closed } = zoneOwnHours(day.ranges, day.closures, {
    dayCutover: day.dayCutover,
    endMinute: 1440,
  });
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
        muted: true,
      });
    }
    const times = formatTimeRange(hour.startsAt, hour.endsAt);
    const period = department.periods.find(({ id }) => "periodId" in hour && id === hour.periodId);
    if (period) {
      blocks.push({ start: hour.start, end: hour.end, colour: period.colour });
      rows.push({ name: period.name, times, colour: period.colour, muted: zone });
    } else rows.push({ name: shut, times, striped: true });
  }
  if (!rows.length) rows.push({ name: shut, muted: true });
  const title = weekdayLabel(weekday);
  const name = [title, ...rows.map((row) => [row.name, row.times].join(" ").trim())].join(", ");
  return { key: String(weekday), label: title[0]!, name, blocks, rows, title };
}

export function phoneWeek(options: {
  departments: readonly Department[];
  department: Department;
  zoneId: string | undefined;
  days: (department: Department, zone?: string) => ZoneDay[];
  pick: (value: string) => void;
  selected: string;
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
        description: zoneCaption(days(d, zone.id), d.name).text,
      })),
    ]);
  const week = days(department, zoneId).map((day, i) =>
    phoneDay(day, department, WEEK_DISPLAY_ORDER[i]!, zoneId !== undefined),
  );
  const day = week.find((d) => d.key === selected)!;
  return html`<div class="phone-week">
    <div class="day-choices">
      <wt-combobox
        name="department"
        hide-label
        search="never"
        label=${t("painter.department")}
        .options=${areas}
        .value=${zoneId ? `zone:${zoneId}` : department.id}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          options.pick(event.detail.value);
        }}
      ></wt-combobox>
      <painter-day-strip
        .days=${week}
        .selected=${selected}
        @day-pick=${(event: CustomEvent<string>) => options.select(event.detail)}
      ></painter-day-strip>
    </div>
    <div>
      <h3>${day.title}</h3>
      <painter-day-list .rows=${day.rows}></painter-day-list>
    </div>
  </div>`;
}
