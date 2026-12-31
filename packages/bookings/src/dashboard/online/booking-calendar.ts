import { seasonTints } from "@waitron/venue-service/dashboard/season-tint";
import { html } from "lit";
import { guard } from "lit/directives/guard.js";
import { keyed } from "lit/directives/keyed.js";
import { until } from "lit/directives/until.js";
import {
  codeMessage,
  codeOf,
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
  type PaintPeriod,
} from "@waitron/venue-service/painter";
import type { BookingProfile } from "../../online/profile.js";
import { bookingHours } from "./booking-paint.js";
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
    request<{ profiles: (PaintPeriod & Pick<BookingProfile, "arrivals">)[] }>(
      `/management-api/bookings/departments/${encodeURIComponent(department.id)}/profiles`,
      "GET",
    ),
  ]);
  const underlay = new Map<string, readonly Paint[]>();
  const columns: PaintColumn[] = [];
  const views = host.otherPainter(kind, id, department.id)?.map((view) =>
    view.id === "hours"
      ? {
          ...view,
          open: () => host.open(kind, { [kind]: id, department: department.id }, { replace: true }),
        }
      : view,
  );
  const picker = {
    departments: active,
    department,
    zoneId: undefined,
    pick: (value: string) =>
      host.open("online", { [kind]: id, department: value }, { replace: true }),
  };
  const base = {
    views,
    pickers: (disabled: boolean, phone = false) => [
      kind === "season"
        ? painterSeasonChip(model.seasons, id, disabled, (by) => {
            const seasons = model.seasons;
            const at = seasons.findIndex((s) => s.id === id);
            const next = seasons[(at + by + seasons.length) % seasons.length]!;
            host.open("online", { season: next.id, department: department.id }, { replace: true });
          })
        : null,
      phone
        ? phoneArea({ ...picker, disabled })
        : painterZonePicker({ ...picker, slot: "row", disabled }),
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
      heading: season.name,
      band: seasonTints(model.seasons).get(id) ?? ("grey" as const),
    };
  }
  const dates = source.filter((day) => "dateId" in day);
  const [special, season] = await Promise.all([
    api.specialDays.readSpecialDay(id),
    api.readSeasonDays(dates.map((d) => d.date)),
  ]);
  for (const { dateId, date } of dates) {
    const day = season.days.find((d) => d.date === date)!;
    const ranges = day.departments.find((d) => d.departmentId === department.id)?.ranges ?? [];
    const overrides = special.paint.find(
      (d) => d.date === date && d.departmentId === department.id,
    );
    columns.push({ key: dateId, label: formatDayHeading(date), cutover: day.dayCutover });
    underlay.set(
      dateId,
      special.dates.some((d) => d.date === date && d.closedAllDay)
        ? []
        : layerPaint(ranges, overrides?.ranges ?? [], day.dayCutover),
    );
  }
  return { ...base, heading: special.name, band: "special" as const };
}

export const bookingCalendar: DashboardCalendarView & DashboardCalendarPainter = {
  id: "online",
  order: 20,
  labelKey: "booking.paint.online",
  painterOnly: true,
  requiresPermission: "venue.configure",
  readPermission: "venue.view",
  path: ({ kind, id, departmentId, month }) =>
    calendarViewPath("online", {
      [kind]: id,
      ...(departmentId ? { department: departmentId } : {}),
      month,
    }),
  create({ request }, host) {
    return {
      render() {
        const { params, canWrite } = host;
        const key = JSON.stringify([params.season, params["special-day"], params.department]);
        return html`${guard([key, canWrite], () =>
          keyed(
            key,
            until(
              load(request, host).then(
                (model) =>
                  html`<booking-painter
                    @painter-close=${host.closePainter}
                    .model=${model}
                    .readOnly=${!canWrite}
                  ></booking-painter>`,
                (error) => html`<p role="alert">${codeMessage(codeOf(error))}</p>`,
              ),
            ),
          ),
        )}`;
      },
    };
  },
};
