import type { DashboardCalendarPainter, DashboardRequest } from "@waitron/dashboard-kit";
import type { PaintPeriod } from "@waitron/venue-service/painter";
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
  const reads = new Map<string, Promise<BookingPaintDay[]>>();
  const [{ profiles }, ranges] = await Promise.all([
    bookingProfiles(request, departmentId),
    Promise.all(
      days.map(async ({ date, weekday, seasonId, specialDay }) => {
        const id = specialDay?.id ?? seasonId;
        if (!id) return [];
        const kind = specialDay ? "special-day" : "season";
        const key = kind + ":" + id;
        const read = reads.get(key) ?? bookingHours(request, departmentId, kind, id).read();
        reads.set(key, read);
        const day = (await read).find((d) =>
          "date" in d ? d.date === date : d.weekday === weekday,
        );
        if (!day) throw new Error();
        return savedPaint(day);
      }),
    ),
  ]);
  return {
    periods: profiles,
    ranges: ranges.map((blocks, i) =>
      blocks.map((block) => {
        const arrivals = profiles.find((p) => p.id === block.periodId)?.arrivals;
        return arrivals?.kind === "sittings"
          ? { ...block, detail: blockDetail(block, days[i]!.dayCutover, arrivals, blocks, false) }
          : block;
      }),
    ),
  };
};
