import type { DashboardCalendarPainter, DashboardRequest } from "@waitron/dashboard-kit";
import { stepSpan, clockAt, type PaintPeriod } from "@waitron/venue-service/painter";
import type { BookingProfile } from "../../online/profile.js";
import { blockDetail, bookingHours, savedPaint, type BookingPaintDay } from "./booking-paint.js";

export function bookingProfiles(request: DashboardRequest, departmentId: string) {
  return request<{ profiles: (PaintPeriod & Pick<BookingProfile, "arrivals">)[] }>(
    `/management-api/bookings/departments/${encodeURIComponent(departmentId)}/profiles`,
    "GET",
    undefined,
    { passive: true },
  );
}

export const bookingShow: NonNullable<DashboardCalendarPainter["show"]> = async (
  request,
  departmentId,
  days,
) => {
  const read = paintReader(request, departmentId);
  const [{ profiles }, ranges] = await Promise.all([
    bookingProfiles(request, departmentId),
    Promise.all(
      days.map(async ({ date, weekday, seasonId, specialDay }) => {
        const stored = specialDay?.storedDate ?? date;
        const day = specialDay
          ? (await read("special-day", specialDay.id)).find((d) => "date" in d && d.date === stored)
          : undefined;
        if (specialDay && !day) throw new Error();
        if (day && (day.blocks !== null || stored === date)) return savedPaint(day);
        if (!seasonId) return [];
        const inherited = (await read("season", seasonId)).find(
          (d) => "weekday" in d && d.weekday === weekday,
        );
        if (!inherited) throw new Error();
        return savedPaint(inherited);
      }),
    ),
  ]);
  return {
    periods: profiles,
    ranges: ranges.map((blocks, i) => {
      const { dayCutover: cutover, open } = days[i]!;
      return blocks.flatMap((block) => {
        const arrivals = profiles.find((p) => p.id === block.periodId)?.arrivals;
        const [start, end] = stepSpan(block, cutover);
        return open.flatMap((hours) => {
          const [from, to] = stepSpan(hours, cutover);
          const left = Math.max(start, from),
            right = Math.min(end, to);
          if (left >= right) return [];
          const part = {
            ...block,
            startsAt: clockAt(left, cutover),
            endsAt: clockAt(right, cutover),
          };
          if (arrivals?.kind !== "sittings") return [part];
          const detail = blockDetail(part, cutover, arrivals, blocks, false, right === to);
          return detail ? [{ ...part, detail }] : [];
        });
      });
    }),
  };
};

export function paintReader(request: DashboardRequest, departmentId: string) {
  const reads = new Map<string, Promise<BookingPaintDay[]>>();
  return (kind: "season" | "special-day", id: string) => {
    const key = kind + ":" + id;
    const read = reads.get(key) ?? bookingHours(request, departmentId, kind, id).read();
    reads.set(key, read);
    return read;
  };
}
