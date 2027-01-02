import { bookingCounts } from "./booking-day-groups.js";
import type { BookingApi } from "./client.js";

export async function requestCards(api: BookingApi) {
  const waiting = await api.listRequests();
  const dates = [...new Set(waiting.map((row) => row.businessDay))];
  const days = new Map(
    await Promise.all(dates.map(async (date) => [date, await api.listBookings(date)] as const)),
  );
  return waiting.flatMap((row) => {
    const day = days.get(row.businessDay)!;
    const booking = day.find((b) => b.id === row.id && b.status === "requested");
    if (!booking) return [];
    const { period, periodStart, sitting } = booking.diary!;
    const peers =
      period === null && sitting === null
        ? day
        : day.filter(
            (b) =>
              b.departmentId === booking.departmentId &&
              b.diary?.periodStart === periodStart &&
              (sitting === null || b.diary?.sitting === sitting),
          );
    return [{ request: { ...row, ...booking }, counts: bookingCounts(peers) }];
  });
}
