import { isLocalDate, weekdayOf } from "@waitron/venue-service/hours-occurrences";
import { seasonTints } from "@waitron/venue-service/dashboard/season-tint";
import { html } from "lit";
import { guard } from "lit/directives/guard.js";
import {
  type DashboardCalendarPainter,
  type DashboardCalendarView,
  type DashboardRequest,
  type CalendarViewHost,
} from "@waitron/dashboard-kit";
import {
  painterSeasonChip,
  painterZonePicker,
} from "@waitron/venue-service/dashboard/painter-parts";
import { OpeningHoursApi } from "@waitron/venue-service/dashboard/opening-hours-client";
import { calendarViewPath } from "@waitron/venue-service/dashboard/opening-hours-paths";
import { formatDayHeading } from "@waitron/venue-service/dashboard/hours-view";
import { WEEK_DISPLAY_ORDER } from "@waitron/venue-service/hours-types";
import {
  layerPaint,
  phoneArea,
  weekdayLabel,
  type Paint,
  type PaintColumn,
} from "@waitron/venue-service/painter";
import { bookingProfiles, bookingShow, paintReader } from "./booking-show.js";
import { bookingHours } from "./booking-paint.js";
import { bookingProfilePath } from "./booking-profile-path.js";
import "./booking-painter.js";

async function load(request: DashboardRequest, host: CalendarViewHost) {
  const { params } = host;
  const api = new OpeningHoursApi(request);
  const model = await api.readOpeningHours();
  const active = model.departments.filter((d) => d.active);
  const department = params.department ? active.find((d) => d.id === params.department) : active[0];
  const kind = params["special-day"] ? "special-day" : "season";
  const id = params[kind] ?? model.currentSeasonId;
  if (!id || !department) throw new Error();
  const hours = bookingHours(request, department.id, kind, id);
  const [source, { profiles }] = await Promise.all([
    hours.read(),
    bookingProfiles(request, department.id),
  ]);
  const underlay = new Map<string, readonly Paint[]>();
  const columns: PaintColumn[] = [];
  const currentDepartment = () => active.find((d) => d.id === host.params.department) ?? department;
  const views = () => {
    const current = host.params[kind] ?? id;
    const department = currentDepartment().id;
    return host.otherPainter(kind, current, department)?.map((view) =>
      view.id === "hours"
        ? {
            ...view,
            open: () => host.open(kind, { [kind]: current, department }, { replace: true }),
          }
        : view,
    );
  };
  const picker = (disabled: boolean) => ({
    departments: active,
    department: currentDepartment(),
    disabled,
    zoneId: undefined,
    pick: host.pickDepartment,
  });
  const base = {
    departmentName: department.name,
    addProfile: bookingProfilePath(department.id),
    views,
    pickers: (disabled: boolean, phone = false) => [
      kind === "season"
        ? painterSeasonChip(model.seasons, host.params.season ?? id, disabled, (by) => {
            const seasons = model.seasons;
            const at = seasons.findIndex((s) => s.id === (host.params.season ?? id));
            const next = seasons[(at + by + seasons.length) % seasons.length]!;
            host.open(
              "online",
              {
                season: next.id,
                department: currentDepartment().id,
                ...(host.params.date ? { date: host.params.date } : {}),
              },
              { replace: true },
            );
          })
        : null,
      phone ? phoneArea(picker(disabled)) : painterZonePicker({ ...picker(disabled), slot: "row" }),
    ],
    source,
    hours,
    profiles,
    underlay,
    columns,
    cutover: model.dayCutover,
    periods: department.periods,
    target: JSON.stringify([department.id, kind, id]),
  };
  if (kind === "season") {
    const season = model.seasons.find((s) => s.id === id);
    if (!season) throw new Error();
    for (const weekday of WEEK_DISPLAY_ORDER)
      columns.push({ key: String(weekday), label: weekdayLabel(weekday) });
    for (const day of department.seasonWeeks.find((w) => w.seasonId === id)?.week ?? [])
      underlay.set(String(day.weekday), day.slots);
    return {
      ...base,
      get heading() {
        return model.seasons.find((s) => s.id === host.params.season)?.name ?? season.name;
      },
      initialDay: params.date ? String(new Date(params.date).getUTCDay()) : undefined,
      get band() {
        return seasonTints(model.seasons).get(host.params.season ?? id) ?? ("grey" as const);
      },
    };
  }
  const dates = source.filter((day) => "dateId" in day);
  const shown = new Map<string, string>();
  if (isLocalDate(params.date) && !dates.some((d) => d.date === params.date)) {
    const month = await api.readMonth(params.date.slice(0, 7));
    for (const day of month.days)
      if (day.specialDay?.id === id && day.specialDay.storedDate)
        shown.set(day.specialDay.storedDate, day.date);
  }
  const read = paintReader(request, department.id);
  const [special, season] = await Promise.all([
    api.specialDays.readSpecialDay(id),
    api.readSeasonDays(dates.map((d) => shown.get(d.date) ?? d.date)),
  ]);
  for (const entry of dates) {
    const { dateId, date: stored } = entry;
    const date = shown.get(stored) ?? stored;
    const day = season.days.find((d) => d.date === date)!;
    if (date !== stored) {
      entry.date = date;
      const week = day.seasonId ? await read("season", day.seasonId) : [];
      const weekday = weekdayOf(date);
      entry.seasonBlocks = week.find((d) => "weekday" in d && d.weekday === weekday)?.blocks ?? [];
    }
    const ranges = day.departments.find((d) => d.departmentId === department.id)?.ranges ?? [];
    const overrides = special.paint.find(
      (d) => d.date === stored && d.departmentId === department.id,
    );
    columns.push({ key: dateId, label: formatDayHeading(date), cutover: day.dayCutover });
    underlay.set(
      dateId,
      special.dates.some((d) => d.date === stored && d.closedAllDay)
        ? []
        : layerPaint(ranges, overrides?.ranges ?? [], day.dayCutover),
    );
  }
  return {
    ...base,
    heading: special.name,
    hours: {
      ...hours,
      async save(...args: Parameters<typeof hours.save>) {
        return (await hours.save(...args)).map((day) => {
          if (!("dateId" in day) || !shown.has(day.date)) return day;
          const occurrence = dates.find((d) => d.dateId === day.dateId);
          return occurrence ? { ...occurrence, blocks: day.blocks } : day;
        });
      },
    },
    initialDay: dates.find((d) => d.date === params.date)?.dateId,
    band: "special" as const,
  };
}

export const bookingCalendar: DashboardCalendarView & DashboardCalendarPainter = {
  id: "online",
  order: 20,
  show: bookingShow,
  labelKey: "booking.paint.online",
  painterOnly: true,
  requiresPermission: "venue.configure",
  readPermission: "venue.view",
  path: ({ kind, id, departmentId, month, date }) =>
    calendarViewPath("online", {
      [kind]: id,
      ...(departmentId ? { department: departmentId } : {}),
      ...(date ? { date } : {}),
      month,
    }),
  create({ request }, host) {
    return {
      render() {
        const { params, canWrite } = host;
        const key = JSON.stringify([
          params.season,
          params["special-day"],
          params.department,
          params.date,
        ]);
        return html`<booking-painter
          @painter-close=${host.closePainter}
          .readOnly=${!canWrite}
          .load=${guard([key], () => () => load(request, host))}
        ></booking-painter>`;
      },
    };
  },
};
