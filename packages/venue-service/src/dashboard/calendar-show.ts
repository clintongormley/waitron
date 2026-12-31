import { readFailure, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { weekdayOf } from "../hours-rules.js";
import { joinPlacedRanges, placeOnDay } from "../zone-own-hours.js";
import type { MonthDepartment } from "./opening-hours-month.js";
import { css, html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-combobox.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import type { MonthNames } from "./opening-hours-day.js";
import type { ShowStation } from "./station-show.js";
import { t } from "./strings.js";

const ALL = "all";
const STATION = "station:";
export type CalendarShow = "" | "stations" | "all" | "online";

export const calendarShowStyles = css`
  .head wt-combobox {
    min-inline-size: calc(2 * var(--wt-tap-min) + var(--wt-space-2));
    max-inline-size: 100%;
  }
`;

export function showPicker(options: {
  model: OpeningHoursMonth;
  chosen: string;
  names: MonthNames;
  onDepartment: (departmentId: string) => void;
  stations: readonly ShowStation[];
  stationId: string;
  onStation: (stationId: string) => void;
  onlineLabel?: string;
  show?: CalendarShow;
  onShow?: (show: CalendarShow) => void;
}): TemplateResult {
  const { model, chosen, names, onDepartment, stations, stationId, onStation } = options;
  const value = stationId
    ? STATION + stationId
    : options.show
      ? `show:${options.show}`
      : chosen || ALL;
  const stationMark = {
    icon: "prep-station",
    iconPosition: "end" as const,
    iconLabel: t("opening.prep_station"),
  };
  const choices = [
    ...(stations.length ? [{ value: "show:all", fixed: true, label: t("opening.show_all") }] : []),
    { value: ALL, fixed: true, label: t("opening.all_departments") },
    ...model.days[0]!.departments.map((d) => ({
      value: d.departmentId,
      label: names.name(d.departmentId),
      depth: 1,
    })),
    ...(stations.length
      ? [{ value: "show:stations", fixed: true, label: t("opening.all_stations"), ...stationMark }]
      : []),
    ...stations.map((station) => ({
      value: STATION + station.id,
      label: station.name,
      depth: 1,
      ...stationMark,
    })),
    ...(options.onlineLabel
      ? [{ value: "show:online", fixed: true, label: options.onlineLabel }]
      : []),
  ];
  return html`<wt-combobox
    name="departmentId"
    label=${t("opening.show")}
    search="never"
    .options=${choices}
    .value=${value}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      const chooser = event.currentTarget as HTMLElementTagNameMap["wt-combobox"];
      chooser.value = value;
      const picked = event.detail.value;
      if (picked.startsWith("show:")) {
        options.onShow?.(picked.slice(5) as CalendarShow);
        return;
      }
      if (picked.startsWith(STATION)) {
        const next = picked.slice(STATION.length);
        if (next !== stationId) onStation(next);
        return;
      }
      const next = picked === ALL ? "" : picked;
      if (stationId || options.show || next !== chosen) onDepartment(next);
    }}
  ></wt-combobox>`;
}

export interface PaintedMonth {
  emptyLabel(date: string, id: string): string | undefined;
  model: OpeningHoursMonth;
  departments: MonthDepartment[];
}

export class CalendarPaint {
  #source?: OpeningHoursMonth;
  #departments: readonly MonthDepartment[] = [];
  result?: PaintedMonth;
  failure?: ReturnType<typeof readFailure>;
  get pending() {
    return !!this.#source && !this.result && !this.failure;
  }
  constructor(private readonly redraw: () => void) {}
  follow(
    source?: OpeningHoursMonth,
    ctx?: Pick<DashboardModuleContext, "request" | "calendarPainter">,
    departments: readonly MonthDepartment[] = [],
  ) {
    this.#departments = departments;
    if (source === this.#source) return;
    this.#source = source;
    if (this.result?.model.month !== source?.month) this.result = undefined;
    this.failure = undefined;
    const show = ctx?.calendarPainter?.find((p) => p.show)?.show;
    if (!source || !show || !ctx) return;

    void Promise.all(
      source.days[0]!.departments.map(async ({ departmentId }) => {
        const name = () => this.#departments.find((d) => d.id === departmentId)?.name ?? "";
        const days = source.days.map((day) => ({
          ...day,
          weekday: weekdayOf(day.date),
          open: day.closedAllDay
            ? []
            : joinPlacedRanges(
                day.departments
                  .find((d) => d.departmentId === departmentId)!
                  .ranges.map(placeOnDay(day)),
              ),
        }));
        const { periods, ranges } = await show(ctx.request, departmentId, days);
        return {
          department: {
            id: departmentId,
            get name() {
              return name();
            },
            zones: [],
            periods,
          },
          ranges,
        };
      }),
    ).then(
      (parts) => {
        if (this.#source !== source) return;
        const open = new Set(
          source.days.flatMap((day) =>
            day.departments
              .filter((d) => !day.closedAllDay && d.ranges.length)
              .map((d) => day.date + d.departmentId),
          ),
        );
        this.result = {
          emptyLabel(date, id) {
            return open.has(date + id) ? t("calendar.no_booking_hours") : undefined;
          },
          departments: parts.map((p) => p.department),
          model: {
            ...source,
            days: source.days.map((day, i) => ({
              ...day,
              departments: parts.map(({ department, ranges }) => ({
                departmentId: department.id,
                ranges: open.has(day.date + department.id) ? ranges[i]! : [],
                zones: [],
              })),
            })),
          },
        };
        this.redraw();
      },
      (error) => {
        if (this.#source !== source) return;
        this.failure = readFailure(error, t("calendar.booking_load_error"), "");
        this.redraw();
      },
    );
  }
}

/** One month read followed at a time; `month` is the one followed, or "" for none. */
export class MonthWatch {
  month = "";
  #detach?: () => void;
  #online = false;
  /** On a month other than the followed one, stops following that and calls `start`, which
   *  returns the new read's detach, if it starts one. */
  follow(month: string, start: (month: string) => (() => void) | undefined, online = false): void {
    if (month === this.month && online === this.#online) return;
    this.#online = online;
    this.stop();
    this.month = month;
    this.#detach = start(month);
  }
  stop(): void {
    this.#detach?.();
    this.#detach = undefined;
    this.month = "";
  }
}
