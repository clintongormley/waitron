import { readVenueClock } from "@waitron/db";
import type { BookingRoom } from "@waitron/module";
import { businessDayAt } from "@waitron/shared";
import { isLocalDate, localTimeOccurrences } from "@waitron/venue-service";

export const bookingRoom: BookingRoom = {
  async arrival(tx, { date, time }) {
    if (!isLocalDate(date)) return null;
    const clock = await readVenueClock(tx);
    const [instant] = localTimeOccurrences(date, time, clock.timeZone);
    return instant ? { instant, businessDay: businessDayAt(clock, instant) } : null;
  },
};
