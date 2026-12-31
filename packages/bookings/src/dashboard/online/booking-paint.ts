import { format } from "@waitron/venue-service/dashboard/hours-view";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { html } from "lit";
import { t } from "../strings.js";
import { formatTimeRange } from "@waitron/shared";
import {
  stepSpan,
  copyDayRefusal,
  type Paint,
  type PaintGrid,
  type PaintChange,
  type PaintPeriod,
} from "@waitron/venue-service/painter";
import type { BookingProfile } from "../../online/profile.js";
import type { BookingBlock, SeasonPaintDay, SpecialPaintDay } from "../../online/paint-types.js";

export type BookingPaintDay = SeasonPaintDay | SpecialPaintDay;
export type BookingChanges = ReadonlyMap<string, readonly Paint[] | null>;

const keyOf = (day: BookingPaintDay) => ("weekday" in day ? String(day.weekday) : day.dateId);
const asPaint = ({ profileId, startsAt, endsAt }: BookingBlock) => ({
  periodId: profileId,
  startsAt,
  endsAt,
});

export function savedPaint(day: BookingPaintDay, blocks = day.blocks) {
  return (blocks ?? ("seasonBlocks" in day ? day.seasonBlocks : [])).map(asPaint);
}

export function bookingDays(
  source: readonly BookingPaintDay[],
  changes: BookingChanges = new Map(),
) {
  const days = new Map<string, readonly Paint[]>();
  const following = new Set<string>();
  for (const day of source) {
    const key = keyOf(day);
    const edit = changes.get(key);
    // Only null follows the season. An empty array refuses bookings even on an open date.
    if ((edit === undefined ? day.blocks : edit) === null && "seasonBlocks" in day)
      following.add(key);
    days.set(key, edit ?? savedPaint(day, edit));
  }
  return { days, following };
}

export function bookingEdits(source: readonly BookingPaintDay[], changes: BookingChanges) {
  return source
    .filter((day) => changes.has(keyOf(day)))
    .map((day) => {
      const paint = changes.get(keyOf(day));
      const blocks =
        paint?.map(({ periodId, startsAt, endsAt }) => ({
          profileId: periodId!,
          startsAt,
          endsAt,
        })) ?? null;
      return "weekday" in day ? { weekday: day.weekday, blocks } : { dateId: day.dateId, blocks };
    });
}

export function blockDetail(
  paint: Paint,
  cutover: string,
  arrivals: BookingProfile["arrivals"],
  day: readonly Paint[] = [],
  compact = true,
  closes = false,
) {
  const [start, end] = stepSpan(paint, cutover);
  if (compact && end - start < 60) return "";
  if (arrivals.kind === "any") return formatTimeRange(paint.startsAt, paint.endsAt);
  const touching = day.some((b) => b !== paint && b.startsAt === paint.endsAt);
  return arrivals.times
    .map((time) => ({ time, minute: stepSpan({ startsAt: time, endsAt: time }, cutover)[0] }))
    .filter(
      ({ minute }) => minute >= start && (minute < end || (minute === end && !touching && !closes)),
    )
    .sort((a, b) => a.minute - b.minute)
    .map(({ time }) => time)
    .join(", ");
}
export function bookingGrid(
  options: Pick<
    PaintGrid,
    | "columns"
    | "days"
    | "underlay"
    | "periods"
    | "chosen"
    | "target"
    | "cutover"
    | "readOnly"
    | "following"
    | "changeHours"
  > & {
    profiles: readonly (PaintPeriod & Pick<BookingProfile, "arrivals">)[];
    follow?(key: string): void;
    edit(key: string, day: readonly Paint[], clear?: boolean): void;
  },
) {
  const { profiles } = options;
  return html`<paint-grid
    .quartersOnly=${true}
    opening-hours-behind
    .target=${options.target}
    .columns=${options.columns}
    .days=${options.days}
    .closedBehind=${new Map(options.columns.filter((c) => !options.underlay.get(c.key)?.length).map((c) => [c.key, format("hours.closed")]))}
    .underlay=${options.underlay}
    .restoreSeason=${options.follow}
    .following=${options.following}
    .periods=${[...profiles, ...options.periods]}
    .paintable=${[...profiles.map((p) => p.id), null]}
    .chosen=${options.chosen}
    .cutover=${options.cutover}
    .readOnly=${options.readOnly}
    .copyRefusal=${(day: readonly Paint[], column: PaintGrid["columns"][number]) => copyDayRefusal(day, column, options.cutover)}
    .changeHours=${options.changeHours}
    .emptyLabel=${t("booking.paint.none")}
    .blockDetail=${(paint: Paint, cutover: string, day: readonly Paint[]) => {
      const profile = profiles.find((p) => p.id === paint.periodId);
      return profile && blockDetail(paint, cutover, profile.arrivals, day);
    }}
    @paint-change=${({ detail }: CustomEvent<PaintChange>) => options.edit(detail.key, detail.day, detail.clear)}
    >${[...options.following].map((key) => html`<span style="color:var(--wt-color-text-muted)" slot=${"column-head-" + key}>${t("booking.paint.follows")}</span>`)}</paint-grid
  >`;
}

export function bookingHours(
  request: DashboardRequest,
  departmentId: string,
  kind: "season" | "special-day",
  id: string,
) {
  const route = kind === "season" ? "seasons" : "special-days";
  const url = `/management-api/bookings/departments/${encodeURIComponent(departmentId)}/paint/${route}/${encodeURIComponent(id)}`;
  return {
    read: async () =>
      (await request<{ days: BookingPaintDay[] }>(url, "GET", undefined, { passive: true })).days,
    save: async (source: readonly BookingPaintDay[], changes: BookingChanges) =>
      (
        await request<{ days: BookingPaintDay[] }>(url, "PUT", {
          days: bookingEdits(source, changes),
        })
      ).days,
  };
}
